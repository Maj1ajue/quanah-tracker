export type Activity = 'hunt' | 'tower';
export type ResourceScope = Activity | 'boss';
export type ResourceKind = 'count' | 'qcoin' | 'exp';
export type SessionStatus = 'running' | 'pending' | 'completed' | 'void';

/** 刷怪用时是可选项且不设业务上限，仅受 JavaScript 可表示日期范围约束。 */
export const HUNT_DURATION_LIMIT = 8_640_000_000_000;
export const MAX_QUANTITY = Number.MAX_SAFE_INTEGER;
export const MAX_RATE_DECIMALS = 6;
export const MAX_FLOOR = 150;
export const MAX_ROUNDING_STEP = 86_400;

/** 刷怪结束后可补录实际用时；留空表示未记录，不存在 99 分钟等业务上限。 */
export function validateHuntDuration(value: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RuleError('刷怪实际用时（可选）必须是正整数秒。', 'INVALID_DURATION');
  }
  if (value > HUNT_DURATION_LIMIT) {
    throw new RuleError(
      '刷怪实际用时超出可记录范围。',
      'DURATION_LIMIT',
    );
  }
}

export function validateRounding(stepSeconds: number, decimals: number): void {
  if (
    !Number.isInteger(stepSeconds) ||
    stepSeconds < 1 ||
    stepSeconds > MAX_ROUNDING_STEP
  ) {
    throw new RuleError(
      `用时取整单位必须是 1–${MAX_ROUNDING_STEP} 之间的整数秒。`,
      'INVALID_ROUNDING_STEP',
    );
  }
  if (
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > MAX_RATE_DECIMALS
  ) {
    throw new RuleError('均产小数位必须是 0–6 的整数。', 'INVALID_RATE_DECIMALS');
  }
}

export function validateFloorRange(
  start: number | null,
  end: number | null,
): void {
  if (
    start === null ||
    end === null ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 1 ||
    end > MAX_FLOOR ||
    start > end
  ) {
    throw new RuleError(
      '爬塔必须填写 1–150 之间的结束层。',
      'INVALID_FLOOR_RANGE',
    );
  }
}

/**
 * 原始毫秒先用整毫秒取整到设置的单位，再换算成有效秒数。
 * 例如 13 分 40 秒按 60 秒向下取整，结果是 13 分钟。
 */
export function effectiveSeconds(actualMs: number, stepSeconds: number): number {
  if (!Number.isFinite(actualMs) || actualMs < 0) {
    throw new RuleError('原始用时无效。', 'INVALID_DURATION');
  }
  if (!Number.isInteger(stepSeconds) || stepSeconds < 1) {
    throw new RuleError('用时取整单位无效。', 'INVALID_ROUNDING_STEP');
  }
  return Math.floor(actualMs / (stepSeconds * 1000)) * stepSeconds;
}

export function wholeSeconds(actualMs: number): number {
  return Math.floor(Math.max(0, actualMs) / 1000);
}

/**
 * 计算每分钟产出并向下截断到指定小数位。全部使用 BigInt 做整数运算，
 * 不经过浮点数，因此不会出现 7.69 被表示成 7.689999… 后再次截断的问题。
 */
export function flooredRate(
  quantity: number,
  seconds: number,
  decimals: number,
): string {
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RuleError('数量必须是非负安全整数。', 'INVALID_QUANTITY');
  }
  if (!Number.isSafeInteger(seconds) || seconds <= 0) {
    throw new RuleError('有效用时必须大于零才能计算每分钟均产。', 'ZERO_DURATION');
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_RATE_DECIMALS) {
    throw new RuleError('均产小数位无效。', 'INVALID_RATE_DECIMALS');
  }
  const scale = 10n ** BigInt(decimals);
  const truncated = (BigInt(quantity) * 60n * scale) / BigInt(seconds);
  if (decimals === 0) return truncated.toString();
  const digits = truncated.toString().padStart(decimals + 1, '0');
  return `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
}

export function activityLabel(activity: Activity): string {
  return activity === 'hunt' ? '刷怪' : '爬塔';
}

export function formatLimit(seconds: number): string {
  const minutes = seconds / 60;
  return Number.isInteger(minutes) ? `${minutes} 分钟` : `${seconds} 秒`;
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} 小时`);
  if (m) parts.push(`${m} 分`);
  if (s || parts.length === 0) parts.push(`${s} 秒`);
  return parts.join(' ');
}

export function formatMinutes(seconds: number): string {
  return (seconds / 60).toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
  });
}

export function modeHasVariants(kind: ResourceKind): boolean {
  return kind === 'qcoin';
}

export class RuleError extends Error {
  code: string;

  constructor(message: string, code = 'INVALID') {
    super(message);
    this.name = 'RuleError';
    this.code = code;
  }
}
