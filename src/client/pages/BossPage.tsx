import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BOSSES,
  BOSS_CHAOTIC_BOX_CHOICES,
  BOSS_CHAOTIC_BOX_RESOURCE_ID,
  BOSS_DIFFICULTY_LABELS,
  BOSS_DROP_RESOURCE_IDS,
  BOSS_DROP_NOTES,
  BOSS_GIANT_MASS_RESOURCE_ID,
  BOSS_QCOIN_VARIANT_ID,
  bossDefaultDrops,
  findBoss,
  type BossChaoticBoxChoice,
  type BossDifficulty,
  type BossDropLineInput,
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
  localDayAfterIso,
  localDayStartIso,
  normalizeCountInput,
  parseCountInput,
} from '../utils.ts';

interface BossFilters {
  bossId: string;
  difficulty: '' | BossDifficulty;
  from: string;
  to: string;
}

interface DropDraft {
  quantity: string;
}

function formatNumber(value: number | null, digits = 2): string {
  if (value === null) return '—';
  return value.toLocaleString('zh-CN', { maximumFractionDigits: digits });
}

/** 可按住连续调整的 ±1 按钮；键盘激活仍按单击处理。 */
function StepButton({
  label,
  onStep,
}: {
  label: string;
  onStep: () => void;
}) {
  const timers = useRef<{ hold: number | null; repeat: number | null }>({
    hold: null,
    repeat: null,
  });
  const stop = useCallback(() => {
    if (timers.current.hold !== null) {
      window.clearTimeout(timers.current.hold);
      timers.current.hold = null;
    }
    if (timers.current.repeat !== null) {
      window.clearInterval(timers.current.repeat);
      timers.current.repeat = null;
    }
  }, []);
  useEffect(() => stop, [stop]);

  function begin(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    stop();
    onStep();
    timers.current.hold = window.setTimeout(() => {
      timers.current.hold = null;
      timers.current.repeat = window.setInterval(onStep, 85);
    }, 420);
  }

  return (
    <button
      type="button"
      className="boss-step-button"
      aria-label={label}
      title={`${label}（可长按连续调整）`}
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onBlur={stop}
      onClick={(event) => {
        if (event.detail === 0) onStep();
      }}
    >
      {label.includes('减') ? '−' : '+'}
    </button>
  );
}

function buildBossQuery(filters: BossFilters): string {
  const query = new URLSearchParams();
  if (filters.bossId) query.set('bossId', filters.bossId);
  if (filters.difficulty) query.set('difficulty', filters.difficulty);
  if (filters.from) query.set('from', localDayStartIso(filters.from));
  if (filters.to) query.set('to', localDayAfterIso(filters.to));
  return query.toString();
}

function defaultPoolIds(bossId: string, difficulty: string): string[] {
  return bossDefaultDrops(bossId, difficulty).map((drop) => drop.resourceId);
}

