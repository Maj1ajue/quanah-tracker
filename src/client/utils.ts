import type { Activity, SessionStatus } from '../shared/domain.ts';

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatTimeOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function localDateInputValue(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 将本地日历日期换算成 ISO 瞬间，避免 Date('YYYY-MM-DD') 被按 UTC 解释。 */
export function localDayStartIso(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year!, month! - 1, day!, 0, 0, 0, 0).toISOString();
}

export function localDayAfterIso(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year!, month! - 1, day! + 1, 0, 0, 0, 0).toISOString();
}

export const STATUS_LABELS: Record<SessionStatus, string> = {
  running: '计时中',
  pending: '待确认',
  completed: '已完成',
  void: '已作废',
};

export const ACTIVITY_LABELS: Record<Activity, string> = {
  hunt: '刷怪',
  tower: '爬塔',
};

export function sessionTitle(session: {
  activity: Activity;
  sceneName: string | null;
  modeName: string | null;
  floorStart: number | null;
  floorEnd: number | null;
}): string {
  if (session.activity === 'hunt') {
    return `${session.sceneName ?? '未知场景'} · ${session.modeName ?? '未知模式'}`;
  }
  if (session.floorStart === null || session.floorEnd === null) {
    return '爬塔待确认';
  }
  return `爬塔 ${session.floorStart ?? '?'}–${session.floorEnd ?? '?'} 层`;
}

export function percent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (part / total) * 100));
}

/**
 * 整数数量输入只保留数字。从游戏复制的大数字常把英文逗号或点号用作千分位；
 * 对整数栏位这两种符号都不代表小数，统一去掉后再校验。
 */
export function normalizeCountInput(value: string): string {
  return value.replace(/[.,\s，]/g, '').replace(/\D/g, '');
}

export function parseCountInput(value: string): number | null {
  const normalized = normalizeCountInput(value);
  if (!/^\d+$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isSafeInteger(number) ? number : null;
}

/** 掉率在数据库里存为 0.01% 的整数倍（bp）。 */
export function formatDropRate(bp: number | null): string {
  if (bp === null) return '未记录';
  return `${(bp / 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}%`;
}

export function bpToInput(bp: number | null): string {
  if (bp === null) return '';
  return (bp / 100).toFixed(2).replace(/\.?0+$/, '');
}

export function parsePercentToBp(value: string): number | null {
  const normalized = value.replace(/[,\s%％]/g, '');
  if (normalized === '') return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  const [whole, fraction = ''] = normalized.split('.');
  const bp = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(bp) ? bp : Number.NaN;
}

export function formatPanelValue(value: number | null): string {
  if (value === null) return '未记录';
  return `${value.toLocaleString('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} M`;
}

/** 面板数值以 M（百万）为单位，最多保留两位小数。 */
export function parsePanelValueInput(
  value: string,
): number | null | typeof Number.NaN {
  const normalized = value.replace(/[,\s，]/g, '');
  if (normalized === '') return null;
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(normalized)) {
    return Number.NaN;
  }
  const number = Number(normalized);
  return Number.isFinite(number) && number >= 0 ? number : Number.NaN;
}

export function percentMillionthsToInput(value: number | null): string {
  if (value === null) return '';
  const whole = Math.floor(value / 1_000_000);
  const fraction = String(value % 1_000_000)
    .padStart(6, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

export function formatPercentMillionths(value: number | null): string {
  if (value === null) return '未填写';
  return `${percentMillionthsToInput(value)}%`;
}

export function parsePercentToMillionths(
  value: string,
): number | null | typeof Number.NaN {
  const normalized = value.replace(/[,\s%％]/g, '');
  if (normalized === '') return null;
  if (!/^\d+(?:\.\d{1,6})?$/.test(normalized)) return Number.NaN;
  const [whole, fraction = ''] = normalized.split('.');
  const millionths =
    Number(whole) * 1_000_000 + Number(fraction.padEnd(6, '0'));
  return Number.isSafeInteger(millionths) && millionths <= 100_000_000
    ? millionths
    : Number.NaN;
}
