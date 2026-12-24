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
  /** 刷怪结束后的实际用时；爬塔计时不需要填写。 */
  durationSeconds?: number;
  roundingStepSeconds?: number;
  rateDecimals?: number;
  note?: string;
  monsterKills?: number | null;
  dismantleTotalSingleQcoin?: number | null;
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
}

export interface CorrectionInput extends UpdateSessionInput {
  reason: string;
  entries?: LootEntryInput[];
  durationSeconds?: number;
}

export interface SaveDetailsInput {
  entries: LootEntryInput[];
  monsterKills?: number | null;
  dismantleTotalSingleQcoin?: number | null;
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
  currentQuantity: number;
  currentRecorded: boolean;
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
