import { afterEach, describe, expect, it } from 'vitest';
import { Extras } from '../src/server/extras.ts';
import { createTestLedger, createHunt, createTower } from './helpers.ts';

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
});

function setup() {
  const h = createTestLedger(Date.UTC(2026, 0, 10, 8, 0, 0));
  disposers.push(h.cleanup);
  const extras = new Extras(h.db, { now: h.now });
  return { h, extras, ledger: h.ledger };
}

describe('现有资源只读台账：总获取、总消耗与消耗详情', () => {
  it('汇总已确认刷怪/分解/BOSS获取、BOSS门票和强化消耗，手动库存不计入历史获取', () => {
    const { h, extras, ledger } = setup();
    const session = createHunt(ledger, {
      durationSeconds: 600,
      roundingStepSeconds: 10,
    });
    ledger.saveSessionDetails(session.id, {
      entries: [
        { resourceId: 'mesos', quantity: 100 },
        { resourceId: 'exp', quantity: 1000 },
        { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 2 },
        { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
        { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 4 },
      ],
      dismantleTotalSingleQcoin: 20,
    });
    ledger.finalizeSession(session.id);
    const tower = createTower(ledger);
    ledger.saveSessionDetails(tower.id, {
      entries: [{ resourceId: 'prismatic-jewel-gem', quantity: 5 }],
    });
    h.advance(60_000);
    ledger.stopSession(tower.id);
    ledger.updateSession(tower.id, { floorStart: 1, floorEnd: 1 });
    ledger.finalizeSession(tower.id);
    ledger.updateInventory([
      { resourceId: 'silver-ticket', quantity: 10 },
      { resourceId: 'gold-ticket', quantity: 10 },
      { resourceId: 'mapae-fragment', quantity: 10 },
    ]);

    h.advance(1000);
    const will = extras.createBossRecord({
      bossId: 'will', difficulty: 'hard', clears: 2, ticketsUsed: 3,
      note: '手动门票与通用掉落', entries: [
        { resourceId: 'twilight-mark', quantity: 2, dropClears: 1 },
        { resourceId: 'commander-earring', quantity: 7, dropClears: 2 },
      ],
    });
    extras.finalizeBossRecord(will.id);

    h.advance(1000);
    const seren = extras.createBossRecord({
      bossId: 'chosen-seren', difficulty: 'hard', clears: 1, entries: [],
    });
    extras.finalizeBossRecord(seren.id);

    // 待确认与已放弃记录均不得进入历史总获取/总消耗。
    h.advance(1000);
    const voided = extras.createBossRecord({
      bossId: 'lotus', difficulty: 'hard', clears: 1, ticketsUsed: 2, entries: [],
    });
    extras.voidBossRecord(voided.id, '台账测试放弃');
    const pending = extras.createBossRecord({
      bossId: 'damien', difficulty: 'hard', clears: 3, ticketsUsed: 9, entries: [],
    });
    expect(pending.status).toBe('pending');

    h.advance(1000);
    const qcoinHat = extras.listForgeEquipment().find((item) => item.name === '永恒法师帽子')!;
    const mapae = extras.listForgeEquipment().find((item) => item.name === '监察官马牌（Inspector Mapae）')!;
    const forgeQcoin = extras.createForgeRecord({
      equipmentId: qcoinHat.id, type: 'star',
      nodes: [{ name: '16星', remaining: 430 }],
    });
    const forgeMapae = extras.createForgeRecord({
      equipmentId: mapae.id, type: 'potential',
      nodes: [{ name: '假3', remaining: 7 }],
    });
    expect(forgeQcoin.totalConsumed).toBe(20);
    expect(forgeMapae.totalConsumed).toBe(3);
    ledger.updateInventory([{ resourceId: 'mesos', quantity: 90 }]);

    const data = extras.getResourceLedger();
    const byId = new Map(data.entries.map((entry) => [entry.resourceId, entry]));
    expect(byId.get('qcoin')).toMatchObject({
      totalAcquired: 450,
      directAcquired: 432,
      dismantledQcoinAcquired: 18,
      totalConsumed: 20,
      forgeConsumed: 20,
      currentQuantity: 430,
      currentRecorded: true,
    });
    expect(byId.get('mesos')).toMatchObject({
      totalAcquired: 100,
      totalConsumed: 0,
      currentQuantity: 90,
    });
    expect(byId.get('prismatic-jewel-gem')).toMatchObject({
      totalAcquired: 5,
      directAcquired: 5,
      bossAcquired: 0,
      totalConsumed: 0,
      currentQuantity: 5,
    });
    expect(byId.get('commander-earring')).toMatchObject({
      totalAcquired: 7,
      directAcquired: 0,
      bossAcquired: 7,
      totalConsumed: 0,
      currentQuantity: 7,
    });
    expect(byId.get('silver-ticket')).toMatchObject({
      totalAcquired: 0,
      totalConsumed: 3,
      bossTicketConsumed: 3,
      currentQuantity: 7,
    });
    expect(byId.get('gold-ticket')).toMatchObject({
      totalConsumed: 1,
      bossTicketConsumed: 1,
      currentQuantity: 9,
    });
    expect(byId.get('mapae-fragment')).toMatchObject({
      totalAcquired: 0,
      totalConsumed: 3,
      forgeConsumed: 3,
      currentQuantity: 7,
    });
    expect(byId.get('exp')).toMatchObject({
      totalAcquired: 1000,
      totalConsumed: 0,
      currentQuantity: 1000,
    });

    expect(data.bossTicketConsumptions.map((item) => ({
      bossId: item.bossId,
      ticket: item.ticketResourceId,
      tickets: item.ticketsUsed,
      manual: item.ticketsManual,
      clears: item.clears,
    }))).toEqual([
      { bossId: 'chosen-seren', ticket: 'gold-ticket', tickets: 1, manual: false, clears: 1 },
      { bossId: 'will', ticket: 'silver-ticket', tickets: 3, manual: true, clears: 2 },
    ]);
    expect(data.bossTicketConsumptions[1]).toMatchObject({
      bossName: '威尔', difficultyName: '困难', note: '手动门票与通用掉落',
    });
    expect(data.bossTicketConsumptions.some((item) => item.recordId === pending.id)).toBe(false);
    expect(data.bossTicketConsumptions.some((item) => item.recordId === voided.id)).toBe(false);

    const qcoinDetails = data.forgeConsumptions.filter((item) => item.resourceId === 'qcoin');
    expect(qcoinDetails).toHaveLength(1);
    expect(qcoinDetails[0]).toMatchObject({
      equipmentName: '永恒法师帽子', type: 'star', typeLabel: '上星', totalConsumed: 20,
    });
    const mapaeDetails = data.forgeConsumptions.filter((item) => item.resourceId === 'mapae-fragment');
    expect(mapaeDetails).toHaveLength(1);
    expect(mapaeDetails[0]).toMatchObject({
      equipmentName: '监察官马牌（Inspector Mapae）', type: 'potential', typeLabel: '洗潜能',
      totalConsumed: 3,
    });
  });
});
