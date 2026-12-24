import { useEffect, useMemo, useState } from 'react';
import { formatDuration } from '../../shared/domain.ts';
import type { StatsResponse } from '../../shared/types.ts';
import { formatQuantity } from '../loot.ts';

const CHART_WIDTH = 960;
const CHART_HEIGHT = 366;
const LEFT = 64;
const RIGHT = 22;
const BAR_TOP = 35;
const BAR_BOTTOM = 171;
const LINE_TOP = 213;
const LINE_BOTTOM = 309;
const X_LABEL_Y = 341;

interface ChartPoint {
  key: string;
  label: string;
  startAt: string;
  endAt: string;
  runCount: number;
  recordedCount: number;
  usedEffectiveSeconds: number;
  quantity: number;
  rate: number | null;
  recorded: boolean;
  resourceName: string;
}

function compactNumber(value: number): string {
  return new Intl.NumberFormat('zh-CN', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function pointSummary(point: ChartPoint): string {
  if (!point.recorded) {
    return `${point.label}：未记录，0 / ${point.runCount} 局`;
  }
  return `${point.label}：${point.recordedCount} / ${point.runCount} 局，有效用时 ${formatDuration(
    point.usedEffectiveSeconds,
  )}，获得数量 ${formatQuantity(point.quantity)}，每分钟均产 ${point.rate ?? '—'}`;
}

export function TimeTrendChart({ stats }: { stats: StatsResponse }) {
  const [resourceId, setResourceId] = useState('qcoin');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const options = useMemo(() => {
    const seen = new Map<string, { resourceId: string; name: string }>();
    for (const group of stats.timeGroups) {
      for (const resource of group.resources) {
        if (!seen.has(resource.resourceId)) {
          seen.set(resource.resourceId, {
            resourceId: resource.resourceId,
            name: resource.name,
          });
        }
      }
    }
    return [...seen.values()];
  }, [stats.timeGroups]);

  useEffect(() => {
    if (options.length === 0) return;
    if (!options.some((option) => option.resourceId === resourceId)) {
      setResourceId(
        options.some((option) => option.resourceId === 'qcoin')
          ? 'qcoin'
          : options[0]!.resourceId,
      );
    }
  }, [options, resourceId]);

  useEffect(() => {
    setActiveIndex(null);
  }, [
    resourceId,
    stats.timeGrouping,
    stats.timeGranularity,
    stats.countBucketSize,
    stats.timeGroups,
  ]);

  const points = useMemo<ChartPoint[]>(
    () =>
      stats.timeGroups.map((group) => {
        const row = group.resources.find(
          (resource) => resource.resourceId === resourceId,
        );
        const recorded = (row?.recordedCount ?? 0) > 0;
        const numericRate = row?.rate === null || row?.rate === undefined
          ? null
          : Number(row.rate);
        return {
          key: group.key,
          label: group.label,
          startAt: group.startAt,
          endAt: group.endAt,
          runCount: group.runCount,
          recordedCount: row?.recordedCount ?? 0,
          usedEffectiveSeconds: row?.usedEffectiveSeconds ?? 0,
          quantity: recorded ? row?.quantity ?? 0 : 0,
          rate:
            recorded && numericRate !== null && Number.isFinite(numericRate)
              ? numericRate
              : null,
          recorded,
          resourceName: row?.name ?? '',
        };
      }),
    [stats.timeGroups, resourceId],
  );

  const selectedIndex =
    activeIndex !== null && activeIndex < points.length
      ? activeIndex
      : points.length - 1;
  const activePoint = points[selectedIndex] ?? null;
  const hasRecorded = points.some((point) => point.recorded);
  const groupingPrefix =
    stats.timeGrouping === 'day'
      ? '按天'
      : stats.timeGrouping === 'week'
        ? '按周'
        : '按月';

  const maxQuantity = Math.max(0, ...points.map((point) => point.quantity));
  const maxRate = Math.max(0, ...points.map((point) => point.rate ?? 0));
  const plotWidth = CHART_WIDTH - LEFT - RIGHT;
  const slotWidth = plotWidth / Math.max(points.length, 1);
  const barWidth = Math.min(52, Math.max(10, slotWidth * 0.54));
  const centerX = (index: number) => LEFT + slotWidth * (index + 0.5);
  const barY = (quantity: number) =>
    maxQuantity > 0
      ? BAR_BOTTOM - (quantity / maxQuantity) * (BAR_BOTTOM - BAR_TOP)
      : BAR_BOTTOM;
  const rateY = (rate: number) =>
    maxRate > 0
      ? LINE_BOTTOM - (rate / maxRate) * (LINE_BOTTOM - LINE_TOP)
      : LINE_BOTTOM;

  const lineSegments: ChartPoint[][] = [];
  let segment: ChartPoint[] = [];
  const countMode =
    stats.timeGrouping === 'day' && stats.timeGranularity === 'count';
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]!;
    const contiguous =
      countMode || (index > 0 && points[index - 1]!.endAt === point.startAt);
    if (point.rate === null) {
      if (segment.length > 0) lineSegments.push(segment);
      segment = [];
      continue;
    }
    if (!contiguous && segment.length > 0) {
      lineSegments.push(segment);
      segment = [];
    }
    segment.push(point);
  }
  if (segment.length > 0) lineSegments.push(segment);
  const labelEvery =
    stats.timeGrouping === 'day' &&
    stats.timeGranularity === 'hour' &&
    points.length <= 24
      ? 1
      : Math.max(1, Math.ceil(points.length / 8));
  const showLabel = (index: number) =>
    index === 0 ||
    index === points.length - 1 ||
    index % labelEvery === 0;

  return (
    <section
      className="card time-chart-card"
      aria-labelledby="time-chart-title"
    >
      <div className="time-chart-head">
        <div>
          <div className="eyebrow">TIME TREND</div>
          <h2 id="time-chart-title">时间趋势</h2>
          <p className="helper-text">
            时间按完成结算时的北京时间归属；按周为周一至周日。均产沿用当前统计小数位。
          </p>
        </div>
        {stats.timeGrouping !== 'none' && options.length > 0 && (
          <label className="field-block time-chart-resource">
            <span className="field-label">图表物品</span>
            <select
              aria-label="图表物品"
              value={resourceId}
              onChange={(event) => setResourceId(event.target.value)}
            >
              {options.map((option) => (
                <option key={option.resourceId} value={option.resourceId}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {stats.timeGrouping === 'none' ? (
        <div className="time-chart-hint">
          选择“按天／按周／按月”时间分组后，可在这里查看各时间段的获得数量和每分钟均产。
        </div>
      ) : stats.timeGroups.length === 0 || options.length === 0 ? (
        <div className="time-chart-empty">当前筛选下没有可绘制的时间段。</div>
      ) : (
        <>
          <div className="time-chart-meta">
            <span>{groupingPrefix}汇总</span>
            <span><i className="time-legend-bar" />每期获得数量</span>
            <span><i className="time-legend-line" />每分钟均产</span>
          </div>
          {hasRecorded ? (
            <div className="time-chart-scroll">
              <svg
                className="time-chart"
                viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                role="img"
                aria-label={`${resourceId === 'qcoin' ? 'Q币' : activePoint?.resourceName ?? ''}各时间段获得数量和每分钟均产图`}
              >
                <g className="time-chart-grid" aria-hidden="true">
                  {[0, 0.5, 1].map((fraction) => {
                    const y = BAR_BOTTOM - (BAR_BOTTOM - BAR_TOP) * fraction;
                    return (
                      <line key={`bar-grid-${fraction}`} x1={LEFT} x2={CHART_WIDTH - RIGHT} y1={y} y2={y} />
                    );
                  })}
                  {[0, 0.5, 1].map((fraction) => {
                    const y = LINE_BOTTOM - (LINE_BOTTOM - LINE_TOP) * fraction;
                    return (
                      <line key={`line-grid-${fraction}`} x1={LEFT} x2={CHART_WIDTH - RIGHT} y1={y} y2={y} />
                    );
                  })}
                  <text x={LEFT} y={BAR_TOP - 12} className="time-chart-panel-label">
                    获得数量
                  </text>
                  <text x={LEFT} y={LINE_TOP - 14} className="time-chart-panel-label">
                    每分钟均产
                  </text>
                  <text x={LEFT - 8} y={BAR_TOP + 4} textAnchor="end" className="time-chart-tick">
                    {compactNumber(maxQuantity)}
                  </text>
                  <text x={LEFT - 8} y={BAR_BOTTOM + 4} textAnchor="end" className="time-chart-tick">
                    0
                  </text>
                  <text x={LEFT - 8} y={LINE_TOP + 4} textAnchor="end" className="time-chart-tick">
                    {maxRate.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}
                  </text>
                  <text x={LEFT - 8} y={LINE_BOTTOM + 4} textAnchor="end" className="time-chart-tick">
                    0
                  </text>
                </g>

                <g className="time-chart-bars" aria-hidden="true">
                  {points.map((point, index) => {
                    if (!point.recorded) return null;
                    const y = barY(point.quantity);
                    const height = Math.max(0, BAR_BOTTOM - y);
                    return (
                      <rect
                        key={point.key}
                        x={centerX(index) - barWidth / 2}
                        y={y}
                        width={barWidth}
                        height={height}
                        rx={Math.min(4, barWidth / 4)}
                        className={`time-chart-bar${index === selectedIndex ? ' is-active' : ''}`}
                      />
                    );
                  })}
                </g>

                <g className="time-chart-lines" aria-hidden="true">
                  {lineSegments.map((pointsOfSegment, index) => (
                    <polyline
                      key={`segment-${index}-${pointsOfSegment[0]!.key}`}
                      className="time-chart-line"
                      fill="none"
                      points={pointsOfSegment
                        .map((point) => `${centerX(points.indexOf(point))},${rateY(point.rate!)}`)
                        .join(' ')}
                    />
                  ))}
                  {points.map((point, index) =>
                    point.rate === null ? null : (
                      <circle
                        key={point.key}
                        cx={centerX(index)}
                        cy={rateY(point.rate)}
                        r={index === selectedIndex ? 5 : 3.2}
                        className={`time-chart-point${index === selectedIndex ? ' is-active' : ''}`}
                      />
                    ),
                  )}
                </g>

                <g className="time-chart-axis" aria-hidden="true">
                  {points.map((point, index) =>
                    showLabel(index) ? (
                      <text
                        key={point.key}
                        x={centerX(index)}
                        y={X_LABEL_Y}
                        textAnchor="middle"
                        className="time-chart-tick time-chart-xlabel"
                      >
                        {point.label}
                      </text>
                    ) : null,
                  )}
                </g>

                {activePoint && (
                  <line
                    className="time-chart-guide"
                    aria-hidden="true"
                    x1={centerX(selectedIndex)}
                    x2={centerX(selectedIndex)}
                    y1={BAR_TOP - 4}
                    y2={LINE_BOTTOM + 5}
                  />
                )}

                {points.map((point, index) => (
                  <rect
                    key={`hit-${point.key}`}
                    className="time-chart-hit"
                    x={LEFT + slotWidth * index}
                    y={BAR_TOP - 10}
                    width={slotWidth}
                    height={LINE_BOTTOM - BAR_TOP + 30}
                    tabIndex={0}
                    role="button"
                    aria-label={pointSummary(point)}
                    onMouseEnter={() => setActiveIndex(index)}
                    onFocus={() => setActiveIndex(index)}
                    onClick={() => setActiveIndex(index)}
                  />
                ))}
              </svg>
            </div>
          ) : (
            <div className="time-chart-empty">
              所选物品“{options.find((option) => option.resourceId === resourceId)?.name ?? '—'}”在当前筛选下还没有已确认记录，因此不画柱和折线。
            </div>
          )}

          {activePoint && hasRecorded && (
            <div className="time-chart-readout" role="status">
              <strong>{activePoint.label}</strong>
              <span>
                <small>物品</small>
                {activePoint.resourceName || options.find((option) => option.resourceId === resourceId)?.name}
              </span>
              <span>
                <small>局数</small>
                {activePoint.recorded
                  ? `${activePoint.recordedCount} / ${activePoint.runCount} 局（已记录／本期）`
                  : `0 / ${activePoint.runCount} 局（未记录）`}
              </span>
              <span>
                <small>累计有效用时</small>
                {activePoint.recorded
                  ? formatDuration(activePoint.usedEffectiveSeconds)
                  : '—'}
              </span>
              <span>
                <small>获得数量</small>
                {activePoint.recorded
                  ? formatQuantity(activePoint.quantity)
                  : '未记录'}
              </span>
              <span>
                <small>每分钟均产</small>
                {activePoint.rate === null
                  ? activePoint.recorded ? '—' : '未记录'
                  : activePoint.rate.toFixed(stats.precision)}
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
}