function draftPool(ids: string[], quantities: Record<string, number> = {}): Record<string, DropDraft> {
  const next: Record<string, DropDraft> = {};
  for (const id of ids) {
    next[id] = { quantity: quantities[id] === undefined ? '' : String(quantities[id]) };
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
  const [drops, setDrops] = useState<Record<string, DropDraft>>(() =>
    draftPool(defaultPoolIds(BOSSES[0]!.id, BOSSES[0]!.difficulties[0]!.id)),
  );
  const [poolIds, setPoolIds] = useState<string[]>(() =>
    defaultPoolIds(BOSSES[0]!.id, BOSSES[0]!.difficulties[0]!.id),
  );
  const [boxChoices, setBoxChoices] = useState<Record<string, number>>({});
  const [manualDropId, setManualDropId] = useState('');
  const [dismantleInput, setDismantleInput] = useState('');
  const [editingBossId, setEditingBossId] = useState<string | null>(null);
  const [filters, setFilters] = useState<BossFilters>({
    bossId: '',
    difficulty: '',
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
    () => poolIds.filter((id) => !hidden.has(id) && resourceById.has(id)),
    [poolIds, hidden, resourceById],
  );
  const manualDropCandidates = useMemo(
    () =>
      BOSS_DROP_RESOURCE_IDS.filter(
        (id) => !poolIds.includes(id) && !hidden.has(id) && resourceById.has(id),
      ),
    [poolIds, hidden, resourceById],
  );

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

  function resetPoolFor(bossId: string, difficulty: string) {
    const ids = defaultPoolIds(bossId, difficulty);
    setPoolIds(ids);
    setDrops(draftPool(ids));
    setBoxChoices({});
    setManualDropId('');
    setDismantleInput('');
  }

  function changeBoss(bossId: string) {
    const boss = findBoss(bossId) ?? BOSSES[0]!;
    const nextDifficulty = boss.difficulties[0]!.id;
    setForm((current) => ({
      ...current,
      bossId: boss.id,
      difficulty: nextDifficulty,
    }));
    resetPoolFor(boss.id, nextDifficulty);
  }

  function changeDifficulty(difficulty: BossDifficulty) {
    setForm((current) => ({ ...current, difficulty }));
    resetPoolFor(form.bossId, difficulty);
  }

  function adjustClears(delta: number) {
    setForm((current) => {
      const parsed = Number(current.clears);
      const base = Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
      return {
        ...current,
        clears: String(Math.min(100_000, Math.max(0, base + delta))),
      };
    });
  }

  function beginRecordEdit(record: BossRecordView) {
    if (
      record.loot.some(
        (line) => hidden.has(line.resourceId) || !resourceById.has(line.resourceId),
      ) ||
      (record.dismantleTotalSingleQcoin !== null &&
        (hidden.has('qcoin') || !resourceById.has('qcoin')))
    ) {
      setError('这条记录包含已隐藏或已下线的掉落物；请先到设置页显示对应物品，再修正记录。');
      return;
    }
    const quantities: Record<string, number> = {};
    for (const line of record.loot) {
      quantities[line.resourceId] = line.quantity;
    }
    const nextPool = record.dropPool.filter((id) => resourceById.has(id));
    for (const line of record.loot) {
      if (resourceById.has(line.resourceId) && !nextPool.includes(line.resourceId)) {
        nextPool.push(line.resourceId);
      }
    }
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
    setPoolIds(nextPool);
    setDrops(draftPool(nextPool, quantities));
    setBoxChoices(
      Object.fromEntries(
        record.chaoticBoxChoices.map((choice) => [choice.resourceId, choice.quantity]),
      ),
    );
    setDismantleInput(
      record.dismantleTotalSingleQcoin === null
        ? ''
        : String(record.dismantleTotalSingleQcoin),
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
    resetPoolFor(form.bossId, selectedDifficulty.id);
    setError(null);
  }

  function setDropQuantity(id: string, value: string) {
    setDrops((current) => ({
      ...current,
      [id]: { quantity: value.replace(/\D/g, '') },
    }));
    if (
      id === BOSS_CHAOTIC_BOX_RESOURCE_ID &&
      (value.trim() === '' || value === '0')
    ) {
      setBoxChoices({});
    }
  }

  function addManualDrop() {
    if (!manualDropId || poolIds.includes(manualDropId)) return;
    setPoolIds((current) => [...current, manualDropId]);
    setDrops((current) => ({
      ...current,
      [manualDropId]: { quantity: '' },
    }));
    setManualDropId('');
  }

  function removeDropFromPool(id: string) {
    setPoolIds((current) => current.filter((item) => item !== id));
    setDrops((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    if (id === BOSS_CHAOTIC_BOX_RESOURCE_ID) setBoxChoices({});
  }

  function adjustBoxChoice(resourceId: string, delta: number) {
    const boxQuantity = Number(drops[BOSS_CHAOTIC_BOX_RESOURCE_ID]?.quantity || 0);
    const allocated = BOSS_CHAOTIC_BOX_CHOICES.reduce(
      (sum, choice) => sum + (boxChoices[choice.resourceId] ?? 0),
      0,
    );
    setBoxChoices((current) => {
      const value = (current[resourceId] ?? 0) + delta;
      if (value < 0 || (delta > 0 && allocated >= boxQuantity)) return current;
      return { ...current, [resourceId]: value };
    });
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
      };
      if (draft.quantity.trim() === '') continue;
      const quantity = parseCountInput(draft.quantity);
      if (quantity === null) {
        setError('BOSS 掉落数量必须是非负整数。');
        return;
      }
      const isQcoinRow = id === 'qcoin';
      entries.push({
        resourceId: id,
        variantId: isQcoinRow ? BOSS_QCOIN_VARIANT_ID : null,
        quantity,
      });
    }
    const chaoticBoxQuantity =
      entries.find((entry) => entry.resourceId === BOSS_CHAOTIC_BOX_RESOURCE_ID)
        ?.quantity ?? 0;
    const chaoticBoxChoices: BossChaoticBoxChoice[] = BOSS_CHAOTIC_BOX_CHOICES
      .map((choice) => ({
        resourceId: choice.resourceId,
        quantity: boxChoices[choice.resourceId] ?? 0,
      }))
      .filter((choice) => choice.quantity > 0);
    const allocatedBoxes = chaoticBoxChoices.reduce(
      (sum, choice) => sum + choice.quantity,
      0,
    );
    if (allocatedBoxes !== chaoticBoxQuantity) {
      setError(
        chaoticBoxQuantity === 0
          ? '已填写混沌漆黑饰品箱的自选结果，请同时填写箱数。'
          : `已记录 ${chaoticBoxQuantity} 个混沌漆黑饰品箱，请手动完成 ${chaoticBoxQuantity} 次自选（当前 ${allocatedBoxes} 次）。`,
      );
      return;
    }
    let dismantleTotal: number | null = null;
    if (!hidden.has('qcoin') && dismantleInput.trim() !== '') {
      dismantleTotal = parseCountInput(dismantleInput);
      if (dismantleTotal === null) {
        setError('分解后单颗 Q币总数必须是非负整数。');
        return;
      }
      const directSingle = entries
        .filter(
          (entry) =>
            entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-1',
        )
        .reduce((sum, entry) => sum + entry.quantity, 0);
      if (dismantleTotal < directSingle) {
        setError(
          `分解后单颗 Q币总数不能小于本局掉落的单颗 Q币数量（${directSingle}）。`,
        );
        return;
      }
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
        dropPool: poolIds,
        chaoticBoxChoices,
        dismantleTotalSingleQcoin: dismantleTotal,
      };
      if (editingBossId) {
        const updated = await api<BossRecordView>(`/api/boss/${editingBossId}`, {
          method: 'PATCH',
          body: payload,
        });
        setRecords((current) =>
          current.map((record) => (record.id === updated.id ? updated : record)),
        );
        setStatsReload((value) => value + 1);
        window.dispatchEvent(new Event('quanah-craze:boss-change'));
        toast(
          updated.status === 'pending'
            ? '待确认的 BOSS 记录已更新，确认结算后才会写入统计与现有资源。'
            : 'BOSS 记录已修正；掉落、门票、统计与消耗详情已按差额更新。',
        );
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
      resetPoolFor(form.bossId, selectedDifficulty.id);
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
            记录 BOSS 与难度、通过次数、门票、可选实际用时和实际掉落。每条记录只展示自己的掉落池，
            留空 = 未记录，0 = 明确没有；确认结算才写入统计与现有资源。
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
                onChange={(event) =>
                  changeDifficulty(event.target.value as BossDifficulty)
                }
              >
                {selectedBoss.difficulties.map((difficulty) => (
                  <option key={difficulty.id} value={difficulty.id}>
                    {difficulty.name}（{difficulty.ticketsPerClear} {difficulty.ticketResourceId === 'gold-ticket' ? '金票' : '银票'}/次）
                  </option>
                ))}
              </select>
            </label>
            <div className="field-block boss-clears-field">
              <label className="field-label" htmlFor="boss-clears">
                通过次数
              </label>
              <div className="boss-clears-stepper">
                <StepButton label="通行次数减1" onStep={() => adjustClears(-1)} />
                <input
                  id="boss-clears"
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
                <StepButton label="通行次数加1" onStep={() => adjustClears(1)} />
              </div>
            </div>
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
                    {loadout.name}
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
          <div className="boss-drop-head">
            <h3>掉落记录</h3>
            <span>当前掉落池 {poolIds.length} 项 · 只记录实际掉落；留空 = 未记录，0 = 明确没有</span>
          </div>
          <div className="boss-drop-list">
            {visibleDropIds.map((resourceId) => {
              const resource = resourceById.get(resourceId)!;
              const isQcoinRow = resourceId === 'qcoin';
              const isChaoticBox = resourceId === BOSS_CHAOTIC_BOX_RESOURCE_ID;
              const isGiantMass = resourceId === BOSS_GIANT_MASS_RESOURCE_ID;
              const displayName = isQcoinRow ? 'Q币 ×10' : resource.name;
              const draft = drops[resourceId] ?? { quantity: '' };
              const boxQuantity = Number(draft.quantity || 0);
              const allocatedBoxes = BOSS_CHAOTIC_BOX_CHOICES.reduce(
                (sum, choice) => sum + (boxChoices[choice.resourceId] ?? 0),
                0,
              );
              return (
                <div className="boss-drop-row" key={resourceId}>
                  <div className="boss-drop-name">
                    <ResourceIcon resource={resource} size={34} />
                    <div>
                      <strong>{displayName}</strong>
                      <small>
                        {isQcoinRow
                          ? '每枚折合 10 Q币，并入 Q币合计'
                          : isChaoticBox
                            ? '每次开箱由玩家手动自选 7 项之一'
                            : isGiantMass
                              ? '使用后获得 Quanah Crystal ×100'
                          : '仅按实际掉落计入统计'}
                      </small>
                    </div>
                  </div>
                  <label className="field-block">
                    <span className="field-label">数量</span>
                    <input
                      aria-label={`BOSS掉落 ${displayName} 数量`}
                      inputMode="numeric"
                      placeholder="未记录"
                      value={draft.quantity}
                      onChange={(event) => setDropQuantity(resourceId, event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="text-action subtle boss-drop-remove"
                    title="从本条记录的掉落池移除"
                    onClick={() => removeDropFromPool(resourceId)}
                  >
                    从本池移除
                  </button>
                  <small className="boss-drop-formula">
                    {isQcoinRow
                      ? 'Q币按 ×10 面额折算，并入 Q币合计；实际掉落总数 ÷ 实际通过次数。'
                      : BOSS_DROP_NOTES[resourceId] ??
                        '统计展示实际掉落总数与实际通过次数，并计算单次平均实际掉落。'}
                  </small>
                  {isChaoticBox && boxQuantity > 0 && (
                    <div className="boss-box-chooser">
                      <div className="boss-box-chooser-head">
                        <strong>混沌漆黑饰品箱 · 开箱自选</strong>
                        <span className={allocatedBoxes === boxQuantity ? 'is-complete' : undefined}>
                          已选 {allocatedBoxes} / {boxQuantity}
                        </span>
                      </div>
                      <div className="boss-box-choice-grid">
                        {BOSS_CHAOTIC_BOX_CHOICES.map((choice) => {
                          const count = boxChoices[choice.resourceId] ?? 0;
                          return (
                            <div className="boss-box-choice" key={choice.resourceId}>
                              <span>{choice.label}</span>
                              <div className="boss-box-stepper">
                                <button
                                  type="button"
                                  aria-label={`自选 ${choice.label} 减少`}
                                  disabled={count <= 0}
                                  onClick={() => adjustBoxChoice(choice.resourceId, -1)}
                                >
                                  −
                                </button>
                                <b>{count}</b>
                                <button
                                  type="button"
                                  aria-label={`自选 ${choice.label} 增加`}
                                  disabled={allocatedBoxes >= boxQuantity}
                                  onClick={() => adjustBoxChoice(choice.resourceId, 1)}
                                >
                                  +1
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <small>
                        不是系统随机分配。每记录 1 个箱子必须手动选择 1 件；确认结算后对应物品数量 +1。
                      </small>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="boss-manual-drop">
            <label className="field-block">
              <span className="field-label">继续增加掉落物 / 记录项</span>
              <select
                aria-label="手动添加掉落物"
                value={manualDropId}
                disabled={manualDropCandidates.length === 0}
                onChange={(event) => setManualDropId(event.target.value)}
              >
                <option value="">
                  {manualDropCandidates.length === 0
                    ? '所有可用掉落物都已在当前掉落池中'
                    : '选择要加入当前掉落池的物品'}
                </option>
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
              <Icon name="plus" size={15} /> 增加
            </button>
          </div>
          {!hidden.has('qcoin') && (
            <div className="boss-dismantle-entry">
              <div>
                <h3>分解获得 Q币</h3>
                <p>
                  与刷怪、爬塔同口径：填“分解后单颗 Q币总数”，再减去本局直接掉落的单颗 Q币。
                  Q币 ×10 不参与减法，但仍计入 Q币合计。
                </p>
              </div>
              <label className="field-block">
                <span className="field-label">分解后单颗 Q币总数 <small>可选</small></span>
                <input
                  aria-label="BOSS分解后单颗Q币总数"
                  inputMode="numeric"
                  placeholder="未记录"
                  value={dismantleInput}
                  onChange={(event) => setDismantleInput(normalizeCountInput(event.target.value))}
                />
              </label>
              <small>
                确认结算时才把分解所得加入现有资源的单颗 Q币，并计入 BOSS 统计的 Q币合计；
                修正和删除时按差值回滚。
              </small>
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
                      <button
                        type="button"
                        className="button button-quiet"
                        onClick={() => beginRecordEdit(record)}
                        disabled={busyId === record.id}
                      >
                        修正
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
                  <span>掉落池：{record.dropPool.length} 项</span>
                  {record.loadout?.panelValue !== null && record.loadout?.panelValue !== undefined && <span>面板：{record.loadout.panelValue}</span>}
                  {record.chaoticBoxChoices.length > 0 && (
                    <span>
                      混沌漆黑饰品箱自选：
                      {record.chaoticBoxChoices
                        .map(
                          (choice) =>
                            `${resourceById.get(choice.resourceId)?.name ?? choice.resourceId} +${choice.quantity}`,
                        )
                        .join('、')}
                    </span>
                  )}
                  {record.dismantleTotalSingleQcoin !== null && (
                    <span>
                      分解后单颗 Q币：{record.dismantleTotalSingleQcoin.toLocaleString('zh-CN')}
                      {' · '}分解所得：{(record.dismantledQcoin ?? 0).toLocaleString('zh-CN')}
                    </span>
                  )}
                  {record.note && <span>备注：{record.note}</span>}
                </div>
                {record.loot.length > 0 && (
                  <div className="boss-loot-view">
                    {record.loot.map((line) => (
                      <span key={`${line.resourceId}-${line.variantId ?? ''}`}>
                        {line.resourceId === 'qcoin'
                          ? `Q币 ${line.variantLabel ?? '单颗'} × ${line.quantity}（折合 ${line.normalizedQuantity} Q币）`
                          : `${line.resourceName}${line.variantLabel ? `（${line.variantLabel}）` : ''} × ${line.normalizedQuantity}`}
                        <small>
                          {line.resourceId === 'qcoin'
                            ? '并入 Q币合计'
                            : '实际掉落'}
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
            <h2>BOSS 实际掉落统计</h2>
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
                  <BossDropStatsTable bucket={bucket} />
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
                统一按实际口径：实际掉落总数（多规格按面额合并）÷ 实际通过次数 = 单次平均实际掉落。
                只展示当前 BOSS / 难度掉落池内配置的物品；池内累计掉落为 0 也照常显示。
                通过次数只统计已确认记录；待确认与已放弃不计。通过次数为 0 时显示“—/暂无法计算”。
                索尔艾尔达碎片已从全部 BOSS 掉落池与展示中移除。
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
}: {
  bucket: BossStatsBucket;
}) {
  return (
    <div className="table-scroll">
      <table className="data-table boss-drop-stats-table">
        <thead>
          <tr>
            <th>掉落物</th>
            <th>实际掉落总数</th>
            <th>实际通过次数</th>
            <th>单次平均实际掉落（总数 ÷ 通过次数）</th>
          </tr>
        </thead>
        <tbody>
          {bucket.drops.map((drop) => (
            <tr key={drop.resourceId}>
              <td>{drop.resourceName}</td>
              <td>{drop.quantity.toLocaleString('zh-CN')}</td>
              <td>{drop.clears}</td>
              <td>
                {drop.avgPerClear === null
                  ? '— 暂无法计算'
                  : formatNumber(drop.avgPerClear, 4)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
