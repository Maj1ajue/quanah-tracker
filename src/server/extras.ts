import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  BOSSES,
  BOSS_DROP_RESOURCE_IDS,
  actualPresetRateBp,
  findBoss,
  findBossDifficulty,
  presetDropRateBp,
  type BossDifficulty,
  type BossDropLineInput,
  type BossDropLineView,
  type BossDropStat,
  type BossRateMode,
  type BossRecordInput,
  type BossRecordView,
  type BossStatsBucket,
  type BossStatsFilters,
  type BossStatsResponse,
} from '../shared/boss.ts';
import {
  DEFAULT_GENERIC_EQUIPMENT_IDS,
  FORGE_TYPES,
  forgeCurrencyTotals,
  type ForgeCurrencyTotals,
  type ForgeEquipmentInput,
  type ForgeEquipmentSummary,
  type ForgeEquipmentView,
  type ForgeNodeInput,
  type ForgeNodeView,
  type ForgeRecordInput,
  type ForgeRecordView,
  type ForgeStatsFilters,
  type ForgeStatsResponse,
  type ForgeType,
  type ForgeTypeSummary,
} from '../shared/forge.ts';
import { AppError } from './service.ts';
import type {
  BossTicketConsumptionDetail,
  ForgeConsumptionDetail,
  ResourceLedgerEntry,
  ResourceLedgerResponse,
} from '../shared/types.ts';

interface BossRow {
  id: string;
  boss_id: string;
  boss_name: string;
  boss_english_name: string;
  difficulty: BossDifficulty;
  difficulty_name: string;
  clears: number;
  ticket_resource_id: 'silver-ticket' | 'gold-ticket';
  ticket_per_clear: number;
  tickets_default: number;
  tickets_used: number;
  tickets_manual: number;
  actual_ms: number | null;
  loadout_slot: number | null;
  loadout_name: string | null;
  loadout_note: string | null;
  loadout_panel_value: number | null;
  loadout_drop_rate_bp: number | null;
  note: string;
  status: 'pending' | 'completed' | 'void';
  inventory_applied: number;
  created_at: string;
  updated_at: string;
  finalized_at: string | null;
  void_reason: string | null;
  voided_at: string | null;
}

interface BossLootRow {
  id: number;
  boss_record_id: string;
  resource_id: string;
  variant_id: string | null;
  quantity: number;
  normalized_quantity: number;
  face_value_snapshot: number | null;
  resource_name_snapshot: string;
  variant_label_snapshot: string | null;
  drop_clears: number | null;
  manual_base_rate_bp: number | null;
}

interface ForgeEquipmentRow {
  id: string;
  name: string;
  cost_resource_id: 'qcoin' | 'mapae-fragment';
  is_hologram: number;
  is_custom: number;
  image: string | null;
  created_at: string;
  updated_at: string;
}

interface ForgeRecordRow {
  id: string;
  equipment_id: string;
  equipment_name: string;
  equipment_image: string | null;
  is_hologram: number;
  resource_id: 'qcoin' | 'mapae-fragment';
  type: ForgeType;
  note: string;
  initial_quantity: number;
  total_consumed: number;
  created_at: string;
  updated_at: string;
}

interface ForgeNodeRow {
  record_id: string;
  seq: number;
  name: string;
  remaining: number;
  interval_consumed: number;
  cumulative_consumed: number;
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function percentText(rate: number | null): string {
  return rate === null ? '' : (rate * 100).toFixed(4).replace(/\.?0+$/, '');
}

const BOSS_DROP_INDEX = new Map<string, number>(
  BOSS_DROP_RESOURCE_IDS.map((id, index) => [id, index]),
);

export class Extras {
  private db: DatabaseSync;
  private now: () => number;

  constructor(db: DatabaseSync, options: { now?: () => number } = {}) {
    this.db = db;
    this.now = options.now ?? (() => Date.now());
  }

  private fail(status: number, code: string, message: string): never {
    throw new AppError(status, code, message);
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

  private optionalInt(
    value: unknown,
    label: string,
    min = 0,
    max = Number.MAX_SAFE_INTEGER,
  ): number | null {
    if (value === undefined || value === null || value === '') return null;
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < min ||
      value > max
    ) {
      this.fail(400, 'INVALID_NUMBER', `${label}必须是整数。`);
    }
    return value;
  }

  // ---------------------------------------------------------------------------
  // BOSS
  // ---------------------------------------------------------------------------

  private bossRow(id: string): BossRow | undefined {
    return this.db.prepare('SELECT * FROM boss_records WHERE id = ?').get(id) as
      | BossRow
      | undefined;
  }

  private bossLootRows(id: string): BossLootRow[] {
    return this.db
      .prepare('SELECT * FROM boss_loot_entries WHERE boss_record_id = ? ORDER BY id')
      .all(id) as unknown as BossLootRow[];
  }

  private viewBossLoot(row: BossRow, line: BossLootRow): BossDropLineView {
    const preset = presetDropRateBp(row.boss_id, row.difficulty, line.resource_id);
    const manual = line.manual_base_rate_bp;
    const baseRateBp = manual !== null ? manual : preset;
    const fallback = line.drop_clears === null;
    const resolvedDropClears =
      line.drop_clears ?? Math.min(line.normalized_quantity, row.clears);
    return {
      resourceId: line.resource_id,
      variantId: line.variant_id,
      resourceName: line.resource_name_snapshot || line.resource_id,
      variantLabel: line.variant_label_snapshot,
      quantity: line.quantity,
      normalizedQuantity: line.normalized_quantity,
      faceValue: line.face_value_snapshot,
      dropClears: line.drop_clears,
      resolvedDropClears,
      dropClearsFallback: fallback,
      manualBaseRateBp: manual,
      baseRateBp,
      baseRateSource: manual !== null ? 'manual' : preset !== null ? 'preset' : 'unknown',
    };
  }

  private viewBossRecord(row: BossRow): BossRecordView {
    const loot = this.bossLootRows(row.id)
      .map((line) => this.viewBossLoot(row, line))
      .sort(
        (a, b) =>
          (BOSS_DROP_INDEX.get(a.resourceId) ?? 999) -
          (BOSS_DROP_INDEX.get(b.resourceId) ?? 999),
      );
    return {
      id: row.id,
      bossId: row.boss_id,
      bossName: row.boss_name,
      bossEnglishName: row.boss_english_name,
      difficulty: row.difficulty,
      difficultyName: row.difficulty_name,
      clears: row.clears,
      ticketResourceId: row.ticket_resource_id,
      ticketPerClear: row.ticket_per_clear,
      ticketsDefault: row.tickets_default,
      ticketsUsed: row.tickets_used,
      ticketsManual: row.tickets_manual === 1,
      actualMs: row.actual_ms,
      loadout:
        row.loadout_slot === null
          ? null
          : {
              slot: row.loadout_slot,
              name: row.loadout_name ?? '',
              note: row.loadout_note ?? '',
              panelValue: row.loadout_panel_value,
              dropRateBp: row.loadout_drop_rate_bp,
            },
      note: row.note,
      status: row.status,
      inventoryApplied: row.inventory_applied === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      finalizedAt: row.finalized_at,
      voidReason: row.void_reason,
      voidedAt: row.voided_at,
      loot,
    };
  }

  listBossRecords(): BossRecordView[] {
    const rows = this.db
      .prepare('SELECT * FROM boss_records ORDER BY created_at DESC, id DESC')
      .all() as unknown as BossRow[];
    return rows.map((row) => this.viewBossRecord(row));
  }

