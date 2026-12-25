import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import type {
  CatalogResponse,
  InventoryChangeInput,
  InventoryConsumptionDetail,
  InventoryResponse,
  OcrExpResult,
  ResourceLedgerResponse,
  ResourceView,
  StatsResponse,
} from '../../shared/types.ts';
import {
  DEFAULT_EXP_TABLE,
  carryExpLevel,
  expProgressFor,
  type ExpTableEntry,
} from '../../shared/exp.ts';
import { api, errorMessage } from '../api.ts';
import { prepareExpScreenshot } from '../expImport.ts';
import { Icon } from '../icons.tsx';
import { ResourceIcon } from '../components/ResourceIcon.tsx';
import { InventoryLedger } from '../components/InventoryLedger.tsx';
import {
  BackpackImport,
  type BackpackRecognizedItem,
} from '../components/BackpackImport.tsx';
import {
  ALLOTMENT_CARD_GOLD_PER_CARD,
  manualConsumptionAction,
} from '../../shared/consumption.ts';
import {
  BOSS_CHAOTIC_BOX_CHOICES,
  BOSS_CHAOTIC_BOX_RESOURCE_ID,
  BOSS_GIANT_MASS_QCOIN_VALUE,
  BOSS_GIANT_MASS_RESOURCE_ID,
} from '../../shared/boss.ts';
import { formatQuantity, lootKey } from '../loot.ts';
import { efficiencyFromStats, formatGoalDuration } from '../goals.ts';
import {
  ErrorBlock,
  LoadingBlock,
  Modal,
  useToast,
} from '../ui.tsx';
import {
  formatDateTime,
  normalizeCountInput,
  parseCountInput,
  parsePercentToMillionths,
  percentMillionthsToInput,
} from '../utils.ts';

interface InventoryForm {
  values: Record<string, string>;
  expValue: string;
  expPercent: string;
  expLevel: string;
}

interface OcrPreviewState {
  originalUrl: string;
  processedDataUrl: string;
  result: OcrExpResult;
}

function formFromInventory(response: InventoryResponse): InventoryForm {
  const values: Record<string, string> = {};
  let expValue = '';
  let expPercent = '';
  let expLevel = '1';
  for (const entry of response.entries) {
    if (entry.resourceId === 'exp') {
      expValue = String(entry.quantity);
      expPercent = percentMillionthsToInput(entry.percentMillionths);
    } else {
      values[lootKey(entry.resourceId, entry.variantId)] = String(entry.quantity);
    }
  }
  expLevel = String(response.expLevel ?? 1);
  return { values, expValue, expPercent, expLevel };
}

