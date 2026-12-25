import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  normalizeTowerFloorStarts,
  purgeRemovedResources,
  seedDatabase,
  upgradeCatalogToV2,
  upgradeCatalogToV3,
  upgradeCatalogToV4,
  upgradeCatalogToV5,
  upgradeCatalogToV6,
  upgradeCatalogToV7,
  upgradeCatalogToV8,
  ensureForgeCatalog,
} from './seed.ts';

export const MIGRATIONS: {
  version: number;
  sql: string;
  rebuildForeignKeys?: boolean;
}[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE resources (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('count', 'qcoin', 'exp')),
        aliases TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE resource_scopes (
        resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
        activity TEXT NOT NULL CHECK (activity IN ('hunt', 'tower')),
        PRIMARY KEY (resource_id, activity)
      );

      CREATE TABLE resource_variants (
        id TEXT PRIMARY KEY,
        resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        face_value INTEGER NOT NULL CHECK (face_value > 0),
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE scenes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX scenes_name_unique ON scenes(name COLLATE NOCASE);

      CREATE TABLE modes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX modes_name_unique ON modes(name COLLATE NOCASE);

      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        activity TEXT NOT NULL CHECK (activity IN ('hunt', 'tower')),
        scene_id TEXT REFERENCES scenes(id) ON DELETE RESTRICT,
        scene_name TEXT,
        mode_id TEXT REFERENCES modes(id) ON DELETE RESTRICT,
        mode_name TEXT,
        floor_start INTEGER,
        floor_end INTEGER,
        target_seconds INTEGER NOT NULL CHECK (target_seconds > 0),
        rounding_step_seconds INTEGER NOT NULL CHECK (rounding_step_seconds > 0),
        rate_decimals INTEGER NOT NULL CHECK (rate_decimals BETWEEN 0 AND 6),
        started_at TEXT NOT NULL,
        ended_at TEXT,
        auto_ended INTEGER NOT NULL DEFAULT 0 CHECK (auto_ended IN (0, 1)),
        actual_ms INTEGER,
        effective_seconds INTEGER,
        status TEXT NOT NULL CHECK (status IN ('running', 'pending', 'completed', 'void')),
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finalized_at TEXT,
        void_reason TEXT,
        voided_at TEXT,
        CHECK (
          (activity = 'hunt' AND scene_id IS NOT NULL AND mode_id IS NOT NULL
             AND floor_start IS NULL AND floor_end IS NULL)
          OR
          (activity = 'tower' AND scene_id IS NULL AND mode_id IS NULL
             AND floor_start IS NOT NULL AND floor_end IS NOT NULL
             AND floor_start >= 1 AND floor_end <= 150 AND floor_start <= floor_end)
        )
      );
      CREATE INDEX sessions_status_idx ON sessions(status);
      CREATE INDEX sessions_started_idx ON sessions(started_at);

      CREATE TABLE loot_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE RESTRICT,
        variant_id TEXT REFERENCES resource_variants(id) ON DELETE RESTRICT,
        quantity INTEGER NOT NULL CHECK (quantity >= 0),
        face_value_snapshot INTEGER CHECK (face_value_snapshot IS NULL OR face_value_snapshot > 0),
        normalized_quantity INTEGER NOT NULL CHECK (normalized_quantity >= 0),
        UNIQUE (session_id, resource_id, variant_id)
      );
      CREATE UNIQUE INDEX loot_one_resource_line
        ON loot_entries(session_id, resource_id)
        WHERE variant_id IS NULL;
      CREATE UNIQUE INDEX loot_one_variant_line
        ON loot_entries(session_id, resource_id, variant_id)
        WHERE variant_id IS NOT NULL;

      CREATE TABLE corrections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        reason TEXT NOT NULL,
        before_json TEXT NOT NULL,
        after_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX corrections_session_idx ON corrections(session_id);

      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    rebuildForeignKeys: true,
    sql: `
      ALTER TABLE resources ADD COLUMN icon TEXT;
      ALTER TABLE resource_variants ADD COLUMN icon TEXT;

      CREATE TABLE loadouts (
        slot INTEGER PRIMARY KEY CHECK (slot IN (1, 2, 3)),
        name TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        panel_value INTEGER CHECK (panel_value IS NULL OR panel_value >= 0),
        drop_rate_bp INTEGER CHECK (drop_rate_bp IS NULL OR drop_rate_bp >= 0),
        updated_at TEXT NOT NULL
      );

      CREATE TABLE inventory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE RESTRICT,
        variant_id TEXT REFERENCES resource_variants(id) ON DELETE RESTRICT,
        quantity INTEGER NOT NULL CHECK (quantity >= 0),
        percent_millionths INTEGER CHECK (
          percent_millionths IS NULL OR
          (percent_millionths >= 0 AND percent_millionths <= 100000000)
        ),
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX inventory_one_resource
        ON inventory(resource_id) WHERE variant_id IS NULL;
      CREATE UNIQUE INDEX inventory_one_variant
        ON inventory(resource_id, variant_id) WHERE variant_id IS NOT NULL;

      CREATE TABLE sessions_v2 (
        id TEXT PRIMARY KEY,
        activity TEXT NOT NULL CHECK (activity IN ('hunt', 'tower')),
        scene_id TEXT REFERENCES scenes(id) ON DELETE RESTRICT,
        scene_name TEXT,
        mode_id TEXT REFERENCES modes(id) ON DELETE RESTRICT,
        mode_name TEXT,
        floor_start INTEGER,
        floor_end INTEGER,
        target_seconds INTEGER,
        rounding_step_seconds INTEGER NOT NULL CHECK (rounding_step_seconds > 0),
        rate_decimals INTEGER NOT NULL CHECK (rate_decimals BETWEEN 0 AND 6),
        started_at TEXT NOT NULL,
        ended_at TEXT,
        auto_ended INTEGER NOT NULL DEFAULT 0 CHECK (auto_ended IN (0, 1)),
        actual_ms INTEGER,
        effective_seconds INTEGER,
        monster_kills INTEGER CHECK (monster_kills IS NULL OR monster_kills >= 0),
        dismantle_total_single_qcoin INTEGER CHECK (
          dismantle_total_single_qcoin IS NULL OR dismantle_total_single_qcoin >= 0
        ),
        inventory_applied INTEGER NOT NULL DEFAULT 0 CHECK (inventory_applied IN (0, 1)),
        loadout_slot INTEGER CHECK (loadout_slot IS NULL OR loadout_slot BETWEEN 1 AND 3),
        loadout_name TEXT,
        loadout_note TEXT,
        loadout_panel_value INTEGER CHECK (
          loadout_panel_value IS NULL OR loadout_panel_value >= 0
        ),
        loadout_drop_rate_bp INTEGER CHECK (
          loadout_drop_rate_bp IS NULL OR loadout_drop_rate_bp >= 0
        ),
        status TEXT NOT NULL CHECK (status IN ('running', 'pending', 'completed', 'void')),
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finalized_at TEXT,
        void_reason TEXT,
        voided_at TEXT,
        CHECK (
          (activity = 'hunt' AND scene_id IS NOT NULL AND mode_id IS NOT NULL
             AND floor_start IS NULL AND floor_end IS NULL)
          OR
          (activity = 'tower' AND scene_id IS NULL AND mode_id IS NULL
             AND (
               (floor_start IS NULL AND floor_end IS NULL)
               OR
               (floor_start IS NOT NULL AND floor_end IS NOT NULL
                  AND floor_start >= 1 AND floor_end <= 150 AND floor_start <= floor_end)
             ))
        )
      );

      INSERT INTO sessions_v2
        (id, activity, scene_id, scene_name, mode_id, mode_name, floor_start, floor_end,
         target_seconds, rounding_step_seconds, rate_decimals, started_at, ended_at,
         auto_ended, actual_ms, effective_seconds, status, note, created_at, updated_at,
         finalized_at, void_reason, voided_at)
      SELECT id, activity, scene_id, scene_name, mode_id, mode_name, floor_start, floor_end,
             target_seconds, rounding_step_seconds, rate_decimals, started_at, ended_at,
             auto_ended, actual_ms, effective_seconds, status, note, created_at, updated_at,
             finalized_at, void_reason, voided_at
      FROM sessions;

      DROP TABLE sessions;
      ALTER TABLE sessions_v2 RENAME TO sessions;
      CREATE INDEX sessions_status_idx ON sessions(status);
      CREATE INDEX sessions_started_idx ON sessions(started_at);
    `,
  },
  {
    version: 3,
    rebuildForeignKeys: true,
    sql: `
      CREATE TABLE loot_entries_v3 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        resource_id TEXT NOT NULL,
        variant_id TEXT,
        quantity INTEGER NOT NULL CHECK (quantity >= 0),
        face_value_snapshot INTEGER CHECK (
          face_value_snapshot IS NULL OR face_value_snapshot > 0
        ),
        normalized_quantity INTEGER NOT NULL CHECK (normalized_quantity >= 0),
        resource_name_snapshot TEXT NOT NULL DEFAULT '',
        variant_label_snapshot TEXT
      );

      INSERT INTO loot_entries_v3
        (id, session_id, resource_id, variant_id, quantity, face_value_snapshot,
         normalized_quantity, resource_name_snapshot, variant_label_snapshot)
      SELECT le.id, le.session_id, le.resource_id, le.variant_id, le.quantity,
             le.face_value_snapshot, le.normalized_quantity,
             COALESCE(
               (SELECT name FROM resources WHERE id = le.resource_id),
               le.resource_id
             ),
             (SELECT label FROM resource_variants WHERE id = le.variant_id)
      FROM loot_entries le;

      DROP TABLE loot_entries;
      ALTER TABLE loot_entries_v3 RENAME TO loot_entries;
      CREATE UNIQUE INDEX loot_one_resource_line
        ON loot_entries(session_id, resource_id)
        WHERE variant_id IS NULL;
      CREATE UNIQUE INDEX loot_one_variant_line
        ON loot_entries(session_id, resource_id, variant_id)
        WHERE variant_id IS NOT NULL;
    `,
  },
  {
    version: 4,
    rebuildForeignKeys: true,
    sql: `
      CREATE TABLE resource_scopes_v4 (
        resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
        activity TEXT NOT NULL CHECK (activity IN ('hunt', 'tower', 'boss')),
        PRIMARY KEY (resource_id, activity)
      );
      INSERT INTO resource_scopes_v4 (resource_id, activity)
        SELECT resource_id, activity FROM resource_scopes;
      DROP TABLE resource_scopes;
      ALTER TABLE resource_scopes_v4 RENAME TO resource_scopes;

      CREATE TABLE boss_records (
        id TEXT PRIMARY KEY,
        boss_id TEXT NOT NULL,
        boss_name TEXT NOT NULL,
        boss_english_name TEXT NOT NULL DEFAULT '',
        difficulty TEXT NOT NULL CHECK (difficulty IN ('hard', 'chaos', 'extreme')),
        difficulty_name TEXT NOT NULL,
        clears INTEGER NOT NULL CHECK (clears >= 1),
        ticket_resource_id TEXT NOT NULL CHECK (ticket_resource_id IN ('silver-ticket', 'gold-ticket')),
        ticket_per_clear INTEGER NOT NULL CHECK (ticket_per_clear >= 0),
        tickets_default INTEGER NOT NULL CHECK (tickets_default >= 0),
        tickets_used INTEGER NOT NULL CHECK (tickets_used >= 0),
        tickets_manual INTEGER NOT NULL DEFAULT 0 CHECK (tickets_manual IN (0, 1)),
        actual_ms INTEGER CHECK (actual_ms IS NULL OR actual_ms >= 0),
        loadout_slot INTEGER,
        loadout_name TEXT,
        loadout_note TEXT,
        loadout_panel_value INTEGER,
        loadout_drop_rate_bp INTEGER,
        note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'void')),
        inventory_applied INTEGER NOT NULL DEFAULT 0 CHECK (inventory_applied IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finalized_at TEXT,
        void_reason TEXT,
        voided_at TEXT
      );
      CREATE INDEX boss_records_status_idx ON boss_records(status);
      CREATE INDEX boss_records_finalized_idx ON boss_records(finalized_at);

      CREATE TABLE boss_loot_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        boss_record_id TEXT NOT NULL REFERENCES boss_records(id) ON DELETE CASCADE,
        resource_id TEXT NOT NULL,
        variant_id TEXT,
        quantity INTEGER NOT NULL CHECK (quantity >= 0),
        normalized_quantity INTEGER NOT NULL CHECK (normalized_quantity >= 0),
        face_value_snapshot INTEGER CHECK (face_value_snapshot IS NULL OR face_value_snapshot > 0),
        resource_name_snapshot TEXT NOT NULL DEFAULT '',
        variant_label_snapshot TEXT,
        drop_clears INTEGER CHECK (drop_clears IS NULL OR drop_clears >= 0),
        manual_base_rate_bp INTEGER CHECK (manual_base_rate_bp IS NULL OR manual_base_rate_bp BETWEEN 0 AND 10000),
        ownership TEXT NOT NULL DEFAULT 'shared' CHECK (ownership IN ('personal', 'shared'))
      );
      CREATE UNIQUE INDEX boss_loot_one_resource_line
        ON boss_loot_entries(boss_record_id, resource_id) WHERE variant_id IS NULL;
      CREATE UNIQUE INDEX boss_loot_one_variant_line
        ON boss_loot_entries(boss_record_id, resource_id, variant_id) WHERE variant_id IS NOT NULL;

      CREATE TABLE equipment_items (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        cost_resource_id TEXT NOT NULL CHECK (cost_resource_id IN ('qcoin', 'mapae-fragment')),
        is_hologram INTEGER NOT NULL DEFAULT 0 CHECK (is_hologram IN (0, 1)),
        is_custom INTEGER NOT NULL DEFAULT 0 CHECK (is_custom IN (0, 1)),
        image TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE forge_records (
        id TEXT PRIMARY KEY,
        equipment_id TEXT NOT NULL,
        equipment_name TEXT NOT NULL,
        equipment_image TEXT,
        is_hologram INTEGER NOT NULL CHECK (is_hologram IN (0, 1)),
        resource_id TEXT NOT NULL CHECK (resource_id IN ('qcoin', 'mapae-fragment')),
        type TEXT NOT NULL CHECK (type IN ('star', 'potential', 'spark')),
        note TEXT NOT NULL DEFAULT '',
        initial_quantity INTEGER NOT NULL CHECK (initial_quantity >= 0),
        total_consumed INTEGER NOT NULL CHECK (total_consumed >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX forge_records_created_idx ON forge_records(created_at);

      CREATE TABLE forge_nodes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        record_id TEXT NOT NULL REFERENCES forge_records(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        name TEXT NOT NULL,
        remaining INTEGER NOT NULL CHECK (remaining >= 0),
        interval_consumed INTEGER NOT NULL CHECK (interval_consumed >= 0),
        cumulative_consumed INTEGER NOT NULL CHECK (cumulative_consumed >= 0),
        UNIQUE (record_id, seq)
      );
    `,
  },
  {
    version: 5,
    rebuildForeignKeys: true,
    sql: `
      ALTER TABLE boss_records
        ADD COLUMN dismantle_total_single_qcoin INTEGER
          CHECK (dismantle_total_single_qcoin IS NULL OR dismantle_total_single_qcoin >= 0);

      ALTER TABLE equipment_items
        ADD COLUMN is_consumable INTEGER NOT NULL DEFAULT 0
          CHECK (is_consumable IN (0, 1));
      ALTER TABLE equipment_items ADD COLUMN archived_at TEXT;

      UPDATE equipment_items
      SET is_consumable = 1
      WHERE name IN (
        '永恒混沌漆黑饰品箱',
        '辉耀箱子：上四',
        '辉耀箱子：下三',
        '诺斯的花卉宝石'
      );

      CREATE TABLE inventory_consumptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        resource_id TEXT NOT NULL,
        variant_id TEXT,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        normalized_quantity INTEGER NOT NULL CHECK (normalized_quantity > 0),
        face_value_snapshot INTEGER CHECK (
          face_value_snapshot IS NULL OR face_value_snapshot > 0
        ),
        resource_name_snapshot TEXT NOT NULL,
        variant_label_snapshot TEXT,
        action TEXT NOT NULL CHECK (action IN ('use', 'break')),
        note TEXT NOT NULL CHECK (note IN ('手动使用', '手动破碎')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX inventory_consumptions_resource_idx
        ON inventory_consumptions(resource_id, created_at DESC);

      CREATE TABLE equipment_instances (
        id TEXT PRIMARY KEY,
        type_id TEXT NOT NULL REFERENCES equipment_items(id) ON DELETE RESTRICT,
        label TEXT NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 100),
        seq INTEGER NOT NULL CHECK (seq >= 1),
        status TEXT NOT NULL DEFAULT 'in_use'
          CHECK (status IN ('in_use', 'backup', 'retired')),
        current_star INTEGER NOT NULL DEFAULT 0
          CHECK (current_star BETWEEN 0 AND 30),
        potential_tier TEXT NOT NULL DEFAULT ''
          CHECK (length(potential_tier) <= 40),
        note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
        archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (type_id, seq)
      );
      CREATE INDEX equipment_instances_type_idx
        ON equipment_instances(type_id, archived, seq);
      CREATE UNIQUE INDEX equipment_instances_label_active_unique
        ON equipment_instances(type_id, lower(label))
        WHERE archived = 0;

      -- 旧版曾物理删除自定义装备。为了给历史记录保留类型外键，按快照恢复为已归档类型。
      INSERT INTO equipment_items
        (id, name, cost_resource_id, is_hologram, is_custom, image,
         created_at, updated_at, is_consumable, archived_at)
      SELECT
        missing.equipment_id,
        COALESCE(
          (SELECT fr.equipment_name FROM forge_records fr
           WHERE fr.equipment_id = missing.equipment_id
           ORDER BY fr.created_at DESC, fr.id DESC LIMIT 1),
          missing.equipment_id
        ),
        COALESCE(
          (SELECT fr.resource_id FROM forge_records fr
           WHERE fr.equipment_id = missing.equipment_id
           ORDER BY fr.created_at DESC, fr.id DESC LIMIT 1),
          'qcoin'
        ),
        COALESCE(
          (SELECT fr.is_hologram FROM forge_records fr
           WHERE fr.equipment_id = missing.equipment_id
           ORDER BY fr.created_at DESC, fr.id DESC LIMIT 1),
          0
        ),
        1,
        (SELECT fr.equipment_image FROM forge_records fr
         WHERE fr.equipment_id = missing.equipment_id
         ORDER BY fr.created_at DESC, fr.id DESC LIMIT 1),
        COALESCE(
          (SELECT MIN(fr.created_at) FROM forge_records fr
           WHERE fr.equipment_id = missing.equipment_id),
          '1970-01-01T00:00:00.000Z'
        ),
        COALESCE(
          (SELECT MAX(fr.updated_at) FROM forge_records fr
           WHERE fr.equipment_id = missing.equipment_id),
          '1970-01-01T00:00:00.000Z'
        ),
        0,
        COALESCE(
          (SELECT MAX(fr.updated_at) FROM forge_records fr
           WHERE fr.equipment_id = missing.equipment_id),
          '1970-01-01T00:00:00.000Z'
        )
      FROM (SELECT DISTINCT equipment_id FROM forge_records) AS missing
      WHERE NOT EXISTS (
        SELECT 1 FROM equipment_items e WHERE e.id = missing.equipment_id
      );

      -- 每种在旧强化记录中出现过的类型建一个默认实例 seq=1。
      INSERT INTO equipment_instances
        (id, type_id, label, seq, status, current_star, potential_tier,
         note, archived, created_at, updated_at)
      SELECT
        'legacy-' || e.id || '-1',
        e.id,
        e.name || ' #1',
        1,
        'in_use',
        0,
        '',
        '',
        CASE WHEN e.is_consumable = 1 OR e.archived_at IS NOT NULL THEN 1 ELSE 0 END,
        MIN(fr.created_at),
        MAX(fr.updated_at)
      FROM equipment_items e
      JOIN forge_records fr ON fr.equipment_id = e.id
      GROUP BY e.id;

      CREATE TABLE forge_records_v5 (
        id TEXT PRIMARY KEY,
        equipment_id TEXT NOT NULL,
        instance_id TEXT NOT NULL REFERENCES equipment_instances(id) ON DELETE RESTRICT,
        equipment_name TEXT NOT NULL,
        equipment_image TEXT,
        is_hologram INTEGER NOT NULL CHECK (is_hologram IN (0, 1)),
        resource_id TEXT NOT NULL CHECK (resource_id IN ('qcoin', 'mapae-fragment')),
        type TEXT NOT NULL CHECK (type IN ('star', 'potential', 'spark')),
        note TEXT NOT NULL DEFAULT '',
        initial_quantity INTEGER NOT NULL CHECK (initial_quantity >= 0),
        total_consumed INTEGER NOT NULL CHECK (total_consumed >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO forge_records_v5
        (id, equipment_id, instance_id, equipment_name, equipment_image,
         is_hologram, resource_id, type, note, initial_quantity,
         total_consumed, created_at, updated_at)
      SELECT
        id,
        equipment_id,
        (SELECT i.id FROM equipment_instances i
         WHERE i.type_id = forge_records.equipment_id AND i.seq = 1),
        equipment_name,
        equipment_image,
        is_hologram,
        resource_id,
        type,
        note,
        initial_quantity,
        total_consumed,
        created_at,
        updated_at
      FROM forge_records;
      DROP TABLE forge_records;
      ALTER TABLE forge_records_v5 RENAME TO forge_records;
      CREATE INDEX forge_records_created_idx ON forge_records(created_at);
      CREATE INDEX forge_records_instance_idx
        ON forge_records(instance_id, created_at);
    `,
  },
  {
    version: 6,
    rebuildForeignKeys: true,
    sql: `
      -- 手动消耗：装备类改称“丢失”；保留旧版“破碎”流水只读兼容；分配卡兑换使用专属备注。
      CREATE TABLE inventory_consumptions_v6 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        resource_id TEXT NOT NULL,
        variant_id TEXT,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        normalized_quantity INTEGER NOT NULL CHECK (normalized_quantity > 0),
        face_value_snapshot INTEGER CHECK (
          face_value_snapshot IS NULL OR face_value_snapshot > 0
        ),
        resource_name_snapshot TEXT NOT NULL,
        variant_label_snapshot TEXT,
        action TEXT NOT NULL CHECK (action IN ('use', 'lost', 'break')),
        note TEXT NOT NULL CHECK (
          note IN ('手动使用', '手动丢失', '使用分配卡换取金币', '手动破碎')
        ),
        created_at TEXT NOT NULL
      );
      INSERT INTO inventory_consumptions_v6
        (id, resource_id, variant_id, quantity, normalized_quantity,
         face_value_snapshot, resource_name_snapshot, variant_label_snapshot,
         action, note, created_at)
      SELECT id, resource_id, variant_id, quantity, normalized_quantity,
             face_value_snapshot, resource_name_snapshot, variant_label_snapshot,
             action, note, created_at
      FROM inventory_consumptions;
      DROP TABLE inventory_consumptions;
      ALTER TABLE inventory_consumptions_v6 RENAME TO inventory_consumptions;
      CREATE INDEX inventory_consumptions_resource_idx
        ON inventory_consumptions(resource_id, created_at DESC);

      -- 分配卡使用后金币的兑换获取台账；与手动消耗流水分开，便于在金币/分配卡两边追溯。
      CREATE TABLE inventory_exchanges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_resource_id TEXT NOT NULL,
        source_name_snapshot TEXT NOT NULL,
        source_quantity INTEGER NOT NULL CHECK (source_quantity > 0),
        target_resource_id TEXT NOT NULL,
        target_name_snapshot TEXT NOT NULL,
        target_quantity INTEGER NOT NULL CHECK (target_quantity > 0),
        note TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX inventory_exchanges_target_idx
        ON inventory_exchanges(target_resource_id, created_at DESC);
      CREATE INDEX inventory_exchanges_source_idx
        ON inventory_exchanges(source_resource_id, created_at DESC);

      -- 索尔艾尔达碎片按“结束 − 开始”推导本局获取，现有资源结算时同步为结束数量。
      ALTER TABLE sessions
        ADD COLUMN sol_erda_start_quantity INTEGER
          CHECK (sol_erda_start_quantity IS NULL OR sol_erda_start_quantity >= 0);
      ALTER TABLE sessions
        ADD COLUMN sol_erda_end_quantity INTEGER
          CHECK (sol_erda_end_quantity IS NULL OR sol_erda_end_quantity >= 0);

      -- 全息装备不再进入备件实例层：记录不再引用备件；普通装备仍必须绑定实例。
      CREATE TABLE forge_records_v6 (
        id TEXT PRIMARY KEY,
        equipment_id TEXT NOT NULL,
        instance_id TEXT REFERENCES equipment_instances(id) ON DELETE RESTRICT,
        equipment_name TEXT NOT NULL,
        equipment_image TEXT,
        is_hologram INTEGER NOT NULL CHECK (is_hologram IN (0, 1)),
        resource_id TEXT NOT NULL CHECK (resource_id IN ('qcoin', 'mapae-fragment')),
        type TEXT NOT NULL CHECK (type IN ('star', 'potential', 'spark')),
        note TEXT NOT NULL DEFAULT '',
        initial_quantity INTEGER NOT NULL CHECK (initial_quantity >= 0),
        total_consumed INTEGER NOT NULL CHECK (total_consumed >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (
          (is_hologram = 0 AND instance_id IS NOT NULL)
          OR (is_hologram = 1 AND instance_id IS NULL)
        )
      );
      INSERT INTO forge_records_v6
        (id, equipment_id, instance_id, equipment_name, equipment_image,
         is_hologram, resource_id, type, note, initial_quantity,
         total_consumed, created_at, updated_at)
      SELECT
        id, equipment_id,
        CASE WHEN is_hologram = 1 THEN NULL ELSE instance_id END,
        equipment_name, equipment_image, is_hologram, resource_id, type, note,
        initial_quantity, total_consumed, created_at, updated_at
      FROM forge_records;
      DROP TABLE forge_records;
      ALTER TABLE forge_records_v6 RENAME TO forge_records;
      CREATE INDEX forge_records_created_idx ON forge_records(created_at);
      CREATE INDEX forge_records_instance_idx
        ON forge_records(instance_id, created_at);

      -- 旧版为全息装备生成的备件只归档，不物理删除；历史记录与快照仍保留。
      UPDATE equipment_instances
      SET archived = 1
      WHERE type_id IN (SELECT id FROM equipment_items WHERE is_hologram = 1)
        AND archived = 0;
    `,
  },
  {
    version: 8,
    rebuildForeignKeys: true,
    sql: `
      -- 允许凶星·普通难度，并为每条 BOSS 记录保存可编辑的掉落池与开箱自选结果。
      CREATE TABLE boss_records_v8 (
        id TEXT PRIMARY KEY,
        boss_id TEXT NOT NULL,
        boss_name TEXT NOT NULL,
        boss_english_name TEXT NOT NULL DEFAULT '',
        difficulty TEXT NOT NULL CHECK (difficulty IN ('normal', 'hard', 'chaos', 'extreme')),
        difficulty_name TEXT NOT NULL,
        clears INTEGER NOT NULL CHECK (clears >= 1),
        ticket_resource_id TEXT NOT NULL CHECK (ticket_resource_id IN ('silver-ticket', 'gold-ticket')),
        ticket_per_clear INTEGER NOT NULL CHECK (ticket_per_clear >= 0),
        tickets_default INTEGER NOT NULL CHECK (tickets_default >= 0),
        tickets_used INTEGER NOT NULL CHECK (tickets_used >= 0),
        tickets_manual INTEGER NOT NULL DEFAULT 0 CHECK (tickets_manual IN (0, 1)),
        actual_ms INTEGER CHECK (actual_ms IS NULL OR actual_ms >= 0),
        loadout_slot INTEGER,
        loadout_name TEXT,
        loadout_note TEXT,
        loadout_panel_value INTEGER,
        loadout_drop_rate_bp INTEGER,
        note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'void')),
        inventory_applied INTEGER NOT NULL DEFAULT 0 CHECK (inventory_applied IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finalized_at TEXT,
        void_reason TEXT,
        voided_at TEXT,
        dismantle_total_single_qcoin INTEGER
          CHECK (dismantle_total_single_qcoin IS NULL OR dismantle_total_single_qcoin >= 0),
        drop_pool_json TEXT NOT NULL DEFAULT '[]',
        chaotic_choices_json TEXT NOT NULL DEFAULT '[]'
      );
      INSERT INTO boss_records_v8
        (id, boss_id, boss_name, boss_english_name, difficulty, difficulty_name,
         clears, ticket_resource_id, ticket_per_clear, tickets_default, tickets_used,
         tickets_manual, actual_ms, loadout_slot, loadout_name, loadout_note,
         loadout_panel_value, loadout_drop_rate_bp, note, status, inventory_applied,
         created_at, updated_at, finalized_at, void_reason, voided_at,
         dismantle_total_single_qcoin, drop_pool_json, chaotic_choices_json)
      SELECT
        id, boss_id, boss_name, boss_english_name, difficulty, difficulty_name,
        clears, ticket_resource_id, ticket_per_clear, tickets_default, tickets_used,
        tickets_manual, actual_ms, loadout_slot, loadout_name, loadout_note,
        loadout_panel_value, loadout_drop_rate_bp, note, status, inventory_applied,
        created_at, updated_at, finalized_at, void_reason, voided_at,
        dismantle_total_single_qcoin, '[]', '[]'
      FROM boss_records;
      DROP TABLE boss_records;
      ALTER TABLE boss_records_v8 RENAME TO boss_records;
      CREATE INDEX boss_records_status_idx ON boss_records(status);
      CREATE INDEX boss_records_finalized_idx ON boss_records(finalized_at);

      ALTER TABLE inventory_consumptions ADD COLUMN reward_resource_id TEXT;
      ALTER TABLE inventory_consumptions ADD COLUMN reward_quantity INTEGER
        CHECK (reward_quantity IS NULL OR reward_quantity > 0);
    `,
  },
];

