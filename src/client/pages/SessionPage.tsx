import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  MAX_FLOOR,
  MAX_RATE_DECIMALS,
  effectiveSeconds,
  flooredRate,
  formatClock,
  formatDuration,
  wholeSeconds,
} from '../../shared/domain.ts';
import type {
  CatalogResponse,
  CorrectionInput,
  SessionView,
} from '../../shared/types.ts';
import { LootEditor } from '../components/LootEditor.tsx';
import {
  BattleAnalysisImport,
  type BattleAnalysisSuggestion,
} from '../components/BattleAnalysisImport.tsx';
import {
  BackpackImport,
  type BackpackRecognizedItem,
} from '../components/BackpackImport.tsx';
import { api, errorMessage } from '../api.ts';
import { navigate } from '../App.tsx';
import { Icon } from '../icons.tsx';
import {
  formFromSession,
  buildLootEntries,
  lootKey,
  resourcesForSession,
  formatQuantity,
  type LootFormValues,
} from '../loot.ts';
import {
  ActivityMark,
  ErrorBlock,
  LoadingBlock,
  StatusBadge,
  useToast,
} from '../ui.tsx';
import {
  formatDateTime,
  formatDropRate,
  formatPanelValue,
  formatShortDateTime,
  formatTimeOnly,
  normalizeCountInput,
  parseCountInput,
  sessionTitle,
} from '../utils.ts';

interface Props {
  id: string;
  catalog: CatalogResponse;
  refreshCatalog: () => Promise<CatalogResponse>;
}

function parseOptionalCount(
  text: string,
): { valid: true; value: number | null } | { valid: false } {
  if (text.trim() === '') return { valid: true, value: null };
  const value = parseCountInput(text);
  return value === null ? { valid: false } : { valid: true, value };
}

const SOL_ERDA_RESOURCE_ID = 'sol-erda-fragment';
const SOL_ERDA_EXCLUDED_IDS = [SOL_ERDA_RESOURCE_ID];

type SolErdaParse =
  | { ok: true; start: number | null; end: number | null; decreased: boolean }
  | { ok: false; error: string };

function parseSolErdaInputs(startText: string, endText: string): SolErdaParse {
  const a = startText.trim();
  const b = endText.trim();
  if (a === '' && b === '') return { ok: true, start: null, end: null, decreased: false };
  if (a === '' || b === '') {
    return {
      ok: false,
      error: '索尔艾尔达碎片差值需要同时填写开始前数量和结束后数量；不记录可两栏都留空。',
    };
  }
  const start = parseCountInput(a);
  const end = parseCountInput(b);
  if (start === null || end === null) {
    return { ok: false, error: '索尔艾尔达碎片的开始前数量与结束后数量都必须是非负整数。' };
  }
  return { ok: true, start, end, decreased: end < start };
}

function TowerStairs({
  endFloor,
  compact = false,
}: {
  endFloor: number | null;
  compact?: boolean;
}) {
  const level =
    endFloor === null
      ? 0
      : Math.min(5, Math.max(1, Math.ceil(endFloor / 30)));
  return (
    <div className={`tower-stairs${compact ? ' is-compact' : ''}`} aria-hidden="true">
      <div className="tower-stairs-steps">
        {[1, 2, 3, 4, 5].map((step) => (
          <span key={step} className={step <= level ? 'is-lit' : undefined}>
            <i style={{ height: `${8 + step * 4}px` }} />
          </span>
        ))}
      </div>
      <div className="tower-stairs-caption">
        <span>1 层</span>
        <strong>{endFloor !== null ? `结束层 ${endFloor}` : '等待结束层'}</strong>
        <span>150 层</span>
      </div>
    </div>
  );
}

