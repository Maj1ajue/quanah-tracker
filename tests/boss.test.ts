import { afterEach, describe, expect, it } from 'vitest';
import {
  BOSSES,
  BOSS_CHAOTIC_BOX_CHOICES,
  BOSS_CHAOTIC_BOX_RESOURCE_ID,
  BOSS_COMMON_DROP_RESOURCE_IDS,
  BOSS_DIFFICULTY_IDS,
  BOSS_DROP_RESOURCE_IDS,
  BOSS_GIANT_MASS_RESOURCE_ID,
  BOSS_GOLD3_DROP_RESOURCE_IDS,
  BOSS_LEGACY_DROP_RESOURCE_IDS,
  bossDefaultDrops,
  findBossDifficulty,
} from '../src/shared/boss.ts';
import { Extras } from '../src/server/extras.ts';
import { AppError } from '../src/server/service.ts';
import { efficiencyFromStats } from '../src/client/goals.ts';
import { createTestLedger, createTower } from './helpers.ts';

function setup() {
  const h = createTestLedger(Date.UTC(2026, 0, 10, 8, 0, 0));
  const extras = new Extras(h.db, { now: h.now });
  return { h, extras, ledger: h.ledger };
}

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
});
function trackedSetup() {
  const value = setup();
  disposers.push(value.h.cleanup);
  return value;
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

const ids = (bossId: string, difficulty: string) =>
  bossDefaultDrops(bossId, difficulty).map((drop) => drop.resourceId);

describe('BOSS 掉落配置 v8', () => {
  it('新增凶星·普通；仅 3 金票难度共用统一 6 项掉落池', () => {
    expect(BOSSES).toHaveLength(16);
    const allDifficulties = BOSSES.flatMap((boss) =>
      boss.difficulties.map((difficulty) => ({ boss: boss.name, ...difficulty })),
    );
    expect(allDifficulties).toHaveLength(21);
    expect(allDifficulties.every((d) =>
      (BOSS_DIFFICULTY_IDS as readonly string[]).includes(d.id),
    )).toBe(true);
    expect(BOSSES.map((boss) => boss.name)).toEqual([
      '斯乌', '戴米安', '露希妲', '威尔', '至暗魔晶', '敦凯尔', '真·希拉',
      '神选者塞伦', '监视者卡尔洛斯', '最初的对抗者', '卡琳', '灿烂的凶星',
      '林波', '瓦尔德里克斯', '守护天使绿水灵', '黑魔法师',
    ]);
    const malefic = BOSSES.find((boss) => boss.id === 'malefic-star')!;
    expect(malefic.difficulties.map((d) => [d.id, d.name])).toEqual([
      ['normal', '普通'],
      ['hard', '困难'],
    ]);
    expect(malefic.difficulties[0]).toMatchObject({
      ticketResourceId: 'gold-ticket',
      ticketsPerClear: 1,
    });
    // 普通凶星：永恒混沌漆黑饰品箱、辉耀箱子上四、Q币 ×10、两个金票通用掉落。
    expect(ids('malefic-star', 'normal')).toEqual([
      'eternal-chaos-dark-box',
      'quanah-eternal-armor-box',
      'qcoin',
      'grindstone-of-life',
      'mapae-fragment',
    ]);
    // 敦凯尔·困难只展示这 3 项。
    expect(ids('darknell', 'hard')).toEqual([
      'estella-earrings',
      'commander-earring',
      'qcoin',
    ]);
    // 三金票难度（含凶星·困难）统一为同一套 6 项掉落池。
    expect(BOSS_GOLD3_DROP_RESOURCE_IDS).toEqual([
      'advanced-quanah-eternal-armor-box',
      'qcoin',
      'chaotic-pitched-accessory-box',
      'giant-quanah-crystal-mass',
      'grindstone-of-life',
      'mapae-fragment',
    ]);
    for (const boss of BOSSES) {
      for (const difficulty of boss.difficulties) {
        const pool = ids(boss.id, difficulty.id);
        if (difficulty.ticketResourceId === 'gold-ticket' && difficulty.ticketsPerClear === 3) {
          expect(pool).toEqual([...BOSS_GOLD3_DROP_RESOURCE_IDS]);
        }
        if (difficulty.ticketResourceId === 'gold-ticket') {
          for (const commonId of BOSS_COMMON_DROP_RESOURCE_IDS) {
            expect(pool).toContain(commonId);
          }
        } else {
          for (const commonId of BOSS_COMMON_DROP_RESOURCE_IDS) {
            expect(pool).not.toContain(commonId);
          }
        }
        expect(pool).not.toContain('sol-erda-fragment');
        for (const jewel of ['prismatic-jewel-gem', 'purple-jewel', 'gray-jewel', 'blue-jewel', 'green-jewel', 'red-jewel']) {
          expect(pool).not.toContain(jewel);
        }
        expect(new Set(pool).size).toBe(pool.length);
      }
    }
    expect(BOSS_COMMON_DROP_RESOURCE_IDS).toEqual(['grindstone-of-life', 'mapae-fragment']);
    expect(BOSS_CHAOTIC_BOX_CHOICES.map((item) => item.resourceId)).toEqual([
      'berserked', 'magic-eyepatch', 'dreamy-belt', 'cursed-spellbook-box',
      'huge-fear', 'commander-earring', 'source-of-suffering',
    ]);
  });

  it('新物品、金票通用掉落与旧资源适用范围正确，索尔艾尔达碎片退出 BOSS 池和候选', () => {
    const { ledger } = trackedSetup();
    const resources = new Map(ledger.getCatalog().resources.map((r) => [r.id, r]));
    for (const id of BOSS_DROP_RESOURCE_IDS) {
      expect(resources.has(id)).toBe(true);
    }
    for (const id of ['berserked', BOSS_CHAOTIC_BOX_RESOURCE_ID, BOSS_GIANT_MASS_RESOURCE_ID]) {
      expect(resources.get(id)?.scopes).toContain('boss');
    }
    for (const id of BOSS_COMMON_DROP_RESOURCE_IDS) {
      expect(resources.get(id)?.scopes).toContain('boss');
    }
    expect(resources.get('grindstone-of-life')?.name).toBe('生命研磨石 / 磨刀石');
    expect(resources.get('mapae-fragment')?.name).toBe('马牌碎片');
    expect(resources.get('berserked')?.icon).toBe('boss/berserked.png');
    expect(resources.get('chaotic-pitched-accessory-box')?.icon).toBe('boss/chaotic-pitched-accessory-box.png');
    expect(resources.get('giant-quanah-crystal-mass')?.icon).toBe('qcoin-100.png');
    for (const id of ['sol-erda-fragment', 'prismatic-jewel-gem', 'purple-jewel', 'red-jewel']) {
      expect(resources.get(id)?.scopes).not.toContain('boss');
      expect((BOSS_DROP_RESOURCE_IDS as readonly string[]).includes(id)).toBe(false);
    }
    for (const id of BOSS_LEGACY_DROP_RESOURCE_IDS) {
      expect(resources.has(id)).toBe(true);
      expect((BOSS_DROP_RESOURCE_IDS as readonly string[]).includes(id)).toBe(false);
    }
    expect(findBossDifficulty('malefic-star', 'normal')).toBeDefined();
    expect(findBossDifficulty('darknell', 'normal')).toBeUndefined();
  });

  it('DROP NOTES 写明研磨石、马牌碎片、饰品箱和巨型水晶块规则', () => {
    const { extras, ledger } = trackedSetup();
    const catalog = ledger.getCatalog();
    expect(catalog.resources.find((item) => item.id === 'grindstone-of-life')?.name)
      .toBe('生命研磨石 / 磨刀石');
    expect(() => extras.getBossStats({ difficulty: 'normal' })).not.toThrow();
    expect(() => extras.getBossStats({ bossId: 'malefic-star', difficulty: 'normal' })).not.toThrow();
    expect(errorCode(() => extras.getBossStats({ bossId: 'darknell', difficulty: 'normal' }))).toBe('INVALID_BOSS_DIFFICULTY');
    expect(errorCode(() => extras.getBossStats({ difficulty: 'mythic' as never }))).toBe('INVALID_DIFFICULTY');
  });
});

describe('BOSS 录入、实际口径与可编辑掉落池', () => {
  it('留空/0 都保留在池内统计；仅池内物品展示；单次平均 = 总数 ÷ 实际通过次数', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'silver-ticket', quantity: 10 }]);
    const created = extras.createBossRecord({
      bossId: 'will', difficulty: 'hard', clears: 2, actualSeconds: 120,
      note: '实际口径', entries: [
        { resourceId: 'twilight-mark', quantity: 2 },
        { resourceId: 'cursed-spellbook-box', quantity: 0 },
        { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
      ],
    });
    expect(created.dropPool).toEqual(['twilight-mark', 'cursed-spellbook-box', 'qcoin']);
    expect(created.ticketsDefault).toBe(4);
    expect(created.ticketsUsed).toBe(4);
    expect(created.ticketsManual).toBe(false);
    const completed = extras.finalizeBossRecord(created.id);
    expect(completed.status).toBe('completed');
    const stats = extras.getBossStats();
    const group = stats.difficultyGroups.find((item) => item.key === 'will|hard')!;
    expect(group.drops.map((drop) => drop.resourceId)).toEqual([
      'twilight-mark', 'cursed-spellbook-box', 'qcoin',
    ]);
    expect(group.drops.find((d) => d.resourceId === 'twilight-mark')).toMatchObject({ quantity: 2, clears: 2, avgPerClear: 1 });
    expect(group.drops.find((d) => d.resourceId === 'cursed-spellbook-box')).toMatchObject({ quantity: 0, clears: 2, avgPerClear: 0 });
    expect(group.drops.find((d) => d.resourceId === 'qcoin')).toMatchObject({ quantity: 30, clears: 2, avgPerClear: 15 });
    expect(group.drops.some((drop) => drop.resourceId === 'estella-earrings')).toBe(false);
    expect(stats.global.totalQuantity).toBe(32);
    const qcoin = ledger.getInventory().entries.find((entry) => entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-10');
    expect(qcoin?.quantity).toBe(3);
    expect(ledger.getInventory().entries.find((entry) => entry.resourceId === 'silver-ticket')?.quantity).toBe(6);
    const efficiency = efficiencyFromStats(ledger.getStats()).get('twilight-mark');
    expect(efficiency).toEqual({ quantity: 2, seconds: 120, samples: 1 });
    const csv = extras.bossStatsCsv(stats);
    expect(csv).toContain('单次平均实际掉落');
    expect(csv).toContain('被诅咒的魔道书选择箱');
    expect(csv).not.toContain('至少1件');
    ledger.updateResourceVisibility(['twilight-mark']);
    expect(extras.getBossStats().difficultyGroups[0]!.drops.some((drop) => drop.resourceId === 'twilight-mark')).toBe(false);
  });

  it('手动门票、库存不足整笔回滚、放弃待确认和活动互斥', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'silver-ticket', quantity: 2 }]);
    const pending = extras.createBossRecord({
      bossId: 'damien', difficulty: 'hard', clears: 2, ticketsUsed: 3, entries: [],
    });
    expect(pending.ticketsDefault).toBe(4);
    expect(pending.ticketsUsed).toBe(3);
    expect(pending.ticketsManual).toBe(true);
    expect(errorCode(() => extras.finalizeBossRecord(pending.id))).toBe('INVENTORY_INSUFFICIENT');
    expect(extras.getBossRecord(pending.id).status).toBe('pending');
    expect(ledger.getInventory().entries.find((entry) => entry.resourceId === 'silver-ticket')?.quantity).toBe(2);
    const voided = extras.voidBossRecord(pending.id, '放弃测试');
    expect(voided.status).toBe('void');
    expect(extras.getBossStats().difficultyGroups).toHaveLength(0);
    const session = createTower(ledger, {});
    expect(session.status).toBe('running');
    expect(errorCode(() => extras.createBossRecord({
      bossId: 'will', difficulty: 'hard', clears: 1, entries: [],
    }))).toBe('ACTIVE_SESSION_EXISTS');
  });

  it('增减掉落池：新增项空白也展示为 0，移除项不再展示，显式 0 保留', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'silver-ticket', quantity: 20 }]);
    const record = extras.createBossRecord({
      bossId: 'will', difficulty: 'hard', clears: 3,
      dropPool: ['twilight-mark', 'commander-earring', 'dreamy-belt', 'qcoin'],
      entries: [
        { resourceId: 'twilight-mark', quantity: 0 },
        { resourceId: 'commander-earring', quantity: 4 },
      ],
    });
    expect(record.dropPool).toEqual(['twilight-mark', 'commander-earring', 'dreamy-belt', 'qcoin']);
    extras.finalizeBossRecord(record.id);
    const group = extras.getBossStats().difficultyGroups[0]!;
    expect(group.drops.map((drop) => [drop.resourceId, drop.quantity, drop.avgPerClear])).toEqual([
      ['twilight-mark', 0, 0],
      ['commander-earring', 4, 4 / 3],
      ['dreamy-belt', 0, 0],
      ['qcoin', 0, 0],
    ]);
    expect(group.drops.some((drop) => drop.resourceId === 'cursed-spellbook-box')).toBe(false);
  });

  it('修正与删除按差额回滚库存、门票和统计；库存不足整笔失败', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'silver-ticket', quantity: 10 }]);
    const record = extras.createBossRecord({
      bossId: 'will', difficulty: 'hard', clears: 2, ticketsUsed: 3,
      entries: [
        { resourceId: 'twilight-mark', quantity: 2 },
      ],
    });
    extras.finalizeBossRecord(record.id);
    const qty = (resourceId: string) =>
      ledger.getInventory().entries.find((entry) => entry.resourceId === resourceId)?.quantity ?? 0;
    expect(qty('silver-ticket')).toBe(7);
    expect(qty('twilight-mark')).toBe(2);
    // 未知物品应被拒绝且不改数据。
    expect(errorCode(() => extras.correctBossRecord(record.id, {
      bossId: 'will', difficulty: 'hard', clears: 1, entries: [],
      dropPool: ['quest-not-real'],
    }))).toBe('INVALID_BOSS_DROP_POOL');
    const fixed = extras.correctBossRecord(record.id, {
      bossId: 'will', difficulty: 'hard', clears: 1, ticketsUsed: null, actualSeconds: 45,
      note: '修正后备注', loadoutSlot: record.loadout!.slot,
      dropPool: ['twilight-mark', 'commander-earring'],
      entries: [
        { resourceId: 'twilight-mark', quantity: 1 },
        { resourceId: 'commander-earring', quantity: 2 },
      ],
    });
    expect(fixed).toMatchObject({ clears: 1, ticketsDefault: 2, ticketsUsed: 2, ticketsManual: false, actualMs: 45_000, note: '修正后备注' });
    expect(fixed.loot.map((line) => [line.resourceId, line.quantity])).toEqual([
      ['twilight-mark', 1], ['commander-earring', 2],
    ]);
    expect(qty('silver-ticket')).toBe(8);
    expect(qty('twilight-mark')).toBe(1);
    expect(qty('commander-earring')).toBe(2);
    const group = extras.getBossStats().difficultyGroups[0]!;
    expect(group.drops.map((drop) => [drop.resourceId, drop.quantity])).toEqual([
      ['twilight-mark', 1], ['commander-earring', 2],
    ]);
    expect(errorCode(() => extras.correctBossRecord(record.id, {
      bossId: 'will', difficulty: 'hard', clears: 2, ticketsUsed: 999, entries: [],
    }))).toBe('INVENTORY_INSUFFICIENT');
    expect(extras.getBossRecord(record.id)).toMatchObject({ clears: 1, ticketsUsed: 2 });
    expect(qty('silver-ticket')).toBe(8);
    extras.deleteBossRecord(record.id);
    expect(qty('silver-ticket')).toBe(10);
    expect(qty('twilight-mark')).toBe(0);
    expect(qty('commander-earring')).toBe(0);
    expect(extras.getBossStats().difficultyGroups).toHaveLength(0);
  });

  it('待确认记录也可修正，且修正不提前扣库存；确认后才生效', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'silver-ticket', quantity: 10 }]);
    const pending = extras.createBossRecord({
      bossId: 'damien', difficulty: 'hard', clears: 2,
      entries: [{ resourceId: 'magic-eyepatch', quantity: 2 }],
    });
    const edited = extras.correctBossRecord(pending.id, {
      bossId: 'damien', difficulty: 'hard', clears: 3, ticketsUsed: 2,
      dropPool: ['magic-eyepatch', 'qcoin', 'berserked'],
      entries: [{ resourceId: 'magic-eyepatch', quantity: 0 }],
    });
    expect(edited).toMatchObject({ status: 'pending', clears: 3, ticketsUsed: 2, ticketsManual: true });
    expect(ledger.getInventory().entries.find((entry) => entry.resourceId === 'magic-eyepatch')).toBeUndefined();
    expect(ledger.getInventory().entries.find((entry) => entry.resourceId === 'silver-ticket')?.quantity).toBe(10);
    extras.finalizeBossRecord(pending.id);
    expect(ledger.getInventory().entries.find((entry) => entry.resourceId === 'silver-ticket')?.quantity).toBe(8);
    const group = extras.getBossStats().difficultyGroups[0]!;
    expect(group.drops.map((drop) => [drop.resourceId, drop.quantity])).toEqual([
      ['magic-eyepatch', 0], ['qcoin', 0], ['berserked', 0],
    ]);
  });

  it('凶星可从困难改为普通：门票默认/手动、通过次数、掉落数量与池同步修改', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'gold-ticket', quantity: 100 }]);
    const original = extras.createBossRecord({
      bossId: 'malefic-star', difficulty: 'hard', clears: 1,
      entries: [{ resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 1 }],
    });
    extras.finalizeBossRecord(original.id);
    const expectedPool = ids('malefic-star', 'normal');
    const corrected = extras.correctBossRecord(original.id, {
      bossId: 'malefic-star', difficulty: 'normal', clears: 48,
      ticketsUsed: 16, dropPool: expectedPool,
      entries: [{ resourceId: 'quanah-eternal-armor-box', quantity: 1 }],
    });
    expect(corrected).toMatchObject({
      bossId: 'malefic-star', difficulty: 'normal', difficultyName: '普通',
      clears: 48, ticketPerClear: 1, ticketResourceId: 'gold-ticket',
      ticketsDefault: 48, ticketsUsed: 16, ticketsManual: true,
    });
    expect(corrected.dropPool).toEqual(expectedPool);
    expect(corrected.chaoticBoxChoices).toEqual([]);
    const inventory = ledger.getInventory().entries;
    const gold = inventory.find((entry) => entry.resourceId === 'gold-ticket')?.quantity;
    const upper = inventory.find((entry) => entry.resourceId === 'quanah-eternal-armor-box')?.quantity;
    const qcoin10 = inventory.find((entry) => entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-10')?.quantity ?? 0;
    expect(gold).toBe(84); // 100 - 3 + 3 - 16
    expect(upper).toBe(1);
    expect(qcoin10).toBe(0);
    const stats = extras.getBossStats();
    expect(stats.difficultyGroups).toHaveLength(1);
    const group = stats.difficultyGroups[0]!;
    expect(group).toMatchObject({
      key: 'malefic-star|normal', clears: 48, goldTickets: 16, silverTickets: 0,
      recordCount: 1, totalQuantity: 1,
    });
    expect(group.drops.map((drop) => [drop.resourceId, drop.quantity, drop.avgPerClear])).toEqual([
      ['eternal-chaos-dark-box', 0, 0],
      ['quanah-eternal-armor-box', 1, 1 / 48],
      ['qcoin', 0, 0],
      ['grindstone-of-life', 0, 0],
      ['mapae-fragment', 0, 0],
    ]);
    const ledgerView = extras.getResourceLedger();
    expect(ledgerView.bossTicketConsumptions[0]).toMatchObject({ difficulty: 'normal', clears: 48, ticketsUsed: 16, ticketsManual: true });
  });
});

