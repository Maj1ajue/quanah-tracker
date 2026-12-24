import { describe, expect, it } from 'vitest';
import { localTimeBucket } from '../src/server/timeGrouping.ts';

describe('北京时间统计分组', () => {
  it('按天在北京时间零点切换，并给出本地日的起止 UTC 时间', () => {
    expect(localTimeBucket('2026-12-23T15:59:59.000Z', 'day')).toEqual({
      key: 'day:2026-12-23',
      label: '2026-12-23',
      startAt: '2026-12-22T16:00:00.000Z',
      endAt: '2026-12-23T16:00:00.000Z',
    });
    expect(localTimeBucket('2026-12-23T16:00:00.000Z', 'day')).toMatchObject({
      label: '2026-12-24',
      startAt: '2026-12-23T16:00:00.000Z',
      endAt: '2026-12-24T16:00:00.000Z',
    });
  });

  it('按 ISO 周分桶，周一至周日，并正确处理跨年的周编号', () => {
    const sunday = localTimeBucket('2027-01-03T15:59:59.000Z', 'week');
    expect(sunday.label).toBe('2026-W53');
    expect(sunday.startAt).toBe('2026-12-27T16:00:00.000Z');
    expect(sunday.endAt).toBe('2027-01-03T16:00:00.000Z');

    const monday = localTimeBucket('2027-01-03T16:00:00.000Z', 'week');
    expect(monday).toMatchObject({
      label: '2027-W01',
      startAt: '2027-01-03T16:00:00.000Z',
      endAt: '2027-01-10T16:00:00.000Z',
    });
    expect(localTimeBucket('2026-12-31T16:30:00.000Z', 'week').label).toBe(
      '2026-W53',
    );
  });

  it('按月在北京时间月初切换，并给出本地月的起止 UTC 时间', () => {
    expect(localTimeBucket('2026-12-31T15:59:59.000Z', 'month')).toEqual({
      key: 'month:2026-12',
      label: '2026-12',
      startAt: '2026-11-30T16:00:00.000Z',
      endAt: '2026-12-31T16:00:00.000Z',
    });
    expect(localTimeBucket('2026-12-31T16:00:00.000Z', 'month')).toEqual({
      key: 'month:2027-01',
      label: '2027-01',
      startAt: '2026-12-31T16:00:00.000Z',
      endAt: '2027-01-31T16:00:00.000Z',
    });
  });

  it('拒绝无效时间戳', () => {
    expect(() => localTimeBucket('not-a-date', 'day')).toThrow(RangeError);
  });
});
