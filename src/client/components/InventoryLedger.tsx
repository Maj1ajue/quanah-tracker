import { useMemo, useState } from 'react';
import { FORGE_TYPES } from '../../shared/forge.ts';
import type {
  BossTicketConsumptionDetail,
  ForgeConsumptionDetail,
  InventoryConsumptionDetail,
  ResourceLedgerEntry,
  ResourceLedgerResponse,
  ResourceView,
} from '../../shared/types.ts';
import { formatDateTime, localDateInputValue } from '../utils.ts';

function numberText(value: number): string {
  return value.toLocaleString('zh-CN');
}

function TicketConsumptionDetails({
  resourceId,
  resourceName,
  details,
}: {
  resourceId: 'silver-ticket' | 'gold-ticket';
  resourceName: string;
  details: BossTicketConsumptionDetail[];
}) {
  const [bossId, setBossId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const scoped = useMemo(
    () => details.filter((item) => item.ticketResourceId === resourceId),
    [details, resourceId],
  );
  const bosses = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of scoped) map.set(item.bossId, item.bossName);
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [scoped]);
  const filtered = scoped.filter((item) => {
    if (bossId && item.bossId !== bossId) return false;
    const date = localDateInputValue(new Date(item.time));
    if (from && date < from) return false;
    if (to && date > to) return false;
    return true;
  });
  const filteredTotal = filtered.reduce((sum, item) => sum + item.ticketsUsed, 0);
  return (
    <details className="inventory-consumption-details">
      <summary>消耗详情 · 累计 {numberText(scoped.reduce((sum, item) => sum + item.ticketsUsed, 0))} {resourceName}</summary>
      <div className="inventory-consumption-body">
        <div className="inventory-consumption-filters">
          <label className="field-block">
            <span className="field-label">筛选 BOSS</span>
            <select aria-label="门票消耗详情筛选BOSS" value={bossId} onChange={(event) => setBossId(event.target.value)}>
              <option value="">全部 BOSS</option>
              {bosses.map((boss) => <option key={boss.id} value={boss.id}>{boss.name}</option>)}
            </select>
          </label>
          <label className="field-block">
            <span className="field-label">开始日期</span>
            <input aria-label="门票消耗详情开始日期" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label className="field-block">
            <span className="field-label">结束日期</span>
            <input aria-label="门票消耗详情结束日期" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
        </div>
        <p className="inventory-consumption-total">
          当前筛选合计消耗 <strong>{numberText(filteredTotal)} {resourceName}</strong> · {filtered.length} 条已确认 BOSS 记录
        </p>
        {filtered.length === 0 ? (
          <p className="inventory-consumption-empty">没有符合条件的门票消耗记录。</p>
        ) : (
          <div className="inventory-consumption-table-wrap">
            <table className="inventory-consumption-table">
              <thead>
                <tr><th>时间</th><th>BOSS + 难度</th><th>通过次数</th><th>本次消耗</th><th>备注</th></tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.recordId}>
                    <td>{formatDateTime(item.time)}</td>
                    <td>{item.bossName} · {item.difficultyName}</td>
                    <td>{numberText(item.clears)}</td>
                    <td>{numberText(item.ticketsUsed)} {resourceName}{item.ticketsManual ? '（手动修正）' : ''}</td>
                    <td>{item.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  );
}

function QcoinConsumptionDetails({ details }: { details: ForgeConsumptionDetail[] }) {
  const [equipmentName, setEquipmentName] = useState('');
  const [type, setType] = useState('');
  const [hologramOnly, setHologramOnly] = useState(false);
  const scoped = useMemo(
    () => details.filter((item) => item.resourceId === 'qcoin'),
    [details],
  );
  const equipmentNames = useMemo(
    () => [...new Set(scoped.map((item) => item.equipmentName))],
    [scoped],
  );
  const filtered = scoped.filter((item) => {
    if (equipmentName && item.equipmentName !== equipmentName) return false;
    if (type && item.type !== type) return false;
    if (hologramOnly && !item.isHologram) return false;
    return true;
  });
  const filteredTotal = filtered.reduce((sum, item) => sum + item.totalConsumed, 0);
  return (
    <details className="inventory-consumption-details">
      <summary>消耗详情 · 累计 {numberText(scoped.reduce((sum, item) => sum + item.totalConsumed, 0))} Q币（装备强化）</summary>
      <div className="inventory-consumption-body">
        <div className="inventory-consumption-filters">
          <label className="field-block">
            <span className="field-label">筛选装备</span>
            <select aria-label="强化消耗详情筛选装备" value={equipmentName} onChange={(event) => setEquipmentName(event.target.value)}>
              <option value="">全部装备</option>
              {equipmentNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label className="field-block">
            <span className="field-label">强化类型</span>
            <select aria-label="强化消耗详情筛选类型" value={type} onChange={(event) => setType(event.target.value)}>
              <option value="">全部类型</option>
              {FORGE_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label className="forge-check inventory-consumption-check">
            <input
              type="checkbox"
              checked={hologramOnly}
              onChange={(event) => setHologramOnly(event.target.checked)}
            />
            <span>仅看全息装备</span>
          </label>
        </div>
        <p className="inventory-consumption-total">
          当前筛选合计消耗 <strong>{numberText(filteredTotal)} Q币</strong> · {filtered.length} 条已确认强化记录
        </p>
        {filtered.length === 0 ? (
          <p className="inventory-consumption-empty">没有符合条件的 Q币强化消耗记录。</p>
        ) : (
          <div className="inventory-consumption-table-wrap">
            <table className="inventory-consumption-table">
              <thead>
                <tr><th>时间</th><th>装备</th><th>强化类型</th><th>消耗 Q币（折算总数）</th><th>说明</th></tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.recordId}>
                    <td>{formatDateTime(item.time)}</td>
                    <td>{item.equipmentName}{item.isHologram && <small className="muted-tag">全息</small>}</td>
                    <td>{item.typeLabel}</td>
                    <td>{numberText(item.totalConsumed)}</td>
                    <td>{item.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  );
}

function ManualConsumptionDetails({
  resource,
  details,
}: {
  resource: ResourceView;
  details: InventoryConsumptionDetail[];
}) {
  const rows = details.filter((item) => item.resourceId === resource.id);
  if (rows.length === 0) return null;
  const total = rows.reduce(
    (sum, item) =>
      sum + (resource.kind === 'qcoin' ? item.normalizedQuantity : item.quantity),
    0,
  );
  return (
    <details className="inventory-consumption-details">
      <summary>
        手动使用／丢失详情 · 累计 {numberText(total)}{' '}
        {resource.kind === 'qcoin' ? 'Q币' : resource.name} · {rows.length} 条
      </summary>
      <div className="inventory-consumption-body">
        <p className="inventory-consumption-total">
          这些记录只减少当前持有量，不会冲减“历史累计总获取”。
        </p>
        <div className="inventory-consumption-table-wrap">
          <table className="inventory-consumption-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>操作</th>
                <th>物品</th>
                <th>数量</th>
                <th>备注</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.id}>
                  <td>{formatDateTime(item.time)}</td>
                  <td>
                    {item.action === 'break'
                      ? '破碎（旧版记录）'
                      : item.action === 'lost'
                        ? '丢失'
                        : '使用'}
                  </td>
                  <td>
                    {item.resourceName}
                    {item.variantLabel && (
                      <small className="muted-tag">{item.variantLabel}</small>
                    )}
                  </td>
                  <td>
                    {item.action === 'lost' || item.action === 'break'
                      ? `${numberText(item.quantity)} ${item.resourceName}`
                      : numberText(item.quantity)}
                    {resource.kind === 'qcoin' &&
                      `（折合 ${numberText(item.normalizedQuantity)} Q币）`}
                    {item.goldGained !== null && (
                      <small className="muted-tag">
                        金币 +{numberText(item.goldGained)}
                      </small>
                    )}
                    {item.rewardResourceId !== null && item.rewardQuantity !== null && (
                      <small className="muted-tag">
                        获得 {item.rewardResourceName ?? item.rewardResourceId} +{numberText(item.rewardQuantity)}
                      </small>
                    )}
                  </td>
                  <td>{item.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}

function ExchangeAcquisitionDetails({
  resourceId,
  details,
}: {
  resourceId: string;
  details: ResourceLedgerResponse['inventoryExchanges'];
}) {
  if (resourceId !== 'mesos' && resourceId !== 'allotment-card') return null;
  const rows = details.filter((item) =>
    resourceId === 'mesos'
      ? item.targetResourceId === 'mesos'
      : item.sourceResourceId === resourceId,
  );
  if (rows.length === 0) return null;
  const goldTotal = rows.reduce((sum, item) => sum + item.targetQuantity, 0);
  const cardsTotal = rows.reduce((sum, item) => sum + item.sourceQuantity, 0);
  return (
    <details className="inventory-consumption-details">
      <summary>
        分配卡兑换获取详情 · 累计 {numberText(goldTotal)} 金币 · {rows.length} 条
      </summary>
      <div className="inventory-consumption-body">
        <p className="inventory-consumption-total">
          使用分配卡 {numberText(cardsTotal)} 张，按每张 2,500,000 金币计入兑换获取；
          金币增加计入历史累计总获取，不会冲减原有库存。
        </p>
        <div className="inventory-consumption-table-wrap">
          <table className="inventory-consumption-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>来源</th>
                <th>消耗分配卡</th>
                <th>获得金币</th>
                <th>备注</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.id}>
                  <td>{formatDateTime(item.time)}</td>
                  <td>{item.sourceResourceName}</td>
                  <td>{numberText(item.sourceQuantity)} 张</td>
                  <td>{numberText(item.targetQuantity)} 金币</td>
                  <td>{item.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}

export function InventoryLedger({
  resource,
  ledger,
}: {
  resource: ResourceView;
  ledger: ResourceLedgerResponse | null;
}) {
  const entry: ResourceLedgerEntry | undefined = ledger?.entries.find(
    (item) => item.resourceId === resource.id,
  );
  if (!ledger) {
    return <div className="inventory-ledger inventory-ledger-loading">正在核对历史累计…</div>;
  }
  if (!entry) return null;
  const ticketResourceId =
    resource.id === 'gold-ticket' || resource.id === 'silver-ticket'
      ? resource.id
      : null;
  return (
    <div className="inventory-ledger">
      <div className="inventory-ledger-metrics" aria-label={`${resource.name} 历史与当前库存对照`}>
        <span className="inventory-ledger-metric">
          <small>历史累计总获取</small>
          <strong>{numberText(entry.totalAcquired)}</strong>
        </span>
        <span className="inventory-ledger-metric">
          <small>历史累计总消耗</small>
          <strong>{numberText(entry.totalConsumed)}</strong>
        </span>
        <span className="inventory-ledger-metric inventory-ledger-current">
          <small>当前剩余（现有库存）</small>
          <strong>{entry.currentRecorded ? numberText(entry.currentQuantity) : '未记录'}</strong>
        </span>
      </div>
      {resource.id === 'qcoin' && (
        <p className="inventory-ledger-breakdown">
          历史累计分解获得：{numberText(entry.dismantledQcoinAcquired)} Q币（已并入单颗库存）
        </p>
      )}
      {resource.id === 'mesos' && entry.exchangeAcquired > 0 && (
        <p className="inventory-ledger-breakdown">
          其中分配卡兑换获取：{numberText(entry.exchangeAcquired)} 金币
        </p>
      )}
      {ticketResourceId && (
        <TicketConsumptionDetails
          resourceId={ticketResourceId}
          resourceName={resource.name}
          details={ledger.bossTicketConsumptions}
        />
      )}
      {resource.id === 'qcoin' && <QcoinConsumptionDetails details={ledger.forgeConsumptions} />}
      <ManualConsumptionDetails
        resource={resource}
        details={ledger.inventoryConsumptions ?? []}
      />
      <ExchangeAcquisitionDetails
        resourceId={resource.id}
        details={ledger.inventoryExchanges ?? []}
      />
    </div>
  );
}