  getBossRecord(id: string): BossRecordView {
    const row = this.bossRow(id);
    if (!row) this.fail(404, 'BOSS_RECORD_NOT_FOUND', '找不到这条 BOSS 记录。');
    return this.viewBossRecord(row);
  }

  private loadoutSnapshot(slotValue: unknown) {
    let slot: number | null =
      slotValue === undefined || slotValue === null ? null : Number(slotValue);
    if (slot === null) {
      const row = this.db
        .prepare("SELECT value FROM settings WHERE key = 'activeLoadoutSlot'")
        .get() as unknown as { value: string } | undefined;
      slot = Number(row?.value ?? 1);
    }
    if (!Number.isInteger(slot) || slot < 1 || slot > 3) {
      this.fail(400, 'INVALID_LOADOUT', '装备方案槽位必须是 1–3。');
    }
    const row = this.db.prepare('SELECT * FROM loadouts WHERE slot = ?').get(slot) as
      | {
          slot: number;
          name: string;
          note: string;
          panel_value: number | null;
          drop_rate_bp: number | null;
        }
      | undefined;
    if (!row) this.fail(400, 'INVALID_LOADOUT', '装备方案不存在。');
    return {
      slot: row.slot,
      name: row.name,
      note: row.note,
      panelValue: row.panel_value,
      dropRateBp: row.drop_rate_bp,
    };
  }

  private normalizeBossEntries(
    clears: number,
    entriesValue: unknown,
  ): {
    resourceId: string;
    variantId: string | null;
    name: string;
    variantLabel: string | null;
    quantity: number;
    normalizedQuantity: number;
    faceValue: number | null;
    dropClears: number | null;
    manualBaseRateBp: number | null;
  }[] {
    if (!Array.isArray(entriesValue)) {
      this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落记录必须是列表。');
    }
    if (entriesValue.length > 200) {
      this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落记录行数过多。');
    }
    const allowed = new Set<string>(BOSS_DROP_RESOURCE_IDS);
    const seen = new Set<string>();
    return entriesValue.map((raw) => {
      if (!raw || typeof raw !== 'object') {
        this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落行格式无效。');
      }
      const entry = raw as BossDropLineInput;
      if (typeof entry.resourceId !== 'string' || !allowed.has(entry.resourceId)) {
        this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落只能记录 BOSS 掉落物品。');
      }
      const resource = this.db
        .prepare('SELECT id, name, kind FROM resources WHERE id = ?')
        .get(entry.resourceId) as
        | { id: string; name: string; kind: string }
        | undefined;
      if (!resource) this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落物品不存在。');
      const variantId = entry.variantId ?? null;
      let name = resource.name;
      let faceValue: number | null = null;
      let variantLabel: string | null = null;
      if (variantId !== null) {
        const variant = this.db
          .prepare(
            'SELECT label, face_value FROM resource_variants WHERE id = ? AND resource_id = ?',
          )
          .get(variantId, resource.id) as
          | { label: string; face_value: number }
          | undefined;
        if (!variant) {
          this.fail(400, 'INVALID_VARIANT', 'BOSS 掉落物品规格不存在。');
        }
        variantLabel = variant.label;
        faceValue = variant.face_value;
      }
      if (
        typeof entry.quantity !== 'number' ||
        !Number.isSafeInteger(entry.quantity) ||
        entry.quantity < 0
      ) {
        this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落数量必须是非负整数。');
      }
      const key = `${resource.id}|${variantId ?? ''}`;
      if (seen.has(key)) {
        this.fail(400, 'DUPLICATE_BOSS_LOOT', 'BOSS 掉落记录含重复行。');
      }
      seen.add(key);
      const normalizedQuantity = entry.quantity * (faceValue ?? 1);
      let dropClears = this.optionalInt(
        entry.dropClears,
        '有掉落通关次数',
        0,
        clears,
      );
      if (clears === 1) {
        dropClears = normalizedQuantity > 0 ? 1 : 0;
      } else if (dropClears !== null && dropClears > normalizedQuantity) {
        this.fail(
          400,
          'INVALID_DROP_CLEARS',
          '有掉落通关次数不能大于该物品的总件数。',
        );
      }
      const manualBaseRateBp = this.optionalInt(
        entry.manualBaseRateBp,
        '手动基础掉率',
        0,
        10_000,
      );
      return {
        resourceId: resource.id,
        variantId,
        name,
        variantLabel,
        quantity: entry.quantity,
        normalizedQuantity,
        faceValue,
        dropClears,
        manualBaseRateBp,
      };
    });
  }

