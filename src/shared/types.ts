import type {
  Activity,
  ResourceKind,
  ResourceScope,
  SessionStatus,
} from './domain.ts';
import type { ExpTableEntry } from './exp.ts';
import type { BossDifficulty } from './boss.ts';
import type { ForgeType } from './forge.ts';

export interface ResourceVariantView {
  id: string;
  label: string;
  faceValue: number;
  sortOrder: number;
  icon: string | null;
}

export interface ResourceView {
  id: string;
  name: string;
  category: string;
  kind: ResourceKind;
  aliases: string;
  scopes: ResourceScope[];
  variants: ResourceVariantView[];
  sortOrder: number;
  active: boolean;
  icon: string | null;
}

export interface SceneView {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

export interface ModeView {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

export interface SettingsView {
  defaultRoundingStepSeconds: number;
  defaultRateDecimals: number;
  activeLoadoutSlot: number;
  hiddenResourceIds: string[];
}

export interface LoadoutView {
  slot: number;
  name: string;
  note: string;
  panelValue: number | null;
  dropRateBp: number | null;
  updatedAt: string;
}

export interface LoadoutSnapshotView {
  slot: number;
  name: string;
  note: string;
  panelValue: number | null;
  dropRateBp: number | null;
}

export interface CatalogResponse {
  resources: ResourceView[];
  scenes: SceneView[];
  modes: ModeView[];
  loadouts: LoadoutView[];
  settings: SettingsView;
  limits: { huntMaxSeconds: number };
  categories: { id: string; name: string }[];
}

export interface LootLineView {
  resourceId: string;
  variantId: string | null;
  quantity: number;
  normalizedQuantity: number;
  resourceName: string;
  variantLabel: string | null;
  faceValue: number | null;
}

export interface CorrectionSummaryView {
  id: number;
  reason: string;
  createdAt: string;
  beforeActualMs?: number | null;
  afterActualMs?: number | null;
  beforeEffectiveSeconds?: number | null;
  afterEffectiveSeconds?: number | null;
}

export interface SessionView {
  id: string;
  activity: Activity;
  sceneId: string | null;
  sceneName: string | null;
  modeId: string | null;
  modeName: string | null;
  floorStart: number | null;
  floorEnd: number | null;
  roundingStepSeconds: number;
  rateDecimals: number;
  startedAt: string;
  endedAt: string | null;
  autoEnded: boolean;
  actualMs: number | null;
  effectiveSeconds: number | null;
  monsterKills: number | null;
  dismantleTotalSingleQcoin: number | null;
  dismantledQcoin: number | null;
  /** 索尔艾尔达碎片本局开始前 / 结束后的数量；两者都记录时启用差值推导。 */
  solErdaStart: number | null;
  solErdaEnd: number | null;
  /** 本局推导获取 = max(0, 结束 − 开始)；未启用差值时为 null。 */
  solErdaGain: number | null;
  inventoryApplied: boolean;
  loadout: LoadoutSnapshotView | null;
  status: SessionStatus;
  note: string;
  createdAt: string;
  updatedAt: string;
  finalizedAt: string | null;
  voidReason: string | null;
  voidedAt: string | null;
  loot: LootLineView[];
  corrections: CorrectionSummaryView[];
}

export interface LootEntryInput {
  resourceId: string;
  variantId?: string | null;
  quantity: number;
}

export interface CreateSessionInput {
  activity: Activity;
  sceneId?: string | null;
  modeId?: string | null;
  floorStart?: number | null;
  floorEnd?: number | null;
  /** 刷怪结束后的可选实际用时（不强制、不设业务上限）；爬塔计时不需要填写。 */
  durationSeconds?: number | null;
  roundingStepSeconds?: number;
  rateDecimals?: number;
  note?: string;
  monsterKills?: number | null;
  dismantleTotalSingleQcoin?: number | null;
  solErdaStart?: number | null;
  solErdaEnd?: number | null;
  /** 结束小于开始时，玩家已确认按 0 获取处理。 */
  solErdaClampZero?: boolean;
  loadoutSlot?: number | null;
}

export interface UpdateSessionInput {
  roundingStepSeconds?: number;
  rateDecimals?: number;
  sceneId?: string | null;
  modeId?: string | null;
  floorStart?: number | null;
  floorEnd?: number | null;
  note?: string;
  monsterKills?: number | null;
  dismantleTotalSingleQcoin?: number | null;
  solErdaStart?: number | null;
  solErdaEnd?: number | null;
  solErdaClampZero?: boolean;
  /** 待确认记录可按 OCR 校验后的用时修正；刷怪留空 / null 表示清除可选计时。 */
  durationSeconds?: number | null;
}

export interface CorrectionInput extends UpdateSessionInput {
  reason: string;
  entries?: LootEntryInput[];
  durationSeconds?: number | null;
}

export interface SaveDetailsInput {
  entries: LootEntryInput[];
  monsterKills?: number | null;
  dismantleTotalSingleQcoin?: number | null;
  solErdaStart?: number | null;
  solErdaEnd?: number | null;
  solErdaClampZero?: boolean;
}

export interface SessionListResponse {
  sessions: SessionView[];
}

export interface StatsVariantRow {
  id: string;
  label: string;
  faceValue: number;
  quantity: number;
  recordedCount: number;
  usedEffectiveSeconds: number;
  rate: string | null;
}

export interface StatsResourceRow {
  resourceId: string;
  name: string;
  category: string;
  kind: ResourceKind;
  quantity: number;
  directQuantity: number;
  dismantledQuantity: number;
  recordedCount: number;
  runCount: number;
  usedEffectiveSeconds: number;
  rate: string | null;
  variants: StatsVariantRow[];
}

export interface StatsGroup {
  key: string;
  loadout: LoadoutSnapshotView | null;
  activity: Activity;
  sceneId: string | null;
  sceneName: string | null;
  modeId: string | null;
  modeName: string | null;
  floorStart: number | null;
  floorEnd: number | null;
  runCount: number;
  totalActualMs: number;
  totalEffectiveSeconds: number;
  killsTotal: number;
  killsRecordedCount: number;
  killsRate: string | null;
  resources: StatsResourceRow[];
}

export const TIME_GROUPING_OPTIONS = [
  { value: 'none', label: '不按时间' },
  { value: 'day', label: '按天' },
  { value: 'week', label: '按周' },
  { value: 'month', label: '按月' },
] as const;

export type TimeGrouping = (typeof TIME_GROUPING_OPTIONS)[number]['value'];

export const TIME_GRANULARITY_OPTIONS = [
  { value: 'whole', label: '整日汇总' },
  { value: 'hour', label: '按小时' },
  { value: 'count', label: '按次数' },
] as const;

export type TimeGranularity = (typeof TIME_GRANULARITY_OPTIONS)[number]['value'];

export interface StatsTimeGroup {
  key: string;
  label: string;
  startAt: string;
  endAt: string;
  runCount: number;
  totalActualMs: number;
  totalEffectiveSeconds: number;
  killsTotal: number;
  killsRecordedCount: number;
  killsRate: string | null;
  resources: StatsResourceRow[];
}

export interface StatsResponse {
  precision: number;
  timeGrouping: TimeGrouping;
  timeGranularity: TimeGranularity;
  countBucketSize: number;
  groups: StatsGroup[];
  timeGroups: StatsTimeGroup[];
  /** 已完成并填写实际用时的 BOSS 记录，用来补充囤货目标的历史效率。 */
  bossEfficiency?: { resourceId: string; quantity: number; seconds: number; samples: number }[];
  totals: {
    runCount: number;
    totalActualMs: number;
    totalEffectiveSeconds: number;
  };
}

export interface StatsFilters {
  activity?: Activity;
  sceneId?: string;
  modeId?: string;
  from?: string;
  to?: string;
  floorFrom?: number;
  floorTo?: number;
  loadoutSlot?: number;
  precision?: number;
  timeGrouping?: TimeGrouping;
  timeGranularity?: TimeGranularity;
  countBucketSize?: number;
}

export interface InventoryLineView {
  resourceId: string;
  variantId: string | null;
  quantity: number;
  percentMillionths: number | null;
  updatedAt: string;
}

export interface InventoryResponse {
  entries: InventoryLineView[];
  updatedAt: string | null;
  expLevel: number;
}

/** 现有资源的只读历史对照：已确认获取、已确认消耗与当前库存分开统计。 */
export interface ResourceLedgerEntry {
  resourceId: string;
  totalAcquired: number;
  directAcquired: number;
  bossAcquired: number;
  dismantledQcoinAcquired: number;
  totalConsumed: number;
  bossTicketConsumed: number;
  forgeConsumed: number;
  manualConsumed: number;
  /** 分配卡使用换来的金币等兑换获取（已计入 totalAcquired）。 */
  exchangeAcquired: number;
  /** 开箱 / 使用物品后获得的奖励（已计入 totalAcquired）。 */
  rewardAcquired: number;
  currentQuantity: number;
  currentRecorded: boolean;
}

export type InventoryConsumptionAction = 'use' | 'lost' | 'break';
export type InventoryConsumptionNote =
  | '手动使用'
  | '手动丢失'
  | '使用分配卡换取金币'
  | '手动破碎';

export interface InventoryExchangeDetail {
  id: number;
  time: string;
  sourceResourceId: string;
  sourceResourceName: string;
  sourceQuantity: number;
  targetResourceId: string;
  targetResourceName: string;
  targetQuantity: number;
  note: string;
}

export interface InventoryConsumptionDetail {
  id: number;
  time: string;
  resourceId: string;
  resourceName: string;
  variantId: string | null;
  variantLabel: string | null;
  quantity: number;
  normalizedQuantity: number;
  faceValue: number | null;
  action: InventoryConsumptionAction;
  note: InventoryConsumptionNote;
  /** 分配卡使用时自动增加的金币数量（兑换获取）；其他操作为 null。 */
  goldGained: number | null;
  /** 特殊开箱奖励（混沌漆黑饰品箱自选物品 / 巨型奎纳水晶块的 Q币奖励）。 */
  rewardResourceId: string | null;
  rewardResourceName: string | null;
  rewardQuantity: number | null;
}

export interface BossTicketConsumptionDetail {
  recordId: string;
  time: string;
  bossId: string;
  bossName: string;
  difficulty: BossDifficulty;
  difficultyName: string;
  clears: number;
  ticketsUsed: number;
  ticketResourceId: 'silver-ticket' | 'gold-ticket';
  ticketsManual: boolean;
  note: string;
}

export interface ForgeConsumptionDetail {
  recordId: string;
  time: string;
  equipmentId: string;
  equipmentName: string;
  equipmentImage: string | null;
  isHologram: boolean;
  type: ForgeType;
  typeLabel: string;
  resourceId: 'qcoin' | 'mapae-fragment';
  totalConsumed: number;
  note: string;
}

export interface ResourceLedgerResponse {
  generatedAt: string;
  entries: ResourceLedgerEntry[];
  bossTicketConsumptions: BossTicketConsumptionDetail[];
  forgeConsumptions: ForgeConsumptionDetail[];
  inventoryConsumptions: InventoryConsumptionDetail[];
  inventoryExchanges: InventoryExchangeDetail[];
}

export interface ExpTableView {
  entries: ExpTableEntry[];
  isDefault: boolean;
  minLevel: number | null;
  maxLevel: number | null;
  count: number;
}

export interface InventoryChangeInput {
  resourceId: string;
  variantId?: string | null;
  quantity: number | null;
  percentMillionths?: number | null;
}

export interface OcrExpResult {
  rawText: string;
  expValue: number | null;
  percentMillionths: number | null;
  engine: string;
}

export interface BattleAnalysisOcrResult {
  rawText: string;
  /** Battle Duration，转成秒；未识别为 null。 */
  battleDurationSeconds: number | null;
  /** Enemies Defeated */
  enemiesDefeated: number | null;
  /** EXP Acquired */
  expAcquired: number | null;
  /** Mesos Acquired */
  mesosAcquired: number | null;
  engine: string;
}

export interface BackupFile {
  format: 'gmsrq-backup';
  version: number;
  exportedAt: string;
  appVersion: string;
  data: Record<string, Record<string, unknown>[]>;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}
