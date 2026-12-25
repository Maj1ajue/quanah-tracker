import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/server/db.ts';
import { statsToCsv } from '../src/server/csv.ts';
import { AppError, Ledger } from '../src/server/service.ts';
import { createHunt, createTestLedger, createTower } from './helpers.ts';

const cleanups: (() => void)[] = [];

function setup() {
  const value = createTestLedger();
  cleanups.push(value.cleanup);
  return value;
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function expectAppError(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
    return;
  }
  throw new Error(`预期抛出 ${code}`);
}

function inventoryMap(ledger: Ledger) {
  return new Map(
    ledger.getInventory().entries.map((entry) => [
      `${entry.resourceId}|${entry.variantId ?? ''}`,
      entry,
    ]),
  );
}

const sacred = 'sacred-symbol-selector-coupon';
const arcane = 'arcane-symbol-selector-coupon';
const exp = 'exp';
const qcoin1 = 'qcoin|qcoin-1';
const qcoin10 = 'qcoin|qcoin-10';
const qcoin100 = 'qcoin|qcoin-100';
const upperBox = 'quanah-eternal-armor-box';
const lowerBox = 'advanced-quanah-eternal-armor-box';
const newPrismatic = 'prismatic-jewel-gem';

describe('预置目录、模式和装备方案', () => {
  it('新目录符合需求手册，物品带图标，怪怪卡与旧 Prismatic Jewel 被移除', () => {
    const { ledger } = setup();
    const catalog = ledger.getCatalog();
    expect(catalog.scenes.map((scene) => scene.name)).toEqual([
      '1-1',
      '1-2',
      '1-3',
      '2-1',
      '2-2',
      '2-3',
      '3-1',
      '3-2',
      '3-3',
    ]);
    expect(catalog.modes.map((mode) => mode.name)).toEqual([
      '独立刷怪',
      '双人组队',
      '三人组队',
      '绳索挂机',
      '一带二队伍',
      '一带一队伍',
      '二带一队伍',
    ]);
    const byId = new Map(catalog.resources.map((resource) => [resource.id, resource]));
    expect(catalog.resources).toHaveLength(38);
    expect(byId.has('monster-card')).toBe(false);
    expect(byId.has('prismatic-jewel')).toBe(false);
    expect(byId.has(newPrismatic)).toBe(true);
    expect(byId.get('sacred-symbol-selector-coupon')?.name).toBe('原初徽章交换券');
    expect(byId.get('arcane-symbol-selector-coupon')?.name).toBe('神秘徽章交换券');
    expect(byId.get('sol-erda-fragment')?.name).toBe('索尔艾尔达碎片');
    expect(byId.get('grindstone-of-life')?.name).toBe('生命研磨石 / 磨刀石');
    expect(byId.get('mapae-fragment')?.name).toBe('马牌碎片');
    expect(byId.get('exp')?.name).toBe('经验值');
    expect(byId.get('qcoin')?.variants.map((variant) => variant.label)).toEqual([
      '单颗',
      '×10',
      '×100',
    ]);
    expect(byId.get('qcoin')?.variants.map((variant) => variant.faceValue)).toEqual([
      1, 10, 100,
    ]);
    expect(
      catalog.resources
        .filter((resource) => resource.category !== 'boss-drop')
        .every((resource) => Boolean(resource.icon)),
    ).toBe(true);
    expect(
      catalog.resources
        .filter((resource) => resource.category === 'boss-drop' && resource.id !== 'huge-fear')
        .every((resource) => Boolean(resource.icon)),
    ).toBe(true);
    expect(byId.get('huge-fear')?.icon).toBe('endless-terror.png');
    expect(
      catalog.resources.every((resource) =>
        resource.variants.every((variant) => Boolean(variant.icon)),
      ),
    ).toBe(true);
    for (const id of [newPrismatic, 'purple-jewel', 'red-jewel']) {
      expect(byId.get(id)?.scopes).toEqual(['tower']);
    }
    for (const id of ['sacred-symbol-selector-coupon', 'arcane-symbol-selector-coupon']) {
      expect(byId.get(id)?.scopes).toContain('boss');
    }
    expect(byId.get('sol-erda-fragment')?.scopes).not.toContain('boss');
    expect(byId.get('grindstone-of-life')?.scopes).toContain('boss');
    expect(byId.get('mapae-fragment')?.scopes).toContain('boss');
    expect(byId.get('berserked')).toMatchObject({ name: '狂暴', icon: 'boss/berserked.png' });
    expect(byId.get('chaotic-pitched-accessory-box')).toMatchObject({ name: '混沌漆黑饰品箱' });
    expect(byId.get('giant-quanah-crystal-mass')).toMatchObject({ name: '巨型奎纳水晶块' });
    expect(byId.get(newPrismatic)?.name).toBe('彩宝石');
    expect(byId.get('purple-jewel')?.name).toBe('紫宝石');
    expect(byId.get(upperBox)?.name).toBe('辉耀箱子：上四');
    expect(byId.get(lowerBox)?.name).toBe('辉耀箱子：下三');
    expect(byId.get('orb')?.name).toBe('宝珠');
    for (const id of [upperBox, lowerBox]) {
      expect(byId.get(id)?.scopes).toEqual(['tower', 'boss']);
    }
    expect(byId.get('monster-card')).toBeUndefined();
    expect(catalog.limits.huntMaxSeconds).toBeGreaterThan(6000);
    expect(catalog.loadouts).toHaveLength(3);
    expect(catalog.loadouts.every((loadout) => !loadout.name.includes('预设'))).toBe(true);
    expect(catalog.settings).toEqual({
      defaultRoundingStepSeconds: 60,
      defaultRateDecimals: 2,
      activeLoadoutSlot: 1,
      hiddenResourceIds: [],
    });
    expect(byId.get('allotment-card')).toMatchObject({
      name: '分配卡',
      scopes: ['tower'],
      active: true,
      icon: 'allotment-card.png',
    });
  });

  it('新增物品无需改代码；爬塔新增物品可用于塔记录', () => {
    const { ledger, advance } = setup();
    const resource = ledger.createResource({
      name: 'Future Drop',
      category: 'other',
      aliases: '未来的掉落',
      scopes: ['hunt'],
    });
    expect(ledger.getCatalog().resources.find((item) => item.id === resource.id)?.active).toBe(
      true,
    );
    const tower = createTower(ledger);
    expectAppError(
      () => ledger.replaceLoot(tower.id, [{ resourceId: resource.id, quantity: 1 }]),
      'RESOURCE_NOT_APPLICABLE',
    );
    advance(60_000);
    ledger.stopSession(tower.id);
    ledger.updateSession(tower.id, { floorStart: 1, floorEnd: 1 });
    ledger.finalizeSession(tower.id);
    const hunt = createHunt(ledger);
    const updated = ledger.replaceLoot(hunt.id, [
      { resourceId: resource.id, quantity: 3 },
    ]);
    expect(updated.loot[0]?.quantity).toBe(3);
  });

  it('装备方案可以保存备注、面板和掉率，并快照到新局', () => {
    const { ledger } = setup();
    const original = ledger.getCatalog().loadouts[0]!;
    expect(original.note).toBe('');
    expect(original.panelValue).toBeNull();
    expect(original.dropRateBp).toBeNull();

    const updated = ledger.updateLoadout(1, {
      name: '掉率配装',
      note: '三条掉率饰品',
      panelValue: 123456789,
      dropRateBp: 18050,
    });
    expect(updated.name).toBe('掉率配装');
    expect(updated.note).toBe('三条掉率饰品');
    expect(updated.panelValue).toBe(123456789);
    expect(updated.dropRateBp).toBe(18050);

    const first = createHunt(ledger);
    expect(first.loadout).toEqual({
      slot: 1,
      name: '掉率配装',
      note: '三条掉率饰品',
      panelValue: 123456789,
      dropRateBp: 18050,
    });
    ledger.updateLoadout(1, { name: '输出配装', note: '', panelValue: 222, dropRateBp: 10000 });
    expect(ledger.getSession(first.id).loadout?.name).toBe('掉率配装');
    ledger.finalizeSession(first.id);
    const second = createHunt(ledger);
    expect(second.loadout?.name).toBe('输出配装');
    expect(second.loadout?.panelValue).toBe(222);

    ledger.activateLoadout(2);
    expect(ledger.getSettings().activeLoadoutSlot).toBe(2);
    ledger.finalizeSession(second.id);
    const third = createHunt(ledger);
    expect(third.loadout?.slot).toBe(2);
    expectAppError(() => ledger.activateLoadout(9), 'INVALID_LOADOUT');
    expectAppError(
      () => ledger.updateLoadout(2, { panelValue: -1 }),
      'INVALID_PANEL_VALUE',
    );
  });
});

