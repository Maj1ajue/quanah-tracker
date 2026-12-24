import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrate } from '../src/server/db.ts';
import {
  ensureLoadouts,
  normalizeTowerFloorStarts,
  purgeRemovedResources,
  seedDatabase,
  upgradeCatalogToV2,
  upgradeCatalogToV3,
} from '../src/server/seed.ts';
import { Ledger } from '../src/server/service.ts';

describe('旧版数据库升级到新版目录和结构', () => {
  it('保留旧局与旧掉落快照，物理移除两个旧条目，并加入新产物和图标', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec(MIGRATIONS[0]!.sql);
    db.exec('PRAGMA user_version = 1');
    const oldTime = '2026-01-05T08:00:00.000Z';

    const resource = db.prepare(
      `INSERT INTO resources
        (id, name, category, kind, aliases, sort_order, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    );
    resource.run('qcoin', 'Q币', 'currency', 'qcoin', 'Q Coin', 10, oldTime, oldTime);
    resource.run(
      'sacred-symbol-selector-coupon',
      'Sacred Symbol Selector Coupon',
      'coupon',
      'count',
      '',
      50,
      oldTime,
      oldTime,
    );
    resource.run('prismatic-jewel', 'Prismatic Jewel', 'material', 'count', '', 90, oldTime, oldTime);
    resource.run('monster-card', '怪怪卡', 'other', 'count', '', 120, oldTime, oldTime);
    const scope = db.prepare(
      'INSERT INTO resource_scopes (resource_id, activity) VALUES (?, ?)',
    );
    for (const id of ['qcoin', 'sacred-symbol-selector-coupon', 'prismatic-jewel']) {
      scope.run(id, 'hunt');
      scope.run(id, 'tower');
    }
    scope.run('monster-card', 'hunt');
    const variant = db.prepare(
      `INSERT INTO resource_variants (id, resource_id, label, face_value, sort_order)
       VALUES (?, ?, ?, ?, ?)`,
    );
    variant.run('qcoin-1', 'qcoin', '1颗', 1, 10);
    variant.run('qcoin-10', 'qcoin', '10颗', 10, 20);
    variant.run('qcoin-100', 'qcoin', '100颗', 100, 30);

    const scene = db.prepare(
      'INSERT INTO scenes (id, name, sort_order, active, created_at) VALUES (?, ?, ?, 1, ?)',
    );
    const mode = db.prepare(
      'INSERT INTO modes (id, name, sort_order, active, created_at) VALUES (?, ?, ?, 1, ?)',
    );
    for (let index = 1; index <= 9; index += 1) {
      const name = `${Math.ceil(index / 3)}-${((index - 1) % 3) + 1}`;
      scene.run(`stage-${name}`, name, index * 10, oldTime);
    }
    for (const [id, name] of [
      ['mode-solo', '单刷'],
      ['mode-duo', '双打'],
      ['mode-trio', '三打'],
      ['mode-hang', '挂绳'],
      ['mode-1c2', '1带2'],
      ['mode-1c1', '1带1'],
      ['mode-2c1', '2带1'],
    ]) {
      mode.run(id, name, 10, oldTime);
    }

    db.prepare(
      `INSERT INTO sessions
        (id, activity, scene_id, scene_name, mode_id, mode_name, target_seconds,
         rounding_step_seconds, rate_decimals, started_at, ended_at, auto_ended,
         actual_ms, effective_seconds, status, note, created_at, updated_at,
         finalized_at)
       VALUES ('old-session', 'hunt', 'stage-1-1', '1-1', 'mode-solo', '单刷', 1800,
         60, 2, ?, ?, 0, 820000, 780, 'completed', '', ?, ?, ?)`,
    ).run(oldTime, oldTime, oldTime, oldTime, oldTime);
    db.prepare(
      `INSERT INTO sessions
        (id, activity, scene_id, scene_name, mode_id, mode_name, floor_start, floor_end,
         target_seconds, rounding_step_seconds, rate_decimals, started_at, ended_at,
         auto_ended, actual_ms, effective_seconds, status, note, created_at, updated_at,
         finalized_at)
       VALUES ('old-tower', 'tower', NULL, NULL, NULL, NULL, 71, 80, 27000, 60, 2,
         ?, ?, 0, 3600000, 3600, 'completed', '', ?, ?, ?)`,
    ).run(oldTime, oldTime, oldTime, oldTime, oldTime);
    db.prepare(
      `INSERT INTO loot_entries
        (session_id, resource_id, variant_id, quantity, face_value_snapshot, normalized_quantity)
       VALUES ('old-session', 'sacred-symbol-selector-coupon', NULL, 100, NULL, 100)`,
    ).run();
    db.prepare(
      `INSERT INTO settings (key, value) VALUES ('defaultRoundingStepSeconds', '60'),
        ('defaultRateDecimals', '2')`,
    ).run();
    db.prepare(
      `INSERT INTO loot_entries
        (session_id, resource_id, variant_id, quantity, face_value_snapshot, normalized_quantity)
       VALUES ('old-session', 'monster-card', NULL, 3, NULL, 3),
              ('old-session', 'prismatic-jewel', NULL, 4, NULL, 4)`,
    ).run();

    migrate(db);
    seedDatabase(db, oldTime);
    ensureLoadouts(db, oldTime);
    upgradeCatalogToV2(db, oldTime);
    upgradeCatalogToV3(db, oldTime);
    purgeRemovedResources(db);
    normalizeTowerFloorStarts(db);
    const ledger = new Ledger(db, {
      dataDir: '.',
      now: () => Date.parse(oldTime),
    });
    const session = ledger.getSession('old-session');
    expect(session.status).toBe('completed');
    expect(session.actualMs).toBe(820_000);
    expect(session.loot).toHaveLength(3);
    expect(
      session.loot.find((line) => line.resourceId === 'sacred-symbol-selector-coupon')
        ?.quantity,
    ).toBe(100);
    expect(
      session.loot.find((line) => line.resourceId === 'monster-card'),
    ).toMatchObject({ quantity: 3, resourceName: '怪怪卡' });
    expect(
      session.loot.find((line) => line.resourceId === 'prismatic-jewel')?.quantity,
    ).toBe(4);
    expect(session.inventoryApplied).toBe(false);
    expect(ledger.getSession('old-tower')).toMatchObject({
      floorStart: 1,
      floorEnd: 80,
      status: 'completed',
    });

    const catalog = ledger.getCatalog();
    const byId = new Map(catalog.resources.map((item) => [item.id, item]));
    expect(byId.get('sacred-symbol-selector-coupon')?.name).toBe('原初徽章交换券');
    expect(byId.get('sacred-symbol-selector-coupon')?.icon).toBe('sacred-symbol-coupon.png');
    expect(byId.has('prismatic-jewel')).toBe(false);
    expect(byId.has('monster-card')).toBe(false);
    expect(db.prepare("SELECT id FROM resources WHERE id IN ('prismatic-jewel', 'monster-card')").all()).toHaveLength(0);
    expect(
      db.prepare("SELECT COUNT(*) AS count FROM loot_entries WHERE resource_id IN ('prismatic-jewel', 'monster-card')").get(),
    ).toEqual({ count: 2 });
    expect(byId.get('prismatic-jewel-gem')?.active).toBe(true);
    expect(byId.get('advanced-quanah-eternal-armor-box')?.icon).toBe('boss/advanced-quanah-eternal-armor-box.png');
    expect(byId.get('qcoin')?.variants.map((item) => item.label)).toEqual([
      '单颗',
      '×10',
      '×100',
    ]);
    expect(catalog.modes.find((item) => item.id === 'mode-solo')?.name).toBe('独立刷怪');
    expect(catalog.loadouts).toHaveLength(3);
    expect(byId.get('allotment-card')).toMatchObject({
      name: '分配卡',
      scopes: ['tower'],
      icon: 'allotment-card.png',
    });
    expect(
      ledger
        .getStats()
        .groups.flatMap((group) => group.resources.map((row) => row.resourceId)),
    ).not.toContain('monster-card');
    expect(db.prepare('PRAGMA foreign_key_check').all()).toHaveLength(0);
    db.close();
  });
});