export function migrate(db: DatabaseSync): void {
  const current = (db.prepare('PRAGMA user_version').get() as { user_version: number })
    .user_version;
  const target = MIGRATIONS[MIGRATIONS.length - 1]!.version;
  if (current > target) {
    throw new Error(
      `数据库版本 ${current} 高于本程序支持的 ${target}，请勿用旧版本打开新数据。`,
    );
  }
  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue;
    if (migration.rebuildForeignKeys) db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.exec(`PRAGMA user_version = ${migration.version}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    } finally {
      if (migration.rebuildForeignKeys) db.exec('PRAGMA foreign_keys = ON');
    }
    if (migration.rebuildForeignKeys) {
      const problems = db.prepare('PRAGMA foreign_key_check').all();
      if (problems.length > 0) {
        throw new Error('数据库升级后外键检查未通过，请恢复自动备份。');
      }
    }
  }
}

export function openDatabase(
  path: string,
  nowIso: string = new Date().toISOString(),
): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  migrate(db);
  seedDatabase(db, nowIso);
  upgradeCatalogToV2(db, nowIso);
  upgradeCatalogToV3(db, nowIso);
  upgradeCatalogToV4(db, nowIso);
  upgradeCatalogToV5(db, nowIso);
  ensureForgeCatalog(db, nowIso);
  upgradeCatalogToV6(db, nowIso);
  upgradeCatalogToV7(db, nowIso);
  upgradeCatalogToV8(db, nowIso);
  purgeRemovedResources(db);
  normalizeTowerFloorStarts(db);
  return db;
}

export const DB_TABLES = [
  'resources',
  'resource_scopes',
  'resource_variants',
  'scenes',
  'modes',
  'loadouts',
  'sessions',
  'loot_entries',
  'inventory',
  'inventory_consumptions',
  'inventory_exchanges',
  'corrections',
  'settings',
  'boss_records',
  'boss_loot_entries',
  'equipment_items',
  'equipment_instances',
  'forge_records',
  'forge_nodes',
] as const;
