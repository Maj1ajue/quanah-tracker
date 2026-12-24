import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BOSSES,
  BOSS_DIFFICULTY_LABELS,
  BOSS_DROP_RESOURCE_IDS,
  actualPresetRateBp,
  bossDefaultDrops,
  findBoss,
  presetDropRateBp,
  type BossDifficulty,
  type BossDropLineInput,
  type BossRateMode,
  type BossRecordView,
  type BossStatsBucket,
  type BossStatsResponse,
} from '../../shared/boss.ts';
import type { CatalogResponse } from '../../shared/types.ts';
import { api, downloadFile, errorMessage } from '../api.ts';
import { ResourceIcon } from '../components/ResourceIcon.tsx';
import { Icon } from '../icons.tsx';
import {
  ErrorBlock,
  LoadingBlock,
  StatusBadge,
  useToast,
} from '../ui.tsx';
import {
  formatDropRate,
  localDayAfterIso,
  localDayStartIso,
} from '../utils.ts';

interface BossFilters {
  bossId: string;
  difficulty: '' | BossDifficulty;
  rateMode: BossRateMode;
  from: string;
  to: string;
}

interface DropDraft {
  quantity: string;
  dropClears: string;
  manualBaseRate: string;
}

function formatRate(rate: number | null): string {
  if (rate === null) return '—';
  return `${(rate * 100).toLocaleString('zh-CN', { maximumFractionDigits: 4 })}%`;
}

function formatNumber(value: number | null, digits = 2): string {
  if (value === null) return '—';
  return value.toLocaleString('zh-CN', { maximumFractionDigits: digits });
}

function parseBaseRate(raw: string): number | null | 'invalid' {
  const text = raw.trim();
  if (text === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return 'invalid';
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0 || value > 100) return 'invalid';
  return Math.round(value * 100);
}

function buildBossQuery(filters: BossFilters): string {
  const query = new URLSearchParams();
  if (filters.bossId) query.set('bossId', filters.bossId);
  if (filters.difficulty) query.set('difficulty', filters.difficulty);
  query.set('rateMode', filters.rateMode);
  if (filters.from) query.set('from', localDayStartIso(filters.from));
  if (filters.to) query.set('to', localDayAfterIso(filters.to));
  return query.toString();
}

function defaultDropDrafts(bossId: string, difficulty: string): Record<string, DropDraft> {
  const next: Record<string, DropDraft> = {};
  for (const drop of bossDefaultDrops(bossId, difficulty)) {
    next[drop.resourceId] = { quantity: '', dropClears: '', manualBaseRate: '' };
  }
  return next;
}