describe('金票三连掉落池：特殊开箱记录', () => {
  it('混沌漆黑饰品箱每次必须手动自选；确认后对应物品 +1，箱子和巨型水晶块不直接留库存', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'gold-ticket', quantity: 20 }]);
    expect(errorCode(() => extras.createBossRecord({
      bossId: 'kalos', difficulty: 'extreme', clears: 1,
      entries: [{ resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID, quantity: 1 }],
    }))).toBe('CHAOTIC_CHOICES_REQUIRED');
    expect(errorCode(() => extras.createBossRecord({
      bossId: 'kalos', difficulty: 'extreme', clears: 1,
      entries: [{ resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID, quantity: 2 }],
      chaoticBoxChoices: [{ resourceId: 'magic-eyepatch', quantity: 1 }],
    }))).toBe('CHAOTIC_CHOICE_TOTAL_MISMATCH');
    const record = extras.createBossRecord({
      bossId: 'kalos', difficulty: 'extreme', clears: 1,
      entries: [
        { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 1 },
        { resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID, quantity: 2 },
        { resourceId: BOSS_GIANT_MASS_RESOURCE_ID, quantity: 1 },
      ],
      chaoticBoxChoices: [
        { resourceId: 'magic-eyepatch', quantity: 1 },
        { resourceId: 'dreamy-belt', quantity: 1 },
      ],
    });
    expect(record.dropPool).toEqual([...BOSS_GOLD3_DROP_RESOURCE_IDS]);
    expect(record.chaoticBoxChoices).toEqual([
      { resourceId: 'magic-eyepatch', quantity: 1 },
      { resourceId: 'dreamy-belt', quantity: 1 },
    ]);
    expect(ledger.getInventory().entries.some((entry) => entry.resourceId === BOSS_CHAOTIC_BOX_RESOURCE_ID)).toBe(false);
    extras.finalizeBossRecord(record.id);
    const qty = (resourceId: string, variantId: string | null = null) =>
      ledger.getInventory().entries.find((entry) => entry.resourceId === resourceId && (entry.variantId ?? null) === variantId)?.quantity ?? 0;
    expect(qty('gold-ticket')).toBe(17);
    expect(qty('magic-eyepatch')).toBe(1);
    expect(qty('dreamy-belt')).toBe(1);
    expect(qty('qcoin', 'qcoin-10')).toBe(1);
    expect(qty('qcoin', 'qcoin-100')).toBe(1);
    expect(qty(BOSS_CHAOTIC_BOX_RESOURCE_ID)).toBe(0);
    expect(qty(BOSS_GIANT_MASS_RESOURCE_ID)).toBe(0);
    const stats = extras.getBossStats();
    const group = stats.difficultyGroups[0]!;
    expect(group.drops.map((drop) => [drop.resourceId, drop.quantity])).toEqual([
      ['advanced-quanah-eternal-armor-box', 0],
      ['qcoin', 10],
      [BOSS_CHAOTIC_BOX_RESOURCE_ID, 2],
      [BOSS_GIANT_MASS_RESOURCE_ID, 1],
      ['grindstone-of-life', 0],
      ['mapae-fragment', 0],
    ]);
    expect(group.totalQuantity).toBe(13);
    const ledgerView = extras.getResourceLedger();
    const entry = (id: string) => ledgerView.entries.find((item) => item.resourceId === id)!;
    expect(entry('magic-eyepatch').bossAcquired).toBe(1);
    expect(entry('dreamy-belt').bossAcquired).toBe(1);
    expect(entry('qcoin').bossAcquired).toBe(110);
    expect(entry('qcoin').totalAcquired).toBe(110);
    // 修正自选：只按旧/新奖励差额调整库存，不把箱子本身写进库存。
    const revised = extras.correctBossRecord(record.id, {
      bossId: 'kalos', difficulty: 'extreme', clears: 1,
      entries: [
        { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 1 },
        { resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID, quantity: 2 },
        { resourceId: BOSS_GIANT_MASS_RESOURCE_ID, quantity: 1 },
      ],
      chaoticBoxChoices: [{ resourceId: 'magic-eyepatch', quantity: 2 }],
    });
    expect(revised.chaoticBoxChoices).toEqual([{ resourceId: 'magic-eyepatch', quantity: 2 }]);
    expect(qty('magic-eyepatch')).toBe(2);
    expect(qty('dreamy-belt')).toBe(0);
    expect(qty('gold-ticket')).toBe(17);
    extras.deleteBossRecord(record.id);
    expect(qty('magic-eyepatch')).toBe(0);
    expect(qty('qcoin', 'qcoin-10')).toBe(0);
    expect(qty('qcoin', 'qcoin-100')).toBe(0);
    expect(qty('gold-ticket')).toBe(20);
    expect(extras.getBossStats().difficultyGroups).toHaveLength(0);
    expect(extras.getBossStats().global.drops).toEqual([]);
  });

  it('7 个自选物品之外的目标或重复选择会被拒绝', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'gold-ticket', quantity: 20 }]);
    expect(errorCode(() => extras.createBossRecord({
      bossId: 'kalos', difficulty: 'extreme', clears: 1,
      entries: [{ resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID, quantity: 1 }],
      chaoticBoxChoices: [{ resourceId: 'berserked', quantity: 1 }, { resourceId: 'berserked', quantity: 1 }],
    }))).toBe('DUPLICATE_CHAOTIC_CHOICE');
    expect(errorCode(() => extras.createBossRecord({
      bossId: 'kalos', difficulty: 'extreme', clears: 1,
      entries: [{ resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID, quantity: 1 }],
      chaoticBoxChoices: [{ resourceId: 'estella-earrings', quantity: 1 }],
    }))).toBe('INVALID_CHAOTIC_CHOICES');
    // 没有箱数时不能凭空写入自选结果。
    expect(errorCode(() => extras.createBossRecord({
      bossId: 'kalos', difficulty: 'extreme', clears: 1, entries: [],
      chaoticBoxChoices: [{ resourceId: 'berserked', quantity: 1 }],
    }))).toBe('CHAOTIC_CHOICE_TOTAL_MISMATCH');
  });

  it('现有资源中使用混沌漆黑饰品箱必须手动自选，使用巨型水晶块获得 Q币 ×100', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([
      { resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID, quantity: 2 },
      { resourceId: BOSS_GIANT_MASS_RESOURCE_ID, quantity: 2 },
    ]);
    expect(errorCode(() => extras.consumeInventory({
      resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID, quantity: 1,
    }))).toBe('CHAOTIC_BOX_CHOICE_REQUIRED');
    expect(ledger.getInventory().entries.find((entry) => entry.resourceId === BOSS_CHAOTIC_BOX_RESOURCE_ID)?.quantity).toBe(2);
    const first = extras.consumeInventory({
      resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID, quantity: 1,
      rewardResourceId: 'source-of-suffering',
    });
    expect(first).toMatchObject({
      resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID,
      action: 'use', note: '手动使用', quantity: 1,
      rewardResourceId: 'source-of-suffering', rewardQuantity: 1,
    });
    expect(first.rewardResourceName).toBe('痛苦根源');
    expect(ledger.getInventory().entries.find((entry) => entry.resourceId === BOSS_CHAOTIC_BOX_RESOURCE_ID)?.quantity).toBe(1);
    expect(ledger.getInventory().entries.find((entry) => entry.resourceId === 'source-of-suffering')?.quantity).toBe(1);
    const massUse = extras.consumeInventory({
      resourceId: BOSS_GIANT_MASS_RESOURCE_ID, quantity: 2,
    });
    expect(massUse).toMatchObject({
      action: 'use', quantity: 2, rewardResourceId: 'qcoin', rewardQuantity: 200,
    });
    const qcoin100 = ledger.getInventory().entries.find((entry) => entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-100');
    expect(qcoin100?.quantity).toBe(2);
    const ledgerView = extras.getResourceLedger();
    expect(ledgerView.entries.find((entry) => entry.resourceId === 'source-of-suffering')).toMatchObject({
      rewardAcquired: 1, totalAcquired: 1,
    });
    expect(ledgerView.entries.find((entry) => entry.resourceId === 'qcoin')).toMatchObject({
      rewardAcquired: 200, totalAcquired: 200, currentQuantity: 200,
    });
    expect(ledgerView.inventoryConsumptions).toHaveLength(2);
    const boxRow = ledgerView.inventoryConsumptions.find((item) => item.resourceId === BOSS_CHAOTIC_BOX_RESOURCE_ID)!;
    expect(boxRow).toMatchObject({ rewardResourceId: 'source-of-suffering', rewardResourceName: '痛苦根源', rewardQuantity: 1 });
    expect(errorCode(() => extras.consumeInventory({
      resourceId: BOSS_CHAOTIC_BOX_RESOURCE_ID, quantity: 2,
      rewardResourceId: 'dreamy-belt',
    }))).toBe('INVENTORY_INSUFFICIENT');
    expect(ledger.getInventory().entries.find((entry) => entry.resourceId === 'dreamy-belt')).toBeUndefined();
  });
});
