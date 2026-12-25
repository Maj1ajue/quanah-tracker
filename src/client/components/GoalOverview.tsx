import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CatalogResponse,
  InventoryResponse,
  ResourceView,
  StatsResponse,
} from '../../shared/types.ts';
import { api, errorMessage } from '../api.ts';
import {
  BOSSES,
  BOSS_DIFFICULTY_LABELS,
  type BossStatsResponse,
} from '../../shared/boss.ts';
import {
  BOSS_GOALS_STORAGE_KEY,
  BOSS_GOAL_STATUS_LABELS,
  computeBossGoalProgress,
  readBossGoals,
  type BossDropGoal,
} from '../bossGoals.ts';
import {
  GOALS_STORAGE_KEY,
  efficiencyFromStats,
  formatGoalDuration,
  ownedQuantity,
  progressForGoal,
  readGoals,
  summarizeGoals,
  type GoalProgress,
  type StockGoal,
} from '../goals.ts';
import { Icon } from '../icons.tsx';
import { formatQuantity } from '../loot.ts';
import { ResourceIcon } from './ResourceIcon.tsx';

const PRIMARY_ROW_LIMIT = 4;

type OverviewStatus = 'active' | 'bottleneck' | 'achieved';

const STATUS_LABELS: Record<OverviewStatus, string> = {
  active: '进行中',
  bottleneck: '瓶颈',
  achieved: '已达成',
};

function isAchieved(progress: GoalProgress): boolean {
  return progress.goal.completed || progress.remaining === 0;
}

function statusOf(
  progress: GoalProgress,
  bottleneckId: string | null,
): OverviewStatus {
  if (isAchieved(progress)) return 'achieved';
  return progress.goal.id === bottleneckId ? 'bottleneck' : 'active';
}

function efficiencyLabel(progress: GoalProgress): string {
  if (progress.hourlyEfficiency === null) return '样本不足';
  if (progress.hourlyEfficiency <= 0) return '历史产出为 0';
  return `${progress.hourlyEfficiency.toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
  })} / 小时`;
}

function estimateLabel(progress: GoalProgress): string {
  if (progress.goal.completed) return '—';
  if (progress.remaining === 0) return '已达成';
  if (progress.issue === 'zero-output') return '历史效率为 0';
  if (progress.estimatedSeconds === null) return '样本不足';
  return `约 ${formatGoalDuration(progress.estimatedSeconds)}`;
}