  createBossRecord(input: BossRecordInput): BossRecordView {
    if (!input || typeof input !== 'object') {
      this.fail(400, 'INVALID_BOSS_RECORD', 'BOSS 记录格式无效。');
    }
    const open = this.db
      .prepare(
        "SELECT id, status FROM sessions WHERE status IN ('running', 'pending') LIMIT 1",
      )
      .get() as unknown as { id: string; status: string } | undefined;
    if (open) {
      this.fail(
        409,
        'ACTIVE_SESSION_EXISTS',
        open.status === 'running'
          ? '当前有 1 局正在进行。请先结束当前活动并确认结算，再记录 BOSS。'
          : '当前有 1 局等待补充并确认。请先确认上一局记录，再记录 BOSS。',
      );
    }
    const pending = this.db
      .prepare("SELECT id FROM boss_records WHERE status = 'pending' LIMIT 1")
      .get();
    if (pending) {
      this.fail(409, 'ACTIVE_BOSS_EXISTS', '当前有 1 条 BOSS 记录等待确认。请先确认或放弃它。');
    }
    const found = findBossDifficulty(String(input.bossId ?? ''), String(input.difficulty ?? ''));
    if (!found) this.fail(400, 'INVALID_BOSS', '请选择有效的 BOSS 与难度。');
    const clears = this.optionalInt(input.clears, '通过次数', 1, 100_000);
    if (clears === null) this.fail(400, 'INVALID_CLEARS', '通过次数必须大于 0。');
    const defaultTickets = clears * found.difficulty.ticketsPerClear;
    const providedTickets = this.optionalInt(input.ticketsUsed, '实际门票消耗', 0);
    const ticketsUsed = providedTickets === null ? defaultTickets : providedTickets;
    const ticketsManual = providedTickets !== null;
    const actualSeconds = this.optionalInt(input.actualSeconds, '可选用时', 1);
    if (
      actualSeconds !== null &&
      !Number.isFinite(Date.parse(this.nowIso()) + actualSeconds * 1000)
    ) {
      this.fail(400, 'INVALID_DURATION', '实际用时超出可表示范围。');
    }
    const loadout = this.loadoutSnapshot(input.loadoutSlot);
    const note = typeof input.note === 'string' ? input.note.trim().slice(0, 1000) : '';
    const entries = this.normalizeBossEntries(clears, input.entries ?? []);
    const nowIso = this.nowIso();
    const id = randomUUID();
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO boss_records
            (id, boss_id, boss_name, boss_english_name, difficulty, difficulty_name,
             clears, ticket_resource_id, ticket_per_clear, tickets_default, tickets_used,
             tickets_manual, actual_ms, loadout_slot, loadout_name, loadout_note,
             loadout_panel_value, loadout_drop_rate_bp, note, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        )
        .run(
          id,
          found.boss.id,
          found.boss.name,
          found.boss.englishName,
          found.difficulty.id,
          found.difficulty.name,
          clears,
          found.difficulty.ticketResourceId,
          found.difficulty.ticketsPerClear,
          defaultTickets,
          ticketsUsed,
          ticketsManual ? 1 : 0,
          actualSeconds === null ? null : actualSeconds * 1000,
          loadout.slot,
          loadout.name,
          loadout.note,
          loadout.panelValue,
          loadout.dropRateBp,
          note,
          nowIso,
          nowIso,
        );
      const insert = this.db.prepare(
        `INSERT INTO boss_loot_entries
          (boss_record_id, resource_id, variant_id, quantity, normalized_quantity,
           face_value_snapshot, resource_name_snapshot, variant_label_snapshot,
           drop_clears, manual_base_rate_bp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const entry of entries) {
        insert.run(
          id,
          entry.resourceId,
          entry.variantId,
          entry.quantity,
          entry.normalizedQuantity,
          entry.faceValue,
          entry.name,
          entry.variantLabel,
          entry.dropClears,
          entry.manualBaseRateBp,
        );
      }
    });
    return this.getBossRecord(id);
  }

  /**
   * 修正已确认的 BOSS 记录：先回滚旧掉落/门票，再按新值写入并校验库存。
   * 任一库存校验失败会在事务内整体回滚，记录和库存保持原样。
   */
  correctBossRecord(id: string, input: BossRecordInput): BossRecordView {
    const row = this.bossRow(id);
    if (!row) this.fail(404, 'BOSS_RECORD_NOT_FOUND', '找不到这条 BOSS 记录。');
    if (row.status !== 'completed' || row.inventory_applied !== 1) {
      this.fail(409, 'BOSS_RECORD_NOT_COMPLETED', '只有已确认结算的 BOSS 记录可以修正。');
    }
    if (!input || typeof input !== 'object') {
      this.fail(400, 'INVALID_BOSS_RECORD', 'BOSS 记录格式无效。');
    }
    const found = findBossDifficulty(String(input.bossId ?? ''), String(input.difficulty ?? ''));
    if (!found) this.fail(400, 'INVALID_BOSS', '请选择有效的 BOSS 与难度。');
    const clears = this.optionalInt(input.clears, '通过次数', 1, 100_000);
    if (clears === null) this.fail(400, 'INVALID_CLEARS', '通过次数必须大于 0。');
    const defaultTickets = clears * found.difficulty.ticketsPerClear;
    const providedTickets = this.optionalInt(input.ticketsUsed, '实际门票消耗', 0);
    const ticketsUsed = providedTickets === null ? defaultTickets : providedTickets;
    const ticketsManual = providedTickets !== null;
    const actualSeconds = this.optionalInt(input.actualSeconds, '可选用时', 1);
    if (
      actualSeconds !== null &&
      !Number.isFinite(Date.parse(this.nowIso()) + actualSeconds * 1000)
    ) {
      this.fail(400, 'INVALID_DURATION', '实际用时超出可表示范围。');
    }
    const loadout = this.loadoutSnapshot(input.loadoutSlot);
    const note = typeof input.note === 'string' ? input.note.trim().slice(0, 1000) : '';
    const entries = this.normalizeBossEntries(clears, input.entries ?? []);
    const nowIso = this.nowIso();
    this.transaction(() => {
      for (const line of this.bossLootRows(id)) {
        this.addInventory(line.resource_id, line.variant_id, -line.normalized_quantity);
      }
      this.addInventory(row.ticket_resource_id, null, row.tickets_used);
      for (const entry of entries) {
        this.addInventory(entry.resourceId, entry.variantId, entry.normalizedQuantity);
      }
      this.addInventory(found.difficulty.ticketResourceId, null, -ticketsUsed);
      this.db
        .prepare(
          `UPDATE boss_records
           SET boss_id = ?, boss_name = ?, boss_english_name = ?, difficulty = ?,
               difficulty_name = ?, clears = ?, ticket_resource_id = ?, ticket_per_clear = ?,
               tickets_default = ?, tickets_used = ?, tickets_manual = ?, actual_ms = ?,
               loadout_slot = ?, loadout_name = ?, loadout_note = ?, loadout_panel_value = ?,
               loadout_drop_rate_bp = ?, note = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          found.boss.id,
          found.boss.name,
          found.boss.englishName,
          found.difficulty.id,
          found.difficulty.name,
          clears,
          found.difficulty.ticketResourceId,
          found.difficulty.ticketsPerClear,
          defaultTickets,
          ticketsUsed,
          ticketsManual ? 1 : 0,
          actualSeconds === null ? null : actualSeconds * 1000,
          loadout.slot,
          loadout.name,
          loadout.note,
          loadout.panelValue,
          loadout.dropRateBp,
          note,
          nowIso,
          id,
        );
      this.db.prepare('DELETE FROM boss_loot_entries WHERE boss_record_id = ?').run(id);
      const insert = this.db.prepare(
        `INSERT INTO boss_loot_entries
          (boss_record_id, resource_id, variant_id, quantity, normalized_quantity,
           face_value_snapshot, resource_name_snapshot, variant_label_snapshot,
           drop_clears, manual_base_rate_bp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const entry of entries) {
        insert.run(
          id,
          entry.resourceId,
          entry.variantId,
          entry.quantity,
          entry.normalizedQuantity,
          entry.faceValue,
          entry.name,
          entry.variantLabel,
          entry.dropClears,
          entry.manualBaseRateBp,
        );
      }
    });
    return this.getBossRecord(id);
  }

  /** 删除 BOSS 记录；已确认记录同时回滚掉落库存并返还已扣门票。 */
  deleteBossRecord(id: string): { deleted: true } {
    const row = this.bossRow(id);
    if (!row) this.fail(404, 'BOSS_RECORD_NOT_FOUND', '找不到这条 BOSS 记录。');
    this.transaction(() => {
      if (row.status === 'completed' && row.inventory_applied === 1) {
        for (const line of this.bossLootRows(id)) {
          this.addInventory(line.resource_id, line.variant_id, -line.normalized_quantity);
        }
        this.addInventory(row.ticket_resource_id, null, row.tickets_used);
      }
      this.db.prepare('DELETE FROM boss_records WHERE id = ?').run(id);
    });
    return { deleted: true };
  }

  private inventoryRow(resourceId: string, variantId: string | null) {
    return this.db
      .prepare('SELECT id, quantity FROM inventory WHERE resource_id = ? AND variant_id IS ?')
      .get(resourceId, variantId) as unknown as
      | { id: number; quantity: number }
      | undefined;
  }

  private addInventory(resourceId: string, variantId: string | null, delta: number): void {
    if (delta === 0) return;
    const current = this.inventoryRow(resourceId, variantId);
    const next = (current?.quantity ?? 0) + delta;
    if (!Number.isSafeInteger(next) || next < 0) {
      const resource = this.db
        .prepare('SELECT name FROM resources WHERE id = ?')
        .get(resourceId) as unknown as { name: string } | undefined;
      this.fail(
        409,
        'INVENTORY_INSUFFICIENT',
        `现有资源中的“${resource?.name ?? resourceId}”不足（需要 ${Math.abs(delta)}，当前 ${current?.quantity ?? 0}）。请先到“现有资源”页面补录或调整后再确认。`,
      );
    }
    const nowIso = this.nowIso();
    if (current) {
      this.db.prepare('UPDATE inventory SET quantity = ?, updated_at = ? WHERE id = ?')
        .run(next, nowIso, current.id);
    } else if (next > 0) {
      this.db
        .prepare(
          `INSERT INTO inventory (resource_id, variant_id, quantity, percent_millionths, updated_at)
           VALUES (?, ?, ?, NULL, ?)`,
        )
        .run(resourceId, variantId, next, nowIso);
    }
  }

  finalizeBossRecord(id: string): BossRecordView {
    const row = this.bossRow(id);
    if (!row) this.fail(404, 'BOSS_RECORD_NOT_FOUND', '找不到这条 BOSS 记录。');
    if (row.status === 'completed') return this.viewBossRecord(row);
    if (row.status === 'void') {
      this.fail(409, 'BOSS_RECORD_VOID', '这条 BOSS 记录已作废，不能确认结算。');
    }
    const loot = this.bossLootRows(id);
    this.transaction(() => {
      for (const line of loot) {
        this.addInventory(line.resource_id, line.variant_id, line.normalized_quantity);
      }
      this.addInventory(row.ticket_resource_id, null, -row.tickets_used);
      this.db
        .prepare(
          `UPDATE boss_records
           SET status = 'completed', inventory_applied = 1, finalized_at = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(this.nowIso(), this.nowIso(), id);
    });
    return this.getBossRecord(id);
  }

