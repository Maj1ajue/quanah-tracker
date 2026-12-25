import { afterEach, describe, expect, it } from 'vitest';
import { Extras } from '../src/server/extras.ts';
import { AppError } from '../src/server/service.ts';
import { createTestLedger } from './helpers.ts';

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
});

function setup() {
  const h = createTestLedger(Date.UTC(2026, 0, 10, 8, 0, 0));
  disposers.push(h.cleanup);
  return { h, ledger: h.ledger, extras: new Extras(h.db, { now: h.now }) };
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

describe('现有资源：手动使用与丢失（含分配卡兑换金币）', () => {
  it('使用只减少当前持有，累计获取不变，流水可在资源台账查到', () => {
    const { h, ledger, extras } = setup();
    ledger.updateInventory([{ resourceId: 'prismatic-jewel-gem', quantity: 10 }]);
    h.advance(60_000);
    const consumed = extras.consumeInventory({
      resourceId: 'prismatic-jewel-gem',
      quantity: 3,
      action: 'use',
    });
    expect(consumed).toMatchObject({
      resourceId: 'prismatic-jewel-gem',
      quantity: 3,
      normalizedQuantity: 3,
      action: 'use',
      note: '手动使用',
      goldGained: null,
    });
    expect(
      ledger.getInventory().entries.find(
        (entry) => entry.resourceId === 'prismatic-jewel-gem',
      )?.quantity,
    ).toBe(7);
    const view = extras.getResourceLedger();
    const entry = view.entries.find(
      (item) => item.resourceId === 'prismatic-jewel-gem',
    )!;
    expect(entry).toMatchObject({
      totalAcquired: 0,
      totalConsumed: 3,
      manualConsumed: 3,
      currentQuantity: 7,
      currentRecorded: true,
    });
    expect(view.inventoryConsumptions).toHaveLength(1);
    expect(view.inventoryConsumptions[0]).toMatchObject({
      resourceName: '彩宝石',
      time: new Date(h.now()).toISOString(),
      action: 'use',
      note: '手动使用',
      quantity: 3,
    });
  });

  it('箱子类与其他消耗品使用，装备/饰品/BOSS 掉落装备改为丢失', () => {
    const { ledger, extras } = setup();
    ledger.updateInventory([
      { resourceId: 'twilight-mark', quantity: 5 },
      { resourceId: 'quanah-eternal-armor-box', quantity: 4 },
      { resourceId: 'eternal-chaos-dark-box', quantity: 4 },
      { resourceId: 'cursed-spellbook-box', quantity: 4 },
      { resourceId: 'mitras-rage-box', quantity: 4 },
    ]);
    // 名称含“箱子/宝箱”的装备/BOSS 掉落优先按“使用”处理。
    for (const resourceId of [
      'quanah-eternal-armor-box',
      'eternal-chaos-dark-box',
      'cursed-spellbook-box',
      'mitras-rage-box',
    ]) {
      expect(
        extras.consumeInventory({ resourceId, quantity: 1, action: 'use' }).note,
      ).toBe('手动使用');
    }
    expect(
      errorCode(() =>
        extras.consumeInventory({
          resourceId: 'twilight-mark',
          quantity: 2,
          action: 'use',
        }),
      ),
    ).toBe('INVALID_CONSUMPTION_ACTION');
    const lost = extras.consumeInventory({
      resourceId: 'twilight-mark',
      quantity: 2,
      action: 'lost',
    });
    expect(lost).toMatchObject({ action: 'lost', note: '手动丢失', goldGained: null });
    expect(
      ledger.getInventory().entries.find(
        (entry) => entry.resourceId === 'twilight-mark',
      )?.quantity,
    ).toBe(3);
    // 旧的 break 动作不能再用于新的手动流水；old 流水仍在迁移后保留。
    expect(
      errorCode(() =>
        extras.consumeInventory({
          resourceId: 'twilight-mark',
          quantity: 1,
          action: 'break',
        }),
      ),
    ).toBe('INVALID_CONSUMPTION_ACTION');
  });

  it('Q币、金票、银票、金币、马牌不提供普通使用/丢失，走既有独立台账', () => {
    const { ledger, extras } = setup();
    ledger.updateInventory([
      { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 30 },
      { resourceId: 'gold-ticket', quantity: 5 },
      { resourceId: 'silver-ticket', quantity: 5 },
      { resourceId: 'mesos', quantity: 5 },
      { resourceId: 'mapae-fragment', quantity: 5 },
    ]);
    for (const resourceId of [
      'qcoin',
      'gold-ticket',
      'silver-ticket',
      'mesos',
      'mapae-fragment',
    ]) {
      expect(
        errorCode(() =>
          extras.consumeInventory({ resourceId, quantity: 1, action: 'use' }),
        ),
      ).toBe('MANUAL_CONSUMPTION_EXCLUDED');
    }
    expect(
      ledger.getInventory().entries.find(
        (entry) => entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-1',
      )?.quantity,
    ).toBe(30);
    expect(extras.getResourceLedger().inventoryConsumptions).toHaveLength(0);
  });

  it('使用分配卡：每张自动增加 2,500,000 金币，记录消耗与兑换获取，多张按倍数累加', () => {
    const { ledger, extras } = setup();
    ledger.updateInventory([
      { resourceId: 'allotment-card', quantity: 5 },
      { resourceId: 'mesos', quantity: 100 },
    ]);
    const consumed = extras.consumeInventory({
      resourceId: 'allotment-card',
      quantity: 2,
      action: 'use',
    });
    expect(consumed).toMatchObject({
      resourceId: 'allotment-card',
      quantity: 2,
      action: 'use',
      note: '使用分配卡换取金币',
      goldGained: 5_000_000,
    });
    const inventory = ledger.getInventory().entries;
    expect(
      inventory.find((entry) => entry.resourceId === 'allotment-card')?.quantity,
    ).toBe(3);
    expect(inventory.find((entry) => entry.resourceId === 'mesos')?.quantity).toBe(
      5_000_100,
    );
    const view = extras.getResourceLedger();
    const mesos = view.entries.find((entry) => entry.resourceId === 'mesos')!;
    expect(mesos).toMatchObject({
      totalAcquired: 5_000_000,
      exchangeAcquired: 5_000_000,
      currentQuantity: 5_000_100,
    });
    const card = view.entries.find((entry) => entry.resourceId === 'allotment-card')!;
    expect(card).toMatchObject({ totalConsumed: 2, manualConsumed: 2, currentQuantity: 3 });
    expect(view.inventoryConsumptions[0]).toMatchObject({
      resourceId: 'allotment-card',
      note: '使用分配卡换取金币',
      goldGained: 5_000_000,
    });
    expect(view.inventoryExchanges).toHaveLength(1);
    expect(view.inventoryExchanges[0]).toMatchObject({
      sourceResourceId: 'allotment-card',
      sourceQuantity: 2,
      targetResourceId: 'mesos',
      targetQuantity: 5_000_000,
      note: '使用分配卡换取金币',
    });

    // 多张按倍数累加
    extras.consumeInventory({
      resourceId: 'allotment-card',
      quantity: 3,
      action: 'use',
    });
    expect(
      ledger
        .getInventory()
        .entries.find((entry) => entry.resourceId === 'mesos')?.quantity,
    ).toBe(12_500_100);
    const after = extras.getResourceLedger();
    expect(after.entries.find((entry) => entry.resourceId === 'mesos')).toMatchObject({
      totalAcquired: 12_500_000,
      exchangeAcquired: 12_500_000,
    });
    expect(after.inventoryExchanges).toHaveLength(2);
    expect(after.inventoryExchanges[0]!.targetQuantity).toBe(7_500_000);
  });

  it('分配卡库存不足或数量非法时整笔回滚，不增加金币、不新增消耗流水与兑换获取', () => {
    const { ledger, extras } = setup();
    ledger.updateInventory([
      { resourceId: 'allotment-card', quantity: 1 },
      { resourceId: 'mesos', quantity: 10 },
    ]);
    expect(
      errorCode(() =>
        extras.consumeInventory({
          resourceId: 'allotment-card',
          quantity: 2,
          action: 'use',
        }),
      ),
    ).toBe('INVENTORY_INSUFFICIENT');
    expect(
      ledger.getInventory().entries.find((entry) => entry.resourceId === 'mesos')
        ?.quantity,
    ).toBe(10);
    expect(
      ledger.getInventory().entries.find(
        (entry) => entry.resourceId === 'allotment-card',
      )?.quantity,
    ).toBe(1);
    expect(extras.getResourceLedger().inventoryConsumptions).toHaveLength(0);
    expect(extras.getResourceLedger().inventoryExchanges).toHaveLength(0);
    expect(
      errorCode(() =>
        extras.consumeInventory({
          resourceId: 'allotment-card',
          quantity: 0,
          action: 'use',
        }),
      ),
    ).toBe('INVALID_NUMBER');
    expect(
      ledger.getInventory().entries.find(
        (entry) => entry.resourceId === 'allotment-card',
      )?.quantity,
    ).toBe(1);
    expect(extras.getResourceLedger().inventoryConsumptions).toHaveLength(0);
    expect(extras.getResourceLedger().inventoryExchanges).toHaveLength(0);
  });

  it('库存不足或数量非法时整笔回滚，不新增消耗流水', () => {
    const { ledger, extras } = setup();
    ledger.updateInventory([{ resourceId: 'sol-erda-fragment', quantity: 2 }]);
    expect(
      errorCode(() =>
        extras.consumeInventory({
          resourceId: 'sol-erda-fragment',
          quantity: 3,
          action: 'use',
        }),
      ),
    ).toBe('INVENTORY_INSUFFICIENT');
    expect(
      ledger.getInventory().entries.find(
        (entry) => entry.resourceId === 'sol-erda-fragment',
      )?.quantity,
    ).toBe(2);
    expect(extras.getResourceLedger().inventoryConsumptions).toHaveLength(0);
    expect(
      errorCode(() =>
        extras.consumeInventory({
          resourceId: 'sol-erda-fragment',
          quantity: 0,
          action: 'use',
        }),
      ),
    ).toBe('INVALID_NUMBER');
    expect(extras.getResourceLedger().inventoryConsumptions).toHaveLength(0);
  });
});
