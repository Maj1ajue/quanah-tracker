import {
  BOSSES,
  BOSS_DIFFICULTY_LABELS,
  actualPresetRateBp,
  findBossDifficulty,
  presetDropRateBp,
  type BossDifficulty,
  type BossStatsResponse,
} from '../shared/boss.ts';
import type { InventoryResponse, ResourceView } from '../shared/types.ts';
import { ownedQuantity } from './goals.ts';

export const BOSS_GOALS_STORAGE_KEY = 'quanah-craze.boss-goals';

export interface BossGoalTicketChange {
  changedAt: string;
  from: number | null;
  to: number | null;
}

export interface BossDropGoal {
  id: string;
  resourceId: string;
  bossId: string;
  difficulty: BossDifficulty;
  targetQuantity: number;
  ticketPerClearOverride: number | null;
  ticketHistory: BossGoalTicketChange[];
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function isBossGoal(value: unknown): value is BossDropGoal {
  if (!value || typeof value !== 'object') return false;
  const goal = value as Partial<BossDropGoal>;
  return (
    typeof goal.id === 'string' &&
    goal.id.length > 0 &&
    typeof goal.resourceId === 'string' &&
    goal.resourceId.length > 0 &&
    typeof goal.bossId === 'string' &&
    goal.bossId.length > 0 &&
    ['hard', 'chaos', 'extreme'].includes(String(goal.difficulty)) &&
    typeof goal.targetQuantity === 'number' &&
    Number.isSafeInteger(goal.targetQuantity) &&
    goal.targetQuantity >= 1 &&
    typeof goal.createdAt === 'string' &&
    typeof goal.updatedAt === 'string'
  );
}

export function readBossGoals(): BossDropGoal[] {
  try {
    const raw = localStorage.getItem(BOSS_GOALS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isBossGoal).map((goal) => ({
      ...goal,
      ticketPerClearOverride:
        typeof goal.ticketPerClearOverride === 'number' &&
        Number.isInteger(goal.ticketPerClearOverride) &&
        goal.ticketPerClearOverride >= 0
          ? goal.ticketPerClearOverride
          : null,
      ticketHistory: Array.isArray(goal.ticketHistory)
        ? goal.ticketHistory.filter(
            (item): item is BossGoalTicketChange =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as BossGoalTicketChange).changedAt === 'string',
          )
        : [],
      completed: typeof goal.completed === 'boolean' ? goal.completed : false,
      completedAt: typeof goal.completedAt === 'string' ? goal.completedAt : null,
    }));
  } catch {
    return [];
  }
}

export function writeBossGoals(goals: BossDropGoal[]): void {
  try {
    localStorage.setItem(BOSS_GOALS_STORAGE_KEY, JSON.stringify(goals));
    window.dispatchEvent(new Event('quanah-craze:boss-goals-change'));
  } catch {
    // 本地存储不可用时，目标仍保留在本次页面状态中。
  }
}

