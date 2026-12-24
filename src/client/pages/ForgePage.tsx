import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogResponse, InventoryResponse } from '../../shared/types.ts';
import {
  DEFAULT_GENERIC_EQUIPMENT_IDS,
  FORGE_TYPES,
  forgeTypeLabel,
  type ForgeEquipmentView,
  type ForgeRecordView,
  type ForgeStatsFilters,
  type ForgeStatsResponse,
  type ForgeType,
} from '../../shared/forge.ts';
import { api, downloadFile, errorMessage } from '../api.ts';
import { ForgeEquipmentAvatar } from '../components/ForgeEquipmentAvatar.tsx';
import { ForgeEquipmentSelect } from '../components/ForgeEquipmentSelect.tsx';
import { Icon } from '../icons.tsx';
import { ErrorBlock, LoadingBlock, useToast } from '../ui.tsx';
import {
  formatDateTime,
  localDateInputValue,
  localDayAfterIso,
  localDayStartIso,
} from '../utils.ts';

interface ForgeFilterState extends Omit<ForgeStatsFilters, 'type'> {
  from: string;
  to: string;
  type: '' | ForgeType;
  hologramOnly: boolean;
}

interface NodeDraft {
  name: string;
  remaining: string;
}

function defaultNodes(type: ForgeType): NodeDraft[] {
  return [{ name: defaultNodeName(type, 0), remaining: '' }];
}

function defaultNodeName(type: ForgeType, index: number): string {
  if (type === 'spark') return '上火花';
  const suggestions =
    type === 'star'
      ? ['16星', '17', '18', '20', '21', '22']
      : ['假3', '真3', '超3', '极3', '第5段', '第6段'];
  return suggestions[index] ?? `第${index + 1}段`;
}

function forgeNodeHint(type: ForgeType): string {
  if (type === 'star') {
    return '上星最多 6 个节点；名称可按 16星、17、18、20、21、22 的顺序示例填写，也可自定义。';
  }
  if (type === 'potential') {
    return '洗潜能最多 6 个节点；名称可按 假3、真3、超3、极3 等示例填写，也可自定义。';
  }
  return '上火花仅 1 个节点，不设开关；留空不参与统计，也不影响总数。';
}

function buildForgeQuery(filters: ForgeFilterState): string {
  const query = new URLSearchParams();
  if (filters.from) query.set('from', localDayStartIso(filters.from));
  if (filters.to) query.set('to', localDayAfterIso(filters.to));
  if (filters.type) query.set('type', filters.type);
  if (filters.hologramOnly) query.set('hologramOnly', '1');
  return query.toString();
}

