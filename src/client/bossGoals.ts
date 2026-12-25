import {
  BOSSES,
  BOSS_DIFFICULTY_LABELS,
  BOSS_DIFFICULTY_IDS,
  bossDefaultDrops,
  findBossDifficulty,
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
    (BOSS_DIFFICULTY_IDS as readonly string[]).includes(String(goal.difficulty)) &&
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
      if (bossDefaultDrops(boss.id, difficulty.id).some((drop) => drop.resourceId === resourceId)) {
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
  | 'insufficient_samples';

export type BossGoalEstimateSource =
  | 'achieved'
  | 'history'
  | 'insufficient'
  | 'zero-drop';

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
  /** 关联 BOSS+难度的已确认记录：通过次数、实际掉落总数与单次平均实际掉落。 */
  actualClears: number;
  actualGoldTickets: number;
  actualSilverTickets: number;
  actualDropQuantity: number;
  avgDropPerClear: number | null;
  estimatedClears: number | null;
  estimatedTickets: number | null;
  estimateSource: BossGoalEstimateSource;
  status: BossGoalStatus;
}

/**
 * 只用实际数据估算：剩余数量 ÷ 关联 BOSS+难度历史“实际掉落总数 ÷ 实际通过次数”。
 * 没有已确认样本，或历史单次平均实际掉落为 0 时不做任何猜测。
 */
export function computeBossGoalProgress(
  goal: BossDropGoal,
  options: {
    resource: ResourceView | null;
    inventory: InventoryResponse | null;
    bossStats: BossStatsResponse | null;
  },
): BossGoalProgress {
  const { resource, inventory, bossStats } = options;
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
  const ticketsPerClear = goal.ticketPerClearOverride ?? defaultTicketsPerClear;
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
  const actualClears = bucket?.clears ?? 0;
  const actualGoldTickets = bucket?.goldTickets ?? 0;
  const actualSilverTickets = bucket?.silverTickets ?? 0;
  const drop = bucket?.drops.find((item) => item.resourceId === goal.resourceId);
  const actualDropQuantity = drop?.quantity ?? 0;
  const avgDropPerClear =
    actualClears > 0
      ? drop?.avgPerClear ?? actualDropQuantity / actualClears
      : null;

  let estimatedClears: number | null = null;
  let estimateSource: BossGoalEstimateSource = 'insufficient';
  if (achieved) {
    estimatedClears = 0;
    estimateSource = 'achieved';
  } else if (actualClears === 0) {
    estimateSource = 'insufficient';
  } else if (avgDropPerClear === null || avgDropPerClear <= 0) {
    estimateSource = 'zero-drop';
  } else {
    estimatedClears = remaining / avgDropPerClear;
    estimateSource = 'history';
  }
  const estimatedTickets =
    estimatedClears !== null && ticketsPerClear !== null
      ? estimatedClears * ticketsPerClear
      : null;
  let status: BossGoalStatus;
  if (achieved) status = 'achieved';
  else if (estimateSource === 'history') status = 'in_progress';
  else status = 'insufficient_samples';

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
    actualClears,
    actualGoldTickets,
    actualSilverTickets,
    actualDropQuantity,
    avgDropPerClear,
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
};

export function bossDifficultyLabel(difficulty: BossDifficulty): string {
  return BOSS_DIFFICULTY_LABELS[difficulty];
}
