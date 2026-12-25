import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  HUNT_DURATION_LIMIT,
  MAX_FLOOR,
  MAX_QUANTITY,
  RuleError,
  effectiveSeconds,
  flooredRate,
  validateFloorRange,
  validateHuntDuration,
  validateRounding,
} from '../shared/domain.ts';
import type {
  Activity,
  ResourceKind,
  ResourceScope,
  SessionStatus,
} from '../shared/domain.ts';
import { DEFAULT_EXP_TABLE, type ExpTableEntry } from '../shared/exp.ts';
import type {
  BackupFile,
  CatalogResponse,
  CorrectionInput,
  CorrectionSummaryView,
  CreateSessionInput,
  ExpTableView,
  InventoryChangeInput,
  InventoryLineView,
  InventoryResponse,
  LoadoutSnapshotView,
  LoadoutView,
  LootEntryInput,
  LootLineView,
  ModeView,
  ResourceView,
  SaveDetailsInput,
  SceneView,
  SessionView,
  SettingsView,
  StatsFilters,
  StatsGroup,
  StatsResourceRow,
  StatsResponse,
  StatsTimeGroup,
  StatsVariantRow,
  TimeGranularity,
  UpdateSessionInput,
} from '../shared/types.ts';
import { DB_TABLES } from './db.ts';
import { localTimeBucket, type NamedTimeGrouping } from './timeGrouping.ts';
import {
  CATEGORIES,
  ensureDefaultSettings,
  ensureLoadouts,
  normalizeTowerFloorStarts,
  purgeRemovedResources,
  seedDatabase,
  upgradeCatalogToV2,
  upgradeCatalogToV3,
  upgradeCatalogToV4,
  upgradeCatalogToV5,
  upgradeCatalogToV6,
  upgradeCatalogToV7,
  upgradeCatalogToV8,
  ensureForgeCatalog,
} from './seed.ts';

export const APP_VERSION = '1.5.0';
const BACKUP_VERSION = 7;
const AUTO_BACKUP_RETENTION = 20;

export class AppError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

interface ResourceRow {
  id: string;
  name: string;
  category: string;
  kind: ResourceKind;
  aliases: string;
  sort_order: number;
  active: number;
  icon: string | null;
  created_at: string;
  updated_at: string;
}

interface VariantRow {
  id: string;
  resource_id: string;
  label: string;
  face_value: number;
  sort_order: number;
  icon: string | null;
}

interface SceneRow {
  id: string;
  name: string;
  sort_order: number;
  active: number;
  created_at: string;
}

type ModeRow = SceneRow;

interface SessionRow {
  id: string;
  activity: Activity;
  scene_id: string | null;
  scene_name: string | null;
  mode_id: string | null;
  mode_name: string | null;
  floor_start: number | null;
  floor_end: number | null;
  target_seconds: number | null;
  rounding_step_seconds: number;
  rate_decimals: number;
  started_at: string;
  ended_at: string | null;
  auto_ended: number;
  actual_ms: number | null;
  effective_seconds: number | null;
  monster_kills: number | null;
  dismantle_total_single_qcoin: number | null;
  sol_erda_start_quantity: number | null;
  sol_erda_end_quantity: number | null;
  inventory_applied: number;
  loadout_slot: number | null;
  loadout_name: string | null;
  loadout_note: string | null;
  loadout_panel_value: number | null;
  loadout_drop_rate_bp: number | null;
  status: SessionStatus;
  note: string;
  created_at: string;
  updated_at: string;
  finalized_at: string | null;
  void_reason: string | null;
  voided_at: string | null;
}

interface LootRow {
  id: number;
  session_id: string;
  resource_id: string;
  variant_id: string | null;
  quantity: number;
  face_value_snapshot: number | null;
  normalized_quantity: number;
  resource_name: string;
  resource_sort_order: number;
  variant_label: string | null;
  variant_sort_order: number | null;
}

interface CorrectionRow {
  id: number;
  reason: string;
  created_at: string;
  before_json: string;
  after_json: string;
}

interface LoadoutRow {
  slot: number;
  name: string;
  note: string;
  panel_value: number | null;
  drop_rate_bp: number | null;
  updated_at: string;
}

interface InventoryRow {
  id: number;
  resource_id: string;
  variant_id: string | null;
  quantity: number;
  percent_millionths: number | null;
  updated_at: string;
}

interface NormalizedLoot {
  resourceId: string;
  variantId: string | null;
  quantity: number;
  faceValueSnapshot: number | null;
  normalizedQuantity: number;
  resourceName: string;
  variantLabel: string | null;
}

interface LedgerOptions {
  now?: () => number;
  dataDir: string;
  appVersion?: string;
}

type LooseRow = Record<string, unknown>;

export class Ledger {
  private readonly db: DatabaseSync;
  private readonly now: () => number;
  readonly dataDir: string;
  readonly appVersion: string;

  constructor(db: DatabaseSync, options: LedgerOptions) {
    this.db = db;
    this.now = options.now ?? (() => Date.now());
    this.dataDir = options.dataDir;
    this.appVersion = options.appVersion ?? APP_VERSION;
    this.enforceSingleOpenSession();
  }

  private nowIso(): string {
    return new Date(this.now()).toISOString();
  }

  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /**
   * 旧版允许多局同时待确认。启动时只保留一局（进行中的优先，其次最近更新的），
   * 其余改为旧的作废状态保留在历史里，不删除任何已完成统计。
   */
  private enforceSingleOpenSession(): void {
    const rows = this.db
      .prepare(
        `SELECT id FROM sessions
         WHERE status IN ('running', 'pending')
         ORDER BY CASE status WHEN 'running' THEN 0 ELSE 1 END,
                  updated_at DESC, created_at DESC`,
      )
      .all() as unknown as { id: string }[];
    if (rows.length <= 1) return;
    const nowIso = this.nowIso();
    const reason =
      '同一时间只允许一项活动：多出的待确认记录已自动收起，请以保留的一局为准。';
    this.transaction(() => {
      const update = this.db.prepare(
        `UPDATE sessions
         SET status = 'void', void_reason = ?, voided_at = ?, updated_at = ?
         WHERE id = ?`,
      );
      for (const row of rows.slice(1)) {
        update.run(reason, nowIso, nowIso, row.id);
      }
    });
  }

  private fail(status: number, code: string, message: string): never {
    throw new AppError(status, code, message);
  }

  private noteText(value: unknown): string {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') this.fail(400, 'INVALID_NOTE', '备注必须是文字。');
    const text = value.trim();
    if (text.length > 1000) {
      this.fail(400, 'NOTE_TOO_LONG', '备注最多 1000 个字符。');
    }
    return text;
  }

  private text(
    value: unknown,
    label: string,
    min: number,
    max: number,
  ): string {
    if (typeof value !== 'string') {
      this.fail(400, 'INVALID_TEXT', `${label}必须是文字。`);
    }
    const text = value.trim();
    if (text.length < min || text.length > max) {
      this.fail(400, 'INVALID_TEXT', `${label}长度需为 ${min}–${max} 个字符。`);
    }
    return text;
  }

  private reasonText(value: unknown): string {
    return this.text(value, '原因', 1, 500);
  }

  private activityValue(value: unknown): Activity {
    if (value === 'hunt' || value === 'tower') return value;
    this.fail(400, 'INVALID_ACTIVITY', '活动只能是刷怪或爬塔。');
  }

  private settingsRow(): SettingsView {
    const rows = this.db
      .prepare('SELECT key, value FROM settings')
      .all() as unknown as { key: string; value: string }[];
    const values = new Map(rows.map((row) => [row.key, row.value]));
    const step = Number(values.get('defaultRoundingStepSeconds'));
    const decimals = Number(values.get('defaultRateDecimals'));
    const activeLoadout = Number(values.get('activeLoadoutSlot'));
    let hiddenResourceIds: string[] = [];
    try {
      const parsed = JSON.parse(values.get('hiddenResourceIds') ?? '[]') as unknown;
      if (Array.isArray(parsed)) {
        const existing = new Set(
          (
            this.db.prepare('SELECT id FROM resources').all() as unknown as {
              id: string;
            }[]
          ).map((row) => row.id),
        );
        hiddenResourceIds = [
          ...new Set(parsed.filter((id): id is string => typeof id === 'string')),
        ].filter((id) => existing.has(id));
      }
    } catch {
      hiddenResourceIds = [];
    }
    return {
      defaultRoundingStepSeconds:
        Number.isInteger(step) && step >= 1 && step <= 1800 ? step : 60,
      defaultRateDecimals:
        Number.isInteger(decimals) && decimals >= 0 && decimals <= 6
          ? decimals
          : 2,
      activeLoadoutSlot: [1, 2, 3].includes(activeLoadout) ? activeLoadout : 1,
      hiddenResourceIds,
    };
  }

  getSettings(): SettingsView {
    return this.settingsRow();
  }

