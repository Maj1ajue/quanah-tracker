import { afterEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BOSS_ICON_PLAN,
  FORGE_ICON_PLAN,
  forgeEquipmentImageUrl,
} from '../src/shared/gameIcons.ts';
import {
  bossGoalAssociations,
  computeBossGoalProgress,
  newBossGoal,
} from '../src/client/bossGoals.ts';
import { Extras } from '../src/server/extras.ts';
import { createTestLedger } from './helpers.ts';

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
});

function setup() {
  const h = createTestLedger(Date.UTC(2026, 0, 10, 8));
  disposers.push(h.cleanup);
  return { h, extras: new Extras(h.db, { now: h.now }) };
}

describe('BOSS 物品获取目标', () => {
  it('默认关联第一个预设；无历史样本时显示样本不足，不再用理论掉率估算', () => {
    const { h } = setup();
    const catalog = h.ledger.getCatalog();
    const resource = catalog.resources.find((item) => item.id === 'magic-eyepatch')!;
    expect(bossGoalAssociations('magic-eyepatch')).toEqual([
      { bossId: 'damien', bossName: '戴米安', difficulty: 'hard', difficultyName: '困难' },
    ]);
    expect(bossGoalAssociations('huge-fear')).toEqual([
      { bossId: 'gloom', bossName: '至暗魔晶', difficulty: 'chaos', difficultyName: '混沌' },
    ]);
    const hugeFear = catalog.resources.find((item) => item.id === 'huge-fear')!;
    const hugeFearGoal = newBossGoal({
      resourceId: 'huge-fear',
      bossId: 'gloom',
      difficulty: 'chaos',
      targetQuantity: 1,
      ticketPerClearOverride: null,
    });
    const hugeFearProgress = computeBossGoalProgress(hugeFearGoal, {
      resource: hugeFear,
      inventory: h.ledger.getInventory(),
      bossStats: null,
    });
    expect(hugeFearProgress).toMatchObject({
      defaultTicketsPerClear: 2,
      ticketResourceName: '银票',
      ticketsPerClear: 2,
      actualClears: 0,
      actualGoldTickets: 0,
      actualSilverTickets: 0,
      actualDropQuantity: 0,
      avgDropPerClear: null,
      estimatedClears: null,
      estimatedTickets: null,
      estimateSource: 'insufficient',
      status: 'insufficient_samples',
    });
    for (const legacyField of [
      'baseRateBp',
      'calculatedRateBp',
      'theoryClears',
      'theoryTickets',
      'loadoutDropRateBp',
    ]) {
      expect(legacyField in hugeFearProgress).toBe(false);
    }
    const goal = newBossGoal({
      resourceId: 'magic-eyepatch',
      bossId: 'damien',
      difficulty: 'hard',
      targetQuantity: 10,
      ticketPerClearOverride: null,
    }, '2026-01-10T08:00:00.000Z');
    const progress = computeBossGoalProgress(goal, {
      resource,
      inventory: h.ledger.getInventory(),
      bossStats: null,
    });
    expect(progress).toMatchObject({
      current: 0,
      remaining: 10,
      inventoryRecorded: false,
      ticketResourceName: '银票',
      defaultTicketsPerClear: 2,
      ticketsPerClear: 2,
      ticketManual: false,
      estimateSource: 'insufficient',
      status: 'insufficient_samples',
      estimatedClears: null,
      estimatedTickets: null,
    });
  });

  it('历史实际单次平均掉落估算、实际通过次数、门票修正与达成停止估算', () => {
    const { h, extras } = setup();
    h.ledger.updateInventory([
      { resourceId: 'silver-ticket', quantity: 100 },
      { resourceId: 'gold-ticket', quantity: 100 },
    ]);
    const record = extras.createBossRecord({
      bossId: 'gloom',
      difficulty: 'chaos',
      clears: 2,
      entries: [{ resourceId: 'huge-fear', quantity: 1, dropClears: 1 }],
    });
    extras.finalizeBossRecord(record.id);
    const catalog = h.ledger.getCatalog();
    const resource = catalog.resources.find((item) => item.id === 'huge-fear')!;
    const goal = newBossGoal({
      resourceId: 'huge-fear',
      bossId: 'gloom',
      difficulty: 'chaos',
      targetQuantity: 2,
      ticketPerClearOverride: 3,
    });
    expect(goal.ticketHistory).toHaveLength(1);
    expect(goal.ticketHistory[0]).toMatchObject({ from: null, to: 3 });
    const progress = computeBossGoalProgress(goal, {
      resource,
      inventory: h.ledger.getInventory(),
      bossStats: extras.getBossStats(),
    });
    expect(progress.current).toBe(1);
    expect(progress.remaining).toBe(1);
    expect(progress.inventoryRecorded).toBe(true);
    expect(progress.actualClears).toBe(2);
    expect(progress.actualSilverTickets).toBe(4);
    expect(progress.actualGoldTickets).toBe(0);
    expect(progress.actualDropQuantity).toBe(1);
    expect(progress.avgDropPerClear).toBe(0.5);
    expect(progress.estimatedClears).toBe(2);
    expect(progress.estimatedTickets).toBe(6);
    expect(progress.estimateSource).toBe('history');
    expect(progress.status).toBe('in_progress');
    expect(progress.ticketManual).toBe(true);
    expect(progress.ticketsPerClear).toBe(3);
    expect(progress.defaultTicketsPerClear).toBe(2);

    h.ledger.updateInventory([{ resourceId: 'huge-fear', quantity: 2 }]);
    const achieved = computeBossGoalProgress(goal, {
      resource,
      inventory: h.ledger.getInventory(),
      bossStats: extras.getBossStats(),
    });
    expect(achieved.remaining).toBe(0);
    expect(achieved.status).toBe('achieved');
    expect(achieved.estimateSource).toBe('achieved');
    expect(achieved.estimatedClears).toBe(0);
    expect(achieved.estimatedTickets).toBe(0);
  });

  it('无预设关联与无样本时显示样本不足；平均掉落为 0 时也不估算', () => {
    const { h, extras } = setup();
    const resource = h.ledger
      .getCatalog()
      .resources.find((item) => item.id === 'genesis-badge')!;
    expect(bossGoalAssociations('genesis-badge')).toEqual([]);
    const goal = newBossGoal({
      resourceId: 'genesis-badge',
      bossId: 'black-mage',
      difficulty: 'hard',
      targetQuantity: 1,
      ticketPerClearOverride: null,
    });
    const progress = computeBossGoalProgress(goal, {
      resource,
      inventory: h.ledger.getInventory(),
      bossStats: extras.getBossStats(),
    });
    expect(progress.estimateSource).toBe('insufficient');
    expect(progress.status).toBe('insufficient_samples');
    expect(progress.estimatedClears).toBeNull();
    expect(progress.estimatedTickets).toBeNull();

    // 有已确认通过，但该物品历史实际掉落为 0：仍显示样本不足，不猜测。
    h.ledger.updateInventory([
      { resourceId: 'silver-ticket', quantity: 100 },
      { resourceId: 'gold-ticket', quantity: 100 },
    ]);
    const noDrop = extras.createBossRecord({
      bossId: 'black-mage',
      difficulty: 'hard',
      clears: 2,
      entries: [],
    });
    extras.finalizeBossRecord(noDrop.id);
    const zeroDrop = computeBossGoalProgress(goal, {
      resource,
      inventory: h.ledger.getInventory(),
      bossStats: extras.getBossStats(),
    });
    expect(zeroDrop.actualClears).toBe(2);
    expect(zeroDrop.actualDropQuantity).toBe(0);
    expect(zeroDrop.avgDropPerClear).toBe(0);
    expect(zeroDrop.estimatedClears).toBeNull();
    expect(zeroDrop.estimatedTickets).toBeNull();
    expect(zeroDrop.estimateSource).toBe('zero-drop');
    expect(zeroDrop.status).toBe('insufficient_samples');
  });
});

