import { useEffect, useMemo, useState } from 'react';
import type { Activity } from '../../shared/domain.ts';
import {
  MAX_FLOOR,
  activityLabel,
  formatClock,
  formatDuration,
  formatMinutes,
} from '../../shared/domain.ts';
import type {
  CatalogResponse,
  StatsGroup,
  StatsResourceRow,
  StatsResponse,
  StatsTimeGroup,
  TimeGranularity,
  TimeGrouping,
} from '../../shared/types.ts';
import {
  TIME_GRANULARITY_OPTIONS,
  TIME_GROUPING_OPTIONS,
} from '../../shared/types.ts';
import { api, downloadFile, errorMessage } from '../api.ts';
import { TimeTrendChart } from '../components/TimeTrendChart.tsx';
import { Icon } from '../icons.tsx';
import {
  ActivityMark,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  useToast,
} from '../ui.tsx';
import {
  formatDropRate,
  formatPanelValue,
  localDateInputValue,
  localDayAfterIso,
  localDayStartIso,
} from '../utils.ts';
import { navigate } from '../App.tsx';

interface FilterState {
  activity: 'all' | Activity;
  sceneId: string;
  modeId: string;
  from: string;
  to: string;
  floorFrom: string;
  floorTo: string;
  loadoutSlot: string;
  precision: string;
  timeGrouping: TimeGrouping;
  timeGranularity: TimeGranularity;
  countBucketSize: string;
}

function buildStatsQuery(filters: FilterState): string {
  const params = new URLSearchParams();
  if (filters.activity !== 'all') params.set('activity', filters.activity);
  if (filters.activity !== 'tower' && filters.sceneId) {
    params.set('sceneId', filters.sceneId);
  }
  if (filters.activity !== 'tower' && filters.modeId) {
    params.set('modeId', filters.modeId);
  }
  if (filters.activity !== 'hunt' && filters.floorFrom) {
    params.set('floorFrom', filters.floorFrom);
  }
  if (filters.activity !== 'hunt' && filters.floorTo) {
    params.set('floorTo', filters.floorTo);
  }
  if (filters.from) params.set('from', localDayStartIso(filters.from));
  if (filters.to) params.set('to', localDayAfterIso(filters.to));
  if (filters.loadoutSlot) params.set('loadoutSlot', filters.loadoutSlot);
  params.set('precision', filters.precision);
  if (filters.timeGrouping !== 'none') {
    params.set('timeGrouping', filters.timeGrouping);
  }
  if (filters.timeGrouping === 'day' && filters.timeGranularity !== 'whole') {
    params.set('timeGranularity', filters.timeGranularity);
    if (filters.timeGranularity === 'count') {
      params.set('countBucketSize', filters.countBucketSize);
    }
  }
  return params.toString();
}

function timeGroupingLabel(value: TimeGrouping): string {
  return (
    TIME_GROUPING_OPTIONS.find((option) => option.value === value)?.label ?? '不按时间'
  );
}

function timeGranularityLabel(value: TimeGranularity): string {
  return (
    TIME_GRANULARITY_OPTIONS.find((option) => option.value === value)?.label ??
    '整日汇总'
  );
}

