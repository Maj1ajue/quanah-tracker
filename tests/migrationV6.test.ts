import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrate } from '../src/server/db.ts';

const NOW = '2026-01-10T08:00:00.000Z';

function version(db: DatabaseSync): number {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
}

function tableExists(db: DatabaseSync, name: string): boolean {
  return (
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name) !== undefined
  );
}

function legacyV5Database(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = OFF');
  for (const migration of MIGRATIONS.filter((item) => item.version <= 5)) {
    db.exec(migration.sql);
  }
  db.exec('PRAGMA user_version = 5');
  db.prepare(
    `INSERT INTO equipment_items
      (id, name, cost_resource_id, is_hologram, is_custom, image, created_at, updated_at,
       is_consumable, archived_at)
     VALUES (?, ?, 'qcoin', ?, 0, NULL, ?, ?, 0, NULL)`,
  ).run('holo-1', '[全息] 旧版测试腰带', 1, NOW, NOW);
  db.prepare(
    `INSERT INTO equipment_items
      (id, name, cost_resource_id, is_hologram, is_custom, image, created_at, updated_at,
       is_consumable, archived_at)
     VALUES (?, ?, 'qcoin', ?, 0, NULL, ?, ?, 0, NULL)`,
  ).run('hat-1', '旧版测试帽子', 0, NOW, NOW);
  const insertInstance = db.prepare(
    `INSERT INTO equipment_instances
      (id, type_id, label, seq, status, current_star, potential_tier, note, archived, created_at, updated_at)
     VALUES (?, ?, ?, 1, 'in_use', 0, '', '', 0, ?, ?)`,
  );
  insertInstance.run('holo-instance', 'holo-1', '[全息] 旧版测试腰带 #1', NOW, NOW);
  insertInstance.run('hat-instance', 'hat-1', '旧版测试帽子 #1', NOW, NOW);
  const insertRecord = db.prepare(
    `INSERT INTO forge_records
      (id, equipment_id, instance_id, equipment_name, equipment_image, is_hologram, resource_id,
       type, note, initial_quantity, total_consumed, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, 'qcoin', 'star', '', 100, 10, ?, ?)`,
  );
  insertRecord.run('holo-record', 'holo-1', 'holo-instance', '[全息] 旧版测试腰带', 1, NOW, NOW);
  insertRecord.run('hat-record', 'hat-1', 'hat-instance', '旧版测试帽子', 0, NOW, NOW);
  db.prepare(
    `INSERT INTO inventory_consumptions
      (resource_id, variant_id, quantity, normalized_quantity, face_value_snapshot,
       resource_name_snapshot, variant_label_snapshot, action, note, created_at)
     VALUES ('twilight-mark', NULL, 1, 1, NULL, '暮光祝福标记', NULL, 'break', '手动破碎', ?)`,
  ).run(NOW);
  db.prepare("INSERT INTO scenes (id, name, sort_order, active, created_at) VALUES ('s','S',1,1,?)").run(NOW);
  db.prepare("INSERT INTO modes (id, name, sort_order, active, created_at) VALUES ('m','M',1,1,?)").run(NOW);
  db.prepare(
    `INSERT INTO sessions
      (id, activity, scene_id, scene_name, mode_id, mode_name, rounding_step_seconds, rate_decimals,
       started_at, status, note, created_at, updated_at)
     VALUES ('old-session', 'hunt', 's', 'S', 'm', 'M', 60, 2, ?, 'pending', '', ?, ?)`,
  ).run(NOW, NOW, NOW);
  return db;
}

