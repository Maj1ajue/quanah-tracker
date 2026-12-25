import { describe, expect, it } from 'vitest';
import {
  RuleError,
  effectiveSeconds,
  flooredRate,
  validateFloorRange,
  validateHuntDuration,
} from '../src/shared/domain.ts';

describe('时长与取整规则', () => {
  it('刷怪实际用时为可选且不设 99 分钟上限', () => {
    expect(() => validateHuntDuration(1800)).not.toThrow();
    expect(() => validateHuntDuration(5999)).not.toThrow();
    expect(() => validateHuntDuration(6000)).not.toThrow();
    expect(() => validateHuntDuration(600_000)).not.toThrow();
    expect(() => validateHuntDuration(0)).toThrow(RuleError);
    expect(() => validateHuntDuration(1.5)).toThrow(RuleError);
  });

  it('原始用时按秒单位向下取整', () => {
    // 13 分 40 秒，按 60 秒向下取整 = 13 分钟。
    expect(effectiveSeconds(820_000, 60)).toBe(780);
    expect(effectiveSeconds(59_999, 60)).toBe(0);
    expect(effectiveSeconds(1_999, 1)).toBe(1);
    expect(effectiveSeconds(123_456, 30)).toBe(120);
  });

  it('每分钟均产使用整数运算并向下截断', () => {
    expect(flooredRate(100, 780, 2)).toBe('7.69');
    expect(flooredRate(10, 60, 0)).toBe('10');
    expect(flooredRate(1, 60, 6)).toBe('1.000000');
    expect(flooredRate(9_007_199_254_740, 1, 2)).toBe('540431955284400.00');
    expect(() => flooredRate(1, 0, 2)).toThrow(RuleError);
    expect(() => flooredRate(-1, 60, 2)).toThrow(RuleError);
    expect(flooredRate(0, 60, 2)).toBe('0.00');
  });

  it('爬塔楼层范围必须位于 1–150', () => {
    expect(() => validateFloorRange(1, 150)).not.toThrow();
    expect(() => validateFloorRange(150, 150)).not.toThrow();
    expect(() => validateFloorRange(0, 150)).toThrow(RuleError);
    expect(() => validateFloorRange(1, 151)).toThrow(RuleError);
    expect(() => validateFloorRange(20, 10)).toThrow(RuleError);
    expect(() => validateFloorRange(null, 150)).toThrow(RuleError);
  });
});
