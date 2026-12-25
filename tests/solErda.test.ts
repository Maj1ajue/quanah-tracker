import { afterEach, describe, expect, it } from 'vitest';
import { AppError } from '../src/server/service.ts';
import { Extras } from '../src/server/extras.ts';
import { createHunt, createTestLedger } from './helpers.ts';

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
});

function setup(initial = 100) {
  const h = createTestLedger(Date.UTC(2026, 0, 10, 8, 0, 0));
  disposers.push(h.cleanup);
  h.ledger.updateInventory([{ resourceId: 'sol-erda-fragment', quantity: initial }]);
  return h;
}

function errorCode(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return (error as AppError).code;
  }
  return 'NO_ERROR';
}

function solHeld(ledger: ReturnType<typeof createTestLedger>['ledger']): number {
  return (
    ledger.getInventory().entries.find(
      (entry) => entry.resourceId === 'sol-erda-fragment' && entry.variantId === null,
    )?.quantity ?? 0
  );
}

function solLine(session: ReturnType<typeof createHunt>) {
  return session.loot.find((line) => line.resourceId === 'sol-erda-fragment');
}

describe('索尔艾尔达碎片：开始/结束数量差值推导', () => {
  it('本局获取 = 结束 − 开始；确认后库存同步为结束数量，统计只计推导获取量', () => {
    const h = setup(100);
    const session = createHunt(h.ledger, { solErdaStart: 100, solErdaEnd: 130 });
    expect(session.solErdaStart).toBe(100);
    expect(session.solErdaEnd).toBe(130);
    expect(session.solErdaGain).toBe(30);
    expect(solLine(session)).toMatchObject({
      resourceId: 'sol-erda-fragment',
      variantId: null,
      quantity: 30,
      normalizedQuantity: 30,
    });
    // 待确认时还不写入现有资源。
    expect(solHeld(h.ledger)).toBe(100);

    const completed = h.ledger.finalizeSession(session.id);
    expect(completed.status).toBe('completed');
    expect(solHeld(h.ledger)).toBe(130);
    const stats = h.ledger.getStats();
    const group = stats.groups.find((item) => item.activity === 'hunt')!;
    const row = group.resources.find((item) => item.resourceId === 'sol-erda-fragment')!;
    expect(row.quantity).toBe(30);
    expect(row.recordedCount).toBe(1);
    expect(row.rate).toBe('1.00');
    const ledger = new Extras(h.db, { now: h.now }).getResourceLedger();
    const entry = ledger.entries.find((item) => item.resourceId === 'sol-erda-fragment')!;
    expect(entry).toMatchObject({
      totalAcquired: 30,
      directAcquired: 30,
      currentQuantity: 130,
      currentRecorded: true,
    });
  });

  it('待确认补录可保存/修正差值；结束小于开始默认拒绝，确认按 0 后不写负数', () => {
    const h = setup(100);
    const session = createHunt(h.ledger, {});
    expect(solLine(session)).toBeUndefined();
    expect(
      errorCode(() =>
        h.ledger.saveSessionDetails(session.id, {
          entries: [],
          solErdaStart: 100,
          solErdaEnd: 80,
        }),
      ),
    ).toBe('SOL_ERDA_DECREASED');
    const saved = h.ledger.saveSessionDetails(session.id, {
      entries: [],
      solErdaStart: 100,
      solErdaEnd: 120,
    });
    expect(saved.solErdaGain).toBe(20);
    expect(solLine(saved)?.quantity).toBe(20);
    expect(solHeld(h.ledger)).toBe(100);

    // 两栏都留空表示关闭差值模式，不应当被误判为“缺一栏”。
    const cleared = h.ledger.saveSessionDetails(session.id, {
      entries: [],
      solErdaStart: null,
      solErdaEnd: null,
    });
    expect(cleared.solErdaGain).toBeNull();
    expect(solLine(cleared)).toBeUndefined();

    const clamped = h.ledger.saveSessionDetails(session.id, {
      entries: [],
      solErdaStart: 100,
      solErdaEnd: 80,
      solErdaClampZero: true,
    });
    expect(clamped.solErdaGain).toBe(0);
    expect(solLine(clamped)?.quantity).toBe(0);
    h.ledger.finalizeSession(session.id);
    expect(solHeld(h.ledger)).toBe(80);
    const qty = h.ledger
      .getStats()
      .groups.flatMap((group) => group.resources)
      .find((row) => row.resourceId === 'sol-erda-fragment')?.quantity;
    expect(qty).toBe(0);
  });

  it('结束数量小于开始且未确认按 0 时，创建直接拒绝；非法数量/缺一栏也拒绝', () => {
    const h = setup(100);
    expect(
      errorCode(() => createHunt(h.ledger, { solErdaStart: 100, solErdaEnd: 80 })),
    ).toBe('SOL_ERDA_DECREASED');
    expect(
      errorCode(() => createHunt(h.ledger, { solErdaStart: 100 })),
    ).toBe('SOL_ERDA_PAIR_REQUIRED');
    expect(
      errorCode(() => createHunt(h.ledger, { solErdaStart: 1.5, solErdaEnd: 2 })),
    ).toBe('INVALID_SOL_ERDA_QUANTITY');
    expect(
      errorCode(() => createHunt(h.ledger, { solErdaStart: -1, solErdaEnd: 2 })),
    ).toBe('INVALID_SOL_ERDA_QUANTITY');
    expect(h.ledger.listSessions()).toHaveLength(0);
    expect(solHeld(h.ledger)).toBe(100);
  });

  it('修正按差值调整库存；删除按本局推导获取回滚', () => {
    const h = setup(100);
    const session = createHunt(h.ledger, { solErdaStart: 100, solErdaEnd: 150 });
    h.ledger.finalizeSession(session.id);
    expect(solHeld(h.ledger)).toBe(150);

    // 只改开始数量（基线修正）：结束数量不变，库存保持 150，推导获取变为 30。
    const correctedStart = h.ledger.correctSession(session.id, {
      reason: '修正基线', entries: [], solErdaStart: 120, solErdaEnd: 150,
    });
    expect(correctedStart.solErdaGain).toBe(30);
    expect(solHeld(h.ledger)).toBe(150);

    // 改结束数量 170：库存按结束数量差值 +20，推导获取 = 50。
    const correctedEnd = h.ledger.correctSession(session.id, {
      reason: '补记结束数量', entries: [], solErdaStart: 120, solErdaEnd: 170,
    });
    expect(correctedEnd.solErdaGain).toBe(50);
    expect(solHeld(h.ledger)).toBe(170);
    expect(
      h.ledger
        .getStats()
        .groups.flatMap((group) => group.resources)
        .find((row) => row.resourceId === 'sol-erda-fragment')?.quantity,
    ).toBe(50);

    // 下调结束数量 130：库存 -40，推导获取 = 10。
    const lowered = h.ledger.correctSession(session.id, {
      reason: '下调结束数量', entries: [], solErdaStart: 120, solErdaEnd: 130,
    });
    expect(lowered.solErdaGain).toBe(10);
    expect(solHeld(h.ledger)).toBe(130);

    // 无关修正（不提交 sol 字段）沿用已保存差值。
    const unrelated = h.ledger.correctSession(session.id, {
      reason: '改用时', entries: [], durationSeconds: 900,
    });
    expect(unrelated.solErdaGain).toBe(10);
    expect(solHeld(h.ledger)).toBe(130);

    h.ledger.deleteCompletedSession(session.id);
    // 删除按本局推导获取 10 回滚，保留开始前基线 120。
    expect(solHeld(h.ledger)).toBe(120);
    expect(h.ledger.getStats().groups).toHaveLength(0);
  });

  it('基线可读取现有资源预填：初始持有与开始基线不同时，确认仍同步为结束数量', () => {
    const h = setup(70);
    const session = createHunt(h.ledger, { solErdaStart: 100, solErdaEnd: 180 });
    h.ledger.finalizeSession(session.id);
    expect(solHeld(h.ledger)).toBe(180);
    const row = h.ledger
      .getStats()
      .groups.flatMap((group) => group.resources)
      .find((item) => item.resourceId === 'sol-erda-fragment')!;
    expect(row.quantity).toBe(80);
  });
});