export function BossPage({ catalog }: { catalog: CatalogResponse }) {
  const toast = useToast();
  const [records, setRecords] = useState<BossRecordView[]>([]);
  const [stats, setStats] = useState<BossStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form, setForm] = useState({
    bossId: BOSSES[0]!.id,
    difficulty: BOSSES[0]!.difficulties[0]!.id as BossDifficulty,
    clears: '1',
    ticketsUsed: '',
    actualSeconds: '',
    loadoutSlot: String(catalog.settings.activeLoadoutSlot),
    note: '',
  });
  const [drops, setDrops] = useState<Record<string, DropDraft>>({});
  const [extraDropIds, setExtraDropIds] = useState<string[]>([]);
  const [manualDropId, setManualDropId] = useState('');
  const [editingBossId, setEditingBossId] = useState<string | null>(null);
  const skipDropSyncRef = useRef(false);
  const [filters, setFilters] = useState<BossFilters>({
    bossId: '',
    difficulty: '',
    rateMode: 'at_least_one',
    from: '',
    to: '',
  });
  const [statsReload, setStatsReload] = useState(0);

  const resourceById = useMemo(
    () => new Map(catalog.resources.map((resource) => [resource.id, resource])),
    [catalog.resources],
  );
  const hidden = useMemo(
    () => new Set(catalog.settings.hiddenResourceIds),
    [catalog.settings.hiddenResourceIds],
  );
  const selectedBoss = findBoss(form.bossId) ?? BOSSES[0]!;
  const selectedDifficulty =
    selectedBoss.difficulties.find((item) => item.id === form.difficulty) ??
    selectedBoss.difficulties[0]!;
  const presetDrops = bossDefaultDrops(form.bossId, selectedDifficulty.id);
  const filterDifficultyOptions =
    filters.bossId
      ? (findBoss(filters.bossId)?.difficulties.map((item) => ({
          value: item.id,
          label: item.name,
        })) ?? [])
      : Object.entries(BOSS_DIFFICULTY_LABELS).map(([value, label]) => ({
          value,
          label,
        }));
  const visibleDropIds = useMemo(
    () =>
      [...new Set<string>([...presetDrops.map((drop) => drop.resourceId), ...extraDropIds])]
        .filter((id) => !hidden.has(id) && resourceById.has(id)),
    [presetDrops, extraDropIds, hidden, resourceById],
  );
  const manualDropCandidates = useMemo(
    () =>
      BOSS_DROP_RESOURCE_IDS.filter(
        (id) => !visibleDropIds.includes(id) && !hidden.has(id) && resourceById.has(id),
      ),
    [visibleDropIds, hidden, resourceById],
  );
  const selectedLoadout =
    catalog.loadouts.find((item) => String(item.slot) === form.loadoutSlot) ??
    catalog.loadouts[0] ??
    null;
  const dropBonusBp = selectedLoadout?.dropRateBp ?? null;

  useEffect(() => {
    if (skipDropSyncRef.current) {
      skipDropSyncRef.current = false;
      return;
    }
    setDrops(defaultDropDrafts(form.bossId, form.difficulty));
    setExtraDropIds([]);
    setManualDropId('');
    // 仅在切换 BOSS 或难度时重置掉落草稿。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.bossId, form.difficulty]);

  const loadRecords = useCallback(async () => {
    const data = await api<{ records: BossRecordView[] }>('/api/boss');
    setRecords(data.records);
  }, []);

  useEffect(() => {
    loadRecords()
      .then(() => setError(null))
      .catch((caught) => setError(errorMessage(caught)))
      .finally(() => setLoading(false));
  }, [loadRecords]);

  const query = useMemo(() => buildBossQuery(filters), [filters]);
  useEffect(() => {
    const controller = new AbortController();
    api<BossStatsResponse>(`/api/boss/stats?${query}`, { signal: controller.signal })
      .then((next) => setStats(next))
      .catch((caught) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return;
        setError(errorMessage(caught));
      });
    return () => controller.abort();
  }, [query, statsReload]);

  const defaultTickets = useMemo(() => {
    const clears = Number(form.clears);
    if (!Number.isInteger(clears) || clears < 1) return null;
    return clears * selectedDifficulty.ticketsPerClear;
  }, [form.clears, selectedDifficulty.ticketsPerClear]);

  function changeBoss(bossId: string) {
    const boss = findBoss(bossId) ?? BOSSES[0]!;
    setForm((current) => ({
      ...current,
      bossId: boss.id,
      difficulty: boss.difficulties[0]!.id,
    }));
  }

  function beginRecordEdit(record: BossRecordView) {
    if (record.loot.some((line) => hidden.has(line.resourceId) || !resourceById.has(line.resourceId))) {
      setError('这条记录包含已隐藏或已下线的掉落物；请先到设置页显示对应物品，再修正记录。');
      return;
    }
    const defaultIds = new Set(
      bossDefaultDrops(record.bossId, record.difficulty).map((drop) => drop.resourceId),
    );
    const recordDrops: Record<string, DropDraft> = {};
    for (const line of record.loot) {
      recordDrops[line.resourceId] = {
        quantity: String(line.quantity),
        dropClears: line.dropClears === null ? '' : String(line.dropClears),
        manualBaseRate:
          line.manualBaseRateBp === null ? '' : String(line.manualBaseRateBp / 100),
      };
    }
    skipDropSyncRef.current =
      record.bossId !== form.bossId || record.difficulty !== form.difficulty;
    setEditingBossId(record.id);
    setForm({
      bossId: record.bossId,
      difficulty: record.difficulty,
      clears: String(record.clears),
      ticketsUsed: record.ticketsManual ? String(record.ticketsUsed) : '',
      actualSeconds:
        record.actualMs === null ? '' : String(Math.floor(record.actualMs / 1000)),
      loadoutSlot: record.loadout
        ? String(record.loadout.slot)
        : String(catalog.settings.activeLoadoutSlot),
      note: record.note,
    });
    setDrops(recordDrops);
    setExtraDropIds(
      record.loot
        .map((line) => line.resourceId)
        .filter((resourceId) => !defaultIds.has(resourceId)),
    );
    setManualDropId('');
    setError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelRecordEdit() {
    setEditingBossId(null);
    setForm((current) => ({
      ...current,
      clears: '1',
      ticketsUsed: '',
      actualSeconds: '',
      note: '',
    }));
    setDrops(defaultDropDrafts(form.bossId, selectedDifficulty.id));
    setExtraDropIds([]);
    setManualDropId('');
    setError(null);
  }

  function setDrop(id: string, patch: Partial<DropDraft>) {
    setDrops((current) => ({
      ...current,
      [id]: {
        ...(current[id] ?? {
          quantity: '',
          dropClears: '',
          manualBaseRate: '',
        }),
        ...patch,
      },
    }));
  }

  function addManualDrop() {
    if (!manualDropId || visibleDropIds.includes(manualDropId)) return;
    setExtraDropIds((current) => [...current, manualDropId]);
    setDrops((current) => ({
      ...current,
      [manualDropId]: { quantity: '', dropClears: '', manualBaseRate: '' },
    }));
    setManualDropId('');
  }

  async function createRecord(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const clears = Number(form.clears);
    if (!Number.isInteger(clears) || clears < 1) {
      setError('通过次数必须是大于 0 的整数。');
      return;
    }
    const entries: BossDropLineInput[] = [];
    for (const id of visibleDropIds) {
      const draft = drops[id] ?? {
        quantity: '',
        dropClears: '',
        manualBaseRate: '',
      };
      if (draft.quantity.trim() === '') continue;
      const quantity = Number(draft.quantity);
      if (!Number.isInteger(quantity) || quantity < 0) {
        setError('BOSS 掉落数量必须是非负整数。');
        return;
      }
      const manualBaseRateBp = parseBaseRate(draft.manualBaseRate);
      if (manualBaseRateBp === 'invalid') {
        setError('手动基础掉率必须在 0%–100% 之间，最多两位小数。');
        return;
      }
      let dropClears: number | null = null;
      if (clears > 1 && draft.dropClears.trim() !== '') {
        dropClears = Number(draft.dropClears);
        if (!Number.isInteger(dropClears) || dropClears < 0 || dropClears > clears) {
          setError('有掉落通关次数必须是 0 到通过次数之间的整数。');
          return;
        }
      }
      entries.push({
        resourceId: id,
        quantity,
        dropClears,
        manualBaseRateBp,
      });
    }
    setBusy(true);
    try {
      const payload = {
        bossId: form.bossId,
        difficulty: form.difficulty,
        clears,
        ticketsUsed:
          form.ticketsUsed.trim() === '' ? null : Number(form.ticketsUsed),
        actualSeconds:
          form.actualSeconds.trim() === '' ? null : Number(form.actualSeconds),
        loadoutSlot: Number(form.loadoutSlot),
        note: form.note,
        entries,
      };
      if (editingBossId) {
        const updated = await api<BossRecordView>(`/api/boss/${editingBossId}`, {
          method: 'PATCH',
          body: payload,
        });
        setRecords((current) =>
          current.map((record) => (record.id === updated.id ? updated : record)),
        );
        toast('BOSS 记录已修正；掉落、门票、统计与消耗详情已按差额更新。');
      } else {
        const created = await api<BossRecordView>('/api/boss', {
          method: 'POST',
          body: payload,
        });
        setRecords((current) => [created, ...current]);
        toast('BOSS 记录已保存为待确认；请确认结算后才写入统计和现有资源。', 'info');
      }
      setEditingBossId(null);
      setForm((current) => ({
        ...current,
        clears: '1',
        ticketsUsed: '',
        actualSeconds: '',
        note: '',
      }));
      setDrops(defaultDropDrafts(form.bossId, selectedDifficulty.id));
      setExtraDropIds([]);
      setManualDropId('');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function finalizeRecord(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const updated = await api<BossRecordView>(`/api/boss/${id}/finalize`, {
        method: 'POST',
      });
      setRecords((current) =>
        current.map((record) => (record.id === id ? updated : record)),
      );
      window.dispatchEvent(new Event('quanah-craze:boss-change'));
      setStatsReload((value) => value + 1);
      toast('BOSS 记录已确认：掉落进入现有资源，门票按实际消耗扣减。');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function voidRecord(id: string) {
    if (!window.confirm('放弃这条 BOSS 记录？不会进入统计，也不会写入掉落或扣减门票。')) {
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const updated = await api<BossRecordView>(`/api/boss/${id}/void`, {
        method: 'POST',
        body: { reason: '玩家放弃 BOSS 记录' },
      });
      setRecords((current) =>
        current.map((record) => (record.id === id ? updated : record)),
      );
      window.dispatchEvent(new Event('quanah-craze:boss-change'));
      toast('已放弃该 BOSS 记录并解除活动互斥。', 'info');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function deleteRecord(record: BossRecordView) {
    if (!window.confirm(`删除这条 ${record.bossName} · ${record.difficultyName} 记录？将回滚已写入的掉落并返还已扣门票。`)) {
      return;
    }
    setBusyId(record.id);
    setError(null);
    try {
      await api(`/api/boss/${record.id}`, { method: 'DELETE' });
      setRecords((current) => current.filter((item) => item.id !== record.id));
      if (editingBossId === record.id) cancelRecordEdit();
      window.dispatchEvent(new Event('quanah-craze:boss-change'));
      setStatsReload((value) => value + 1);
      toast('BOSS 记录已删除，掉落库存与门票已回滚。');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function exportCsv() {
    try {
      await downloadFile(`/api/boss/export.csv?${query}`, 'QuanahTracker-boss-stats.csv');
      toast('BOSS 统计 CSV 已导出。');
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  if (loading) return <LoadingBlock label="正在整理 BOSS 记录…" />;

  return (
    <div className="page boss-page">
      <header className="page-heading">
        <div>
          <div className="eyebrow">BOSS LOOT LEDGER</div>
          <h1>每一次通关，都有据可查。</h1>
          <p>
            记录 BOSS 与难度、通关次数、门票、可选实际用时和掉落。默认不掉入普通难度；
            保存后先生成待确认记录，确认结算才会写入统计与现有资源。
          </p>
        </div>
        <a className="button button-quiet" href="#/goals">
          <Icon name="target" size={17} /> BOSS 物品获取目标
        </a>
      </header>
      {error && <ErrorBlock message={error} />}

      <section className="card boss-entry-card">
        <div className="eyebrow">RECORD A BOSS RUN</div>
        <h2>{editingBossId ? '修正 BOSS 记录' : '记录 BOSS 通行'}</h2>
        <form onSubmit={createRecord} className="boss-form">
          <div className="boss-form-grid">
            <label className="field-block">
              <span className="field-label">BOSS</span>
              <select
                aria-label="BOSS"
                value={form.bossId}
                disabled={editingBossId !== null}
                onChange={(event) => changeBoss(event.target.value)}
              >
                {BOSSES.map((boss) => (
                  <option key={boss.id} value={boss.id}>{boss.name}</option>
                ))}
              </select>
            </label>
            <label className="field-block">
              <span className="field-label">难度</span>
              <select
                aria-label="BOSS难度"
                value={form.difficulty}
                disabled={editingBossId !== null}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    difficulty: event.target.value as BossDifficulty,
                  }))
                }
              >
                {selectedBoss.difficulties.map((difficulty) => (
                  <option key={difficulty.id} value={difficulty.id}>
                    {difficulty.name}（{difficulty.ticketsPerClear} {difficulty.ticketResourceId === 'gold-ticket' ? '金票' : '银票'}/次）
                  </option>
                ))}
              </select>
            </label>
            <label className="field-block">
              <span className="field-label">通过次数</span>
              <input
                aria-label="通过次数"
                inputMode="numeric"
                value={form.clears}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    clears: event.target.value.replace(/\D/g, ''),
                  }))
                }
              />
            </label>
            <label className="field-block">
              <span className="field-label">
                实际门票消耗 <small>留空自动 = {defaultTickets ?? '—'}</small>
              </span>
              <input
                aria-label="实际门票消耗"
                inputMode="numeric"
                placeholder={`默认 ${defaultTickets ?? '—'}`}
                value={form.ticketsUsed}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    ticketsUsed: event.target.value.replace(/\D/g, ''),
                  }))
                }
              />
            </label>
            <label className="field-block">
              <span className="field-label">实际用时（秒，可选）</span>
              <input
                aria-label="BOSS实际用时秒数"
                inputMode="numeric"
                placeholder="可留空"
                value={form.actualSeconds}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    actualSeconds: event.target.value.replace(/\D/g, ''),
                  }))
                }
              />
            </label>
            <label className="field-block">
              <span className="field-label">装备方案快照</span>
              <select
                aria-label="BOSS装备方案"
                value={form.loadoutSlot}
                onChange={(event) =>
                  setForm((current) => ({ ...current, loadoutSlot: event.target.value }))
                }
              >
                {catalog.loadouts.map((loadout) => (
                  <option key={loadout.slot} value={loadout.slot}>
                    {loadout.name} · 掉率加成 {formatDropRate(loadout.dropRateBp)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-block boss-note-field">
              <span className="field-label">备注</span>
              <input
                aria-label="BOSS备注"
                value={form.note}
                placeholder="例如：固定队友开箱、本次最高伤害者"
                onChange={(event) =>
                  setForm((current) => ({ ...current, note: event.target.value }))
                }
              />
            </label>
          </div>
          <div className="boss-rate-note">
            实际掉率 = min(100%, 基础掉率 × (1 + 加成% / 100))；
            当前方案掉率加成 <strong>{formatDropRate(dropBonusBp)}</strong>。
            独立权重折扣只作为理论上限参考。
          </div>
          <div className="boss-drop-head">
            <h3>掉落记录</h3>
            <span>数量留空 = 未记录，0 = 明确没有；隐藏道具不会显示</span>
          </div>
          <div className="boss-drop-list">
            {visibleDropIds.map((resourceId) => {
              const resource = resourceById.get(resourceId)!;
              const presetBp = presetDropRateBp(form.bossId, form.difficulty, resourceId);
              const draft = drops[resourceId] ?? {
                quantity: '',
                dropClears: '',
                manualBaseRate: '',
              };
              const manual = parseBaseRate(draft.manualBaseRate);
              const effectiveBase = manual === 'invalid' ? null : manual ?? presetBp;
              const effectiveActual =
                effectiveBase === null
                  ? null
                  : actualPresetRateBp(effectiveBase, dropBonusBp);
              return (
                <div className="boss-drop-row" key={resourceId}>
                  <div className="boss-drop-name">
                    <ResourceIcon resource={resource} size={34} />
                    <div>
                      <strong>{resource.name}</strong>
                      <small>
                        {presetBp === null
                          ? '掉率未知 / 待补充'
                          : `预设基础 ${formatDropRate(presetBp)}`}
                      </small>
                    </div>
                  </div>
                  <label className="field-block">
                    <span className="field-label">数量</span>
                    <input
                      aria-label={`BOSS掉落 ${resource.name} 数量`}
                      inputMode="numeric"
                      placeholder="未记录"
                      value={draft.quantity}
                      onChange={(event) =>
                        setDrop(resourceId, {
                          quantity: event.target.value.replace(/\D/g, ''),
                        })
                      }
                    />
                  </label>
                  {Number(form.clears) > 1 && (
                    <label className="field-block">
                      <span className="field-label">有掉落通关次数</span>
                      <input
                        aria-label={`BOSS掉落 ${resource.name} 有掉落通关次数`}
                        inputMode="numeric"
                        placeholder="留空自动兜底"
                        value={draft.dropClears}
                        onChange={(event) =>
                          setDrop(resourceId, {
                            dropClears: event.target.value.replace(/\D/g, ''),
                          })
                        }
                      />
                    </label>
                  )}
                  <label className="field-block">
                    <span className="field-label">基础掉率覆盖（%）</span>
                    <input
                      aria-label={`BOSS掉落 ${resource.name} 基础掉率覆盖`}
                      inputMode="decimal"
                      placeholder={presetBp === null ? '手动补录' : formatDropRate(presetBp)}
                      value={draft.manualBaseRate}
                      onChange={(event) =>
                        setDrop(resourceId, { manualBaseRate: event.target.value })
                      }
                    />
                  </label>
                  <small className="boss-drop-formula">
                    {effectiveBase === null
                      ? '未知掉率；填写后显示理论折算'
                      : effectiveActual === null
                        ? '基础掉率格式无效'
                        : `${formatDropRate(effectiveBase)} × (1 + ${formatDropRate(dropBonusBp ?? 0)}/100) = ${(effectiveActual / 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}%`}
                  </small>
                </div>
              );
            })}
          </div>
          {manualDropCandidates.length > 0 && (
            <div className="boss-manual-drop">
              <label className="field-block">
                <span className="field-label">手动添加掉落物</span>
                <select
                  aria-label="手动添加掉落物"
                  value={manualDropId}
                  onChange={(event) => setManualDropId(event.target.value)}
                >
                  <option value="">选择未列出的 BOSS 掉落物</option>
                  {manualDropCandidates.map((id) => (
                    <option key={id} value={id}>
                      {resourceById.get(id)?.name ?? id}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="button button-quiet"
                disabled={!manualDropId}
                onClick={addManualDrop}
              >
                <Icon name="plus" size={15} /> 添加掉落行
              </button>
            </div>
          )}
          <div className="boss-form-actions">
            <button className="button button-primary button-large" type="submit" disabled={busy}>
              <Icon name="save" size={17} /> {busy ? '正在保存…' : editingBossId ? '保存 BOSS 修正' : '保存 BOSS 记录为待确认'}
            </button>
            {editingBossId && (
              <button type="button" className="button button-quiet" onClick={cancelRecordEdit} disabled={busy}>
                取消修正
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="boss-records">
        <div className="section-heading">
          <div>
            <div className="eyebrow">BOSS HISTORY</div>
            <h2>BOSS 通行记录</h2>
          </div>
          <span>{records.length} 条记录</span>
        </div>
        {records.length === 0 ? (
          <div className="empty-inline">还没有 BOSS 记录。先在上面保存一条待确认记录。</div>
        ) : (
          <div className="boss-record-list">
            {records.map((record) => (
              <article className="card boss-record-card" key={record.id}>
                <div className="boss-record-top">
                  <div>
                    <div className="heading-badges">
                      <span className="boss-mark">BOSS</span>
                      <StatusBadge status={record.status} />
                    </div>
                    <h3>{record.bossName} · {record.difficultyName}</h3>
                    <p>
                      通过 {record.clears} 次 · 门票 {record.ticketsUsed} / 默认 {record.ticketsDefault}
                      {record.ticketsManual ? '（手动修正）' : '（按通过次数自动）'}
                      {record.actualMs !== null ? ` · 用时 ${Math.floor(record.actualMs / 1000)} 秒` : ' · 用时未记录'}
                    </p>
                  </div>
                  {record.status === 'pending' && (
                    <div className="boss-record-actions">
                      <button
                        className="button button-primary"
                        onClick={() => void finalizeRecord(record.id)}
                        disabled={busyId === record.id}
                      >
                        <Icon name="check" size={17} /> 确认结算
                      </button>
                      <button
                        className="button button-quiet"
                        onClick={() => void voidRecord(record.id)}
                        disabled={busyId === record.id}
                      >
                        放弃本局
                      </button>
                    </div>
                  )}
                  {record.status === 'completed' && (
                    <div className="boss-record-actions">
                      <button
                        type="button"
                        className="button button-quiet"
                        onClick={() => beginRecordEdit(record)}
                        disabled={busyId === record.id}
                      >
                        修正
                      </button>
                      <button
                        type="button"
                        className="button button-quiet"
                        onClick={() => void deleteRecord(record)}
                        disabled={busyId === record.id}
                      >
                        删除
                      </button>
                    </div>
                  )}
                </div>
                {record.status === 'void' && (
                  <div className="void-banner">
                    <Icon name="void" size={19} />
                    <div><strong>已放弃，不参与统计</strong><p>{record.voidReason}</p></div>
                  </div>
                )}
                <div className="boss-record-meta">
                  <span>装备方案：{record.loadout?.name ?? '未记录'}</span>
                  <span>掉率加成：{formatDropRate(record.loadout?.dropRateBp ?? null)}</span>
                  {record.loadout?.panelValue !== null && record.loadout?.panelValue !== undefined && <span>面板：{record.loadout.panelValue}</span>}
                  {record.note && <span>备注：{record.note}</span>}
                </div>
                {record.loot.length > 0 && (
                  <div className="boss-loot-view">
                    {record.loot.map((line) => (
                      <span key={`${line.resourceId}-${line.variantId ?? ''}`}>
                        {line.resourceName}{line.variantLabel ? `（${line.variantLabel}）` : ''} × {line.normalizedQuantity}
                        <small>
                          {line.baseRateSource === 'unknown'
                            ? '基础掉率未知'
                            : `基础 ${formatDropRate(line.baseRateBp)}`}
                          {record.clears > 1 && ` · 有掉落 ${line.resolvedDropClears}/${record.clears} 次${line.dropClearsFallback ? '（兜底）' : ''}`}
                        </small>
                      </span>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="card boss-stats-card">
        <div className="section-heading">
          <div>
            <div className="eyebrow">BOSS ANALYTICS</div>
            <h2>BOSS 掉率统计</h2>
          </div>
          <button className="button button-quiet" onClick={() => void exportCsv()}>
            <Icon name="download" size={16} /> 导出 BOSS CSV
          </button>
        </div>
        <div className="boss-filter-grid">
          <label className="field-block">
            <span className="field-label">筛选 BOSS</span>
            <select
              aria-label="统计筛选BOSS"
              value={filters.bossId}
              onChange={(event) =>
                setFilters((current) => {
                  const bossId = event.target.value;
                  if (!bossId) return { ...current, bossId };
                  const allowed = findBoss(bossId)?.difficulties.some(
                    (item) => item.id === current.difficulty,
                  );
                  return {
                    ...current,
                    bossId,
                    difficulty: allowed ? current.difficulty : '',
                  };
                })
              }
            >
              <option value="">全部 BOSS</option>
              {BOSSES.map((boss) => <option key={boss.id} value={boss.id}>{boss.name}</option>)}
            </select>
          </label>
          <label className="field-block">
            <span className="field-label">筛选难度</span>
            <select
              aria-label="统计筛选难度"
              value={filters.difficulty}
              onChange={(event) => setFilters((c) => ({ ...c, difficulty: event.target.value as BossFilters['difficulty'] }))}
            >
              <option value="">全部难度</option>
              {filterDifficultyOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="field-block">
            <span className="field-label">掉率口径</span>
            <select
              aria-label="BOSS掉率口径"
              value={filters.rateMode}
              onChange={(event) => setFilters((c) => ({ ...c, rateMode: event.target.value as BossRateMode }))}
            >
              <option value="at_least_one">按局至少 1 件</option>
              <option value="expected_quantity">按总件数期望</option>
            </select>
          </label>
          <label className="field-block">
            <span className="field-label">开始日期</span>
            <input aria-label="BOSS统计开始日期" type="date" value={filters.from} onChange={(event) => setFilters((c) => ({ ...c, from: event.target.value }))} />
          </label>
          <label className="field-block">
            <span className="field-label">结束日期</span>
            <input aria-label="BOSS统计结束日期" type="date" value={filters.to} onChange={(event) => setFilters((c) => ({ ...c, to: event.target.value }))} />
          </label>
        </div>
        {stats && (
          <>
            <div className="boss-summary-grid">
              <div><span>全局记录</span><strong>{stats.global.recordCount}</strong></div>
              <div><span>通过次数</span><strong>{stats.global.clears}</strong></div>
              <div><span>金票消耗</span><strong>{stats.global.goldTickets}</strong></div>
              <div><span>银票消耗</span><strong>{stats.global.silverTickets}</strong></div>
              <div><span>已记录获得</span><strong>{stats.global.totalQuantity}</strong></div>
              <div><span>平均门票 / 通过</span><strong>{formatNumber(stats.global.avgTicketsPerClear)}</strong></div>
              <div><span>平均产出 / 通过</span><strong>{formatNumber(stats.global.avgQuantityPerClear)}</strong></div>
            </div>
            <h3 className="stats-subheading">按 BOSS + 难度</h3>
            {stats.difficultyGroups.length === 0 ? (
              <div className="empty-inline">当前筛选还没有已确认的 BOSS 记录。</div>
            ) : (
              stats.difficultyGroups.map((bucket) => (
                <details className="boss-stat-group" key={bucket.key} open>
                  <summary>
                    <strong>{bucket.bossName} · {bucket.difficultyName}</strong>
                    <span>
                      {bucket.clears} 次通过 · 金票 {bucket.goldTickets} · 银票 {bucket.silverTickets} ·
                      获得 {bucket.totalQuantity}
                    </span>
                  </summary>
                  <BossDropStatsTable bucket={bucket} rateMode={stats.rateMode} />
                </details>
              ))
            )}
            <h3 className="stats-subheading">按 BOSS 汇总</h3>
            <div className="table-scroll">
              <table className="data-table boss-boss-table">
                <thead><tr><th>BOSS</th><th>记录</th><th>通过</th><th>金票</th><th>银票</th><th>获得</th><th>平均门票/通过</th><th>平均产出/通过</th></tr></thead>
                <tbody>
                  {stats.bossGroups.map((bucket) => (
                    <tr key={bucket.key}>
                      <td>{bucket.bossName}</td>
                      <td>{bucket.recordCount}</td><td>{bucket.clears}</td>
                      <td>{bucket.goldTickets}</td><td>{bucket.silverTickets}</td>
                      <td>{bucket.totalQuantity}</td>
                      <td>{formatNumber(bucket.avgTicketsPerClear)}</td>
                      <td>{formatNumber(bucket.avgQuantityPerClear)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="stats-footnote">
              <Icon name="info" size={16} />
              <span>
                至少 1 件概率 = 有掉落通关次数 ÷ 有记录该物品的通过次数；
                每局期望 = 总件数 ÷ 有记录该物品的通过次数。未填写有掉落次数时用 min(总件数, 通过次数) 兜底并标记；
                未确认和已放弃不计。预设折算已套用该局装备方案快照的掉率加成并封顶 100%，实际掉率优先于理论估算。
                独立权重折扣仅作理论上限参考。
              </span>
            </p>
          </>
        )}
      </section>
    </div>
  );
}

function BossDropStatsTable({
  bucket,
  rateMode,
}: {
  bucket: BossStatsBucket;
  rateMode: BossRateMode;
}) {
  return (
    <div className="table-scroll">
      <table className="data-table boss-drop-stats-table">
        <thead>
          <tr>
            <th>掉落物</th><th>获得件数</th><th>实测至少1件</th><th>实测每局期望</th>
            <th>预设折算至少1件</th><th>预设折算期望</th><th>预设折算单次掉率</th>
            <th>优先参考</th>
          </tr>
        </thead>
        <tbody>
          {bucket.drops.map((drop) => {
            const useActual =
              rateMode === 'at_least_one'
                ? drop.actualAtLeastOneRate !== null
                : drop.actualExpectedQuantity !== null;
            return (
              <tr key={drop.resourceId}>
                <td>{drop.resourceName}</td>
                <td>{drop.quantity}</td>
                <td>
                  {formatRate(drop.actualAtLeastOneRate)}
                  {drop.actualAtLeastOneFallback && <small className="muted-tag">兜底</small>}
                </td>
                <td>{formatNumber(drop.actualExpectedQuantity, 4)}</td>
                <td>{formatRate(drop.presetAtLeastOneRate)}</td>
                <td>{formatNumber(drop.presetExpectedQuantity, 4)}</td>
                <td>{drop.presetQuotedRateBp === null ? '—' : `${formatNumber(drop.presetQuotedRateBp / 100, 2)}%`}</td>
                <td>
                  {useActual
                    ? '历史实际'
                    : drop.presetAtLeastOneRate !== null || drop.presetExpectedQuantity !== null
                      ? '理论估算'
                      : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
