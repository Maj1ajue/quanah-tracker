import type {
  InventoryLineView,
  ResourceView,
  StatsResponse,
} from '../shared/types.ts';

export const GOALS_STORAGE_KEY = 'quanah-craze.stock-goals';

export interface StockGoal {
  id: string;
  resourceId: string;
  targetQuantity: number;
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EfficiencySummary {
  quantity: number;
  seconds: number;
  samples: number;
}

export interface GoalProgress {
  goal: StockGoal;
  current: number;
  remaining: number;
  hourlyEfficiency: number | null;
  estimatedSeconds: number | null;
  sampleCount: number;
  issue: 'ok' | 'insufficient' | 'zero-output';
}

export interface GoalSummary {
  activeCount: number;
  unknownCount: number;
  estimatedSeconds: number | null;
  bottleneckId: string | null;
  allAchieved: boolean;
}

function isGoal(value: unknown): value is StockGoal {
  if (!value || typeof value !== 'object') return false;
  const goal = value as Partial<StockGoal>;
  return (
    typeof goal.id === 'string' &&
    goal.id.length > 0 &&
    typeof goal.resourceId === 'string' &&
    goal.resourceId.length > 0 &&
    typeof goal.targetQuantity === 'number' &&
    Number.isSafeInteger(goal.targetQuantity) &&
    goal.targetQuantity >= 1 &&
    typeof goal.completed === 'boolean' &&
    typeof goal.createdAt === 'string' &&
    typeof goal.updatedAt === 'string'
  );
}

export function readGoals(): StockGoal[] {
  try {
    const raw = localStorage.getItem(GOALS_STORAGE_KEY);
    if (!raw) return [];
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter(isGoal).map((goal) => ({
      ...goal,
      completedAt: typeof goal.completedAt === 'string' ? goal.completedAt : null,
    }));
  } catch {
    return [];
  }
}

export function writeGoals(goals: StockGoal[]): void {
  try {
    localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(goals));
  } catch {
    // 本地存储不可用时，目标仍保留在本次页面状态中。
  }
}

export function newGoal(
  resourceId: string,
  targetQuantity: number,
  now = new Date().toISOString(),
): StockGoal {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `goal-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  return {
    id,
    resourceId,
    targetQuantity,
    completed: false,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** 现有资源里同一物品的数量；Q币按三种规格折算为单颗。缺失返回 0。 */
export function ownedQuantity(
  resource: ResourceView,
  entries: InventoryLineView[],
): number {
  let total = 0;
  for (const entry of entries) {
    if (entry.resourceId !== resource.id) continue;
    if (resource.variants.length === 0) {
      total += entry.quantity;
      continue;
    }
    const variant = resource.variants.find((item) => item.id === entry.variantId);
    if (variant) total += entry.quantity * variant.faceValue;
  }
  return total;
}

/** 汇总所有已确认局中，明确记录过某物品的产出与有效秒数。 */
export function efficiencyFromStats(
  stats: StatsResponse,
): Map<string, EfficiencySummary> {
  const summary = new Map<string, EfficiencySummary>();
  for (const group of stats.groups) {
    for (const row of group.resources) {
      if (row.recordedCount <= 0 || row.usedEffectiveSeconds <= 0) continue;
      const current = summary.get(row.resourceId) ?? {
        quantity: 0,
        seconds: 0,
        samples: 0,
      };
      current.quantity += row.quantity;
      current.seconds += row.usedEffectiveSeconds;
      current.samples += row.recordedCount;
      summary.set(row.resourceId, current);
    }
  }
  for (const row of stats.bossEfficiency ?? []) {
    if (row.samples <= 0 || row.seconds <= 0) continue;
    const current = summary.get(row.resourceId) ?? {
      quantity: 0,
      seconds: 0,
      samples: 0,
    };
    current.quantity += row.quantity;
    current.seconds += row.seconds;
    current.samples += row.samples;
    summary.set(row.resourceId, current);
  }
  return summary;
}

export function progressForGoal(
  goal: StockGoal,
  current: number,
  efficiency: EfficiencySummary | undefined,
): GoalProgress {
  const remaining = Math.max(0, goal.targetQuantity - current);
  const hasSamples =
    efficiency !== undefined &&
    efficiency.samples > 0 &&
    efficiency.seconds > 0;
  const hourlyEfficiency =
    hasSamples && efficiency.quantity > 0
      ? (efficiency.quantity * 3600) / efficiency.seconds
      : hasSamples
        ? 0
        : null;
  let estimatedSeconds: number | null = null;
  let issue: GoalProgress['issue'] = 'ok';
  if (remaining === 0) {
    estimatedSeconds = 0;
  } else if (!hasSamples || hourlyEfficiency === null) {
    issue = 'insufficient';
  } else if (hourlyEfficiency <= 0) {
    issue = 'zero-output';
  } else {
    estimatedSeconds = (remaining / hourlyEfficiency) * 3600;
  }
  return {
    goal,
    current,
    remaining,
    hourlyEfficiency,
    estimatedSeconds,
    sampleCount: efficiency?.samples ?? 0,
    issue,
  };
}

export function summarizeGoals(progresses: GoalProgress[]): GoalSummary {
  const active = progresses.filter((item) => !item.goal.completed);
  const unachieved = active.filter((item) => item.remaining > 0);
  if (unachieved.length === 0) {
    return {
      activeCount: active.length,
      unknownCount: 0,
      estimatedSeconds: 0,
      bottleneckId: null,
      allAchieved: active.length > 0,
    };
  }
  const unknown = unachieved.filter((item) => item.estimatedSeconds === null);
  if (unknown.length > 0) {
    return {
      activeCount: active.length,
      unknownCount: unknown.length,
      estimatedSeconds: null,
      bottleneckId: null,
      allAchieved: false,
    };
  }
  const bottleneck = unachieved.reduce<GoalProgress | null>((slowest, item) => {
    if (!slowest) return item;
    return (item.estimatedSeconds ?? 0) > (slowest.estimatedSeconds ?? 0)
      ? item
      : slowest;
  }, null);
  return {
    activeCount: active.length,
    unknownCount: 0,
    estimatedSeconds: bottleneck?.estimatedSeconds ?? 0,
    bottleneckId: bottleneck?.goal.id ?? null,
    allAchieved: false,
  };
}

export function formatGoalDuration(seconds: number | null): string {
  if (seconds === null) return '样本不足，暂无法估算';
  if (seconds < 60) return '不到 1 分钟';
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours < 24) {
    return `${hours} 小时${restMinutes ? ` ${restMinutes} 分钟` : ''}`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return `${days} 天${restHours ? ` ${restHours} 小时` : ''}`;
}