export function newBossGoal(
  input: {
    resourceId: string;
    bossId: string;
    difficulty: BossDifficulty;
    targetQuantity: number;
    ticketPerClearOverride: number | null;
  },
  now = new Date().toISOString(),
): BossDropGoal {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `boss-goal-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  return {
    id,
    ...input,
    ticketHistory:
      input.ticketPerClearOverride === null
        ? []
        : [{ changedAt: now, from: null, to: input.ticketPerClearOverride }],
    completed: false,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function bossGoalAssociations(resourceId: string): {
  bossId: string;
  bossName: string;
  difficulty: BossDifficulty;
  difficultyName: string;
}[] {
  const associations: {
    bossId: string;
    bossName: string;
    difficulty: BossDifficulty;
    difficultyName: string;
  }[] = [];
  for (const boss of BOSSES) {
    for (const difficulty of boss.difficulties) {
      if (difficulty.drops.some((drop) => drop.resourceId === resourceId)) {
        associations.push({
          bossId: boss.id,
          bossName: boss.name,
          difficulty: difficulty.id,
          difficultyName: difficulty.name,
        });
      }
    }
  }
  return associations;
}

export type BossGoalStatus =
  | 'achieved'
  | 'in_progress'
  | 'insufficient_samples'
  | 'rate_pending';

export type BossGoalEstimateSource =
  | 'achieved'
  | 'history'
  | 'theory'
  | 'insufficient'
  | 'unknown'
  | 'zero-rate';

export interface BossGoalProgress {
  goal: BossDropGoal;
  resource: ResourceView | null;
  current: number;
  remaining: number;
  inventoryRecorded: boolean;
  ticketResourceId: 'gold-ticket' | 'silver-ticket' | null;
  ticketResourceName: string | null;
  defaultTicketsPerClear: number | null;
  ticketsPerClear: number | null;
  ticketManual: boolean;
  baseRateBp: number | null;
  loadoutDropRateBp: number | null;
  calculatedRateBp: number | null;
  theoryClears: number | null;
  theoryTickets: number | null;
  actualClears: number;
  actualGoldTickets: number;
  actualSilverTickets: number;
  recordedDropClears: number;
  actualAtLeastOneRate: number | null;
  actualExpectedQuantity: number | null;
  historyAtLeastClears: number | null;
  historyExpectedClears: number | null;
  estimatedClears: number | null;
  estimatedTickets: number | null;
  estimateSource: BossGoalEstimateSource;
  status: BossGoalStatus;
}

export function computeBossGoalProgress(
  goal: BossDropGoal,
  options: {
    resource: ResourceView | null;
    inventory: InventoryResponse | null;
    bossStats: BossStatsResponse | null;
    loadoutDropRateBp: number | null;
  },
): BossGoalProgress {
  const { resource, inventory, bossStats, loadoutDropRateBp } = options;
  const found = findBossDifficulty(goal.bossId, goal.difficulty);
  const difficulty = found?.difficulty ?? null;
  const ticketResourceId = difficulty?.ticketResourceId ?? null;
  const ticketResourceName =
    ticketResourceId === 'gold-ticket'
      ? '金票'
      : ticketResourceId === 'silver-ticket'
        ? '银票'
        : null;
  const defaultTicketsPerClear = difficulty?.ticketsPerClear ?? null;
  const ticketsPerClear =
    goal.ticketPerClearOverride ?? defaultTicketsPerClear;
  const entryList = inventory?.entries ?? [];
  const current = resource ? ownedQuantity(resource, entryList) : 0;
  const inventoryRecorded = entryList.some(
    (entry) => entry.resourceId === goal.resourceId,
  );
  const remaining = Math.max(0, goal.targetQuantity - current);
  const achieved = goal.completed || remaining === 0;
  const bucket = bossStats?.difficultyGroups.find(
    (item) =>
      item.bossId === goal.bossId && item.difficulty === goal.difficulty,
  );
  const drop = bucket?.drops.find((item) => item.resourceId === goal.resourceId);
  const baseRateBp = presetDropRateBp(
    goal.bossId,
    goal.difficulty,
    goal.resourceId,
  );
  const calculatedRateBp =
    baseRateBp === null
      ? null
      : actualPresetRateBp(baseRateBp, loadoutDropRateBp);
  const recordedDropClears = drop?.recordedClears ?? 0;
  const actualAtLeastOneRate = drop?.actualAtLeastOneRate ?? null;
  const actualExpectedQuantity = drop?.actualExpectedQuantity ?? null;
  const theoryClears =
    remaining === 0
      ? 0
      : calculatedRateBp !== null && calculatedRateBp > 0
        ? remaining / (calculatedRateBp / 10_000)
        : null;
  const historyAtLeastClears =
    remaining === 0
      ? 0
      : actualAtLeastOneRate !== null && actualAtLeastOneRate > 0
        ? remaining / actualAtLeastOneRate
        : null;
  const historyExpectedClears =
    remaining === 0
      ? 0
      : actualExpectedQuantity !== null && actualExpectedQuantity > 0
        ? remaining / actualExpectedQuantity
        : null;

  let estimatedClears: number | null = null;
  let estimateSource: BossGoalEstimateSource = 'unknown';
  if (achieved) {
    estimatedClears = 0;
    estimateSource = 'achieved';
  } else if (recordedDropClears > 0 && actualAtLeastOneRate !== null) {
    estimatedClears = historyAtLeastClears;
    estimateSource =
      actualAtLeastOneRate > 0 ? 'history' : 'zero-rate';
  } else if (baseRateBp === null) {
    estimateSource = 'unknown';
  } else if (calculatedRateBp === null || calculatedRateBp <= 0) {
    estimateSource = 'zero-rate';
  } else {
    estimatedClears = theoryClears;
    estimateSource = 'theory';
  }
  const estimatedTickets =
    estimatedClears !== null && ticketsPerClear !== null
      ? estimatedClears * ticketsPerClear
      : null;
  const theoryTickets =
    theoryClears !== null && ticketsPerClear !== null
      ? theoryClears * ticketsPerClear
      : null;
  let status: BossGoalStatus;
  if (achieved) status = 'achieved';
  else if (recordedDropClears === 0)
    status = baseRateBp === null ? 'rate_pending' : 'insufficient_samples';
  else status = 'in_progress';

  return {
    goal,
    resource,
    current,
    remaining,
    inventoryRecorded,
    ticketResourceId,
    ticketResourceName,
    defaultTicketsPerClear,
    ticketsPerClear,
    ticketManual: goal.ticketPerClearOverride !== null,
    baseRateBp,
    loadoutDropRateBp,
    calculatedRateBp,
    theoryClears,
    theoryTickets,
    actualClears: bucket?.clears ?? 0,
    actualGoldTickets: bucket?.goldTickets ?? 0,
    actualSilverTickets: bucket?.silverTickets ?? 0,
    recordedDropClears,
    actualAtLeastOneRate,
    actualExpectedQuantity,
    historyAtLeastClears,
    historyExpectedClears,
    estimatedClears,
    estimatedTickets,
    estimateSource,
    status,
  };
}

export const BOSS_GOAL_STATUS_LABELS: Record<BossGoalStatus, string> = {
  achieved: '已达成',
  in_progress: '进行中',
  insufficient_samples: '样本不足',
  rate_pending: '掉率待补充',
};

export function bossDifficultyLabel(difficulty: BossDifficulty): string {
  return BOSS_DIFFICULTY_LABELS[difficulty];
}