export function ForgePage({ catalog }: { catalog: CatalogResponse }) {
  const toast = useToast();
  const [equipment, setEquipment] = useState<ForgeEquipmentView[]>([]);
  const [records, setRecords] = useState<ForgeRecordView[]>([]);
  const [inventory, setInventory] = useState<InventoryResponse | null>(null);
  const [stats, setStats] = useState<ForgeStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statsReload, setStatsReload] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    equipmentId: '',
    type: 'star' as ForgeType,
    note: '',
  });
  const [nodes, setNodes] = useState<NodeDraft[]>(() => defaultNodes('star'));
  const [filters, setFilters] = useState<ForgeFilterState>({
    from: '',
    to: '',
    type: '',
    hologramOnly: false,
  });
  const [equipmentEditingId, setEquipmentEditingId] = useState<string | null>(null);
  const [equipmentName, setEquipmentName] = useState('');
  const [equipmentImage, setEquipmentImage] = useState<string | null>(null);
  const [equipmentHologram, setEquipmentHologram] = useState(false);
  const [equipmentCost, setEquipmentCost] = useState<'qcoin' | 'mapae-fragment'>('qcoin');
  const equipmentFileRef = useRef<HTMLInputElement>(null);

  const qcoinFace = useMemo(() => {
    const qcoin = catalog.resources.find((resource) => resource.id === 'qcoin');
    return new Map((qcoin?.variants ?? []).map((variant) => [variant.id, variant.faceValue]));
  }, [catalog.resources]);
  const qcoinTotal = useMemo(
    () =>
      (inventory?.entries ?? [])
        .filter((entry) => entry.resourceId === 'qcoin')
        .reduce(
          (sum, entry) => sum + entry.quantity * (qcoinFace.get(entry.variantId ?? '') ?? 1),
          0,
        ),
    [inventory, qcoinFace],
  );
  const mapaeTotal = useMemo(
    () =>
      (inventory?.entries ?? []).find(
        (entry) => entry.resourceId === 'mapae-fragment' && entry.variantId === null,
      )?.quantity ?? 0,
    [inventory],
  );
  const selectedEquipment = equipment.find((item) => item.id === form.equipmentId) ?? null;
  const maxNodes = FORGE_TYPES.find((item) => item.value === form.type)?.maxNodes ?? 6;
  const initialStock =
    selectedEquipment?.costResourceId === 'mapae-fragment' ? mapaeTotal : qcoinTotal;
  const query = useMemo(() => buildForgeQuery(filters), [filters]);

  const loadCore = useCallback(async () => {
    const [eq, rec, inv] = await Promise.all([
      api<{ equipment: ForgeEquipmentView[] }>('/api/forge/equipment'),
      api<{ records: ForgeRecordView[] }>('/api/forge/records'),
      api<InventoryResponse>('/api/inventory'),
    ]);
    setEquipment(eq.equipment);
    setRecords(rec.records);
    setInventory(inv);
    setForm((current) =>
      current.equipmentId || eq.equipment.length === 0
        ? current
        : { ...current, equipmentId: eq.equipment[0]!.id },
    );
  }, []);

  useEffect(() => {
    loadCore()
      .then(() => setError(null))
      .catch((caught) => setError(errorMessage(caught)))
      .finally(() => setLoading(false));
  }, [loadCore]);

  useEffect(() => {
    const controller = new AbortController();
    api<ForgeStatsResponse>(`/api/forge/stats?${query}`, { signal: controller.signal })
      .then(setStats)
      .catch((caught) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return;
        setError(errorMessage(caught));
      });
    return () => controller.abort();
  }, [query, statsReload]);

  function chooseType(type: ForgeType) {
    setForm((current) => ({ ...current, type }));
    setNodes(defaultNodes(type));
    toast(`已切换为${forgeTypeLabel(type)}，节点名称提示已同步切换。`, 'info');
  }

  function resetRecordForm() {
    setEditingId(null);
    setNodes(defaultNodes(form.type));
    setForm((current) => ({
      ...current,
      equipmentId: equipment[0]?.id ?? current.equipmentId,
      note: '',
    }));
  }

  function beginRecordEdit(record: ForgeRecordView) {
    setEditingId(record.id);
    setForm({ equipmentId: record.equipmentId, type: record.type, note: record.note });
    setNodes(
      record.nodes.map((node) => ({ name: node.name, remaining: String(node.remaining) })),
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function saveRecord(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!form.equipmentId) {
      setError('请先选择装备。');
      return;
    }
    const filled = nodes.filter((node) => node.remaining.trim() !== '');
    if (filled.length === 0) {
      setError('至少填写一个节点的使用后剩余数量。');
      return;
    }
    const payloadNodes = [];
    for (const node of filled) {
      const remaining = Number(node.remaining);
      if (!Number.isSafeInteger(remaining) || remaining < 0) {
        setError('使用后剩余数量必须是非负整数。');
        return;
      }
      payloadNodes.push({ name: node.name.trim(), remaining });
    }
    setBusy(true);
    try {
      if (editingId) {
        await api<ForgeRecordView>(`/api/forge/records/${editingId}`, {
          method: 'PATCH',
          body: { nodes: payloadNodes, note: form.note },
        });
        toast('强化记录已修正，库存已按新旧消耗差值调整。');
      } else {
        await api<ForgeRecordView>('/api/forge/records', {
          method: 'POST',
          body: {
            equipmentId: form.equipmentId,
            type: form.type,
            nodes: payloadNodes,
            note: form.note,
          },
        });
        toast('强化消耗已保存，并已从现有资源扣减。');
      }
      await loadCore();
      setStatsReload((value) => value + 1);
      resetRecordForm();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function deleteRecord(record: ForgeRecordView) {
    if (!window.confirm(`删除这条 ${record.equipmentName} · ${forgeTypeLabel(record.type)} 记录并回滚 ${record.totalConsumed} 消耗？`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/api/forge/records/${record.id}`, { method: 'DELETE' });
      await loadCore();
      setStatsReload((value) => value + 1);
      if (editingId === record.id) resetRecordForm();
      toast('强化记录已删除，消耗已回滚现有资源。');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function saveEquipment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = {
        name: equipmentName,
        image: equipmentImage,
        isHologram: equipmentHologram,
        costResourceId: equipmentCost,
      };
      if (equipmentEditingId) {
        await api(`/api/forge/equipment/${equipmentEditingId}`, {
          method: 'PATCH',
          body: payload,
        });
        toast('自定义装备已修改；历史记录仍保留原快照。');
      } else {
        await api('/api/forge/equipment', { method: 'POST', body: payload });
        toast('自定义装备已加入装备池。');
      }
      setEquipmentEditingId(null);
      setEquipmentName('');
      setEquipmentImage(null);
      setEquipmentHologram(false);
      setEquipmentCost('qcoin');
      await loadCore();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  function beginEquipmentEdit(item: ForgeEquipmentView) {
    setEquipmentEditingId(item.id);
    setEquipmentName(item.name);
    setEquipmentImage(item.image);
    setEquipmentHologram(item.isHologram);
    setEquipmentCost(item.costResourceId);
  }

  async function deleteEquipment(item: ForgeEquipmentView) {
    if (!window.confirm(`删除自定义装备“${item.name}”？已有强化记录的历史快照不会改变。`)) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/forge/equipment/${item.id}`, { method: 'DELETE' });
      if (equipmentEditingId === item.id) {
        setEquipmentEditingId(null);
        setEquipmentName('');
        setEquipmentImage(null);
        setEquipmentHologram(false);
      }
      await loadCore();
      toast('自定义装备已删除，历史记录仍保留名称与图片快照。');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  function readEquipmentImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
      setError('装备图片仅支持 PNG、JPEG、WebP 或 GIF。');
      return;
    }
    if (file.size > 1_000_000) {
      setError('装备图片请控制在约 1MB 以内。');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setEquipmentImage(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => setError('读取本地图片失败，可改用手动名称和首字占位。');
    reader.readAsDataURL(file);
  }

  function recentThreeDays() {
    const end = new Date();
    const start = new Date(end);
    start.setDate(end.getDate() - 2);
    setFilters((current) => ({
      ...current,
      from: localDateInputValue(start),
      to: localDateInputValue(end),
    }));
  }

  async function exportCsv() {
    try {
      await downloadFile(`/api/forge/export.csv?${query}`, 'QuanahTracker-forge.csv');
      toast('装备强化消耗 CSV 已导出。');
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  if (loading) return <LoadingBlock label="正在整理装备强化记录…" />;

  const builtinEquipment = equipment.filter((item) => !item.isCustom);
  const editableEquipment = equipment.filter(
    (item) => item.isCustom || DEFAULT_GENERIC_EQUIPMENT_IDS.includes(item.id),
  );

  return (
    <div className="page forge-page">
      <header className="page-heading">
        <div>
          <div className="eyebrow">ENHANCEMENT SPEND</div>
          <h1>把每一次强化，记成一本明白账。</h1>
          <p>
            独立记录上星、洗潜能、上火花的消耗，不占用刷怪/爬塔/BOSS 活动互斥。
            节点填写“使用后剩余数量”，系统按保存前后的库存差值反推区间消耗，并同步扣减现有资源。
          </p>
        </div>
      </header>
      {error && <ErrorBlock message={error} />}
      <section className="card forge-entry-card">
        <div className="eyebrow">RECORD ENHANCEMENT</div>
        <h2>{editingId ? '修正强化消耗记录' : '记录一次装备强化'}</h2>
        <form onSubmit={saveRecord}>
          <div className="forge-form-grid">
            <div className="field-block forge-equipment-select">
              <span className="field-label">装备（内置装备池 / 自定义）</span>
              <ForgeEquipmentSelect
                equipment={equipment}
                value={form.equipmentId}
                disabled={editingId !== null}
                ariaLabel="强化装备"
                onChange={(equipmentId) =>
                  setForm((current) => ({ ...current, equipmentId }))
                }
              />
            </div>
            <label className="field-block">
              <span className="field-label">强化类型</span>
              <select
                aria-label="强化类型"
                value={form.type}
                disabled={editingId !== null}
                onChange={(event) => chooseType(event.target.value as ForgeType)}
              >
                {FORGE_TYPES.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </label>
            <div className="forge-stock-preview">
              {selectedEquipment ? (
                <>
                  <ForgeEquipmentAvatar
                    name={selectedEquipment.name}
                    image={selectedEquipment.image}
                    size={40}
                  />
                  <div>
                    <strong>{selectedEquipment.name}</strong>
                    <small>
                      消耗 {selectedEquipment.costResourceId === 'qcoin' ? 'Q币（规格合并折算）' : 'Mapae Fragment / 马牌'}
                      {' · '}记录前现有库存 <b>{initialStock.toLocaleString('zh-CN')}</b>
                    </small>
                  </div>
                </>
              ) : (
                <span>请选择装备。</span>
              )}
            </div>
          </div>
          <div className="forge-node-head">
            <div>
              <h3>强化节点</h3>
              <span>{forgeNodeHint(form.type)}</span>
            </div>
            {nodes.length < maxNodes && (
              <button
                type="button"
                className="button button-quiet"
                onClick={() =>
                  setNodes((current) => [
                    ...current,
                    {
                      name: defaultNodeName(form.type, current.length),
                      remaining: '',
                    },
                  ])
                }
              >
                <Icon name="plus" size={14} /> 添加节点
              </button>
            )}
          </div>
          <div className="forge-node-list">
            {nodes.map((node, index) => (
              <div className="forge-node-row" key={index}>
                <label className="field-block">
                  <span className="field-label">节点 {index + 1} 名称</span>
                  <input
                    aria-label={`强化节点 ${index + 1} 名称`}
                    value={node.name}
                    maxLength={60}
                    onChange={(event) =>
                      setNodes((current) =>
                        current.map((item, i) =>
                          i === index ? { ...item, name: event.target.value } : item,
                        ),
                      )
                    }
                  />
                </label>
                <label className="field-block">
                  <span className="field-label">使用后剩余数量</span>
                  <input
                    aria-label={`强化节点 ${index + 1} 使用后剩余数量`}
                    inputMode="numeric"
                    placeholder="留空 = 不参与"
                    value={node.remaining}
                    onChange={(event) =>
                      setNodes((current) =>
                        current.map((item, i) =>
                          i === index
                            ? { ...item, remaining: event.target.value.replace(/\D/g, '') }
                            : item,
                        ),
                      )
                    }
                  />
                </label>
                {nodes.length > 1 && (
                  <button
                    type="button"
                    className="button button-quiet forge-node-remove"
                    onClick={() =>
                      setNodes((current) => current.filter((_, i) => i !== index))
                    }
                  >
                    移除
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="forge-note-row">
            <div className="forge-function-note" aria-label="强化功能说明">
              <strong>功能说明（只读）</strong>
              <ul>
                <li>消耗规则：普通装备消耗 Q币并按规格面额折算总数；监察官马牌消耗马牌。</li>
                <li>节点上限：上星、洗潜能最多 6 个节点；上火花仅 1 个节点，不设开关，留空不参与统计、不影响总数。</li>
                <li>库存推导：填写“使用后剩余数量”，系统按保存前后库存差值反推本段、累计和总消耗并自动扣减现有资源；修正按差值补退，删除整笔回滚。</li>
                <li>历史记录的原备注仍保留并显示；此处不再提供新备注输入。</li>
              </ul>
            </div>
            <button className="button button-primary button-large" type="submit" disabled={busy}>
              <Icon name="save" size={17} /> {editingId ? '保存修正' : '保存强化消耗'}
            </button>
            {editingId && (
              <button type="button" className="button button-quiet" onClick={resetRecordForm}>
                取消修正
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="card forge-summary-card">
        <div className="section-heading">
          <div>
            <div className="eyebrow">ENHANCEMENT TOTALS</div>
            <h2>强化消耗汇总</h2>
          </div>
          <button type="button" className="button button-quiet" onClick={() => void exportCsv()}>
            <Icon name="download" size={16} /> 导出强化 CSV
          </button>
        </div>
        {stats && (
          <>
            <div className="forge-total-grid">
              <div><span>筛选内记录</span><strong>{stats.global.recordCount}</strong></div>
              <div><span>Q币总消耗</span><strong>{stats.global.qcoin.toLocaleString('zh-CN')}</strong></div>
              <div><span>马牌总消耗</span><strong>{stats.global.mapae.toLocaleString('zh-CN')}</strong></div>
              <div className="forge-holo-tile">
                <span>全息装备汇总</span>
                <strong>{stats.hologram.qcoin.toLocaleString('zh-CN')} Q币 / {stats.hologram.mapae.toLocaleString('zh-CN')} 马牌</strong>
                <small>累计 {stats.hologram.recordCount} 条记录 · 跟随当前日期筛选，未筛选即全部时间</small>
              </div>
            </div>
            <div className="forge-filter-grid">
              <label className="field-block">
                <span className="field-label">开始日期</span>
                <input aria-label="强化统计开始日期" type="date" value={filters.from} onChange={(event) => setFilters((c) => ({ ...c, from: event.target.value }))} />
              </label>
              <label className="field-block">
                <span className="field-label">结束日期</span>
                <input aria-label="强化统计结束日期" type="date" value={filters.to} onChange={(event) => setFilters((c) => ({ ...c, to: event.target.value }))} />
              </label>
              <label className="field-block">
                <span className="field-label">强化类型</span>
                <select aria-label="强化统计类型" value={filters.type} onChange={(event) => setFilters((c) => ({ ...c, type: event.target.value as ForgeFilterState['type'] }))}>
                  <option value="">全部类型</option>
                  {FORGE_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              <label className="forge-check">
                <input type="checkbox" checked={filters.hologramOnly} onChange={(event) => setFilters((c) => ({ ...c, hologramOnly: event.target.checked }))} />
                <span>仅看全息装备</span>
              </label>
              <div className="forge-filter-actions">
                <button type="button" className="button button-quiet" onClick={recentThreeDays}>近 3 天</button>
                <button type="button" className="button button-quiet" onClick={() => setFilters({ from: '', to: '', type: '', hologramOnly: false })}>清除筛选</button>
              </div>
            </div>
            <h3 className="stats-subheading">按单件装备汇总</h3>
            <div className="table-scroll">
              <table className="data-table forge-equipment-table">
                <thead><tr><th>装备</th><th>类型</th><th>上星</th><th>洗潜能</th><th>上火花</th><th>记录总消耗</th><th>Q币</th><th>马牌</th><th>记录数</th></tr></thead>
                <tbody>
                  {stats.equipment.map((group) => (
                    <tr key={`${group.equipmentId}-${group.equipmentName}`}>
                      <td><span className="forge-equip-cell"><ForgeEquipmentAvatar name={group.equipmentName} image={group.equipmentImage} size={28} />{group.equipmentName}{group.isHologram && <small className="muted-tag">全息</small>}</span></td>
                      <td>{group.resourceId === 'qcoin' ? 'Q币' : '马牌'}</td>
                      <td>{group.star}</td><td>{group.potential}</td><td>{group.spark}</td>
                      <td>{group.total}</td><td>{group.qcoin}</td><td>{group.mapae}</td><td>{group.recordCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3 className="stats-subheading">按强化类型汇总</h3>
            <div className="forge-type-grid">
              {stats.types.map((row) => (
                <div key={row.type}>
                  <span>{forgeTypeLabel(row.type)}</span>
                  <strong>{row.qcoin.toLocaleString('zh-CN')} Q币 / {row.mapae.toLocaleString('zh-CN')} 马牌</strong>
                  <small>{row.recordCount} 条记录 · 合计 {row.total.toLocaleString('zh-CN')}</small>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="forge-history">
        <div className="section-heading">
          <div><div className="eyebrow">ENHANCEMENT HISTORY</div><h2>强化记录</h2></div>
          <span>{records.length} 条</span>
        </div>
        {records.length === 0 ? (
          <div className="empty-inline">还没有强化记录。</div>
        ) : (
          <div className="forge-record-list">
            {records.map((record) => (
              <article className="card forge-record-card" key={record.id}>
                <div className="forge-record-top">
                  <div className="forge-record-title">
                    <ForgeEquipmentAvatar name={record.equipmentName} image={record.equipmentImage} size={38} />
                    <div>
                      <h3>{record.equipmentName} <small className="muted-tag">{forgeTypeLabel(record.type)}</small>{record.isHologram && <small className="muted-tag">全息</small>}</h3>
                      <p>{formatDateTime(record.createdAt)} · 消耗 {record.totalConsumed.toLocaleString('zh-CN')} {record.resourceId === 'qcoin' ? 'Q币（折算合并总数）' : '马牌'} · 初始库存 {record.initialQuantity.toLocaleString('zh-CN')}</p>
                    </div>
                  </div>
                  <div className="forge-record-actions">
                    <button type="button" className="button button-quiet" onClick={() => beginRecordEdit(record)}>修正</button>
                    <button type="button" className="button button-quiet" onClick={() => void deleteRecord(record)} disabled={busy}>删除</button>
                  </div>
                </div>
                <div className="forge-node-view">
                  {record.nodes.map((node, index) => (
                    <span key={`${record.id}-${index}`}>
                      {node.name}：剩余 {node.remaining} · 本段 -{node.intervalConsumed} · 累计 -{node.cumulativeConsumed}
                    </span>
                  ))}
                </div>
                {record.note && <p className="forge-record-note">备注：{record.note}</p>}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="card forge-equipment-card">
        <div className="eyebrow">EQUIPMENT POOL</div>
        <h2>装备池与自定义装备</h2>
        <p className="settings-lead">
          已内置 {builtinEquipment.length} 件装备（BOSS 掉落、全息、永恒、神秘之影、密特拉之愤怒、利巴斯超载与武器/副手/纹章通用占位）。
          普通装备消耗 Q币；监察官马牌消耗马牌。武器、副手、纹章可直接改名或上传图片，自定义与改名都不会改写历史强化快照。
        </p>
        <form className="forge-equipment-form" onSubmit={saveEquipment}>
          <label className="field-block">
            <span className="field-label">自定义装备名称</span>
            <input aria-label="自定义装备名称" value={equipmentName} maxLength={100} onChange={(event) => setEquipmentName(event.target.value)} placeholder="例如 自定义护肩" />
          </label>
          <label className="field-block">
            <span className="field-label">消耗资源</span>
            <select aria-label="自定义装备消耗资源" value={equipmentCost} onChange={(event) => setEquipmentCost(event.target.value as 'qcoin' | 'mapae-fragment')}>
              <option value="qcoin">Q币</option>
              <option value="mapae-fragment">马牌</option>
            </select>
          </label>
          <label className="forge-check">
            <input type="checkbox" checked={equipmentHologram} onChange={(event) => setEquipmentHologram(event.target.checked)} />
            <span>标记为全息装备</span>
          </label>
          <input
            ref={equipmentFileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            onChange={readEquipmentImage}
          />
          <button type="button" className="button button-quiet" onClick={() => equipmentFileRef.current?.click()}>
            <Icon name="upload" size={15} /> 上传装备图片
          </button>
          {equipmentImage && (
            <button type="button" className="button button-quiet" onClick={() => setEquipmentImage(null)}>移除图片</button>
          )}
          <a className="back-link" href="https://mxd.dvg.cn/" target="_blank" rel="noreferrer">可选：在 mxd.dvg.cn 搜索装备（手动保存图片）</a>
          <button type="submit" className="button button-primary" disabled={busy}>
            {equipmentEditingId ? '保存自定义装备' : '新增自定义装备'}
          </button>
          {equipmentEditingId && (
            <button type="button" className="button button-quiet" onClick={() => { setEquipmentEditingId(null); setEquipmentName(''); setEquipmentImage(null); setEquipmentHologram(false); setEquipmentCost('qcoin'); }}>取消编辑</button>
          )}
        </form>
        {equipmentEditingId && <div className="forge-equipment-preview">编辑中：{equipmentName || '未命名'} <ForgeEquipmentAvatar name={equipmentName || '?'} image={equipmentImage} size={32} /></div>}
        {editableEquipment.length > 0 && (
          <div className="forge-custom-list">
            {editableEquipment.map((item) => (
              <div key={item.id} className="forge-custom-item">
                <ForgeEquipmentAvatar name={item.name} image={item.image} size={30} />
                <span>
                  {item.name}{item.isHologram ? '（全息）' : ''}
                  {!item.isCustom && <small className="forge-generic-note">默认通用装备，可改名或上传图片</small>}
                </span>
                <button type="button" className="button button-quiet" onClick={() => beginEquipmentEdit(item)}>编辑装备 {item.name}</button>
                {item.isCustom && (
                  <button type="button" className="button button-quiet" onClick={() => void deleteEquipment(item)}>删除装备 {item.name}</button>
                )}
              </div>
              ))}
          </div>
        )}
        <details className="forge-builtin-list">
          <summary>查看内置装备池（{builtinEquipment.length} 件）</summary>
          <div>{builtinEquipment.map((item) => <span key={item.id}>{item.name}{item.isHologram ? ' ★全息' : ''}</span>)}</div>
        </details>
      </section>
    </div>
  );
}
