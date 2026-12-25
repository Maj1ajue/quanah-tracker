import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BOSSES,
  BOSS_DROP_RESOURCE_IDS,
  findBossDifficulty,
  isBossCommonDropResource,
  type BossDifficulty,
} from '../../shared/boss.ts';
import type { CatalogResponse, InventoryResponse, ResourceView } from '../../shared/types.ts';
import type { BossStatsResponse } from '../../shared/boss.ts';
import { api, errorMessage } from '../api.ts';
import {
  BOSS_GOALS_STORAGE_KEY,
  BOSS_GOAL_STATUS_LABELS,
  bossDifficultyLabel,
  bossGoalAssociations,
  computeBossGoalProgress,
  newBossGoal,
  readBossGoals,
  writeBossGoals,
  type BossDropGoal,
} from '../bossGoals.ts';
import { Icon } from '../icons.tsx';
import { ResourceSelect } from './ResourceSelect.tsx';
import { ResourceIcon } from './ResourceIcon.tsx';
import { useToast } from '../ui.tsx';
import {
  formatDateTime,
  normalizeCountInput,
  parseCountInput,
} from '../utils.ts';

function formatNumber(value: number | null, maximumFractionDigits = 2): string {
  if (value === null) return '—';
  return value.toLocaleString('zh-CN', { maximumFractionDigits });
}

function historyValue(value: number | null): string {
  return value === null ? '自动' : `手动 ${value}`;
}

function allBossDifficultyOptions(resource: ResourceView): ResourceView[] {
  return BOSSES.flatMap((boss) =>
    boss.difficulties.map((item) => ({
      ...resource,
      id: `${boss.id}|${item.id}`,
      name: `${boss.name} · ${item.name}`,
    })),
  );
}