describe('刷怪补录、爬塔计时和取整', () => {
  it('刷怪在结束后补录实际用时，并保存击杀数量', () => {
    const { ledger, now } = setup();
    const session = createHunt(ledger, {
      durationSeconds: 820,
      roundingStepSeconds: 60,
    });
    expect(session.status).toBe('pending');
    expect(session.actualMs).toBe(820_000);
    expect(session.endedAt).toBe(new Date(now()).toISOString());
    expect(session.startedAt).toBe(new Date(now() - 820_000).toISOString());
    expect(session.autoEnded).toBe(false);

    ledger.saveSessionDetails(session.id, {
      entries: [
        { resourceId: sacred, quantity: 100 },
        { resourceId: exp, quantity: 0 },
        { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 2 },
        { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 1 },
        { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 1 },
      ],
      monsterKills: 250,
    });
    expect(ledger.getStats().groups).toHaveLength(0);
    const done = ledger.finalizeSession(session.id);
    expect(done.status).toBe('completed');
    expect(done.effectiveSeconds).toBe(780);
    expect(done.monsterKills).toBe(250);

    const group = ledger.getStats().groups[0]!;
    const sacredRow = group.resources.find((row) => row.resourceId === sacred)!;
    expect(sacredRow.quantity).toBe(100);
    expect(sacredRow.rate).toBe('7.69');
    expect(sacredRow.recordedCount).toBe(1);
    const expRow = group.resources.find((row) => row.resourceId === exp)!;
    expect(expRow.recordedCount).toBe(1);
    expect(expRow.rate).toBe('0.00');
    const unrecorded = group.resources.find((row) => row.resourceId === arcane)!;
    expect(unrecorded.recordedCount).toBe(0);
    expect(unrecorded.rate).toBeNull();
    const qcoin = group.resources.find((row) => row.resourceId === 'qcoin')!;
    expect(qcoin.quantity).toBe(112);
    expect(qcoin.rate).toBe('8.61');
    expect(group.killsTotal).toBe(250);
    expect(group.killsRecordedCount).toBe(1);
    expect(group.killsRate).toBe('19.23');
    expect(group.resources.some((row) => row.resourceId === 'monster-card')).toBe(false);
  });

  it('多次刷怪不强制用时且取消 99 分 59 秒上限', () => {
    const { ledger } = setup();
    expectAppError(
      () => createHunt(ledger, { durationSeconds: 0 }),
      'INVALID_DURATION',
    );
    const longHunt = createHunt(ledger, { durationSeconds: 6000 });
    expect(longHunt.actualMs).toBe(6_000_000);
    ledger.finalizeSession(longHunt.id);
    expect(() => createHunt(ledger, { durationSeconds: 600_000 })).not.toThrow();
    const { ledger: second } = setup();
    const untimed = createHunt(second, { durationSeconds: null });
    expect(untimed.actualMs).toBeNull();
    const completed = second.finalizeSession(untimed.id);
    expect(completed.status).toBe('completed');
    expect(completed.effectiveSeconds).toBeNull();
  });

  it('刷怪可选计时取整后为 0 仍可结算，只影响均产分母', () => {
    const { ledger } = setup();
    const session = createHunt(ledger, {
      durationSeconds: 30,
      roundingStepSeconds: 60,
    });
    const completed = ledger.finalizeSession(session.id);
    expect(completed.status).toBe('completed');
    expect(completed.effectiveSeconds).toBe(0);
  });

  it('爬塔手动计时无 450 分钟上限，结束后才填写楼层', () => {
    const { ledger, advance } = setup();
    const tower = createTower(ledger, { roundingStepSeconds: 60 });
    expect(tower.status).toBe('running');
    expect(tower.floorStart).toBeNull();
    expect(tower.floorEnd).toBeNull();
    expectAppError(() => createTower(ledger), 'ACTIVE_SESSION_EXISTS');
    expectAppError(
      () => ledger.updateSession(tower.id, { floorStart: 71, floorEnd: 80 }),
      'FLOORS_DEFERRED',
    );

    // 超过旧版的 450 分钟上限，仍然继续计时。
    advance(27_060_000);
    expect(ledger.getSession(tower.id).status).toBe('running');
    const pending = ledger.stopSession(tower.id);
    expect(pending.status).toBe('pending');
    expect(pending.actualMs).toBe(27_060_000);
    expectAppError(() => ledger.finalizeSession(tower.id), 'INVALID_FLOOR_RANGE');
    ledger.saveSessionDetails(tower.id, {
      entries: [
        { resourceId: upperBox, quantity: 2 },
        { resourceId: lowerBox, quantity: 1 },
        { resourceId: newPrismatic, quantity: 3 },
        { resourceId: 'allotment-card', quantity: 5 },
      ],
    });
    const updated = ledger.updateSession(tower.id, { floorStart: 71, floorEnd: 80 });
    expect(updated.floorStart).toBe(1);
    const done = ledger.finalizeSession(tower.id);
    expect(done.effectiveSeconds).toBe(27_060);
    const group = ledger.getStats({ precision: 4 }).groups[0]!;
    expect(group.floorStart).toBe(1);
    expect(group.floorEnd).toBe(80);
    expect(group.totalEffectiveSeconds).toBe(27_060);
    expect(
      group.resources.find((row) => row.resourceId === newPrismatic)?.rate,
    ).toBe('0.0066');
    expect(
      group.resources.find((row) => row.resourceId === 'allotment-card'),
    ).toMatchObject({ name: '分配卡', quantity: 5, recordedCount: 1 });
  });

  it('爬塔开始前不能预填楼层、用时或目标时长', () => {
    const { ledger } = setup();
    expectAppError(
      () => createTower(ledger, { floorStart: 1, floorEnd: 150 }),
      'FLOORS_DEFERRED',
    );
    expectAppError(
      () => createTower(ledger, { durationSeconds: 600 }),
      'DURATION_NOT_ALLOWED',
    );
  });

  it('重复结算幂等，已完成局不能直接改掉落', () => {
    const { ledger } = setup();
    const session = createHunt(ledger);
    ledger.replaceLoot(session.id, [{ resourceId: sacred, quantity: 10 }]);
    const first = ledger.finalizeSession(session.id);
    const second = ledger.finalizeSession(session.id);
    expect(second.finalizedAt).toBe(first.finalizedAt);
    expectAppError(
      () => ledger.replaceLoot(session.id, [{ resourceId: sacred, quantity: 1 }]),
      'COMPLETED_IMMUTABLE',
    );
  });

  it('关闭数据库再重新打开，爬塔计时继续走，不会自动停止', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gmsrq-reopen-'));
    const file = join(dir, 'gmsrq.sqlite3');
    let now = Date.UTC(2026, 2, 1, 8, 0, 0);
    const firstDb = openDatabase(file, new Date(now).toISOString());
    const first = new Ledger(firstDb, { dataDir: dir, now: () => now });
    const session = createTower(first, { roundingStepSeconds: 60 });
    firstDb.close();

    now += 3_600_000;
    const secondDb = openDatabase(file, new Date(now).toISOString());
    const second = new Ledger(secondDb, { dataDir: dir, now: () => now });
    expect(second.getSession(session.id).status).toBe('running');
    expect(second.stopSession(session.id).actualMs).toBe(3_600_000);
    secondDb.close();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('Q币、装备分解、覆盖和加权均产', () => {
  it('Q币必须同时提交三种规格并正确折算', () => {
    const { ledger } = setup();
    const session = createHunt(ledger);
    expectAppError(
      () =>
        ledger.replaceLoot(session.id, [
          { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 1 },
        ]),
      'QCOIN_VARIANTS_INCOMPLETE',
    );
    const updated = ledger.replaceLoot(session.id, [
      { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 4 },
      { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 2 },
      { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 1 },
    ]);
    expect(updated.loot.reduce((sum, row) => sum + row.normalizedQuantity, 0)).toBe(124);
  });

  it('分解所得 = 分解后单颗总数 − 本局单颗掉落，只对单颗做减法', () => {
    const { ledger } = setup();
    const session = createHunt(ledger, {
      durationSeconds: 600,
      roundingStepSeconds: 10,
    });
    expectAppError(
      () =>
        ledger.saveSessionDetails(session.id, {
          entries: [
            { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 10 },
            { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 1 },
            { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 1 },
          ],
          dismantleTotalSingleQcoin: 5,
        }),
      'DISMANTLE_BELOW_DROP',
    );
    const updated = ledger.saveSessionDetails(session.id, {
      entries: [
        { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 10 },
        { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 1 },
        { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 1 },
      ],
      dismantleTotalSingleQcoin: 50,
    });
    expect(updated.dismantledQcoin).toBe(40);
    ledger.finalizeSession(session.id);
    const row = ledger
      .getStats()
      .groups[0]!.resources.find((resource) => resource.resourceId === 'qcoin')!;
    expect(row.directQuantity).toBe(120);
    expect(row.dismantledQuantity).toBe(40);
    expect(row.quantity).toBe(160);
    expect(row.variants.map((variant) => variant.quantity)).toEqual([10, 1, 1]);
    expect(row.rate).toBe('16.00');
    expect(row.variants.map((variant) => variant.rate)).toEqual(['1.00', '0.10', '0.10']);
  });

  it('只记录分解、没有直接 Q币掉落时仍进入覆盖和均产', () => {
    const { ledger } = setup();
    const session = createHunt(ledger, {
      durationSeconds: 60,
      roundingStepSeconds: 1,
    });
    ledger.saveSessionDetails(session.id, {
      entries: [],
      dismantleTotalSingleQcoin: 25,
    });
    ledger.finalizeSession(session.id);
    const row = ledger
      .getStats()
      .groups[0]!.resources.find((resource) => resource.resourceId === 'qcoin')!;
    expect(row.directQuantity).toBe(0);
    expect(row.dismantledQuantity).toBe(25);
    expect(row.quantity).toBe(25);
    expect(row.recordedCount).toBe(1);
    expect(row.usedEffectiveSeconds).toBe(60);
    expect(row.rate).toBe('25.00');
    expect(row.variants.every((variant) => variant.recordedCount === 0)).toBe(true);
  });

  it('爬塔确认结算也把分解所得单颗 Q币加入库存和统计', () => {
    const { ledger, advance } = setup();
    const tower = createTower(ledger, { roundingStepSeconds: 1 });
    advance(60_000);
    ledger.stopSession(tower.id);
    ledger.updateSession(tower.id, { floorStart: 1, floorEnd: 12 });
    const saved = ledger.saveSessionDetails(tower.id, {
      entries: [
        { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 10 },
        { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 1 },
        { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 1 },
      ],
      dismantleTotalSingleQcoin: 50,
    });
    expect(saved.dismantledQcoin).toBe(40);

    ledger.finalizeSession(tower.id);
    let inventory = inventoryMap(ledger);
    expect(inventory.get('qcoin|qcoin-1')?.quantity).toBe(50);
    expect(inventory.get('qcoin|qcoin-10')?.quantity).toBe(1);
    expect(inventory.get('qcoin|qcoin-100')?.quantity).toBe(1);
    const row = ledger
      .getStats()
      .groups.flatMap((group) => group.resources)
      .find((resource) => resource.resourceId === 'qcoin')!;
    expect(row.directQuantity).toBe(120);
    expect(row.dismantledQuantity).toBe(40);
    expect(row.quantity).toBe(160);
    expect(row.rate).toBe('160.00');

    // 修正只调整分解所得；×10 和 ×100 的直接掉落不参与减法。
    const corrected = ledger.correctSession(tower.id, {
      reason: '修正爬塔分解后的单颗总数',
      dismantleTotalSingleQcoin: 30,
    });
    expect(corrected.dismantledQcoin).toBe(20);
    inventory = inventoryMap(ledger);
    expect(inventory.get('qcoin|qcoin-1')?.quantity).toBe(30);
    expect(inventory.get('qcoin|qcoin-10')?.quantity).toBe(1);
    expect(inventory.get('qcoin|qcoin-100')?.quantity).toBe(1);
    expect(
      ledger
        .getStats()
        .groups[0]!
        .resources.find((resource) => resource.resourceId === 'qcoin')!.quantity,
    ).toBe(140);
  });

  it('爬塔分解调减时库存不足会整笔回滚修正', () => {
    const { ledger, advance } = setup();
    const tower = createTower(ledger, { roundingStepSeconds: 1 });
    advance(60_000);
    ledger.stopSession(tower.id);
    ledger.updateSession(tower.id, { floorStart: 1, floorEnd: 12 });
    ledger.saveSessionDetails(tower.id, {
      entries: [],
      dismantleTotalSingleQcoin: 20,
    });
    ledger.finalizeSession(tower.id);
    ledger.updateInventory([{ resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 0 }]);

    expectAppError(
      () =>
        ledger.correctSession(tower.id, {
          reason: '尝试下调分解 Q币',
          dismantleTotalSingleQcoin: 0,
        }),
      'INVENTORY_INSUFFICIENT',
    );
    expect(ledger.getSession(tower.id).dismantleTotalSingleQcoin).toBe(20);
    expect(
      inventoryMap(ledger).get('qcoin|qcoin-1')?.quantity,
    ).toBe(0);
    expect(
      ledger
        .getStats()
        .groups[0]!
        .resources.find((resource) => resource.resourceId === 'qcoin')!.quantity,
    ).toBe(20);
  });

  it('删除已完成爬塔记录会软作废、退出统计并回滚现有资源；库存不足整笔失败', () => {
    const { ledger, advance } = setup();
    const tower = createTower(ledger, { roundingStepSeconds: 1 });
    advance(60_000);
    ledger.stopSession(tower.id);
    ledger.updateSession(tower.id, { floorStart: 1, floorEnd: 5 });
    ledger.saveSessionDetails(tower.id, {
      entries: [],
      dismantleTotalSingleQcoin: 20,
    });
    ledger.finalizeSession(tower.id);
    expect(inventoryMap(ledger).get('qcoin|qcoin-1')?.quantity).toBe(20);

    const deleted = ledger.deleteCompletedSession(tower.id);
    expect(deleted.deleted).toBe(true);
    expect(deleted.session.status).toBe('void');
    expect(deleted.session.inventoryApplied).toBe(false);
    expect(deleted.session.voidReason).toContain('已删除记录');
    expect(deleted.session.loot).toEqual([]);
    expect(inventoryMap(ledger).get('qcoin|qcoin-1')?.quantity).toBe(0);
    expect(ledger.getStats().groups).toHaveLength(0);
    expect(ledger.listSessions()).toHaveLength(1);

    const second = createTower(ledger, { roundingStepSeconds: 1 });
    advance(60_000);
    ledger.stopSession(second.id);
    ledger.updateSession(second.id, { floorStart: 1, floorEnd: 5 });
    ledger.saveSessionDetails(second.id, {
      entries: [],
      dismantleTotalSingleQcoin: 7,
    });
    ledger.finalizeSession(second.id);
    ledger.updateInventory([{ resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 0 }]);
    expectAppError(
      () => ledger.deleteCompletedSession(second.id),
      'INVENTORY_INSUFFICIENT',
    );
    expect(ledger.getSession(second.id).status).toBe('completed');
    expect(
      ledger
        .getStats()
        .groups[0]!
        .resources.find((resource) => resource.resourceId === 'qcoin')!.quantity,
    ).toBe(7);
  });

  it('多局均产按有效时长加权，未记录的局不进入该物品的分母', () => {
    const { ledger } = setup();
    const first = createHunt(ledger, {
      modeId: 'mode-duo',
      durationSeconds: 60,
      roundingStepSeconds: 1,
    });
    ledger.replaceLoot(first.id, [
      { resourceId: sacred, quantity: 100 },
      { resourceId: exp, quantity: 60 },
    ]);
    ledger.finalizeSession(first.id);
    const second = createHunt(ledger, {
      modeId: 'mode-duo',
      durationSeconds: 30,
      roundingStepSeconds: 1,
    });
    ledger.replaceLoot(second.id, [{ resourceId: sacred, quantity: 20 }]);
    ledger.finalizeSession(second.id);
    const group = ledger.getStats().groups[0]!;
    const sacredRow = group.resources.find((row) => row.resourceId === sacred)!;
    expect(sacredRow.quantity).toBe(120);
    expect(sacredRow.rate).toBe('80.00');
    expect(sacredRow.recordedCount).toBe(2);
    const expRow = group.resources.find((row) => row.resourceId === exp)!;
    expect(expRow.recordedCount).toBe(1);
    expect(expRow.usedEffectiveSeconds).toBe(60);
    expect(expRow.rate).toBe('60.00');
  });

  it('明确为 0 的局计入覆盖，空白未记录的局不计入分母', () => {
    const { ledger } = setup();
    const first = createHunt(ledger, {
      modeId: 'mode-hang',
      durationSeconds: 60,
      roundingStepSeconds: 1,
    });
    ledger.replaceLoot(first.id, [{ resourceId: exp, quantity: 0 }]);
    ledger.finalizeSession(first.id);
    const second = createHunt(ledger, {
      modeId: 'mode-hang',
      durationSeconds: 30,
      roundingStepSeconds: 1,
    });
    ledger.replaceLoot(second.id, [{ resourceId: sacred, quantity: 10 }]);
    ledger.finalizeSession(second.id);
    const group = ledger.getStats().groups[0]!;
    const expRow = group.resources.find((row) => row.resourceId === exp)!;
    expect(expRow.recordedCount).toBe(1);
    expect(expRow.runCount).toBe(2);
    expect(expRow.usedEffectiveSeconds).toBe(60);
    expect(expRow.rate).toBe('0.00');
    const sacredRow = group.resources.find((row) => row.resourceId === sacred)!;
    expect(sacredRow.recordedCount).toBe(1);
    expect(sacredRow.rate).toBe('20.00');
  });

  it('击杀数量只使用已记录击杀的局计算每分钟击杀', () => {
    const { ledger } = setup();
    const first = createHunt(ledger, {
      durationSeconds: 120,
      roundingStepSeconds: 1,
      monsterKills: 120,
    });
    ledger.finalizeSession(first.id);
    const second = createHunt(ledger, {
      durationSeconds: 60,
      roundingStepSeconds: 1,
    });
    ledger.finalizeSession(second.id);
    const group = ledger.getStats().groups[0]!;
    expect(group.runCount).toBe(2);
    expect(group.killsTotal).toBe(120);
    expect(group.killsRecordedCount).toBe(1);
    expect(group.killsRate).toBe('60.00');
  });

  it('爬塔新增物品可录入，刷怪专属物品不能用于爬塔', () => {
    const { ledger } = setup();
    const tower = createTower(ledger);
    expectAppError(
      () => ledger.replaceLoot(tower.id, [{ resourceId: 'red-jewel', quantity: -1 }]),
      'INVALID_QUANTITY',
    );
    const updated = ledger.replaceLoot(tower.id, [
      { resourceId: upperBox, quantity: 1 },
      { resourceId: lowerBox, quantity: 2 },
      { resourceId: newPrismatic, quantity: 3 },
      { resourceId: 'purple-jewel', quantity: 4 },
      { resourceId: 'gray-jewel', quantity: 5 },
      { resourceId: 'blue-jewel', quantity: 6 },
      { resourceId: 'green-jewel', quantity: 7 },
      { resourceId: 'red-jewel', quantity: 8 },
    ]);
    expect(updated.loot).toHaveLength(8);
  });
});

describe('现有资源自动累加和手动调整', () => {
  it('确认结算才把掉落、经验值和分解 Q币加入现有资源，重复结算不重复加', () => {
    const { ledger } = setup();
    const session = createHunt(ledger, {
      durationSeconds: 600,
      roundingStepSeconds: 10,
    });
    ledger.saveSessionDetails(session.id, {
      entries: [
        { resourceId: sacred, quantity: 10 },
        { resourceId: exp, quantity: 1000 },
        { resourceId: 'mesos', quantity: 0 },
        { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 2 },
        { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
        { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 4 },
      ],
      monsterKills: 50,
      dismantleTotalSingleQcoin: 20,
    });
    expect(ledger.getInventory().entries).toHaveLength(0);
    ledger.finalizeSession(session.id);
    ledger.finalizeSession(session.id);

    const inventory = inventoryMap(ledger);
    expect(inventory.get(`${sacred}|`)?.quantity).toBe(10);
    expect(inventory.get(`${exp}|`)?.quantity).toBe(1000);
    expect(inventory.get(qcoin1)?.quantity).toBe(20);
    expect(inventory.get(qcoin10)?.quantity).toBe(3);
    expect(inventory.get(qcoin100)?.quantity).toBe(4);
    expect(inventory.has('mesos|')).toBe(false);
    expect(inventory.has('monster-kills|')).toBe(false);

    const corrected = ledger.correctSession(session.id, {
      reason: '补记本次分解后的总数和经验值',
      entries: [
        { resourceId: sacred, quantity: 15 },
        { resourceId: exp, quantity: 1500 },
        { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 2 },
        { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
        { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 4 },
      ],
      dismantleTotalSingleQcoin: 30,
    });
    expect(corrected.corrections).toHaveLength(1);
    const after = inventoryMap(ledger);
    expect(after.get(`${sacred}|`)?.quantity).toBe(15);
    expect(after.get(`${exp}|`)?.quantity).toBe(1500);
    expect(after.get(qcoin1)?.quantity).toBe(30);
  });

  it('可手动覆盖或删除现有资源，经验值保存百分比；自动累加保留未改字段', () => {
    const { ledger } = setup();
    const session = createHunt(ledger, {
      durationSeconds: 60,
      roundingStepSeconds: 1,
    });
    ledger.saveSessionDetails(session.id, {
      entries: [
        { resourceId: sacred, quantity: 10 },
        { resourceId: exp, quantity: 1000 },
      ],
    });
    ledger.finalizeSession(session.id);

    const updated = ledger.updateInventory([
      { resourceId: sacred, quantity: 7 },
      { resourceId: 'exp', quantity: 2000, percentMillionths: 81_516_000 },
      { resourceId: 'silver-ticket', quantity: 0 },
      { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 999 },
    ]);
    const map = new Map(
      updated.entries.map((entry) => [
        `${entry.resourceId}|${entry.variantId ?? ''}`,
        entry,
      ]),
    );
    expect(map.get(`${sacred}|`)?.quantity).toBe(7);
    expect(map.get(`${exp}|`)?.percentMillionths).toBe(81_516_000);
    expect(map.get('silver-ticket|')?.quantity).toBe(0);
    expect(map.get(qcoin1)?.quantity).toBe(999);
    expect(map.has(qcoin10)).toBe(false);

    const deleted = ledger.updateInventory([{ resourceId: sacred, quantity: null }]);
    expect(deleted.entries.some((entry) => entry.resourceId === 'sacred')).toBe(false);
    expectAppError(
      () =>
        ledger.updateInventory([
          { resourceId: 'exp', quantity: 10, percentMillionths: 100_000_001 },
        ]),
      'INVALID_PERCENT',
    );
  });

  it('修正时现有资源不足冲减会整体回滚，不会留下半套修改', () => {
    const { ledger } = setup();
    const session = createHunt(ledger, {
      durationSeconds: 60,
      roundingStepSeconds: 1,
    });
    ledger.replaceLoot(session.id, [{ resourceId: sacred, quantity: 10 }]);
    ledger.finalizeSession(session.id);
    ledger.updateInventory([{ resourceId: sacred, quantity: 3 }]);
    const before = ledger.getSession(session.id);
    expectAppError(
      () =>
        ledger.correctSession(session.id, {
          reason: '减少掉落',
          entries: [{ resourceId: sacred, quantity: 2 }],
        }),
      'INVENTORY_INSUFFICIENT',
    );
    expect(ledger.getSession(session.id).corrections).toHaveLength(0);
    expect(ledger.getSession(session.id).loot[0]?.quantity).toBe(10);
    expect(ledger.getSession(session.id).updatedAt).toBe(before.updatedAt);
    expect(inventoryMap(ledger).get(`${sacred}|`)?.quantity).toBe(3);
  });
});

describe('修正、默认设置和备份', () => {
  it('已完成局修正需要原因并记录前后值，按新取整单位重算', () => {
    const { ledger } = setup();
    const session = createHunt(ledger, {
      durationSeconds: 820,
      roundingStepSeconds: 60,
    });
    ledger.replaceLoot(session.id, [{ resourceId: sacred, quantity: 100 }]);
    ledger.finalizeSession(session.id);
    expect(ledger.getSession(session.id).effectiveSeconds).toBe(780);

    expectAppError(
      () => ledger.correctSession(session.id, { reason: ' ' }),
      'INVALID_TEXT',
    );
    const corrected = ledger.correctSession(session.id, {
      reason: '发现取整单位应为30秒，并补记一个物品',
      roundingStepSeconds: 30,
      entries: [
        { resourceId: sacred, quantity: 100 },
        { resourceId: arcane, quantity: 2 },
      ],
    });
    expect(corrected.effectiveSeconds).toBe(810);
    expect(corrected.loot.find((row) => row.resourceId === arcane)?.quantity).toBe(2);
    expect(corrected.corrections).toHaveLength(1);
    expect(corrected.corrections[0]?.reason).toContain('取整单位');
    const sacredRow = ledger
      .getStats()
      .groups[0]!.resources.find((row) => row.resourceId === sacred)!;
    expect(sacredRow.rate).toBe('7.40');
  });

  it('修改默认设置不重算旧局，只影响新局', () => {
    const { ledger } = setup();
    const old = createHunt(ledger, {
      durationSeconds: 820,
      roundingStepSeconds: 60,
      rateDecimals: 2,
    });
    const oldDone = ledger.finalizeSession(old.id);
    ledger.updateSettings({ defaultRoundingStepSeconds: 10, defaultRateDecimals: 3 });
    expect(ledger.getSession(old.id).effectiveSeconds).toBe(oldDone.effectiveSeconds);
    expect(ledger.getSession(old.id).roundingStepSeconds).toBe(60);
    const fresh = ledger.createSession({
      activity: 'hunt',
      sceneId: 'stage-1-1',
      modeId: 'mode-solo',
      durationSeconds: 600,
    });
    expect(fresh.roundingStepSeconds).toBe(10);
    expect(fresh.rateDecimals).toBe(3);
  });

  it('完整备份升级为 v5，包含新表；恢复会还原资源和掉落', () => {
    const { ledger } = setup();
    const session = createHunt(ledger, {
      durationSeconds: 60,
      roundingStepSeconds: 1,
    });
    ledger.replaceLoot(session.id, [{ resourceId: sacred, quantity: 10 }]);
    ledger.finalizeSession(session.id);
    ledger.updateInventory([
      { resourceId: 'exp', quantity: 2000, percentMillionths: 81_516_000 },
    ]);
    const backup = ledger.createBackup();
    expect(backup.version).toBe(7);
    expect(backup.data.inventory).toHaveLength(2);
    expect(backup.data.loadouts).toHaveLength(3);
    ledger.createResource({ name: '稍后删除', category: 'other', scopes: ['hunt'] });
    ledger.updateInventory([{ resourceId: sacred, quantity: 5 }]);
    expect(ledger.getCatalog().resources.some((item) => item.name === '稍后删除')).toBe(true);
    const restored = ledger.restoreBackup(backup);
    expect(restored.restored).toBe(true);
    expect(ledger.getCatalog().resources.some((item) => item.name === '稍后删除')).toBe(false);
    expect(ledger.getStats().groups[0]?.runCount).toBe(1);
    expect(inventoryMap(ledger).get(`${sacred}|`)?.quantity).toBe(10);
    expect(inventoryMap(ledger).get(`${exp}|`)?.percentMillionths).toBe(81_516_000);
    expect(existsSync(join(ledger.dataDir, 'backups'))).toBe(true);
    expect(readdirSync(join(ledger.dataDir, 'backups')).length).toBeGreaterThan(0);

    const broken = structuredClone(backup);
    broken.data.loot_entries = [
      { ...broken.data.loot_entries![0], session_id: 'missing-session' },
    ];
    expect(() => ledger.restoreBackup(broken)).toThrow(AppError);
    expect(ledger.getStats().groups[0]?.runCount).toBe(1);
    expect(ledger.getCatalog().resources.some((item) => item.name === '稍后删除')).toBe(false);
    expect(() => ledger.restoreBackup({ hello: 'world' })).toThrow(AppError);
  });
});

describe('道具显示管理、单活动和面板单位', () => {
  it('隐藏道具会从统计和 CSV 中消失，数据与设置都保留', () => {
    const { ledger, db, now } = setup();
    const session = createHunt(ledger);
    ledger.replaceLoot(session.id, [
      { resourceId: sacred, quantity: 10 },
      { resourceId: arcane, quantity: 3 },
    ]);
    ledger.finalizeSession(session.id);
    expect(
      ledger.getSettings().hiddenResourceIds,
    ).toEqual([]);

    const settings = ledger.updateResourceVisibility([sacred, 'missing-item']);
    expect(settings.hiddenResourceIds).toEqual([sacred]);
    expect(ledger.getStats().groups[0]?.resources.map((row) => row.resourceId)).not.toContain(
      sacred,
    );
    expect(ledger.getStats().groups[0]?.resources.map((row) => row.resourceId)).toContain(
      arcane,
    );
    const hiddenCsv = statsToCsv(ledger.getStats());
    expect(hiddenCsv).not.toContain('原初徽章交换券');
    expect(hiddenCsv).toContain('神秘徽章交换券');
    expect(ledger.getSession(session.id).loot).toHaveLength(2);

    const reopened = new Ledger(db, {
      dataDir: ledger.dataDir,
      now: () => now(),
    });
    expect(reopened.getSettings().hiddenResourceIds).toEqual([sacred]);
    reopened.updateResourceVisibility([]);
    expect(
      reopened.getStats().groups[0]?.resources.map((row) => row.resourceId),
    ).toContain(sacred);
    expectAppError(
      () => reopened.updateResourceVisibility('bad' as never),
      'INVALID_RESOURCE_VISIBILITY',
    );
  });

  it('全局只允许一项进行中或待确认的活动', () => {
    const { ledger } = setup();
    const first = createHunt(ledger);
    expectAppError(() => createTower(ledger), 'ACTIVE_SESSION_EXISTS');
    expectAppError(() => createHunt(ledger), 'ACTIVE_SESSION_EXISTS');
    expect(() => createTower(ledger)).toThrow(/请先确认上一局记录/);
    ledger.finalizeSession(first.id);

    const tower = createTower(ledger);
    expectAppError(() => createHunt(ledger), 'ACTIVE_SESSION_EXISTS');
    expect(() => createHunt(ledger)).toThrow(/请先结束当前活动/);
    ledger.stopSession(tower.id);
    expect(tower.activity).toBe('tower');
    expectAppError(() => createHunt(ledger), 'ACTIVE_SESSION_EXISTS');
    expect(() => createHunt(ledger)).toThrow(/请先确认上一局记录/);
  });

  it('旧局引用已物理删除的物品时，详情保留快照，保存和结算不会报错也不进入统计', () => {
    const { ledger, db } = setup();
    const session = createHunt(ledger);
    ledger.replaceLoot(session.id, [{ resourceId: sacred, quantity: 10 }]);
    db.prepare(
      `INSERT INTO loot_entries
        (session_id, resource_id, variant_id, quantity, face_value_snapshot,
         normalized_quantity, resource_name_snapshot, variant_label_snapshot)
       VALUES (?, 'monster-card', NULL, 3, NULL, 3, '怪怪卡', NULL)`,
    ).run(session.id);
    const saved = ledger.saveSessionDetails(session.id, {
      entries: [{ resourceId: sacred, quantity: 12 }],
    });
    expect(saved.loot.find((line) => line.resourceId === 'monster-card')).toMatchObject({
      resourceName: '怪怪卡',
      quantity: 3,
    });
    const done = ledger.finalizeSession(session.id);
    expect(done.status).toBe('completed');
    expect(inventoryMap(ledger).has('monster-card|')).toBe(false);
    expect(
      ledger
        .getStats()
        .groups.flatMap((group) => group.resources.map((row) => row.resourceId)),
    ).not.toContain('monster-card');
    const corrected = ledger.correctSession(done.id, {
      reason: '只修正仍存在的物品，旧快照继续保留',
      entries: [{ resourceId: sacred, quantity: 11 }],
    });
    expect(corrected.loot.some((line) => line.resourceId === 'monster-card')).toBe(true);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toHaveLength(0);
  });

  it('启动时整理旧的多待确认状态：只保留最近一局，已完成统计不变', () => {
    const { ledger, db, now } = setup();
    const first = createHunt(ledger);
    ledger.finalizeSession(first.id);
    const second = createHunt(ledger);
    ledger.finalizeSession(second.id);
    const third = createHunt(ledger);
    ledger.finalizeSession(third.id);
    const markPending = db.prepare(
      `UPDATE sessions
       SET status = 'pending', finalized_at = NULL, inventory_applied = 0, updated_at = ?
       WHERE id = ?`,
    );
    markPending.run('2026-01-10T09:00:00.000Z', first.id);
    markPending.run('2026-01-10T09:05:00.000Z', second.id);

    const repaired = new Ledger(db, {
      dataDir: ledger.dataDir,
      now: () => now(),
    });
    expect(repaired.getSession(second.id).status).toBe('pending');
    expect(repaired.getSession(first.id).status).toBe('void');
    expect(repaired.getSession(first.id).voidReason).toContain('同一时间只允许一项活动');
    expect(repaired.getSession(third.id).status).toBe('completed');
    expect(
      repaired
        .getStats()
        .groups.reduce((total, group) => total + group.runCount, 0),
    ).toBe(1);
    expectAppError(() => createHunt(repaired), 'ACTIVE_SESSION_EXISTS');
  });

  it('面板数值以 M 记录最多两位小数，旧整数不换算；统计按快照分组并写入 CSV', () => {
    const { ledger } = setup();
    const updated = ledger.updateLoadout(1, {
      panelValue: 3456.78,
      dropRateBp: 18050,
    });
    expect(updated.panelValue).toBe(3456.78);
    const first = createHunt(ledger);
    expect(first.loadout).toMatchObject({
      panelValue: 3456.78,
      dropRateBp: 18050,
    });
    ledger.finalizeSession(first.id);

    ledger.updateLoadout(1, { panelValue: 9999.99, dropRateBp: 20000 });
    expect(ledger.getSession(first.id).loadout?.panelValue).toBe(3456.78);
    const second = createHunt(ledger);
    expect(second.loadout?.panelValue).toBe(9999.99);
    ledger.finalizeSession(second.id);

    const stats = ledger.getStats();
    expect(stats.groups).toHaveLength(2);
    expect(stats.groups.map((group) => group.loadout?.panelValue).sort()).toEqual([
      3456.78,
      9999.99,
    ]);
    const csv = statsToCsv(stats);
    expect(csv).toContain('装备方案,面板(M),掉率(%)');
    expect(csv).toContain('3456.78');
    expect(csv).toContain('180.5');
    expectAppError(
      () => ledger.updateLoadout(1, { panelValue: 1.234 }),
      'INVALID_PANEL_VALUE',
    );
    expectAppError(
      () => ledger.updateLoadout(1, { panelValue: -0.01 }),
      'INVALID_PANEL_VALUE',
    );
    expect(() => ledger.updateLoadout(1, { panelValue: 3456789 })).not.toThrow();
  });
});

describe('统计按结算时间分组', () => {
  it('按北京时间分桶、跨场景聚合且未记录周期保持无均产', () => {
    const { ledger, setNow } = setup();

    setNow(Date.parse('2026-12-23T16:10:00.000Z')); // 北京时间 12-24 00:10
    const first = createHunt(ledger, { durationSeconds: 60, roundingStepSeconds: 1 });
    ledger.replaceLoot(first.id, [
      { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 10 },
      { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 0 },
      { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 0 },
    ]);
    ledger.finalizeSession(first.id);

    setNow(Date.parse('2026-12-24T02:00:00.000Z')); // 北京时间 12-24 10:00
    const second = createHunt(ledger, {
      sceneId: 'stage-1-2',
      modeId: 'mode-duo',
      durationSeconds: 180,
      roundingStepSeconds: 1,
    });
    ledger.replaceLoot(second.id, [
      { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 0 },
      { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 0 },
      { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 3 },
    ]);
    ledger.finalizeSession(second.id);

    setNow(Date.parse('2026-12-24T16:10:00.000Z')); // 北京时间 12-25 00:10
    const third = createHunt(ledger, { durationSeconds: 60, roundingStepSeconds: 1 });
    ledger.replaceLoot(third.id, [{ resourceId: sacred, quantity: 5 }]);
    ledger.finalizeSession(third.id);

    const daily = ledger.getStats({ precision: 2, timeGrouping: 'day' });
    expect(daily.timeGrouping).toBe('day');
    expect(daily.groups).toHaveLength(2);
    expect(daily.timeGroups.map((group) => group.label)).toEqual([
      '2026-12-24',
      '2026-12-25',
    ]);
    expect(daily.timeGroups.map((group) => group.startAt)).toEqual([
      '2026-12-23T16:00:00.000Z',
      '2026-12-24T16:00:00.000Z',
    ]);
    expect(daily.timeGroups[0]!.runCount).toBe(2);
    expect(daily.timeGroups[0]!.totalEffectiveSeconds).toBe(240);
    const qcoinDayOne = daily.timeGroups[0]!.resources.find(
      (resource) => resource.resourceId === 'qcoin',
    )!;
    expect(qcoinDayOne.quantity).toBe(310);
    expect(qcoinDayOne.recordedCount).toBe(2);
    expect(qcoinDayOne.usedEffectiveSeconds).toBe(240);
    expect(qcoinDayOne.rate).toBe('77.50');
    const qcoinDayTwo = daily.timeGroups[1]!.resources.find(
      (resource) => resource.resourceId === 'qcoin',
    )!;
    expect(qcoinDayTwo.recordedCount).toBe(0);
    expect(qcoinDayTwo.rate).toBeNull();

    const weekly = ledger.getStats({ precision: 2, timeGrouping: 'week' });
    expect(weekly.timeGroups).toHaveLength(1);
    expect(weekly.timeGroups[0]).toMatchObject({
      label: '2026-W52',
      runCount: 3,
      totalEffectiveSeconds: 300,
    });
    const monthly = ledger.getStats({ precision: 2, timeGrouping: 'month' });
    expect(monthly.timeGroups.map((group) => group.label)).toEqual(['2026-12']);

    const csv = statsToCsv(daily);
    expect(csv).toContain('时间分组,时间段,物品,数量,已记录局数,统计局数,记录有效秒数,每分钟均产');
    expect(csv).toContain('按天,2026-12-24,Q币,310,2,2,240,77.50,2,');
    expect(csv).toContain('按天,2026-12-25,Q币,0,0,1,0,,2,');
  });
});

describe('清除所有数据并恢复默认状态', () => {
  it('按确认词一次性清空、恢复默认目录与设置，并可重新开始活动', () => {
    const { ledger } = setup();
    const initial = ledger.getCatalog();

    ledger.updateSettings({ defaultRoundingStepSeconds: 10, defaultRateDecimals: 4 });
    ledger.updateResourceVisibility([sacred]);
    ledger.updateLoadout(1, {
      name: '清除前方案',
      note: '这次一并清掉',
      panelValue: 1234.56,
      dropRateBp: 18050,
    });
    const custom = ledger.createResource({
      name: '重置测试物品',
      category: 'other',
      aliases: 'reset fixture',
      scopes: ['hunt'],
    });

    const done = createHunt(ledger, { durationSeconds: 60, roundingStepSeconds: 1 });
    ledger.replaceLoot(done.id, [{ resourceId: sacred, quantity: 5 }]);
    ledger.finalizeSession(done.id);
    ledger.updateInventory([{ resourceId: exp, quantity: 987, percentMillionths: 81516000 }]);
    const running = createTower(ledger, { roundingStepSeconds: 1 });
    expect(running.status).toBe('running');
    expect(ledger.listSessions()).toHaveLength(2);
    expect(ledger.getCatalog().resources.some((resource) => resource.id === custom.id)).toBe(true);

    expectAppError(
      () => ledger.resetAllData('clear'),
      'RESET_CONFIRMATION_REQUIRED',
    );
    expect(ledger.listSessions()).toHaveLength(2);
    expect(ledger.getInventory().entries.length).toBeGreaterThan(0);

    expect(ledger.resetAllData('清除')).toEqual({ cleared: true });
    expect(ledger.listSessions()).toHaveLength(0);
    expect(ledger.getStats().groups).toHaveLength(0);
    expect(ledger.getStats().timeGroups).toHaveLength(0);
    expect(ledger.getInventory().entries).toHaveLength(0);

    const reset = ledger.getCatalog();
    expect(reset.resources).toEqual(initial.resources);
    expect(reset.scenes).toEqual(initial.scenes);
    expect(reset.modes).toEqual(initial.modes);
    const defaultLoadouts = (catalog: typeof initial) =>
      catalog.loadouts.map(({ slot, name, note, panelValue, dropRateBp }) => ({
        slot,
        name,
        note,
        panelValue,
        dropRateBp,
      }));
    expect(defaultLoadouts(reset)).toEqual(defaultLoadouts(initial));
    expect(reset.settings).toEqual(initial.settings);
    expect(reset.categories).toEqual(initial.categories);
    expect(reset.resources.some((resource) => resource.id === custom.id)).toBe(false);
    expect(reset.settings.hiddenResourceIds).toEqual([]);
    expect(reset.settings.activeLoadoutSlot).toBe(1);
    expect(reset.settings.defaultRoundingStepSeconds).toBe(60);
    expect(reset.settings.defaultRateDecimals).toBe(2);

    const pending = createHunt(ledger, { durationSeconds: 60, roundingStepSeconds: 1 });
    expect(pending.status).toBe('pending');
    expect(pending.loadout?.name).toBe('装备方案 A');
    ledger.resetAllData('清除');
    expect(ledger.listSessions()).toHaveLength(0);
    const fresh = createTower(ledger);
    expect(fresh.status).toBe('running');
    expect(fresh.id).not.toBe(running.id);
  });
});