describe('BOSS 图标静态映射', () => {
  it('计划内图标已复制且运行时路径不依赖本机 img 目录', () => {
    for (const item of BOSS_ICON_PLAN) {
      if (item.file === null) continue;
      expect(existsSync(resolve('public/item-icons', item.file))).toBe(true);
    }
    expect(BOSS_ICON_PLAN.find((item) => item.resourceId === 'huge-fear')?.file).toBe('endless-terror.png');
    for (const item of FORGE_ICON_PLAN) {
      expect(existsSync(resolve('public/item-icons', item.file))).toBe(true);
    }
    expect(forgeEquipmentImageUrl('巨大的恐惧')).toBe('/item-icons/endless-terror.png');
    expect(forgeEquipmentImageUrl('[全息] 巨大的恐惧')).toBe('/item-icons/hologram-endless-terror.png');
    expect(forgeEquipmentImageUrl('永恒法师帽子')).toMatch(/^\/item-icons\/forge\/.+\.png$/);
    expect(forgeEquipmentImageUrl('武器')).toBeNull();
    expect(forgeEquipmentImageUrl('破晓坠饰')).toMatch(/^\/item-icons\/forge\/.+\.png$/);
  });

  it('目录资源与内置装备引用的图标文件全部存在，不产生裂图', () => {
    const { h, extras } = setup();
    const catalog = h.ledger.getCatalog();
    for (const resource of catalog.resources) {
      expect(resource.icon).toBeTruthy();
      expect(existsSync(resolve('public/item-icons', resource.icon!))).toBe(true);
      for (const variant of resource.variants) {
        expect(variant.icon).toBeTruthy();
        expect(existsSync(resolve('public/item-icons', variant.icon!))).toBe(true);
      }
    }
    for (const item of extras.listForgeEquipment()) {
      if (!item.image) continue;
      expect(item.image.startsWith('/item-icons/')).toBe(true);
      expect(existsSync(resolve('public', item.image.slice(1)))).toBe(true);
    }
  });
});
