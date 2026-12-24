import { afterEach, describe, expect, it } from 'vitest';
import { Extras } from '../src/server/extras.ts';
import { AppError } from '../src/server/service.ts';
import {
  FORGE_EQUIPMENT_SEEDS,
  forgeSeedId,
} from '../src/shared/forge.ts';
import {
  ensureForgeCatalog,
  upgradeCatalogToV6,
  upgradeCatalogToV7,
} from '../src/server/seed.ts';
import { createTestLedger } from './helpers.ts';

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
});
function setup() {
  const h = createTestLedger(Date.UTC(2026, 0, 10, 8, 0, 0));
  disposers.push(h.cleanup);
  const extras = new Extras(h.db, { now: h.now });
  h.ledger.updateInventory([
    { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 2 },
    { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
    { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 4 },
    { resourceId: 'mapae-fragment', quantity: 10 },
  ]);
  return { h, extras, ledger: h.ledger };
}
function qcoinTotal(ledger: ReturnType<typeof createTestLedger>['ledger']): number {
  const faces = new Map(
    ledger.getCatalog().resources.find((r) => r.id === 'qcoin')!.variants.map(
      (variant) => [variant.id, variant.faceValue],
    ),
  );
  void faces;
  return ledger.getInventory().entries
    .filter((e) => e.resourceId === 'qcoin')
    .reduce((sum, e) => sum + e.quantity * (e.variantId === 'qcoin-100' ? 100 : e.variantId === 'qcoin-10' ? 10 : 1), 0);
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

describe('第三批：装备强化消耗', () => {
  it('内置装备池全中文并合并监察官马牌，覆盖全息、永恒、神秘之影与通用三件', () => {
    const { extras } = setup();
    expect(FORGE_EQUIPMENT_SEEDS).toHaveLength(107);
    expect(FORGE_EQUIPMENT_SEEDS.filter((e) => e.isHologram)).toHaveLength(8);
    expect(FORGE_EQUIPMENT_SEEDS.filter((e) => e.legacyName.startsWith('Eternal '))).toHaveLength(35);
    expect(FORGE_EQUIPMENT_SEEDS.filter((e) => e.legacyName.startsWith('Arcane Umbra '))).toHaveLength(30);
    expect(FORGE_EQUIPMENT_SEEDS.filter((e) => e.legacyName.startsWith('Mitras Rage '))).toHaveLength(5);
    expect(FORGE_EQUIPMENT_SEEDS.filter((e) => e.legacyName.startsWith('Libaes Supercharged '))).toHaveLength(7);
    const equipment = extras.listForgeEquipment();
    expect(equipment).toHaveLength(107);
    expect(equipment.some((item) => item.name === 'Inspector' || item.name === 'Mapae' || item.name === 'Eternal Mage Hat')).toBe(false);
    const mapae = equipment.find((item) => item.name === '监察官马牌（Inspector Mapae）');
    expect(mapae?.costResourceId).toBe('mapae-fragment');
    expect(mapae?.image).toMatch(/^\/item-icons\/forge\/.*\.png$/);
    expect(equipment.filter((item) => item.costResourceId === 'mapae-fragment')).toHaveLength(1);
    expect(equipment.find((item) => item.name === '永恒法师帽子')?.costResourceId).toBe('qcoin');
    expect(equipment.find((item) => item.name === '神秘之影战士铠甲')?.name).toBeTruthy();
    expect(equipment.find((item) => item.name === '神秘之影法师长袍')).toBeTruthy();
    expect(equipment.find((item) => item.name === '密特拉之愤怒战士')).toBeTruthy();
    for (const removed of ['创世双手剑', '水晶枫叶徽章', '利巴斯超载战士绝望']) {
      expect(equipment.some((item) => item.name === removed)).toBe(false);
    }
    expect(equipment.find((item) => item.name === '[全息] 梦幻腰带')?.isHologram).toBe(true);
    expect(equipment.find((item) => item.name === '巨大的恐惧')?.image).toBe('/item-icons/endless-terror.png');
    expect(equipment.find((item) => item.name === '[全息] 巨大的恐惧')?.image).toBe('/item-icons/hologram-endless-terror.png');
    for (const name of ['武器', '副手', '纹章']) {
      const item = equipment.find((entry) => entry.name === name);
      expect(item).toBeTruthy();
      expect(item?.image).toBeNull();
    }
  });

  it('按使用后剩余反推区间/累计/总消耗，扣减 Q币，修正按差值补扣，删除回滚', () => {
    const { extras, ledger } = setup();
    const equipment = extras.listForgeEquipment().find((e) => e.name === '永恒法师帽子')!;
    expect(qcoinTotal(ledger)).toBe(234);
    const record = extras.createForgeRecord({
      equipmentId: equipment.id, type: 'star', note: '上星测试',
      nodes: [{ name: '第一次上星', remaining: 220 }, { name: '第二次上星', remaining: 180 }],
    });
    expect(record.initialQuantity).toBe(234);
    expect(record.totalConsumed).toBe(54);
    expect(record.nodes).toEqual([
      { name: '第一次上星', remaining: 220, intervalConsumed: 14, cumulativeConsumed: 14 },
      { name: '第二次上星', remaining: 180, intervalConsumed: 40, cumulativeConsumed: 54 },
    ]);
    expect(qcoinTotal(ledger)).toBe(180);
    let stats = extras.getForgeStats();
    expect(stats.global).toEqual({ recordCount: 1, qcoin: 54, mapae: 0, total: 54 });
    expect(stats.types.find((row) => row.type === 'star')?.qcoin).toBe(54);
    expect(stats.equipment[0]).toMatchObject({ equipmentName: '永恒法师帽子', star: 54, total: 54 });

    const updated = extras.updateForgeRecord(record.id, {
      nodes: [{ name: '补填后', remaining: 150 }], note: '修正',
    });
    expect(updated.totalConsumed).toBe(84);
    expect(qcoinTotal(ledger)).toBe(150);
    const reduced = extras.updateForgeRecord(record.id, {
      nodes: [{ name: '撤回一部分', remaining: 200 }],
    });
    expect(reduced.totalConsumed).toBe(34);
    expect(qcoinTotal(ledger)).toBe(200);
    expect(extras.getForgeStats().global.qcoin).toBe(34);
    extras.deleteForgeRecord(record.id);
    expect(qcoinTotal(ledger)).toBe(234);
    expect(extras.listForgeRecords()).toHaveLength(0);
  });

  it('非法递减、超库存、余额不足与非法事务全部拒绝/回滚', () => {
    const { extras, ledger } = setup();
    const hat = extras.listForgeEquipment().find((e) => e.name === '监察官马牌（Inspector Mapae）')!;
    expect(errorCode(() => extras.createForgeRecord({
      equipmentId: hat.id, type: 'star', nodes: [{ name: '非法', remaining: 11 }],
    }))).toBe('FORGE_NODES_NOT_DECREASING');
    expect(errorCode(() => extras.createForgeRecord({
      equipmentId: hat.id, type: 'star', nodes: [{ name: '非递减', remaining: 8 }, { name: '反向', remaining: 9 }],
    }))).toBe('FORGE_NODES_NOT_DECREASING');
    expect(errorCode(() => extras.createForgeRecord({
      equipmentId: hat.id, type: 'star', nodes: [],
    }))).toBe('EMPTY_FORGE_NODES');
    expect(errorCode(() => extras.createForgeRecord({
      equipmentId: hat.id, type: 'spark', nodes: [{ name: '一', remaining: 9 }, { name: '二', remaining: 8 }],
    }))).toBe('TOO_MANY_FORGE_NODES');
    expect(extras.listForgeRecords()).toHaveLength(0);
    expect(ledger.getInventory().entries.find((e) => e.resourceId === 'mapae-fragment')?.quantity).toBe(10);

    // Inspector 使用马牌，不用 Q币。
    const record = extras.createForgeRecord({
      equipmentId: hat.id, type: 'potential',
      nodes: [{ name: '洗一次', remaining: 7 }],
    });
    expect(record.resourceId).toBe('mapae-fragment');
    expect(record.totalConsumed).toBe(3);
    expect(ledger.getInventory().entries.find((e) => e.resourceId === 'mapae-fragment')?.quantity).toBe(7);
    expect(qcoinTotal(ledger)).toBe(234);

    // 另一条记录把剩余 7 马牌用光，随后修正第一条追加消耗应因不足整体回滚。
    const other = extras.createForgeRecord({
      equipmentId: hat.id, type: 'spark',
      nodes: [{ name: '火花', remaining: 0 }],
    });
    expect(extras.getForgeRecord(other.id).totalConsumed).toBe(7);
    expect(ledger.getInventory().entries.find((e) => e.resourceId === 'mapae-fragment')).toBeUndefined();
    expect(errorCode(() => extras.updateForgeRecord(record.id, {
      nodes: [{ name: '追加到全损耗', remaining: 0 }],
    }))).toBe('INVENTORY_INSUFFICIENT');
    expect(extras.getForgeRecord(record.id).totalConsumed).toBe(3);
    expect(extras.getForgeRecord(record.id).nodes[0]?.remaining).toBe(7);
    expect(extras.listForgeRecords()).toHaveLength(2);
    expect(extras.updateForgeRecord(other.id, { nodes: [{ name: '返还部分', remaining: 3 }] }).totalConsumed).toBe(4);
    expect(ledger.getInventory().entries.find((e) => e.resourceId === 'mapae-fragment')?.quantity).toBe(3);
    // 严格递减规则拒绝把剩余数量改回等于初始库存。
    expect(errorCode(() => extras.updateForgeRecord(other.id, { nodes: [{ name: '零消耗', remaining: 7 }] }))).toBe('FORGE_NODES_NOT_DECREASING');
  });

  it('自定义装备图片/编辑/删除保留历史快照，全息与日期筛选和 CSV 正确', () => {
    const { h, extras, ledger } = setup();
    const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const custom = extras.createForgeEquipment({
      name: '自定义全息护肩', image: dataUrl, isHologram: true,
    });
    expect(custom.isCustom).toBe(true);
    expect(custom.isHologram).toBe(true);
    const customRecord = extras.createForgeRecord({
      equipmentId: custom.id, type: 'potential',
      nodes: [{ name: '第一发', remaining: 224 }, { name: '第二发', remaining: 200 }],
    });
    expect(customRecord.equipmentImage).toBe(dataUrl);
    extras.updateForgeEquipment(custom.id, {
      name: '改名后的护肩', isHologram: true, image: null,
    });
    expect(extras.getForgeRecord(customRecord.id).equipmentName).toBe('自定义全息护肩');
    expect(extras.getForgeRecord(customRecord.id).equipmentImage).toBe(dataUrl);
    extras.deleteForgeEquipment(custom.id);
    expect(extras.listForgeEquipment().some((e) => e.id === custom.id)).toBe(false);
    expect(extras.getForgeRecord(customRecord.id).equipmentName).toBe('自定义全息护肩');

    const holo = extras.listForgeEquipment().find((e) => e.name === '[全息] 梦幻腰带')!;
    h.advance(4 * 24 * 60 * 60 * 1000);
    const recentRecord = extras.createForgeRecord({
      equipmentId: holo.id, type: 'star', nodes: [{ name: '第一发', remaining: 180 }],
    });
    const stats = extras.getForgeStats();
    expect(stats.hologram).toMatchObject({ qcoin: 54, recordCount: 2 });
    expect(stats.global.qcoin).toBe(54);
    const holOnly = extras.getForgeStats({
      hologramOnly: true,
      from: new Date(h.now() - 24 * 60 * 60 * 1000).toISOString(),
    });
    expect(holOnly.records.map((r) => r.id)).toEqual([recentRecord.id]);
    expect(holOnly.hologram).toMatchObject({ qcoin: 20, recordCount: 1 });
    const starOnly = extras.getForgeStats({ type: 'star' });
    expect(starOnly.records).toHaveLength(1);
    expect(starOnly.records[0]!.id).toBe(recentRecord.id);
    const csv = extras.forgeStatsCsv(stats);
    expect(csv).toContain('折算合并');
    expect(csv).toContain('自定义全息护肩');
    expect(csv).toContain('消耗资源');
    expect(csv).toContain('区间消耗');

    const backup = ledger.createBackup();
    expect(backup.version).toBe(4);
    expect(backup.data.forge_records).toHaveLength(2);
    ledger.resetAllData('清除');
    expect(extras.listForgeRecords()).toHaveLength(0);
    expect(extras.listForgeEquipment().every((e) => !e.isCustom)).toBe(true);
    ledger.restoreBackup(JSON.parse(JSON.stringify(backup)));
    expect(extras.listForgeRecords()).toHaveLength(2);
    expect(extras.listForgeEquipment().some((e) => e.name === '改名后的护肩')).toBe(false);
    expect(extras.listForgeEquipment().some((e) => e.isCustom)).toBe(false);
    expect(extras.getForgeRecord(customRecord.id).equipmentName).toBe('自定义全息护肩');
  });

  it('武器/副手/纹章可改名上传图片，目录同步不覆盖并保留历史快照', () => {
    const { h, extras, ledger } = setup();
    const weapon = extras.listForgeEquipment().find((item) => item.id === 'generic-weapon')!;
    expect(weapon).toMatchObject({ name: '武器', isCustom: false, image: null });
    const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const renamed = extras.updateForgeEquipment(weapon.id, {
      name: '我的专属武器', image: dataUrl, isHologram: false,
    });
    expect(renamed).toMatchObject({
      id: 'generic-weapon', name: '我的专属武器', image: dataUrl, isCustom: false,
    });
    const record = extras.createForgeRecord({
      equipmentId: weapon.id, type: 'spark', nodes: [{ name: '火花', remaining: 230 }],
    });
    expect(record.equipmentName).toBe('我的专属武器');
    expect(record.equipmentImage).toBe(dataUrl);
    expect(qcoinTotal(ledger)).toBe(230);
    // 后续启动同步内置目录时不重置用户改过的通用占位名称/图片。
    ensureForgeCatalog(h.db, new Date(h.now()).toISOString());
    expect(extras.listForgeEquipment().find((item) => item.id === weapon.id)?.name).toBe('我的专属武器');
    extras.updateForgeEquipment(weapon.id, { name: '第二次改名', image: dataUrl });
    expect(extras.getForgeRecord(record.id).equipmentName).toBe('我的专属武器');
  });

  it('旧 Inspector/Mapae 与 Endless Terror 记录迁移为合并后的装备', () => {
    const { h, extras } = setup();
    const now = new Date(h.now()).toISOString();
    const oldMapae = forgeSeedId('Mapae');
    const oldEndless = forgeSeedId('Endless Terror');
    const canonicalMapae = FORGE_EQUIPMENT_SEEDS.find((item) => item.legacyName === 'Inspector')!.id;
    const canonicalFear = FORGE_EQUIPMENT_SEEDS.find((item) => item.name === '巨大的恐惧')!.id;
    const insertEquipment = h.db.prepare(
      `INSERT INTO equipment_items
        (id, name, cost_resource_id, is_hologram, is_custom, image, created_at, updated_at)
       VALUES (?, ?, ?, 0, 0, NULL, ?, ?)`,
    );
    insertEquipment.run(oldMapae, 'Mapae', 'mapae-fragment', now, now);
    insertEquipment.run(oldEndless, 'Endless Terror', 'qcoin', now, now);
    const insertRecord = h.db.prepare(
      `INSERT INTO forge_records
        (id, equipment_id, equipment_name, equipment_image, is_hologram, resource_id,
         type, note, initial_quantity, total_consumed, created_at, updated_at)
       VALUES (?, ?, ?, NULL, 0, ?, 'star', '', 10, 1, ?, ?)`,
    );
    insertRecord.run('legacy-mapae', oldMapae, 'Mapae', 'mapae-fragment', now, now);
    insertRecord.run('legacy-endless', oldEndless, 'Endless Terror', 'qcoin', now, now);
    h.db.prepare("UPDATE settings SET value = '5' WHERE key = 'catalogVersion'").run();
    upgradeCatalogToV6(h.db, now);
    expect(extras.getForgeRecord('legacy-mapae')).toMatchObject({
      equipmentId: canonicalMapae,
      equipmentName: '监察官马牌（Inspector Mapae）',
      resourceId: 'mapae-fragment',
    });
    expect(extras.getForgeRecord('legacy-mapae').equipmentImage).toMatch(/^\/item-icons\/forge\/.*\.png$/);
    expect(extras.getForgeRecord('legacy-endless')).toMatchObject({
      equipmentId: canonicalFear,
      equipmentName: '巨大的恐惧',
      resourceId: 'qcoin',
    });
    const equipment = extras.listForgeEquipment();
    expect(equipment.some((item) => item.id === oldMapae || item.id === oldEndless)).toBe(false);
    expect(equipment.filter((item) => item.name === '监察官马牌（Inspector Mapae）')).toHaveLength(1);
    expect(equipment.filter((item) => item.name === '巨大的恐惧')).toHaveLength(1);
  });

  it('目录 v7 删除 3 件内置装备但保留旧记录快照，并恢复快捷中文名与通用 BOSS scope', () => {
    const { h, extras } = setup();
    const now = new Date(h.now()).toISOString();
    const removed: [string, string][] = [
      ['Genesis Two-handed Sword', '创世双手剑'],
      ['Crystal Maple Leaf Emblem', '水晶枫叶徽章'],
      ['Libaes Supercharged Desperado', '利巴斯超载战士绝望'],
    ];
    const insertEquipment = h.db.prepare(
      `INSERT OR IGNORE INTO equipment_items
        (id, name, cost_resource_id, is_hologram, is_custom, image, created_at, updated_at)
       VALUES (?, ?, 'qcoin', 0, 0, NULL, ?, ?)`,
    );
    const insertRecord = h.db.prepare(
      `INSERT INTO forge_records
        (id, equipment_id, equipment_name, equipment_image, is_hologram, resource_id,
         type, note, initial_quantity, total_consumed, created_at, updated_at)
       VALUES (?, ?, ?, NULL, 0, 'qcoin', 'star', '历史说明', 10, 1, ?, ?)`,
    );
    for (const [legacy, chinese] of removed) {
      const id = forgeSeedId(legacy);
      insertEquipment.run(id, chinese, now, now);
      insertRecord.run(`removed-${legacy}`, id, chinese, now, now);
    }
    h.db.prepare("UPDATE resources SET name = 'Prismatic Jewel（彩宝石）', aliases = '彩宝石' WHERE id = 'prismatic-jewel-gem'").run();
    h.db.prepare("DELETE FROM resource_scopes WHERE resource_id = 'prismatic-jewel-gem' AND activity = 'boss'").run();
    h.db.prepare("UPDATE settings SET value = '6' WHERE key = 'catalogVersion'").run();
    upgradeCatalogToV7(h.db, now);
    const equipment = extras.listForgeEquipment();
    for (const [legacy, chinese] of removed) {
      expect(equipment.some((item) => item.name === chinese)).toBe(false);
      expect(extras.getForgeRecord(`removed-${legacy}`)).toMatchObject({
        equipmentName: chinese, note: '历史说明', totalConsumed: 1,
      });
    }
    expect(equipment).toHaveLength(107);
    ensureForgeCatalog(h.db, now);
    expect(extras.listForgeEquipment()).toHaveLength(107);
    expect(h.ledger.getCatalog().resources.find((item) => item.id === 'prismatic-jewel-gem')?.name).toBe('彩宝石');
    expect(h.ledger.getCatalog().resources.find((item) => item.id === 'prismatic-jewel-gem')?.scopes).toContain('boss');
  });
});