export function InventoryPage({ catalog }: { catalog: CatalogResponse }) {
  const toast = useToast();
  const [inventory, setInventory] = useState<InventoryResponse | null>(null);
  const [form, setForm] = useState<InventoryForm>({
    values: {},
    expValue: '',
    expPercent: '',
    expLevel: '1',
  });
  const [baseline, setBaseline] = useState<InventoryForm>({
    values: {},
    expValue: '',
    expPercent: '',
    expLevel: '1',
  });
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [ledger, setLedger] = useState<ResourceLedgerResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrPreview, setOcrPreview] = useState<OcrPreviewState | null>(null);
  const [consumingResource, setConsumingResource] = useState<ResourceView | null>(
    null,
  );
  const fileRef = useRef<HTMLInputElement>(null);

  const applyInventory = useCallback((response: InventoryResponse) => {
    const next = formFromInventory(response);
    setInventory(response);
    setForm(next);
    setBaseline(next);
    setDirty(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, nextStats, nextLedger] = await Promise.all([
        api<InventoryResponse>('/api/inventory'),
        api<StatsResponse>('/api/stats?precision=6'),
        api<ResourceLedgerResponse>('/api/inventory/ledger'),
      ]);
      applyInventory(data);
      setStats(nextStats);
      setLedger(nextLedger);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [applyInventory]);

  useEffect(() => {
    void load();
  }, [load]);

  const recorded = useMemo(
    () => new Set((inventory?.entries ?? []).map((entry) => entry.resourceId)),
    [inventory],
  );
  const hidden = useMemo(
    () => new Set(catalog.settings.hiddenResourceIds),
    [catalog.settings.hiddenResourceIds],
  );
  const resources = useMemo(
    () =>
      catalog.resources
        .filter(
          (resource) =>
            !hidden.has(resource.id) &&
            resource.kind !== 'exp' &&
            ((resource.active && resource.scopes.length > 0) ||
              recorded.has(resource.id)),
        )
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [catalog.resources, recorded, hidden],
  );
  const categories = useMemo(
    () => new Map(catalog.categories.map((category) => [category.id, category.name])),
    [catalog.categories],
  );
  const expResource = catalog.resources.find((resource) => resource.id === 'exp');
  const expIcon = expResource?.icon ?? 'exp.png';
  const expHidden = hidden.has('exp');
  const expLevelNumber = Number(form.expLevel);
  const expAmount =
    form.expValue.trim() === '' ? null : parseCountInput(form.expValue);
  const expProgress = useMemo(
    () =>
      expProgressFor(
        Number.isInteger(expLevelNumber) ? expLevelNumber : 0,
        expAmount,
        DEFAULT_EXP_TABLE,
      ),
    [expLevelNumber, expAmount],
  );
  const expHourlyEfficiency = useMemo(() => {
    if (!stats) return null;
    const efficiency = efficiencyFromStats(stats).get('exp');
    if (!efficiency || efficiency.samples <= 0 || efficiency.seconds <= 0) {
      return null;
    }
    return (efficiency.quantity * 3600) / efficiency.seconds;
  }, [stats]);
  const expPercentLabel =
    expProgress.percent === null
      ? '—'
      : `${expProgress.percent.toLocaleString('zh-CN', {
          maximumFractionDigits: 2,
        })}%`;
  const expPercentDisplay = expAmount === null ? '—' : expPercentLabel;
  let expEstimate = '—';
  if (expProgress.maxLevel) {
    expEstimate = '已达最高等级';
  } else if (expProgress.required === null) {
    expEstimate = '内置经验表未覆盖当前等级';
  } else if (expProgress.reached) {
    expEstimate = '已满足升级条件';
  } else if (expAmount === null) {
    expEstimate = '填写当前经验后估算';
  } else if (expHourlyEfficiency === null || expHourlyEfficiency <= 0) {
    expEstimate = '样本不足，暂无法估算';
  } else {
    expEstimate = `约 ${formatGoalDuration(
      ((expProgress.remaining ?? 0) / expHourlyEfficiency) * 3600,
    )}`;
  }
  const needle = search.trim().toLowerCase();
  const visible = resources.filter(
    (resource) =>
      !needle ||
      resource.name.toLowerCase().includes(needle) ||
      resource.aliases.toLowerCase().includes(needle) ||
      (categories.get(resource.category) ?? '').includes(needle),
  );
  const backpackAllowedIds = useMemo(
    () => resources.map((resource) => resource.id),
    [resources],
  );

  function applyBackpackItems(items: BackpackRecognizedItem[]) {
    setForm((current) => {
      const values = { ...current.values };
      for (const item of items) {
        values[lootKey(item.resourceId, item.variantId)] = String(item.quantity);
      }
      return { ...current, values };
    });
    setDirty(true);
    setError(null);
  }

  function markDirty() {
    setDirty(true);
    setError(null);
  }

  function setValue(key: string, value: string) {
    setForm((current) => ({
      ...current,
      values: { ...current.values, [key]: normalizeCountInput(value) },
    }));
    markDirty();
  }

  function resetExpValue() {
    if (form.expValue === '0') return;
    setForm((current) => ({ ...current, expValue: '0' }));
    markDirty();
  }

  function advanceExpLevel() {
    setError(null);
    const currentLevel = Number(form.expLevel);
    if (!Number.isInteger(currentLevel) || currentLevel < 1) {
      setError('当前等级必须是正整数。');
      return;
    }
    if (expAmount === null) {
      setError('请先填写当前等级内经验值。');
      return;
    }
    const requirement = (level: number) =>
      DEFAULT_EXP_TABLE.find((entry) => entry.level === level)?.expRequired;
    const currentRequirement = requirement(currentLevel);
    if (currentRequirement === undefined) {
      setError('内置经验表未覆盖该等级（内置范围 Lv.1–300）。');
      return;
    }
    if (currentRequirement <= 0) {
      setError('已达到内置经验表最高等级 Lv.300。');
      return;
    }
    const carried = carryExpLevel(currentLevel, expAmount, DEFAULT_EXP_TABLE);
    if (!carried.moved) {
      setError(
        carried.nextLevelMissing
          ? '内置经验表未覆盖下一级，请手动修改当前等级并核对当前等级内经验。'
          : '当前经验尚未达到升级所需经验。',
      );
      return;
    }
    const level = carried.level;
    const exp = carried.expInLevel;
    setForm((current) => ({
      ...current,
      expLevel: String(level),
      expValue: String(exp),
    }));
    markDirty();
    toast(
      `已自动进位到 Lv.${level}，扣除所需经验后剩余 ${exp.toLocaleString('zh-CN')}。`,
      'info',
    );
  }

  function refresh() {
    if (dirty && !window.confirm('放弃尚未保存的手动修改，重新读取现有资源？')) return;
    void load();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const changes: InventoryChangeInput[] = [];

    for (const resource of resources) {
      if (resource.kind === 'qcoin') {
        for (const variant of resource.variants) {
          const key = lootKey(resource.id, variant.id);
          const raw = (form.values[key] ?? '').trim();
          const base = (baseline.values[key] ?? '').trim();
          if (raw === base) continue;
          if (raw === '') {
            changes.push({
              resourceId: resource.id,
              variantId: variant.id,
              quantity: null,
            });
            continue;
          }
          const quantity = parseCountInput(raw);
          if (quantity === null) {
            setError(`“${resource.name} · ${variant.label}”的现有数量必须是非负整数，或留空表示未记录。`);
            return;
          }
          changes.push({
            resourceId: resource.id,
            variantId: variant.id,
            quantity,
          });
        }
      } else {
        const key = lootKey(resource.id);
        const raw = (form.values[key] ?? '').trim();
        const base = (baseline.values[key] ?? '').trim();
        if (raw === base) continue;
        if (raw === '') {
          changes.push({ resourceId: resource.id, quantity: null });
          continue;
        }
        const quantity = parseCountInput(raw);
        if (quantity === null) {
          setError(`“${resource.name}”的现有数量必须是非负整数，或留空表示未记录。`);
          return;
        }
        changes.push({ resourceId: resource.id, quantity });
      }
    }

    let expLevelToSave: number | undefined;
    if (!expHidden) {
      const level = Number(form.expLevel);
      if (!Number.isInteger(level) || level < 1 || level > 10_000) {
        setError('当前等级必须是 1–10000 的整数。');
        return;
      }
      expLevelToSave = level;
      const amountText = form.expValue.trim();
      if (amountText !== baseline.expValue.trim()) {
        if (amountText === '') {
          changes.push({ resourceId: 'exp', quantity: null });
        } else {
          const quantity = parseCountInput(amountText);
          if (quantity === null) {
            setError('当前等级内经验值必须是非负整数。');
            return;
          }
          changes.push({
            resourceId: 'exp',
            quantity,
            percentMillionths: null,
          });
        }
      }
    }

    const expLevelChanged =
      expLevelToSave !== undefined &&
      expLevelToSave !== Number(baseline.expLevel);
    if (changes.length === 0 && !expLevelChanged) {
      setDirty(false);
      toast('没有修改需要保存。', 'info');
      return;
    }
    setBusy(true);
    try {
      const updated = await api<InventoryResponse>('/api/inventory', {
        method: 'PATCH',
        body: {
          entries: changes,
          ...(expLevelToSave === undefined ? {} : { expLevel: expLevelToSave }),
        },
      });
      applyInventory(updated);
      setLedger(await api<ResourceLedgerResponse>('/api/inventory/ledger'));
      window.dispatchEvent(new Event('quanah-craze:inventory-change'));
      toast('现有资源已保存。');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function afterConsume() {
    setConsumingResource(null);
    await load();
    window.dispatchEvent(new Event('quanah-craze:inventory-change'));
  }

  async function handleScreenshot(file: File) {
    setOcrBusy(true);
    let originalUrl: string | null = null;
    try {
      const prepared = await prepareExpScreenshot(file);
      originalUrl = prepared.originalUrl;
      const result = await api<OcrExpResult>('/api/ocr/exp', {
        method: 'POST',
        body: { imageDataUrl: prepared.processedDataUrl },
      });
      if (ocrPreview) URL.revokeObjectURL(ocrPreview.originalUrl);
      setOcrPreview({
        originalUrl: prepared.originalUrl,
        processedDataUrl: prepared.processedDataUrl,
        result,
      });
    } catch (caught) {
      if (originalUrl) URL.revokeObjectURL(originalUrl);
      toast(errorMessage(caught), 'error');
    } finally {
      setOcrBusy(false);
    }
  }

  function chooseScreenshot(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void handleScreenshot(file);
  }

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (ocrPreview || ocrBusy) return;
      const item = [...(event.clipboardData?.items ?? [])].find(
        (entry) => entry.kind === 'file' && entry.type.startsWith('image/'),
      );
      if (!item) return;
      const file = item.getAsFile();
      if (!file) return;
      event.preventDefault();
      void handleScreenshot(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [ocrPreview, ocrBusy]);

  if (loading && !inventory) {
    return <LoadingBlock label="正在读取现有资源…" />;
  }

  const updatedAt = inventory?.updatedAt ? formatDateTime(inventory.updatedAt) : '尚未记录';
  const recordedCount =
    new Set(
      inventory?.entries
        .filter((entry) => !hidden.has(entry.resourceId))
        .map((entry) => entry.resourceId) ?? [],
    ).size;

  return (
    <div className="page inventory-page">
      <header className="page-heading">
        <div>
          <div className="eyebrow">PLAYER HOLDINGS</div>
          <h1>你手上，现在有什么。</h1>
          <p>
            每局确认结算时，已记录的物品、经验值和分解所得 Q币会自动加入这里；之后消耗、出售或使用也可以在下方手动调整当前数量。
          </p>
        </div>
        <button className="button button-quiet" onClick={refresh}>
          <Icon name="rotate" size={17} /> 刷新现有资源
        </button>
      </header>

      {error && <ErrorBlock message={error} />}

      <section className="inventory-overview">
        <div className="summary-tile">
          <span>已有记录的项目</span>
          <strong>{recordedCount}</strong>
          <small>Q币按面额合并为一项</small>
        </div>
        {!expHidden && (
          <div className="summary-tile">
            <span>当前经验值</span>
            <strong className="inventory-exp-title">
              {form.expValue === '' ? '—' : Number(form.expValue).toLocaleString('zh-CN')}
            </strong>
            <small>
              Lv.{form.expLevel || '—'} · 进度 {expPercentDisplay}
            </small>
          </div>
        )}
        <div className="summary-tile">
          <span>最近更新</span>
          <strong className="inventory-updated-title">{updatedAt}</strong>
          <small>结算、手动保存或截图导入后更新</small>
        </div>
      </section>

      {!expHidden && (
      <section className="card exp-card">
        <div className="exp-card-head">
          <span className="exp-icon">
            <img src={`/item-icons/${expIcon}`} alt="" width={46} height={46} />
          </span>
          <div>
            <div className="eyebrow">EXPERIENCE</div>
            <h2>经验值</h2>
            <p>截图识别是可选的辅助：结果会先填入下面，确认后再保存；识别有误时可以手动改。</p>
          </div>
        </div>
        <div className="exp-card-grid">
          <label className="field-block">
            <span className="field-label">当前等级</span>
            <input
              aria-label="当前等级"
              inputMode="numeric"
              autoComplete="off"
              placeholder="例如 260"
              value={form.expLevel}
              onChange={(event) => {
                setForm((current) => ({
                  ...current,
                  expLevel: event.target.value.replace(/\D/g, ''),
                }));
                markDirty();
              }}
            />
          </label>
          <label className="field-block">
            <span className="field-label">当前等级内经验值</span>
            <input
              aria-label="当前等级内经验值"
              inputMode="numeric"
              autoComplete="off"
              placeholder="未记录"
              value={form.expValue}
              onChange={(event) => {
                setForm((current) => ({
                  ...current,
                  expValue: normalizeCountInput(event.target.value),
                }));
                markDirty();
              }}
            />
          </label>
          <div className="exp-screenshot-action">
            <input
              ref={fileRef}
              id="exp-screenshot-file"
              className="sr-only"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={chooseScreenshot}
            />
            <button
              type="button"
              className="button button-quiet button-large"
              onClick={() => fileRef.current?.click()}
              disabled={ocrBusy}
            >
              <Icon name="camera" size={18} />
              {ocrBusy ? '正在识别…' : '上传经验值截图'}
            </button>
            <small>也可以直接按 Ctrl+V 粘贴截图。建议只截经验条的一行。</small>
          </div>
        </div>
        <div className="exp-progress-grid" aria-label="升级进度">
          <div>
            <span>升级所需经验</span>
            <strong>
              {expProgress.required === null
                ? '未覆盖'
                : formatQuantity(expProgress.required)}
            </strong>
          </div>
          <div>
            <span>升级进度</span>
            <strong>{expAmount === null ? '—' : expPercentLabel}</strong>
          </div>
          <div>
            <span>剩余经验</span>
            <strong>
              {expProgress.remaining === null || expAmount === null
                ? '—'
                : formatQuantity(expProgress.remaining)}
            </strong>
          </div>
          <div>
            <span>预计升级时间</span>
            <strong className="exp-estimate-value">{expEstimate}</strong>
          </div>
        </div>
        {!expProgress.covered && (
          <div className="exp-progress-note">
            内置经验表未覆盖该等级（内置范围 Lv.1–300）。
          </div>
        )}
        {expProgress.maxLevel && (
          <div className="exp-progress-note">
            已达到内置经验表最高等级 Lv.300，无需继续升级。
          </div>
        )}
        {expProgress.reached && (
          <div className="exp-ready-note">
            <Icon name="check" size={16} />
            <strong>已满足升级条件 · 经验已满</strong>
            <span>
              {expProgress.nextLevelAvailable
                ? '可使用“更新等级”自动进位，并扣除当前等级所需经验。'
                : '内置经验表未覆盖下一级，请手动修改当前等级并核对当前等级内经验。'}
            </span>
          </div>
        )}
        <div className="exp-level-actions">
          <button
            type="button"
            className="button button-quiet"
            onClick={advanceExpLevel}
            disabled={!expProgress.reached || expAmount === null}
          >
            更新等级
          </button>
          <button
            type="button"
            className="button button-quiet"
            onClick={resetExpValue}
            disabled={form.expValue === '0'}
          >
            重置当前经验
          </button>
          {expResource && manualConsumptionAction(expResource) && (
            <button
              type="button"
              className="button button-quiet"
              aria-label="使用 经验值"
              onClick={() => setConsumingResource(expResource)}
            >
              使用经验值
            </button>
          )}
          <span>
            预计升级时间使用已完成记录的经验每小时效率；每局获得经验仍写入历史统计，不会因重置当前经验而清零。
          </span>
        </div>
      </section>
      )}

      <form className="card inventory-card" onSubmit={save}>
        <div className="inventory-toolbar">
          <div>
            <div className="eyebrow">CURRENT STOCK</div>
            <h2>物品与货币</h2>
            <p className="helper-text">
              这里是你此刻持有的数量，不是历史累计。空白 = 未记录；输入 0 才是明确为零；清空并保存会移除该记录。
            </p>
            <p className="inventory-ledger-note">
              历史累计总获取与总消耗只统计已确认记录；手动调整库存或初始补录只影响“当前剩余”，不会计入历史获取。
            </p>
          </div>
          <label className="search-box compact">
            <Icon name="search" size={17} />
            <input
              aria-label="搜索现有资源"
              placeholder="搜索现有资源"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
        {visible.length === 0 ? (
          <div className="loot-empty">
            {resources.length === 0 && hidden.size > 0
              ? '当前道具已全部隐藏，请到“设置与备份”中重新显示。'
              : '没有找到匹配的物品。'}
          </div>
        ) : (
          <div className="inventory-list">
            {visible.map((resource) => (
              <InventoryRow
                key={resource.id}
                resource={resource}
                category={categories.get(resource.category) ?? '其他'}
                form={form}
                setValue={setValue}
                ledger={ledger}
                onConsume={setConsumingResource}
              />
            ))}
          </div>
        )}
        <div className="inventory-import-tools">
          <div>
            <strong>背包截图识别</strong>
            <small>
              本机离线匹配背包槽位：Q币三规格共用同一图标，按行优先映射单颗 → ×10 → ×100；1–2 个槽位时在确认区指定规格。
            </small>
          </div>
          <BackpackImport
            catalog={catalog}
            allowedResourceIds={backpackAllowedIds}
            onApply={applyBackpackItems}
            triggerLabel="背包截图识别"
          />
        </div>
        <div className="inventory-save-bar">
          <div className="save-state">
            {dirty ? (
              <>
                <span className="unsaved-dot" /> 有尚未保存的手动修改
              </>
            ) : (
              <>
                <Icon name="check" size={15} /> 现有资源与已保存内容一致
              </>
            )}
          </div>
          <button className="button button-primary button-large" type="submit" disabled={busy || !dirty}>
            <Icon name="save" size={17} /> {busy ? '正在保存…' : '保存现有资源'}
          </button>
        </div>
      </form>

      <div className="stats-footnote">
        <Icon name="info" size={17} />
        <p>
          自动累加只发生在“确认结算”的那一刻：已记录的直接掉落、经验值和分解所得 Q币会被加入；
          Q币仍可按三种规格分别录入，自动按面额合并为单颗总数；分解所得计入单颗规格后再并入总数。
          <b>空白但未记录的物品不会当作 0</b>。
          手动改动是覆盖当前数量，不会改动历史记录或均产。
          升级前已经确认的历史局不会追溯累加，第一次使用请按当前实际持有量手动补录。
        </p>
      </div>

      {ocrPreview && (
        <OcrDialog
          preview={ocrPreview}
          level={
            Number.isInteger(expLevelNumber) && expLevelNumber >= 1
              ? expLevelNumber
              : 1
          }
          table={DEFAULT_EXP_TABLE}
          onClose={() => {
            URL.revokeObjectURL(ocrPreview.originalUrl);
            setOcrPreview(null);
          }}
          onApply={(amount) => {
            setForm((current) => ({
              ...current,
              expValue: amount,
            }));
            markDirty();
            URL.revokeObjectURL(ocrPreview.originalUrl);
            setOcrPreview(null);
            toast('识别建议已填入，请对照截图核对后保存现有资源。', 'info');
          }}
        />
      )}
      {consumingResource && inventory && (
        <ConsumeDialog
          resource={consumingResource}
          inventory={inventory}
          onClose={() => setConsumingResource(null)}
          onConsumed={afterConsume}
        />
      )}
    </div>
  );
}

function InventoryRow({
  resource,
  category,
  form,
  setValue,
  ledger,
  onConsume,
}: {
  resource: ResourceView;
  category: string;
  form: InventoryForm;
  setValue: (key: string, value: string) => void;
  ledger: ResourceLedgerResponse | null;
  onConsume: (resource: ResourceView) => void;
}) {
  let qcoinTotal = 0;
  let qcoinHasAny = false;
  let qcoinInvalid = false;
  if (resource.kind === 'qcoin') {
    for (const variant of resource.variants) {
      const raw = (form.values[lootKey(resource.id, variant.id)] ?? '').trim();
      if (raw === '') continue;
      qcoinHasAny = true;
      const quantity = parseCountInput(raw);
      if (quantity === null) {
        qcoinInvalid = true;
      } else {
        qcoinTotal += quantity * variant.faceValue;
      }
    }
  }
  const action = manualConsumptionAction(resource);
  return (
    <div className="inventory-row">
      <div className="inventory-row-main">
      <ResourceIcon resource={resource} size={36} className="loot-icon" />
      <div className="inventory-identity">
        <strong>{resource.name}</strong>
        <div className="loot-meta">
          <span>{category}</span>
          {!resource.active && <span>已归档</span>}
        </div>
      </div>
      <div className="inventory-quantities">
        {resource.kind === 'qcoin' ? (
          <div className="qcoin-inventory-block">
            <div className="qcoin-inputs">
              {resource.variants.map((variant) => (
                <label className="qty-field small" key={variant.id}>
                  <span className="variant-label">
                    {variant.icon && (
                      <img
                        src={`/item-icons/${variant.icon}`}
                        alt=""
                        width={20}
                        height={20}
                      />
                    )}
                    {variant.label}
                  </span>
                  <input
                    aria-label={`现有 ${resource.name} ${variant.label}`}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="—"
                    value={form.values[lootKey(resource.id, variant.id)] ?? ''}
                    onChange={(event) =>
                      setValue(lootKey(resource.id, variant.id), event.target.value)
                    }
                  />
                </label>
              ))}
            </div>
            <span className="qcoin-merged-total">
              {qcoinInvalid
                ? '合计 待检查'
                : qcoinHasAny
                  ? `合计 ${formatQuantity(qcoinTotal)} Q币`
                  : '合计 未记录'}
            </span>
          </div>
        ) : (
          <label className="qty-field">
            <span className="sr-only">{resource.name} 现有数量</span>
            <input
              aria-label={`现有 ${resource.name} 数量`}
              inputMode="numeric"
              autoComplete="off"
              placeholder="未记录"
              value={form.values[lootKey(resource.id)] ?? ''}
              onChange={(event) => setValue(lootKey(resource.id), event.target.value)}
            />
          </label>
        )}
      </div>
      {action && (
        <button
          type="button"
          className="button button-quiet inventory-consume-button"
          aria-label={`${action === 'lost' ? '丢失' : '使用'} ${resource.name}`}
          onClick={() => onConsume(resource)}
        >
          {action === 'lost' ? '丢失' : '使用'}
        </button>
      )}
      </div>
      <InventoryLedger resource={resource} ledger={ledger} />
    </div>
  );
}

function ConsumeDialog({
  resource,
  inventory,
  onClose,
  onConsumed,
}: {
  resource: ResourceView;
  inventory: InventoryResponse;
  onClose: () => void;
  onConsumed: () => Promise<void>;
}) {
  const toast = useToast();
  const action = manualConsumptionAction(resource);
  const [quantity, setQuantity] = useState('');
  const [rewardResourceId, setRewardResourceId] = useState<string>(
    BOSS_CHAOTIC_BOX_CHOICES[0]?.resourceId ?? '',
  );
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  if (!action) return null;
  const held =
    inventory.entries.find(
      (entry) =>
        entry.resourceId === resource.id && entry.variantId === null,
    )?.quantity ?? 0;
  const label = action === 'lost' ? '丢失' : '使用';
  const allotment = resource.id === 'allotment-card';
  const chaoticBox = resource.id === BOSS_CHAOTIC_BOX_RESOURCE_ID;
  const giantMass = resource.id === BOSS_GIANT_MASS_RESOURCE_ID;
  const parsedQuantity = parseCountInput(quantity);
  const goldPreview =
    allotment && parsedQuantity !== null
      ? parsedQuantity * ALLOTMENT_CARD_GOLD_PER_CARD
      : null;
  const qcoinRewardPreview =
    giantMass && parsedQuantity !== null
      ? parsedQuantity * BOSS_GIANT_MASS_QCOIN_VALUE
      : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDialogError(null);
    const parsed = parseCountInput(quantity);
    if (parsed === null || parsed < 1) {
      setDialogError(`${label}数量必须是大于 0 的整数。`);
      return;
    }
    if (parsed > held) {
      setDialogError(`不能${label}超过当前持有量 ${held.toLocaleString('zh-CN')}。`);
      return;
    }
    if (chaoticBox && !rewardResourceId) {
      setDialogError('请先从 7 项中手动选择 1 件作为本次开箱获得的物品。');
      return;
    }
    setBusy(true);
    try {
      const result = await api<InventoryConsumptionDetail>('/api/inventory/consume', {
        method: 'POST',
        body: {
          resourceId: resource.id,
          quantity: parsed,
          action,
          ...(chaoticBox ? { rewardResourceId } : {}),
        },
      });
      toast(
        `${result.note}：${resource.name}${result.variantLabel ? ` · ${result.variantLabel}` : ''} × ${result.quantity.toLocaleString('zh-CN')}${result.goldGained ? `，金币 +${result.goldGained.toLocaleString('zh-CN')}` : ''}${
          result.rewardResourceId && result.rewardQuantity !== null
            ? `，获得 ${result.rewardResourceName ?? result.rewardResourceId} × ${result.rewardQuantity.toLocaleString('zh-CN')}`
            : ''
        }。`,
      );
      await onConsumed();
    } catch (caught) {
      setDialogError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      title={`${label} ${resource.name}`}
      eyebrow="MANUAL CONSUMPTION"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="button button-quiet"
            onClick={onClose}
            disabled={busy}
          >
            取消
          </button>
          <button
            type="submit"
            form="inventory-consume-form"
            className="button button-primary"
            disabled={busy}
          >
            {busy ? '正在保存…' : `确认${label}`}
          </button>
        </>
      }
    >
      <form
        id="inventory-consume-form"
        className="dialog-form"
        onSubmit={(event) => void submit(event)}
      >
        <p className="modal-lead">
          只减少当前持有量，不会冲减“历史累计总获取”。确认后会写入消耗详情：
          {allotment ? '使用分配卡换取金币（同时记录金币兑换获取）' : action === 'lost' ? '手动丢失' : '手动使用'}。
          {(chaoticBox || giantMass) && ' 开箱 / 使用得到的奖励会加入现有资源，并记录为奖励获取。'}
        </p>
        {allotment && (
          <div className="inline-warning allotment-exchange-note">
            每张分配卡自动增加 <strong>2,500,000 金币</strong>；多张按倍数累加。
            {goldPreview !== null && (
              <>
                {' '}本次预计增加金币{' '}
                <strong>{goldPreview.toLocaleString('zh-CN')}</strong>。
              </>
            )}
          </div>
        )}
        {chaoticBox && (
          <div className="inline-warning special-reward-note">
            <p>
              <strong>混沌漆黑饰品箱不是系统随机分配。</strong>
              请按本次实际开出的物品手动自选 1 件；本次使用的每个箱子都使所选物品数量 +1。
              {parsedQuantity !== null && parsedQuantity > 1 && ' 若各箱选择不同，请分批使用记录。'}
            </p>
            <label className="field-block">
              <span className="field-label">本次开箱获得（7 选 1）</span>
              <select
                aria-label="混沌漆黑饰品箱自选奖励"
                value={rewardResourceId}
                onChange={(event) => setRewardResourceId(event.target.value)}
              >
                {BOSS_CHAOTIC_BOX_CHOICES.map((choice) => (
                  <option key={choice.resourceId} value={choice.resourceId}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {giantMass && (
          <div className="inline-warning special-reward-note">
            <p>
              巨型奎纳水晶块：每个使用后获得 <strong>Quanah Crystal ×100</strong>，按 Q币 ×100 规格入账。
              {qcoinRewardPreview !== null && (
                <> 本次预计获得 <strong>{qcoinRewardPreview.toLocaleString('zh-CN')} Q币</strong>。</>
              )}
            </p>
          </div>
        )}
        <label className="field-block">
          <span className="field-label">
            {label}数量{' '}
            <small>
              当前持有 {held.toLocaleString('zh-CN')}
            </small>
          </span>
          <input
            aria-label={`${label}数量`}
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            placeholder="输入正整数"
            value={quantity}
            onChange={(event) => setQuantity(normalizeCountInput(event.target.value))}
          />
        </label>
        {dialogError && (
          <div className="inline-error" role="alert">
            {dialogError}
          </div>
        )}
      </form>
    </Modal>
  );
}

function OcrDialog({
  preview,
  level,
  table,
  onClose,
  onApply,
}: {
  preview: OcrPreviewState;
  level: number;
  table: ExpTableEntry[];
  onClose: () => void;
  onApply: (amount: string) => void;
}) {
  const [amount, setAmount] = useState(
    preview.result.expValue === null ? '' : String(preview.result.expValue),
  );
  const [percent, setPercent] = useState(
    percentMillionthsToInput(preview.result.percentMillionths),
  );
  const [error, setError] = useState<string | null>(null);
  const normalizedAmount = amount.replace(/[,\s，]/g, '');
  const parsedAmount =
    normalizedAmount === '' ? null : parseCountInput(normalizedAmount);
  const computed =
    parsedAmount === null
      ? null
      : expProgressFor(level, parsedAmount, table);
  const parsedPercent = parsePercentToMillionths(percent);
  const ocrPercent =
    parsedPercent !== null && !Number.isNaN(parsedPercent)
      ? parsedPercent / 1_000_000
      : null;
  const difference =
    computed?.percent !== null &&
    computed?.percent !== undefined &&
    ocrPercent !== null
      ? Math.abs(computed.percent - ocrPercent)
      : null;

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const amountText = amount.replace(/[,\s，]/g, '');
    if (amountText !== '' && parseCountInput(amountText) === null) {
      setError('经验值必须是非负整数，或留空表示未识别。');
      return;
    }
    const parsedPercent = parsePercentToMillionths(percent);
    if (parsedPercent !== null && Number.isNaN(parsedPercent)) {
      setError('经验进度百分比必须在 0–100% 之间，最多保留 6 位小数。');
      return;
    }
    if (amountText === '' && percent.trim() !== '') {
      setError('没有识别到经验值时，请手动填写经验值，或清空百分比。');
      return;
    }
    if (amountText === '' && percent.trim() === '') {
      setError('没有识别到可用的经验值，请对照原图手动填写。');
      return;
    }
    onApply(amountText === '' ? '' : String(parseCountInput(amountText)));
  }

  return (
    <Modal
      open
      wide
      title="核对经验值截图识别"
      eyebrow="SCREENSHOT IMPORT · OCR"
      onClose={onClose}
      footer={
        <>
          <button className="button button-quiet" onClick={onClose}>
            改用手动填写
          </button>
          <button
            className="button button-primary"
            type="submit"
            form="ocr-exp-form"
          >
            应用到编辑区
          </button>
        </>
      }
    >
      <div className="ocr-preview-wrap">
        <img
          className="ocr-original"
          src={preview.originalUrl}
          alt="上传的经验值截图"
        />
      </div>
      <div className="inline-warning">
        自动识别只是辅助，像素字体可能把个别数字认错（例如 3 和 2、8 和 2）。
        请一定对照上面的原图确认下面的数值，再应用到现有资源。
      </div>
      <form id="ocr-exp-form" className="dialog-form ocr-form" onSubmit={apply}>
        <div className="dialog-grid">
          <label className="field-block">
            <span className="field-label">识别到的经验值</span>
            <input
              aria-label="识别到的经验值"
              inputMode="numeric"
              value={amount}
              placeholder="未识别"
              onChange={(event) => setAmount(normalizeCountInput(event.target.value))}
            />
          </label>
          <label className="field-block">
            <span className="field-label">识别到的升级进度</span>
            <div className="input-with-suffix">
              <input
                aria-label="识别到的升级进度"
                inputMode="decimal"
                value={percent}
                placeholder="未识别"
                onChange={(event) => setPercent(event.target.value)}
              />
              <span>%</span>
            </div>
          </label>
        </div>
        <div className="ocr-recalc-note">
          {computed === null ? (
            <span>填写或识别经验值后，会按内置等级经验表自动重算升级进度。</span>
          ) : computed.required === null ? (
            <span>
              当前等级 Lv.{level} 不在内置经验表中，无法自动重算百分比；将只采用经验值。
            </span>
          ) : (
            <>
              <strong>
                按 Lv.{level} 与内置经验表重算：{computed.percent!.toLocaleString('zh-CN', {
                  maximumFractionDigits: 2,
                })}%
              </strong>
              <span>
                升级所需经验 {computed.required.toLocaleString('zh-CN')}，剩余{' '}
                {computed.remaining!.toLocaleString('zh-CN')}；
                {ocrPercent === null
                  ? ' OCR 未识别到百分比。'
                  : difference !== null && difference > 0.05
                    ? ` 与 OCR 的 ${ocrPercent}% 不一致，相差 ${difference.toLocaleString('zh-CN', {
                        maximumFractionDigits: 2,
                      })} 个百分点，请核对等级或内置经验表。`
                    : ` 与 OCR 的 ${ocrPercent}% 基本一致。`}
              </span>
            </>
          )}
        </div>
        <div className="ocr-raw">
          <span>OCR 原文</span>
          <code>{preview.result.rawText || '（没有读到文字）'}</code>
        </div>
        <details className="ocr-details">
          <summary>查看处理后的识别图</summary>
          <img src={preview.processedDataUrl} alt="用于识别的黑白处理图" />
        </details>
        {error && <div className="inline-error" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}
