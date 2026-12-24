import type { TimeGrouping } from '../shared/types.ts';

export type NamedTimeGrouping = Exclude<TimeGrouping, 'none'>;
export type TimeBucketGrouping = NamedTimeGrouping | 'hour';

export interface LocalTimeBucket {
  key: string;
  label: string;
  startAt: string;
  endAt: string;
}

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function two(value: number): string {
  return String(value).padStart(2, '0');
}

function dateLabel(year: number, month: number, day: number): string {
  return `${year}-${two(month)}-${two(day)}`;
}

/**
 * 将 UTC 时间戳归属到北京时间的日／ISO 周／月。
 * 输入使用固定的 UTC+8，不依赖运行机器的时区。
 */
export function localTimeBucket(
  iso: string,
  grouping: TimeBucketGrouping,
): LocalTimeBucket {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) {
    throw new RangeError('时间分组的时间戳无效。');
  }
  const local = new Date(timestamp + BEIJING_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth() + 1;
  const day = local.getUTCDate();

  if (grouping === 'hour') {
    const hour = local.getUTCHours();
    const start = Date.UTC(year, month - 1, day, hour) - BEIJING_OFFSET_MS;
    return {
      key: `hour:${dateLabel(year, month, day)} ${two(hour)}:00`,
      label: `${dateLabel(year, month, day)} ${two(hour)}:00`,
      startAt: new Date(start).toISOString(),
      endAt: new Date(start + 60 * 60 * 1000).toISOString(),
    };
  }

  if (grouping === 'day') {
    const start = Date.UTC(year, month - 1, day) - BEIJING_OFFSET_MS;
    return {
      key: `day:${dateLabel(year, month, day)}`,
      label: dateLabel(year, month, day),
      startAt: new Date(start).toISOString(),
      endAt: new Date(start + DAY_MS).toISOString(),
    };
  }

  if (grouping === 'month') {
    const label = `${year}-${two(month)}`;
    const start = Date.UTC(year, month - 1, 1) - BEIJING_OFFSET_MS;
    return {
      key: `month:${label}`,
      label,
      startAt: new Date(start).toISOString(),
      endAt: new Date(Date.UTC(year, month, 1) - BEIJING_OFFSET_MS).toISOString(),
    };
  }

  if (grouping === 'week') {
    const localMidnightAsUtc = Date.UTC(year, month - 1, day);
    const mondayOffset = (local.getUTCDay() + 6) % 7;
    const mondayAsUtc = localMidnightAsUtc - mondayOffset * DAY_MS;
    const thursdayAsUtc = mondayAsUtc + 3 * DAY_MS;
    const isoYear = new Date(thursdayAsUtc).getUTCFullYear();
    const week =
      Math.floor(
        (thursdayAsUtc - Date.UTC(isoYear, 0, 1)) / DAY_MS / 7,
      ) + 1;
    const label = `${isoYear}-W${two(week)}`;
    const start = mondayAsUtc - BEIJING_OFFSET_MS;
    return {
      key: `week:${label}`,
      label,
      startAt: new Date(start).toISOString(),
      endAt: new Date(start + 7 * DAY_MS).toISOString(),
    };
  }

  throw new RangeError('时间分组参数无效。');
}