export function StatsPage({ catalog }: { catalog: CatalogResponse }) {
  const toast = useToast();
  const [filters, setFilters] = useState<FilterState>({
    activity: 'all',
    sceneId: '',
    modeId: '',
    from: '',
    to: '',
    floorFrom: '',
    floorTo: '',
    loadoutSlot: '',
    precision: String(catalog.settings.defaultRateDecimals),
    timeGrouping: 'none',
    timeGranularity: 'whole',
    countBucketSize: '1',
  });
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const query = useMemo(() => buildStatsQuery(filters), [filters]);
  const hasFilters =
    filters.activity !== 'all' ||
    filters.sceneId !== '' ||
    filters.modeId !== '' ||
    filters.from !== '' ||
    filters.to !== '' ||
    filters.floorFrom !== '' ||
    filters.floorTo !== '' ||
    filters.loadoutSlot !== '' ||
    filters.timeGrouping !== 'none' ||
    filters.precision !== String(catalog.settings.defaultRateDecimals);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api<StatsResponse>(`/api/stats?${query}`, { signal: controller.signal })
      .then((data) => {
        setStats(data);
        setError(null);
        setLoading(false);
      })
      .catch((caught) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return;
        setError(errorMessage(caught));
        setLoading(false);
      });
    return () => controller.abort();
  }, [query, reloadKey]);

  function update<K extends keyof FilterState>(key: K, value: FilterState[K]) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function changeActivity(value: 'all' | Activity) {
    setFilters((current) => ({
      ...current,
      activity: value,
      sceneId: value === 'tower' ? '' : current.sceneId,
      modeId: value === 'tower' ? '' : current.modeId,
      floorFrom: value === 'hunt' ? '' : current.floorFrom,
      floorTo: value === 'hunt' ? '' : current.floorTo,
    }));
  }

  function changeTimeGrouping(value: TimeGrouping) {
    setFilters((current) => ({
      ...current,
      timeGrouping: value,
      timeGranularity: value === 'day' ? current.timeGranularity : 'whole',
    }));
  }

  function clearFilters() {
    setFilters({
      activity: 'all',
      sceneId: '',
      modeId: '',
      from: '',
      to: '',
      floorFrom: '',
      floorTo: '',
      loadoutSlot: '',
      precision: String(catalog.settings.defaultRateDecimals),
      timeGrouping: 'none',
      timeGranularity: 'whole',
      countBucketSize: '1',
    });
  }

  async function exportCsv() {
    setDownloading(true);
    try {
      await downloadFile(
        `/api/stats.csv?${query}`,
        `QuanahTracker-stats-${localDateInputValue()}.csv`,
      );
      toast('已导出当前筛选结果。');
    } catch (caught) {
      toast(errorMessage(caught), 'error');
    } finally {
      setDownloading(false);
    }
  }

  const categories = useMemo(
    () => new Map(catalog.categories.map((category) => [category.id, category.name])),
    [catalog.categories],
  );
  const scenes = catalog.scenes.filter((scene) => scene.active || scene.id === filters.sceneId);
  const modes = catalog.modes.filter((mode) => mode.active || mode.id === filters.modeId);
  const activeTimeGroups =
    stats?.timeGroups.filter((group) => group.runCount > 0) ?? [];

  return (
    <div className="page stats-page">
      <header className="page-heading">
        <div>
          <div className="eyebrow">YIELD REVIEW</div>
          <h1>把运气，放回时间里看。</h1>
          <p>
            可按场景、模式、楼层范围或完成时间分组查看。每分钟均产按有效时长加权，只使用确实记录了该物品的局。
          </p>
        </div>
        <button
          className="button button-primary"
          onClick={() => void exportCsv()}
          disabled={downloading || loading}
        >
          <Icon name="download" size={17} />
          {downloading ? '正在导出…' : '导出当前 CSV'}
        </button>
      </header>

      <section className="card filter-card" aria-label="统计筛选">
        <div className="filter-card-top">
          <div className="segmented-filter" role="group" aria-label="活动筛选">
            {(['all', 'hunt', 'tower'] as const).map((value) => (
              <button
                key={value}
                className={filters.activity === value ? 'active' : undefined}
                aria-pressed={filters.activity === value}
                onClick={() => changeActivity(value)}
              >
                {value === 'all' ? '全部活动' : activityLabel(value)}
              </button>
            ))}
          </div>
          <div className="filter-count">
            {stats ? `${stats.totals.runCount} 局已完成记录` : '正在计算…'}
          </div>
        </div>
        <div className="stats-filter-grid">
          {(filters.activity === 'all' || filters.activity === 'hunt') && (
            <>
              <label className="field-block">
                <span className="field-label">场景</span>
                <select
                  aria-label="按场景筛选"
                  value={filters.sceneId}
                  onChange={(event) => update('sceneId', event.target.value)}
                >
                  <option value="">全部场景</option>
                  {scenes.map((scene) => (
                    <option key={scene.id} value={scene.id}>
                      {scene.name}{scene.active ? '' : '（已归档）'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-block">
                <span className="field-label">模式</span>
                <select
                  aria-label="按模式筛选"
                  value={filters.modeId}
                  onChange={(event) => update('modeId', event.target.value)}
                >
                  <option value="">全部模式</option>
                  {modes.map((mode) => (
                    <option key={mode.id} value={mode.id}>
                      {mode.name}{mode.active ? '' : '（已归档）'}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {(filters.activity === 'all' || filters.activity === 'tower') && (
            <>
              <label className="field-block">
                <span className="field-label">覆盖楼层从</span>
                <input
                  aria-label="覆盖楼层从"
                  type="number"
                  min={1}
                  max={MAX_FLOOR}
                  placeholder="1"
                  value={filters.floorFrom}
                  onChange={(event) => update('floorFrom', event.target.value)}
                />
              </label>
              <label className="field-block">
                <span className="field-label">覆盖楼层到</span>
                <input
                  aria-label="覆盖楼层到"
                  type="number"
                  min={1}
                  max={MAX_FLOOR}
                  placeholder="150"
                  value={filters.floorTo}
                  onChange={(event) => update('floorTo', event.target.value)}
                />
              </label>
            </>
          )}
          <label className="field-block">
            <span className="field-label">时间分组</span>
            <select
              aria-label="统计时间分组"
              value={filters.timeGrouping}
              onChange={(event) =>
                changeTimeGrouping(event.target.value as TimeGrouping)
              }
            >
              {TIME_GROUPING_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {filters.timeGrouping === 'day' && (
            <>
              <label className="field-block">
                <span className="field-label">统计粒度</span>
                <select
                  aria-label="时间统计粒度"
                  value={filters.timeGranularity}
                  onChange={(event) =>
                    update('timeGranularity', event.target.value as TimeGranularity)
                  }
                >
                  {TIME_GRANULARITY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              {filters.timeGranularity === 'count' && (
                <label className="field-block">
                  <span className="field-label">分桶大小</span>
                  <select
                    aria-label="每几次分桶"
                    value={filters.countBucketSize}
                    onChange={(event) => update('countBucketSize', event.target.value)}
                  >
                    {[1, 5, 10].map((size) => (
                      <option key={size} value={size}>
                        每 {size} 次
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          <label className="field-block">
            <span className="field-label">开始日期</span>
            <input
              aria-label="开始日期"
              type="date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(event) => update('from', event.target.value)}
            />
          </label>
          <label className="field-block">
            <span className="field-label">结束日期</span>
            <input
              aria-label="结束日期"
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(event) => update('to', event.target.value)}
            />
          </label>
          <label className="field-block">
            <span className="field-label">均产小数位</span>
            <select
              aria-label="统计均产小数位"
              value={filters.precision}
              onChange={(event) => update('precision', event.target.value)}
            >
              {[0, 1, 2, 3, 4, 5, 6].map((value) => (
                <option key={value} value={value}>
                  向下保留 {value} 位
                </option>
              ))}
            </select>
          </label>
          <label className="field-block">
            <span className="field-label">装备方案</span>
            <select
              aria-label="按装备方案筛选"
              value={filters.loadoutSlot}
              onChange={(event) => update('loadoutSlot', event.target.value)}
            >
              <option value="">全部方案</option>
              {catalog.loadouts.map((loadout) => (
                <option key={loadout.slot} value={loadout.slot}>
                  {loadout.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="filter-card-foot">
          <span>
            <Icon name="info" size={15} />
            楼层筛选会选出与指定范围有交集的无楼层归属整局记录。
          </span>
          {hasFilters && (
            <button className="text-action" onClick={clearFilters}>
              清空筛选
            </button>
          )}
        </div>
      </section>

      {error && <ErrorBlock message={error} onRetry={() => setReloadKey((n) => n + 1)} />}

      {loading && !stats ? (
        <LoadingBlock label="正在汇总已完成记录…" />
      ) : stats && stats.groups.length === 0 ? (
        <div className="card">
          <EmptyState
            title="这里还没有可以统计的记录"
            description={
              hasFilters
                ? '当前筛选下没有已完成的局。可以清空筛选，或先去确认一局待确认的记录。'
                : '完成第一局后，各场景、模式和物品的每分钟均产会出现在这里。'
            }
            action={
              hasFilters ? (
                <button className="button button-quiet" onClick={clearFilters}>
                  清空筛选
                </button>
              ) : (
                <button className="button button-primary" onClick={() => navigate('/home')}>
                  <Icon name="play" size={17} /> 去开始一局
                </button>
              )
            }
          />
        </div>
      ) : stats ? (
        <>
          <div className="stats-overview">
            <div className="summary-tile">
              <span>纳入统计</span>
              <strong>{stats.totals.runCount}</strong>
              <small>已完成且符合条件的局</small>
            </div>
            <div className="summary-tile">
              <span>累计有效用时</span>
              <strong>{formatClock(stats.totals.totalEffectiveSeconds)}</strong>
              <small>{formatMinutes(stats.totals.totalEffectiveSeconds)} 分钟 · 已取整</small>
            </div>
            <div className="summary-tile">
              <span>分组</span>
              <strong>
                {stats.timeGrouping === 'none'
                  ? stats.groups.length
                  : activeTimeGroups.length}
              </strong>
              <small>
                {stats.timeGrouping === 'none'
                  ? '按场景×模式或整局楼层范围'
                  : stats.timeGrouping === 'day' && stats.timeGranularity !== 'whole'
                    ? `${timeGranularityLabel(stats.timeGranularity)} · ${
                        stats.timeGranularity === 'count'
                          ? `每 ${stats.countBucketSize} 次`
                          : '北京时间'
                      }`
                    : `${timeGroupingLabel(stats.timeGrouping)}汇总 · 完成时间`}
              </small>
            </div>
            <div className="summary-tile accent">
              <span>均产显示</span>
              <strong>{stats.precision}</strong>
              <small>向下取整的小数位数</small>
            </div>
          </div>

          <TimeTrendChart stats={stats} />

          <div className={`stats-groups${loading ? ' is-refreshing' : ''}`}>
            {stats.timeGrouping === 'none'
              ? stats.groups.map((group) => (
                  <StatsGroupCard
                    key={group.key}
                    group={group}
                    precision={stats.precision}
                    categories={categories}
                  />
                ))
              : activeTimeGroups.map((group) => (
                  <StatsTimeGroupCard
                    key={group.key}
                    group={group}
                    precision={stats.precision}
                    categories={categories}
                    timeGrouping={stats.timeGrouping}
                    timeGranularity={stats.timeGranularity}
                    countBucketSize={stats.countBucketSize}
                  />
                ))}
          </div>

          <div className="stats-footnote">
            <Icon name="info" size={17} />
            <p>
              均产 = 该组中<b>明确记录过该物品的局</b>的数量合计 ÷ 这些局的有效分钟数合计。
              明确记为 0 的局会计入，空白“未记录”的局不会当作 0。Q币均产按 1／10／100 颗规格的
              实际面额折算后计算。每一局在确认时固化自己的取整口径，之后改设置不会重算旧局。
            </p>
          </div>
        </>
      ) : null}
    </div>
  );
}

function StatsGroupCard({
  group,
  precision,
  categories,
}: {
  group: StatsGroup;
  precision: number;
  categories: Map<string, string>;
}) {
  const title =
    group.activity === 'hunt'
      ? `${group.sceneName ?? '未知场景'} · ${group.modeName ?? '未知模式'}`
      : `${group.floorStart}–${group.floorEnd} 层`;
  return (
    <section className="stats-group card">
      <header className="stats-group-head">
        <div>
          <div className="stats-group-badges">
            <ActivityMark activity={group.activity} compact />
            {group.activity === 'hunt' && group.modeName && (
              <span className="muted-tag">{group.modeName}</span>
            )}
            {group.activity === 'tower' && <span className="muted-tag">整次总掉落</span>}
            {group.loadout && (
              <span className="muted-tag">装备方案：{group.loadout.name}</span>
            )}
          </div>
          <h2>{title}</h2>
          <p className="stats-kills-summary">
            {group.killsRecordedCount > 0
              ? `击杀合计 ${group.killsTotal.toLocaleString('zh-CN')} · 已记录 ${group.killsRecordedCount}/${group.runCount} 局 · 每分钟 ${group.killsRate ?? '—'}`
              : '击杀数量：未记录'}
          </p>
          <p className="stats-loadout-summary">
            <span>面板 <strong>{formatPanelValue(group.loadout?.panelValue ?? null)}</strong></span>
            <span>掉率 <strong>{formatDropRate(group.loadout?.dropRateBp ?? null)}</strong></span>
          </p>
        </div>
        <div className="stats-group-summary">
          <div>
            <strong>{group.runCount}</strong>
            <span>局已完成</span>
          </div>
          <i />
          <div>
            <strong>{formatDuration(group.totalEffectiveSeconds)}</strong>
            <span>累计有效用时</span>
          </div>
        </div>
      </header>
      <div className="table-scroll">
        <table className="stats-table">
          <thead>
            <tr>
              <th>物品</th>
              <th>获得数量</th>
              <th>记录覆盖</th>
              <th className="align-right">每分钟均产</th>
            </tr>
          </thead>
          <tbody>
            {group.resources.map((resource) => (
              <ResourceStatsRow
                key={resource.resourceId}
                resource={resource}
                precision={precision}
                category={categories.get(resource.category) ?? '其他'}
              />
            ))}
          </tbody>
        </table>
      </div>
      <footer className="stats-group-foot">
        <span>
          总时长按本组 {group.runCount} 局的有效用时计；各物品均产只使用自己的已记录局。
        </span>
      </footer>
    </section>
  );
}

function StatsTimeGroupCard({
  group,
  precision,
  categories,
  timeGrouping,
  timeGranularity,
  countBucketSize,
}: {
  group: StatsTimeGroup;
  precision: number;
  categories: Map<string, string>;
  timeGrouping: TimeGrouping;
  timeGranularity: TimeGranularity;
  countBucketSize: number;
}) {
  const groupingBadge =
    timeGrouping === 'day' && timeGranularity === 'hour'
      ? '按天 · 按小时'
      : timeGrouping === 'day' && timeGranularity === 'count'
        ? `按次数 · 每 ${countBucketSize} 次`
        : `${timeGroupingLabel(timeGrouping)}汇总`;
  return (
    <section className="stats-group time-stats-group card">
      <header className="stats-group-head">
        <div>
          <div className="stats-group-badges">
            <span className="muted-tag">{groupingBadge}</span>
            <span className="muted-tag">
              {timeGranularity === 'count' ? '按结算顺序' : '北京时间'}
            </span>
          </div>
          <h2>{group.label}</h2>
          <p className="stats-kills-summary">
            {group.killsRecordedCount > 0
              ? `击杀合计 ${group.killsTotal.toLocaleString('zh-CN')} · 已记录 ${group.killsRecordedCount}/${group.runCount} 局 · 每分钟 ${group.killsRate ?? '—'}`
              : '击杀数量：未记录'}
          </p>
        </div>
        <div className="stats-group-summary">
          <div>
            <strong>{group.runCount}</strong>
            <span>局已完成</span>
          </div>
          <i />
          <div>
            <strong>{formatDuration(group.totalEffectiveSeconds)}</strong>
            <span>累计有效用时</span>
          </div>
        </div>
      </header>
      <div className="table-scroll">
        <table className="stats-table">
          <thead>
            <tr>
              <th>物品</th>
              <th>获得数量</th>
              <th>记录覆盖</th>
              <th className="align-right">每分钟均产</th>
            </tr>
          </thead>
          <tbody>
            {group.resources.map((resource) => (
              <ResourceStatsRow
                key={resource.resourceId}
                resource={resource}
                precision={precision}
                category={categories.get(resource.category) ?? '其他'}
              />
            ))}
          </tbody>
        </table>
      </div>
      <footer className="stats-group-foot">
        <span>
          本时间段共 {group.runCount} 局；各物品均产只使用本时间段内确实记录了它的局。
        </span>
      </footer>
    </section>
  );
}

function ResourceStatsRow({
  resource,
  precision,
  category,
}: {
  resource: StatsResourceRow;
  precision: number;
  category: string;
}) {
  const recorded = resource.recordedCount > 0;
  return (
    <tr className={recorded ? undefined : 'resource-unrecorded'}>
      <td className="resource-cell">
        <div className="resource-name-wrap">
          <strong>{resource.name}</strong>
          <small>{category}</small>
        </div>
      </td>
      <td>
        {recorded ? (
          <>
            <span className="quantity-value">
              {resource.quantity.toLocaleString('zh-CN')}
            </span>
            {resource.kind === 'qcoin' && (
              <small className="quantity-unit">Q币（合并）</small>
            )}
          </>
        ) : (
          <span className="unrecorded">—</span>
        )}
      </td>
      <td>
        {recorded ? (
          <>
            <span className="coverage-value">
              {resource.recordedCount} / {resource.runCount} 局
            </span>
            <small className="coverage-time">
              {formatMinutes(resource.usedEffectiveSeconds)} 分钟计入分母
            </small>
          </>
        ) : (
          <span className="muted-number">未记录，不计均产</span>
        )}
      </td>
      <td className="align-right rate-cell">
        {resource.rate === null ? (
          <span className="unrecorded">—</span>
        ) : (
          <>
            <strong>{resource.rate}</strong>
            <small>/ 分钟</small>
          </>
        )}
        {recorded && (
          <span className="sr-only">
            向下保留 {precision} 位小数
          </span>
        )}
      </td>
    </tr>
  );
}