  voidBossRecord(id: string, reasonValue: unknown): BossRecordView {
    const row = this.bossRow(id);
    if (!row) this.fail(404, 'BOSS_RECORD_NOT_FOUND', '找不到这条 BOSS 记录。');
    if (row.status === 'void') return this.viewBossRecord(row);
    if (row.status === 'completed') {
      this.fail(409, 'BOSS_RECORD_COMPLETED', '已完成 BOSS 记录不能直接放弃；请使用修正或删除。');
    }
    const reason = typeof reasonValue === 'string' ? reasonValue.trim() : '';
    if (!reason) this.fail(400, 'VOID_REASON_REQUIRED', '请填写放弃原因。');
    const nowIso = this.nowIso();
    this.db
      .prepare(
        `UPDATE boss_records SET status = 'void', void_reason = ?, voided_at = ?,
           updated_at = ? WHERE id = ?`,
      )
      .run(reason.slice(0, 500), nowIso, nowIso, id);
    return this.getBossRecord(id);
  }

  private hiddenResourceIds(): Set<string> {
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key = 'hiddenResourceIds'")
      .get() as unknown as { value: string } | undefined;
    try {
      const parsed = JSON.parse(row?.value ?? '[]') as unknown;
      return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []);
    } catch {
      return new Set();
    }
  }

  private aggregateBossBucket(
    key: string,
    bossId: string,
    bossName: string,
    difficulty: BossDifficulty | null,
    difficultyName: string | null,
    records: { row: BossRow; view: BossRecordView }[],
    hidden: Set<string>,
  ): BossStatsBucket {
    const clears = records.reduce((sum, item) => sum + item.row.clears, 0);
    const silverTickets = records
      .filter((item) => item.row.ticket_resource_id === 'silver-ticket')
      .reduce((sum, item) => sum + item.row.tickets_used, 0);
    const goldTickets = records
      .filter((item) => item.row.ticket_resource_id === 'gold-ticket')
      .reduce((sum, item) => sum + item.row.tickets_used, 0);
    const resourceIds = new Set<string>(BOSS_DROP_RESOURCE_IDS);
    for (const item of records) {
      for (const line of item.view.loot) {
        if (!hidden.has(line.resourceId)) resourceIds.add(line.resourceId);
      }
    }
    if (difficulty !== null) {
      const config = findBossDifficulty(bossId, difficulty)?.difficulty;
      for (const drop of config?.drops ?? []) resourceIds.add(drop.resourceId);
    }
    const linesByResource = new Map<
      string,
      { record: { row: BossRow; view: BossRecordView }; line: BossDropLineView }[]
    >();
    for (const item of records) {
      for (const line of item.view.loot) {
        if (hidden.has(line.resourceId)) continue;
        const current = linesByResource.get(line.resourceId) ?? [];
        current.push({ record: item, line });
        linesByResource.set(line.resourceId, current);
      }
    }
    const drops: BossDropStat[] = [...resourceIds]
      .filter((resourceId) => !hidden.has(resourceId) || linesByResource.has(resourceId))
      .map((resourceId) => {
        const observed = linesByResource.get(resourceId) ?? [];
        const quantity = observed.reduce(
          (sum, item) => sum + item.line.normalizedQuantity,
          0,
        );
        const recordedClears = observed.reduce(
          (sum, item) => sum + item.record.row.clears,
          0,
        );
        const dropClears = observed.reduce(
          (sum, item) => sum + item.line.resolvedDropClears,
          0,
        );
        let presetExpected = 0;
        let presetSurvival = 1;
        let presetRateNumerator = 0;
        let presetRateClears = 0;
        let hasPreset = false;
        for (const item of records) {
          const line = item.view.loot.find((entry) => entry.resourceId === resourceId);
          const base = line?.baseRateBp ?? presetDropRateBp(item.row.boss_id, item.row.difficulty, resourceId);
          if (base === null) continue;
          const effectiveBp = actualPresetRateBp(
            base,
            item.row.loadout_drop_rate_bp,
          );
          const rate = effectiveBp / 10_000;
          hasPreset = true;
          presetExpected += item.row.clears * rate;
          presetSurvival *= Math.pow(1 - rate, item.row.clears);
          presetRateNumerator += effectiveBp * item.row.clears;
          presetRateClears += item.row.clears;
        }
        const name =
          observed[0]?.line.resourceName ??
          this.db
            .prepare('SELECT name FROM resources WHERE id = ?')
            .get(resourceId) as unknown as { name: string } | undefined;
        const resourceName =
          typeof name === 'string'
            ? name
            : (name as { name?: string } | undefined)?.name ?? resourceId;
        return {
          resourceId,
          resourceName,
          quantity,
          recordedClears,
          totalClears: clears,
          actualAtLeastOneRate:
            recordedClears > 0 ? dropClears / recordedClears : null,
          actualExpectedQuantity:
            recordedClears > 0 ? quantity / recordedClears : null,
          actualAtLeastOneFallback: observed.some(
            (item) => item.line.dropClearsFallback,
          ),
          presetAtLeastOneRate:
            hasPreset && clears > 0 ? 1 - presetSurvival : null,
          presetExpectedQuantity:
            hasPreset && clears > 0 ? presetExpected / clears : null,
          presetQuotedRateBp:
            hasPreset && presetRateClears > 0
              ? presetRateNumerator / presetRateClears
              : null,
        };
      })
      .sort(
        (a, b) =>
          (BOSS_DROP_INDEX.get(a.resourceId) ?? 999) -
          (BOSS_DROP_INDEX.get(b.resourceId) ?? 999),
      );
    const totalQuantity = records.reduce(
      (sum, item) =>
        sum +
        item.view.loot
          .filter((line) => !hidden.has(line.resourceId))
          .reduce((part, line) => part + line.normalizedQuantity, 0),
      0,
    );
    return {
      key,
      bossId,
      bossName,
      difficulty,
      difficultyName,
      recordCount: records.length,
      clears,
      silverTickets,
      goldTickets,
      ticketsTotal: silverTickets + goldTickets,
      totalQuantity,
      avgTicketsPerClear: clears > 0 ? (silverTickets + goldTickets) / clears : null,
      avgQuantityPerClear: clears > 0 ? totalQuantity / clears : null,
      drops,
    };
  }

  getBossStats(filters: BossStatsFilters = {}): BossStatsResponse {
    const rateMode: BossRateMode =
      filters.rateMode === 'expected_quantity' ? 'expected_quantity' : 'at_least_one';
    if (filters.bossId && !findBoss(filters.bossId)) {
      this.fail(400, 'INVALID_BOSS', 'BOSS 筛选无效。');
    }
    if (
      filters.difficulty !== undefined &&
      !['hard', 'chaos', 'extreme'].includes(filters.difficulty)
    ) {
      this.fail(400, 'INVALID_DIFFICULTY', '难度筛选无效。');
    }
    if (
      filters.bossId &&
      filters.difficulty &&
      !findBossDifficulty(filters.bossId, filters.difficulty)
    ) {
      this.fail(
        400,
        'INVALID_BOSS_DIFFICULTY',
        '所选 BOSS 不支持该难度，请重新选择难度。',
      );
    }
    let fromMs: number | null = null;
    let toMs: number | null = null;
    if (filters.from) {
      const value = Date.parse(filters.from);
      if (!Number.isFinite(value)) this.fail(400, 'INVALID_DATE', '开始日期无效。');
      fromMs = value;
    }
    if (filters.to) {
      const value = Date.parse(filters.to);
      if (!Number.isFinite(value)) this.fail(400, 'INVALID_DATE', '结束日期无效。');
      toMs = value;
    }
    const hidden = this.hiddenResourceIds();
    const rows = this.db
      .prepare(
        "SELECT * FROM boss_records WHERE status = 'completed' ORDER BY finalized_at ASC, id ASC",
      )
      .all() as unknown as BossRow[];
    const selected = rows
      .filter((row) => row.finalized_at !== null)
      .map((row) => ({ row, view: this.viewBossRecord(row) }))
      .filter((item) => {
        if (filters.bossId && item.row.boss_id !== filters.bossId) return false;
        if (filters.difficulty && item.row.difficulty !== filters.difficulty) return false;
        const time = Date.parse(item.row.finalized_at!);
        if (fromMs !== null && time < fromMs) return false;
        if (toMs !== null && time >= toMs) return false;
        return true;
      });
    const difficultyGroups: BossStatsBucket[] = [];
    for (const boss of BOSSES) {
      for (const difficulty of [...boss.difficulties].sort(
        (a, b) =>
          ['hard', 'chaos', 'extreme'].indexOf(a.id) -
          ['hard', 'chaos', 'extreme'].indexOf(b.id),
      )) {
        const group = selected.filter(
          (item) =>
            item.row.boss_id === boss.id && item.row.difficulty === difficulty.id,
        );
        if (group.length === 0) continue;
        difficultyGroups.push(
          this.aggregateBossBucket(
            `${boss.id}|${difficulty.id}`,
            boss.id,
            boss.name,
            difficulty.id,
            difficulty.name,
            group,
            hidden,
          ),
        );
      }
    }
    const bossGroups = BOSSES.map((boss) => {
      const group = selected.filter((item) => item.row.boss_id === boss.id);
      if (group.length === 0) return null;
      return this.aggregateBossBucket(
        boss.id,
        boss.id,
        boss.name,
        null,
        null,
        group,
        hidden,
      );
    }).filter((item): item is BossStatsBucket => item !== null);
    const global = this.aggregateBossBucket(
      'global',
      'all',
      '全部 BOSS',
      null,
      null,
      selected,
      hidden,
    );
    return {
      rateMode,
      generatedAt: this.nowIso(),
      difficultyGroups,
      bossGroups,
      global,
    };
  }

  bossStatsCsv(stats: BossStatsResponse): string {
    const headers = [
      '范围',
      'BOSS',
      '难度',
      '物品',
      '通过次数',
      '记录数',
      '金票消耗',
      '银票消耗',
      '获得件数',
      '实际至少1件概率%',
      '实际每局期望件数',
      '预设至少1件概率%',
      '预设每局期望件数',
      '当前口径',
      '当前口径掉率',
      '每局平均金票',
      '每局平均银票',
      '每通过次数平均产出',
      '统计时间',
    ];
    const modeLabel = stats.rateMode === 'at_least_one' ? '按局至少1件' : '按总件数期望';
    const rows: unknown[][] = [];
    for (const bucket of stats.difficultyGroups) {
      for (const drop of bucket.drops) {
        const currentRate =
          stats.rateMode === 'at_least_one'
            ? (drop.actualAtLeastOneRate ?? drop.presetAtLeastOneRate)
            : (drop.actualExpectedQuantity ?? drop.presetExpectedQuantity);
        rows.push([
          'BOSS+难度',
          bucket.bossName,
          bucket.difficultyName,
          drop.resourceName,
          bucket.clears,
          bucket.recordCount,
          bucket.goldTickets,
          bucket.silverTickets,
          drop.quantity,
          percentText(drop.actualAtLeastOneRate),
          drop.actualExpectedQuantity === null
            ? ''
            : drop.actualExpectedQuantity.toFixed(6).replace(/\.?0+$/, ''),
          percentText(drop.presetAtLeastOneRate),
          drop.presetExpectedQuantity === null
            ? ''
            : drop.presetExpectedQuantity.toFixed(6).replace(/\.?0+$/, ''),
          modeLabel,
          currentRate === null ? '' : (currentRate * 100).toFixed(6).replace(/\.?0+$/, ''),
          bucket.clears > 0 ? (bucket.goldTickets / bucket.clears).toFixed(4).replace(/\.?0+$/, '') : '',
          bucket.clears > 0 ? (bucket.silverTickets / bucket.clears).toFixed(4).replace(/\.?0+$/, '') : '',
          bucket.avgQuantityPerClear === null
            ? ''
            : bucket.avgQuantityPerClear.toFixed(6).replace(/\.?0+$/, ''),
          stats.generatedAt,
        ]);
      }
    }
    return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
  }

  // ---------------------------------------------------------------------------
  // Forge
  // ---------------------------------------------------------------------------

  private equipmentView(row: ForgeEquipmentRow): ForgeEquipmentView {
    return {
      id: row.id,
      name: row.name,
      costResourceId: row.cost_resource_id,
      isHologram: row.is_hologram === 1,
      isCustom: row.is_custom === 1,
      image: row.image,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listForgeEquipment(): ForgeEquipmentView[] {
    const rows = this.db
      .prepare('SELECT * FROM equipment_items ORDER BY is_custom ASC, rowid ASC')
      .all() as unknown as ForgeEquipmentRow[];
    return rows.map((row) => this.equipmentView(row));
  }

  private equipmentRow(id: string): ForgeEquipmentRow | undefined {
    return this.db.prepare('SELECT * FROM equipment_items WHERE id = ?').get(id) as
      | ForgeEquipmentRow
      | undefined;
  }

  private validImage(value: unknown): string | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(value)) {
      this.fail(400, 'INVALID_EQUIPMENT_IMAGE', '装备图片必须是本地上传的 PNG、JPEG、WebP 或 GIF。');
    }
    if (value.length > 1_500_000) {
      this.fail(400, 'EQUIPMENT_IMAGE_TOO_LARGE', '装备图片不能超过约 1MB。');
    }
    return value;
  }

  createForgeEquipment(input: ForgeEquipmentInput): ForgeEquipmentView {
    if (!input || typeof input !== 'object') {
      this.fail(400, 'INVALID_EQUIPMENT', '装备格式无效。');
    }
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 100) {
      this.fail(400, 'INVALID_EQUIPMENT_NAME', '自定义装备名称必须为 1–100 个字符。');
    }
    const duplicate = this.db
      .prepare('SELECT id FROM equipment_items WHERE lower(name) = lower(?)')
      .get(name);
    if (duplicate) this.fail(409, 'DUPLICATE_EQUIPMENT', '已存在同名装备。');
    const cost =
      input.costResourceId === 'mapae-fragment' ? 'mapae-fragment' : 'qcoin';
    const isHologram = /\[hologram\]|全息/i.test(name) || input.isHologram === true;
    const image = this.validImage(input.image);
    const nowIso = this.nowIso();
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO equipment_items
          (id, name, cost_resource_id, is_hologram, is_custom, image, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .run(id, name, cost, isHologram ? 1 : 0, image, nowIso, nowIso);
    return this.equipmentView(this.equipmentRow(id)!);
  }

  updateForgeEquipment(id: string, input: ForgeEquipmentInput): ForgeEquipmentView {
    const current = this.equipmentRow(id);
    if (!current) this.fail(404, 'EQUIPMENT_NOT_FOUND', '找不到该装备。');
    if (
      !current.is_custom &&
      !DEFAULT_GENERIC_EQUIPMENT_IDS.includes(id)
    ) {
      this.fail(
        403,
        'BUILTIN_EQUIPMENT_READ_ONLY',
        '该内置装备不可编辑；武器、副手、纹章可直接改名和上传图片，或创建自定义装备。',
      );
    }
    const name = typeof input.name === 'string' ? input.name.trim() : current.name;
    if (!name || name.length > 100) {
      this.fail(400, 'INVALID_EQUIPMENT_NAME', '自定义装备名称必须为 1–100 个字符。');
    }
    const duplicate = this.db
      .prepare('SELECT id FROM equipment_items WHERE lower(name) = lower(?) AND id <> ?')
      .get(name, id);
    if (duplicate) this.fail(409, 'DUPLICATE_EQUIPMENT', '已存在同名装备。');
    const cost =
      input.costResourceId === undefined
        ? current.cost_resource_id
        : input.costResourceId === 'mapae-fragment'
          ? 'mapae-fragment'
          : 'qcoin';
    const isHologram =
      /\[hologram\]|全息/i.test(name) || input.isHologram === true;
    const image =
      input.image === undefined ? current.image : this.validImage(input.image);
    this.db
      .prepare(
        `UPDATE equipment_items
         SET name = ?, cost_resource_id = ?, is_hologram = ?, image = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(name, cost, isHologram ? 1 : 0, image, this.nowIso(), id);
    return this.equipmentView(this.equipmentRow(id)!);
  }

  deleteForgeEquipment(id: string): { deleted: true } {
    const current = this.equipmentRow(id);
    if (!current) this.fail(404, 'EQUIPMENT_NOT_FOUND', '找不到该装备。');
    if (!current.is_custom) {
      this.fail(403, 'BUILTIN_EQUIPMENT_READ_ONLY', '内置装备不可删除。');
    }
    this.db.prepare('DELETE FROM equipment_items WHERE id = ?').run(id);
    return { deleted: true };
  }

  private inventoryTotal(resourceId: 'qcoin' | 'mapae-fragment'): number {
    if (resourceId === 'mapae-fragment') {
      return this.inventoryRow(resourceId, null)?.quantity ?? 0;
    }
    const rows = this.db
      .prepare(
        `SELECT i.quantity, v.face_value
         FROM inventory i JOIN resource_variants v ON v.id = i.variant_id
         WHERE i.resource_id = 'qcoin'`,
      )
      .all() as unknown as { quantity: number; face_value: number }[];
    return rows.reduce((sum, row) => sum + row.quantity * row.face_value, 0);
  }

  private setInventoryTotal(
    resourceId: 'qcoin' | 'mapae-fragment',
    total: number,
  ): void {
    if (!Number.isSafeInteger(total) || total < 0) {
      this.fail(409, 'INVENTORY_INSUFFICIENT', '现有资源不足，本次强化记录未能保存。');
    }
    const nowIso = this.nowIso();
    if (resourceId === 'mapae-fragment') {
      const current = this.inventoryRow(resourceId, null);
      if (total === 0) {
        if (current) this.db.prepare('DELETE FROM inventory WHERE id = ?').run(current.id);
      } else if (current) {
        this.db.prepare('UPDATE inventory SET quantity = ?, updated_at = ? WHERE id = ?')
          .run(total, nowIso, current.id);
      } else {
        this.db
          .prepare(
            `INSERT INTO inventory (resource_id, variant_id, quantity, percent_millionths, updated_at)
             VALUES (?, NULL, ?, NULL, ?)`,
          )
          .run(resourceId, total, nowIso);
      }
      return;
    }
    const variants = this.db
      .prepare(
        `SELECT id, face_value FROM resource_variants
         WHERE resource_id = 'qcoin' ORDER BY face_value DESC`,
      )
      .all() as unknown as { id: string; face_value: number }[];
    const currentRows = this.db
      .prepare('SELECT id, variant_id, quantity FROM inventory WHERE resource_id = ?')
      .all(resourceId) as unknown as { id: number; variant_id: string | null; quantity: number }[];
    for (const row of currentRows) {
      this.db.prepare('DELETE FROM inventory WHERE id = ?').run(row.id);
    }
    let remainder = total;
    for (const variant of variants) {
      const count = Math.floor(remainder / variant.face_value);
      remainder -= count * variant.face_value;
      if (count > 0) {
        this.db
          .prepare(
            `INSERT INTO inventory (resource_id, variant_id, quantity, percent_millionths, updated_at)
             VALUES ('qcoin', ?, ?, NULL, ?)`,
          )
          .run(variant.id, count, nowIso);
      }
    }
    if (remainder > 0) {
      this.fail(500, 'QCOIN_DENOMINATION', 'Q币面额不足以表示当前数量。');
    }
  }

  private normalizeForgeNodes(
    type: ForgeType,
    nodesValue: unknown,
    initial: number,
  ): { nodes: (ForgeNodeInput & { intervalConsumed: number; cumulativeConsumed: number })[]; total: number } {
    const maxNodes = FORGE_TYPES.find((item) => item.value === type)?.maxNodes ?? 0;
    if (!Array.isArray(nodesValue)) {
      this.fail(400, 'INVALID_FORGE_NODES', '强化节点必须是列表。');
    }
    const rawNodes = nodesValue.filter((raw) => {
      if (!raw || typeof raw !== 'object') return false;
      const item = raw as { name?: unknown; remaining?: unknown };
      return !(
        (item.remaining === undefined || item.remaining === null || item.remaining === '') &&
        (typeof item.name !== 'string' || item.name.trim() === '')
      );
    });
    if (rawNodes.length === 0) {
      this.fail(400, 'EMPTY_FORGE_NODES', '至少填写一个强化节点后才能保存。');
    }
    if (rawNodes.length > maxNodes) {
      this.fail(
        400,
        'TOO_MANY_FORGE_NODES',
        `${type === 'spark' ? '上火花' : type === 'star' ? '上星' : '洗潜能'}最多填写 ${maxNodes} 个节点。`,
      );
    }
    let previous = initial;
    const nodes: (ForgeNodeInput & {
      intervalConsumed: number;
      cumulativeConsumed: number;
    })[] = [];
    for (const raw of rawNodes) {
      const item = raw as { name?: unknown; remaining?: unknown };
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!name || name.length > 60) {
        this.fail(400, 'INVALID_FORGE_NODE', '每个强化节点都需要 1–60 个字符的名称。');
      }
      if (typeof item.remaining !== 'number' || !Number.isSafeInteger(item.remaining) || item.remaining < 0) {
        this.fail(400, 'INVALID_FORGE_NODE', '使用后剩余数量必须是非负整数。');
      }
      if (item.remaining >= previous) {
        this.fail(400, 'FORGE_NODES_NOT_DECREASING', '使用后剩余数量必须逐项严格递减；本节点不参与时请留空。');
      }
      if (item.remaining > initial) {
        this.fail(400, 'FORGE_NODE_EXCEEDS_STOCK', '节点剩余数量不能超过初始库存。');
      }
      const intervalConsumed = previous - item.remaining;
      nodes.push({
        name,
        remaining: item.remaining,
        intervalConsumed,
        cumulativeConsumed: initial - item.remaining,
      });
      previous = item.remaining;
    }
    const total = initial - previous;
    if (total <= 0) {
      this.fail(400, 'EMPTY_FORGE_NODES', '本次强化没有产生可记录的消耗。');
    }
    return { nodes, total };
  }

  private forgeNodes(recordId: string): ForgeNodeView[] {
    const rows = this.db
      .prepare('SELECT * FROM forge_nodes WHERE record_id = ? ORDER BY seq')
      .all(recordId) as unknown as ForgeNodeRow[];
    return rows.map((row) => ({
      name: row.name,
      remaining: row.remaining,
      intervalConsumed: row.interval_consumed,
      cumulativeConsumed: row.cumulative_consumed,
    }));
  }

  private viewForgeRecord(row: ForgeRecordRow): ForgeRecordView {
    return {
      id: row.id,
      equipmentId: row.equipment_id,
      equipmentName: row.equipment_name,
      equipmentImage: row.equipment_image,
      isHologram: row.is_hologram === 1,
      resourceId: row.resource_id,
      type: row.type,
      note: row.note,
      initialQuantity: row.initial_quantity,
      totalConsumed: row.total_consumed,
      nodes: this.forgeNodes(row.id),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listForgeRecords(): ForgeRecordView[] {
    const rows = this.db
      .prepare('SELECT * FROM forge_records ORDER BY created_at DESC, id DESC')
      .all() as unknown as ForgeRecordRow[];
    return rows.map((row) => this.viewForgeRecord(row));
  }

  getForgeRecord(id: string): ForgeRecordView {
    const row = this.db.prepare('SELECT * FROM forge_records WHERE id = ?').get(id) as
      | ForgeRecordRow
      | undefined;
    if (!row) this.fail(404, 'FORGE_RECORD_NOT_FOUND', '找不到该强化记录。');
    return this.viewForgeRecord(row);
  }

  createForgeRecord(input: ForgeRecordInput): ForgeRecordView {
    if (!input || typeof input !== 'object') {
      this.fail(400, 'INVALID_FORGE_RECORD', '强化记录格式无效。');
    }
    if (!FORGE_TYPES.some((item) => item.value === input.type)) {
      this.fail(400, 'INVALID_FORGE_TYPE', '强化类型无效。');
    }
    const equipment = this.equipmentRow(String(input.equipmentId ?? ''));
    if (!equipment) this.fail(400, 'EQUIPMENT_NOT_FOUND', '装备不存在。');
    const initial = this.inventoryTotal(equipment.cost_resource_id);
    if (initial <= 0) {
      this.fail(409, 'INVENTORY_INSUFFICIENT', '当前可用资源为 0，无法记录强化消耗。请先在“现有资源”中填写初始库存。');
    }
    const { nodes, total } = this.normalizeForgeNodes(input.type, input.nodes, initial);
    const note = typeof input.note === 'string' ? input.note.trim().slice(0, 1000) : '';
    const id = randomUUID();
    const nowIso = this.nowIso();
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO forge_records
            (id, equipment_id, equipment_name, equipment_image, is_hologram,
             resource_id, type, note, initial_quantity, total_consumed, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          equipment.id,
          equipment.name,
          equipment.image,
          equipment.is_hologram,
          equipment.cost_resource_id,
          input.type,
          note,
          initial,
          total,
          nowIso,
          nowIso,
        );
      const insert = this.db.prepare(
        `INSERT INTO forge_nodes
          (record_id, seq, name, remaining, interval_consumed, cumulative_consumed)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      nodes.forEach((node, index) => {
        insert.run(
          id,
          index + 1,
          node.name,
          node.remaining,
          node.intervalConsumed,
          node.cumulativeConsumed,
        );
      });
      this.setInventoryTotal(equipment.cost_resource_id, initial - total);
    });
    return this.getForgeRecord(id);
  }

  updateForgeRecord(
    id: string,
    input: { nodes: ForgeNodeInput[]; note?: string },
  ): ForgeRecordView {
    const row = this.db.prepare('SELECT * FROM forge_records WHERE id = ?').get(id) as
      | ForgeRecordRow
      | undefined;
    if (!row) this.fail(404, 'FORGE_RECORD_NOT_FOUND', '找不到该强化记录。');
    const { nodes, total } = this.normalizeForgeNodes(
      row.type,
      input.nodes,
      row.initial_quantity,
    );
    const note =
      typeof input.note === 'string' ? input.note.trim().slice(0, 1000) : row.note;
    const diff = total - row.total_consumed;
    const nowIso = this.nowIso();
    this.transaction(() => {
      const current = this.inventoryTotal(row.resource_id);
      if (diff > current) {
        this.fail(409, 'INVENTORY_INSUFFICIENT', '现有资源不足本次修正需要补扣的数量，修改已回滚。');
      }
      this.setInventoryTotal(row.resource_id, current - diff);
      this.db
        .prepare(
          'UPDATE forge_records SET total_consumed = ?, note = ?, updated_at = ? WHERE id = ?',
        )
        .run(total, note, nowIso, id);
      this.db.prepare('DELETE FROM forge_nodes WHERE record_id = ?').run(id);
      const insert = this.db.prepare(
        `INSERT INTO forge_nodes
          (record_id, seq, name, remaining, interval_consumed, cumulative_consumed)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      nodes.forEach((node, index) => {
        insert.run(
          id,
          index + 1,
          node.name,
          node.remaining,
          node.intervalConsumed,
          node.cumulativeConsumed,
        );
      });
    });
    return this.getForgeRecord(id);
  }

  deleteForgeRecord(id: string): { deleted: true } {
    const row = this.db.prepare('SELECT * FROM forge_records WHERE id = ?').get(id) as
      | ForgeRecordRow
      | undefined;
    if (!row) this.fail(404, 'FORGE_RECORD_NOT_FOUND', '找不到该强化记录。');
    this.transaction(() => {
      const current = this.inventoryTotal(row.resource_id);
      this.setInventoryTotal(row.resource_id, current + row.total_consumed);
      this.db.prepare('DELETE FROM forge_records WHERE id = ?').run(id);
    });
    return { deleted: true };
  }

  getForgeStats(filters: ForgeStatsFilters = {}): ForgeStatsResponse {
    if (filters.type && !FORGE_TYPES.some((item) => item.value === filters.type)) {
      this.fail(400, 'INVALID_FORGE_TYPE', '强化类型筛选无效。');
    }
    let fromMs: number | null = null;
    let toMs: number | null = null;
    if (filters.from) {
      const value = Date.parse(filters.from);
      if (!Number.isFinite(value)) this.fail(400, 'INVALID_DATE', '开始日期无效。');
      fromMs = value;
    }
    if (filters.to) {
      const value = Date.parse(filters.to);
      if (!Number.isFinite(value)) this.fail(400, 'INVALID_DATE', '结束日期无效。');
      toMs = value;
    }
    const rows = this.db
      .prepare('SELECT * FROM forge_records ORDER BY created_at DESC, id DESC')
      .all() as unknown as ForgeRecordRow[];
    const all = rows.map((row) => this.viewForgeRecord(row));
    const filtered = all.filter((record) => {
      if (filters.type && record.type !== filters.type) return false;
      if (filters.hologramOnly && !record.isHologram) return false;
      const time = Date.parse(record.createdAt);
      if (fromMs !== null && time < fromMs) return false;
      if (toMs !== null && time >= toMs) return false;
      return true;
    });
    const groups = new Map<string, ForgeEquipmentSummary>();
    for (const record of filtered) {
      const key = `${record.equipmentId}|${record.equipmentName}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          equipmentId: record.equipmentId,
          equipmentName: record.equipmentName,
          equipmentImage: record.equipmentImage,
          isHologram: record.isHologram,
          resourceId: record.resourceId,
          star: 0,
          potential: 0,
          spark: 0,
          recordCount: 0,
          qcoin: 0,
          mapae: 0,
          total: 0,
        };
        groups.set(key, group);
      }
      group[record.type] += record.totalConsumed;
      group.recordCount += 1;
      group[record.resourceId === 'qcoin' ? 'qcoin' : 'mapae'] += record.totalConsumed;
      group.total += record.totalConsumed;
    }
    const equipment = [...groups.values()].sort(
      (a, b) =>
        b.total - a.total ||
        a.equipmentName.localeCompare(b.equipmentName, 'zh-CN'),
    );
    const types: ForgeTypeSummary[] = FORGE_TYPES.map((type) => {
      const subset = filtered.filter((record) => record.type === type.value);
      return { type: type.value, ...forgeCurrencyTotals(subset) };
    });
    const totals = (subset: ForgeRecordView[]): ForgeCurrencyTotals =>
      forgeCurrencyTotals(subset);
    const hologram = filtered.filter((record) => record.isHologram);
    return {
      equipment,
      types,
      global: totals(filtered),
      hologram: totals(hologram),
      records: filtered,
    };
  }

  /**
   * 只读资源台账：已确认的刷怪/爬塔/BOSS/分解获取、BOSS/强化消耗，以及当前库存。
   * 手动改库存只影响 currentQuantity，永远不会回写历史获取或消耗。
   */
  getResourceLedger(): ResourceLedgerResponse {
    const resources = this.db
      .prepare('SELECT id FROM resources ORDER BY sort_order ASC, id ASC')
      .all() as unknown as { id: string }[];
    const ids = new Set(resources.map((row) => row.id));
    const totals = new Map<string, ResourceLedgerEntry>();
    for (const resource of resources) {
      totals.set(resource.id, {
        resourceId: resource.id,
        totalAcquired: 0,
        directAcquired: 0,
        bossAcquired: 0,
        dismantledQcoinAcquired: 0,
        totalConsumed: 0,
        bossTicketConsumed: 0,
        forgeConsumed: 0,
        currentQuantity: 0,
        currentRecorded: false,
      });
    }
    const addAcquired = (
      resourceId: string,
      quantity: number,
      kind: 'direct' | 'boss' | 'dismantled',
    ) => {
      if (!ids.has(resourceId) || quantity <= 0) return;
      const entry = totals.get(resourceId)!;
      entry.totalAcquired += quantity;
      if (kind === 'direct') entry.directAcquired += quantity;
      else if (kind === 'boss') entry.bossAcquired += quantity;
      else entry.dismantledQcoinAcquired += quantity;
    };

    const sessionRows = this.db
      .prepare(
        "SELECT id, dismantle_total_single_qcoin FROM sessions WHERE status = 'completed'",
      )
      .all() as unknown as { id: string; dismantle_total_single_qcoin: number | null }[];
    const sessionLoot = this.db
      .prepare(
        `SELECT l.session_id, l.resource_id, l.variant_id, l.quantity, l.normalized_quantity
         FROM loot_entries l
         JOIN sessions s ON s.id = l.session_id
         WHERE s.status = 'completed'`,
      )
      .all() as unknown as {
        session_id: string;
        resource_id: string;
        variant_id: string | null;
        quantity: number;
        normalized_quantity: number;
      }[];
    const directSingleQcoin = new Map<string, number>();
    for (const line of sessionLoot) {
      addAcquired(line.resource_id, line.normalized_quantity, 'direct');
      if (line.resource_id === 'qcoin' && line.variant_id === 'qcoin-1') {
        directSingleQcoin.set(
          line.session_id,
          (directSingleQcoin.get(line.session_id) ?? 0) + line.quantity,
        );
      }
    }
    for (const session of sessionRows) {
      if (session.dismantle_total_single_qcoin === null) continue;
      const derived =
        session.dismantle_total_single_qcoin -
        (directSingleQcoin.get(session.id) ?? 0);
      addAcquired('qcoin', derived, 'dismantled');
    }

    const bossRecords = this.listBossRecords().filter(
      (record) => record.status === 'completed',
    );
    for (const record of bossRecords) {
      for (const line of record.loot) {
        addAcquired(line.resourceId, line.normalizedQuantity, 'boss');
      }
    }

    const ticketDetails: BossTicketConsumptionDetail[] = [];
    for (const record of bossRecords) {
      const entry = totals.get(record.ticketResourceId);
      if (entry) {
        entry.totalConsumed += record.ticketsUsed;
        entry.bossTicketConsumed += record.ticketsUsed;
      }
      ticketDetails.push({
        recordId: record.id,
        time: record.finalizedAt ?? record.updatedAt ?? record.createdAt,
        bossId: record.bossId,
        bossName: record.bossName,
        difficulty: record.difficulty,
        difficultyName: record.difficultyName,
        clears: record.clears,
        ticketsUsed: record.ticketsUsed,
        ticketResourceId: record.ticketResourceId,
        ticketsManual: record.ticketsManual,
        note: record.note,
      });
    }
    ticketDetails.sort((a, b) => b.time.localeCompare(a.time));

    const forgeDetails: ForgeConsumptionDetail[] = [];
    for (const record of this.listForgeRecords()) {
      const entry = totals.get(record.resourceId);
      if (entry) {
        entry.totalConsumed += record.totalConsumed;
        entry.forgeConsumed += record.totalConsumed;
      }
      forgeDetails.push({
        recordId: record.id,
        time: record.createdAt,
        equipmentId: record.equipmentId,
        equipmentName: record.equipmentName,
        equipmentImage: record.equipmentImage,
        isHologram: record.isHologram,
        type: record.type,
        typeLabel:
          FORGE_TYPES.find((item) => item.value === record.type)?.label ?? record.type,
        resourceId: record.resourceId,
        totalConsumed: record.totalConsumed,
        note: record.note,
      });
    }
    forgeDetails.sort((a, b) => b.time.localeCompare(a.time));

    const inventoryRows = this.db
      .prepare(
        `SELECT i.resource_id, i.quantity, COALESCE(v.face_value, 1) AS face_value
         FROM inventory i
         LEFT JOIN resource_variants v
           ON v.id = i.variant_id AND v.resource_id = i.resource_id`,
      )
      .all() as unknown as {
        resource_id: string;
        quantity: number;
        face_value: number;
      }[];
    for (const row of inventoryRows) {
      const entry = totals.get(row.resource_id);
      if (!entry) continue;
      entry.currentQuantity += row.quantity * row.face_value;
      entry.currentRecorded = true;
    }
    return {
      generatedAt: this.nowIso(),
      entries: [...totals.values()],
      bossTicketConsumptions: ticketDetails,
      forgeConsumptions: forgeDetails,
    };
  }

  forgeStatsCsv(stats: ForgeStatsResponse): string {
    const headers = [
      '记录ID',
      '装备',
      '是否全息',
      '强化类型',
      '消耗资源',
      '初始库存',
      '节点名称',
      '使用后剩余',
      '区间消耗',
      '累计消耗',
      '记录总消耗',
      '备注',
      '创建时间',
    ];
    const rows: unknown[][] = [];
    for (const record of stats.records) {
      for (const node of record.nodes) {
        rows.push([
          record.id,
          record.equipmentName,
          record.isHologram ? '是' : '否',
          record.type === 'star' ? '上星' : record.type === 'potential' ? '洗潜能' : '上火花',
          record.resourceId === 'qcoin' ? 'Q币（折算合并总数）' : '马牌',
          record.initialQuantity,
          node.name,
          node.remaining,
          node.intervalConsumed,
          node.cumulativeConsumed,
          record.totalConsumed,
          record.note,
          record.createdAt,
        ]);
      }
    }
    return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
  }
}
