import { describe, expect, it } from 'vitest';
import type {
  InventoryLineView,
  ResourceView,
  StatsResponse,
  StatsResourceRow,
} from '../src/shared/types.ts';
import {
  efficiencyFromStats,
  formatGoalDuration,
  newGoal,
  ownedQuantity,
  progressForGoal,
  summarizeGoals,
} from '../src/client/goals.ts';

function resource(overrides: Partial<ResourceView> = {}): ResourceView {
  return {
    id: 'item',
    name: '物品',
    category: 'other',
    kind: 'count',
    aliases: '',
    sortOrder: 1,
    active: true,
    scopes: ['hunt'],
    icon: null,
    variants: [],
    ...overrides,
  };
}

function inventoryEntry(
  resourceId: string,
  quantity: number,
  variantId: string | null = null,
): InventoryLineView {
  return {
    resourceId,
    variantId,
    quantity,
    percentMillionths: null,
    updatedAt: '2026-01-10T08:00:00.000Z',
  };
}

function row(overrides: Partial<StatsResourceRow>): StatsResourceRow {
  return {
    resourceId: 'item',
    name: '物品',
    category: 'other',
    kind: 'count',
    quantity: 0,
    directQuantity: 0,
    dismantledQuantity: 0,
    recordedCount: 0,
    runCount: 0,
    usedEffectiveSeconds: 0,
    rate: null,
    variants: [],
    ...overrides,
  };
}

function stats(resources: StatsResourceRow[]): StatsResponse {
  return {
    precision: 6,
    timeGrouping: 'none',
    timeGranularity: 'whole',
    countBucketSize: 1,
    timeGroups: [],
    totals: { runCount: 1, totalActualMs: 1000, totalEffectiveSeconds: 1 },
    groups: [
      {
        key: 'test',
        loadout: null,
        activity: 'hunt',
        sceneId: 'scene',
        sceneName: '1-1',
        modeId: 'mode',
        modeName: '独立刷怪',
        floorStart: null,
        floorEnd: null,
        runCount: 1,
        totalActualMs: 1000,
        totalEffectiveSeconds: 1,
        killsTotal: 0,
        killsRecordedCount: 0,
        killsRate: null,
        resources,
      },
    ],
  };
}

describe('囤货目标估算', () => {
  it('现有拥有量只读自现有资源；Q币按单颗折算，缺失按 0', () => {
    const qcoin = resource({
      id: 'qcoin',
      kind: 'qcoin',
      variants: [
        { id: 'qcoin-1', label: '单颗', faceValue: 1, sortOrder: 1, icon: null },
        { id: 'qcoin-10', label: '×10', faceValue: 10, sortOrder: 2, icon: null },
        { id: 'qcoin-100', label: '×100', faceValue: 100, sortOrder: 3, icon: null },
      ],
    });
    const entries = [
      inventoryEntry('qcoin', 3, 'qcoin-1'),
      inventoryEntry('qcoin', 2, 'qcoin-10'),
      inventoryEntry('qcoin', 1, 'qcoin-100'),
      inventoryEntry('exp', 9999),
    ];
    expect(ownedQuantity(qcoin, entries)).toBe(123);
    expect(ownedQuantity(resource({ id: 'missing' }), entries)).toBe(0);
    expect(ownedQuantity(resource({ id: 'item' }), [inventoryEntry('item', 8)])).toBe(8);
  });

  it('历史效率按已确认记录中该物品的已记录有效秒数加权汇总', () => {
    const efficiency = efficiencyFromStats(
      stats([
        row({ resourceId: 'item', quantity: 360, recordedCount: 1, usedEffectiveSeconds: 1800 }),
        row({ resourceId: 'item', quantity: 720, recordedCount: 1, usedEffectiveSeconds: 1800 }),
        row({ resourceId: 'item', quantity: 0, recordedCount: 0, usedEffectiveSeconds: 999 }),
        row({ resourceId: 'zero', quantity: 0, recordedCount: 1, usedEffectiveSeconds: 600 }),
      ]),
    );
    expect(efficiency.get('item')).toEqual({ quantity: 1080, seconds: 3600, samples: 2 });
    expect(efficiency.has('unrecorded')).toBe(false);
    expect(efficiency.get('zero')).toEqual({ quantity: 0, seconds: 600, samples: 1 });
  });

  it('按目标计算剩余与预计时间；无样本或零产出时不猜测', () => {
    const goal = newGoal('item', 1000, '2026-01-10T08:00:00.000Z');
    const estimate = progressForGoal(goal, 123, {
      quantity: 1080,
      seconds: 3600,
      samples: 2,
    });
    expect(estimate.remaining).toBe(877);
    expect(estimate.hourlyEfficiency).toBeCloseTo(1080);
    expect(estimate.estimatedSeconds).toBeCloseTo((877 / 1080) * 3600);
    expect(estimate.sampleCount).toBe(2);

    expect(progressForGoal(goal, 1500, undefined)).toMatchObject({
      remaining: 0,
      estimatedSeconds: 0,
      issue: 'ok',
    });
    expect(progressForGoal(goal, 0, undefined)).toMatchObject({
      remaining: 1000,
      estimatedSeconds: null,
      issue: 'insufficient',
    });
    expect(
      progressForGoal(goal, 0, { quantity: 0, seconds: 600, samples: 1 }),
    ).toMatchObject({ estimatedSeconds: null, issue: 'zero-output' });
  });

  it('多目标取预计最慢项为瓶颈；存在未知项或全部达成时正确汇总', () => {
    const goals = [
      newGoal('a', 100, '2026-01-10T08:00:01.000Z'),
      newGoal('b', 100, '2026-01-10T08:00:02.000Z'),
      newGoal('c', 100, '2026-01-10T08:00:03.000Z'),
    ];
    const fast = progressForGoal(goals[0]!, 0, {
      quantity: 100,
      seconds: 3600,
      samples: 1,
    });
    const slow = progressForGoal(goals[1]!, 0, {
      quantity: 100,
      seconds: 7200,
      samples: 1,
    });
    const achieved = progressForGoal(goals[2]!, 100, undefined);
    const total = summarizeGoals([fast, slow, achieved]);
    expect(total.bottleneckId).toBe(goals[1]!.id);
    expect(total.estimatedSeconds).toBeCloseTo(7200);
    expect(total.unknownCount).toBe(0);

    const unknownGoal = { ...newGoal('d', 20, '2026-01-10T08:00:04.000Z') };
    const unknown = progressForGoal(unknownGoal, 0, undefined);
    const incomplete = summarizeGoals([fast, unknown]);
    expect(incomplete.bottleneckId).toBeNull();
    expect(incomplete.estimatedSeconds).toBeNull();
    expect(incomplete.unknownCount).toBe(1);

    const allDone = summarizeGoals([achieved]);
    expect(allDone.allAchieved).toBe(true);
    expect(allDone.bottleneckId).toBeNull();
  });

  it('预计时间使用可读单位', () => {
    expect(formatGoalDuration(null)).toBe('样本不足，暂无法估算');
    expect(formatGoalDuration(30)).toBe('不到 1 分钟');
    expect(formatGoalDuration(3660)).toBe('1 小时 1 分钟');
    expect(formatGoalDuration(90_000)).toBe('1 天 1 小时');
  });
});