export function GoalOverview({ catalog }: { catalog: CatalogResponse }) {
  const [goals, setGoals] = useState<StockGoal[]>(readGoals);
  const [bossGoals, setBossGoals] = useState<BossDropGoal[]>(readBossGoals);
  const [inventory, setInventory] = useState<InventoryResponse | null>(null);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [bossStats, setBossStats] = useState<BossStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextInventory, nextStats, nextBossStats] = await Promise.all([
        api<InventoryResponse>('/api/inventory'),
        api<StatsResponse>('/api/stats?precision=6'),
        api<BossStatsResponse>('/api/boss/stats'),
      ]);
      setInventory(nextInventory);
      setStats(nextStats);
      setBossStats(nextBossStats);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const refreshGoalsAndData = () => {
      setGoals(readGoals());
      setBossGoals(readBossGoals());
      void load();
    };
    const onInventory = () => void load();
    const onBossGoals = () => setBossGoals(readBossGoals());
    const onStorage = (event: StorageEvent) => {
      if (event.key === GOALS_STORAGE_KEY) refreshGoalsAndData();
      if (event.key === BOSS_GOALS_STORAGE_KEY) setBossGoals(readBossGoals());
    };
    window.addEventListener('focus', refreshGoalsAndData);
    window.addEventListener('quanah-craze:inventory-change', onInventory);
    window.addEventListener('quanah-craze:boss-change', onInventory);
    window.addEventListener('quanah-craze:boss-goals-change', onBossGoals);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', refreshGoalsAndData);
      window.removeEventListener('quanah-craze:inventory-change', onInventory);
      window.removeEventListener('quanah-craze:boss-change', onInventory);
      window.removeEventListener('quanah-craze:boss-goals-change', onBossGoals);
      window.removeEventListener('storage', onStorage);
    };
  }, [load]);

  const hiddenIds = useMemo(
    () => new Set(catalog.settings.hiddenResourceIds),
    [catalog.settings.hiddenResourceIds],
  );
  const resourceMap = useMemo(
    () => new Map(catalog.resources.map((resource) => [resource.id, resource])),
    [catalog.resources],
  );
  const visibleGoals = useMemo(
    () =>
      goals.filter(
        (goal) =>
          resourceMap.has(goal.resourceId) && !hiddenIds.has(goal.resourceId),
      ),
    [goals, hiddenIds, resourceMap],
  );
  const efficiency = useMemo(
    () => (stats ? efficiencyFromStats(stats) : new Map()),
    [stats],
  );
  const recordedInventoryIds = useMemo(
    () => new Set((inventory?.entries ?? []).map((entry) => entry.resourceId)),
    [inventory],
  );
  const ready = inventory !== null && stats !== null;
  const bossGoalProgresses = useMemo(() => {
    if (!inventory || !bossStats) return [];
    return bossGoals
      .filter((goal) => resourceMap.has(goal.resourceId) && !hiddenIds.has(goal.resourceId))
      .map((goal) =>
        computeBossGoalProgress(goal, {
          resource: resourceMap.get(goal.resourceId) ?? null,
          inventory,
          bossStats,
        }),
      );
  }, [inventory, bossStats, bossGoals, resourceMap, hiddenIds]);

  const progresses = useMemo(() => {
    if (!inventory || !stats) return [];
    return visibleGoals
      .map((goal) => {
        const resource = resourceMap.get(goal.resourceId)!;
        return progressForGoal(
          goal,
          ownedQuantity(resource, inventory.entries),
          efficiency.get(goal.resourceId),
        );
      })
      .sort(
        (a, b) =>
          Number(a.goal.completed) - Number(b.goal.completed) ||
          a.goal.createdAt.localeCompare(b.goal.createdAt),
      );
  }, [visibleGoals, resourceMap, inventory, stats, efficiency]);

  const summary = useMemo(() => summarizeGoals(progresses), [progresses]);
  const bottleneck = progresses.find(
    (item) => item.goal.id === summary.bottleneckId,
  );
  const orderedProgresses = useMemo(
    () =>
      [...progresses].sort((a, b) => {
        const aAchieved = isAchieved(a);
        const bAchieved = isAchieved(b);
        if (aAchieved !== bAchieved) return aAchieved ? 1 : -1;
        if (!aAchieved) {
          const aBottleneck = a.goal.id === summary.bottleneckId;
          const bBottleneck = b.goal.id === summary.bottleneckId;
          if (aBottleneck !== bBottleneck) return aBottleneck ? -1 : 1;
        }
        return a.goal.createdAt.localeCompare(b.goal.createdAt);
      }),
    [progresses, summary.bottleneckId],
  );
  const unachieved = orderedProgresses.filter((item) => !isAchieved(item));
  const achieved = orderedProgresses.filter(isAchieved);
  const primary = (unachieved.length > 0 ? unachieved : achieved).slice(
    0,
    PRIMARY_ROW_LIMIT,
  );
  const folded = [
    ...(unachieved.length > 0 ? unachieved.slice(PRIMARY_ROW_LIMIT) : []),
    ...(unachieved.length > 0
      ? achieved
      : achieved.slice(PRIMARY_ROW_LIMIT)),
  ];
  const foldedUnachieved = Math.max(0, unachieved.length - primary.length);
  const foldedParts: string[] = [];
  if (foldedUnachieved > 0) foldedParts.push(`${foldedUnachieved} 项未达成`);
  if (achieved.length > 0 && unachieved.length > 0) {
    foldedParts.push(`${achieved.length} 项已达成`);
  }

  let estimateValue = '—';
  let bottleneckValue = '—';
  if (ready) {
    if (summary.estimatedSeconds === null) {
      estimateValue = '样本不足';
    } else if (summary.activeCount === 0 || summary.allAchieved) {
      estimateValue = '已达成';
    } else {
      estimateValue = formatGoalDuration(summary.estimatedSeconds);
    }
    if (bottleneck) {
      bottleneckValue =
        resourceMap.get(bottleneck.goal.resourceId)?.name ?? '未知物品';
    } else if (summary.unknownCount > 0) {
      bottleneckValue = '样本不足';
    } else {
      bottleneckValue = '暂无';
    }
  }

  return (
    <section
      className="card home-goal-overview"
      aria-labelledby="home-goal-overview-title"
      aria-busy={loading}
    >
      <div className="home-goal-head">
        <div>
          <div className="eyebrow">STOCKPILE OVERVIEW</div>
          <h2 id="home-goal-overview-title">囤货目标概览</h2>
        </div>
        <div className="home-goal-head-actions">
          {visibleGoals.length > 0 && (
            <button
              type="button"
              className="button button-quiet home-goal-refresh"
              disabled={loading}
              onClick={() => void load()}
            >
              <Icon name="rotate" size={14} />
              {loading ? '更新中…' : '刷新估算'}
            </button>
          )}
          <a className="home-goal-manage-link" href="#/goals">
            管理目标 <Icon name="chevronRight" size={15} />
          </a>
        </div>
      </div>

      {visibleGoals.length === 0 ? (
        <div className="home-goal-empty">
          <span className="home-goal-empty-icon" aria-hidden="true">
            <Icon name="target" size={21} />
          </span>
          <div>
            <strong>
              {goals.length > 0
                ? '当前没有可显示的囤货目标'
                : '还没有囤货目标'}
            </strong>
            <p>
              {goals.length > 0
                ? '被隐藏或已失效的目标不会在这里显示，可到目标页或显示管理中处理。'
                : '设定目标后，这里会汇总预计总需时间、瓶颈物品和还差多少。'}
            </p>
          </div>
          {goals.length === 0 && (
            <a className="button button-quiet home-goal-empty-action" href="#/goals">
              去添加目标 <Icon name="chevronRight" size={15} />
            </a>
          )}
        </div>
      ) : !ready && error !== null ? (
        <div className="home-goal-error" role="alert">
          <span>目标估算暂时读取失败：{error}</span>
          <button
            type="button"
            className="button button-quiet"
            onClick={() => void load()}
          >
            重试
          </button>
        </div>
      ) : !ready ? (
        <div className="home-goal-loading" role="status">
          正在读取现有资源和历史效率…
        </div>
      ) : (
        <>
          {error && (
            <div className="home-goal-error" role="alert">
              <span>刷新失败，仍显示上次估算：{error}</span>
              <button
                type="button"
                className="button button-quiet"
                onClick={() => void load()}
              >
                重试
              </button>
            </div>
          )}
          <div className="home-goal-summary">
            <div className="home-goal-metric home-goal-metric-time">
              <span>预计总需时间</span>
              <strong>{estimateValue}</strong>
            </div>
            <div className="home-goal-metric home-goal-metric-bottleneck">
              <span>瓶颈物品</span>
              <strong>{bottleneckValue}</strong>
            </div>
            <div
              className="home-goal-counts"
              aria-label={`可见 ${progresses.length} 项，进行中 ${summary.activeCount} 项，未达成 ${unachieved.length} 项`}
            >
              <div>
                <span>可见</span>
                <strong>{progresses.length}</strong>
              </div>
              <div>
                <span>进行中</span>
                <strong>{summary.activeCount}</strong>
              </div>
              <div>
                <span>未达成</span>
                <strong>{unachieved.length}</strong>
              </div>
            </div>
          </div>

          {primary.length > 0 && (
            <GoalTable
              progresses={primary}
              resourceMap={resourceMap}
              bottleneckId={summary.bottleneckId}
              recordedInventoryIds={recordedInventoryIds}
            />
          )}

          {folded.length > 0 && (
            <details className="home-goal-fold">
              <summary>
                展开其余 {folded.length} 项
                {foldedParts.length > 0 ? `（${foldedParts.join('、')}）` : ''}
              </summary>
              <GoalTable
                progresses={folded}
                resourceMap={resourceMap}
                bottleneckId={summary.bottleneckId}
                recordedInventoryIds={recordedInventoryIds}
              />
            </details>
          )}

          <div className="home-goal-foot">
            <span>当前拥有量读取现有资源；效率只使用已确认记录。</span>
            <a className="text-link" href="#/inventory">
              更新现有资源 <Icon name="chevronRight" size={14} />
            </a>
          </div>
        </>
      )}
      {bossGoalProgresses.length > 0 && (
        <div className="home-boss-goals-preview">
          <div className="home-boss-goals-head">
            <div>
              <span className="eyebrow">BOSS ITEM TARGETS</span>
              <strong>BOSS 物品获取目标 {bossGoalProgresses.length} 项</strong>
            </div>
            <span className="home-boss-goals-counts">
              已达成 {bossGoalProgresses.filter((item) => item.status === 'achieved').length} ·
              进行中 {bossGoalProgresses.filter((item) => item.status === 'in_progress').length} ·
              样本不足 {bossGoalProgresses.filter((item) => item.status === 'insufficient_samples').length}
            </span>
          </div>
          <div className="home-boss-goals-grid">
            {bossGoalProgresses.map((progress) => {
              const { goal } = progress;
              const bossName =
                BOSSES.find((boss) => boss.id === goal.bossId)?.name ?? goal.bossId;
              const progressRatio =
                goal.targetQuantity > 0
                  ? Math.min(100, Math.max(0, (progress.current / goal.targetQuantity) * 100))
                  : 0;
              const estimateText =
                progress.status === 'achieved'
                  ? '已达成'
                  : progress.estimateSource === 'history' && progress.estimatedClears !== null
                    ? `预计还需 ${progress.estimatedClears.toLocaleString('zh-CN', {
                        maximumFractionDigits: 1,
                      })} 次（历史单次平均 ${progress.avgDropPerClear?.toLocaleString('zh-CN', {
                        maximumFractionDigits: 4,
                      })} 件）`
                    : '样本不足，暂无法估算';
              return (
                <article
                  className={`home-boss-goal-card is-${progress.status}`}
                  key={goal.id}
                >
                  <div className="home-boss-goal-top">
                    {progress.resource && (
                      <ResourceIcon resource={progress.resource} size={30} />
                    )}
                    <div className="home-boss-goal-title">
                      <strong>{progress.resource?.name ?? goal.resourceId}</strong>
                      <small>
                        {bossName} · {BOSS_DIFFICULTY_LABELS[goal.difficulty]}
                      </small>
                    </div>
                    <span className={`home-boss-goal-status is-${progress.status}`}>
                      {BOSS_GOAL_STATUS_LABELS[progress.status]}
                    </span>
                  </div>
                  <div className="home-boss-goal-progress">
                    <span>
                      <strong>{progress.current.toLocaleString('zh-CN')}</strong>
                      {' / '}
                      {goal.targetQuantity.toLocaleString('zh-CN')}
                    </span>
                    <small>剩余 {progress.remaining.toLocaleString('zh-CN')}</small>
                  </div>
                  <div
                    className="home-boss-goal-bar"
                    role="progressbar"
                    aria-label={`${progress.resource?.name ?? goal.resourceId} 目标进度`}
                    aria-valuemin={0}
                    aria-valuemax={goal.targetQuantity}
                    aria-valuenow={Math.min(progress.current, goal.targetQuantity)}
                  >
                    <i style={{ width: `${progressRatio}%` }} />
                  </div>
                  <div className="home-boss-goal-stats">
                    <span>
                      {progress.actualClears === 0
                        ? '通过 0 次 · 消耗 0 银票/金票'
                        : `通过 ${progress.actualClears} 次 · 消耗 ${progress.actualSilverTickets} 银票 / ${progress.actualGoldTickets} 金票`}
                    </span>
                  </div>
                  <small className="home-boss-goal-estimate">{estimateText}</small>
                </article>
              );
            })}
          </div>
          <a className="text-link" href="#/goals">
            查看 / 管理 BOSS 获取目标 <Icon name="chevronRight" size={14} />
          </a>
        </div>
      )}
    </section>
  );
}

