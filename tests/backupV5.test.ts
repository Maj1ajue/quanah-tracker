import { afterEach, describe, expect, it } from 'vitest';
import { Extras } from '../src/server/extras.ts';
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

describe('v5 完整备份与旧版恢复', () => {
  it('恢复 v4 备份时由旧强化记录重建默认实例并保留旧条目快照', () => {
    const { h, ledger, extras } = setup();
    ledger.updateInventory([
      { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 4 },
      { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
      { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 2 },
    ]);
    const hat = extras.listForgeEquipment().find((item) => item.name === '永恒法师帽子')!;
    const record = extras.createForgeRecord({
      equipmentId: hat.id,
      type: 'star',
      nodes: [{ name: '旧备份上星', remaining: 200 }],
    });
    const current = ledger.createBackup();
    const old = structuredClone(current) as unknown as {
      version: number;
      data: Record<string, Record<string, unknown>[]>;
    };
    old.version = 4;
    delete old.data.inventory_consumptions;
    delete old.data.equipment_instances;
    for (const row of old.data.equipment_items ?? []) {
      delete row.is_consumable;
      delete row.archived_at;
    }
    for (const row of old.data.forge_records ?? []) delete row.instance_id;
    for (const row of old.data.boss_records ?? []) delete row.dismantle_total_single_qcoin;

    extras.deleteForgeRecord(record.id);
    expect(extras.listForgeRecords()).toHaveLength(0);
    const restored = ledger.restoreBackup(old);
    expect(restored.restored).toBe(true);
    const restoredRecord = extras.getForgeRecord(record.id);
    expect(restoredRecord).toMatchObject({
      equipmentName: '永恒法师帽子',
      instanceLabel: '永恒法师帽子 #1',
      instanceArchived: false,
      totalConsumed: 34,
    });
    expect(extras.listForgeInstances(hat.id)).toHaveLength(1);
    expect(
      old.data.forge_records!.every((row) => typeof row.instance_id === 'string'),
    ).toBe(false);
    const flagged = h.db
      .prepare(
        `SELECT COUNT(*) AS count FROM equipment_items
         WHERE is_consumable = 1 AND name IN (
           '永恒混沌漆黑饰品箱',
           '辉耀箱子：上四',
           '辉耀箱子：下三',
           '诺斯的花卉宝石'
         )`,
      )
      .get() as unknown as { count: number };
    expect(flagged.count).toBe(4);
    // 删除重建前的实例表不应影响新库；恢复完成后仍满足外键和唯一性。
    expect(h.db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(
      h.db
        .prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='inventory_consumptions'")
        .get(),
    ).toEqual({ count: 1 });
  });

  it('v6 备份恢复手动使用流水、Q币规格、备件实例与兑换台账', () => {
    const { h, ledger, extras } = setup();
    ledger.updateInventory([
      { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 4 },
      { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
      { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 2 },
      { resourceId: 'prismatic-jewel-gem', quantity: 5 },
    ]);
    extras.consumeInventory({
      resourceId: 'prismatic-jewel-gem',
      quantity: 2,
      action: 'use',
    });
    const hat = extras.listForgeEquipment().find((item) => item.name === '永恒法师帽子')!;
    const instance = extras.createForgeInstance({
      typeId: hat.id,
      label: '备份里的备件',
      currentStar: 13,
      potentialTier: '真3',
    });
    extras.createForgeRecord({
      equipmentId: hat.id,
      instanceId: instance.id,
      type: 'star',
      nodes: [{ name: '备份上星', remaining: 204 }],
    });
    const backup = ledger.createBackup();
    expect(backup.version).toBe(7);
    expect(backup.data.inventory_consumptions).toHaveLength(1);
    expect(backup.data.inventory_exchanges).toHaveLength(0);
    expect(backup.data.equipment_instances).toHaveLength(1);
    const backupQcoin = Object.fromEntries(
      backup.data.inventory!
        .filter((row) => row.resource_id === 'qcoin')
        .map((row) => [row.variant_id, row.quantity]),
    );

    h.advance(60_000);
    extras.consumeInventory({
      resourceId: 'prismatic-jewel-gem',
      quantity: 1,
      action: 'use',
    });
    extras.deleteForgeInstance(instance.id);
    expect(extras.listForgeInstances(hat.id)).toHaveLength(0);

    ledger.restoreBackup(structuredClone(backup));
    expect(
      ledger.getInventory().entries.find(
        (entry) =>
          entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-10',
      )?.quantity,
    ).toBe(backupQcoin['qcoin-10']);
    expect(
      Object.fromEntries(
        ledger
          .getInventory()
          .entries.filter((entry) => entry.resourceId === 'qcoin')
          .map((entry) => [entry.variantId, entry.quantity]),
      ),
    ).toEqual(backupQcoin);
    expect(extras.getResourceLedger().inventoryConsumptions).toHaveLength(1);
    expect(extras.getResourceLedger().inventoryConsumptions[0]).toMatchObject({
      resourceId: 'prismatic-jewel-gem',
      quantity: 2,
      normalizedQuantity: 2,
      note: '手动使用',
    });
    expect(
      ledger.getInventory().entries.find(
        (entry) => entry.resourceId === 'prismatic-jewel-gem',
      )?.quantity,
    ).toBe(3);
    expect(extras.listForgeInstances(hat.id)).toHaveLength(1);
    expect(extras.listForgeInstances(hat.id)[0]).toMatchObject({
      label: '备份里的备件',
      currentStar: 13,
      potentialTier: '真3',
    });
    expect(extras.getForgeStats().records).toHaveLength(1);
  });

  it('v5 备份恢复时把全息记录移出备件层、旧全息备件只归档并保留名称快照', () => {
    const { h, ledger, extras } = setup();
    ledger.updateInventory([
      { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 234 },
    ]);
    const holo = extras.listForgeEquipment().find((item) => item.name === '[全息] 梦幻腰带')!;
    const record = extras.createForgeRecord({
      equipmentId: holo.id,
      type: 'star',
      nodes: [{ name: '全息上星', remaining: 220 }],
    });
    expect(record.instanceId).toBeNull();
    const backup = ledger.createBackup();
    backup.version = 5;
    delete backup.data.inventory_exchanges;
    backup.data.equipment_instances.push({
      id: 'legacy-holo-instance',
      type_id: holo.id,
      label: '[全息] 梦幻腰带 #2',
      seq: 2,
      status: 'in_use',
      current_star: 0,
      potential_tier: '',
      note: '',
      archived: 0,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const backupRecord = backup.data.forge_records.find((row) => row.id === record.id)!;
    backupRecord.instance_id = 'legacy-holo-instance';

    ledger.restoreBackup(backup);
    const restored = extras.getForgeRecord(record.id);
    expect(restored).toMatchObject({
      instanceId: null,
      equipmentName: '[全息] 梦幻腰带',
      isHologram: true,
    });
    expect(
      h.db
        .prepare('SELECT archived FROM equipment_instances WHERE id = ?')
        .get('legacy-holo-instance'),
    ).toEqual({ archived: 1 });
    expect(extras.listForgeInstances(holo.id, true)).toHaveLength(0);
  });
});