export function SessionPage({ id, catalog, refreshCatalog }: Props) {
  const toast = useToast();
  const [session, setSession] = useState<SessionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [values, setValues] = useState<LootFormValues>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [stepInput, setStepInput] = useState('');
  const [decimalsInput, setDecimalsInput] = useState('2');
  const [editing, setEditing] = useState(false);
  const [correctionReason, setCorrectionReason] = useState('');
  const [editSceneId, setEditSceneId] = useState('');
  const [editModeId, setEditModeId] = useState('');
  const [editFloorEnd, setEditFloorEnd] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editDurationMinutes, setEditDurationMinutes] = useState('0');
  const [editDurationSeconds, setEditDurationSeconds] = useState('0');
  const [killsInput, setKillsInput] = useState('');
  const [dismantleInput, setDismantleInput] = useState('');
  const [solErdaStartInput, setSolErdaStartInput] = useState('');
  const [solErdaEndInput, setSolErdaEndInput] = useState('');

  const resetFromSession = useCallback(
    (data: SessionView, resetLoot = true) => {
      if (resetLoot) {
        setValues(formFromSession(data));
        setDirty(false);
      }
      setStepInput(String(data.roundingStepSeconds));
      setDecimalsInput(String(data.rateDecimals));
      setEditSceneId(data.sceneId ?? '');
      setEditModeId(data.modeId ?? '');
      setEditFloorEnd(data.floorEnd?.toString() ?? '');
      setEditNote(data.note);
      const durationFromClock =
        data.activity === 'tower' && data.actualMs === null && data.endedAt
          ? Date.parse(data.endedAt) - Date.parse(data.startedAt)
          : null;
      const rawDuration = data.actualMs ?? durationFromClock;
      if (rawDuration === null) {
        setEditDurationMinutes('');
        setEditDurationSeconds('');
      } else {
        const durationSeconds = Math.floor(Math.max(0, rawDuration) / 1000);
        setEditDurationMinutes(String(Math.floor(durationSeconds / 60)));
        setEditDurationSeconds(String(durationSeconds % 60));
      }
      setKillsInput(data.monsterKills?.toString() ?? '');
      setDismantleInput(data.dismantleTotalSingleQcoin?.toString() ?? '');
      setSolErdaStartInput(data.solErdaStart?.toString() ?? '');
      setSolErdaEndInput(data.solErdaEnd?.toString() ?? '');
    },
    [],
  );

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const data = await api<SessionView>(`/api/sessions/${id}`, { signal });
        setSession(data);
        resetFromSession(data);
        setLoadError(null);
        setLoading(false);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setLoadError(errorMessage(error));
        setLoading(false);
      }
    },
    [id, resetFromSession],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setSession(null);
    setEditing(false);
    void load(controller.signal);
    return () => controller.abort();
  }, [id, load]);

  const status = session?.status;
  const running = status === 'running';
  useEffect(() => {
    if (!running) return;
    const tick = window.setInterval(() => setNowTick(Date.now()), 250);
    const poll = window.setInterval(() => {
      api<SessionView>(`/api/sessions/${id}`)
        .then((data) => {
          setSession(data);
        })
        .catch(() => undefined);
    }, 1000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
  }, [running, id]);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

  const elapsedMs = useMemo(() => {
    if (!session) return 0;
    if (session.status === 'running') {
      const start = Date.parse(session.startedAt);
      return Math.max(0, nowTick - start);
    }
    return session.actualMs ?? 0;
  }, [session, nowTick]);
  const elapsedSeconds = wholeSeconds(elapsedMs);
  const savedEffective =
    session?.status === 'completed'
      ? (session.effectiveSeconds ?? 0)
      : session?.actualMs !== null && session?.actualMs !== undefined
        ? effectiveSeconds(session.actualMs, session.roundingStepSeconds)
        : 0;

  const rateRows = useMemo(() => {
    if (!session) return [];
    const totals = new Map<string, number>();
    for (const line of session.loot) {
      totals.set(
        line.resourceId,
        (totals.get(line.resourceId) ?? 0) + line.normalizedQuantity,
      );
    }
    if (session.dismantledQcoin !== null && session.dismantledQcoin > 0) {
      totals.set('qcoin', (totals.get('qcoin') ?? 0) + session.dismantledQcoin);
    }
    const resourceMap = new Map(
      catalog.resources.map((resource) => [resource.id, resource]),
    );
    const hidden = new Set(catalog.settings.hiddenResourceIds);
    return [...totals.entries()]
      .filter(
        ([resourceId]) =>
          resourceMap.has(resourceId) && !hidden.has(resourceId),
      )
      .map(([resourceId, quantity]) => ({
        resourceId,
        name:
          resourceId === 'qcoin' && (session.dismantledQcoin ?? 0) > 0
            ? 'Q币（含分解）'
            : resourceMap.get(resourceId)?.name ?? resourceId,
        quantity,
        rate:
          savedEffective > 0
            ? flooredRate(quantity, savedEffective, session.rateDecimals)
            : null,
      }))
      .sort(
        (a, b) =>
          (resourceMap.get(a.resourceId)?.sortOrder ?? 0) -
          (resourceMap.get(b.resourceId)?.sortOrder ?? 0),
      );
  }, [session, catalog.resources, catalog.settings.hiddenResourceIds, savedEffective]);

  const removedLoot = useMemo(() => {
    if (!session) return [];
    const currentIds = new Set(catalog.resources.map((resource) => resource.id));
    return session.loot.filter((line) => !currentIds.has(line.resourceId));
  }, [session, catalog.resources]);

  const editable = running || status === 'pending' || (status === 'completed' && editing);
  const solErdaDeltaMode =
    session?.activity === 'hunt' &&
    (session.solErdaStart !== null ||
      session.solErdaEnd !== null ||
      solErdaStartInput.trim() !== '' ||
      solErdaEndInput.trim() !== '');
  const backpackAllowedIds = useMemo(() => {
    if (!session) return [];
    const hiddenIds = new Set(catalog.settings.hiddenResourceIds);
    return resourcesForSession(session, catalog)
      .filter(
        (resource) =>
          !hiddenIds.has(resource.id) &&
          !(solErdaDeltaMode && resource.id === SOL_ERDA_RESOURCE_ID),
      )
      .map((resource) => resource.id);
  }, [session, catalog, solErdaDeltaMode]);
  const policyStep = Number(stepInput);
  const policyDecimals = Number(decimalsInput);
  const policyChanged =
    session !== null &&
    (policyStep !== session.roundingStepSeconds ||
      policyDecimals !== session.rateDecimals);
  async function saveLoot() {
    if (!session) return;
    setActionError(null);
    const hiddenIds = new Set(catalog.settings.hiddenResourceIds);
    const solErdaActive =
      session.activity === 'hunt' &&
      (solErdaStartInput.trim() !== '' || solErdaEndInput.trim() !== '');
    let solErda: { start: number | null; end: number | null; clampZero: boolean } = {
      start: null,
      end: null,
      clampZero: false,
    };
    if (session.activity === 'hunt') {
      const parsed = parseSolErdaInputs(solErdaStartInput, solErdaEndInput);
      if (!parsed.ok) {
        setActionError(parsed.error);
        return;
      }
      if (parsed.decreased) {
        if (
          !window.confirm(
            `索尔艾尔达碎片结束数量（${parsed.end}）小于开始数量（${parsed.start}），可能中途使用过。默认不写入负数获取；按 0 处理并继续吗？`,
          )
        ) {
          setActionError('请修正结束数量，或确认按 0 处理后再保存。');
          return;
        }
      }
      solErda = {
        start: parsed.start,
        end: parsed.end,
        clampZero: parsed.decreased,
      };
    }
    const resources = resourcesForSession(session, catalog).filter(
      (resource) =>
        !hiddenIds.has(resource.id) &&
        !(solErdaActive && resource.id === SOL_ERDA_RESOURCE_ID),
    );
    const built = buildLootEntries(values, resources);
    if ('error' in built) {
      setActionError(built.error);
      return;
    }
    let monsterKills: number | null | undefined;
    if (session.activity === 'hunt') {
      const kills = parseOptionalCount(killsInput);
      if (!kills.valid) {
        setActionError('击杀数量必须是非负整数，不填表示未记录。');
        return;
      }
      monsterKills = kills.value;
    }
    let dismantleValue: number | null = null;
    if (!hiddenIds.has('qcoin')) {
      const dismantle = parseOptionalCount(dismantleInput);
      if (!dismantle.valid) {
        setActionError('分解后单颗 Q币总数必须是非负整数。');
        return;
      }
      const directSingle =
        built.entries.find(
          (entry) =>
            entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-1',
        )?.quantity ?? 0;
      if (dismantle.value !== null && dismantle.value < directSingle) {
        setActionError(
          `分解后单颗 Q币总数不能小于本局掉落的单颗 Q币数量（${directSingle}）。分解所得 = 分解后总数 − 本局单颗掉落。`,
        );
        return;
      }
      dismantleValue = dismantle.value;
    }
    setBusy(true);
    try {
      const updated = await api<SessionView>(`/api/sessions/${session.id}/loot`, {
        method: 'PUT',
        body: {
          entries: built.entries,
          ...(session.activity === 'hunt'
            ? { monsterKills }
            : {}),
          dismantleTotalSingleQcoin: dismantleValue,
          ...(session.activity === 'hunt'
            ? {
                solErdaStart: solErda.start,
                solErdaEnd: solErda.end,
                solErdaClampZero: solErda.clampZero,
              }
            : {}),
        },
      });
      setSession(updated);
      setValues(formFromSession(updated));
      setKillsInput(updated.monsterKills?.toString() ?? '');
      setDismantleInput(updated.dismantleTotalSingleQcoin?.toString() ?? '');
      setSolErdaStartInput(updated.solErdaStart?.toString() ?? '');
      setSolErdaEndInput(updated.solErdaEnd?.toString() ?? '');
      setDirty(false);
      toast('本局记录已保存。');
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function applyPolicy() {
    if (!session) return;
    setActionError(null);
    if (!Number.isInteger(policyStep) || policyStep < 1 || policyStep > 86400) {
      setActionError('用时取整单位必须是正整数秒。');
      return;
    }
    if (
      !Number.isInteger(policyDecimals) ||
      policyDecimals < 0 ||
      policyDecimals > MAX_RATE_DECIMALS
    ) {
      setActionError('均产小数位必须是 0–6。');
      return;
    }
    setBusy(true);
    try {
      const updated = await api<SessionView>(`/api/sessions/${session.id}`, {
        method: 'PATCH',
        body: {
          roundingStepSeconds: policyStep,
          rateDecimals: policyDecimals,
        },
      });
      setSession(updated);
      setStepInput(String(updated.roundingStepSeconds));
      setDecimalsInput(String(updated.rateDecimals));
      toast('本局计算口径已更新。');
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function stopTimer() {
    if (!session) return;
    if (
      !window.confirm(
        '结束这次爬塔计时？结束后计时不再增加，并需要补充本次楼层、掉落和确认。',
      )
    ) {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      const updated = await api<SessionView>(`/api/sessions/${session.id}/stop`, {
        method: 'POST',
      });
      setSession(updated);
      setStepInput(String(updated.roundingStepSeconds));
      setDecimalsInput(String(updated.rateDecimals));
      toast('计时已结束，请填写本次楼层、掉落和击杀，再确认结算。');
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function applyBattleAnalysis(suggestion: BattleAnalysisSuggestion) {
    if (!session) return;
    const hiddenIds = new Set(catalog.settings.hiddenResourceIds);
    let changed = false;
    if (session.activity === 'hunt' && suggestion.kills !== null) {
      setKillsInput(String(suggestion.kills));
      changed = true;
    }
    if (suggestion.exp !== null) {
      if (hiddenIds.has('exp')) {
        toast('经验值已在显示管理中隐藏，本次跳过经验识别建议。', 'info');
      } else {
        setValues((current) => ({ ...current, [lootKey('exp')]: String(suggestion.exp) }));
        changed = true;
      }
    }
    if (suggestion.mesos !== null) {
      if (hiddenIds.has('mesos')) {
        toast('金币已在显示管理中隐藏，本次跳过金币识别建议。', 'info');
      } else {
        setValues((current) => ({ ...current, [lootKey('mesos')]: String(suggestion.mesos) }));
        changed = true;
      }
    }
    if (session.activity === 'tower' && suggestion.durationSeconds !== null) {
      if (editing) {
        setEditDurationMinutes(String(Math.floor(suggestion.durationSeconds / 60)));
        setEditDurationSeconds(String(suggestion.durationSeconds % 60));
        changed = true;
      } else if (session.status === 'pending') {
        const updated = await api<SessionView>(`/api/sessions/${session.id}`, {
          method: 'PATCH',
          body: { durationSeconds: suggestion.durationSeconds },
        });
        setSession(updated);
        setEditDurationMinutes(String(Math.floor(suggestion.durationSeconds / 60)));
        setEditDurationSeconds(String(suggestion.durationSeconds % 60));
        toast('已按截图建议更新待确认记录的用时；请继续核对并保存其它字段。', 'info');
      }
    }
    if (changed) {
      setDirty(true);
      setActionError(null);
      toast('识别建议已填入编辑区，请对照截图核对后再保存。', 'info');
    } else if (
      suggestion.kills === null &&
      suggestion.exp === null &&
      suggestion.mesos === null &&
      suggestion.durationSeconds === null
    ) {
      toast('没有识别到可应用的字段，请继续手动填写。', 'info');
    }
  }

  function applyBackpackItems(items: BackpackRecognizedItem[]) {
    setValues((current) => {
      const next = { ...current };
      for (const item of items) {
        next[lootKey(item.resourceId, item.variantId)] = String(item.quantity);
      }
      return next;
    });
    setDirty(true);
    setActionError(null);
  }

  async function abandonSession() {
    if (!session || busy) return;
    const runningNow = session.status === 'running';
    const prompt = runningNow
      ? '放弃本局？将立即结束计时。本局不会进入统计，也不会写入现有资源，且不可恢复。'
      : '取消待确认？本局不会进入统计，也不会写入现有资源，且不可恢复。';
    if (!window.confirm(prompt)) return;
    setBusy(true);
    setActionError(null);
    try {
      await api<SessionView>(`/api/sessions/${session.id}/void`, {
        method: 'POST',
        body: { reason: runningNow ? '玩家放弃本局' : '玩家取消待确认' },
      });
      toast(
        runningNow
          ? '已放弃本局，活动锁定已解除，不会进入统计或现有资源。'
          : '已取消待确认，活动锁定已解除，不会进入统计或现有资源。',
      );
      navigate('/home');
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function deleteCompletedSession() {
    if (!session || busy) return;
    if (
      !window.confirm(
        '删除这条已完成记录？记录会保留为“已作废”快照，但会退出统计，并把它写入现有资源的掉落、经验和分解 Q币按差值回滚。库存不足时整笔删除会失败。',
      )
    ) {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      const result = await api<{ deleted: true; session: SessionView }>(
        `/api/sessions/${session.id}`,
        { method: 'DELETE' },
      );
      setSession(result.session);
      window.dispatchEvent(new Event('quanah-craze:inventory-change'));
      toast('记录已删除并退出统计，写入现有资源的产出已回滚；历史快照仍保留。');
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function finalize() {
    if (!session) return;
    if (dirty) {
      setActionError('有未保存的修改，请先点击“保存本局记录”。');
      return;
    }
    if (policyChanged) {
      setActionError('计算口径有未应用的修改，请先点击“应用口径”。');
      return;
    }
    if (session.activity === 'tower' && savedEffective <= 0) {
      setActionError('有效用时为 0。请把“用时取整”调小并应用后再结算。');
      return;
    }
    let towerEnd: number | null = null;
    if (session.activity === 'tower') {
      towerEnd = Number(editFloorEnd);
      if (
        editFloorEnd.trim() === '' ||
        !Number.isInteger(towerEnd) ||
        towerEnd < 1 ||
        towerEnd > MAX_FLOOR
      ) {
        setActionError('请先填写本次爬塔的结束层（1–150 的整数）。');
        return;
      }
    }
    if (
      session.loot.length === 0 &&
      !window.confirm('还没有记录任何物品，确定按空记录结算吗？')
    ) {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      if (
        session.activity === 'tower' &&
        (session.floorStart !== 1 || session.floorEnd !== towerEnd)
      ) {
        const withFloors = await api<SessionView>(
          `/api/sessions/${session.id}`,
          {
            method: 'PATCH',
            body: { floorEnd: towerEnd },
          },
        );
        setSession(withFloors);
        setEditFloorEnd(withFloors.floorEnd?.toString() ?? '');
      }
      const updated = await api<SessionView>(`/api/sessions/${session.id}/finalize`, {
        method: 'POST',
      });
      setSession(updated);
      resetFromSession(updated);
      toast(
        session.activity === 'hunt'
          ? '本批多次刷怪汇总已确认，总掉落和击杀进入统计，获得的物品已加入现有资源。'
          : '这一局已确认，进入统计，并把获得的物品加入了现有资源。',
      );
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function beginEdit() {
    if (!session) return;
    setEditing(true);
    setCorrectionReason('');
    setActionError(null);
    resetFromSession(session);
  }

  function cancelEdit() {
    if (!session) return;
    setEditing(false);
    setCorrectionReason('');
    setActionError(null);
    resetFromSession(session);
  }

  async function saveCorrection() {
    if (!session) return;
    setActionError(null);
    if (!correctionReason.trim()) {
      setActionError('请填写修正原因。');
      return;
    }
    if (!Number.isInteger(policyStep) || policyStep < 1 || policyStep > 86400) {
      setActionError('用时取整单位必须是正整数秒。');
      return;
    }
    if (
      !Number.isInteger(policyDecimals) ||
      policyDecimals < 0 ||
      policyDecimals > MAX_RATE_DECIMALS
    ) {
      setActionError('均产小数位必须是 0–6。');
      return;
    }
    const hiddenIds = new Set(catalog.settings.hiddenResourceIds);
    const solErdaActive =
      session.activity === 'hunt' &&
      (solErdaStartInput.trim() !== '' || solErdaEndInput.trim() !== '');
    let solErda: { start: number | null; end: number | null; clampZero: boolean } = {
      start: null,
      end: null,
      clampZero: false,
    };
    if (session.activity === 'hunt') {
      const parsed = parseSolErdaInputs(solErdaStartInput, solErdaEndInput);
      if (!parsed.ok) {
        setActionError(parsed.error);
        return;
      }
      if (parsed.decreased) {
        if (
          !window.confirm(
            `索尔艾尔达碎片结束数量（${parsed.end}）小于开始数量（${parsed.start}），可能中途使用过。默认不写入负数获取；按 0 处理并继续吗？`,
          )
        ) {
          setActionError('请修正结束数量，或确认按 0 处理后再保存修正。');
          return;
        }
      }
      solErda = {
        start: parsed.start,
        end: parsed.end,
        clampZero: parsed.decreased,
      };
    }
    const resources = resourcesForSession(session, catalog).filter(
      (resource) =>
        !hiddenIds.has(resource.id) &&
        !(solErdaActive && resource.id === SOL_ERDA_RESOURCE_ID),
    );
    const built = buildLootEntries(values, resources);
    if ('error' in built) {
      setActionError(built.error);
      return;
    }
    const payload: CorrectionInput = {
      reason: correctionReason,
      roundingStepSeconds: policyStep,
      rateDecimals: policyDecimals,
      note: editNote,
      entries: built.entries,
      ...(session.activity === 'hunt'
        ? {
            solErdaStart: solErda.start,
            solErdaEnd: solErda.end,
            solErdaClampZero: solErda.clampZero,
          }
        : {}),
    };
    const rawMinutes = editDurationMinutes.trim();
    const rawSeconds = editDurationSeconds.trim();
    if (
      session.activity === 'hunt' &&
      rawMinutes === '' &&
      rawSeconds === ''
    ) {
      payload.durationSeconds = null;
    } else {
      const minutes = rawMinutes === '' ? 0 : Number(rawMinutes);
      const seconds = rawSeconds === '' ? 0 : Number(rawSeconds);
      if (
        !Number.isInteger(minutes) ||
        minutes < 0 ||
        !Number.isInteger(seconds) ||
        seconds < 0 ||
        seconds > 59
      ) {
        setActionError(
          session.activity === 'hunt'
            ? '修正后的刷怪用时请填写非负整数分钟和 0–59 秒；两栏都留空表示未记录。'
            : '修正后的爬塔用时请填写非负整数分钟和 0–59 秒。',
        );
        return;
      }
      const durationSeconds = minutes * 60 + seconds;
      if (!Number.isSafeInteger(durationSeconds) || durationSeconds <= 0) {
        setActionError(
          session.activity === 'hunt'
            ? '修正后的可选实际用时需大于 0 秒，或两栏都留空表示未记录。'
            : '修正后的实际用时必须大于 0 秒。',
        );
        return;
      }
      payload.durationSeconds = durationSeconds;
    }
    let dismantleValue: number | null = null;
    if (!hiddenIds.has('qcoin')) {
      const dismantle = parseOptionalCount(dismantleInput);
      if (!dismantle.valid) {
        setActionError('分解后单颗 Q币总数必须是非负整数。');
        return;
      }
      const directSingle =
        built.entries.find(
          (entry) =>
            entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-1',
        )?.quantity ?? 0;
      if (dismantle.value !== null && dismantle.value < directSingle) {
        setActionError(
          `分解后单颗 Q币总数不能小于本局掉落的单颗 Q币数量（${directSingle}）。`,
        );
        return;
      }
      dismantleValue = dismantle.value;
    }
    payload.dismantleTotalSingleQcoin = dismantleValue;
    if (session.activity === 'hunt') {
      if (!editSceneId || !editModeId) {
        setActionError('请选择场景和模式。');
        return;
      }
      const kills = parseOptionalCount(killsInput);
      if (!kills.valid) {
        setActionError('击杀数量必须是非负整数，不填表示未记录。');
        return;
      }
      payload.sceneId = editSceneId;
      payload.modeId = editModeId;
      payload.monsterKills = kills.value;
    } else {
      const end = Number(editFloorEnd);
      if (
        !Number.isInteger(end) ||
        end < 1 ||
        end > MAX_FLOOR
      ) {
        setActionError('结束层必须是 1–150 的整数。');
        return;
      }
      payload.floorEnd = end;
    }
    setBusy(true);
    try {
      const updated = await api<SessionView>(
        `/api/sessions/${session.id}/correction`,
        { method: 'POST', body: payload },
      );
      setSession(updated);
      resetFromSession(updated);
      setEditing(false);
      setCorrectionReason('');
      toast('修正已保存，并保留修改前后记录。');
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingBlock label="正在打开这一局记录…" />;
  if (loadError || !session) {
    return (
      <div className="page">
        <a className="back-link" href="#/history">
          <Icon name="chevronLeft" size={16} /> 返回历史记录
        </a>
        <ErrorBlock message={loadError ?? '找不到这一局记录。'} onRetry={() => void load()} />
      </div>
    );
  }

  const statusEyebrow =
    session.status === 'running'
      ? 'TIMER RUNNING'
      : session.status === 'pending'
        ? 'AWAITING REVIEW'
        : session.status === 'completed'
          ? 'COMPLETED'
          : 'VOIDED';
  const editableScenes = catalog.scenes.filter(
    (scene) => scene.active || scene.id === session.sceneId,
  );
  const editableModes = catalog.modes.filter(
    (mode) => mode.active || mode.id === session.modeId,
  );

  return (
    <div className="page session-page">
      <div className="breadcrumb-line">
        <a className="back-link" href="#/history">
          <Icon name="chevronLeft" size={16} /> 历史记录
        </a>
        <span>/</span>
        <span>{formatShortDateTime(session.startedAt)}</span>
      </div>

      <header className="page-heading session-heading">
        <div>
          <div className="heading-badges">
            <ActivityMark activity={session.activity} />
            <StatusBadge status={session.status} />
            {session.autoEnded && <span className="auto-tag">到时自动结束</span>}
          </div>
          <h1>{sessionTitle(session)}</h1>
          <p>
            {session.activity === 'hunt' ? '记录于 ' : '开始于 '}
            {formatDateTime(
              session.activity === 'hunt' ? session.createdAt : session.startedAt,
            )}
            {session.note && <span className="heading-note"> · {session.note}</span>}
          </p>
        </div>
        {(session.status === 'pending' || session.status === 'running') && (
          <div className="session-heading-actions">
            {session.status === 'pending' && (
              <button
                className="button button-primary button-large"
                onClick={() => void finalize()}
                disabled={busy}
              >
                <Icon name="check" size={18} /> 确认结算
              </button>
            )}
            {session.status === 'running' && (
              <button
                className="button button-danger-soft button-large"
                onClick={() => void stopTimer()}
                disabled={busy}
              >
                <Icon name="stop" size={18} /> 提前结束计时
              </button>
            )}
            <button
              type="button"
              className="button button-quiet"
              onClick={() => void abandonSession()}
              disabled={busy}
            >
              <Icon name="void" size={17} />
              {session.status === 'running' ? '放弃本局' : '取消待确认'}
            </button>
          </div>
        )}
      </header>

      {session.status === 'void' && (
        <div className="void-banner">
          <Icon name="void" size={21} />
          <div>
            <strong>这一局已作废，不参与统计</strong>
            <p>
              {formatDateTime(session.voidedAt)} · {session.voidReason ?? '未填写原因'}
            </p>
          </div>
        </div>
      )}

      <div className="session-top-grid">
        <section className={`timer-card timer-${session.status}`}>
          <span className="timer-hud-corner hud-tl" aria-hidden="true" />
          <span className="timer-hud-corner hud-tr" aria-hidden="true" />
          <span className="timer-hud-corner hud-bl" aria-hidden="true" />
          <span className="timer-hud-corner hud-br" aria-hidden="true" />
          <div className="timer-head">
            <div>
              <div className="eyebrow light">{statusEyebrow}</div>
              <h2>
                {session.status === 'running'
                  ? '这一局正在进行'
                  : session.status === 'pending'
                    ? session.activity === 'hunt'
                      ? '多次刷怪汇总已记下，等待确认'
                      : '计时已结束，等待确认'
                    : session.status === 'completed'
                      ? session.activity === 'hunt'
                        ? '这一批刷怪汇总已经完成'
                        : '这一局已经完成'
                      : '已作废的记录'}
              </h2>
            </div>
            <div className="timer-icon">
              <Icon
                name={
                  session.status === 'completed'
                    ? 'check'
                    : session.status === 'void'
                      ? 'void'
                      : 'clock'
                }
                size={25}
              />
            </div>
          </div>
          <div className="timer-display">
            <strong data-testid="session-timer">
              {session.activity === 'hunt' &&
              session.actualMs === null &&
              session.status !== 'running'
                ? '未记录'
                : formatClock(elapsedSeconds)}
            </strong>
            <span>
              {session.status === 'running'
                ? '已用时间'
                : session.status === 'void'
                  ? '作废前用时'
                  : session.activity === 'hunt'
                    ? '可选实际用时'
                    : '实际用时'}
            </span>
          </div>
          {session.status === 'running' && (
            <div className="timer-running-note">
              <Icon name="info" size={15} />
              <span>爬塔计时不设上限，需要点击右上角“提前结束计时”手动结束。</span>
            </div>
          )}
          <div className="timer-metrics">
            <div>
              <span>{session.status === 'running' ? '已计用时' : session.activity === 'hunt' ? '本批合计用时' : '本局用时'}</span>
              <strong>
                {session.activity === 'hunt' &&
                session.actualMs === null &&
                session.status !== 'running'
                  ? '未记录（可选）'
                  : formatDuration(wholeSeconds(session.actualMs ?? elapsedMs))}
              </strong>
            </div>
            <div>
              <span>有效用时</span>
              <strong>
                {session.actualMs !== null
                  ? formatDuration(savedEffective)
                  : '未记录'}
              </strong>
            </div>
            <div>
              <span>用时取整</span>
              <strong>向下取整至 {session.roundingStepSeconds} 秒</strong>
            </div>
            <div>
              <span>记录方式</span>
              <strong>
                {session.activity === 'hunt'
                  ? '多次刷怪结束后统一汇总'
                  : session.status === 'running'
                    ? '计时中'
                    : '手动结束'}
              </strong>
            </div>
          </div>
          {session.endedAt && session.status !== 'void' && (
            <div className="timer-ended-note">
              <Icon name="check" size={15} />{' '}
              {session.activity === 'hunt' ? '记录于' : '计时结束于'}{' '}
              {formatTimeOnly(session.endedAt)}
              {session.status === 'pending' && ' · 确认前不计入统计、不加入现有资源'}
            </div>
          )}
        </section>

        <aside className="card setup-card">
          <div className="card-mini-heading">
            <span className="eyebrow">SESSION BRIEF</span>
            <h3>本局配置</h3>
          </div>
          <dl className="brief-list">
            <div>
              <dt>活动</dt>
              <dd>{session.activity === 'hunt' ? '刷怪' : '爬塔'}</dd>
            </div>
            {session.activity === 'hunt' ? (
              <>
                <div>
                  <dt>场景</dt>
                  <dd>{session.sceneName}</dd>
                </div>
                <div>
                  <dt>模式</dt>
                  <dd>{session.modeName}</dd>
                </div>
              </>
            ) : (
              <div>
                <dt>楼层</dt>
                <dd>
                  {session.floorStart !== null && session.floorEnd !== null
                    ? `${session.floorStart}–${session.floorEnd} 层`
                    : session.status === 'running'
                      ? '计时结束后填写'
                      : '待填写'}
                </dd>
              </div>
            )}
            {session.loadout && (
              <div>
                <dt>装备方案</dt>
                <dd>{session.loadout.name}</dd>
              </div>
            )}
            <div>
              <dt>均产显示</dt>
              <dd>向下取整到 {session.rateDecimals} 位小数</dd>
            </div>
            <div>
              <dt>记录方式</dt>
              <dd>
                {session.activity === 'hunt'
                  ? '多次刷怪汇总'
                  : session.status === 'running'
                    ? '连续计时中'
                    : '手动结束'}
              </dd>
            </div>
          </dl>
          {session.activity === 'tower' && (
            <TowerStairs endFloor={session.floorEnd} compact />
          )}
          {session.loadout && (
            <div className="brief-loadout">
              <div>
                <span>面板</span>
                <strong>{formatPanelValue(session.loadout.panelValue)}</strong>
              </div>
              <div>
                <span>掉率</span>
                <strong>{formatDropRate(session.loadout.dropRateBp)}</strong>
              </div>
              {session.loadout.note && <p>{session.loadout.note}</p>}
            </div>
          )}
          {removedLoot.length > 0 && (
            <div className="brief-note removed-loot-note">
              <span>历史兼容</span>
              <p>
                本局另有 {removedLoot.length} 条已下架道具的原始快照：
                {removedLoot
                  .map(
                    (line) =>
                      `${line.resourceName}${line.variantLabel ? ` ${line.variantLabel}` : ''} × ${formatQuantity(line.quantity)}`,
                  )
                  .join('、')}
                。不计入当前统计和现有资源。
              </p>
            </div>
          )}
          {session.activity === 'tower' && (
            <p className="setup-note">本局只记录整次总掉落，楼层范围用于以后筛选。</p>
          )}
          {session.note && (
            <div className="brief-note">
              <span>备注</span>
              <p>{session.note}</p>
            </div>
          )}
        </aside>
      </div>

      {actionError && (
        <div className="inline-error session-action-error" role="alert">
          <Icon name="info" size={17} />
          <span>{actionError}</span>
          <button className="icon-button tiny" aria-label="关闭提示" onClick={() => setActionError(null)}>
            <Icon name="close" size={15} />
          </button>
        </div>
      )}

      {session.status === 'completed' && editing && (
        <div className="editing-banner">
          <Icon name="edit" size={18} />
          <div>
            <strong>正在修正已完成的一局</strong>
            <span>保存时需要原因；修改会保留前后快照，并重新计算用时和均产。</span>
          </div>
        </div>
      )}

      <div className="session-work-grid">
        <section className="card loot-card">
          {session.activity === 'tower' && session.status === 'pending' && (
            <div className="floor-capture">
              <div>
                <h3>本次楼层</h3>
                <p>计时结束后填写结束层；点击“确认结算”时会一并保存。只记整局总掉落，不按单层拆分。</p>
              </div>
              <div className="floor-capture-inputs floor-capture-single">
                <label>
                  <span>结束层</span>
                  <div className="input-with-suffix">
                    <input
                      aria-label="本次结束层"
                      type="number"
                      min={1}
                      max={MAX_FLOOR}
                      placeholder="150"
                      value={editFloorEnd}
                      onChange={(event) => setEditFloorEnd(event.target.value)}
                    />
                    <span>层</span>
                  </div>
                </label>
              </div>
            </div>
          )}
          {session.status !== 'void' && (
            <div className="session-import-tools">
              <BattleAnalysisImport
                session={session}
                editable={editable}
                onApply={applyBattleAnalysis}
              />
              <BackpackImport
                catalog={catalog}
                allowedResourceIds={backpackAllowedIds}
                onApply={applyBackpackItems}
                triggerLabel="背包截图识别"
                disabled={!editable}
              />
            </div>
          )}
          <LootEditor
            session={session}
            catalog={catalog}
            values={values}
            setValues={setValues as Dispatch<SetStateAction<LootFormValues>>}
            editable={editable}
            refreshCatalog={refreshCatalog}
            onDirty={() => {
              setDirty(true);
              setActionError(null);
            }}
            excludeResourceIds={solErdaDeltaMode ? SOL_ERDA_EXCLUDED_IDS : undefined}
          />
          <SolErdaDeltaPanel
            session={session}
            editable={editable}
            startInput={solErdaStartInput}
            endInput={solErdaEndInput}
            setStartInput={setSolErdaStartInput}
            setEndInput={setSolErdaEndInput}
            markDirty={() => {
              setDirty(true);
              setActionError(null);
            }}
          />
            <HuntExtrasPanel
              session={session}
              editable={editable}
              qcoinHidden={catalog.settings.hiddenResourceIds.includes('qcoin')}
              killsInput={killsInput}
              dismantleInput={dismantleInput}
              setKillsInput={setKillsInput}
              setDismantleInput={setDismantleInput}
              values={values}
              markDirty={() => {
                setDirty(true);
                setActionError(null);
              }}
            />
          {editable && (
            <div className="loot-save-bar">
              <div className="save-state">
                {dirty ? (
                  <>
                    <span className="unsaved-dot" /> 有未保存的修改
                  </>
                ) : (
                  <>
                    <Icon name="check" size={15} /> 本局记录已保存
                  </>
                )}
              </div>
              {!editing && (
                <button
                  className="button button-primary"
                  onClick={() => void saveLoot()}
                  disabled={busy || !dirty}
                >
                  <Icon name="save" size={17} />
                  {busy ? '正在保存…' : '保存本局记录'}
                </button>
              )}
            </div>
          )}
        </section>

        <aside className="session-side-stack">
          <section className="card policy-card">
            <div className="card-mini-heading">
              <span className="eyebrow">CALCULATION</span>
              <h3>计算口径</h3>
            </div>
            {session.status === 'running' || session.status === 'pending' || (session.status === 'completed' && editing) ? (
              <>
                <div className="policy-fields">
                  <label className="field-block">
                    <span className="field-label">用时向下取整</span>
                    <div className="input-with-suffix">
                      <input
                        aria-label="本局用时取整单位（秒）"
                        type="number"
                        min={1}
                        max={86400}
                        value={stepInput}
                        onChange={(event) => setStepInput(event.target.value)}
                      />
                      <span>秒</span>
                    </div>
                  </label>
                  <label className="field-block">
                    <span className="field-label">均产小数位</span>
                    <select
                      aria-label="本局均产小数位"
                      value={decimalsInput}
                      onChange={(event) => setDecimalsInput(event.target.value)}
                    >
                      {[0, 1, 2, 3, 4, 5, 6].map((value) => (
                        <option key={value} value={value}>
                          {value} 位
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {!editing && (
                  <button
                    className="button button-quiet full-width"
                    onClick={() => void applyPolicy()}
                    disabled={!policyChanged || busy}
                  >
                    应用口径
                  </button>
                )}
              </>
            ) : (
              <div className="policy-readonly">
                <div><span>取整单位</span><strong>{session.roundingStepSeconds} 秒</strong></div>
                <div><span>均产小数</span><strong>{session.rateDecimals} 位</strong></div>
              </div>
            )}
            {session.actualMs !== null && savedEffective === 0 && session.status !== 'void' && (
              <div className="inline-warning compact">
                {session.activity === 'hunt'
                  ? '已填写的可选实际用时按当前取整单位为 0，不计算每分钟均产，但仍可结算本批掉落与击杀。'
                  : '按当前取整单位，有效用时为 0。把取整单位调小并应用后才能结算。'}
              </div>
            )}
            <p className="policy-explain">
              用时先向下取整，再计算均产；均产也向下取整。改变口径不会修改缺失记录的含义。
            </p>
          </section>

          {session.status !== 'running' && session.status !== 'void' && (
            <section className="card rate-card">
              <div className="card-mini-heading">
                <span className="eyebrow">PER MINUTE</span>
                <h3>本局每分钟均产</h3>
              </div>
              {savedEffective > 0 ? (
                rateRows.length > 0 ? (
                  <div className="mini-rate-list">
                    {rateRows.map((row) => (
                      <div key={row.resourceId}>
                        <span>
                          {row.name}
                          <small>总数 {formatQuantity(row.quantity)}</small>
                        </span>
                        <strong>
                          {row.rate}
                          <small>/ 分钟</small>
                        </strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted-paragraph">还没有保存任何物品记录。</p>
                )
              ) : (
                <p className="muted-paragraph">
                  {session.activity === 'hunt'
                    ? '未记录可选实际用时，因此不计算每分钟均产；本批总掉落与击杀仍照常计入统计。'
                    : '有效用时为 0，暂时无法计算每分钟均产。'}
                </p>
              )}
              <p className="policy-explain">
                已保存的记录 · 有效用时 {savedEffective > 0 ? formatDuration(savedEffective) : '0 秒'} ·
                向下保留 {session.rateDecimals} 位
              </p>
            </section>
          )}
        </aside>
      </div>

      {session.status === 'completed' && editing && (
        <section className="card correction-card">
          <div className="card-mini-heading">
            <span className="eyebrow">AMENDMENT</span>
            <h3>修正这一局</h3>
          </div>
          <div className="correction-grid">
            {session.activity === 'hunt' ? (
              <>
                <label className="field-block">
                  <span className="field-label">场景</span>
                  <select
                    aria-label="修正后的场景"
                    value={editSceneId}
                    onChange={(event) => setEditSceneId(event.target.value)}
                  >
                    {editableScenes.map((scene) => (
                      <option key={scene.id} value={scene.id}>{scene.name}</option>
                    ))}
                  </select>
                </label>
                <label className="field-block">
                  <span className="field-label">模式</span>
                  <select
                    aria-label="修正后的模式"
                    value={editModeId}
                    onChange={(event) => setEditModeId(event.target.value)}
                  >
                    {editableModes.map((mode) => (
                      <option key={mode.id} value={mode.id}>{mode.name}</option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <label className="field-block">
                <span className="field-label">结束层 <small>起始层固定为 1 层</small></span>
                <div className="input-with-suffix">
                  <input
                    aria-label="修正后的结束层"
                    type="number"
                    min={1}
                    max={150}
                    value={editFloorEnd}
                    onChange={(event) => setEditFloorEnd(event.target.value)}
                  />
                  <span>层</span>
                </div>
              </label>
            )}
            <div className="field-block correction-duration-field">
              <span className="field-label">
                {session.activity === 'hunt' ? '修正后的可选实际用时' : '修正后的实际用时'}
                <small>{session.activity === 'hunt' ? '留空 = 未记录 · 不设上限' : '无时长上限'}</small>
              </span>
              <div className="time-inputs correction-time-inputs">
                <label className="input-with-suffix">
                  <input
                    aria-label="修正后的用时分钟数"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={session.activity === 'hunt' ? '可留空' : undefined}
                    value={editDurationMinutes}
                    onChange={(event) =>
                      setEditDurationMinutes(event.target.value.replace(/\D/g, ''))
                    }
                  />
                  <span>分钟</span>
                </label>
                <label className="input-with-suffix">
                  <input
                    aria-label="修正后的用时额外秒数"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={2}
                    value={editDurationSeconds}
                    onChange={(event) =>
                      setEditDurationSeconds(event.target.value.replace(/\D/g, ''))
                    }
                  />
                  <span>秒</span>
                </label>
              </div>
            </div>
            <label className="field-block correction-reason-field">
              <span className="field-label">修正原因 <em>必填</em></span>
              <textarea
                aria-label="修正原因"
                rows={3}
                maxLength={500}
                placeholder="例如：补记漏录的物品，或改正取整单位"
                value={correctionReason}
                onChange={(event) => setCorrectionReason(event.target.value)}
              />
            </label>
            <label className="field-block correction-note-field">
              <span className="field-label">备注</span>
              <input
                aria-label="修正后的备注"
                type="text"
                maxLength={500}
                value={editNote}
                onChange={(event) => setEditNote(event.target.value)}
              />
            </label>
          </div>
          <div className="correction-actions">
            <button
              className="button button-quiet"
              onClick={cancelEdit}
              disabled={busy}
            >
              取消修正
            </button>
            <button
              className="button button-primary"
              onClick={() => void saveCorrection()}
              disabled={busy}
            >
              <Icon name="save" size={17} /> {busy ? '正在保存…' : '保存修正'}
            </button>
          </div>
        </section>
      )}

      {session.status === 'completed' && !editing && (
        <div className="post-complete-actions">
          <button className="button button-quiet" onClick={beginEdit}>
            <Icon name="edit" size={17} /> 修正记录
          </button>
          <button
            type="button"
            className="button button-quiet"
            onClick={() => void deleteCompletedSession()}
            disabled={busy}
          >
            <Icon name="void" size={17} /> 删除记录
          </button>
          <span>修正物品、楼层或计算口径会留下原因和修改前后快照。</span>
        </div>
      )}

      {session.corrections.length > 0 && (
        <section className="correction-log">
          <h3>修正记录</h3>
          <ol>
            {session.corrections.map((item) => (
              <li key={item.id}>
                <span className="correction-log-time">{formatShortDateTime(item.createdAt)}</span>
                <span>
                  {item.reason}
                  {typeof item.beforeActualMs === 'number' &&
                    typeof item.afterActualMs === 'number' &&
                    item.beforeActualMs !== item.afterActualMs && (
                      <small className="correction-duration-change">
                        用时 {formatDuration(Math.floor(item.beforeActualMs / 1000))} →{' '}
                        {formatDuration(Math.floor(item.afterActualMs / 1000))}
                        {typeof item.beforeEffectiveSeconds === 'number' &&
                          typeof item.afterEffectiveSeconds === 'number' && (
                            <> · 有效 {item.beforeEffectiveSeconds} 秒 → {item.afterEffectiveSeconds} 秒</>
                          )}
                      </small>
                    )}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

    </div>
  );
}

function SolErdaDeltaPanel({
  session,
  editable,
  startInput,
  endInput,
  setStartInput,
  setEndInput,
  markDirty,
}: {
  session: SessionView;
  editable: boolean;
  startInput: string;
  endInput: string;
  setStartInput: (value: string) => void;
  setEndInput: (value: string) => void;
  markDirty: () => void;
}) {
  if (session.activity !== 'hunt') return null;
  if (!editable) {
    if (session.solErdaStart === null || session.solErdaEnd === null) return null;
    return (
      <div className="sol-erda-delta sol-erda-delta-readonly">
        <div className="hunt-extras-head">
          <div>
            <h3>索尔艾尔达碎片（差值推导）</h3>
            <p>本局获取 = 结束后数量 − 开始前数量；统计与均产只计推导获取量。</p>
          </div>
        </div>
        <dl className="extra-values">
          <div>
            <dt>开始前数量</dt>
            <dd>{session.solErdaStart.toLocaleString('zh-CN')}</dd>
          </div>
          <div>
            <dt>结束后数量</dt>
            <dd>{session.solErdaEnd.toLocaleString('zh-CN')}</dd>
          </div>
          <div>
            <dt>本局推导获取</dt>
            <dd>{(session.solErdaGain ?? 0).toLocaleString('zh-CN')}</dd>
          </div>
        </dl>
        {session.solErdaEnd < session.solErdaStart && (
          <p className="hunt-extras-explain">
            结束数量小于开始数量（可能中途使用过），本局按 0 获取记录，不写入负数。
          </p>
        )}
      </div>
    );
  }
  const parsed = parseSolErdaInputs(startInput, endInput);
  const hasInputs = startInput.trim() !== '' || endInput.trim() !== '';
  return (
    <div className="sol-erda-delta">
      <div className="hunt-extras-head">
        <div>
          <h3>索尔艾尔达碎片（差值推导）</h3>
          <p>
            刷怪开始前记录初始数量，结束后填写新数量；本局获取 = 结束后数量 − 开始前数量。
            两栏都留空时，本局仍可按普通掉落行手工填写。
          </p>
        </div>
      </div>
      <div className="two-column-fields sol-erda-delta-fields">
        <label className="field-block">
          <span className="field-label">开始前数量 <small>可读取现有资源预填 / 修正</small></span>
          <input
            aria-label="本局索尔艾尔达碎片开始前数量"
            inputMode="numeric"
            autoComplete="off"
            placeholder="开始前持有"
            value={startInput}
            onChange={(event) => {
              setStartInput(normalizeCountInput(event.target.value));
              markDirty();
            }}
          />
        </label>
        <label className="field-block">
          <span className="field-label">结束后数量</span>
          <input
            aria-label="本局索尔艾尔达碎片结束后数量"
            inputMode="numeric"
            autoComplete="off"
            placeholder="结束后持有"
            value={endInput}
            onChange={(event) => {
              setEndInput(normalizeCountInput(event.target.value));
              markDirty();
            }}
          />
        </label>
      </div>
      {!hasInputs ? (
        <p className="hunt-extras-explain">
          还没有填写差值。使用差值后，本局只按推导获取量计入统计，确认时现有资源同步为结束后数量。
        </p>
      ) : !parsed.ok ? (
        <div className="dismantle-preview warning">{parsed.error}</div>
      ) : parsed.decreased ? (
        <div className="dismantle-preview warning">
          数量减少 / 可能中途使用过：结束后数量 {parsed.end!.toLocaleString('zh-CN')} 小于开始前数量{' '}
          {parsed.start!.toLocaleString('zh-CN')}。默认不写入负数获取；请修正结束数量，或保存时确认按 0 处理。
        </div>
      ) : (
        <div className="dismantle-preview">
          <strong>
            本局获取 = {parsed.end!.toLocaleString('zh-CN')} − {parsed.start!.toLocaleString('zh-CN')} ={' '}
            {(parsed.end! - parsed.start!).toLocaleString('zh-CN')} 个索尔艾尔达碎片
          </strong>
          <span>确认结算后现有资源同步为结束后数量；修正 / 删除按差值调整。</span>
        </div>
      )}
      {session.solErdaGain !== null && (
        <p className="hunt-extras-explain">
          已保存的本局推导获取：{session.solErdaGain.toLocaleString('zh-CN')} 个。
        </p>
      )}
    </div>
  );
}

function HuntExtrasPanel({
  session,
  editable,
  qcoinHidden,
  killsInput,
  dismantleInput,
  setKillsInput,
  setDismantleInput,
  values,
  markDirty,
}: {
  session: SessionView;
  editable: boolean;
  qcoinHidden: boolean;
  killsInput: string;
  dismantleInput: string;
  setKillsInput: (value: string) => void;
  setDismantleInput: (value: string) => void;
  values: LootFormValues;
  markDirty: () => void;
}) {
  const isHunt = session.activity === 'hunt';
  const rawSingle = values[lootKey('qcoin', 'qcoin-1')] ?? '';
  const directSingle = rawSingle.trim() === '' ? 0 : parseCountInput(rawSingle);
  const total = dismantleInput.trim() === '' ? null : parseCountInput(dismantleInput);
  const preview =
    total !== null && directSingle !== null ? total - directSingle : null;

  if (!isHunt && qcoinHidden) return null;

  if (!editable) {
    return (
      <div className="hunt-extras hunt-extras-readonly">
        <div className="hunt-extras-head">
          <div>
            <h3>
              {qcoinHidden ? '击杀统计' : isHunt ? '击杀与装备分解' : '装备分解'}
            </h3>
            <p>
              {qcoinHidden
                ? 'Q币已隐藏统计，本局的 Q币与分解 Q币不计入展示和统计。'
                : isHunt
                  ? '这些是本局刷怪的战斗统计，不属于物品掉落行。'
                  : '爬塔与刷怪的口径相同：填分解后单颗 Q币总数，再减去本局直接掉落的单颗 Q币。'}
            </p>
          </div>
        </div>
        <dl className="extra-values">
          {isHunt && (
            <div>
              <dt>击杀数量</dt>
              <dd>
                {session.monsterKills === null
                  ? '— 未记录'
                  : session.monsterKills.toLocaleString('zh-CN')}
              </dd>
            </div>
          )}
          {!qcoinHidden && (
            <>
              <div>
                <dt>分解后单颗 Q币总数</dt>
                <dd>
                  {session.dismantleTotalSingleQcoin === null
                    ? '— 未记录'
                    : session.dismantleTotalSingleQcoin.toLocaleString('zh-CN')}
                </dd>
              </div>
              <div>
                <dt>分解所得 Q币</dt>
                <dd>
                  {session.dismantledQcoin === null
                    ? '— 未计算'
                    : session.dismantledQcoin.toLocaleString('zh-CN')}
                </dd>
              </div>
            </>
          )}
        </dl>
        {!qcoinHidden && (
          <p className="hunt-extras-explain">
            分解所得 = 分解后单颗 Q币总数 − 本局掉落的单颗 Q币。只统计单颗 Q币；
            ×10、×100 不参与减法，但仍计入 Q币合计。击杀、分解与 Q币总数均已包含在本局均产中。
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="hunt-extras">
      <div className="hunt-extras-head">
        <div>
          <h3>
            {qcoinHidden ? '击杀统计' : isHunt ? '击杀与装备分解' : '装备分解'}
          </h3>
          <p>
            {qcoinHidden
              ? 'Q币已隐藏统计；本局的 Q币与分解 Q币在保存时不会写入。'
              : isHunt
                ? '用游戏内战斗统计填写击杀；分解多次也可以只在最后填一次总数。'
                : '分解多次也可以只在最后填一次总数；确认结算时与刷怪一样加入现有资源和统计。'}
          </p>
        </div>
      </div>
      <div className="hunt-extras-grid">
        {isHunt && (
          <label className="field-block">
            <span className="field-label">击杀数量 <small>可选</small></span>
            <input
              aria-label="击杀数量"
              inputMode="numeric"
              autoComplete="off"
              placeholder="未记录"
              value={killsInput}
              onChange={(event) => {
                setKillsInput(normalizeCountInput(event.target.value));
                markDirty();
              }}
            />
          </label>
        )}
        {!qcoinHidden && (
          <label className="field-block">
            <span className="field-label">分解后单颗 Q币总数 <small>可选</small></span>
            <input
              aria-label="分解后单颗Q币总数"
              inputMode="numeric"
              autoComplete="off"
              placeholder="未记录"
              value={dismantleInput}
              onChange={(event) => {
                setDismantleInput(normalizeCountInput(event.target.value));
                markDirty();
              }}
            />
          </label>
        )}
      </div>
      {!qcoinHidden && (
        <>
          <div className={`dismantle-preview${preview !== null && preview < 0 ? ' warning' : ''}`}>
            {dismantleInput.trim() === '' ? (
              <span>还没有填写分解后总数，因此不计算分解所得 Q币。</span>
            ) : total === null ? (
              <span>分解后单颗 Q币总数需要填写非负整数。</span>
            ) : directSingle === null ? (
              <span>“Q币 · 单颗”的掉落数量不是有效整数，无法计算分解所得。</span>
            ) : preview !== null && preview < 0 ? (
              <span>
                分解后总数 {total.toLocaleString('zh-CN')} 小于本局单颗掉落{' '}
                {directSingle.toLocaleString('zh-CN')}，请检查输入。
              </span>
            ) : (
              <strong>
                分解所得 = {total.toLocaleString('zh-CN')} −{' '}
                {directSingle.toLocaleString('zh-CN')} ={' '}
                {preview!.toLocaleString('zh-CN')} 单颗 Q币
              </strong>
            )}
          </div>
          <p className="hunt-extras-explain">
            只统计单颗 Q币。×10、×100 不参与减法，但仍计入 Q币合计。
            分解所得会加入本局 Q币总数，并在确认结算时自动加到“现有资源”的单颗 Q币。
          </p>
        </>
      )}
    </div>
  );
}