export function BossGoalsSection({ catalog }: { catalog: CatalogResponse }) {
  const toast = useToast();
  const hidden = useMemo(
    () => new Set(catalog.settings.hiddenResourceIds),
    [catalog.settings.hiddenResourceIds],
  );
  const resourceMap = useMemo(
    () => new Map(catalog.resources.map((resource) => [resource.id, resource])),
    [catalog.resources],
  );
  const dropResources = useMemo(
    () =>
      BOSS_DROP_RESOURCE_IDS.map((id) => resourceMap.get(id))
        .filter(
          (resource): resource is NonNullable<typeof resource> =>
            Boolean(resource) && !hidden.has(resource!.id),
        ),
    [resourceMap, hidden],
  );
  const initialResourceId = dropResources[0]?.id ?? '';
  const initialAssociation = bossGoalAssociations(initialResourceId)[0];
  const [goals, setGoals] = useState<BossDropGoal[]>(readBossGoals);
  const [inventory, setInventory] = useState<InventoryResponse | null>(null);
  const [bossStats, setBossStats] = useState<BossStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resourceId, setResourceId] = useState(initialResourceId);
  const [bossId, setBossId] = useState(
    initialAssociation?.bossId ?? BOSSES[0]!.id,
  );
  const [difficulty, setDifficulty] = useState<BossDifficulty>(
    initialAssociation?.difficulty ?? BOSSES[0]!.difficulties[0]!.id,
  );
  const [manualAssociation, setManualAssociation] = useState(false);
  const [targetInput, setTargetInput] = useState('');
  const [ticketOverrideInput, setTicketOverrideInput] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextInventory, nextBossStats] = await Promise.all([
        api<InventoryResponse>('/api/inventory'),
        api<BossStatsResponse>('/api/boss/stats'),
      ]);
      setInventory(nextInventory);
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
    const reload = () => {
      setGoals(readBossGoals());
      void load();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === BOSS_GOALS_STORAGE_KEY || event.key === null) {
        setGoals(readBossGoals());
      }
    };
    const onGoals = () => setGoals(readBossGoals());
    const onInventory = () => void load();
    window.addEventListener('focus', reload);
    window.addEventListener('quanah-craze:inventory-change', onInventory);
    window.addEventListener('quanah-craze:boss-change', reload);
    window.addEventListener('quanah-craze:boss-goals-change', onGoals);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', reload);
      window.removeEventListener('quanah-craze:inventory-change', onInventory);
      window.removeEventListener('quanah-craze:boss-change', reload);
      window.removeEventListener('quanah-craze:boss-goals-change', onGoals);
      window.removeEventListener('storage', onStorage);
    };
  }, [load]);

  const selectedBoss = BOSSES.find((boss) => boss.id === bossId) ?? BOSSES[0]!;
  const selectedDifficulty =
    selectedBoss.difficulties.find((item) => item.id === difficulty) ??
    selectedBoss.difficulties[0]!;
  const presetTickets = selectedDifficulty.ticketsPerClear;
  const ticketName =
    selectedDifficulty.ticketResourceId === 'gold-ticket' ? '金票' : '银票';
  const associations = bossGoalAssociations(resourceId);
  const commonDrop = isBossCommonDropResource(resourceId);

  const presetAssociationOptions = useMemo<ResourceView[]>(() => {
    const resource = resourceMap.get(resourceId);
    if (!resource) return [];
    return associations.map((item) => ({
      ...resource,
      id: `${item.bossId}|${item.difficulty}`,
      name: `${item.bossName} · ${item.difficultyName}（预设）`,
    }));
  }, [associations, resourceId, resourceMap]);

  const allAssociationOptions = useMemo<ResourceView[]>(() => {
    const resource = resourceMap.get(resourceId);
    return resource ? allBossDifficultyOptions(resource) : [];
  }, [resourceId, resourceMap]);

  const mainAssociationOptions = useMemo<ResourceView[]>(() => {
    if (commonDrop || associations.length === 0 || manualAssociation) {
      return allAssociationOptions;
    }
    return presetAssociationOptions;
  }, [
    commonDrop,
    associations.length,
    manualAssociation,
    allAssociationOptions,
    presetAssociationOptions,
  ]);

  const manualAssociationOptions = useMemo<ResourceView[]>(() => {
    const presetKeys = new Set(
      associations.map((item) => `${item.bossId}|${item.difficulty}`),
    );
    return allAssociationOptions.filter((item) => !presetKeys.has(item.id));
  }, [allAssociationOptions, associations]);

  const progresses = useMemo(
    () =>
      goals
        .filter((goal) => resourceMap.has(goal.resourceId) && !hidden.has(goal.resourceId))
        .map((goal) =>
          computeBossGoalProgress(goal, {
            resource: resourceMap.get(goal.resourceId) ?? null,
            inventory,
            bossStats,
          }),
        )
        .sort(
          (a, b) =>
            Number(a.goal.completed) - Number(b.goal.completed) ||
            a.goal.createdAt.localeCompare(b.goal.createdAt),
        ),
    [goals, resourceMap, hidden, inventory, bossStats],
  );

  useEffect(() => {
    if (!inventory) return;
    const achieved = progresses.filter(
      (progress) => !progress.goal.completed && progress.remaining === 0,
    );
    if (achieved.length === 0) return;
    const now = new Date().toISOString();
    const ids = new Set(achieved.map((progress) => progress.goal.id));
    const next = goals.map((goal) =>
      ids.has(goal.id)
        ? { ...goal, completed: true, completedAt: now, updatedAt: now }
        : goal,
    );
    setGoals(next);
    writeBossGoals(next);
  }, [progresses, goals, inventory]);

  function applyAssociation(boss: string, diff: BossDifficulty) {
    setBossId(boss);
    setDifficulty(diff);
  }

  function resetForm() {
    setEditingId(null);
    setTargetInput('');
    setTicketOverrideInput('');
    setFormError(null);
    setManualAssociation(false);
    setResourceId(initialResourceId);
    setBossId(initialAssociation?.bossId ?? BOSSES[0]!.id);
    setDifficulty(initialAssociation?.difficulty ?? BOSSES[0]!.difficulties[0]!.id);
  }

  function changeResource(nextId: string) {
    setResourceId(nextId);
    setManualAssociation(false);
    const first = bossGoalAssociations(nextId)[0];
    if (first) {
      setBossId(first.bossId);
      setDifficulty(first.difficulty);
    } else if (isBossCommonDropResource(nextId)) {
      setBossId(BOSSES[0]!.id);
      setDifficulty(BOSSES[0]!.difficulties[0]!.id);
    } else {
      // 没有预设关联的物品：给出明确提示，并让玩家从手动入口指定。
      setBossId(BOSSES[0]!.id);
      setDifficulty(BOSSES[0]!.difficulties[0]!.id);
    }
    setTicketOverrideInput('');
  }

  function submitGoal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (!resourceId) {
      setFormError('请选择 BOSS 掉落物。');
      return;
    }
    const association = findBossDifficulty(bossId, difficulty);
    if (!association) {
      setFormError('请选择有效的 BOSS 与难度。');
      return;
    }
    const targetQuantity = parseCountInput(targetInput);
    if (targetQuantity === null || targetQuantity < 1) {
      setFormError('目标数量必须是大于 0 的整数。');
      return;
    }
    let ticketPerClearOverride: number | null = null;
    if (ticketOverrideInput.trim() !== '') {
      ticketPerClearOverride = parseCountInput(ticketOverrideInput);
      if (ticketPerClearOverride === null) {
        setFormError('每次通关门票消耗修正必须是非负整数；留空使用自动规则。');
        return;
      }
    }
    const duplicate = goals.some(
      (goal) =>
        goal.id !== editingId &&
        !goal.completed &&
        goal.resourceId === resourceId &&
        goal.bossId === bossId &&
        goal.difficulty === difficulty,
    );
    if (duplicate) {
      setFormError('这个 BOSS+难度+物品已有进行中的获取目标，请编辑原目标。');
      return;
    }
    const now = new Date().toISOString();
    if (editingId) {
      const previous = goals.find((goal) => goal.id === editingId);
      if (!previous) return;
      const overrideChanged =
        previous.ticketPerClearOverride !== ticketPerClearOverride;
      const next = goals.map((goal) =>
        goal.id === editingId
          ? {
              ...goal,
              resourceId,
              bossId,
              difficulty,
              targetQuantity,
              ticketPerClearOverride,
              ticketHistory: overrideChanged
                ? [
                    ...goal.ticketHistory,
                    {
                      changedAt: now,
                      from: previous.ticketPerClearOverride,
                      to: ticketPerClearOverride,
                    },
                  ]
                : goal.ticketHistory,
              completed: false,
              completedAt: null,
              updatedAt: now,
            }
          : goal,
      );
      setGoals(next);
      writeBossGoals(next);
      toast('BOSS 获取目标已更新。');
    } else {
      const created = newBossGoal(
        {
          resourceId,
          bossId,
          difficulty,
          targetQuantity,
          ticketPerClearOverride,
        },
        now,
      );
      const next = [...goals, created];
      setGoals(next);
      writeBossGoals(next);
      toast('BOSS 获取目标已添加。');
    }
    resetForm();
  }

  function beginEdit(goal: BossDropGoal) {
    setEditingId(goal.id);
    setResourceId(goal.resourceId);
    setBossId(goal.bossId);
    setDifficulty(goal.difficulty);
    setManualAssociation(
      bossGoalAssociations(goal.resourceId).length > 0 &&
        !bossGoalAssociations(goal.resourceId).some(
          (item) =>
            item.bossId === goal.bossId && item.difficulty === goal.difficulty,
        ),
    );
    setTargetInput(String(goal.targetQuantity));
    setTicketOverrideInput(
      goal.ticketPerClearOverride === null
        ? ''
        : String(goal.ticketPerClearOverride),
    );
    setFormError(null);
    document.querySelector('.boss-goal-form-card')?.scrollIntoView({ behavior: 'smooth' });
  }

  function removeGoal(goal: BossDropGoal) {
    const name = resourceMap.get(goal.resourceId)?.name ?? '该物品';
    if (!window.confirm(`删除“${name}”的 BOSS 获取目标吗？已确认的 BOSS 记录不会删除。`)) return;
    const next = goals.filter((item) => item.id !== goal.id);
    setGoals(next);
    writeBossGoals(next);
    if (editingId === goal.id) resetForm();
    toast('BOSS 获取目标已删除。');
  }

  const currentSelection = `${bossId}|${difficulty}`;

  return (
    <section className="boss-goals-section">
      <div className="section-heading">
        <div>
          <div className="eyebrow">BOSS ITEM TARGETS</div>
          <h2>BOSS 物品获取目标</h2>
        </div>
        <a className="button button-quiet" href="#/boss">
          <Icon name="shield" size={16} /> 去 BOSS 统计记录
        </a>
      </div>
      <form className="card boss-goal-form-card" onSubmit={submitGoal}>
        <p className="boss-goal-form-lead">
          选择 BOSS 掉落物与关联 BOSS+难度，填写目标数量。当前已有数量只读来自「现有资源」；
          默认每次门票消耗取 BOSS 规则，可手动修正并保留修改记录。
          预计还需通关次数只按已确认记录的实际掉落 ÷ 通过次数估算。
        </p>
        <div className="boss-goal-form-grid">
          <div className="field-block">
            <span className="field-label">BOSS 掉落物</span>
            <ResourceSelect
              resources={dropResources}
              value={resourceId}
              onChange={changeResource}
              ariaLabel="BOSS获取目标物品"
            />
          </div>
          <div className="field-block boss-goal-association-field">
            <span className="field-label">
              关联 BOSS + 难度
              {commonDrop
                ? '（通用掉落：全部适用）'
                : associations.length > 0
                  ? '（默认只看预设关联）'
                  : '（无预设关联，请手动指定）'}
            </span>
            <ResourceSelect
              resources={mainAssociationOptions}
              value={
                mainAssociationOptions.some((item) => item.id === currentSelection)
                  ? currentSelection
                  : ''
              }
              onChange={(value) => {
                const [nextBossId, nextDifficulty] = value.split('|');
                if (
                  nextBossId &&
                  nextDifficulty &&
                  findBossDifficulty(nextBossId, nextDifficulty)
                ) {
                  applyAssociation(nextBossId, nextDifficulty as BossDifficulty);
                }
              }}
              ariaLabel="BOSS获取目标关联"
              showIcon={false}
            />
          </div>
          {associations.length > 0 && !commonDrop && (
            <div className="field-block boss-goal-manual-association">
              <label className="forge-check">
                <input
                  type="checkbox"
                  checked={manualAssociation}
                  onChange={(event) => setManualAssociation(event.target.checked)}
                />
                <span>手动指定其他 BOSS + 难度</span>
              </label>
              {manualAssociation && (
                <select
                  aria-label="手动指定其他BOSS难度"
                  value={
                    manualAssociationOptions.some(
                      (item) => item.id === currentSelection,
                    )
                      ? currentSelection
                      : ''
                  }
                  onChange={(event) => {
                    const [nextBossId, nextDifficulty] = event.target.value.split('|');
                    if (
                      nextBossId &&
                      nextDifficulty &&
                      findBossDifficulty(nextBossId, nextDifficulty)
                    ) {
                      applyAssociation(nextBossId, nextDifficulty as BossDifficulty);
                    }
                  }}
                >
                  <option value="">选择其他 BOSS + 难度</option>
                  {manualAssociationOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          <label className="field-block">
            <span className="field-label">目标数量</span>
            <input
              aria-label="BOSS获取目标数量"
              inputMode="numeric"
              placeholder="例如 1 或 3"
              value={targetInput}
              onChange={(event) => setTargetInput(normalizeCountInput(event.target.value))}
            />
          </label>
          <label className="field-block">
            <span className="field-label">
              每次通关门票消耗修正 <small>留空自动 = {presetTickets} {ticketName}</small>
            </span>
            <input
              aria-label="BOSS目标每次通关门票消耗修正"
              inputMode="numeric"
              placeholder={`自动 ${presetTickets}`}
              value={ticketOverrideInput}
              onChange={(event) =>
                setTicketOverrideInput(normalizeCountInput(event.target.value))
              }
            />
          </label>
        </div>
        <div className="boss-goal-association-note">
          {commonDrop ? (
            <>该物品为全 BOSS 通用掉落，以下显示全部适用 BOSS 与难度；请选择用于统计与估算的 BOSS 与难度。</>
          ) : associations.length > 0 ? (
            <>
              预设关联：{associations.map((item) => `${item.bossName}·${item.difficultyName}`).join('、')}。
              默认已选中第一个；需要其他 BOSS 时请勾选“手动指定其他 BOSS + 难度”，不会把无关 BOSS 混入默认列表。
            </>
          ) : (
            <>该物品没有预设 BOSS 关联，请从上方下拉手动指定 BOSS 与难度；仍可记录实际掉落和通过次数。</>
          )}
          {' '}当前选择：{selectedBoss.name} · {selectedDifficulty.name}，默认每次通关 {presetTickets} {ticketName}。
        </div>
        {formError && <div className="inline-error" role="alert">{formError}</div>}
        <div className="boss-goal-form-actions">
          <button className="button button-primary" type="submit">
            <Icon name="target" size={16} />
            {editingId ? '保存 BOSS 目标' : '添加 BOSS 获取目标'}
          </button>
          {editingId && (
            <button type="button" className="button button-quiet" onClick={resetForm}>
              取消编辑
            </button>
          )}
        </div>
      </form>
      {error && <div className="inline-error" role="alert">{error}</div>}
      {loading && progresses.length === 0 ? (
        <div className="empty-inline">正在读取 BOSS 统计与现有资源…</div>
      ) : progresses.length === 0 ? (
        <div className="card boss-goal-empty">还没有 BOSS 物品获取目标。</div>
      ) : (
        <div className="boss-goal-list">
          {progresses.map((progress) => {
            const { goal, resource } = progress;
            const boss = BOSSES.find((item) => item.id === goal.bossId);
            const ticketNameForGoal = progress.ticketResourceName ?? '门票';
            const costText =
              progress.ticketsPerClear === null
                ? '每次门票未知'
                : `${progress.ticketsPerClear} ${ticketNameForGoal}/次`;
            return (
              <article className={`card boss-goal-card status-${progress.status}`} key={goal.id}>
                <div className="boss-goal-card-head">
                  <div className="boss-goal-title">
                    {resource && <ResourceIcon resource={resource} size={38} />}
                    <div>
                      <h3>{resource?.name ?? goal.resourceId}</h3>
                      <p>
                        {boss?.name ?? goal.bossId} · {bossDifficultyLabel(goal.difficulty)}
                        {' · '}目标 {progress.goal.targetQuantity}
                      </p>
                    </div>
                  </div>
                  <span className={`boss-goal-status status-${progress.status}`}>
                    {BOSS_GOAL_STATUS_LABELS[progress.status]}
                  </span>
                </div>
                <div className="boss-goal-numbers">
                  <div>
                    <span>当前已有（现有资源）</span>
                    <strong>{formatNumber(progress.current, 0)}</strong>
                    {!progress.inventoryRecorded && (
                      <small className="goal-missing">
                        现有资源未录入，已按 0 计算 <a href="#/inventory">去更新</a>
                      </small>
                    )}
                  </div>
                  <div><span>目标数量</span><strong>{formatNumber(goal.targetQuantity, 0)}</strong></div>
                  <div><span>剩余数量</span><strong>{formatNumber(progress.remaining, 0)}</strong></div>
                  <div>
                    <span>已实际通过次数</span>
                    <strong>{progress.actualClears}</strong>
                    <small>金票 {progress.actualGoldTickets} · 银票 {progress.actualSilverTickets}</small>
                  </div>
                </div>
                <div className="boss-goal-ticket">
                  <span>每次通关门票：{costText}</span>
                  <small>
                    自动规则 {progress.defaultTicketsPerClear ?? '—'} {ticketNameForGoal}
                    {progress.ticketManual
                      ? ` · 手动修正 ${goal.ticketPerClearOverride} ${ticketNameForGoal}/次`
                      : ' · 当前使用自动规则'}
                  </small>
                  {goal.ticketHistory.length > 0 && (
                    <details className="boss-goal-ticket-history">
                      <summary>门票修正记录 {goal.ticketHistory.length} 条</summary>
                      <ul>
                        {goal.ticketHistory.map((item, index) => (
                          <li key={`${item.changedAt}-${index}`}>
                            {formatDateTime(item.changedAt)}：{historyValue(item.from)} → {historyValue(item.to)}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
                <div className="boss-goal-actual">
                  <strong>实际统计：</strong>
                  {progress.actualClears === 0
                    ? '通过 0 次 · 消耗 0 银票/金票'
                    : `已确认通过 ${progress.actualClears} 次 · 消耗金票 ${progress.actualGoldTickets} / 银票 ${progress.actualSilverTickets} · 该物品实际掉落 ${formatNumber(progress.actualDropQuantity, 0)} 件 · 单次平均实际掉落 ${formatNumber(progress.avgDropPerClear, 4)} 件/次`}
                </div>
                <div className="boss-goal-estimate">
                  <div>
                    <strong>
                      {progress.estimateSource === 'history'
                        ? '历史实际估算：'
                        : progress.estimateSource === 'achieved'
                          ? '目标状态：'
                          : '历史实际估算：'}
                    </strong>
                    {progress.estimateSource === 'achieved'
                      ? '已达成目标，停止估算'
                      : progress.estimateSource === 'history'
                        ? <>剩余 {progress.remaining} ÷ 历史单次平均实际掉落 {formatNumber(progress.avgDropPerClear, 4)} = 预计还需 {formatNumber(progress.estimatedClears, 2)} 次；预计门票 {formatNumber(progress.estimatedTickets, 2)} {ticketNameForGoal}。</>
                        : '样本不足，暂无法估算'}
                    {progress.estimateSource === 'zero-drop' && (
                      <div className="boss-goal-sample-warning">
                        历史单次平均实际掉落为 0，暂无可用样本。
                      </div>
                    )}
                  </div>
                  {progress.estimateSource === 'insufficient' && progress.actualClears === 0 && (
                    <div className="boss-goal-sample-warning">
                      还没有该 BOSS+难度的已确认记录；确认结算后才会进入实际统计与估算。
                    </div>
                  )}
                  {progress.estimateSource === 'insufficient' && progress.actualClears > 0 && (
                    <div className="boss-goal-sample-warning">
                      历史平均掉落为 0，样本不足，暂无法估算预计通关次数。
                    </div>
                  )}
                </div>
                <div className="boss-goal-actions">
                  <button type="button" className="button button-quiet" onClick={() => beginEdit(goal)}>
                    编辑目标
                  </button>
                  <button type="button" className="button button-quiet" onClick={() => removeGoal(goal)}>
                    删除目标
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <p className="goal-footnote">
        BOSS 获取目标只统计该关联 BOSS+难度下已确认的记录；待确认、已放弃和未确认不计。
        单次平均实际掉落 = 实际掉落总数 ÷ 实际通过次数；没有样本或平均为 0 时显示“样本不足，暂无法估算”。
        目标达成后会标记“已达成”并停止估算。门票修正记录保存在本机浏览器，目标与现有资源、BOSS 统计自动联动。
      </p>
    </section>
  );
}