  updateSettings(input: {
    defaultRoundingStepSeconds: unknown;
    defaultRateDecimals: unknown;
  }): SettingsView {
    const step = input.defaultRoundingStepSeconds;
    const decimals = input.defaultRateDecimals;
    if (
      typeof step !== 'number' ||
      !Number.isInteger(step) ||
      step < 1 ||
      step > 1800
    ) {
      this.fail(
        400,
        'INVALID_DEFAULT_STEP',
        '默认用时取整单位必须是 1–1800 之间的整数秒。',
      );
    }
    if (
      typeof decimals !== 'number' ||
      !Number.isInteger(decimals) ||
      decimals < 0 ||
      decimals > 6
    ) {
      this.fail(400, 'INVALID_RATE_DECIMALS', '默认均产小数位必须是 0–6 的整数。');
    }
    this.transaction(() => {
      const upsert = this.db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      );
      upsert.run('defaultRoundingStepSeconds', String(step));
      upsert.run('defaultRateDecimals', String(decimals));
    });
    return this.getSettings();
  }

  updateResourceVisibility(idsValue: unknown): SettingsView {
    if (!Array.isArray(idsValue)) {
      this.fail(400, 'INVALID_RESOURCE_VISIBILITY', '隐藏物品清单格式无效。');
    }
    const existing = new Set(
      this.resourceViews().map((resource) => resource.id),
    );
    const ids = [
      ...new Set(
        idsValue.filter(
          (id): id is string => typeof id === 'string' && existing.has(id),
        ),
      ),
    ];
    this.db
      .prepare(
        `INSERT INTO settings (key, value) VALUES ('hiddenResourceIds', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(JSON.stringify(ids));
    return this.getSettings();
  }

  private loadoutViews(): LoadoutView[] {
    const rows = this.db
      .prepare('SELECT * FROM loadouts ORDER BY slot')
      .all() as unknown as LoadoutRow[];
    return rows.map((row) => ({
      slot: row.slot,
      name: row.name,
      note: row.note,
      panelValue: row.panel_value,
      dropRateBp: row.drop_rate_bp,
      updatedAt: row.updated_at,
    }));
  }

  private loadoutRow(slot: number): LoadoutRow | undefined {
    return this.db
      .prepare('SELECT * FROM loadouts WHERE slot = ?')
      .get(slot) as unknown as LoadoutRow | undefined;
  }

  updateLoadout(
    slotValue: unknown,
    input: {
      name?: unknown;
      note?: unknown;
      panelValue?: unknown;
      dropRateBp?: unknown;
    },
  ): LoadoutView {
    const slot = Number(slotValue);
    if (!Number.isInteger(slot) || slot < 1 || slot > 3) {
      this.fail(400, 'INVALID_LOADOUT', '装备方案槽位必须是 1、2 或 3。');
    }
    const current = this.loadoutRow(slot);
    if (!current) this.fail(404, 'LOADOUT_NOT_FOUND', '找不到这个装备方案。');
    const name =
      input.name === undefined
        ? current.name
        : this.text(input.name, '装备方案名称', 1, 60);
    const note =
      input.note === undefined
        ? current.note
        : this.text(input.note, '装备方案备注', 0, 500);
    let panelValue = current.panel_value;
    if (input.panelValue !== undefined) {
      if (input.panelValue === null) panelValue = null;
      else {
        const value = input.panelValue;
        if (
          typeof value !== 'number' ||
          !Number.isFinite(value) ||
          value < 0 ||
          value > Number.MAX_SAFE_INTEGER ||
          Math.abs(value * 100 - Math.round(value * 100)) > 1e-7
        ) {
          this.fail(
            400,
            'INVALID_PANEL_VALUE',
            '面板数值必须是非负数，单位为 M（百万）；不填表示未记录。',
          );
        }
        panelValue = value;
      }
    }
    let dropRateBp = current.drop_rate_bp;
    if (input.dropRateBp !== undefined) {
      if (input.dropRateBp === null) dropRateBp = null;
      else {
        const value = input.dropRateBp;
        if (
          typeof value !== 'number' ||
          !Number.isSafeInteger(value) ||
          value < 0 ||
          value > 50_000
        ) {
          this.fail(
            400,
            'INVALID_DROP_RATE',
            '掉率加成必须在 0%–500% 之间，最多两位小数。',
          );
        }
        dropRateBp = value;
      }
    }
    const now = this.nowIso();
    this.db
      .prepare(
        `UPDATE loadouts
         SET name = ?, note = ?, panel_value = ?, drop_rate_bp = ?, updated_at = ?
         WHERE slot = ?`,
      )
      .run(name, note, panelValue, dropRateBp, now, slot);
    return this.loadoutViews().find((loadout) => loadout.slot === slot)!;
  }

  activateLoadout(slotValue: unknown): SettingsView {
    const slot = Number(slotValue);
    if (!Number.isInteger(slot) || slot < 1 || slot > 3 || !this.loadoutRow(slot)) {
      this.fail(400, 'INVALID_LOADOUT', '请选择 1、2、3 号装备方案之一。');
    }
    this.db
      .prepare(
        `INSERT INTO settings (key, value) VALUES ('activeLoadoutSlot', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(String(slot));
    return this.getSettings();
  }

  private readStoredExpTable(): ExpTableEntry[] {
    // 经验表已固定为代码内置的 GMS 1–300 级表；历史 expTable 设置字段兼容忽略。
    return DEFAULT_EXP_TABLE.map((entry) => ({ ...entry }));
  }

  private readExpCurrentLevel(): number {
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key = 'expCurrentLevel'")
      .get() as unknown as { value: string } | undefined;
    const level = Number(row?.value);
    return Number.isInteger(level) && level >= 1 && level <= 10_000 ? level : 1;
  }

  private parseExpLevel(value: unknown): number {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > 10_000
    ) {
      this.fail(400, 'INVALID_EXP_LEVEL', '当前等级必须是 1–10000 的整数。');
    }
    return value;
  }

  getExpTableView(): ExpTableView {
    const entries = this.readStoredExpTable();
    const isDefault =
      entries.length === DEFAULT_EXP_TABLE.length &&
      entries.every(
        (entry, index) =>
          entry.level === DEFAULT_EXP_TABLE[index]!.level &&
          entry.expRequired === DEFAULT_EXP_TABLE[index]!.expRequired,
      );
    return {
      entries,
      isDefault,
      minLevel: entries[0]?.level ?? null,
      maxLevel: entries[entries.length - 1]?.level ?? null,
      count: entries.length,
    };
  }

  private normalizeExpTable(value: unknown): ExpTableEntry[] {
    if (!Array.isArray(value) || value.length === 0 || value.length > 5000) {
      this.fail(
        400,
        'INVALID_EXP_TABLE',
        '等级经验表必须是非空列表（最多 5000 级）。',
      );
    }
    const seen = new Set<number>();
    const entries: ExpTableEntry[] = [];
    for (const raw of value) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        this.fail(400, 'INVALID_EXP_TABLE', '等级经验表包含无法识别的行。');
      }
      const level = (raw as { level?: unknown }).level;
      const expRequired = (raw as { expRequired?: unknown }).expRequired;
      if (
        typeof level !== 'number' ||
        !Number.isInteger(level) ||
        level < 1 ||
        level > 10_000
      ) {
        this.fail(400, 'INVALID_EXP_TABLE', '等级必须是 1–10000 的整数。');
      }
      if (
        typeof expRequired !== 'number' ||
        !Number.isSafeInteger(expRequired) ||
        expRequired < 1
      ) {
        this.fail(400, 'INVALID_EXP_TABLE', '升级所需经验必须是正整数。');
      }
      if (seen.has(level)) {
        this.fail(400, 'INVALID_EXP_TABLE', `等级 ${level} 重复出现。`);
      }
      seen.add(level);
      entries.push({ level, expRequired });
    }
    return entries.sort((a, b) => a.level - b.level);
  }

  private saveExpTable(entries: ExpTableEntry[]): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value) VALUES ('expTable', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(JSON.stringify(entries));
  }

  replaceExpTable(entriesValue: unknown): ExpTableView {
    const entries = this.normalizeExpTable(entriesValue);
    this.saveExpTable(entries);
    return this.getExpTableView();
  }

  resetExpTable(): ExpTableView {
    this.saveExpTable(DEFAULT_EXP_TABLE.map((entry) => ({ ...entry })));
    return this.getExpTableView();
  }

  overrideExpLevel(levelValue: unknown, requiredValue: unknown): ExpTableView {
    if (
      typeof levelValue !== 'number' ||
      !Number.isInteger(levelValue) ||
      levelValue < 1 ||
      levelValue > 10_000
    ) {
      this.fail(400, 'INVALID_EXP_TABLE', '等级必须是 1–10000 的整数。');
    }
    if (
      typeof requiredValue !== 'number' ||
      !Number.isSafeInteger(requiredValue) ||
      requiredValue < 1
    ) {
      this.fail(400, 'INVALID_EXP_TABLE', '升级所需经验必须是正整数。');
    }
    const entries = this.readStoredExpTable();
    const existing = entries.find((entry) => entry.level === levelValue);
    if (existing) existing.expRequired = requiredValue;
    else entries.push({ level: levelValue, expRequired: requiredValue });
    entries.sort((a, b) => a.level - b.level);
    this.saveExpTable(entries);
    return this.getExpTableView();
  }

  getInventory(): InventoryResponse {
    const rows = this.db
      .prepare('SELECT * FROM inventory ORDER BY id')
      .all() as unknown as InventoryRow[];
    const entries: InventoryLineView[] = rows.map((row) => ({
      resourceId: row.resource_id,
      variantId: row.variant_id,
      quantity: row.quantity,
      percentMillionths: row.percent_millionths,
      updatedAt: row.updated_at,
    }));
    const updatedAt = rows.reduce<string | null>(
      (latest, row) =>
        latest === null || row.updated_at > latest ? row.updated_at : latest,
      null,
    );
    return { entries, updatedAt, expLevel: this.readExpCurrentLevel() };
  }

  updateInventory(
    changes: InventoryChangeInput[],
    expLevelValue?: unknown,
  ): InventoryResponse {
    if (!Array.isArray(changes) || changes.length > 1000) {
      this.fail(400, 'INVALID_INVENTORY', '现有资源更新内容格式无效。');
    }
    const resources = new Map(
      this.resourceViews().map((resource) => [resource.id, resource]),
    );
    const seen = new Set<string>();
    const nowIso = this.nowIso();
    const expLevel =
      expLevelValue === undefined ? null : this.parseExpLevel(expLevelValue);
    this.transaction(() => {
      for (const change of changes) {
        if (!change || typeof change.resourceId !== 'string') {
          this.fail(400, 'INVALID_INVENTORY', '现有资源更新内容包含无效行。');
        }
        const resource = resources.get(change.resourceId);
        if (!resource) {
          this.fail(400, 'UNKNOWN_RESOURCE', '现有资源引用了不存在的物品。');
        }
        const variantId = change.variantId ?? null;
        if (resource.kind === 'qcoin') {
          if (
            typeof variantId !== 'string' ||
            !resource.variants.some((variant) => variant.id === variantId)
          ) {
            this.fail(400, 'INVALID_VARIANT', 'Q币现有资源必须对应单颗、×10 或 ×100 规格。');
          }
        } else if (variantId !== null) {
          this.fail(400, 'VARIANT_NOT_SUPPORTED', `“${resource.name}”不支持规格。`);
        }
        const key = this.gainKey(resource.id, variantId);
        if (seen.has(key)) {
          this.fail(400, 'DUPLICATE_INVENTORY_LINE', '现有资源更新内容有重复行。');
        }
        seen.add(key);
        const existing = this.db
          .prepare(
            'SELECT * FROM inventory WHERE resource_id = ? AND variant_id IS ?',
          )
          .get(resource.id, variantId) as unknown as InventoryRow | undefined;
        if (change.quantity === null) {
          if (existing) {
            this.db.prepare('DELETE FROM inventory WHERE id = ?').run(existing.id);
          }
          continue;
        }
        const quantity = this.optionalNonNegativeInt(
          change.quantity,
          `“${resource.name}”的现有数量`,
        );
        if (quantity === null) {
          this.fail(400, 'INVALID_QUANTITY', '现有资源数量不能为空。');
        }
        let percent = existing?.percent_millionths ?? null;
        if (resource.kind === 'exp') {
          if (change.percentMillionths !== undefined) {
            if (change.percentMillionths === null) {
              percent = null;
            } else if (
              typeof change.percentMillionths !== 'number' ||
              !Number.isInteger(change.percentMillionths) ||
              change.percentMillionths < 0 ||
              change.percentMillionths > 100_000_000
            ) {
              this.fail(400, 'INVALID_PERCENT', '经验值百分比必须在 0–100% 之间。');
            } else {
              percent = change.percentMillionths;
            }
          }
        } else {
          if (
            change.percentMillionths !== undefined &&
            change.percentMillionths !== null
          ) {
            this.fail(400, 'PERCENT_NOT_SUPPORTED', '只有经验值支持进度百分比。');
          }
          percent = null;
        }
        if (existing) {
          this.db
            .prepare(
              'UPDATE inventory SET quantity = ?, percent_millionths = ?, updated_at = ? WHERE id = ?',
            )
            .run(quantity, percent, nowIso, existing.id);
        } else {
          this.db
            .prepare(
              `INSERT INTO inventory
                (resource_id, variant_id, quantity, percent_millionths, updated_at)
               VALUES (?, ?, ?, ?, ?)`,
            )
            .run(resource.id, variantId, quantity, percent, nowIso);
        }
      }
      if (expLevel !== null) {
        this.db
          .prepare(
            `INSERT INTO settings (key, value) VALUES ('expCurrentLevel', ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          )
          .run(String(expLevel));
      }
    });
    return this.getInventory();
  }

  private resourceViews(): ResourceView[] {
    const resources = this.db
      .prepare('SELECT * FROM resources ORDER BY sort_order, id')
      .all() as unknown as ResourceRow[];
    const variants = this.db
      .prepare('SELECT * FROM resource_variants ORDER BY sort_order, id')
      .all() as unknown as VariantRow[];
    const scopes = this.db
      .prepare('SELECT resource_id, activity FROM resource_scopes')
      .all() as unknown as { resource_id: string; activity: Activity }[];
    return resources.map((resource) => ({
      id: resource.id,
      name: resource.name,
      category: resource.category,
      kind: resource.kind,
      aliases: resource.aliases,
      scopes: scopes
        .filter((scope) => scope.resource_id === resource.id)
        .map((scope) => scope.activity),
      variants: variants
        .filter((variant) => variant.resource_id === resource.id)
        .map((variant) => ({
          id: variant.id,
          label: variant.label,
          faceValue: variant.face_value,
          sortOrder: variant.sort_order,
          icon: variant.icon,
        })),
      sortOrder: resource.sort_order,
      active: Boolean(resource.active),
      icon: resource.icon,
    }));
  }

  private sceneViews(): SceneView[] {
    const rows = this.db
      .prepare('SELECT * FROM scenes ORDER BY sort_order, id')
      .all() as unknown as SceneRow[];
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      sortOrder: row.sort_order,
      active: Boolean(row.active),
    }));
  }

  private modeViews(): ModeView[] {
    const rows = this.db
      .prepare('SELECT * FROM modes ORDER BY sort_order, id')
      .all() as unknown as ModeRow[];
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      sortOrder: row.sort_order,
      active: Boolean(row.active),
    }));
  }

  getCatalog(): CatalogResponse {
    return {
      resources: this.resourceViews(),
      scenes: this.sceneViews(),
      modes: this.modeViews(),
      loadouts: this.loadoutViews(),
      settings: this.getSettings(),
      limits: { huntMaxSeconds: HUNT_DURATION_LIMIT },
      categories: CATEGORIES.map((category) => ({ ...category })),
    };
  }

  private resourceRow(id: string): ResourceRow | undefined {
    return this.db
      .prepare('SELECT * FROM resources WHERE id = ?')
      .get(id) as unknown as ResourceRow | undefined;
  }

  private assertUniqueResourceName(name: string, exceptId?: string): void {
    const row = this.db
      .prepare('SELECT id FROM resources WHERE lower(name) = lower(?)')
      .get(name) as unknown as { id: string } | undefined;
    if (row && row.id !== exceptId) {
      this.fail(409, 'RESOURCE_NAME_EXISTS', `物品“${name}”已经存在。`);
    }
  }

  private scopesInput(value: unknown): ResourceScope[] {
    if (!Array.isArray(value)) {
      this.fail(400, 'INVALID_SCOPES', '请至少选择一个适用活动。');
    }
    const scopes = [...new Set(value)].filter(
      (item): item is ResourceScope =>
        item === 'hunt' || item === 'tower' || item === 'boss',
    );
    if (scopes.length === 0) {
      this.fail(400, 'INVALID_SCOPES', '请至少选择一个适用活动。');
    }
    if (scopes.length !== new Set(value).size) {
      this.fail(400, 'INVALID_SCOPES', '适用活动包含无效项。');
    }
    return scopes;
  }

  createResource(input: LooseRow): ResourceView {
    const name = this.text(input.name, '物品名称', 1, 80);
    const category = this.text(input.category, '分类', 1, 30);
    if (!CATEGORIES.some((item) => item.id === category)) {
      this.fail(400, 'INVALID_CATEGORY', '请选择有效的物品分类。');
    }
    const scopes = this.scopesInput(input.scopes);
    const aliases =
      input.aliases === undefined
        ? ''
        : this.text(input.aliases, '搜索别名', 0, 300);
    this.assertUniqueResourceName(name);
    const id = `resource-${randomUUID()}`;
    const now = this.nowIso();
    const max = (
      this.db
        .prepare('SELECT COALESCE(MAX(sort_order), 0) AS value FROM resources')
        .get() as unknown as { value: number }
    ).value;
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO resources
            (id, name, category, kind, aliases, sort_order, active, created_at, updated_at)
           VALUES (?, ?, ?, 'count', ?, ?, 1, ?, ?)`,
        )
        .run(id, name, category, aliases, max + 10, now, now);
      const insert = this.db.prepare(
        'INSERT INTO resource_scopes (resource_id, activity) VALUES (?, ?)',
      );
      for (const scope of scopes) insert.run(id, scope);
    });
    return this.resourceViews().find((resource) => resource.id === id)!;
  }

  updateResource(id: string, input: LooseRow): ResourceView {
    const current = this.resourceRow(id);
    if (!current) this.fail(404, 'RESOURCE_NOT_FOUND', '找不到这个物品。');
    const name =
      input.name === undefined
        ? current.name
        : this.text(input.name, '物品名称', 1, 80);
    const category =
      input.category === undefined
        ? current.category
        : this.text(input.category, '分类', 1, 30);
    if (!CATEGORIES.some((item) => item.id === category)) {
      this.fail(400, 'INVALID_CATEGORY', '请选择有效的物品分类。');
    }
    const aliases =
      input.aliases === undefined
        ? current.aliases
        : this.text(input.aliases, '搜索别名', 0, 300);
    const active =
      input.active === undefined
        ? Boolean(current.active)
        : typeof input.active === 'boolean'
          ? input.active
          : this.fail(400, 'INVALID_ACTIVE', '启用状态必须是布尔值。');
    const scopes = input.scopes === undefined ? null : this.scopesInput(input.scopes);
    if (name !== current.name) this.assertUniqueResourceName(name, id);
    this.transaction(() => {
      this.db
        .prepare(
          `UPDATE resources
           SET name = ?, category = ?, aliases = ?, active = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(name, category, aliases, active ? 1 : 0, this.nowIso(), id);
      if (scopes) {
        this.db.prepare('DELETE FROM resource_scopes WHERE resource_id = ?').run(id);
        const insert = this.db.prepare(
          'INSERT INTO resource_scopes (resource_id, activity) VALUES (?, ?)',
        );
        for (const scope of scopes) insert.run(id, scope);
      }
    });
    return this.resourceViews().find((resource) => resource.id === id)!;
  }

  private assertUniqueLabel(
    table: 'scenes' | 'modes',
    name: string,
    exceptId?: string,
  ): void {
    const row = this.db
      .prepare(`SELECT id FROM ${table} WHERE lower(name) = lower(?)`)
      .get(name) as unknown as { id: string } | undefined;
    if (row && row.id !== exceptId) {
      this.fail(
        409,
        table === 'scenes' ? 'SCENE_NAME_EXISTS' : 'MODE_NAME_EXISTS',
        `${table === 'scenes' ? '场景' : '模式'}“${name}”已经存在。`,
      );
    }
  }

  createScene(input: LooseRow): SceneView {
    const name = this.text(input.name, '场景名称', 1, 60);
    this.assertUniqueLabel('scenes', name);
    const id = `stage-${randomUUID()}`;
    const max = (
      this.db
        .prepare('SELECT COALESCE(MAX(sort_order), 0) AS value FROM scenes')
        .get() as unknown as { value: number }
    ).value;
    this.db
      .prepare(
        'INSERT INTO scenes (id, name, sort_order, active, created_at) VALUES (?, ?, ?, 1, ?)',
      )
      .run(id, name, max + 10, this.nowIso());
    return this.sceneViews().find((scene) => scene.id === id)!;
  }

  updateScene(id: string, input: LooseRow): SceneView {
    const current = this.db
      .prepare('SELECT * FROM scenes WHERE id = ?')
      .get(id) as unknown as SceneRow | undefined;
    if (!current) this.fail(404, 'SCENE_NOT_FOUND', '找不到这个场景。');
    const name =
      input.name === undefined
        ? current.name
        : this.text(input.name, '场景名称', 1, 60);
    const active =
      input.active === undefined
        ? Boolean(current.active)
        : typeof input.active === 'boolean'
          ? input.active
          : this.fail(400, 'INVALID_ACTIVE', '启用状态必须是布尔值。');
    if (name !== current.name) this.assertUniqueLabel('scenes', name, id);
    this.db
      .prepare('UPDATE scenes SET name = ?, active = ? WHERE id = ?')
      .run(name, active ? 1 : 0, id);
    return this.sceneViews().find((scene) => scene.id === id)!;
  }

  createMode(input: LooseRow): ModeView {
    const name = this.text(input.name, '模式名称', 1, 60);
    this.assertUniqueLabel('modes', name);
    const id = `mode-${randomUUID()}`;
    const max = (
      this.db
        .prepare('SELECT COALESCE(MAX(sort_order), 0) AS value FROM modes')
        .get() as unknown as { value: number }
    ).value;
    this.db
      .prepare(
        'INSERT INTO modes (id, name, sort_order, active, created_at) VALUES (?, ?, ?, 1, ?)',
      )
      .run(id, name, max + 10, this.nowIso());
    return this.modeViews().find((mode) => mode.id === id)!;
  }

  updateMode(id: string, input: LooseRow): ModeView {
    const current = this.db
      .prepare('SELECT * FROM modes WHERE id = ?')
      .get(id) as unknown as ModeRow | undefined;
    if (!current) this.fail(404, 'MODE_NOT_FOUND', '找不到这个模式。');
    const name =
      input.name === undefined
        ? current.name
        : this.text(input.name, '模式名称', 1, 60);
    const active =
      input.active === undefined
        ? Boolean(current.active)
        : typeof input.active === 'boolean'
          ? input.active
          : this.fail(400, 'INVALID_ACTIVE', '启用状态必须是布尔值。');
    if (name !== current.name) this.assertUniqueLabel('modes', name, id);
    this.db
      .prepare('UPDATE modes SET name = ?, active = ? WHERE id = ?')
      .run(name, active ? 1 : 0, id);
    return this.modeViews().find((mode) => mode.id === id)!;
  }

  private static rowToSession(row: SessionRow): SessionView {
    return {
      id: row.id,
      activity: row.activity,
      sceneId: row.scene_id,
      sceneName: row.scene_name,
      modeId: row.mode_id,
      modeName: row.mode_name,
      floorStart: row.floor_start,
      floorEnd: row.floor_end,
      roundingStepSeconds: row.rounding_step_seconds,
      rateDecimals: row.rate_decimals,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      autoEnded: Boolean(row.auto_ended),
      actualMs: row.actual_ms,
      effectiveSeconds: row.effective_seconds,
      monsterKills: row.monster_kills,
      dismantleTotalSingleQcoin: row.dismantle_total_single_qcoin,
      dismantledQcoin: null,
      solErdaStart: row.sol_erda_start_quantity,
      solErdaEnd: row.sol_erda_end_quantity,
      solErdaGain:
        row.sol_erda_start_quantity === null || row.sol_erda_end_quantity === null
          ? null
          : Math.max(0, row.sol_erda_end_quantity - row.sol_erda_start_quantity),
      inventoryApplied: Boolean(row.inventory_applied),
      loadout:
        row.loadout_slot !== null && row.loadout_name !== null
          ? {
              slot: row.loadout_slot,
              name: row.loadout_name,
              note: row.loadout_note ?? '',
              panelValue: row.loadout_panel_value,
              dropRateBp: row.loadout_drop_rate_bp,
            }
          : null,
      status: row.status,
      note: row.note,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      finalizedAt: row.finalized_at,
      voidReason: row.void_reason,
      voidedAt: row.voided_at,
      loot: [],
      corrections: [],
    };
  }

  private sessionRow(id: string): SessionRow | undefined {
    return this.db
      .prepare('SELECT * FROM sessions WHERE id = ?')
      .get(id) as unknown as SessionRow | undefined;
  }

  private readLoot(sessionId: string): LootLineView[] {
    const rows = this.db
      .prepare(
        `SELECT le.*,
                COALESCE(r.name, le.resource_name_snapshot, le.resource_id) AS resource_name,
                COALESCE(r.sort_order, 999999) AS resource_sort_order,
                COALESCE(v.label, le.variant_label_snapshot) AS variant_label,
                v.sort_order AS variant_sort_order
         FROM loot_entries le
         LEFT JOIN resources r ON r.id = le.resource_id
         LEFT JOIN resource_variants v ON v.id = le.variant_id
         WHERE le.session_id = ?
         ORDER BY r.sort_order, r.id,
                  CASE WHEN le.variant_id IS NULL THEN 0 ELSE 1 END,
                  v.sort_order, le.variant_id`,
      )
      .all(sessionId) as unknown as LootRow[];
    return rows.map((row) => ({
      resourceId: row.resource_id,
      variantId: row.variant_id,
      quantity: row.quantity,
      normalizedQuantity: row.normalized_quantity,
      resourceName: row.resource_name,
      variantLabel: row.variant_label,
      faceValue: row.face_value_snapshot,
    }));
  }

  private readCorrections(sessionId: string): CorrectionSummaryView[] {
    const rows = this.db
      .prepare(
        `SELECT id, reason, created_at, before_json, after_json
         FROM corrections WHERE session_id = ? ORDER BY id`,
      )
      .all(sessionId) as unknown as CorrectionRow[];
    return rows.map((row) => {
      let beforeActualMs: number | null | undefined;
      let afterActualMs: number | null | undefined;
      let beforeEffectiveSeconds: number | null | undefined;
      let afterEffectiveSeconds: number | null | undefined;
      try {
        const before = (
          JSON.parse(row.before_json) as {
            session?: {
              actualMs?: number | null;
              effectiveSeconds?: number | null;
            };
          }
        ).session;
        const after = (
          JSON.parse(row.after_json) as {
            session?: {
              actualMs?: number | null;
              effectiveSeconds?: number | null;
            };
          }
        ).session;
        beforeActualMs = before?.actualMs;
        afterActualMs = after?.actualMs;
        beforeEffectiveSeconds = before?.effectiveSeconds;
        afterEffectiveSeconds = after?.effectiveSeconds;
      } catch {
        // 旧记录或手工改动的快照无法解析时，不影响修正历史读取。
      }
      return {
        id: row.id,
        reason: row.reason,
        createdAt: row.created_at,
        beforeActualMs,
        afterActualMs,
        beforeEffectiveSeconds,
        afterEffectiveSeconds,
      };
    });
  }

  private viewSession(row: SessionRow): SessionView {
    const loot = this.readLoot(row.id);
    const directSingle = loot.find(
      (line) => line.resourceId === 'qcoin' && line.variantId === 'qcoin-1',
    )?.quantity ?? 0;
    return {
      ...Ledger.rowToSession(row),
      loot,
      dismantledQcoin:
        row.dismantle_total_single_qcoin === null
          ? null
          : row.dismantle_total_single_qcoin - directSingle,
      corrections: this.readCorrections(row.id),
    };
  }

  private reconcileTimers(): void {
    // 爬塔计时不设时长上限，只由玩家手动结束。旧版留下的 running 记录也一样。
  }

  getSession(id: string): SessionView {
    this.reconcileTimers();
    const row = this.sessionRow(id);
    if (!row) this.fail(404, 'SESSION_NOT_FOUND', '找不到这一局记录。');
    return this.viewSession(row);
  }

  listSessions(): SessionView[] {
    this.reconcileTimers();
    const rows = this.db
      .prepare('SELECT * FROM sessions ORDER BY started_at DESC, id DESC')
      .all() as unknown as SessionRow[];
    return rows.map((row) => this.viewSession(row));
  }

  private activeHuntChoice(
    sceneId: unknown,
    modeId: unknown,
  ): { sceneId: string; sceneName: string; modeId: string; modeName: string } {
    if (typeof sceneId !== 'string' || typeof modeId !== 'string') {
      this.fail(400, 'MISSING_HUNT_CHOICE', '刷怪必须选择场景和模式。');
    }
    const scene = this.db
      .prepare('SELECT * FROM scenes WHERE id = ?')
      .get(sceneId) as unknown as SceneRow | undefined;
    const mode = this.db
      .prepare('SELECT * FROM modes WHERE id = ?')
      .get(modeId) as unknown as SceneRow | undefined;
    if (!scene || !scene.active) {
      this.fail(400, 'INVALID_SCENE', '请选择仍在使用中的场景。');
    }
    if (!mode || !mode.active) {
      this.fail(400, 'INVALID_MODE', '请选择仍在使用中的模式。');
    }
    return {
      sceneId: scene.id,
      sceneName: scene.name,
      modeId: mode.id,
      modeName: mode.name,
    };
  }

  private optionalNonNegativeInt(value: unknown, label: string): number | null {
    if (value === undefined || value === null) return null;
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > MAX_QUANTITY
    ) {
      this.fail(400, 'INVALID_QUANTITY', `${label}必须是非负整数。`);
    }
    return value;
  }

  private loadoutSnapshotFor(slotValue?: unknown): LoadoutSnapshotView {
    const slot =
      slotValue === undefined || slotValue === null
        ? this.settingsRow().activeLoadoutSlot
        : Number(slotValue);
    if (!Number.isInteger(slot) || slot < 1 || slot > 3) {
      this.fail(400, 'INVALID_LOADOUT', '装备方案槽位必须是 1、2 或 3。');
    }
    const row = this.loadoutRow(slot);
    if (!row) this.fail(400, 'INVALID_LOADOUT', '找不到这个装备方案。');
    return {
      slot: row.slot,
      name: row.name,
      note: row.note,
      panelValue: row.panel_value,
      dropRateBp: row.drop_rate_bp,
    };
  }

  private validateHuntExtras(
    activity: Activity,
    killsValue: unknown,
    dismantleValue: unknown,
    fallback: { kills: number | null; dismantle: number | null },
    directSingleQcoin: number,
  ): { kills: number | null; dismantle: number | null } {
    if (
      activity !== 'hunt' &&
      killsValue !== undefined &&
      killsValue !== null
    ) {
      this.fail(400, 'HUNT_ONLY_DETAIL', '击杀数量只适用于刷怪记录。');
    }
    const kills =
      activity === 'hunt'
        ? killsValue === undefined
          ? fallback.kills
          : this.optionalNonNegativeInt(killsValue, '击杀数量')
        : null;
    const dismantle =
      dismantleValue === undefined
        ? fallback.dismantle
        : this.optionalNonNegativeInt(
            dismantleValue,
            '分解后单颗 Q币总数',
          );
    if (dismantle !== null && dismantle < directSingleQcoin) {
      this.fail(
        400,
        'DISMANTLE_BELOW_DROP',
        '分解后单颗 Q币总数不能小于本局掉落的单颗 Q币数量。分解所得 = 分解后单颗总数 − 本局掉落的单颗 Q币。',
      );
    }
    return { kills, dismantle };
  }

  /**
   * 索尔艾尔达碎片差值录入：开始/结束都必须是非负整数；结束小于开始时默认拒绝，
   * 仅当玩家明确确认按 0 处理时才允许保存（本局推导获取记 0，不写负数）。
   */
  private normalizeSolErda(
    input: {
      solErdaStart?: unknown;
      solErdaEnd?: unknown;
      solErdaClampZero?: unknown;
    },
    fallback: { start: number | null; end: number | null },
  ): { start: number | null; end: number | null } {
    const provided =
      input.solErdaStart !== undefined || input.solErdaEnd !== undefined;
    if (!provided) return { ...fallback };
    const startValue =
      input.solErdaStart === undefined ? fallback.start : input.solErdaStart;
    const endValue = input.solErdaEnd === undefined ? fallback.end : input.solErdaEnd;
    if (startValue === null && endValue === null) {
      return { start: null, end: null };
    }
    if (startValue === null || endValue === null) {
      this.fail(
        400,
        'SOL_ERDA_PAIR_REQUIRED',
        '索尔艾尔达碎片差值需要同时填写开始前数量和结束后数量。',
      );
    }
    if (
      typeof startValue !== 'number' ||
      !Number.isSafeInteger(startValue) ||
      startValue < 0 ||
      startValue > MAX_QUANTITY ||
      typeof endValue !== 'number' ||
      !Number.isSafeInteger(endValue) ||
      endValue < 0 ||
      endValue > MAX_QUANTITY
    ) {
      this.fail(
        400,
        'INVALID_SOL_ERDA_QUANTITY',
        '索尔艾尔达碎片的开始前数量与结束后数量都必须是非负整数。',
      );
    }
    if (endValue < startValue && input.solErdaClampZero !== true) {
      this.fail(
        400,
        'SOL_ERDA_DECREASED',
        '索尔艾尔达碎片结束数量小于开始数量（可能中途使用过）。请手动修正结束数量，或选择按 0 处理。',
      );
    }
    return { start: startValue, end: endValue };
  }

  /** 按当前会话的开始/结束数量，把索尔艾尔达碎片的本局获取写入掉落行（0 也明确记录）。 */
  private withSolErdaDerived(
    session: SessionRow,
    rows: NormalizedLoot[],
  ): NormalizedLoot[] {
    if (
      session.sol_erda_start_quantity === null ||
      session.sol_erda_end_quantity === null
    ) {
      return rows;
    }
    const resource = this.db
      .prepare("SELECT name FROM resources WHERE id = 'sol-erda-fragment'")
      .get() as unknown as { name: string } | undefined;
    const filtered = rows.filter(
      (row) => row.resourceId !== 'sol-erda-fragment',
    );
    if (!resource) return filtered;
    const gain = Math.max(
      0,
      session.sol_erda_end_quantity - session.sol_erda_start_quantity,
    );
    return [
      ...filtered,
      {
        resourceId: 'sol-erda-fragment',
        variantId: null,
        quantity: gain,
        faceValueSnapshot: null,
        normalizedQuantity: gain,
        resourceName: resource.name,
        variantLabel: null,
      },
    ];
  }

  private isSolErdaDelta(session: SessionRow): boolean {
    return (
      session.sol_erda_start_quantity !== null &&
      session.sol_erda_end_quantity !== null
    );
  }

  private setInventoryQuantity(
    resourceId: string,
    variantId: string | null,
    quantity: number,
  ): void {
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      this.fail(409, 'INVENTORY_INSUFFICIENT', '现有资源不足，本次操作未能保存。');
    }
    const current = this.db
      .prepare('SELECT id FROM inventory WHERE resource_id = ? AND variant_id IS ?')
      .get(resourceId, variantId) as unknown as { id: number } | undefined;
    const nowIso = this.nowIso();
    if (current) {
      this.db
        .prepare('UPDATE inventory SET quantity = ?, updated_at = ? WHERE id = ?')
        .run(quantity, nowIso, current.id);
    } else if (quantity > 0) {
      this.db
        .prepare(
          `INSERT INTO inventory (resource_id, variant_id, quantity, percent_millionths, updated_at)
           VALUES (?, ?, ?, NULL, ?)`,
        )
        .run(resourceId, variantId, quantity, nowIso);
    }
  }

  createSession(input: CreateSessionInput): SessionView {
    this.reconcileTimers();
    const activity = this.activityValue(input.activity);
    const open = this.db
      .prepare(
        "SELECT id, status FROM sessions WHERE status IN ('running', 'pending') LIMIT 1",
      )
      .get() as unknown as { id: string; status: SessionStatus } | undefined;
    if (open) {
      this.fail(
        409,
        'ACTIVE_SESSION_EXISTS',
        open.status === 'running'
          ? '当前有 1 局正在进行。请先结束当前活动并确认结算，再开始新的活动。'
          : '当前有 1 局等待补充并确认。请先确认上一局记录，再开始新的活动。',
      );
    }
    const openBoss = this.db
      .prepare("SELECT id FROM boss_records WHERE status = 'pending' LIMIT 1")
      .get() as unknown as { id: string } | undefined;
    if (openBoss) {
      this.fail(
        409,
        'ACTIVE_BOSS_EXISTS',
        '当前有 1 条 BOSS 记录等待确认。请先确认或放弃该 BOSS 记录，再开始刷怪或爬塔。',
      );
    }
    const settings = this.settingsRow();
    const step =
      input.roundingStepSeconds === undefined
        ? settings.defaultRoundingStepSeconds
        : input.roundingStepSeconds;
    const decimals =
      input.rateDecimals === undefined
        ? settings.defaultRateDecimals
        : input.rateDecimals;
    try {
      validateRounding(step, decimals);
    } catch (error) {
      if (error instanceof RuleError) this.fail(400, error.code, error.message);
      throw error;
    }
    const note = this.noteText(input.note);
    const loadout = this.loadoutSnapshotFor(input.loadoutSlot);
    const solErda = this.normalizeSolErda(input, { start: null, end: null });
    const now = this.now();
    const nowIso = new Date(now).toISOString();
    const id = randomUUID();

    let sceneId: string | null = null;
    let sceneName: string | null = null;
    let modeId: string | null = null;
    let modeName: string | null = null;
    let floorStart: number | null = null;
    let floorEnd: number | null = null;
    let status: SessionStatus;
    let startedAt = nowIso;
    let endedAt: string | null = null;
    let actualMs: number | null = null;
    let kills: number | null = null;
    let dismantle: number | null = null;

    if (activity === 'hunt') {
      const choice = this.activeHuntChoice(input.sceneId, input.modeId);
      ({ sceneId, sceneName, modeId, modeName } = choice);
      // 多次刷怪汇总不强制填写实际用时；留空记录为未记录，也不再设 99 分钟上限。
      if (input.durationSeconds !== undefined && input.durationSeconds !== null) {
        try {
          validateHuntDuration(input.durationSeconds);
        } catch (error) {
          if (error instanceof RuleError) this.fail(400, error.code, error.message);
          throw error;
        }
        actualMs = input.durationSeconds * 1000;
        const started = now - actualMs;
        if (!Number.isFinite(started) || Number.isNaN(new Date(started).getTime())) {
          this.fail(400, 'INVALID_DURATION', '刷怪实际用时超出可表示范围。');
        }
        startedAt = new Date(started).toISOString();
      }
      endedAt = nowIso;
      status = 'pending';
      const extras = this.validateHuntExtras(
        activity,
        input.monsterKills,
        input.dismantleTotalSingleQcoin,
        { kills: null, dismantle: null },
        0,
      );
      kills = extras.kills;
      dismantle = extras.dismantle;
    } else {
      if (
        (input.floorStart !== undefined && input.floorStart !== null) ||
        (input.floorEnd !== undefined && input.floorEnd !== null)
      ) {
        this.fail(
          400,
          'FLOORS_DEFERRED',
          '爬塔的楼层在计时结束、补充掉落时再填写。',
        );
      }
      if (input.durationSeconds !== undefined && input.durationSeconds !== null) {
        this.fail(400, 'DURATION_NOT_ALLOWED', '爬塔计时不需要预先填写时长。');
      }
      const extras = this.validateHuntExtras(
        activity,
        input.monsterKills,
        input.dismantleTotalSingleQcoin,
        { kills: null, dismantle: null },
        0,
      );
      dismantle = extras.dismantle;
      status = 'running';
    }

    this.db
      .prepare(
        `INSERT INTO sessions
          (id, activity, scene_id, scene_name, mode_id, mode_name, floor_start, floor_end,
           rounding_step_seconds, rate_decimals, started_at, ended_at, actual_ms, status, note,
           monster_kills, dismantle_total_single_qcoin,
           sol_erda_start_quantity, sol_erda_end_quantity,
           loadout_slot, loadout_name, loadout_note, loadout_panel_value, loadout_drop_rate_bp,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        activity,
        sceneId,
        sceneName,
        modeId,
        modeName,
        floorStart,
        floorEnd,
        step,
        decimals,
        startedAt,
        endedAt,
        actualMs,
        status,
        note,
        kills,
        dismantle,
        solErda.start,
        solErda.end,
        loadout.slot,
        loadout.name,
        loadout.note,
        loadout.panelValue,
        loadout.dropRateBp,
        nowIso,
        nowIso,
      );
    if (solErda.start !== null) {
      this.writeLoot(
        id,
        this.withSolErdaDerived(this.sessionRow(id)!, []),
      );
    }
    return this.getSession(id);
  }

  private normalizeLoot(
    session: SessionRow,
    entries: LootEntryInput[],
  ): NormalizedLoot[] {
    if (!Array.isArray(entries)) {
      this.fail(400, 'INVALID_LOOT', '物品记录必须是列表。');
    }
    if (entries.length > 500) {
      this.fail(400, 'TOO_MANY_LOOT_LINES', '一次提交的物品行过多。');
    }
    const resources = this.resourceViews();
    const resourceMap = new Map(resources.map((resource) => [resource.id, resource]));
    const existing = this.db
      .prepare('SELECT DISTINCT resource_id FROM loot_entries WHERE session_id = ?')
      .all(session.id) as unknown as { resource_id: string }[];
    const previouslyRecorded = new Set(existing.map((row) => row.resource_id));
    const seen = new Set<string>();
    const normalized: NormalizedLoot[] = [];
    const qcoinBuckets = new Map<
      string,
      { resource: ResourceView; rows: Map<string, number> }
    >();

    for (const entry of entries) {
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.resourceId !== 'string'
      ) {
        this.fail(400, 'INVALID_LOOT', '物品记录包含格式不正确的行。');
      }
      const resource = resourceMap.get(entry.resourceId);
      if (!resource) {
        this.fail(400, 'UNKNOWN_RESOURCE', '物品记录引用了不存在的物品。');
      }
      const canUseNow =
        resource.active && resource.scopes.includes(session.activity);
      if (!canUseNow && !previouslyRecorded.has(resource.id)) {
        this.fail(
          400,
          'RESOURCE_NOT_APPLICABLE',
          `“${resource.name}”不适用于本局活动，或已归档。`,
        );
      }
      const variantId = entry.variantId ?? null;
      const key = `${resource.id}|${variantId ?? ''}`;
      if (seen.has(key)) {
        this.fail(400, 'DUPLICATE_LOOT_LINE', `“${resource.name}”出现了重复记录。`);
      }
      seen.add(key);
      const quantity = entry.quantity;
      if (
        typeof quantity !== 'number' ||
        !Number.isInteger(quantity) ||
        quantity < 0 ||
        quantity > MAX_QUANTITY
      ) {
        this.fail(
          400,
          'INVALID_QUANTITY',
          `“${resource.name}”的数量必须是 0–${MAX_QUANTITY.toLocaleString('en-US')} 的整数。`,
        );
      }
      if (resource.kind === 'qcoin') {
        if (!variantId || typeof variantId !== 'string') {
          this.fail(400, 'QCOIN_VARIANT_REQUIRED', 'Q币必须按单颗、×10、×100规格分别记录。');
        }
        const bucket = qcoinBuckets.get(resource.id);
        if (bucket) {
          bucket.rows.set(variantId, quantity);
        } else {
          qcoinBuckets.set(resource.id, {
            resource,
            rows: new Map([[variantId, quantity]]),
          });
        }
      } else {
        if (variantId !== null) {
          this.fail(400, 'VARIANT_NOT_SUPPORTED', `“${resource.name}”不支持规格。`);
        }
        normalized.push({
          resourceId: resource.id,
          variantId: null,
          quantity,
          faceValueSnapshot: null,
          normalizedQuantity: quantity,
          resourceName: resource.name,
          variantLabel: null,
        });
      }
    }

    for (const { resource, rows } of qcoinBuckets.values()) {
      const expected = resource.variants;
      if (
        rows.size !== expected.length ||
        expected.some((variant) => !rows.has(variant.id))
      ) {
        this.fail(
          400,
          'QCOIN_VARIANTS_INCOMPLETE',
          '记录Q币时，请同时填写单颗、×10、×100三种规格；未获得的规格填 0。',
        );
      }
      let total = 0;
      for (const variant of expected) {
        const qty = rows.get(variant.id)!;
        const value = qty * variant.faceValue;
        if (!Number.isSafeInteger(value)) {
          this.fail(400, 'QUANTITY_OVERFLOW', 'Q币折算数量超出可安全记录的范围。');
        }
        total += value;
        if (!Number.isSafeInteger(total)) {
          this.fail(400, 'QUANTITY_OVERFLOW', 'Q币折算数量超出可安全记录的范围。');
        }
        normalized.push({
          resourceId: resource.id,
          variantId: variant.id,
          quantity: qty,
          faceValueSnapshot: variant.faceValue,
          normalizedQuantity: value,
          resourceName: resource.name,
          variantLabel: variant.label,
        });
      }
    }
    return normalized;
  }

  private writeLoot(sessionId: string, rows: NormalizedLoot[]): void {
    this.db.prepare('DELETE FROM loot_entries WHERE session_id = ?').run(sessionId);
    const insert = this.db.prepare(
      `INSERT INTO loot_entries
        (session_id, resource_id, variant_id, quantity, face_value_snapshot,
         normalized_quantity, resource_name_snapshot, variant_label_snapshot)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      insert.run(
        sessionId,
        row.resourceId,
        row.variantId,
        row.quantity,
        row.faceValueSnapshot,
        row.normalizedQuantity,
        row.resourceName,
        row.variantLabel,
      );
    }
  }

  private readNormalizedLootRows(sessionId: string): NormalizedLoot[] {
    const rows = this.db
      .prepare(
        `SELECT resource_id, variant_id, quantity, face_value_snapshot,
                normalized_quantity, resource_name_snapshot, variant_label_snapshot
         FROM loot_entries WHERE session_id = ? ORDER BY id`,
      )
      .all(sessionId) as unknown as {
      resource_id: string;
      variant_id: string | null;
      quantity: number;
      face_value_snapshot: number | null;
      normalized_quantity: number;
      resource_name_snapshot: string;
      variant_label_snapshot: string | null;
    }[];
    return rows.map((row) => ({
      resourceId: row.resource_id,
      variantId: row.variant_id,
      quantity: row.quantity,
      faceValueSnapshot: row.face_value_snapshot,
      normalizedQuantity: row.normalized_quantity,
      resourceName: row.resource_name_snapshot || row.resource_id,
      variantLabel: row.variant_label_snapshot,
    }));
  }

  /** 资源已从目录物理删除后，旧掉落行仍保留为不可编辑的快照。 */
  private withPreservedOrphans(
    sessionId: string,
    rows: NormalizedLoot[],
  ): NormalizedLoot[] {
    const currentIds = new Set(
      (
        this.db.prepare('SELECT id FROM resources').all() as unknown as {
          id: string;
        }[]
      ).map((row) => row.id),
    );
    const submitted = new Set(
      rows.map((row) => this.gainKey(row.resourceId, row.variantId)),
    );
    const old = this.readNormalizedLootRows(sessionId);
    const orphans = old.filter(
      (row) =>
        !currentIds.has(row.resourceId) &&
        !submitted.has(this.gainKey(row.resourceId, row.variantId)),
    );
    return orphans.length > 0 ? [...rows, ...orphans] : rows;
  }

  private directSingleQcoin(rows: NormalizedLoot[]): number {
    return (
      rows.find(
        (row) => row.resourceId === 'qcoin' && row.variantId === 'qcoin-1',
      )?.quantity ?? 0
    );
  }

  private gainKey(resourceId: string, variantId: string | null): string {
    return `${resourceId}|${variantId ?? ''}`;
  }

  /**
   * 把一局的掉落转成现有资源的增量。
   * 普通物品加原数量；Q币按各规格增加；分解所得单颗 Q币加到单颗规格。
   */
  private runGainVector(
    session: SessionRow,
    rows: NormalizedLoot[],
  ): Map<string, { resourceId: string; variantId: string | null; quantity: number }> {
    const gains = new Map<
      string,
      { resourceId: string; variantId: string | null; quantity: number }
    >();
    const currentIds = new Set(
      this.resourceViews().map((resource) => resource.id),
    );
    const add = (resourceId: string, variantId: string | null, quantity: number) => {
      if (quantity <= 0) return;
      const key = this.gainKey(resourceId, variantId);
      const current = gains.get(key);
      if (current) current.quantity += quantity;
      else gains.set(key, { resourceId, variantId, quantity });
    };
    for (const row of rows) {
      if (!currentIds.has(row.resourceId)) continue;
      const quantity =
        row.resourceId === 'qcoin' ? row.quantity : row.normalizedQuantity;
      add(row.resourceId, row.variantId, quantity);
    }
    if (session.dismantle_total_single_qcoin !== null) {
      add(
        'qcoin',
        'qcoin-1',
        session.dismantle_total_single_qcoin -
          this.directSingleQcoin(rows),
      );
    }
    return gains;
  }

  private applyInventoryGains(
    before: Map<string, { resourceId: string; variantId: string | null; quantity: number }>,
    after: Map<string, { resourceId: string; variantId: string | null; quantity: number }>,
  ): void {
    const keys = new Set([...before.keys(), ...after.keys()]);
    const resourceNames = new Map(
      this.resourceViews().map((resource) => [resource.id, resource.name]),
    );
    const find = this.db.prepare(
      'SELECT * FROM inventory WHERE resource_id = ? AND variant_id IS ?',
    );
    const update = this.db.prepare(
      'UPDATE inventory SET quantity = ?, updated_at = ? WHERE id = ?',
    );
    const insert = this.db.prepare(
      `INSERT INTO inventory (resource_id, variant_id, quantity, percent_millionths, updated_at)
       VALUES (?, ?, ?, NULL, ?)`,
    );
    const nowIso = this.nowIso();
    for (const key of keys) {
      const delta = (after.get(key)?.quantity ?? 0) - (before.get(key)?.quantity ?? 0);
      if (delta === 0) continue;
      const item = after.get(key) ?? before.get(key)!;
      const current = find.get(item.resourceId, item.variantId) as unknown as
        | InventoryRow
        | undefined;
      const next = (current?.quantity ?? 0) + delta;
      if (!Number.isSafeInteger(next)) {
        this.fail(400, 'QUANTITY_OVERFLOW', '现有资源数量超出可安全记录的范围。');
      }
      if (next < 0) {
        const label = resourceNames.get(item.resourceId) ?? item.resourceId;
        this.fail(
          409,
          'INVENTORY_INSUFFICIENT',
          `现有资源中的“${label}”不足以冲减本次修改。请先在“现有资源”页面调整，再保存修正。`,
        );
      }
      if (current) update.run(next, nowIso, current.id);
      else insert.run(item.resourceId, item.variantId, next, nowIso);
    }
  }

  saveSessionDetails(id: string, input: SaveDetailsInput): SessionView {
    this.reconcileTimers();
    const session = this.sessionRow(id);
    if (!session) this.fail(404, 'SESSION_NOT_FOUND', '找不到这一局记录。');
    if (session.status === 'completed') {
      this.fail(409, 'COMPLETED_IMMUTABLE', '已完成的一局请通过“修正记录”修改。');
    }
    if (session.status === 'void') {
      this.fail(409, 'SESSION_VOID', '已作废的记录不能再修改。');
    }
    const solErda = this.normalizeSolErda(input, {
      start: session.sol_erda_start_quantity,
      end: session.sol_erda_end_quantity,
    });
    const baseRows = this.withPreservedOrphans(
      id,
      this.normalizeLoot(session, input.entries),
    );
    const rows = this.withSolErdaDerived(
      {
        ...session,
        sol_erda_start_quantity: solErda.start,
        sol_erda_end_quantity: solErda.end,
      },
      baseRows,
    );
    const extras = this.validateHuntExtras(
      session.activity,
      input.monsterKills,
      input.dismantleTotalSingleQcoin,
      {
        kills: session.monster_kills,
        dismantle: session.dismantle_total_single_qcoin,
      },
      this.directSingleQcoin(rows),
    );
    this.transaction(() => {
      this.writeLoot(id, rows);
      this.db
        .prepare(
          `UPDATE sessions
           SET monster_kills = ?, dismantle_total_single_qcoin = ?, updated_at = ?,
               sol_erda_start_quantity = ?, sol_erda_end_quantity = ?
           WHERE id = ?`,
        )
        .run(
          extras.kills,
          extras.dismantle,
          this.nowIso(),
          solErda.start,
          solErda.end,
          id,
        );
    });
    return this.getSession(id);
  }

  replaceLoot(id: string, entries: LootEntryInput[]): SessionView {
    return this.saveSessionDetails(id, { entries });
  }

  stopSession(id: string): SessionView {
    this.reconcileTimers();
    const session = this.sessionRow(id);
    if (!session) this.fail(404, 'SESSION_NOT_FOUND', '找不到这一局记录。');
    if (session.status === 'pending' || session.status === 'completed') {
      return this.viewSession(session);
    }
    if (session.status === 'void') {
      this.fail(409, 'SESSION_VOID', '已作废的记录不能结束计时。');
    }
    const started = Date.parse(session.started_at);
    const elapsed = Math.max(0, this.now() - started);
    const endIso = new Date(started + elapsed).toISOString();
    const nowIso = this.nowIso();
    this.db
      .prepare(
        `UPDATE sessions
         SET status = 'pending', ended_at = ?, actual_ms = ?, auto_ended = 0, updated_at = ?
         WHERE id = ? AND status = 'running'`,
      )
      .run(endIso, elapsed, nowIso, id);
    return this.getSession(id);
  }

  finalizeSession(id: string): SessionView {
    this.reconcileTimers();
    const session = this.sessionRow(id);
    if (!session) this.fail(404, 'SESSION_NOT_FOUND', '找不到这一局记录。');
    if (session.status === 'completed') return this.viewSession(session);
    if (session.status === 'void') {
      this.fail(409, 'SESSION_VOID', '已作废的记录不能结算。');
    }
    if (session.status === 'running') {
      this.fail(409, 'TIMER_NOT_STOPPED', '请先结束计时，再确认掉落。');
    }
    if (session.activity === 'tower') {
      try {
        validateFloorRange(session.floor_start, session.floor_end);
      } catch (error) {
        if (error instanceof RuleError) this.fail(400, error.code, error.message);
        throw error;
      }
    }
    if (session.actual_ms === null && session.activity === 'tower') {
      this.fail(409, 'MISSING_ACTUAL_TIME', '这次爬塔缺少结束时间，请重新结束计时。');
    }
    let effective: number | null = null;
    if (session.actual_ms !== null) {
      try {
        effective = effectiveSeconds(session.actual_ms, session.rounding_step_seconds);
      } catch (error) {
        if (error instanceof RuleError) this.fail(400, error.code, error.message);
        throw error;
      }
    }
    if (session.activity === 'tower' && (effective === null || effective <= 0)) {
      this.fail(
        400,
        'ZERO_EFFECTIVE_DURATION',
        '按当前的取整单位，有效用时为 0，不能结算。请把取整单位调小后重试。',
      );
    }
    this.writeAutoBackup('finalize');
    const nowIso = this.nowIso();
    const rows = this.readNormalizedLootRows(id);
    if (
      session.dismantle_total_single_qcoin !== null &&
      session.dismantle_total_single_qcoin < this.directSingleQcoin(rows)
    ) {
      this.fail(
        400,
        'DISMANTLE_BELOW_DROP',
        '分解后单颗 Q币总数不能小于本局掉落的单颗 Q币数量。',
      );
    }
    const before = new Map<
      string,
      { resourceId: string; variantId: string | null; quantity: number }
    >();
    const after = this.runGainVector(session, rows);
    const solDelta = this.isSolErdaDelta(session);
    const solEnd = session.sol_erda_end_quantity;
    if (solDelta) after.delete(this.gainKey('sol-erda-fragment', null));
    this.transaction(() => {
      this.applyInventoryGains(before, after);
      if (solDelta && solEnd !== null) {
        // 差值模式：确认后现有资源同步为结束数量，而不是只累加推导获取。
        this.setInventoryQuantity('sol-erda-fragment', null, solEnd);
      }
      this.db
        .prepare(
          `UPDATE sessions
           SET status = 'completed', effective_seconds = ?, finalized_at = ?,
               inventory_applied = 1, updated_at = ?
           WHERE id = ? AND status = 'pending'`,
        )
        .run(effective, nowIso, nowIso, id);
    });
    return this.getSession(id);
  }

  private normalizeSessionSettings(
    session: SessionRow,
    input: UpdateSessionInput,
  ): {
    step: number;
    decimals: number;
    note: string;
    sceneId: string | null;
    sceneName: string | null;
    modeId: string | null;
    modeName: string | null;
    floorStart: number | null;
    floorEnd: number | null;
  } {
    const step =
      input.roundingStepSeconds === undefined
        ? session.rounding_step_seconds
        : input.roundingStepSeconds;
    const decimals =
      input.rateDecimals === undefined ? session.rate_decimals : input.rateDecimals;
    try {
      validateRounding(step, decimals);
    } catch (error) {
      if (error instanceof RuleError) this.fail(400, error.code, error.message);
      throw error;
    }
    const note =
      input.note === undefined ? session.note : this.noteText(input.note);
    let sceneId = session.scene_id;
    let sceneName = session.scene_name;
    let modeId = session.mode_id;
    let modeName = session.mode_name;
    let floorStart = session.floor_start;
    let floorEnd = session.floor_end;
    if (session.activity === 'hunt') {
      if (input.sceneId !== undefined || input.modeId !== undefined) {
        const choice = this.activeHuntChoice(
          input.sceneId === undefined ? session.scene_id : input.sceneId,
          input.modeId === undefined ? session.mode_id : input.modeId,
        );
        sceneId = choice.sceneId;
        sceneName = choice.sceneName;
        modeId = choice.modeId;
        modeName = choice.modeName;
      }
    } else if (input.floorStart !== undefined || input.floorEnd !== undefined) {
      if (session.status === 'running') {
        this.fail(
          400,
          'FLOORS_DEFERRED',
          '请在计时结束、补充掉落时再填写爬塔的结束层。',
        );
      }
      const end = input.floorEnd === undefined ? session.floor_end : input.floorEnd;
      const start = end === null ? null : 1;
      try {
        validateFloorRange(start ?? null, end ?? null);
      } catch (error) {
        if (error instanceof RuleError) this.fail(400, error.code, error.message);
        throw error;
      }
      floorStart = start ?? null;
      floorEnd = end ?? null;
    }
    return {
      step,
      decimals,
      note,
      sceneId,
      sceneName,
      modeId,
      modeName,
      floorStart,
      floorEnd,
    };
  }

  updateSession(id: string, input: UpdateSessionInput): SessionView {
    this.reconcileTimers();
    const session = this.sessionRow(id);
    if (!session) this.fail(404, 'SESSION_NOT_FOUND', '找不到这一局记录。');
    if (session.status === 'completed') {
      this.fail(409, 'COMPLETED_IMMUTABLE', '已完成的一局请通过“修正记录”修改。');
    }
    if (session.status === 'void') {
      this.fail(409, 'SESSION_VOID', '已作废的记录不能再修改。');
    }
    const values = this.normalizeSessionSettings(session, input);
    const solErda = this.normalizeSolErda(input, {
      start: session.sol_erda_start_quantity,
      end: session.sol_erda_end_quantity,
    });
    let actualMs = session.actual_ms;
    let endedAt = session.ended_at;
    if (input.durationSeconds !== undefined) {
      if (session.status !== 'pending') {
        this.fail(
          409,
          'DURATION_REQUIRES_PENDING',
          '只有待确认记录可以在结算前按截图校验后的用时修正；已完成记录请使用“修正记录”。',
        );
      }
      const duration = input.durationSeconds;
      if (duration === null) {
        if (session.activity !== 'hunt') {
          this.fail(400, 'INVALID_DURATION', '爬塔记录必须保留实际用时。');
        }
        actualMs = null;
      } else {
        if (
          typeof duration !== 'number' ||
          !Number.isSafeInteger(duration) ||
          duration <= 0
        ) {
          this.fail(400, 'INVALID_DURATION', '实际用时必须是大于 0 的整数秒。');
        }
        if (session.activity === 'hunt' && duration > HUNT_DURATION_LIMIT) {
          this.fail(400, 'DURATION_LIMIT', '刷怪实际用时超出可记录范围。');
        }
        actualMs = duration * 1000;
        const end = Date.parse(session.started_at) + actualMs;
        if (!Number.isFinite(end) || Number.isNaN(new Date(end).getTime())) {
          this.fail(400, 'INVALID_DURATION', '修正后的总用时超出可表示范围。');
        }
        endedAt = new Date(end).toISOString();
      }
    }
    const extras = this.validateHuntExtras(
      session.activity,
      input.monsterKills,
      input.dismantleTotalSingleQcoin,
      {
        kills: session.monster_kills,
        dismantle: session.dismantle_total_single_qcoin,
      },
      this.directSingleQcoin(this.readNormalizedLootRows(id)),
    );
    this.transaction(() => {
      this.db
        .prepare(
          `UPDATE sessions SET
            rounding_step_seconds = ?, rate_decimals = ?, note = ?,
            scene_id = ?, scene_name = ?, mode_id = ?, mode_name = ?,
            floor_start = ?, floor_end = ?, monster_kills = ?,
            dismantle_total_single_qcoin = ?, updated_at = ?,
            sol_erda_start_quantity = ?, sol_erda_end_quantity = ?,
            actual_ms = ?, ended_at = ?
           WHERE id = ?`,
        )
        .run(
          values.step,
          values.decimals,
          values.note,
          values.sceneId,
          values.sceneName,
          values.modeId,
          values.modeName,
          values.floorStart,
          values.floorEnd,
          extras.kills,
          extras.dismantle,
          this.nowIso(),
          solErda.start,
          solErda.end,
          actualMs,
          endedAt,
          id,
        );
      if (input.solErdaStart !== undefined || input.solErdaEnd !== undefined) {
        this.writeLoot(
          id,
          this.withSolErdaDerived(this.sessionRow(id)!, this.readNormalizedLootRows(id)),
        );
      }
    });
    return this.getSession(id);
  }

  correctSession(id: string, input: CorrectionInput): SessionView {
    this.reconcileTimers();
    const session = this.sessionRow(id);
    if (!session) this.fail(404, 'SESSION_NOT_FOUND', '找不到这一局记录。');
    if (session.status !== 'completed') {
      this.fail(409, 'NOT_COMPLETED', '只有已完成的记录才需要走“修正记录”。');
    }
    const reason = this.reasonText(input.reason);
    const before = this.viewSession(session);
    const values = this.normalizeSessionSettings(session, input);
    const solErda = this.normalizeSolErda(input, {
      start: session.sol_erda_start_quantity,
      end: session.sol_erda_end_quantity,
    });
    const oldRows = this.readNormalizedLootRows(id);
    let rows: NormalizedLoot[] = oldRows;
    if (input.entries !== undefined) {
      rows = this.withPreservedOrphans(
        id,
        this.normalizeLoot(session, input.entries),
      );
    }
    rows = this.withSolErdaDerived(
      {
        ...session,
        sol_erda_start_quantity: solErda.start,
        sol_erda_end_quantity: solErda.end,
      },
      rows,
    );
    const extras = this.validateHuntExtras(
      session.activity,
      input.monsterKills,
      input.dismantleTotalSingleQcoin,
      {
        kills: session.monster_kills,
        dismantle: session.dismantle_total_single_qcoin,
      },
      this.directSingleQcoin(rows),
    );
    const endedFromClock =
      session.ended_at && session.started_at
        ? Date.parse(session.ended_at) - Date.parse(session.started_at)
        : null;
    let actualMs =
      session.actual_ms ??
      (endedFromClock !== null && Number.isFinite(endedFromClock)
        ? endedFromClock
        : null);
    let endedAt = session.ended_at;
    if (input.durationSeconds !== undefined) {
      const duration = input.durationSeconds;
      if (duration === null) {
        if (session.activity !== 'hunt') {
          this.fail(400, 'INVALID_DURATION', '爬塔记录必须保留实际用时。');
        }
        actualMs = null;
      } else {
        if (
          typeof duration !== 'number' ||
          !Number.isSafeInteger(duration) ||
          duration <= 0
        ) {
          this.fail(400, 'INVALID_DURATION', '修正后的实际用时必须是大于 0 的整数秒。');
        }
        if (session.activity === 'hunt' && duration > HUNT_DURATION_LIMIT) {
          this.fail(
            400,
            'DURATION_LIMIT',
            '刷怪实际用时超出可记录范围。',
          );
        }
        actualMs = duration * 1000;
        const end = Date.parse(session.started_at) + actualMs;
        if (!Number.isFinite(end) || Number.isNaN(new Date(end).getTime())) {
          this.fail(400, 'INVALID_DURATION', '修正后的总用时超出可表示范围。');
        }
        endedAt = new Date(end).toISOString();
      }
    }
    if (
      session.activity === 'tower' &&
      (actualMs === null || !Number.isFinite(actualMs) || actualMs <= 0)
    ) {
      this.fail(
        400,
        'MISSING_ACTUAL_TIME',
        '这次爬塔缺少实际用时，请在修正时填写总用时。',
      );
    }
    let effective: number | null = null;
    if (actualMs !== null && Number.isFinite(actualMs) && actualMs > 0) {
      try {
        effective = effectiveSeconds(actualMs, values.step);
      } catch (error) {
        if (error instanceof RuleError) this.fail(400, error.code, error.message);
        throw error;
      }
    }
    if (session.activity === 'tower' && (effective === null || effective <= 0)) {
      this.fail(
        400,
        'ZERO_EFFECTIVE_DURATION',
        '修正后的有效用时为 0，不能保存。请把取整单位调小。',
      );
    }
    this.writeAutoBackup('correction');
    const nowIso = this.nowIso();
    let after: SessionView | null = null;
    this.transaction(() => {
      this.db
        .prepare(
          `UPDATE sessions SET
            rounding_step_seconds = ?, rate_decimals = ?, note = ?,
            scene_id = ?, scene_name = ?, mode_id = ?, mode_name = ?,
            floor_start = ?, floor_end = ?, monster_kills = ?,
            dismantle_total_single_qcoin = ?, actual_ms = ?, ended_at = ?,
            effective_seconds = ?, updated_at = ?,
            sol_erda_start_quantity = ?, sol_erda_end_quantity = ?
           WHERE id = ?`,
        )
        .run(
          values.step,
          values.decimals,
          values.note,
          values.sceneId,
          values.sceneName,
          values.modeId,
          values.modeName,
          values.floorStart,
          values.floorEnd,
          extras.kills,
          extras.dismantle,
          actualMs,
          endedAt,
          effective,
          nowIso,
          solErda.start,
          solErda.end,
          id,
        );
      this.writeLoot(id, rows);
      const updated = this.sessionRow(id)!;
      if (session.inventory_applied) {
        const solKey = this.gainKey('sol-erda-fragment', null);
        const beforeGains = this.runGainVector(session, oldRows);
        const afterGains = this.runGainVector(updated, rows);
        const oldSolGain = beforeGains.get(solKey)?.quantity ?? 0;
        const newSolGain = afterGains.get(solKey)?.quantity ?? 0;
        const oldDelta = this.isSolErdaDelta(session);
        const newDelta = this.isSolErdaDelta(updated);
        // 差值模式在结算时把碎片库存“同步为结束数量”；修正时只按结束数量的贡献差额调整。
        beforeGains.delete(solKey);
        afterGains.delete(solKey);
        this.applyInventoryGains(beforeGains, afterGains);
        const beforeContribution = oldDelta
          ? (session.sol_erda_end_quantity ?? 0)
          : oldSolGain;
        const afterContribution = newDelta
          ? (updated.sol_erda_end_quantity ?? 0)
          : newSolGain;
        if (beforeContribution !== afterContribution) {
          this.applyInventoryGains(
            new Map([
              [
                solKey,
                {
                  resourceId: 'sol-erda-fragment',
                  variantId: null,
                  quantity: beforeContribution,
                },
              ],
            ]),
            new Map([
              [
                solKey,
                {
                  resourceId: 'sol-erda-fragment',
                  variantId: null,
                  quantity: afterContribution,
                },
              ],
            ]),
          );
        }
      }
      after = this.viewSession(updated);
      this.db
        .prepare(
          `INSERT INTO corrections (session_id, reason, before_json, after_json, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          reason,
          JSON.stringify({ session: before }),
          JSON.stringify({ session: after }),
          nowIso,
        );
    });
    return this.getSession(id);
  }

  /**
   * 删除已完成的一局：不物理删除，只把记录归档为作废并回滚它写入的库存。
   * 所有库存变化和状态更新在同一事务内；库存不足时整笔失败且记录保持已完成。
   */
  deleteCompletedSession(id: string): { deleted: true; session: SessionView } {
    this.reconcileTimers();
    const session = this.sessionRow(id);
    if (!session) this.fail(404, 'SESSION_NOT_FOUND', '找不到这一局记录。');
    if (session.status === 'void' && session.inventory_applied === 0) {
      return { deleted: true, session: this.viewSession(session) };
    }
    if (session.status !== 'completed') {
      this.fail(409, 'NOT_COMPLETED', '只有已完成记录可以删除并回滚现有资源。');
    }
    const rows = this.readNormalizedLootRows(id);
    const gains = session.inventory_applied
      ? this.runGainVector(session, rows)
      : new Map<
          string,
          { resourceId: string; variantId: string | null; quantity: number }
        >();
    this.writeAutoBackup('delete');
    const nowIso = this.nowIso();
    this.transaction(() => {
      if (gains.size > 0) this.applyInventoryGains(gains, new Map());
      this.db
        .prepare(
          `UPDATE sessions
           SET status = 'void', inventory_applied = 0, void_reason = ?,
               voided_at = ?, updated_at = ?
           WHERE id = ? AND status = 'completed'`,
        )
        .run('已删除记录；记录快照保留为作废，已写入的现有资源已回滚。', nowIso, nowIso, id);
    });
    return { deleted: true, session: this.getSession(id) };
  }

  voidSession(id: string, reasonValue: unknown): SessionView {
    this.reconcileTimers();
    const session = this.sessionRow(id);
    if (!session) this.fail(404, 'SESSION_NOT_FOUND', '找不到这一局记录。');
    if (session.status === 'void') return this.viewSession(session);
    const reason = this.reasonText(reasonValue);
    const now = this.now();
    const nowIso = new Date(now).toISOString();
    let actualMs = session.actual_ms;
    let endedAt = session.ended_at;
    if (session.status === 'running') {
      const started = Date.parse(session.started_at);
      actualMs = Math.max(0, now - started);
      endedAt = new Date(started + actualMs).toISOString();
    }
    this.transaction(() => {
      if (session.status === 'completed' && session.inventory_applied) {
        const gains = this.runGainVector(
          session,
          this.readNormalizedLootRows(id),
        );
        this.applyInventoryGains(gains, new Map());
      }
      this.db
        .prepare(
          `UPDATE sessions
           SET status = 'void', void_reason = ?, voided_at = ?, ended_at = ?,
               actual_ms = ?, inventory_applied = 0, updated_at = ?
           WHERE id = ?`,
        )
        .run(reason, nowIso, endedAt, actualMs, nowIso, id);
    });
    return this.getSession(id);
  }

  private readGroupsForStats(
    sessions: SessionRow[],
    precision: number,
  ): StatsGroup[] {
    const resources = this.resourceViews();
    const hiddenIds = new Set(this.settingsRow().hiddenResourceIds);
    const resourceMap = new Map(resources.map((resource) => [resource.id, resource]));
    const globalVariants = this.db
      .prepare('SELECT * FROM resource_variants ORDER BY sort_order, id')
      .all() as unknown as VariantRow[];
    const sceneNames = new Map(
      this.sceneViews().map((scene) => [scene.id, scene.name]),
    );
    const modeNames = new Map(
      this.modeViews().map((mode) => [mode.id, mode.name]),
    );
    const lootBySession = new Map<string, LootRow[]>();
    if (sessions.length > 0) {
      const sessionIds = new Set(sessions.map((session) => session.id));
      const allLoot = this.db
        .prepare('SELECT * FROM loot_entries ORDER BY id')
        .all() as unknown as LootRow[];
      for (const row of allLoot) {
        if (!sessionIds.has(row.session_id)) continue;
        const list = lootBySession.get(row.session_id) ?? [];
        list.push(row);
        lootBySession.set(row.session_id, list);
      }
    }

    interface Bucket {
      activity: Activity;
      loadout: LoadoutSnapshotView | null;
      sceneId: string | null;
      modeId: string | null;
      floorStart: number | null;
      floorEnd: number | null;
      sessions: SessionRow[];
    }
    const buckets = new Map<string, Bucket>();
    for (const session of sessions) {
      const loadout: LoadoutSnapshotView | null =
        session.loadout_slot !== null && session.loadout_name !== null
          ? {
              slot: session.loadout_slot,
              name: session.loadout_name,
              note: session.loadout_note ?? '',
              panelValue: session.loadout_panel_value,
              dropRateBp: session.loadout_drop_rate_bp,
            }
          : null;
      const identity =
        session.activity === 'hunt'
          ? `hunt:${session.scene_id}:${session.mode_id}`
          : `tower:${session.floor_start}:${session.floor_end}`;
      const loadoutKey = loadout
        ? `${loadout.slot}:${loadout.name}:${loadout.panelValue ?? ''}:${loadout.dropRateBp ?? ''}`
        : 'none';
      const key = `${identity}|${loadoutKey}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          activity: session.activity,
          loadout,
          sceneId: session.scene_id,
          modeId: session.mode_id,
          floorStart: session.floor_start,
          floorEnd: session.floor_end,
          sessions: [],
        };
        buckets.set(key, bucket);
      }
      bucket.sessions.push(session);
    }

    const groups: StatsGroup[] = [];
    for (const [key, bucket] of buckets) {
      const groupLoot = bucket.sessions.flatMap(
        (session) => lootBySession.get(session.id) ?? [],
      );
      const recordedResources = new Set(groupLoot.map((row) => row.resource_id));
      if (
        bucket.sessions.some(
          (session) => session.dismantle_total_single_qcoin !== null,
        )
      ) {
        recordedResources.add('qcoin');
      }
      const applicable = resources.filter(
        (resource) =>
          !hiddenIds.has(resource.id) &&
          (recordedResources.has(resource.id) ||
            (resource.active && resource.scopes.includes(bucket.activity))),
      );
      const resourceStats: StatsResourceRow[] = applicable.map((resource) => {
        const lines = groupLoot.filter(
          (row) => row.resource_id === resource.id,
        );
        const recordedSessions = bucket.sessions.filter((session) =>
          lines.some((line) => line.session_id === session.id),
        );
        let directQuantity = 0;
        for (const line of lines) directQuantity += line.normalized_quantity;
        let dismantledQuantity = 0;
        const coverageSessions = [...recordedSessions];
        if (resource.kind === 'qcoin') {
          for (const session of bucket.sessions) {
            if (session.dismantle_total_single_qcoin === null) continue;
            const directSingle = lines
              .filter(
                (line) =>
                  line.session_id === session.id &&
                  line.variant_id === 'qcoin-1',
              )
              .reduce((sum, line) => sum + line.quantity, 0);
            const derived =
              session.dismantle_total_single_qcoin - directSingle;
            if (derived > 0) dismantledQuantity += derived;
            if (!recordedSessions.includes(session)) {
              coverageSessions.push(session);
            }
          }
        }
        const quantity = directQuantity + dismantledQuantity;
        if (!Number.isSafeInteger(quantity)) {
          this.fail(
            500,
            'STATS_OVERFLOW',
            `“${resource.name}”的累计数量超出可安全显示的范围。`,
          );
        }
        const usedEffectiveSeconds = coverageSessions.reduce(
          (sum, session) => sum + (session.effective_seconds ?? 0),
          0,
        );
        const rate =
          coverageSessions.length > 0 && usedEffectiveSeconds > 0
            ? flooredRate(quantity, usedEffectiveSeconds, precision)
            : null;
        const directEffectiveSeconds = recordedSessions.reduce(
          (sum, session) => sum + (session.effective_seconds ?? 0),
          0,
        );
        let variantRows: StatsVariantRow[] = [];
        if (resource.kind === 'qcoin') {
          const allVariants = globalVariants.filter(
            (variant) => variant.resource_id === resource.id,
          );
          variantRows = allVariants.map((variant) => {
            let variantQuantity = 0;
            for (const line of lines) {
              if (line.variant_id === variant.id) {
                variantQuantity += line.quantity;
              }
            }
            const variantRate =
              recordedSessions.length > 0 && directEffectiveSeconds > 0
                ? flooredRate(
                    variantQuantity,
                    directEffectiveSeconds,
                    precision,
                  )
                : null;
            return {
              id: variant.id,
              label: variant.label,
              faceValue: variant.face_value,
              quantity: variantQuantity,
              recordedCount: recordedSessions.length,
              usedEffectiveSeconds: directEffectiveSeconds,
              rate: variantRate,
            };
          });
        }
        return {
          resourceId: resource.id,
          name: resource.name,
          category: resource.category,
          kind: resource.kind,
          quantity,
          directQuantity,
          dismantledQuantity,
          recordedCount: coverageSessions.length,
          runCount: bucket.sessions.length,
          usedEffectiveSeconds,
          rate,
          variants: variantRows,
        };
      });

      resourceStats.sort((a, b) => {
        const left = resourceMap.get(a.resourceId)?.sortOrder ?? 0;
        const right = resourceMap.get(b.resourceId)?.sortOrder ?? 0;
        return left - right || a.name.localeCompare(b.name, 'zh-CN');
      });

      const sceneName = bucket.sceneId
        ? sceneNames.get(bucket.sceneId) ??
          bucket.sessions.find((item) => item.scene_name)?.scene_name ??
          null
        : null;
      const modeName = bucket.modeId
        ? modeNames.get(bucket.modeId) ??
          bucket.sessions.find((item) => item.mode_name)?.mode_name ??
          null
        : null;
      const killSessions = bucket.sessions.filter(
        (session) => session.monster_kills !== null,
      );
      const killsTotal = killSessions.reduce(
        (sum, session) => sum + (session.monster_kills ?? 0),
        0,
      );
      const killsEffectiveSeconds = killSessions.reduce(
        (sum, session) => sum + (session.effective_seconds ?? 0),
        0,
      );
      const killsRate =
        killSessions.length > 0 && killsEffectiveSeconds > 0
          ? flooredRate(killsTotal, killsEffectiveSeconds, precision)
          : null;
      groups.push({
        key,
        loadout: bucket.loadout,
        activity: bucket.activity,
        sceneId: bucket.sceneId,
        sceneName,
        modeId: bucket.modeId,
        modeName,
        floorStart: bucket.floorStart,
        floorEnd: bucket.floorEnd,
        runCount: bucket.sessions.length,
        totalActualMs: bucket.sessions.reduce(
          (sum, session) => sum + (session.actual_ms ?? 0),
          0,
        ),
        totalEffectiveSeconds: bucket.sessions.reduce(
          (sum, session) => sum + (session.effective_seconds ?? 0),
          0,
        ),
        killsTotal,
        killsRecordedCount: killSessions.length,
        killsRate,
        resources: resourceStats,
      });
    }

    groups.sort((a, b) => {
      if (a.activity !== b.activity) return a.activity === 'hunt' ? -1 : 1;
      if (a.activity === 'hunt') {
        const aScene = this.sceneViews().find((scene) => scene.id === a.sceneId);
        const bScene = this.sceneViews().find((scene) => scene.id === b.sceneId);
        const aMode = this.modeViews().find((mode) => mode.id === a.modeId);
        const bMode = this.modeViews().find((mode) => mode.id === b.modeId);
        return (
          (aScene?.sortOrder ?? 0) - (bScene?.sortOrder ?? 0) ||
          (aMode?.sortOrder ?? 0) - (bMode?.sortOrder ?? 0) ||
          (a.loadout?.slot ?? 99) - (b.loadout?.slot ?? 99) ||
          (a.loadout?.name ?? '').localeCompare(b.loadout?.name ?? '', 'zh-CN')
        );
      }
      return (
        (a.floorStart ?? 0) - (b.floorStart ?? 0) ||
        (a.floorEnd ?? 0) - (b.floorEnd ?? 0) ||
        (a.loadout?.slot ?? 99) - (b.loadout?.slot ?? 99) ||
        (a.loadout?.name ?? '').localeCompare(b.loadout?.name ?? '', 'zh-CN')
      );
    });
    return groups;
  }

  private readTimeGroupsForStats(
    sessions: SessionRow[],
    precision: number,
    grouping: NamedTimeGrouping,
    granularity: TimeGranularity = 'whole',
    countBucketSize = 1,
    singleDayStartMs?: number,
  ): StatsTimeGroup[] {
    const buckets = new Map<
      string,
      {
        label: string;
        startAt: string;
        endAt: string;
        sessions: SessionRow[];
      }
    >();
    const completionIso = (session: SessionRow) =>
      session.finalized_at ??
      session.ended_at ??
      session.updated_at ??
      session.started_at;
    const addBucket = (
      key: string,
      label: string,
      startAt: string,
      endAt: string,
      session?: SessionRow,
      replaceLabel = false,
    ) => {
      const existing = buckets.get(key);
      if (existing) {
        if (session) existing.sessions.push(session);
        if (replaceLabel) existing.label = label;
      } else {
        buckets.set(key, {
          label,
          startAt,
          endAt,
          sessions: session ? [session] : [],
        });
      }
    };
    const effectiveGranularity: TimeGranularity =
      grouping === 'day' ? granularity : 'whole';
    if (effectiveGranularity === 'count') {
      const ordered = [...sessions].sort(
        (a, b) =>
          completionIso(a).localeCompare(completionIso(b)) ||
          a.started_at.localeCompare(b.started_at) ||
          a.id.localeCompare(b.id),
      );
      for (let start = 0; start < ordered.length; start += countBucketSize) {
        const chunk = ordered.slice(start, start + countBucketSize);
        const first = start + 1;
        const last = start + chunk.length;
        buckets.set(`count:${first}-${last}`, {
          label: chunk.length === 1 ? `第${first}次` : `第${first}–${last}次`,
          startAt: completionIso(chunk[0]!),
          endAt: completionIso(chunk[chunk.length - 1]!),
          sessions: chunk,
        });
      }
    } else {
      const bucketGrouping = effectiveGranularity === 'hour' ? 'hour' : grouping;
      for (const session of sessions) {
        const bucket = localTimeBucket(completionIso(session), bucketGrouping);
        addBucket(
          bucket.key,
          bucket.label,
          bucket.startAt,
          bucket.endAt,
          session,
        );
      }
      if (effectiveGranularity === 'hour' && singleDayStartMs !== undefined) {
        for (let hour = 0; hour < 24; hour += 1) {
          const iso = new Date(singleDayStartMs + hour * 60 * 60 * 1000).toISOString();
          const bucket = localTimeBucket(iso, 'hour');
          addBucket(
            bucket.key,
            `${bucket.label.slice(11, 13)}时`,
            bucket.startAt,
            bucket.endAt,
            undefined,
            true,
          );
        }
      }
    }

    const resourceOrder = new Map(
      this.resourceViews().map((resource, index) => [resource.id, index]),
    );
    const timeGroups: StatsTimeGroup[] = [];
    for (const [key, bucket] of buckets) {
      const subGroups = this.readGroupsForStats(bucket.sessions, precision);
      const resources = new Map<string, StatsResourceRow>();
      for (const group of subGroups) {
        for (const row of group.resources) {
          const current = resources.get(row.resourceId);
          if (!current) {
            resources.set(row.resourceId, {
              ...row,
              variants: row.variants.map((variant) => ({ ...variant })),
            });
            continue;
          }
          current.quantity += row.quantity;
          current.directQuantity += row.directQuantity;
          current.dismantledQuantity += row.dismantledQuantity;
          current.recordedCount += row.recordedCount;
          current.usedEffectiveSeconds += row.usedEffectiveSeconds;
          for (const variant of row.variants) {
            const currentVariant = current.variants.find(
              (item) => item.id === variant.id,
            );
            if (!currentVariant) {
              current.variants.push({ ...variant });
            } else {
              currentVariant.quantity += variant.quantity;
              currentVariant.recordedCount += variant.recordedCount;
              currentVariant.usedEffectiveSeconds += variant.usedEffectiveSeconds;
            }
          }
        }
      }
      const resourceRows = [...resources.values()].sort(
        (a, b) =>
          (resourceOrder.get(a.resourceId) ?? Number.MAX_SAFE_INTEGER) -
            (resourceOrder.get(b.resourceId) ?? Number.MAX_SAFE_INTEGER) ||
          a.name.localeCompare(b.name, 'zh-CN'),
      );
      for (const row of resourceRows) {
        row.runCount = bucket.sessions.length;
        row.rate =
          row.recordedCount > 0 && row.usedEffectiveSeconds > 0
            ? flooredRate(row.quantity, row.usedEffectiveSeconds, precision)
            : null;
        for (const variant of row.variants) {
          variant.rate =
            variant.recordedCount > 0 && variant.usedEffectiveSeconds > 0
              ? flooredRate(variant.quantity, variant.usedEffectiveSeconds, precision)
              : null;
        }
      }

      const killSessions = bucket.sessions.filter(
        (session) => session.monster_kills !== null,
      );
      const killsTotal = killSessions.reduce(
        (sum, session) => sum + (session.monster_kills ?? 0),
        0,
      );
      const killsEffectiveSeconds = killSessions.reduce(
        (sum, session) => sum + (session.effective_seconds ?? 0),
        0,
      );
      timeGroups.push({
        key,
        label: bucket.label,
        startAt: bucket.startAt,
        endAt: bucket.endAt,
        runCount: bucket.sessions.length,
        totalActualMs: bucket.sessions.reduce(
          (sum, session) => sum + (session.actual_ms ?? 0),
          0,
        ),
        totalEffectiveSeconds: bucket.sessions.reduce(
          (sum, session) => sum + (session.effective_seconds ?? 0),
          0,
        ),
        killsTotal,
        killsRecordedCount: killSessions.length,
        killsRate:
          killSessions.length > 0 && killsEffectiveSeconds > 0
            ? flooredRate(killsTotal, killsEffectiveSeconds, precision)
            : null,
        resources: resourceRows,
      });
    }
    return timeGroups.sort((a, b) => a.startAt.localeCompare(b.startAt));
  }

  getStats(filters: StatsFilters = {}): StatsResponse {
    this.reconcileTimers();
    const timeGrouping = filters.timeGrouping ?? 'none';
    if (!['none', 'day', 'week', 'month'].includes(timeGrouping)) {
      this.fail(400, 'INVALID_TIME_GROUPING', '时间分组参数无效。');
    }
    const requestedGranularity = filters.timeGranularity ?? 'whole';
    if (!['whole', 'hour', 'count'].includes(requestedGranularity)) {
      this.fail(400, 'INVALID_TIME_GRANULARITY', '时间统计粒度参数无效。');
    }
    const requestedBucketSize = filters.countBucketSize ?? 1;
    if (
      !Number.isInteger(requestedBucketSize) ||
      requestedBucketSize < 1 ||
      requestedBucketSize > 100
    ) {
      this.fail(400, 'INVALID_COUNT_BUCKET', '每多少次分桶必须是 1–100 的整数。');
    }
    const timeGranularity: TimeGranularity =
      timeGrouping === 'day' ? requestedGranularity : 'whole';
    const countBucketSize =
      timeGranularity === 'count' ? requestedBucketSize : 1;
    const precision =
      filters.precision === undefined ? this.settingsRow().defaultRateDecimals : filters.precision;
    if (
      typeof precision !== 'number' ||
      !Number.isInteger(precision) ||
      precision < 0 ||
      precision > 6
    ) {
      this.fail(400, 'INVALID_RATE_DECIMALS', '均产小数位必须是 0–6 的整数。');
    }
    if (filters.activity && !['hunt', 'tower'].includes(filters.activity)) {
      this.fail(400, 'INVALID_ACTIVITY', '活动筛选无效。');
    }
    let fromMs: number | null = null;
    let toMs: number | null = null;
    if (filters.from) {
      const parsed = Date.parse(filters.from);
      if (!Number.isFinite(parsed)) {
        this.fail(400, 'INVALID_DATE', '开始日期无效。');
      }
      fromMs = parsed;
    }
    if (filters.to) {
      const parsed = Date.parse(filters.to);
      if (!Number.isFinite(parsed)) {
        this.fail(400, 'INVALID_DATE', '结束日期无效。');
      }
      toMs = parsed;
    }
    if (fromMs !== null && toMs !== null && fromMs >= toMs) {
      this.fail(400, 'INVALID_DATE_RANGE', '开始日期必须早于结束日期。');
    }
    for (const value of [filters.floorFrom, filters.floorTo]) {
      if (
        value !== undefined &&
        (!Number.isInteger(value) || value < 1 || value > MAX_FLOOR)
      ) {
        this.fail(400, 'INVALID_FLOOR_FILTER', '楼层筛选必须在 1–150 之间。');
      }
    }
    if (
      filters.floorFrom !== undefined &&
      filters.floorTo !== undefined &&
      filters.floorFrom > filters.floorTo
    ) {
      this.fail(400, 'INVALID_FLOOR_FILTER', '楼层筛选的起始值不能大于结束值。');
    }
    if (
      filters.loadoutSlot !== undefined &&
      (!Number.isInteger(filters.loadoutSlot) ||
        filters.loadoutSlot < 1 ||
        filters.loadoutSlot > 3)
    ) {
      this.fail(400, 'INVALID_LOADOUT_FILTER', '装备方案筛选无效。');
    }

    const all = this.db
      .prepare(
        "SELECT * FROM sessions WHERE status = 'completed' ORDER BY started_at DESC, id DESC",
      )
      .all() as unknown as SessionRow[];
    const selected = all.filter((session) => {
      if (filters.activity && session.activity !== filters.activity) return false;
      if (filters.sceneId && session.scene_id !== filters.sceneId) return false;
      if (filters.modeId && session.mode_id !== filters.modeId) return false;
      if (
        filters.loadoutSlot !== undefined &&
        session.loadout_slot !== filters.loadoutSlot
      ) {
        return false;
      }
      if (
        filters.floorFrom !== undefined ||
        filters.floorTo !== undefined
      ) {
        if (session.activity !== 'tower') return false;
        const start = session.floor_start ?? 0;
        const end = session.floor_end ?? 0;
        if (filters.floorFrom !== undefined && end < filters.floorFrom) return false;
        if (filters.floorTo !== undefined && start > filters.floorTo) return false;
      }
      if (fromMs !== null && Date.parse(session.started_at) < fromMs) return false;
      if (toMs !== null && Date.parse(session.started_at) >= toMs) return false;
      return true;
    });
    const groups = this.readGroupsForStats(selected, precision);
    let singleDayStartMs: number | undefined;
    if (
      timeGranularity === 'hour' &&
      fromMs !== null &&
      toMs !== null &&
      toMs - fromMs === 24 * 60 * 60 * 1000
    ) {
      const day = localTimeBucket(new Date(fromMs).toISOString(), 'day');
      if (Date.parse(day.startAt) === fromMs && Date.parse(day.endAt) === toMs) {
        singleDayStartMs = fromMs;
      }
    }
    const timeGroups =
      timeGrouping === 'none'
        ? []
        : this.readTimeGroupsForStats(
            selected,
            precision,
            timeGrouping,
            timeGranularity,
            countBucketSize,
            singleDayStartMs,
          );
    const bossEfficiencyMap = new Map<
      string,
      { resourceId: string; quantity: number; seconds: number; samples: number }
    >();
    const bossEfficiencyRows = this.db
      .prepare(
        `SELECT e.resource_id AS resourceId, e.normalized_quantity AS quantity,
                r.actual_ms AS actualMs
         FROM boss_records r
         JOIN boss_loot_entries e ON e.boss_record_id = r.id
         WHERE r.status = 'completed' AND r.actual_ms IS NOT NULL AND r.actual_ms > 0`,
      )
      .all() as unknown as { resourceId: string; quantity: number; actualMs: number }[];
    for (const row of bossEfficiencyRows) {
      const current = bossEfficiencyMap.get(row.resourceId) ?? {
        resourceId: row.resourceId,
        quantity: 0,
        seconds: 0,
        samples: 0,
      };
      current.quantity += row.quantity;
      current.seconds += row.actualMs / 1000;
      current.samples += 1;
      bossEfficiencyMap.set(row.resourceId, current);
    }
    return {
      precision,
      timeGrouping,
      timeGranularity,
      countBucketSize,
      groups,
      timeGroups,
      bossEfficiency: [...bossEfficiencyMap.values()],
      totals: {
        runCount: groups.reduce((sum, group) => sum + group.runCount, 0),
        totalActualMs: groups.reduce((sum, group) => sum + group.totalActualMs, 0),
        totalEffectiveSeconds: groups.reduce(
          (sum, group) => sum + group.totalEffectiveSeconds,
          0,
        ),
      },
    };
  }

  resetAllData(confirmation: unknown): { cleared: true } {
    if (typeof confirmation !== 'string' || confirmation.trim() !== '清除') {
      this.fail(
        400,
        'RESET_CONFIRMATION_REQUIRED',
        '请输入确认词“清除”后再执行。',
      );
    }
    const nowIso = this.nowIso();
    this.transaction(() => {
      for (const table of [...DB_TABLES].reverse()) {
        this.db.exec(`DELETE FROM ${table}`);
      }
      this.db.exec('DELETE FROM sqlite_sequence');
      seedDatabase(this.db, nowIso, false);
    });
    return { cleared: true };
  }

  getBackupDirectory(): string {
    return join(this.dataDir, 'backups');
  }

  listAutoBackups(): {
    directory: string;
    retention: number;
    entries: { name: string; size: number; modifiedAt: string; kind: string }[];
  } {
    const directory = this.getBackupDirectory();
    let names: string[] = [];
    try {
      names = readdirSync(directory).filter(
        (name) => name.startsWith('auto-before-') && name.endsWith('.json'),
      );
    } catch {
      names = [];
    }
    const entries = names
      .map((name) => {
        try {
          const info = statSync(join(directory, name));
          const match = name.match(/^auto-before-(finalize|correction|restore|delete)-/);
          return {
            name,
            size: info.size,
            modifiedAt: info.mtime.toISOString(),
            kind: match?.[1] ?? 'other',
          };
        } catch {
          return null;
        }
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .sort(
        (a, b) =>
          b.modifiedAt.localeCompare(a.modifiedAt) || b.name.localeCompare(a.name),
      );
    return { directory, retention: AUTO_BACKUP_RETENTION, entries };
  }

  private pruneAutoBackups(directory: string): void {
    let names: string[] = [];
    try {
      names = readdirSync(directory).filter(
        (name) => name.startsWith('auto-before-') && name.endsWith('.json'),
      );
    } catch {
      return;
    }
    const files = names
      .map((name) => {
        try {
          return { name, mtimeMs: statSync(join(directory, name)).mtimeMs };
        } catch {
          return null;
        }
      })
      .filter((entry): entry is { name: string; mtimeMs: number } => entry !== null)
      .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
    for (const extra of files.slice(AUTO_BACKUP_RETENTION)) {
      try {
        unlinkSync(join(directory, extra.name));
      } catch {
        // 清理失败不影响已经完成的备份/恢复操作。
      }
    }
  }

  private writeAutoBackup(kind: 'finalize' | 'correction' | 'restore' | 'delete'): void {
    const directory = this.getBackupDirectory();
    mkdirSync(directory, { recursive: true });
    const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, '-');
    let file = join(directory, `auto-before-${kind}-${stamp}.json`);
    let suffix = 1;
    while (existsSync(file)) {
      file = join(directory, `auto-before-${kind}-${stamp}-${suffix}.json`);
      suffix += 1;
    }
    writeFileSync(file, JSON.stringify(this.createBackup(), null, 2), 'utf8');
    this.pruneAutoBackups(directory);
  }

  private rowsOf(table: string): Record<string, unknown>[] {
    return this.db.prepare(`SELECT * FROM ${table}`).all() as unknown as Record<
      string,
      unknown
    >[];
  }

  createBackup(): BackupFile {
    const data: Record<string, Record<string, unknown>[]> = {};
    for (const table of DB_TABLES) {
      data[table] = this.rowsOf(table);
    }
    return {
      format: 'gmsrq-backup',
      version: BACKUP_VERSION,
      exportedAt: new Date(this.now()).toISOString(),
      appVersion: this.appVersion,
      data,
    };
  }

  private tableColumns(table: string): string[] {
    const columns = this.db
      .prepare(`PRAGMA table_info(${table})`)
      .all() as unknown as { name: string }[];
    return columns.map((column) => column.name);
  }

  /**
   * 旧备份没有实例表。恢复前按备份内的旧强化记录补出类型、默认实例和 instance_id，
   * 这样仍然可以用当前带 NOT NULL/外键约束的表结构读取 v1–v4 备份。
   */
  private restoreDataForV5(
    data: Record<string, unknown>,
    version: number,
  ): Record<string, Record<string, unknown>[]> {
    const copy: Record<string, Record<string, unknown>[]> = {};
    for (const table of DB_TABLES) {
      const rows = data[table];
      copy[table] = Array.isArray(rows)
        ? rows.map((row) => ({ ...(row as LooseRow) }))
        : [];
    }
    if (version >= 6) return copy;
    const archiveHologramInstances = () => {
      const hologramIds = new Set(
        (copy.equipment_items ?? [])
          .filter((item) => Number(item.is_hologram ?? 0) === 1)
          .map((item) => String(item.id)),
      );
      for (const instance of copy.equipment_instances ?? []) {
        if (hologramIds.has(String(instance.type_id))) instance.archived = 1;
      }
    };
    if (version === 5) {
      // v5 的全息强化记录仍引用自动生成的备件；v6 起统一不进入备件层。
      for (const record of copy.forge_records ?? []) {
        if (Number(record.is_hologram ?? 0) === 1) record.instance_id = null;
      }
      archiveHologramInstances();
      return copy;
    }

    const equipment = copy.equipment_items ?? [];
    const records = copy.forge_records ?? [];
    const removedNames = new Set([
      '永恒混沌漆黑饰品箱',
      '辉耀箱子：上四',
      '辉耀箱子：下三',
      '诺斯的花卉宝石',
    ]);
    const byId = new Map<string, LooseRow>();
    for (const item of equipment) {
      if (removedNames.has(String(item.name ?? ''))) item.is_consumable = 1;
      byId.set(String(item.id), item);
    }
    const groups = new Map<string, LooseRow[]>();
    for (const record of records) {
      const typeId = String(record.equipment_id ?? '');
      if (!byId.has(typeId)) {
        const created = String(record.created_at ?? '1970-01-01T00:00:00.000Z');
        const updated = String(record.updated_at ?? created);
        const restored: LooseRow = {
          id: typeId,
          name: String(record.equipment_name ?? typeId),
          cost_resource_id:
            record.resource_id === 'mapae-fragment' ? 'mapae-fragment' : 'qcoin',
          is_hologram: record.is_hologram ?? 0,
          is_custom: 1,
          image: record.equipment_image ?? null,
          created_at: created,
          updated_at: updated,
          is_consumable: 0,
          archived_at: updated,
        };
        equipment.push(restored);
        byId.set(typeId, restored);
      }
      const list = groups.get(typeId) ?? [];
      list.push(record);
      groups.set(typeId, list);
    }
    const instances: LooseRow[] = [];
    for (const [typeId, typeRecords] of groups) {
      const type = byId.get(typeId)!;
      const instanceId = `legacy-${typeId}-1`;
      instances.push({
        id: instanceId,
        type_id: typeId,
        label: `${String(type.name ?? typeId)} #1`,
        seq: 1,
        status: 'in_use',
        current_star: 0,
        potential_tier: '',
        note: '',
        archived:
          Number(type.is_consumable ?? 0) === 1 || type.archived_at != null ? 1 : 0,
        created_at: typeRecords.reduce(
          (min, record) =>
            String(record.created_at ?? '') < min
              ? String(record.created_at ?? '')
              : min,
          String(typeRecords[0]?.created_at ?? '1970-01-01T00:00:00.000Z'),
        ),
        updated_at: typeRecords.reduce(
          (max, record) =>
            String(record.updated_at ?? '') > max
              ? String(record.updated_at ?? '')
              : max,
          String(typeRecords[0]?.updated_at ?? '1970-01-01T00:00:00.000Z'),
        ),
      });
      for (const record of typeRecords) record.instance_id = instanceId;
    }
    for (const record of copy.forge_records ?? []) {
      if (Number(record.is_hologram ?? 0) === 1) record.instance_id = null;
    }
    copy.equipment_instances = instances;
    archiveHologramInstances();
    return copy;
  }

  restoreBackup(parsed: unknown): { restored: true; counts: Record<string, number> } {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      this.fail(400, 'INVALID_BACKUP', '这不是有效的 Quanah Tracker 备份文件。');
    }
    const backup = parsed as Partial<BackupFile>;
    if (
      backup.format !== 'gmsrq-backup' ||
      (backup.version !== 1 &&
        backup.version !== 2 &&
        backup.version !== 3 &&
        backup.version !== 4 &&
        backup.version !== 5 &&
        backup.version !== 6 &&
        backup.version !== 7)
    ) {
      this.fail(400, 'UNSUPPORTED_BACKUP', '备份格式或版本不受支持。');
    }
    if (!backup.data || typeof backup.data !== 'object' || Array.isArray(backup.data)) {
      this.fail(400, 'INVALID_BACKUP', '备份缺少数据区。');
    }
    for (const table of DB_TABLES) {
      const rows = (backup.data as Record<string, unknown>)[table];
      const optionalOldTable =
        (backup.version === 1 && (table === 'inventory' || table === 'loadouts')) ||
        (backup.version <= 3 &&
          (table === 'boss_records' ||
            table === 'boss_loot_entries' ||
            table === 'equipment_items' ||
            table === 'forge_records' ||
            table === 'forge_nodes')) ||
        (backup.version < 5 &&
          (table === 'inventory_consumptions' || table === 'equipment_instances')) ||
        (backup.version < 6 && table === 'inventory_exchanges');
      if (rows === undefined && optionalOldTable) continue;
      if (!Array.isArray(rows)) {
        this.fail(400, 'INVALID_BACKUP', `备份缺少 ${table} 数据。`);
      }
      for (const row of rows) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
          this.fail(400, 'INVALID_BACKUP', `备份中 ${table} 含格式不正确的行。`);
        }
      }
    }
    const restoreData = this.restoreDataForV5(
      backup.data as Record<string, unknown>,
      backup.version!,
    );
    // 先写自动备份，再在单一事务中替换全部表。任何约束或校验失败都会回滚。
    this.writeAutoBackup('restore');

    const counts: Record<string, number> = {};
    try {
      this.transaction(() => {
        for (const table of [...DB_TABLES].reverse()) {
          this.db.exec(`DELETE FROM ${table}`);
        }
        this.db.exec('DELETE FROM sqlite_sequence');
        for (const table of DB_TABLES) {
          const allowed = new Set(this.tableColumns(table));
          const rows = (restoreData[table] ?? []) as LooseRow[];
          counts[table] = rows.length;
          for (const row of rows) {
            const keys = Object.keys(row);
            for (const key of keys) {
              if (!allowed.has(key)) {
                this.fail(
                  400,
                  'INVALID_BACKUP',
                  `备份的 ${table} 含有未知字段 ${key}。`,
                );
              }
            }
            if (keys.length === 0) {
              this.db.prepare(`INSERT INTO ${table} DEFAULT VALUES`).run();
              continue;
            }
            const columns = keys
              .map((key) => `"${key.replaceAll('"', '""')}"`)
              .join(', ');
            const placeholders = keys.map(() => '?').join(', ');
            this.db
              .prepare(`INSERT INTO ${table} (${columns}) VALUES (${placeholders})`)
            .run(...keys.map((key) => row[key] as never));
          }
        }
        ensureDefaultSettings(this.db);
        ensureLoadouts(this.db, new Date(this.now()).toISOString());
        upgradeCatalogToV2(this.db, new Date(this.now()).toISOString());
        upgradeCatalogToV3(this.db, new Date(this.now()).toISOString());
        upgradeCatalogToV4(this.db, new Date(this.now()).toISOString());
        upgradeCatalogToV5(this.db, new Date(this.now()).toISOString());
        ensureForgeCatalog(this.db, new Date(this.now()).toISOString());
        upgradeCatalogToV6(this.db, new Date(this.now()).toISOString());
        upgradeCatalogToV7(this.db, new Date(this.now()).toISOString());
        upgradeCatalogToV8(this.db, new Date(this.now()).toISOString());
        purgeRemovedResources(this.db);
        normalizeTowerFloorStarts(this.db);
        const fkProblems = this.db.prepare('PRAGMA foreign_key_check').all();
        if (fkProblems.length > 0) {
          this.fail(400, 'BROKEN_BACKUP', '备份中的记录引用不完整，已取消恢复。');
        }
        const settings = this.settingsRow();
        if (
          settings.defaultRoundingStepSeconds < 1 ||
          settings.defaultRateDecimals < 0
        ) {
          this.fail(400, 'INVALID_BACKUP', '备份中的默认设置无效。');
        }
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        400,
        'INVALID_BACKUP',
        '备份数据未通过校验，已取消恢复，当前数据没有改变。',
      );
    }
    this.enforceSingleOpenSession();
    this.reconcileTimers();
    return { restored: true, counts };
  }
}
