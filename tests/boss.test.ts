import { afterEach, describe, expect, it } from 'vitest';
import {
  actualPresetRateBp,
  BOSSES,
  BOSS_COMMON_DROP_RESOURCE_IDS,
  BOSS_DROP_RESOURCE_IDS,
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

describe('第二批：BOSS 内置配置', () => {
  it('16 个 BOSS、仅非普通难度、门票与关键预设掉率正确', () => {
    expect(BOSSES).toHaveLength(16);
    const allDifficulties = BOSSES.flatMap((boss) =>
      boss.difficulties.map((difficulty) => ({ boss: boss.name, ...difficulty })),
    );
    expect(allDifficulties).toHaveLength(20);
    expect(allDifficulties.every((d) => ['hard', 'chaos', 'extreme'].includes(d.id))).toBe(true);
    expect(BOSSES.map((boss) => boss.name)).toEqual([
      '斯乌', '戴米安', '露希妲', '威尔', '至暗魔晶', '敦凯尔', '真·希拉',
      '神选者塞伦', '监视者卡尔洛斯', '最初的对抗者', '卡琳', '灿烂的凶星',
      '林波', '瓦尔德里克斯', '守护天使绿水灵', '黑魔法师',
    ]);
    const lotus = BOSSES.find((boss) => boss.id === 'lotus')!;
    expect(lotus.difficulties.map((d) => [d.id, d.ticketResourceId, d.ticketsPerClear])).toEqual([
      ['hard', 'silver-ticket', 2],
      ['extreme', 'gold-ticket', 2],
    ]);
    const darknell = BOSSES.find((boss) => boss.id === 'darknell')!;
    expect(darknell.difficulties.map((d) => d.id)).toEqual(['hard']);
    expect(darknell.difficulties.map((d) => d.drops)).toEqual([
      [
        { resourceId: 'estella-earrings', baseRateBp: 2000 },
        { resourceId: 'commander-earring', baseRateBp: 500 },
      ],
    ]);
    const gloom = BOSSES.find((boss) => boss.id === 'gloom')!;
    expect(gloom.name).toBe('至暗魔晶');
    expect(gloom.aliases).toContain('大眼');
    expect(gloom.difficulties[0]!.drops).toEqual([
      { resourceId: 'huge-fear', baseRateBp: 200 },
      { resourceId: 'estella-earrings', baseRateBp: 2500 },
    ]);
    const lucid = BOSSES.find((boss) => boss.id === 'lucid')!;
    expect(lucid.difficulties[0]!.drops).toEqual([
      { resourceId: 'dreamy-belt', baseRateBp: 10 },
      { resourceId: 'twilight-mark', baseRateBp: 2000 },
      { resourceId: 'eternal-chaos-dark-box', baseRateBp: null },
    ]);
    const kalos = BOSSES.find((boss) => boss.id === 'kalos')!;
    const first = BOSSES.find((boss) => boss.id === 'first-adversary')!;
    const malefic = BOSSES.find((boss) => boss.id === 'malefic-star')!;
    expect(kalos.difficulties[0]!.drops).toEqual([
      { resourceId: 'advanced-quanah-eternal-armor-box', baseRateBp: null },
    ]);
    expect(first.difficulties[0]!.drops).toEqual(kalos.difficulties[0]!.drops);
    expect(malefic.difficulties[0]!.drops).toEqual([
      { resourceId: 'eternal-chaos-dark-box', baseRateBp: null },
      { resourceId: 'quanah-eternal-armor-box', baseRateBp: null },
    ]);
    expect(BOSSES.find((boss) => boss.id === 'will')!.difficulties[0]!.drops).toEqual([
      { resourceId: 'twilight-mark', baseRateBp: 2500 },
      { resourceId: 'cursed-spellbook-box', baseRateBp: 300 },
    ]);
    expect(BOSSES.find((boss) => boss.id === 'verus-hilla')!.difficulties[0]!.drops).toEqual([
      { resourceId: 'source-of-suffering', baseRateBp: 500 },
      { resourceId: 'daybreak-pendant', baseRateBp: 2000 },
    ]);
    expect(BOSSES.find((boss) => boss.id === 'chosen-seren')!.difficulties.map((d) => d.drops)).toEqual([
      [
        { resourceId: 'daybreak-pendant', baseRateBp: 800 },
        { resourceId: 'mitras-rage-box', baseRateBp: 150 },
      ],
      [
        { resourceId: 'daybreak-pendant', baseRateBp: 2000 },
        { resourceId: 'mitras-rage-box', baseRateBp: 300 },
      ],
    ]);
    expect(BOSSES.find((boss) => boss.id === 'kaling')!.difficulties.every((d) => d.drops.length === 0)).toBe(true);
    const slime = BOSSES.find((boss) => boss.id === 'guardian-angel-slime')!;
    expect(slime.difficulties[0]!.drops).toEqual([]);
    const blackMage = BOSSES.find((boss) => boss.id === 'black-mage')!;
    expect(blackMage.difficulties.every((d) => d.drops.length === 0)).toBe(true);
    expect(actualPresetRateBp(300, 33300)).toBe(1299);
    expect(actualPresetRateBp(5000, 50_000)).toBe(10_000);
  });

  it('15 个 BOSS 专属掉落与 9 个通用掉落均在目录，巨大恐惧使用真实图标', () => {
    const { ledger } = trackedSetup();
    const resources = new Map(ledger.getCatalog().resources.map((r) => [r.id, r]));
    for (const id of BOSS_DROP_RESOURCE_IDS) {
      expect(resources.has(id)).toBe(true);
    }
    expect(resources.get('magic-eyepatch')?.name).toBe('蕴藏魔力的眼罩');
    expect(resources.get('magic-eyepatch')?.aliases).toContain('附有魔力的眼罩');
    expect(resources.get('magic-eyepatch')?.icon).toBe('boss/magic-eyepatch.png');
    expect(resources.get('huge-fear')?.icon).toBe('endless-terror.png');
    expect(resources.get('genesis-badge')?.icon).toBe('boss/genesis-badge.png');
    expect(resources.get('magic-eyepatch')?.scopes).toContain('boss');
    expect(resources.get('twilight-mark')?.scopes).toContain('boss');
    expect(resources.get('quanah-eternal-armor-box')?.scopes).toContain('boss');
    expect(resources.get('huge-fear')?.name).toBe('巨大的恐惧');
    expect(resources.get('daybreak-pendant')?.name).toBe('破晓坠饰');
    for (const id of BOSS_COMMON_DROP_RESOURCE_IDS) {
      expect(resources.get(id)?.scopes).toContain('boss');
    }
    expect(resources.get('prismatic-jewel-gem')?.name).toBe('彩宝石');
    expect(resources.get('purple-jewel')?.name).toBe('紫宝石');
    expect(resources.get('gray-jewel')?.name).toBe('灰宝石');
    expect(resources.get('blue-jewel')?.name).toBe('蓝宝石');
    expect(resources.get('green-jewel')?.name).toBe('绿宝石');
    expect(resources.get('red-jewel')?.name).toBe('红宝石');
    expect(resources.get('sacred-symbol-selector-coupon')?.name).toBe('原初徽章交换券');
    expect(resources.get('arcane-symbol-selector-coupon')?.name).toBe('神秘徽章交换券');
    expect(resources.get('sol-erda-fragment')?.name).toBe('索尔艾尔达碎片');
  });

  it('每个 BOSS 难度都默认追加 9 个通用掉落，未明确掉率且不串台', () => {
    expect(BOSS_COMMON_DROP_RESOURCE_IDS).toHaveLength(9);
    for (const boss of BOSSES) {
      for (const difficulty of boss.difficulties) {
        const drops = bossDefaultDrops(boss.id, difficulty.id);
        expect(drops).toEqual([
          ...difficulty.drops,
          ...BOSS_COMMON_DROP_RESOURCE_IDS.map((resourceId) => ({
            resourceId,
            baseRateBp: null,
          })),
        ]);
        expect(new Set(drops.map((drop) => drop.resourceId)).size).toBe(drops.length);
      }
    }
    expect(bossDefaultDrops('darknell', 'chaos')).toEqual([]);
    expect(findBossDifficulty('damien', 'chaos')).toBeUndefined();
    expect(findBossDifficulty('lotus', 'chaos')).toBeUndefined();
  });

  it('全量难度配置与 BOSS 筛选组合共用同一份规则，非法组合拒绝', () => {
    const { extras } = trackedSetup();
    expect(Object.fromEntries(
      BOSSES.map((boss) => [boss.id, boss.difficulties.map((difficulty) => difficulty.id)]),
    )).toEqual({
      lotus: ['hard', 'extreme'],
      damien: ['hard'],
      lucid: ['hard'],
      will: ['hard'],
      gloom: ['chaos'],
      darknell: ['hard'],
      'verus-hilla': ['hard'],
      'chosen-seren': ['hard', 'extreme'],
      kalos: ['extreme'],
      'first-adversary': ['extreme'],
      kaling: ['hard', 'extreme'],
      'malefic-star': ['hard'],
      limbo: ['hard'],
      baldrix: ['hard'],
      'guardian-angel-slime': ['chaos'],
      'black-mage': ['hard', 'extreme'],
    });
    expect(errorCode(() => extras.getBossStats({ bossId: 'damien', difficulty: 'extreme' as never }))).toBe('INVALID_BOSS_DIFFICULTY');
    expect(errorCode(() => extras.getBossStats({ bossId: 'darknell', difficulty: 'chaos' }))).toBe('INVALID_BOSS_DIFFICULTY');
    expect(errorCode(() => extras.getBossStats({ difficulty: 'normal' as never }))).toBe('INVALID_DIFFICULTY');
    expect(extras.getBossStats({ bossId: 'lotus', difficulty: 'extreme' }).difficultyGroups).toEqual([]);
  });
});

describe('第二批：BOSS 录入、互斥、结算与统计', () => {
  it('待确认/确认结算：默认门票、实际用时、快照、资源扣减、统计与目标效率', () => {
    const { h, extras, ledger } = trackedSetup();
    ledger.updateLoadout(1, {
      name: 'BOSS 祭坛', note: '测试快照', panelValue: 123_000_000, dropRateBp: 33300,
    });
    ledger.updateInventory([
      { resourceId: 'silver-ticket', quantity: 10 },
      { resourceId: 'gold-ticket', quantity: 10 },
    ]);
    const created = extras.createBossRecord({
      bossId: 'will', difficulty: 'hard', clears: 2, actualSeconds: 120,
      loadoutSlot: 1, note: '第一把',
      entries: [
        { resourceId: 'twilight-mark', quantity: 2, dropClears: 1 },
        { resourceId: 'cursed-spellbook-box', quantity: 0 },
        { resourceId: 'eternal-chaos-dark-box', quantity: 1, manualBaseRateBp: 100 },
      ],
    });
    expect(created.status).toBe('pending');
    expect(created.ticketsDefault).toBe(4);
    expect(created.ticketsUsed).toBe(4);
    expect(created.ticketsManual).toBe(false);
    expect(created.loadout?.name).toBe('BOSS 祭坛');
    expect(created.loadout?.dropRateBp).toBe(33300);
    expect(created.loot.find((line) => line.resourceId === 'twilight-mark')?.baseRateSource).toBe('preset');
    expect(created.loot.find((line) => line.resourceId === 'eternal-chaos-dark-box')).toMatchObject({
      baseRateSource: 'manual', baseRateBp: 100,
    });
    // 历史数据库里的归属列保留为兼容列，但视图与后续统计不再输出该字段。
    h.db.prepare("UPDATE boss_loot_entries SET ownership = 'personal' WHERE boss_record_id = ?").run(created.id);
    expect('ownership' in extras.getBossRecord(created.id).loot[0]!).toBe(false);
    expect(errorCode(() => ledger.createSession({
      activity: 'hunt', sceneId: 'stage-1-1', modeId: 'mode-solo', durationSeconds: 60,
    }))).toBe('ACTIVE_BOSS_EXISTS');
    expect(ledger.getStats().groups).toHaveLength(0);

    const completed = extras.finalizeBossRecord(created.id);
    expect(completed.status).toBe('completed');
    const inventory = ledger.getInventory().entries;
    expect(inventory.find((e) => e.resourceId === 'twilight-mark')?.quantity).toBe(2);
    expect(inventory.find((e) => e.resourceId === 'cursed-spellbook-box')).toBeUndefined();
    expect(inventory.find((e) => e.resourceId === 'eternal-chaos-dark-box')?.quantity).toBe(1);
    expect(inventory.find((e) => e.resourceId === 'silver-ticket')?.quantity).toBe(6);
    expect(extras.finalizeBossRecord(created.id).status).toBe('completed');
    expect(ledger.getInventory().entries.find((e) => e.resourceId === 'silver-ticket')?.quantity).toBe(6);

    const stats = extras.getBossStats();
    const group = stats.difficultyGroups.find((item) => item.key === 'will|hard')!;
    expect(group.clears).toBe(2);
    expect(group.recordCount).toBe(1);
    expect(group.silverTickets).toBe(4);
    expect(group.goldTickets).toBe(0);
    expect(group.avgTicketsPerClear).toBe(2);
    const twilight = group.drops.find((drop) => drop.resourceId === 'twilight-mark')!;
    expect(twilight.actualAtLeastOneRate).toBe(0.5);
    expect(twilight.actualExpectedQuantity).toBe(1);
    expect(twilight.presetQuotedRateBp).toBe(10_000);
    expect(twilight.presetExpectedQuantity).toBe(1);
    expect(group.drops.find((drop) => drop.resourceId === 'cursed-spellbook-box')?.presetQuotedRateBp).toBe(1299);
    const unknown = group.drops.find((drop) => drop.resourceId === 'eternal-chaos-dark-box')!;
    expect(unknown.presetAtLeastOneRate).toBeCloseTo(1 - Math.pow(1 - 0.0433, 2), 5);
    expect(group.drops.find((drop) => drop.resourceId === 'cursed-spellbook-box')?.actualAtLeastOneRate).toBe(0);
    expect(stats.global.clears).toBe(2);
    expect(stats.bossGroups.find((item) => item.key === 'will')?.goldTickets).toBe(0);
    expect(extras.getBossStats({ rateMode: 'expected_quantity' }).rateMode).toBe('expected_quantity');
    const csv = extras.bossStatsCsv(extras.getBossStats());
    expect(csv).toContain('实际至少1件概率%');
    expect(csv).toContain('暮光祝福标记');
    expect(csv).toContain('按局至少1件');

    const efficiency = efficiencyFromStats(ledger.getStats()).get('twilight-mark');
    expect(efficiency).toEqual({ quantity: 2, seconds: 120, samples: 1 });
  });

  it('手动门票保留默认记录；门票不足阻止结算；放弃待确认后解除互斥', () => {
    const { extras, ledger, h } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'silver-ticket', quantity: 2 }]);
    const pending = extras.createBossRecord({
      bossId: 'damien', difficulty: 'hard', clears: 2, ticketsUsed: 3, entries: [],
    });
    expect(pending.ticketsDefault).toBe(4);
    expect(pending.ticketsUsed).toBe(3);
    expect(pending.ticketsManual).toBe(true);
    expect(errorCode(() => extras.finalizeBossRecord(pending.id))).toBe('INVENTORY_INSUFFICIENT');
    expect(extras.getBossRecord(pending.id).status).toBe('pending');
    expect(ledger.getInventory().entries.find((e) => e.resourceId === 'silver-ticket')?.quantity).toBe(2);
    const voided = extras.voidBossRecord(pending.id, '放弃测试');
    expect(voided.status).toBe('void');
    expect(voided.voidReason).toBe('放弃测试');
    expect(extras.getBossStats().difficultyGroups).toHaveLength(0);
    h.advance(1000);
    const session = createTower(ledger, {});
    expect(session.status).toBe('running');
    expect(errorCode(() => extras.createBossRecord({
      bossId: 'will', difficulty: 'hard', clears: 1, entries: [],
    }))).toBe('ACTIVE_SESSION_EXISTS');
  });

  it('通过次数 >1 未填有掉落通关次数时兜底并提示；隐藏道具不进统计', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'silver-ticket', quantity: 100 }]);
    const record = extras.createBossRecord({
      bossId: 'will', difficulty: 'hard', clears: 3, entries: [
        { resourceId: 'twilight-mark', quantity: 4 },
        { resourceId: 'cursed-spellbook-box', quantity: 0 },
      ],
    });
    extras.finalizeBossRecord(record.id);
    const stats = extras.getBossStats();
    const group = stats.difficultyGroups[0]!;
    const twilight = group.drops.find((drop) => drop.resourceId === 'twilight-mark')!;
    expect(group.drops.find((drop) => drop.resourceId === 'twilight-mark')).toMatchObject({
      actualAtLeastOneFallback: true,
      recordedClears: 3,
    });
    expect(twilight.actualExpectedQuantity).toBeCloseTo(4 / 3, 5);
    expect(twilight.actualAtLeastOneRate).toBeCloseTo(3 / 3, 5);
    ledger.updateResourceVisibility(['twilight-mark']);
    const hiddenStats = extras.getBossStats();
    expect(hiddenStats.difficultyGroups[0]!.drops.some((drop) => drop.resourceId === 'twilight-mark')).toBe(false);
  });

  it('修正/删除已确认 BOSS 记录会回滚并按差额重算库存、统计与资源消耗详情', () => {
    const { extras, ledger } = trackedSetup();
    ledger.updateInventory([{ resourceId: 'silver-ticket', quantity: 10 }]);
    const record = extras.createBossRecord({
      bossId: 'will', difficulty: 'hard', clears: 2, ticketsUsed: 3, note: '原始备注',
      entries: [
        { resourceId: 'twilight-mark', quantity: 2, dropClears: 1 },
        { resourceId: 'prismatic-jewel-gem', quantity: 7, dropClears: 2 },
      ],
    });
    extras.finalizeBossRecord(record.id);
    const qty = (resourceId: string) =>
      ledger.getInventory().entries.find((entry) => entry.resourceId === resourceId)?.quantity ?? 0;
    expect(qty('silver-ticket')).toBe(7);
    expect(qty('twilight-mark')).toBe(2);
    expect(qty('prismatic-jewel-gem')).toBe(7);

    const corrected = extras.correctBossRecord(record.id, {
      bossId: 'will', difficulty: 'hard', clears: 1, ticketsUsed: null, actualSeconds: 45,
      note: '修正后备注', loadoutSlot: record.loadout!.slot,
      entries: [{ resourceId: 'twilight-mark', quantity: 1 }],
    });
    expect(corrected).toMatchObject({
      clears: 1, ticketsDefault: 2, ticketsUsed: 2, ticketsManual: false,
      actualMs: 45_000, note: '修正后备注',
    });
    expect(corrected.loot).toHaveLength(1);
    expect(corrected.loot[0]).toMatchObject({ resourceId: 'twilight-mark', quantity: 1 });
    expect(qty('silver-ticket')).toBe(8);
    expect(qty('twilight-mark')).toBe(1);
    expect(qty('prismatic-jewel-gem')).toBe(0);
    let ledgerView = extras.getResourceLedger();
    expect(ledgerView.bossTicketConsumptions).toHaveLength(1);
    expect(ledgerView.bossTicketConsumptions[0]).toMatchObject({
      recordId: record.id, ticketsUsed: 2, clears: 1, ticketsManual: false,
    });
    expect(ledgerView.entries.find((entry) => entry.resourceId === 'silver-ticket')).toMatchObject({
      totalConsumed: 2, bossTicketConsumed: 2, currentQuantity: 8,
    });

    // 余额不足的修正必须整体回滚，旧值、库存和台账都不变。
    expect(errorCode(() => extras.correctBossRecord(record.id, {
      bossId: 'will', difficulty: 'hard', clears: 2, ticketsUsed: 999, note: '失败修正',
      entries: [],
    }))).toBe('INVENTORY_INSUFFICIENT');
    expect(extras.getBossRecord(record.id)).toMatchObject({
      clears: 1, ticketsUsed: 2, note: '修正后备注',
    });
    expect(qty('silver-ticket')).toBe(8);
    expect(qty('twilight-mark')).toBe(1);

    extras.deleteBossRecord(record.id);
    expect(qty('silver-ticket')).toBe(10);
    expect(qty('twilight-mark')).toBe(0);
    expect(extras.listBossRecords()).toHaveLength(0);
    ledgerView = extras.getResourceLedger();
    expect(ledgerView.bossTicketConsumptions).toHaveLength(0);
    expect(ledgerView.entries.find((entry) => entry.resourceId === 'silver-ticket')).toMatchObject({
      totalConsumed: 0, currentQuantity: 10,
    });
  });
});
