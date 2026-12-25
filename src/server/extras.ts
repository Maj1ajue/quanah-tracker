import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  BOSSES,
  BOSS_CHAOTIC_BOX_CHOICE_IDS,
  BOSS_CHAOTIC_BOX_RESOURCE_ID,
  BOSS_DIFFICULTY_IDS,
  BOSS_DROP_RESOURCE_IDS,
  BOSS_GIANT_MASS_QCOIN_VALUE,
  BOSS_GIANT_MASS_RESOURCE_ID,
  BOSS_LEGACY_DROP_RESOURCE_IDS,
  BOSS_QCOIN_VARIANT_ID,
  bossDefaultDrops,
  findBoss,
  findBossDifficulty,
  type BossChaoticBoxChoice,
  type BossDifficulty,
  type BossDropLineInput,
  type BossDropLineView,
  type BossDropStat,
  type BossRecordInput,
  type BossRecordView,
  type BossStatsBucket,
  type BossStatsFilters,
  type BossStatsResponse,
} from '../shared/boss.ts';
import { MAX_QUANTITY } from '../shared/domain.ts';
import {
  DEFAULT_GENERIC_EQUIPMENT_IDS,
  FORGE_TYPES,
  forgeCurrencyTotals,
  type ForgeCurrencyTotals,
  type ForgeEquipmentInput,
  type ForgeEquipmentSummary,
  type ForgeEquipmentView,
  type ForgeInstanceInput,
  type ForgeInstanceStatus,
  type ForgeInstanceUpdateInput,
  type ForgeInstanceView,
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
  InventoryConsumptionAction,
  InventoryConsumptionDetail,
  InventoryExchangeDetail,
  ResourceLedgerEntry,
  ResourceLedgerResponse,
} from '../shared/types.ts';
import {
  ALLOTMENT_CARD_GOLD_PER_CARD,
  consumptionNote,
  isAllotmentCard,
  manualConsumptionAction,
} from '../shared/consumption.ts';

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
  dismantle_total_single_qcoin: number | null;
  drop_pool_json: string;
  chaotic_choices_json: string;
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
  is_consumable: number;
  image: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ForgeRecordRow {
  id: string;
  equipment_id: string;
  instance_id: string | null;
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

interface ForgeInstanceRow {
  id: string;
  type_id: string;
  label: string;
  seq: number;
  status: ForgeInstanceStatus;
  current_star: number;
  potential_tier: string;
  note: string;
  archived: number;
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
    void row;
    return {
      resourceId: line.resource_id,
      variantId: line.variant_id,
      resourceName: line.resource_name_snapshot || line.resource_id,
      variantLabel: line.variant_label_snapshot,
      quantity: line.quantity,
      normalizedQuantity: line.normalized_quantity,
      faceValue: line.face_value_snapshot,
    };
  }

  private viewBossRecord(row: BossRow): BossRecordView {
    const dropPool = this.bossPoolIds(row);
    const poolOrder = new Map(dropPool.map((resourceId, index) => [resourceId, index]));
    const loot = this.bossLootRows(row.id)
      .map((line) => this.viewBossLoot(row, line))
      .sort(
        (a, b) =>
          (poolOrder.get(a.resourceId) ?? BOSS_DROP_INDEX.get(a.resourceId) ?? 999) -
          (poolOrder.get(b.resourceId) ?? BOSS_DROP_INDEX.get(b.resourceId) ?? 999),
      );
    const directSingleQcoin = loot
      .filter(
        (line) =>
          line.resourceId === 'qcoin' && line.variantId === 'qcoin-1',
      )
      .reduce((sum, line) => sum + line.quantity, 0);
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
      dismantleTotalSingleQcoin: row.dismantle_total_single_qcoin,
      dismantledQcoin:
        row.dismantle_total_single_qcoin === null
          ? null
          : row.dismantle_total_single_qcoin - directSingleQcoin,
      loot,
      dropPool,
      chaoticBoxChoices: this.bossChoices(row),
    };
  }

  private parseStringList(value: string | null | undefined): string[] {
    try {
      const parsed = JSON.parse(value || '[]') as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === 'string')
        : [];
    } catch {
      return [];
    }
  }

  private bossPoolIds(row: BossRow): string[] {
    const stored = this.parseStringList(row.drop_pool_json);
    const ids =
      stored.length > 0
        ? stored
        : bossDefaultDrops(row.boss_id, row.difficulty).map((drop) => drop.resourceId);
    for (const line of this.bossLootRows(row.id)) {
      if (!ids.includes(line.resource_id)) ids.push(line.resource_id);
    }
    return ids;
  }

  private bossChoices(row: BossRow): BossChaoticBoxChoice[] {
    try {
      const parsed = JSON.parse(row.chaotic_choices_json || '[]') as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const value = item as Partial<BossChaoticBoxChoice>;
          if (
            typeof value.resourceId !== 'string' ||
            !(BOSS_CHAOTIC_BOX_CHOICE_IDS as readonly string[]).includes(value.resourceId) ||
            typeof value.quantity !== 'number' ||
            !Number.isSafeInteger(value.quantity) ||
            value.quantity <= 0
          ) {
            return null;
          }
          return { resourceId: value.resourceId, quantity: value.quantity };
        })
        .filter((item): item is BossChaoticBoxChoice => item !== null);
    } catch {
      return [];
    }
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
    entriesValue: unknown,
    legacyAllowed: ReadonlySet<string> = new Set(),
  ): {
    resourceId: string;
    variantId: string | null;
    name: string;
    variantLabel: string | null;
    quantity: number;
    normalizedQuantity: number;
    faceValue: number | null;
  }[] {
    if (!Array.isArray(entriesValue)) {
      this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落记录必须是列表。');
    }
    if (entriesValue.length > 200) {
      this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落记录行数过多。');
    }
    const seen = new Set<string>();
    return entriesValue.map((raw) => {
      if (!raw || typeof raw !== 'object') {
        this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落行格式无效。');
      }
      const entry = raw as BossDropLineInput;
      const isQcoin = entry.resourceId === 'qcoin';
      if (
        typeof entry.resourceId !== 'string' ||
        (!(BOSS_DROP_RESOURCE_IDS as readonly string[]).includes(entry.resourceId) &&
          !isQcoin &&
          !legacyAllowed.has(entry.resourceId))
      ) {
        this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落只能记录 BOSS 掉落物品。');
      }
      const resource = this.db
        .prepare('SELECT id, name, kind FROM resources WHERE id = ?')
        .get(entry.resourceId) as
        | { id: string; name: string; kind: string }
        | undefined;
      if (!resource) this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落物品不存在。');
      const variantId = entry.variantId ?? null;
      if (
        resource.kind === 'qcoin' &&
        variantId !== BOSS_QCOIN_VARIANT_ID
      ) {
        this.fail(
          400,
          'INVALID_VARIANT',
          'BOSS 的 Q币获取只能按 Q币 ×10 规格录入。',
        );
      }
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
        entry.quantity < 0 ||
        entry.quantity > MAX_QUANTITY
      ) {
        this.fail(400, 'INVALID_BOSS_LOOT', 'BOSS 掉落数量必须是非负整数。');
      }
      const key = `${resource.id}|${variantId ?? ''}`;
      if (seen.has(key)) {
        this.fail(400, 'DUPLICATE_BOSS_LOOT', 'BOSS 掉落记录含重复行。');
      }
      seen.add(key);
      const normalizedQuantity = entry.quantity * (faceValue ?? 1);
      if (!Number.isSafeInteger(normalizedQuantity)) {
        this.fail(400, 'QUANTITY_OVERFLOW', 'BOSS 掉落折算数量超出可安全记录的范围。');
      }
      if (
        resource.id === BOSS_GIANT_MASS_RESOURCE_ID &&
        !Number.isSafeInteger(entry.quantity * 100)
      ) {
        this.fail(400, 'QUANTITY_OVERFLOW', '巨型奎纳水晶块折算为 Q币后超出可记录范围。');
      }
      return {
        resourceId: resource.id,
        variantId,
        name,
        variantLabel,
        quantity: entry.quantity,
        normalizedQuantity,
        faceValue,
      };
    });
  }

  /**
   * 掉落池是每条记录自己的可编辑快照：默认池 + 手动增加的条目。
   * 已录入的掉落物始终并入池，避免出现有数量但不在展示池内的数据。
   */
  private normalizeBossPool(
    value: unknown,
    fallback: string[],
    entries: { resourceId: string }[],
    legacyAllowed: ReadonlySet<string>,
    oldPool: readonly string[] = [],
  ): string[] {
    const allowed = new Set<string>([
      ...BOSS_DROP_RESOURCE_IDS,
      ...legacyAllowed,
      ...oldPool,
    ]);
    let ids: string[];
    if (value === undefined) {
      ids = [...fallback];
    } else {
      if (!Array.isArray(value) || value.length > 200) {
        this.fail(400, 'INVALID_BOSS_DROP_POOL', 'BOSS 掉落池必须是物品列表。');
      }
      ids = [];
      for (const raw of value) {
        if (typeof raw !== 'string' || !allowed.has(raw)) {
          this.fail(400, 'INVALID_BOSS_DROP_POOL', 'BOSS 掉落池包含不可用的掉落物。');
        }
        if (!ids.includes(raw)) ids.push(raw);
      }
    }
    for (const entry of entries) {
      if (!ids.includes(entry.resourceId)) ids.push(entry.resourceId);
    }
    for (const id of ids) {
      const exists = this.db
        .prepare('SELECT 1 FROM resources WHERE id = ?')
        .get(id);
      if (!exists) {
        this.fail(400, 'INVALID_BOSS_DROP_POOL', 'BOSS 掉落池包含不存在的掉落物。');
      }
    }
    return ids;
  }

  /**
   * 混沌漆黑饰品箱不是随机分配：记录几个箱子，就必须手动指定同样数量的
   * 7 项自选结果。旧记录修正未提交 choice 时沿用原本已保存的选择。
   */
  private normalizeChaoticBoxChoices(
    value: unknown,
    entries: { resourceId: string; quantity: number }[],
    fallback: readonly BossChaoticBoxChoice[] = [],
  ): BossChaoticBoxChoice[] {
    const boxQuantity =
      entries.find((entry) => entry.resourceId === BOSS_CHAOTIC_BOX_RESOURCE_ID)
        ?.quantity ?? 0;
    const choiceIds = BOSS_CHAOTIC_BOX_CHOICE_IDS as readonly string[];
    if (value === undefined) {
      const fallbackTotal = fallback.reduce((sum, item) => sum + item.quantity, 0);
      if (boxQuantity === 0 && fallbackTotal === 0) return [];
      if (fallbackTotal === boxQuantity) {
        return fallback.map((item) => ({ ...item }));
      }
      this.fail(
        400,
        'CHAOTIC_CHOICES_REQUIRED',
        `已记录 ${boxQuantity} 个混沌漆黑饰品箱，请为每次开箱手动选择 1 件（共 ${boxQuantity} 次）。`,
      );
    }
    if (!Array.isArray(value) || value.length > choiceIds.length * 2) {
      this.fail(400, 'INVALID_CHAOTIC_CHOICES', '混沌漆黑饰品箱自选结果格式无效。');
    }
    const seen = new Set<string>();
    const choices: BossChaoticBoxChoice[] = [];
    for (const raw of value) {
      if (!raw || typeof raw !== 'object') {
        this.fail(400, 'INVALID_CHAOTIC_CHOICES', '混沌漆黑饰品箱自选结果格式无效。');
      }
      const choice = raw as Partial<BossChaoticBoxChoice>;
      if (typeof choice.resourceId !== 'string' || !choiceIds.includes(choice.resourceId)) {
        this.fail(400, 'INVALID_CHAOTIC_CHOICES', '自选结果只能来自混沌漆黑饰品箱的 7 项。');
      }
      if (seen.has(choice.resourceId)) {
        this.fail(400, 'DUPLICATE_CHAOTIC_CHOICE', '混沌漆黑饰品箱自选结果含重复项。');
      }
      seen.add(choice.resourceId);
      if (
        typeof choice.quantity !== 'number' ||
        !Number.isSafeInteger(choice.quantity) ||
        choice.quantity < 0
      ) {
        this.fail(400, 'INVALID_CHAOTIC_CHOICES', '自选数量必须是非负整数。');
      }
      if (choice.quantity > 0) {
        choices.push({ resourceId: choice.resourceId, quantity: choice.quantity });
      }
    }
    const total = choices.reduce((sum, item) => sum + item.quantity, 0);
    if (total !== boxQuantity) {
      this.fail(
        400,
        'CHAOTIC_CHOICE_TOTAL_MISMATCH',
        `混沌漆黑饰品箱自选合计必须等于箱数 ${boxQuantity}，当前为 ${total}。`,
      );
    }
    return choices;
  }

  private bossInventoryMoves(
    rows: {
      resourceId: string;
      variantId: string | null;
      quantity: number;
      normalizedQuantity: number;
    }[],
    choices: readonly BossChaoticBoxChoice[],
  ): { resourceId: string; variantId: string | null; quantity: number }[] {
    const moves = new Map<
      string,
      { resourceId: string; variantId: string | null; quantity: number }
    >();
    const add = (resourceId: string, variantId: string | null, quantity: number) => {
      if (quantity <= 0) return;
      const key = `${resourceId}|${variantId ?? ''}`;
      const current = moves.get(key);
      if (current) current.quantity += quantity;
      else moves.set(key, { resourceId, variantId, quantity });
    };
    for (const row of rows) {
      if (row.resourceId === BOSS_CHAOTIC_BOX_RESOURCE_ID) {
        // 箱子本身不留在库存里，改为写入玩家手动选择的 7 项奖励。
        continue;
      }
      if (row.resourceId === BOSS_GIANT_MASS_RESOURCE_ID) {
        // 使用巨型奎纳水晶块：每个获得 Quanah Crystal ×100（Q币 ×100 规格）。
        add('qcoin', 'qcoin-100', row.quantity);
        continue;
      }
      add(
        row.resourceId,
        row.variantId,
        row.resourceId === 'qcoin' ? row.quantity : row.normalizedQuantity,
      );
    }
    for (const choice of choices) {
      add(choice.resourceId, null, choice.quantity);
    }
    return [...moves.values()];
  }

  private bossInventoryMovesFromRows(
    rows: BossLootRow[],
    choices: readonly BossChaoticBoxChoice[],
  ): { resourceId: string; variantId: string | null; quantity: number }[] {
    return this.bossInventoryMoves(
      rows.map((row) => ({
        resourceId: row.resource_id,
        variantId: row.variant_id,
        quantity: row.quantity,
        normalizedQuantity: row.normalized_quantity,
      })),
      choices,
    );
  }

  private bossInventoryMovesFromEntries(
    entries: {
      resourceId: string;
      variantId: string | null;
      quantity: number;
      normalizedQuantity: number;
    }[],
    choices: readonly BossChaoticBoxChoice[],
  ) {
    return this.bossInventoryMoves(entries, choices);
  }

  private bossDirectSingleQcoin(
    entries: { resourceId: string; variantId: string | null; quantity: number }[],
  ): number {
    return entries
      .filter(
        (line) =>
          line.resourceId === 'qcoin' && line.variantId === 'qcoin-1',
      )
      .reduce((sum, line) => sum + line.quantity, 0);
  }

  private bossDirectSingleQcoinRows(rows: BossLootRow[]): number {
    return rows
      .filter(
        (line) =>
          line.resource_id === 'qcoin' && line.variant_id === 'qcoin-1',
      )
      .reduce((sum, line) => sum + line.quantity, 0);
  }

  private normalizeBossDismantleTotal(
    value: unknown,
    entries: { resourceId: string; variantId: string | null; quantity: number }[],
  ): number | null {
    const total = this.optionalInt(
      value,
      '分解后单颗 Q币总数',
      0,
      MAX_QUANTITY,
    );
    const directSingle = this.bossDirectSingleQcoin(entries);
    if (total !== null && total < directSingle) {
      this.fail(
        400,
        'DISMANTLE_BELOW_DROP',
        '分解后单颗 Q币总数不能小于本局掉落的单颗 Q币数量。分解所得 = 分解后总数 − 本局单颗掉落。',
      );
    }
    return total;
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
    const entries = this.normalizeBossEntries(input.entries ?? []);
    const dropPool = this.normalizeBossPool(
      input.dropPool,
      found.difficulty.drops.map((drop) => drop.resourceId),
      entries,
      new Set(),
    );
    const chaoticBoxChoices = this.normalizeChaoticBoxChoices(
      input.chaoticBoxChoices,
      entries,
    );
    const dismantleTotal = this.normalizeBossDismantleTotal(
      input.dismantleTotalSingleQcoin,
      entries,
    );
    const nowIso = this.nowIso();
    const id = randomUUID();
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO boss_records
            (id, boss_id, boss_name, boss_english_name, difficulty, difficulty_name,
                  clears, ticket_resource_id, ticket_per_clear, tickets_default, tickets_used,
                  tickets_manual, actual_ms, loadout_slot, loadout_name, loadout_note,
                  loadout_panel_value, loadout_drop_rate_bp, note,
                  dismantle_total_single_qcoin, drop_pool_json, chaotic_choices_json,
                  status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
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
           dismantleTotal,
           JSON.stringify(dropPool),
           JSON.stringify(chaoticBoxChoices),
           nowIso,
           nowIso,
        );
      const insert = this.db.prepare(
        `INSERT INTO boss_loot_entries
          (boss_record_id, resource_id, variant_id, quantity, normalized_quantity,
           face_value_snapshot, resource_name_snapshot, variant_label_snapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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
        );
      }
    });
    return this.getBossRecord(id);
  }

  /**
   * 修正 BOSS 记录。已确认记录先回滚旧掉落/门票，再按新值写入并校验库存；
   * 任一库存校验失败会在事务内整体回滚。待确认记录可直接修正，不动库存。
   */
  correctBossRecord(id: string, input: BossRecordInput): BossRecordView {
    const row = this.bossRow(id);
    if (!row) this.fail(404, 'BOSS_RECORD_NOT_FOUND', '找不到这条 BOSS 记录。');
    const inventoryApplied = row.status === 'completed' && row.inventory_applied === 1;
    if (!inventoryApplied && row.status !== 'pending') {
      this.fail(409, 'BOSS_RECORD_NOT_EDITABLE', '这条 BOSS 记录已作废，不能修正。');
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
    const oldLoot = this.bossLootRows(id);
    const oldPool = this.bossPoolIds(row);
    const oldChoices = this.bossChoices(row);
    const legacyAllowed = new Set(
      oldLoot
        .map((line) => line.resource_id)
        .filter((resourceId) =>
          (BOSS_LEGACY_DROP_RESOURCE_IDS as readonly string[]).includes(resourceId),
        ),
    );
    const entries = this.normalizeBossEntries(
      input.entries ?? [],
      legacyAllowed,
    );
    const difficultyChanged =
      found.boss.id !== row.boss_id || found.difficulty.id !== row.difficulty;
    const fallbackPool = difficultyChanged
      ? found.difficulty.drops.map((drop) => drop.resourceId)
      : oldPool.length > 0
        ? oldPool
        : found.difficulty.drops.map((drop) => drop.resourceId);
    const dropPool = this.normalizeBossPool(
      input.dropPool,
      fallbackPool,
      entries,
      legacyAllowed,
      oldPool,
    );
    const chaoticBoxChoices = this.normalizeChaoticBoxChoices(
      input.chaoticBoxChoices,
      entries,
      oldChoices,
    );
    const dismantleTotal = this.normalizeBossDismantleTotal(
      input.dismantleTotalSingleQcoin,
      entries,
    );
    const oldDismantled =
      row.dismantle_total_single_qcoin === null
        ? null
        : row.dismantle_total_single_qcoin -
          this.bossDirectSingleQcoinRows(oldLoot);
    const newDismantled =
      dismantleTotal === null
        ? null
        : dismantleTotal -
          this.bossDirectSingleQcoin(entries);
    const oldMoves = this.bossInventoryMovesFromRows(oldLoot, oldChoices);
    const newMoves = this.bossInventoryMovesFromEntries(
      entries,
      chaoticBoxChoices,
    );
    const nowIso = this.nowIso();
    this.transaction(() => {
      if (inventoryApplied) {
        for (const move of oldMoves) {
          this.addInventory(move.resourceId, move.variantId, -move.quantity);
        }
        if (oldDismantled !== null && oldDismantled > 0) {
          this.addInventory('qcoin', 'qcoin-1', -oldDismantled);
        }
        this.addInventory(row.ticket_resource_id, null, row.tickets_used);
        for (const move of newMoves) {
          this.addInventory(move.resourceId, move.variantId, move.quantity);
        }
        if (newDismantled !== null && newDismantled > 0) {
          this.addInventory('qcoin', 'qcoin-1', newDismantled);
        }
        this.addInventory(found.difficulty.ticketResourceId, null, -ticketsUsed);
      }
      this.db
        .prepare(
          `UPDATE boss_records
           SET boss_id = ?, boss_name = ?, boss_english_name = ?, difficulty = ?,
               difficulty_name = ?, clears = ?, ticket_resource_id = ?, ticket_per_clear = ?,
               tickets_default = ?, tickets_used = ?, tickets_manual = ?, actual_ms = ?,
               loadout_slot = ?, loadout_name = ?, loadout_note = ?, loadout_panel_value = ?,
               loadout_drop_rate_bp = ?, note = ?,
               dismantle_total_single_qcoin = ?, drop_pool_json = ?,
               chaotic_choices_json = ?, updated_at = ?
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
           dismantleTotal,
           JSON.stringify(dropPool),
           JSON.stringify(chaoticBoxChoices),
           nowIso,
          id,
        );
      this.db.prepare('DELETE FROM boss_loot_entries WHERE boss_record_id = ?').run(id);
      const insert = this.db.prepare(
        `INSERT INTO boss_loot_entries
          (boss_record_id, resource_id, variant_id, quantity, normalized_quantity,
           face_value_snapshot, resource_name_snapshot, variant_label_snapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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
        const loot = this.bossLootRows(id);
        const moves = this.bossInventoryMovesFromRows(
          loot,
          this.bossChoices(row),
        );
        for (const move of moves) {
          this.addInventory(move.resourceId, move.variantId, -move.quantity);
        }
        if (row.dismantle_total_single_qcoin !== null) {
          const dismantled =
            row.dismantle_total_single_qcoin -
            this.bossDirectSingleQcoinRows(loot);
          if (dismantled > 0) {
            this.addInventory('qcoin', 'qcoin-1', -dismantled);
          }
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
    const moves = this.bossInventoryMovesFromRows(loot, this.bossChoices(row));
    this.transaction(() => {
      for (const move of moves) {
        this.addInventory(move.resourceId, move.variantId, move.quantity);
      }
      if (row.dismantle_total_single_qcoin !== null) {
        const dismantled =
          row.dismantle_total_single_qcoin -
          this.bossDirectSingleQcoinRows(loot);
        if (dismantled > 0) {
          this.addInventory('qcoin', 'qcoin-1', dismantled);
        }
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
    // 只展示这些记录实际配置的掉落池；池内零掉落项仍保留在结果中。
    const resourceIds = new Set<string>();
    for (const item of records) {
      for (const resourceId of item.view.dropPool) {
        if (!hidden.has(resourceId)) resourceIds.add(resourceId);
      }
      for (const line of item.view.loot) {
        if (!hidden.has(line.resourceId)) resourceIds.add(line.resourceId);
      }
      if (
        !hidden.has('qcoin') &&
        resourceIds.has('qcoin')
      ) {
        resourceIds.add('qcoin');
      }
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
        let quantity = observed.reduce(
          (sum, item) => sum + item.line.normalizedQuantity,
          0,
        );
        if (resourceId === 'qcoin' && !hidden.has('qcoin')) {
          quantity += records.reduce(
            (sum, item) => sum + (item.view.dismantledQcoin ?? 0),
            0,
          );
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
          clears,
          avgPerClear: clears > 0 ? quantity / clears : null,
        };
      });
    let totalQuantity = records.reduce(
      (sum, item) =>
        sum +
        item.view.loot
          .filter((line) => !hidden.has(line.resourceId))
          .reduce((part, line) => part + line.normalizedQuantity, 0),
      0,
    );
    if (!hidden.has('qcoin')) {
      totalQuantity += records.reduce(
        (sum, item) => sum + (item.view.dismantledQcoin ?? 0),
        0,
      );
    }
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
    if (filters.bossId && !findBoss(filters.bossId)) {
      this.fail(400, 'INVALID_BOSS', 'BOSS 筛选无效。');
    }
    if (
      filters.difficulty !== undefined &&
      !(BOSS_DIFFICULTY_IDS as readonly string[]).includes(filters.difficulty)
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
          BOSS_DIFFICULTY_IDS.indexOf(a.id) -
          BOSS_DIFFICULTY_IDS.indexOf(b.id),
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
      '单次平均实际掉落',
      '每局平均金票',
      '每局平均银票',
      '每通过次数平均产出',
      '统计时间',
    ];
    const rows: unknown[][] = [];
    for (const bucket of stats.difficultyGroups) {
      for (const drop of bucket.drops) {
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
          drop.avgPerClear === null
            ? ''
            : drop.avgPerClear.toFixed(6).replace(/\.?0+$/, ''),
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
      isConsumable: row.is_consumable === 1,
      archivedAt: row.archived_at,
      image: row.image,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listForgeEquipment(): ForgeEquipmentView[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM equipment_items
         WHERE is_consumable = 0 AND archived_at IS NULL
         ORDER BY is_custom ASC, created_at ASC, rowid ASC`,
      )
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
    if (!current || current.is_consumable || current.archived_at !== null) {
      this.fail(404, 'EQUIPMENT_NOT_FOUND', '找不到该装备。');
    }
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
    if (!current || current.archived_at !== null) {
      this.fail(404, 'EQUIPMENT_NOT_FOUND', '找不到该装备。');
    }
    if (!current.is_custom) {
      this.fail(403, 'BUILTIN_EQUIPMENT_READ_ONLY', '内置装备不可删除。');
    }
    const nowIso = this.nowIso();
    this.transaction(() => {
      this.db
        .prepare('UPDATE equipment_items SET archived_at = ?, updated_at = ? WHERE id = ?')
        .run(nowIso, nowIso, id);
      this.db
        .prepare('UPDATE equipment_instances SET archived = 1, updated_at = ? WHERE type_id = ?')
        .run(nowIso, id);
    });
    return { deleted: true };
  }

  private instanceRow(id: string): ForgeInstanceRow | undefined {
    return this.db
      .prepare('SELECT * FROM equipment_instances WHERE id = ?')
      .get(id) as unknown as ForgeInstanceRow | undefined;
  }

  private instanceView(row: ForgeInstanceRow): ForgeInstanceView {
    return {
      id: row.id,
      typeId: row.type_id,
      label: row.label,
      seq: row.seq,
      status: row.status,
      currentStar: row.current_star,
      potentialTier: row.potential_tier,
      note: row.note,
      archived: row.archived === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listForgeInstances(
    typeIdValue?: unknown,
    includeArchived = false,
  ): ForgeInstanceView[] {
    const typeId =
      typeIdValue === undefined || typeIdValue === null || typeIdValue === ''
        ? null
        : String(typeIdValue);
    const rows = (
      typeId === null
        ? this.db
            .prepare(
              `SELECT i.* FROM equipment_instances i
               JOIN equipment_items e ON e.id = i.type_id
               WHERE e.is_hologram = 0
                 ${includeArchived ? '' : 'AND i.archived = 0'}
               ORDER BY i.type_id, i.seq`,
            )
            .all()
        : this.db
            .prepare(
              `SELECT i.* FROM equipment_instances i
               JOIN equipment_items e ON e.id = i.type_id
               WHERE e.is_hologram = 0
                 AND ${includeArchived ? '' : 'i.archived = 0 AND '}i.type_id = ?
               ORDER BY i.seq`,
            )
            .all(typeId)
    ) as unknown as ForgeInstanceRow[];
    return rows.map((row) => this.instanceView(row));
  }

  private instanceLabelValue(
    value: unknown,
    typeId: string,
    exceptId?: string,
  ): string {
    if (typeof value !== 'string') {
      this.fail(400, 'INVALID_INSTANCE_LABEL', '备件名称必须是文字。');
    }
    const label = value.trim();
    if (!label || label.length > 100) {
      this.fail(400, 'INVALID_INSTANCE_LABEL', '备件名称需为 1–100 个字符。');
    }
    const duplicate = this.db
      .prepare(
        `SELECT id FROM equipment_instances
         WHERE type_id = ? AND archived = 0 AND lower(label) = lower(?) AND id <> ?`,
      )
      .get(typeId, label, exceptId ?? '') as unknown as { id: string } | undefined;
    if (duplicate) {
      this.fail(409, 'INSTANCE_LABEL_EXISTS', `该装备下已有名为“${label}”的备件。`);
    }
    return label;
  }

  private instanceStatusValue(
    value: unknown,
    fallback: ForgeInstanceStatus = 'in_use',
  ): ForgeInstanceStatus {
    if (value === undefined) return fallback;
    if (value === 'in_use' || value === 'backup' || value === 'retired') return value;
    this.fail(400, 'INVALID_INSTANCE_STATUS', '备件状态只能是使用中、备用或已退役。');
  }

  private instanceStarValue(value: unknown, fallback = 0): number {
    if (value === undefined) return fallback;
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > 30
    ) {
      this.fail(400, 'INVALID_INSTANCE_STAR', '当前星级必须是 0–30 的整数。');
    }
    return value;
  }

  private instancePotentialValue(value: unknown, fallback = ''): string {
    if (value === undefined) return fallback;
    if (typeof value !== 'string') {
      this.fail(400, 'INVALID_INSTANCE_POTENTIAL', '潜能必须是文字。');
    }
    const text = value.trim();
    if (text.length > 40) {
      this.fail(400, 'INVALID_INSTANCE_POTENTIAL', '潜能最多 40 个字符。');
    }
    return text;
  }

  private instanceNoteValue(value: unknown, fallback = ''): string {
    if (value === undefined) return fallback;
    if (typeof value !== 'string') {
      this.fail(400, 'INVALID_INSTANCE_NOTE', '备件备注必须是文字。');
    }
    const text = value.trim();
    if (text.length > 1000) {
      this.fail(400, 'INVALID_INSTANCE_NOTE', '备件备注最多 1000 个字符。');
    }
    return text;
  }

  createForgeInstance(input: ForgeInstanceInput): ForgeInstanceView {
    if (!input || typeof input !== 'object') {
      this.fail(400, 'INVALID_INSTANCE', '备件格式无效。');
    }
    if (typeof input.typeId !== 'string' || !input.typeId) {
      this.fail(400, 'INVALID_INSTANCE', '请选择装备类型。');
    }
    const equipment = this.equipmentRow(input.typeId);
    if (
      !equipment ||
      equipment.archived_at !== null ||
      equipment.is_consumable === 1
    ) {
      this.fail(409, 'EQUIPMENT_NOT_AVAILABLE', '该装备不在可用的强化装备池中。');
    }
    if (equipment.is_hologram === 1) {
      this.fail(
        409,
        'HOLOGRAM_NO_INSTANCE',
        '全息装备统一归入“全息装备”汇总，不分备件实例，无需添加备件。',
      );
    }
    const status = this.instanceStatusValue(input.status);
    const currentStar = this.instanceStarValue(input.currentStar);
    const potentialTier = this.instancePotentialValue(input.potentialTier);
    const note = this.instanceNoteValue(input.note);
    const nowIso = this.nowIso();
    const id = randomUUID();
    let result: ForgeInstanceView | null = null;
    this.transaction(() => {
      const nextSeq =
        (
          this.db
            .prepare(
              'SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM equipment_instances WHERE type_id = ?',
            )
            .get(equipment.id) as unknown as { seq: number }
        ).seq;
      const label =
        input.label === undefined
          ? this.instanceLabelValue(`${equipment.name} #${nextSeq}`, equipment.id)
          : this.instanceLabelValue(input.label, equipment.id);
      this.db
        .prepare(
          `INSERT INTO equipment_instances
            (id, type_id, label, seq, status, current_star, potential_tier,
             note, archived, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        )
        .run(
          id,
          equipment.id,
          label,
          nextSeq,
          status,
          currentStar,
          potentialTier,
          note,
          nowIso,
          nowIso,
        );
      result = this.instanceView(this.instanceRow(id)!);
    });
    return result!;
  }

  updateForgeInstance(
    id: string,
    input: ForgeInstanceUpdateInput,
  ): ForgeInstanceView {
    const current = this.instanceRow(id);
    if (!current || current.archived === 1) {
      this.fail(404, 'INSTANCE_NOT_FOUND', '找不到这个备件。');
    }
    if (!input || typeof input !== 'object') {
      this.fail(400, 'INVALID_INSTANCE', '备件更新格式无效。');
    }
    const label =
      input.label === undefined
        ? current.label
        : this.instanceLabelValue(input.label, current.type_id, id);
    const status = this.instanceStatusValue(input.status, current.status);
    const currentStar = this.instanceStarValue(input.currentStar, current.current_star);
    const potentialTier = this.instancePotentialValue(
      input.potentialTier,
      current.potential_tier,
    );
    const note = this.instanceNoteValue(input.note, current.note);
    this.db
      .prepare(
        `UPDATE equipment_instances
         SET label = ?, status = ?, current_star = ?, potential_tier = ?,
             note = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(label, status, currentStar, potentialTier, note, this.nowIso(), id);
    return this.instanceView(this.instanceRow(id)!);
  }

  deleteForgeInstance(id: string): { deleted: true; recordCount: number } {
    const current = this.instanceRow(id);
    if (!current) this.fail(404, 'INSTANCE_NOT_FOUND', '找不到这个备件。');
    if (current.archived === 1) {
      return { deleted: true, recordCount: this.forgeRecordCountForInstance(id) };
    }
    this.db
      .prepare(
        'UPDATE equipment_instances SET archived = 1, updated_at = ? WHERE id = ?',
      )
      .run(this.nowIso(), id);
    return { deleted: true, recordCount: this.forgeRecordCountForInstance(id) };
  }

  private forgeRecordCountForInstance(instanceId: string): number {
    return (
      this.db
        .prepare('SELECT COUNT(*) AS count FROM forge_records WHERE instance_id = ?')
        .get(instanceId) as unknown as { count: number }
    ).count;
  }

  private defaultInstanceForCreate(equipment: ForgeEquipmentRow): ForgeInstanceRow {
    const active = this.db
      .prepare(
        `SELECT * FROM equipment_instances
         WHERE type_id = ? AND archived = 0
         ORDER BY seq LIMIT 1`,
      )
      .get(equipment.id) as unknown as ForgeInstanceRow | undefined;
    if (active) return active;
    const nextSeq =
      (
        this.db
          .prepare(
            'SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM equipment_instances WHERE type_id = ?',
          )
          .get(equipment.id) as unknown as { seq: number }
      ).seq;
    const nowIso = this.nowIso();
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO equipment_instances
          (id, type_id, label, seq, status, current_star, potential_tier,
           note, archived, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'in_use', 0, '', '', 0, ?, ?)`,
      )
      .run(id, equipment.id, `${equipment.name} #${nextSeq}`, nextSeq, nowIso, nowIso);
    return this.instanceRow(id)!;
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
    const instance = row.instance_id === null ? undefined : this.instanceRow(row.instance_id);
    if (row.instance_id !== null && !instance) {
      this.fail(500, 'FORGE_INSTANCE_MISSING', '强化记录引用的备件缺失，请恢复备份。');
    }
    return {
      id: row.id,
      equipmentId: row.equipment_id,
      instanceId: instance?.id ?? null,
      instanceLabel: instance?.label ?? '全息装备（不分备件）',
      instanceStatus: instance?.status ?? 'in_use',
      instanceCurrentStar: instance?.current_star ?? 0,
      instancePotentialTier: instance?.potential_tier ?? '',
      instanceArchived: instance ? instance.archived === 1 : false,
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
    if (
      !equipment ||
      equipment.archived_at !== null ||
      equipment.is_consumable === 1
    ) {
      this.fail(
        409,
        'EQUIPMENT_NOT_AVAILABLE',
        '该装备不在可用的强化装备池中，不能新增强化记录。',
      );
    }
    const initial = this.inventoryTotal(equipment.cost_resource_id);
    if (initial <= 0) {
      this.fail(409, 'INVENTORY_INSUFFICIENT', '当前可用资源为 0，无法记录强化消耗。请先在“现有资源”中填写初始库存。');
    }
    const { nodes, total } = this.normalizeForgeNodes(input.type, input.nodes, initial);
    const note = typeof input.note === 'string' ? input.note.trim().slice(0, 1000) : '';
    const id = randomUUID();
    const nowIso = this.nowIso();
    this.transaction(() => {
      let instanceId: string | null = null;
      if (equipment.is_hologram === 1) {
        // 全息装备保留具体名称/图标快照，但不进入备件实例层。
        instanceId = null;
      } else if (input.instanceId !== undefined && input.instanceId !== null) {
        if (typeof input.instanceId !== 'string' || !input.instanceId.trim()) {
          this.fail(400, 'INVALID_INSTANCE', '备件 ID 格式无效。');
        }
        const instance = this.instanceRow(input.instanceId);
        if (!instance) this.fail(404, 'INSTANCE_NOT_FOUND', '找不到所选备件。');
        if (instance.type_id !== equipment.id) {
          this.fail(409, 'INSTANCE_TYPE_MISMATCH', '所选备件不属于这个装备类型。');
        }
        if (instance.archived === 1) {
          this.fail(409, 'INSTANCE_ARCHIVED', '该备件已归档，不能新增强化记录。');
        }
        instanceId = instance.id;
      } else {
        instanceId = this.defaultInstanceForCreate(equipment).id;
      }
      this.db
        .prepare(
          `INSERT INTO forge_records
            (id, equipment_id, instance_id, equipment_name, equipment_image,
             is_hologram, resource_id, type, note, initial_quantity,
             total_consumed, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          equipment.id,
          instanceId,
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
      // 普通装备以类型聚合（多个备件不重复计数）；所有全息装备统一归入“全息装备”一项。
      const key = record.isHologram ? 'hologram' : record.equipmentId;
      let group = groups.get(key);
      if (!group) {
        group = {
          equipmentId: record.isHologram ? 'hologram' : record.equipmentId,
          equipmentName: record.isHologram ? '全息装备' : record.equipmentName,
          equipmentImage: record.isHologram ? null : record.equipmentImage,
          isHologram: record.isHologram,
          resourceId: record.isHologram ? 'mixed' : record.resourceId,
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
   * 手动使用/破碎：只减少当前库存并写一条独立流水，不回写历史累计获取。
   * 任意校验或库存不足会在事务内整笔回滚。
   */
  consumeInventory(raw: unknown): InventoryConsumptionDetail {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      this.fail(400, 'INVALID_CONSUMPTION', '使用/破碎内容格式无效。');
    }
    const input = raw as {
      resourceId?: unknown;
      variantId?: unknown;
      quantity?: unknown;
      action?: unknown;
      rewardResourceId?: unknown;
    };
    if (typeof input.resourceId !== 'string') {
      this.fail(400, 'INVALID_CONSUMPTION', '请选择要使用或丢失的资源。');
    }
    const resource = this.db
      .prepare('SELECT id, name, category, kind FROM resources WHERE id = ?')
      .get(input.resourceId) as
      | { id: string; name: string; category: string; kind: string }
      | undefined;
    if (!resource) {
      this.fail(404, 'RESOURCE_NOT_FOUND', '找不到这个物品。');
    }
    const expectedAction = manualConsumptionAction(resource);
    if (expectedAction === null) {
      this.fail(
        400,
        'MANUAL_CONSUMPTION_EXCLUDED',
        `“${resource.name}”已有独立消耗台账，或按既有强化/分解口径处理，不通过手动使用/丢失扣减。`,
      );
    }
    if (
      input.action !== undefined &&
      (typeof input.action !== 'string' || input.action !== expectedAction)
    ) {
      this.fail(
        400,
        'INVALID_CONSUMPTION_ACTION',
        expectedAction === 'lost'
          ? `“${resource.name}”属于装备/饰品/BOSS 掉落装备，只能记录丢失。`
          : `“${resource.name}”只能记录使用。`,
      );
    }
    const variantId =
      input.variantId === undefined || input.variantId === null
        ? null
        : input.variantId;
    let variantLabel: string | null = null;
    let faceValue: number | null = null;
    if (variantId !== null) {
      this.fail(400, 'VARIANT_NOT_SUPPORTED', `“${resource.name}”不支持规格。`);
    }
    const quantity = this.optionalInt(input.quantity, '使用/丢失数量', 1, Number.MAX_SAFE_INTEGER);
    if (quantity === null) {
      this.fail(400, 'INVALID_CONSUMPTION_QUANTITY', '使用/丢失数量必须是大于 0 的整数。');
    }
    const normalizedQuantity = quantity * (faceValue ?? 1);
    if (!Number.isSafeInteger(normalizedQuantity)) {
      this.fail(400, 'QUANTITY_OVERFLOW', '使用/丢失数量超出可安全记录的范围。');
    }
    const action: InventoryConsumptionAction = expectedAction;
    const note = consumptionNote(action, resource.id);
    const goldGained = isAllotmentCard(resource.id)
      ? quantity * ALLOTMENT_CARD_GOLD_PER_CARD
      : null;
    if (goldGained !== null && !Number.isSafeInteger(goldGained)) {
      this.fail(400, 'QUANTITY_OVERFLOW', '分配卡兑换的金币数量超出可安全记录的范围。');
    }
    let rewardResourceId: string | null = null;
    let rewardResourceName: string | null = null;
    let rewardQuantity: number | null = null;
    let rewardInventoryVariantId: string | null = null;
    if (resource.id === BOSS_CHAOTIC_BOX_RESOURCE_ID) {
      const selected = input.rewardResourceId;
      if (
        typeof selected !== 'string' ||
        !(BOSS_CHAOTIC_BOX_CHOICE_IDS as readonly string[]).includes(selected)
      ) {
        this.fail(
          400,
          'CHAOTIC_BOX_CHOICE_REQUIRED',
          '使用混沌漆黑饰品箱时，必须手动选择 7 项中的 1 件作为实际获得的物品。',
        );
      }
      const reward = this.db
        .prepare('SELECT id, name FROM resources WHERE id = ?')
        .get(selected) as unknown as { id: string; name: string } | undefined;
      if (!reward) this.fail(400, 'REWARD_RESOURCE_NOT_FOUND', '找不到所选的开箱奖励物品。');
      rewardResourceId = reward.id;
      rewardResourceName = reward.name;
      rewardQuantity = quantity;
      rewardInventoryVariantId = null;
    } else if (resource.id === BOSS_GIANT_MASS_RESOURCE_ID) {
      rewardQuantity = quantity * BOSS_GIANT_MASS_QCOIN_VALUE;
      if (!Number.isSafeInteger(rewardQuantity)) {
        this.fail(400, 'QUANTITY_OVERFLOW', '巨型奎纳水晶块折算的 Q币数量超出可记录范围。');
      }
      const reward = this.db
        .prepare("SELECT name FROM resources WHERE id = 'qcoin'")
        .get() as unknown as { name: string } | undefined;
      rewardResourceId = 'qcoin';
      rewardResourceName = reward?.name ?? 'Q币';
      // 每个巨型奎纳水晶块使用后获得 100 颗 Q币，以 Q币 ×100 规格入账。
      rewardInventoryVariantId = 'qcoin-100';
    }
    const nowIso = this.nowIso();
    let insertedId = 0;
    this.transaction(() => {
      const current = this.db
        .prepare(
          'SELECT id, quantity FROM inventory WHERE resource_id = ? AND variant_id IS ?',
        )
        .get(resource.id, variantId) as
        | { id: number; quantity: number }
        | undefined;
      const held = current?.quantity ?? 0;
      if (!current || held < quantity) {
        this.fail(
          409,
          'INVENTORY_INSUFFICIENT',
          `现有资源中的“${resource.name}${variantLabel ? ` · ${variantLabel}` : ''}”不足（需要使用 ${quantity}，当前 ${held}）。`,
        );
      }
      const next = held - quantity;
      this.db
        .prepare('UPDATE inventory SET quantity = ?, updated_at = ? WHERE id = ?')
        .run(next, nowIso, current.id);
      const result = this.db
        .prepare(
          `INSERT INTO inventory_consumptions
            (resource_id, variant_id, quantity, normalized_quantity,
             face_value_snapshot, resource_name_snapshot, variant_label_snapshot,
             action, note, created_at, reward_resource_id, reward_quantity)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          resource.id,
          variantId,
          quantity,
          normalizedQuantity,
          faceValue,
          resource.name,
          variantLabel,
          action,
          note,
          nowIso,
          rewardResourceId,
          rewardQuantity,
        );
      insertedId = Number(result.lastInsertRowid);
      if (goldGained !== null && goldGained > 0) {
        this.addInventory('mesos', null, goldGained);
        const gold = this.db
          .prepare("SELECT name FROM resources WHERE id = 'mesos'")
          .get() as unknown as { name: string } | undefined;
        this.db
          .prepare(
            `INSERT INTO inventory_exchanges
              (source_resource_id, source_name_snapshot, source_quantity,
               target_resource_id, target_name_snapshot, target_quantity, note, created_at)
             VALUES (?, ?, ?, 'mesos', ?, ?, ?, ?)`,
          )
          .run(
            resource.id,
            resource.name,
            quantity,
            gold?.name ?? '金币',
            goldGained,
            note,
            nowIso,
          );
      }
      if (rewardResourceId !== null && rewardQuantity !== null) {
        this.addInventory(
          rewardResourceId,
          rewardInventoryVariantId,
          rewardInventoryVariantId === 'qcoin-100' ? quantity : rewardQuantity,
        );
      }
    });
    return {
      id: insertedId,
      time: nowIso,
      resourceId: resource.id,
      resourceName: resource.name,
      variantId,
      variantLabel,
      quantity,
      normalizedQuantity,
      faceValue,
      action,
      note,
      goldGained,
      rewardResourceId,
      rewardResourceName,
      rewardQuantity,
    };
  }

  /**
   * 只读资源台账：已确认的刷怪/爬塔/BOSS/分解获取、BOSS/强化/手动消耗，以及当前库存。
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
        manualConsumed: 0,
        exchangeAcquired: 0,
        rewardAcquired: 0,
        currentQuantity: 0,
        currentRecorded: false,
      });
    }
    const addAcquired = (
      resourceId: string,
      quantity: number,
      kind: 'direct' | 'boss' | 'dismantled' | 'exchange' | 'reward',
    ) => {
      if (!ids.has(resourceId) || quantity <= 0) return;
      const entry = totals.get(resourceId)!;
      entry.totalAcquired += quantity;
      if (kind === 'direct') entry.directAcquired += quantity;
      else if (kind === 'boss') entry.bossAcquired += quantity;
      else if (kind === 'exchange') entry.exchangeAcquired += quantity;
      else if (kind === 'reward') entry.rewardAcquired += quantity;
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
        // 两种特殊开箱物品在结算时直接换算为奖励：饰品箱 → 玩家自选的 7 项之一；
        // 巨型奎纳水晶块 → Q币 ×100。台账按实际入账的奖励统计。
        if (
          line.resourceId === BOSS_CHAOTIC_BOX_RESOURCE_ID ||
          line.resourceId === BOSS_GIANT_MASS_RESOURCE_ID
        ) {
          continue;
        }
        addAcquired(line.resourceId, line.normalizedQuantity, 'boss');
      }
      for (const choice of record.chaoticBoxChoices) {
        addAcquired(choice.resourceId, choice.quantity, 'boss');
      }
      const giantMassCount = record.loot
        .filter((line) => line.resourceId === BOSS_GIANT_MASS_RESOURCE_ID)
        .reduce((sum, line) => sum + line.quantity, 0);
      if (giantMassCount > 0) {
        addAcquired('qcoin', giantMassCount * 100, 'boss');
      }
      if (record.dismantledQcoin !== null && record.dismantledQcoin > 0) {
        addAcquired('qcoin', record.dismantledQcoin, 'dismantled');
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

    const manualRows = this.db
      .prepare(
        `SELECT ic.id, ic.resource_id, ic.variant_id, ic.quantity, ic.normalized_quantity,
                ic.face_value_snapshot, ic.resource_name_snapshot,
                ic.variant_label_snapshot, ic.action, ic.note, ic.created_at,
                ic.reward_resource_id, ic.reward_quantity,
                r.name AS reward_resource_name
         FROM inventory_consumptions ic
         LEFT JOIN resources r ON r.id = ic.reward_resource_id
         ORDER BY ic.created_at DESC, ic.id DESC`,
      )
      .all() as unknown as {
      id: number;
      resource_id: string;
      variant_id: string | null;
      quantity: number;
      normalized_quantity: number;
      face_value_snapshot: number | null;
      resource_name_snapshot: string;
      variant_label_snapshot: string | null;
      action: InventoryConsumptionAction;
      note: InventoryConsumptionDetail['note'];
      created_at: string;
      reward_resource_id: string | null;
      reward_quantity: number | null;
      reward_resource_name: string | null;
    }[];
    const manualDetails: InventoryConsumptionDetail[] = manualRows.map((row) => {
      const entry = totals.get(row.resource_id);
      if (entry) {
        entry.totalConsumed += row.normalized_quantity;
        entry.manualConsumed += row.normalized_quantity;
      }
      if (row.reward_resource_id !== null && row.reward_quantity !== null) {
        addAcquired(row.reward_resource_id, row.reward_quantity, 'reward');
      }
      return {
        id: row.id,
        time: row.created_at,
        resourceId: row.resource_id,
        resourceName: row.resource_name_snapshot,
        variantId: row.variant_id,
        variantLabel: row.variant_label_snapshot,
        quantity: row.quantity,
        normalizedQuantity: row.normalized_quantity,
        faceValue: row.face_value_snapshot,
        action: row.action,
        note: row.note,
        goldGained:
          row.note === '使用分配卡换取金币'
            ? row.quantity * ALLOTMENT_CARD_GOLD_PER_CARD
            : null,
        rewardResourceId: row.reward_resource_id,
        rewardResourceName: row.reward_resource_name,
        rewardQuantity: row.reward_quantity,
      };
    });

    const exchangeRows = this.db
      .prepare(
        `SELECT id, source_resource_id, source_name_snapshot, source_quantity,
                target_resource_id, target_name_snapshot, target_quantity, note, created_at
         FROM inventory_exchanges
         ORDER BY created_at DESC, id DESC`,
      )
      .all() as unknown as {
      id: number;
      source_resource_id: string;
      source_name_snapshot: string;
      source_quantity: number;
      target_resource_id: string;
      target_name_snapshot: string;
      target_quantity: number;
      note: string;
      created_at: string;
    }[];
    const exchangeDetails: InventoryExchangeDetail[] = exchangeRows.map((row) => {
      addAcquired(row.target_resource_id, row.target_quantity, 'exchange');
      return {
        id: row.id,
        time: row.created_at,
        sourceResourceId: row.source_resource_id,
        sourceResourceName: row.source_name_snapshot,
        sourceQuantity: row.source_quantity,
        targetResourceId: row.target_resource_id,
        targetResourceName: row.target_name_snapshot,
        targetQuantity: row.target_quantity,
        note: row.note,
      };
    });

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
      inventoryConsumptions: manualDetails,
      inventoryExchanges: exchangeDetails,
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
