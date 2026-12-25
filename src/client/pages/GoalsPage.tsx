import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import type {
  CatalogResponse,
  InventoryResponse,
  StatsResponse,
} from '../../shared/types.ts';
import { api, errorMessage } from '../api.ts';
import { BossGoalsSection } from '../components/BossGoalsSection.tsx';
import { ResourceSelect } from '../components/ResourceSelect.tsx';
import { ResourceIcon } from '../components/ResourceIcon.tsx';
import {
  GOALS_STORAGE_KEY,
  efficiencyFromStats,
  formatGoalDuration,
  newGoal,
  ownedQuantity,
  progressForGoal,
  readGoals,
  summarizeGoals,
  writeGoals,
  type StockGoal,
} from '../goals.ts';
import { Icon } from '../icons.tsx';
import { formatQuantity } from '../loot.ts';
import { EmptyState, ErrorBlock, LoadingBlock, useToast } from '../ui.tsx';
import { normalizeCountInput, parseCountInput } from '../utils.ts';

export function GoalsPage({ catalog }: { catalog: CatalogResponse }) {
  const toast = useToast();
  const [goals, setGoals] = useState<StockGoal[]>(readGoals);
  const [inventory, setInventory] = useState<InventoryResponse | null>(null);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resourceId, setResourceId] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const hiddenIds = useMemo(
    () => new Set(catalog.settings.hiddenResourceIds),
    [catalog.settings.hiddenResourceIds],
  );
  const resourceMap = useMemo(
    () => new Map(catalog.resources.map((resource) => [resource.id, resource])),
    [catalog.resources],
  );
  const selectableResources = useMemo(
    () =>
      catalog.resources
        .filter((resource) => !hiddenIds.has(resource.id))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [catalog.resources, hiddenIds],
  );

  const load = useCallback(async () => {
    try {
      const [nextInventory, nextStats] = await Promise.all([
        api<InventoryResponse>('/api/inventory'),
        api<StatsResponse>('/api/stats?precision=6'),
      ]);
      setInventory(nextInventory);
      setStats(nextStats);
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
    const onFocus = () => void load();
    const onInventory = () => void load();
    const onStorage = (event: StorageEvent) => {
      if (event.key === GOALS_STORAGE_KEY) setGoals(readGoals());
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('quanah-craze:inventory-change', onInventory);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('quanah-craze:inventory-change', onInventory);
      window.removeEventListener('storage', onStorage);
    };
  }, [load]);

  useEffect(() => {
    if (!selectableResources.some((resource) => resource.id === resourceId)) {
      setResourceId(selectableResources[0]?.id ?? '');
    }
  }, [resourceId, selectableResources]);

  const efficiency = useMemo(
    () => (stats ? efficiencyFromStats(stats) : new Map()),
    [stats],
  );
  const recordedInventoryIds = useMemo(
    () => new Set((inventory?.entries ?? []).map((entry) => entry.resourceId)),
    [inventory],
  );
  const visibleGoals = useMemo(
    () =>
      goals.filter(
        (goal) =>
          resourceMap.has(goal.resourceId) && !hiddenIds.has(goal.resourceId),
      ),
    [goals, hiddenIds, resourceMap],
  );
  const progresses = useMemo(
    () =>
      visibleGoals
        .map((goal) => {
          const resource = resourceMap.get(goal.resourceId)!;
          const current = ownedQuantity(resource, inventory?.entries ?? []);
          return progressForGoal(goal, current, efficiency.get(goal.resourceId));
        })
        .sort(
          (a, b) =>
            Number(a.goal.completed) - Number(b.goal.completed) ||
            a.goal.createdAt.localeCompare(b.goal.createdAt),
        ),
    [visibleGoals, resourceMap, inventory, efficiency],
  );
  const summary = useMemo(() => summarizeGoals(progresses), [progresses]);
  const bottleneck = progresses.find(
    (item) => item.goal.id === summary.bottleneckId,
  );
  const bottleneckName = bottleneck
    ? resourceMap.get(bottleneck.goal.resourceId)?.name ?? '未知物品'
    : null;

  let headline = '还没有囤货目标';
  let summaryText = '选一个物品，填上想囤的数量；当前拥有量会直接读取现有资源。';
  if (progresses.length > 0) {
    if (summary.activeCount === 0) {
      headline = '所有目标都已标记完成';
      summaryText = '可以新建下一批目标，或把已完成的目标恢复为进行中。';
    } else if (summary.allAchieved) {
      headline = '进行中的目标都已达成';
      summaryText = '当前数量已满足目标；继续用现有资源页面更新你的持有量。';
    } else if (summary.unknownCount > 0) {
      headline = '样本不足，暂时无法确定整体瓶颈';
      summaryText = `还有 ${summary.unknownCount} 项未达成的目标缺少可用历史记录，达到可估算样本后会显示预计时间和最慢项。`;
    } else {
      headline = `预计还需 ${formatGoalDuration(summary.estimatedSeconds)}`;
      summaryText = `按全部已确认记录汇总，最慢的一项是“${bottleneckName}”，它就是当前瓶颈。`;
    }
  }

  function commit(next: StockGoal[]) {
    setGoals(next);
    writeGoals(next);
  }

  function resetForm() {
    setEditingId(null);
    setTargetInput('');
    setFormError(null);
    setResourceId(selectableResources[0]?.id ?? '');
  }

  function submitGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const targetQuantity = parseCountInput(targetInput);
    if (!resourceId) {
      setFormError('请选择目标物品。');
      return;
    }
    if (targetQuantity === null || targetQuantity < 1) {
      setFormError('目标数量必须是大于 0 的整数。');
      return;
    }
    const duplicate = goals.some(
      (goal) =>
        goal.id !== editingId &&
        goal.resourceId === resourceId &&
        !goal.completed,
    );
    if (duplicate) {
      setFormError('这个物品已有进行中的目标，请直接编辑原目标或先标记完成。');
      return;
    }
    const now = new Date().toISOString();
    if (editingId) {
      commit(
        goals.map((goal) =>
          goal.id === editingId
            ? { ...goal, resourceId, targetQuantity, updatedAt: now }
            : goal,
        ),
      );
      toast('目标已更新。');
    } else {
      commit([...goals, newGoal(resourceId, targetQuantity, now)]);
      toast('目标已添加。');
    }
    resetForm();
  }

  function beginEdit(goal: StockGoal) {
    setEditingId(goal.id);
    setResourceId(goal.resourceId);
    setTargetInput(String(goal.targetQuantity));
    setFormError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function toggleCompleted(goal: StockGoal) {
    const now = new Date().toISOString();
    const completed = !goal.completed;
    commit(
      goals.map((item) =>
        item.id === goal.id
          ? {
              ...item,
              completed,
              completedAt: completed ? now : null,
              updatedAt: now,
            }
          : item,
      ),
    );
    toast(completed ? '目标已标记完成。' : '目标已恢复为进行中。');
  }

  function removeGoal(goal: StockGoal) {
    const name = resourceMap.get(goal.resourceId)?.name ?? '该物品';
    if (!window.confirm(`确定删除“${name}”的囤货目标吗？`)) return;
    commit(goals.filter((item) => item.id !== goal.id));
    if (editingId === goal.id) resetForm();
    toast('目标已删除。');
  }

  if (loading && !stats) {
    return <LoadingBlock label="正在读取现有资源和历史效率…" />;
  }

  return (
    <div className="page goals-page">
      <header className="page-heading">
        <div>
          <div className="eyebrow">STOCKPILE GOALS</div>
          <h1>囤货目标，先算还差多少。</h1>
          <p>
            只选择物品并填写目标数量。当前拥有量直接读取“现有资源”；预计时间使用已确认记录里该物品的历史每小时效率。
          </p>
        </div>
        <div className="goal-head-actions">
          <button className="button button-quiet" onClick={() => void load()}>
            <Icon name="rotate" size={17} /> 刷新估算
          </button>
          <a className="button button-quiet" href="#/inventory">
            <Icon name="inventory" size={17} /> 更新现有资源
          </a>
        </div>
      </header>

      {error && <ErrorBlock message={error} onRetry={() => void load()} />}

      <section className="card goal-overview">
        <div>
          <div className="eyebrow">GOAL ESTIMATE</div>
          <h2>{headline}</h2>
          <p>{summaryText}</p>
        </div>
        <div className="goal-overview-stats">
          <div>
            <span>可见目标</span>
            <strong>{progresses.length}</strong>
          </div>
          <div>
            <span>进行中</span>
            <strong>{summary.activeCount}</strong>
          </div>
          <div>
            <span>未达成</span>
            <strong>
              {progresses.filter((item) => !item.goal.completed && item.remaining > 0).length}
            </strong>
          </div>
        </div>
      </section>

      <form className="card goal-form-card" onSubmit={submitGoal}>
        <div className="goal-form-heading">
          <div>
            <div className="eyebrow">SET A TARGET</div>
            <h2>{editingId ? '编辑囤货目标' : '添加囤货目标'}</h2>
          </div>
          {editingId && (
            <span className="goal-editing-tag">正在编辑</span>
          )}
        </div>
        <div className="goal-form-row">
          <div className="field-block">
            <span className="field-label">目标物品</span>
            <ResourceSelect
              resources={selectableResources}
              value={resourceId}
              onChange={setResourceId}
              ariaLabel="目标物品"
            />
          </div>
          <label className="field-block">
            <span className="field-label">目标数量</span>
            <input
              aria-label="目标数量"
              inputMode="numeric"
              autoComplete="off"
              placeholder="例如 100000"
              value={targetInput}
              onChange={(event) => setTargetInput(normalizeCountInput(event.target.value))}
            />
          </label>
          <div className="goal-form-actions">
            <button
              className="button button-primary"
              type="submit"
              disabled={selectableResources.length === 0}
            >
              <Icon name="plus" size={17} />
              {editingId ? '保存修改' : '添加目标'}
            </button>
            {editingId && (
              <button
                className="button button-quiet"
                type="button"
                onClick={resetForm}
              >
                取消编辑
              </button>
            )}
          </div>
        </div>
        {resourceMap.get(resourceId)?.id === 'qcoin' && (
          <p className="goal-form-note">Q币按单颗 Q币折算：目标数量与当前拥有量都用单颗 Q币口径。</p>
        )}
        {formError && <div className="inline-error" role="alert">{formError}</div>}
      </form>

      {progresses.length === 0 ? (
        <div className="card goal-empty">
          <EmptyState
            title="还没有囤货目标"
            description="从上面的表单添加一个目标；物品被隐藏时不会在这里显示，也不会删除已保存的目标。"
            action={
              <a className="button button-quiet" href="#/inventory">
                打开现有资源
              </a>
            }
          />
        </div>
      ) : (
        <div className="table-card goal-table-card">
          <div className="table-scroll">
            <table className="goals-table">
              <thead>
                <tr>
                  <th>目标物品</th>
                  <th>当前拥有</th>
                  <th>目标</th>
                  <th>剩余</th>
                  <th>历史效率</th>
                  <th>预计还需</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {progresses.map((progress) => {
                  const resource = resourceMap.get(progress.goal.resourceId)!;
                  const completed = progress.goal.completed;
                  const bottleneck = summary.bottleneckId === progress.goal.id;
                  const missingRecord =
                    progress.current === 0 &&
                    !recordedInventoryIds.has(progress.goal.resourceId);
                  return (
                    <tr
                      key={progress.goal.id}
                      className={`${completed ? 'goal-row-completed ' : ''}${
                        bottleneck ? 'goal-row-bottleneck' : ''
                      }`}
                    >
                      <td>
                        <div className="goal-resource">
                          <ResourceIcon resource={resource} size={38} />
                          <div>
                            <strong>{resource.name}</strong>
                            <small>
                              {completed ? '已标记完成' : '进行中'}
                              {bottleneck && (
                                <span className="goal-bottleneck-tag">
                                  <Icon name="target" size={12} /> 瓶颈
                                </span>
                              )}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <strong className="mono-value">
                          {formatQuantity(progress.current)}
                        </strong>
                        {missingRecord && (
                          <small className="goal-missing">
                            现有资源未录入，已按 0 计算
                            <a href="#/inventory">去更新</a>
                          </small>
                        )}
                      </td>
                      <td className="mono-value">
                        {formatQuantity(progress.goal.targetQuantity)}
                      </td>
                      <td>
                        <strong className="mono-value">
                          {formatQuantity(progress.remaining)}
                        </strong>
                      </td>
                      <td>
                        {progress.hourlyEfficiency === null ? (
                          <span className="goal-muted">样本不足</span>
                        ) : progress.hourlyEfficiency <= 0 ? (
                          <span className="goal-muted">历史产出为 0</span>
                        ) : (
                          <>
                            <strong className="mono-value">
                              {progress.hourlyEfficiency.toLocaleString('zh-CN', {
                                maximumFractionDigits: 2,
                              })}
                            </strong>
                            <small className="goal-muted">
                              /小时 · {progress.sampleCount} 局样本
                            </small>
                          </>
                        )}
                      </td>
                      <td>
                        {completed ? (
                          <strong className="goal-complete-label">已完成</strong>
                        ) : progress.remaining === 0 ? (
                          <strong className="goal-achieved">已达成</strong>
                        ) : progress.issue === 'zero-output' ? (
                          <span className="goal-muted">历史效率为 0，暂无法估算</span>
                        ) : progress.estimatedSeconds === null ? (
                          <span className="goal-muted">样本不足，暂无法估算</span>
                        ) : (
                          <>
                            <strong className="mono-value">
                              约 {formatGoalDuration(progress.estimatedSeconds)}
                            </strong>
                            {bottleneck && (
                              <small className="goal-bottleneck-note">
                                当前最慢，决定整体进度
                              </small>
                            )}
                          </>
                        )}
                      </td>
                      <td>
                        <div className="goal-row-actions">
                          <button
                            type="button"
                            className="text-action subtle"
                            aria-label={`编辑 ${resource.name} 目标`}
                            onClick={() => beginEdit(progress.goal)}
                          >
                            编辑
                          </button>
                          <button
                            type="button"
                            className="text-action subtle"
                            aria-label={`${completed ? '恢复进行中' : '标记完成'} ${resource.name} 目标`}
                            onClick={() => toggleCompleted(progress.goal)}
                          >
                            {completed ? '恢复进行中' : '标记完成'}
                          </button>
                          <button
                            type="button"
                            className="text-action danger"
                            aria-label={`删除 ${resource.name} 目标`}
                            onClick={() => removeGoal(progress.goal)}
                          >
                            删除
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <BossGoalsSection catalog={catalog} />

      <p className="goal-footnote">
        历史效率只统计已确认完成的记录；未确认、已作废或缺少数值的局不参与。没有有效样本时不会猜测。当前拥有量来自“现有资源”，在那边保存或完成结算后，回到这里会自动重算。
      </p>
    </div>
  );
}
