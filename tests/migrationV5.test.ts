import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrate } from '../src/server/db.ts';

function legacyV4Database(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = OFF');
  for (const migration of MIGRATIONS.filter((item) => item.version <= 4)) {
    db.exec(migration.sql);
  }
  db.exec('PRAGMA user_version = 4');
  const now = '2026-01-10T08:00:00.000Z';
  const equipment = db.prepare(
    `INSERT INTO equipment_items
      (id, name, cost_resource_id, is_hologram, is_custom, image, created_at, updated_at)
     VALUES (?, ?, 'qcoin', 0, ?, NULL, ?, ?)`,
  );
  equipment.run('hat-one', '测试帽子', 1, now, now);
  for (const [id, name] of [
    ['junk-box', '辉耀箱子：上四'],
    ['junk-dark', '永恒混沌漆黑饰品箱'],
    ['junk-lower', '辉耀箱子：下三'],
    ['junk-flower', '诺斯的花卉宝石'],
  ]) {
    equipment.run(id, name, 0, now, now);
  }
  const record = db.prepare(
    `INSERT INTO forge_records
      (id, equipment_id, equipment_name, equipment_image, is_hologram,
       resource_id, type, note, initial_quantity, total_consumed,
       created_at, updated_at)
     VALUES (?, ?, ?, NULL, 0, 'qcoin', 'star', ?, 100, ?, ?, ?)`,
  );
  record.run('record-hat-a', 'hat-one', '测试帽子', '旧记录一', 10, now, now);
  record.run('record-hat-b', 'hat-one', '测试帽子', '旧记录二', 15, now, now);
  record.run('record-junk', 'junk-box', '辉耀箱子：上四', '旧箱子记录', 20, now, now);
  // 模拟旧版曾物理删除自定义装备：类型行不在，但历史记录仍在。
  record.run('record-orphan', 'orphan-hat', '被删过的自定义帽子', '孤儿记录', 5, now, now);
  const node = db.prepare(
    `INSERT INTO forge_nodes
      (record_id, seq, name, remaining, interval_consumed, cumulative_consumed)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  node.run('record-hat-a', 1, '上星', 90, 10, 10);
  node.run('record-hat-b', 1, '上星', 85, 15, 15);
  node.run('record-junk', 1, '上星', 80, 20, 20);
  node.run('record-orphan', 1, '上星', 95, 5, 5);
  return db;
}

describe('v4 → v5 数据库升级', () => {
  it('为旧强化类型补默认实例、回填历史记录并软过滤四个非装备项', () => {
    const db = legacyV4Database();
    const beforeRecords = db
      .prepare('SELECT id, equipment_id, total_consumed FROM forge_records ORDER BY id')
      .all();
    migrate(db);
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(MIGRATIONS[MIGRATIONS.length - 1]!.version);
    const instances = db
      .prepare(
        'SELECT id, type_id, label, seq, archived FROM equipment_instances ORDER BY type_id',
      )
      .all() as unknown as {
      id: string;
      type_id: string;
      label: string;
      seq: number;
      archived: number;
    }[];
    expect(instances.map((item) => item.type_id).sort()).toEqual([
      'hat-one',
      'junk-box',
      'orphan-hat',
    ]);
    expect(instances.every((item) => item.seq === 1)).toBe(true);
    expect(instances.find((item) => item.type_id === 'hat-one')).toMatchObject({
      label: '测试帽子 #1',
      archived: 0,
    });
    expect(instances.find((item) => item.type_id === 'orphan-hat')?.archived).toBe(1);
    expect(instances.find((item) => item.type_id === 'junk-box')?.archived).toBe(1);
    const rows = db
      .prepare(
        `SELECT r.id, r.equipment_id, r.instance_id, r.total_consumed,
                i.type_id AS instance_type, i.seq
         FROM forge_records r JOIN equipment_instances i ON i.id = r.instance_id
         ORDER BY r.id`,
      )
      .all() as unknown as {
      id: string;
      equipment_id: string;
      instance_id: string;
      total_consumed: number;
      instance_type: string;
      seq: number;
    }[];
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.instance_type === row.equipment_id && row.seq === 1)).toBe(true);
    expect(
      rows.map((row) => [row.id, row.total_consumed]),
    ).toEqual(
      ((beforeRecords as unknown as { id: string; total_consumed: number }[]) ?? []).map(
        (row) => [row.id, row.total_consumed],
      ),
    );
    expect(db.prepare('SELECT COUNT(*) AS count FROM forge_nodes').get()).toEqual({ count: 4 });
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count FROM equipment_items
           WHERE is_consumable = 1`,
        )
        .get(),
    ).toEqual({ count: 4 });
    expect(
      db
        .prepare(
          `SELECT name, archived_at FROM equipment_items WHERE id = 'orphan-hat'`,
        )
        .get(),
    ).toMatchObject({ name: '被删过的自定义帽子' });
    expect(
      (db.prepare("SELECT archived_at FROM equipment_items WHERE id = 'orphan-hat'").get() as { archived_at: string | null }).archived_at,
    ).not.toBeNull();
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    const instanceCount = db.prepare('SELECT COUNT(*) AS count FROM equipment_instances').get();
    const recordIds = db.prepare('SELECT id FROM forge_records ORDER BY id').all();
    migrate(db);
    expect(db.prepare('SELECT COUNT(*) AS count FROM equipment_instances').get()).toEqual(instanceCount);
    expect(db.prepare('SELECT id FROM forge_records ORDER BY id').all()).toEqual(recordIds);
    db.close();
  });

  it('v5 中途失败时整笔回滚，user_version 仍为 4，重试成功后可以重复调用', () => {
    const db = legacyV4Database();
    db.exec(
      `CREATE TRIGGER force_v5_failure BEFORE INSERT ON equipment_items
       BEGIN SELECT RAISE(ABORT, 'forced v5 failure'); END`,
    );
    expect(() => migrate(db)).toThrow(/forced v5 failure/);
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(4);
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'inventory_consumptions'",
        )
        .get(),
    ).toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) AS count FROM forge_records').get()).toEqual({ count: 4 });
    db.exec('DROP TRIGGER force_v5_failure');
    migrate(db);
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(MIGRATIONS[MIGRATIONS.length - 1]!.version);
    migrate(db);
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(MIGRATIONS[MIGRATIONS.length - 1]!.version);
    db.close();
  });
});
