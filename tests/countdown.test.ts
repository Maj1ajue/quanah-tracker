import { describe, expect, it } from 'vitest';
import {
  COUNTDOWN_TARGET_MS,
  countdownParts,
} from '../src/client/countdown.ts';

describe('Q区全局倒计时', () => {
  it('使用指定 UTC 目标并在到期后停在已结束', () => {
    expect(new Date(COUNTDOWN_TARGET_MS).toISOString()).toBe(
      '2027-03-09T23:59:00.000Z',
    );
    expect(countdownParts(COUNTDOWN_TARGET_MS)).toMatchObject({
      ended: true,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
    });
    expect(countdownParts(COUNTDOWN_TARGET_MS - 86_400_000)).toEqual({
      ended: false,
      days: 1,
      hours: 0,
      minutes: 0,
      seconds: 0,
    });
    expect(countdownParts(COUNTDOWN_TARGET_MS - 1001)).toMatchObject({
      ended: false,
      seconds: 2,
    });
    expect(countdownParts(COUNTDOWN_TARGET_MS + 3_600_000)).toEqual({
      ended: true,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
    });
  });
});