function GoalTable({
  progresses,
  resourceMap,
  bottleneckId,
  recordedInventoryIds,
}: {
  progresses: GoalProgress[];
  resourceMap: Map<string, ResourceView>;
  bottleneckId: string | null;
  recordedInventoryIds: Set<string>;
}) {
  return (
    <div className="home-goal-table-wrap">
      <table className="home-goals-table">
        <thead>
          <tr>
            <th>目标物品</th>
            <th>当前拥有</th>
            <th>目标数量</th>
            <th>剩余</th>
            <th>历史效率</th>
            <th>预计还需</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {progresses.map((progress) => {
            const resource = resourceMap.get(progress.goal.resourceId)!;
            const status = statusOf(progress, bottleneckId);
            const missingRecord =
              progress.current === 0 &&
              !recordedInventoryIds.has(progress.goal.resourceId);
            return (
              <tr
                key={progress.goal.id}
                className={`home-goal-row is-${status}`}
              >
                <td>
                  <div className="home-goal-resource">
                    <ResourceIcon resource={resource} size={30} />
                    <strong>{resource.name}</strong>
                  </div>
                </td>
                <td>
                  <span className="mono-value">
                    {formatQuantity(progress.current)}
                  </span>
                  {missingRecord && (
                    <small className="home-goal-missing">未录入，按 0 计</small>
                  )}
                </td>
                <td className="mono-value">
                  {formatQuantity(progress.goal.targetQuantity)}
                </td>
                <td>
                  <span className="mono-value">
                    {formatQuantity(progress.remaining)}
                  </span>
                </td>
                <td>{efficiencyLabel(progress)}</td>
                <td>{estimateLabel(progress)}</td>
                <td>
                  <span className={`home-goal-status is-${status}`}>
                    {STATUS_LABELS[status]}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