describe('v5 → v6 数据库升级', () => {
  it('保留旧破碎流水，支持丢失/兑换备注，增加索尔艾尔达列，全息记录移出备件层且旧实例只归档', () => {
    const db = legacyV5Database();
    migrate(db);
    expect(version(db)).toBe(MIGRATIONS[MIGRATIONS.length - 1]!.version);
    expect(tableExists(db, 'inventory_exchanges')).toBe(true);

    const consumptions = db
      .prepare('SELECT action, note, quantity FROM inventory_consumptions ORDER BY id')
      .all() as unknown as { action: string; note: string; quantity: number }[];
    expect(consumptions).toEqual([{ action: 'break', note: '手动破碎', quantity: 1 }]);
    // 新约束允许新动作与新备注，同时旧“破碎”行仍能读取。
    db.prepare(
      `INSERT INTO inventory_consumptions
        (resource_id, quantity, normalized_quantity, resource_name_snapshot, action, note, created_at)
       VALUES ('twilight-mark', 1, 1, '暮光祝福标记', 'lost', '手动丢失', ?)`,
    ).run(NOW);
    db.prepare(
      `INSERT INTO inventory_consumptions
        (resource_id, quantity, normalized_quantity, resource_name_snapshot, action, note, created_at)
       VALUES ('allotment-card', 1, 1, '分配卡', 'use', '使用分配卡换取金币', ?)`,
    ).run(NOW);

    const records = db
      .prepare('SELECT id, instance_id, is_hologram, equipment_name FROM forge_records ORDER BY id')
      .all() as unknown as { id: string; instance_id: string | null; is_hologram: number; equipment_name: string }[];
    expect(records.find((row) => row.id === 'holo-record')).toMatchObject({
      instance_id: null,
      is_hologram: 1,
      equipment_name: '[全息] 旧版测试腰带',
    });
    expect(records.find((row) => row.id === 'hat-record')).toMatchObject({
      instance_id: 'hat-instance',
      is_hologram: 0,
    });
    const instances = db
      .prepare('SELECT id, archived FROM equipment_instances ORDER BY id')
      .all() as unknown as { id: string; archived: number }[];
    expect(instances.find((row) => row.id === 'holo-instance')?.archived).toBe(1);
    expect(instances.find((row) => row.id === 'hat-instance')?.archived).toBe(0);

    const sessionColumns = (db.prepare('PRAGMA table_info(sessions)').all() as unknown as { name: string }[]).map((row) => row.name);
    expect(sessionColumns).toContain('sol_erda_start_quantity');
    expect(sessionColumns).toContain('sol_erda_end_quantity');
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const before = {
      consumptions: db.prepare('SELECT COUNT(*) AS count FROM inventory_consumptions').get(),
      records: db.prepare('SELECT id, instance_id FROM forge_records ORDER BY id').all(),
      instances: db.prepare('SELECT id, archived FROM equipment_instances ORDER BY id').all(),
    };
    migrate(db);
    expect(version(db)).toBe(MIGRATIONS[MIGRATIONS.length - 1]!.version);
    expect(db.prepare('SELECT COUNT(*) AS count FROM inventory_consumptions').get()).toEqual(before.consumptions);
    expect(db.prepare('SELECT id, instance_id FROM forge_records ORDER BY id').all()).toEqual(before.records);
    expect(db.prepare('SELECT id, archived FROM equipment_instances ORDER BY id').all()).toEqual(before.instances);
    db.close();
  });

  it('v6 中途失败整笔回滚（user_version 仍为 5），修复后可重试成功', () => {
    const db = legacyV5Database();
    db.exec(
      `CREATE TRIGGER force_v6_failure BEFORE UPDATE ON equipment_instances
       BEGIN SELECT RAISE(ABORT, 'forced v6 failure'); END`,
    );
    expect(() => migrate(db)).toThrow(/forced v6 failure/);
    expect(version(db)).toBe(5);
    expect(tableExists(db, 'inventory_exchanges')).toBe(false);
    expect(tableExists(db, 'inventory_consumptions_v6')).toBe(false);
    expect(tableExists(db, 'forge_records_v6')).toBe(false);
    expect(
      db.prepare("SELECT note FROM inventory_consumptions WHERE action = 'break'").get(),
    ).toEqual({ note: '手动破碎' });
    expect(
      (db.prepare("SELECT instance_id FROM forge_records WHERE id = 'holo-record'").get() as { instance_id: string | null }).instance_id,
    ).toBe('holo-instance');
    db.exec('DROP TRIGGER force_v6_failure');
    migrate(db);
    expect(version(db)).toBe(MIGRATIONS[MIGRATIONS.length - 1]!.version);
    expect(
      (db.prepare("SELECT instance_id FROM forge_records WHERE id = 'holo-record'").get() as { instance_id: string | null }).instance_id,
    ).toBeNull();
    migrate(db);
    expect(version(db)).toBe(MIGRATIONS[MIGRATIONS.length - 1]!.version);
    db.close();
  });
});
