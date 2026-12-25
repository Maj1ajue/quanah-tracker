import type { DatabaseSync } from 'node:sqlite';
import type { ResourceKind, ResourceScope } from '../shared/domain.ts';
import {
  BOSS_COMMON_DROP_RESOURCE_IDS,
  BOSS_DROP_RESOURCE_SEEDS,
  bossDefaultDrops,
} from '../shared/boss.ts';
import { DEFAULT_EXP_TABLE } from '../shared/exp.ts';
import {
  DEFAULT_GENERIC_EQUIPMENT_IDS,
  FORGE_EQUIPMENT_MERGED_IDS,
  FORGE_EQUIPMENT_REMOVED_IDS,
  FORGE_EQUIPMENT_SEEDS,
} from '../shared/forge.ts';
import {
  BOSS_RESOURCE_ICON_FILES,
  forgeEquipmentImageUrl,
} from '../shared/gameIcons.ts';

export const CATEGORIES = [
  { id: 'currency', name: '货币' },
  { id: 'coupon', name: '兑换券' },
  { id: 'material', name: '成长材料' },
  { id: 'jewel', name: '宝石' },
  { id: 'equipment', name: '装备与宝箱' },
  { id: 'boss-drop', name: 'BOSS 掉落' },
  { id: 'other', name: '其他' },
] as const;

interface SeedResource {
  id: string;
  name: string;
  category: string;
  kind: ResourceKind;
  aliases: string;
  scopes: ResourceScope[];
  order: number;
  icon: string | null;
}

/** 目录 v7：主名称统一简洁中文，同时保留英文检索别名。 */
export const RESOURCE_RENAMES_V7: Record<
  string,
  { name: string; aliases: string }
> = {
  'prismatic-jewel-gem': { name: '彩宝石', aliases: 'Prismatic Jewel 彩宝石 棱镜宝石' },
  'purple-jewel': { name: '紫宝石', aliases: 'Purple Jewel 紫宝石' },
  'gray-jewel': { name: '灰宝石', aliases: 'Gray Jewel 灰宝石' },
  'blue-jewel': { name: '蓝宝石', aliases: 'Blue Jewel 蓝宝石' },
  'green-jewel': { name: '绿宝石', aliases: 'Green Jewel 绿宝石' },
  'red-jewel': { name: '红宝石', aliases: 'Red Jewel 红宝石' },
  'quanah-eternal-armor-box': { name: '辉耀箱子：上四', aliases: 'Quanah Eternal Armor Box 辉耀箱子 上四' },
  'advanced-quanah-eternal-armor-box': { name: '辉耀箱子：下三', aliases: 'Advanced Quanah Eternal Armor Box 辉耀箱子 下三' },
  orb: { name: '宝珠', aliases: 'Orb 宝珠' },
};

export const RESOURCE_RENAMES_V8: Record<
  string,
  { name: string; aliases: string }
> = {
  'grindstone-of-life': {
    name: '生命研磨石 / 磨刀石',
    aliases: 'Grindstone of Life 生命研磨石 磨刀石',
  },
  'mapae-fragment': {
    name: '马牌碎片',
    aliases: 'Mapae Fragment 马牌碎片 马牌',
  },
  'commander-earring': {
    name: '船长姿态耳环',
    aliases: 'Commanding Force Earring 支配之力耳环 1032316',
  },
  'huge-fear': {
    name: '巨大的恐惧',
    aliases: 'Endless Terror 无尽恐惧 1113306',
  },
  'magic-eyepatch': {
    name: '蕴藏魔力的眼罩',
    aliases: 'Magic Eyepatch 附有魔力的眼罩 魔法眼罩 1022278',
  },
  'cursed-spellbook-box': {
    name: '被诅咒的魔道书选择箱',
    aliases: "Will's Cursed Spellbook Selection Box 受诅咒的魔导书选择箱 2633926",
  },
};

export const SEED_RESOURCES: SeedResource[] = [
  { id: 'qcoin', name: 'Q币', category: 'currency', kind: 'qcoin', aliases: 'Quanah Crystal Quanah Crystal Mass Giant Quanah Crystal Mass', scopes: ['hunt', 'tower'], order: 10, icon: 'qcoin-1.png' },
  { id: 'mesos', name: '金币', category: 'currency', kind: 'count', aliases: 'Mesos', scopes: ['hunt', 'tower'], order: 20, icon: 'mesos.png' },
  { id: 'silver-ticket', name: '银票', category: 'currency', kind: 'count', aliases: 'Silver Entry Pass', scopes: ['hunt', 'tower'], order: 30, icon: 'silver-ticket.png' },
  { id: 'gold-ticket', name: '金票', category: 'currency', kind: 'count', aliases: 'Gold Entry Pass', scopes: ['hunt', 'tower'], order: 40, icon: 'gold-ticket.png' },
  { id: 'sacred-symbol-selector-coupon', name: '原初徽章交换券', category: 'coupon', kind: 'count', aliases: 'Sacred Symbol Selector Coupon', scopes: ['hunt', 'tower', 'boss'], order: 50, icon: 'sacred-symbol-coupon.png' },
  { id: 'arcane-symbol-selector-coupon', name: '神秘徽章交换券', category: 'coupon', kind: 'count', aliases: 'Arcane Symbol Selector Coupon', scopes: ['hunt', 'tower', 'boss'], order: 60, icon: 'arcane-symbol-coupon.png' },
  { id: 'sol-erda-fragment', name: '索尔艾尔达碎片', category: 'material', kind: 'count', aliases: 'Sol Erda Fragment', scopes: ['hunt', 'tower'], order: 70, icon: 'sol-erda-fragment.png' },
  { id: 'grindstone-of-life', name: '生命研磨石 / 磨刀石', category: 'material', kind: 'count', aliases: 'Grindstone of Life 生命研磨石 磨刀石', scopes: ['hunt', 'tower', 'boss'], order: 80, icon: 'grindstone-of-life.png' },
  { id: 'mapae-fragment', name: '马牌碎片', category: 'material', kind: 'count', aliases: 'Mapae Fragment 马牌碎片 马牌 Inspector Mapae', scopes: ['hunt', 'tower', 'boss'], order: 90, icon: 'mapae-fragment.png' },
  { id: 'orb', name: '宝珠', category: 'material', kind: 'count', aliases: 'Orb 宝珠', scopes: ['hunt', 'tower'], order: 100, icon: 'orb.png' },
  { id: 'exp', name: '经验值', category: 'other', kind: 'exp', aliases: 'EXP Experience', scopes: ['hunt', 'tower'], order: 110, icon: 'exp.png' },
  { id: 'quanah-eternal-armor-box', name: '辉耀箱子：上四', category: 'equipment', kind: 'count', aliases: 'Quanah Eternal Armor Box 辉耀箱子 上四', scopes: ['tower', 'boss'], order: 120, icon: BOSS_RESOURCE_ICON_FILES.get('quanah-eternal-armor-box') ?? null },
  { id: 'advanced-quanah-eternal-armor-box', name: '辉耀箱子：下三', category: 'equipment', kind: 'count', aliases: 'Advanced Quanah Eternal Armor Box 辉耀箱子 下三', scopes: ['tower', 'boss'], order: 130, icon: BOSS_RESOURCE_ICON_FILES.get('advanced-quanah-eternal-armor-box') ?? null },
  { id: 'prismatic-jewel-gem', name: '彩宝石', category: 'jewel', kind: 'count', aliases: 'Prismatic Jewel 彩宝石 棱镜宝石', scopes: ['tower'], order: 140, icon: 'prismatic-jewel.png' },
  { id: 'purple-jewel', name: '紫宝石', category: 'jewel', kind: 'count', aliases: 'Purple Jewel 紫宝石', scopes: ['tower'], order: 150, icon: 'purple-jewel.png' },
  { id: 'gray-jewel', name: '灰宝石', category: 'jewel', kind: 'count', aliases: 'Gray Jewel 灰宝石', scopes: ['tower'], order: 160, icon: 'gray-jewel.png' },
  { id: 'blue-jewel', name: '蓝宝石', category: 'jewel', kind: 'count', aliases: 'Blue Jewel 蓝宝石', scopes: ['tower'], order: 170, icon: 'blue-jewel.png' },
  { id: 'green-jewel', name: '绿宝石', category: 'jewel', kind: 'count', aliases: 'Green Jewel 绿宝石', scopes: ['tower'], order: 180, icon: 'green-jewel.png' },
  { id: 'red-jewel', name: '红宝石', category: 'jewel', kind: 'count', aliases: 'Red Jewel 红宝石', scopes: ['tower'], order: 190, icon: 'red-jewel.png' },
  { id: 'allotment-card', name: '分配卡', category: 'other', kind: 'count', aliases: 'Allotment Card', scopes: ['tower'], order: 200, icon: 'allotment-card.png' },
  ...BOSS_DROP_RESOURCE_SEEDS.map((resource, index) => ({
    id: resource.id,
    name: resource.name,
    category: 'boss-drop',
    kind: 'count' as const,
    aliases: resource.aliases,
    scopes: ['boss'] as ResourceScope[],
    order: 300 + index * 10,
    icon: BOSS_RESOURCE_ICON_FILES.get(resource.id) ?? null,
  })),
];

export const QCOIN_VARIANTS = [
  { id: 'qcoin-1', label: '单颗', face: 1, order: 10, icon: 'qcoin-1.png' },
  { id: 'qcoin-10', label: '×10', face: 10, order: 20, icon: 'qcoin-10.png' },
  { id: 'qcoin-100', label: '×100', face: 100, order: 30, icon: 'qcoin-100.png' },
];

const SCENES = ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'];

export const MODES = [
  ['mode-solo', '独立刷怪'],
  ['mode-duo', '双人组队'],
  ['mode-trio', '三人组队'],
  ['mode-hang', '绳索挂机'],
  ['mode-1c2', '一带二队伍'],
  ['mode-1c1', '一带一队伍'],
  ['mode-2c1', '二带一队伍'],
] as const;

export const DEFAULT_LOADOUTS = [
  { slot: 1, name: '装备方案 A' },
  { slot: 2, name: '装备方案 B' },
  { slot: 3, name: '装备方案 C' },
] as const;

export const REMOVED_RESOURCE_IDS = ['prismatic-jewel', 'monster-card'] as const;

function settingValue(db: DatabaseSync, key: string): string | undefined {
  return (
    db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined
  )?.value;
}

function setSetting(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

export function ensureLoadouts(db: DatabaseSync, nowIso: string): void {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO loadouts (slot, name, note, panel_value, drop_rate_bp, updated_at)
     VALUES (?, ?, '', NULL, NULL, ?)`,
  );
  for (const loadout of DEFAULT_LOADOUTS) {
    insert.run(loadout.slot, loadout.name, nowIso);
  }
  const active = settingValue(db, 'activeLoadoutSlot');
  if (!active || !['1', '2', '3'].includes(active)) {
    setSetting(db, 'activeLoadoutSlot', '1');
  }
}

export function ensureDefaultSettings(db: DatabaseSync): void {
  db.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES ('defaultRoundingStepSeconds', '60')",
  ).run();
  db.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES ('defaultRateDecimals', '2')",
  ).run();
  db.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES ('activeLoadoutSlot', '1')",
  ).run();
  db.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES ('hiddenResourceIds', '[]')",
  ).run();
  db.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES ('expCurrentLevel', '1')",
  ).run();
  db.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES ('expTable', ?)",
  ).run(JSON.stringify(DEFAULT_EXP_TABLE));
}

export function seedDatabase(
  db: DatabaseSync,
  nowIso: string,
  manageTransaction = true,
): void {
  const resourceCount = (
    db.prepare('SELECT COUNT(*) AS count FROM resources').get() as { count: number }
  ).count;
  const fresh = resourceCount === 0;

  if (fresh) {
    if (manageTransaction) db.exec('BEGIN IMMEDIATE');
    try {
      const insertResource = db.prepare(
        `INSERT INTO resources
          (id, name, category, kind, aliases, sort_order, active, icon, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      );
      const insertScope = db.prepare(
        'INSERT INTO resource_scopes (resource_id, activity) VALUES (?, ?)',
      );
      const insertVariant = db.prepare(
        `INSERT INTO resource_variants
          (id, resource_id, label, face_value, sort_order, icon)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const resource of SEED_RESOURCES) {
        insertResource.run(
          resource.id,
          resource.name,
          resource.category,
          resource.kind,
          resource.aliases,
          resource.order,
          resource.icon,
          nowIso,
          nowIso,
        );
        for (const scope of resource.scopes) insertScope.run(resource.id, scope);
        if (resource.kind === 'qcoin') {
          for (const variant of QCOIN_VARIANTS) {
            insertVariant.run(
              variant.id,
              resource.id,
              variant.label,
              variant.face,
              variant.order,
              variant.icon,
            );
          }
        }
      }

      const insertScene = db.prepare(
        'INSERT INTO scenes (id, name, sort_order, active, created_at) VALUES (?, ?, ?, 1, ?)',
      );
      SCENES.forEach((name, index) => {
        insertScene.run(`stage-${name}`, name, (index + 1) * 10, nowIso);
      });

      const insertMode = db.prepare(
        'INSERT INTO modes (id, name, sort_order, active, created_at) VALUES (?, ?, ?, 1, ?)',
      );
      MODES.forEach(([id, name], index) => {
        insertMode.run(id, name, (index + 1) * 10, nowIso);
      });
      if (manageTransaction) db.exec('COMMIT');
    } catch (error) {
      if (manageTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  ensureDefaultSettings(db);
  ensureLoadouts(db, nowIso);
  ensureForgeCatalog(db, nowIso);
  if (fresh) setSetting(db, 'catalogVersion', '8');
}

export function ensureForgeCatalog(db: DatabaseSync, nowIso: string): void {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO equipment_items
      (id, name, cost_resource_id, is_hologram, is_custom, image, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
  );
  const update = db.prepare(
    `UPDATE equipment_items
     SET name = ?, cost_resource_id = ?, is_hologram = ?, image = ?
     WHERE id = ? AND is_custom = 0`,
  );
  for (const item of FORGE_EQUIPMENT_SEEDS) {
    const id = item.id;
    const image = forgeEquipmentImageUrl(item.name);
    insert.run(
      id,
      item.name,
      item.costResourceId,
      item.isHologram ? 1 : 0,
      image,
      nowIso,
      nowIso,
    );
    if (!DEFAULT_GENERIC_EQUIPMENT_IDS.includes(id)) {
      update.run(
        item.name,
        item.costResourceId,
        item.isHologram ? 1 : 0,
        image,
        id,
      );
    }
  }
  // 这四项不在强化装备池内；目录行、掉落与现有资源仍保留，只作为软过滤标记。
  db.prepare(
    `UPDATE equipment_items SET is_consumable = 1
     WHERE is_custom = 0 AND name IN (
       '永恒混沌漆黑饰品箱',
       '辉耀箱子：上四',
       '辉耀箱子：下三',
       '诺斯的花卉宝石'
     )`,
  ).run();
}

/**
 * 从上一版目录就地升级到需求手册中的目录。
 * 旧物品不物理删除：怪怪卡、旧 Prismatic Jewel 归档，历史记录仍然可读。
 */
export function upgradeCatalogToV2(db: DatabaseSync, nowIso: string): void {
  if (Number(settingValue(db, 'catalogVersion') ?? 0) >= 2) return;

  for (const resource of SEED_RESOURCES) {
    const existing = db
      .prepare('SELECT id FROM resources WHERE id = ?')
      .get(resource.id) as { id: string } | undefined;
    if (existing) {
      db.prepare(
        `UPDATE resources
         SET name = ?, category = ?, kind = ?, aliases = ?, sort_order = ?, icon = ?,
             updated_at = ?
         WHERE id = ?`,
      ).run(
        resource.name,
        resource.category,
        resource.kind,
        resource.aliases,
        resource.order,
        resource.icon,
        nowIso,
        resource.id,
      );
    } else {
      db.prepare(
        `INSERT INTO resources
          (id, name, category, kind, aliases, sort_order, active, icon, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      ).run(
        resource.id,
        resource.name,
        resource.category,
        resource.kind,
        resource.aliases,
        resource.order,
        resource.icon,
        nowIso,
        nowIso,
      );
      const insertScope = db.prepare(
        'INSERT OR IGNORE INTO resource_scopes (resource_id, activity) VALUES (?, ?)',
      );
      for (const scope of resource.scopes) insertScope.run(resource.id, scope);
    }
  }

  const ensureScope = db.prepare(
    'INSERT OR IGNORE INTO resource_scopes (resource_id, activity) VALUES (?, ?)',
  );
  for (const resource of SEED_RESOURCES) {
    for (const scope of resource.scopes) ensureScope.run(resource.id, scope);
  }

  const updateVariant = db.prepare(
    `UPDATE resource_variants
     SET label = ?, face_value = ?, sort_order = ?, icon = ?
     WHERE id = ? AND resource_id = 'qcoin'`,
  );
  for (const variant of QCOIN_VARIANTS) {
    updateVariant.run(
      variant.label,
      variant.face,
      variant.order,
      variant.icon,
      variant.id,
    );
  }

  db.prepare(
    `UPDATE resources
     SET active = 0, name = 'Prismatic Jewel（旧 Q币条目）', icon = NULL,
         updated_at = ?
     WHERE id = 'prismatic-jewel'`,
  ).run(nowIso);
  db.prepare(
    `UPDATE resources SET active = 0, updated_at = ? WHERE id = 'monster-card'`,
  ).run(nowIso);

  const updateMode = db.prepare('UPDATE modes SET name = ? WHERE id = ?');
  for (const [id, name] of MODES) updateMode.run(name, id);

  setSetting(db, 'activeLoadoutSlot', settingValue(db, 'activeLoadoutSlot') ?? '1');
  setSetting(db, 'catalogVersion', '2');
}

/** 加入后续追加的爬塔产物；旧物品删除由 purgeRemovedResources 负责。 */
export function upgradeCatalogToV3(db: DatabaseSync, nowIso: string): void {
  if (Number(settingValue(db, 'catalogVersion') ?? 0) >= 3) return;
  const allotment = SEED_RESOURCES.find((resource) => resource.id === 'allotment-card')!;
  const existing = db
    .prepare('SELECT id FROM resources WHERE id = ?')
    .get(allotment.id) as { id: string } | undefined;
  if (!existing) {
    db.prepare(
      `INSERT INTO resources
        (id, name, category, kind, aliases, sort_order, active, icon, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    ).run(
      allotment.id,
      allotment.name,
      allotment.category,
      allotment.kind,
      allotment.aliases,
      allotment.order,
      allotment.icon,
      nowIso,
      nowIso,
    );
  }
  db.prepare(
    'INSERT OR IGNORE INTO resource_scopes (resource_id, activity) VALUES (?, ?)',
  ).run(allotment.id, 'tower');
  setSetting(db, 'catalogVersion', '3');
}

export function upgradeCatalogToV4(db: DatabaseSync, nowIso: string): void {
  if (Number(settingValue(db, 'catalogVersion') ?? 0) >= 4) return;
  const insert = db.prepare(
    `INSERT OR IGNORE INTO resources
      (id, name, category, kind, aliases, sort_order, active, icon, created_at, updated_at)
     VALUES (?, ?, 'boss-drop', 'count', ?, ?, 1, ?, ?, ?)`,
  );
  const insertScope = db.prepare(
    'INSERT OR IGNORE INTO resource_scopes (resource_id, activity) VALUES (?, ?)',
  );
  BOSS_DROP_RESOURCE_SEEDS.forEach((resource, index) => {
    insert.run(
      resource.id,
      resource.name,
      resource.aliases,
      300 + index * 10,
      BOSS_RESOURCE_ICON_FILES.get(resource.id) ?? null,
      nowIso,
      nowIso,
    );
    insertScope.run(resource.id, 'boss');
  });
  insertScope.run('quanah-eternal-armor-box', 'boss');
  insertScope.run('advanced-quanah-eternal-armor-box', 'boss');
  ensureForgeCatalog(db, nowIso);
  setSetting(db, 'catalogVersion', '4');
}

export function upgradeCatalogToV5(db: DatabaseSync, nowIso: string): void {
  if (Number(settingValue(db, 'catalogVersion') ?? 0) >= 5) return;
  const updateIcon = db.prepare(
    'UPDATE resources SET icon = ?, updated_at = ? WHERE id = ?',
  );
  for (const [resourceId, file] of BOSS_RESOURCE_ICON_FILES) {
    if (file) updateIcon.run(file, nowIso, resourceId);
  }
  // 统一名称生效于已有 BOSS 记录快照，旧归属列不做读取，保留原值兼容。
  db.prepare("UPDATE boss_records SET boss_name = '敦凯尔' WHERE boss_id = 'darknell'").run();
  db.prepare("UPDATE boss_records SET boss_name = '至暗魔晶' WHERE boss_id = 'gloom'").run();
  ensureForgeCatalog(db, nowIso);
  db.prepare(
    `UPDATE forge_records
     SET equipment_image = (
       SELECT image FROM equipment_items WHERE equipment_items.id = forge_records.equipment_id
     )
     WHERE equipment_image IS NULL
       AND EXISTS (
         SELECT 1 FROM equipment_items
         WHERE equipment_items.id = forge_records.equipment_id
           AND equipment_items.is_custom = 0
       )`,
  ).run();
  setSetting(db, 'catalogVersion', '5');
}

export function upgradeCatalogToV6(db: DatabaseSync, nowIso: string): void {
  if (Number(settingValue(db, 'catalogVersion') ?? 0) >= 6) return;
  for (const alias of FORGE_EQUIPMENT_MERGED_IDS) {
    const target = db
      .prepare('SELECT name, image, is_hologram, cost_resource_id FROM equipment_items WHERE id = ?')
      .get(alias.toId) as
      | { name: string; image: string | null; is_hologram: number; cost_resource_id: string }
      | undefined;
    if (!target) continue;
    const hasInstances =
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'equipment_instances'",
        )
        .get() !== undefined;
    let targetInstanceId: string | null = null;
    if (hasInstances) {
      const active = db
        .prepare(
          'SELECT id FROM equipment_instances WHERE type_id = ? AND archived = 0 ORDER BY seq LIMIT 1',
        )
        .get(alias.toId) as { id: string } | undefined;
      if (active) {
        targetInstanceId = active.id;
      } else {
        const seq = (
          db
            .prepare(
              'SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM equipment_instances WHERE type_id = ?',
            )
            .get(alias.toId) as { seq: number }
        ).seq;
        targetInstanceId = `v6-${alias.toId}-${seq}`;
        db.prepare(
          `INSERT INTO equipment_instances
            (id, type_id, label, seq, status, current_star, potential_tier,
             note, archived, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'in_use', 0, '', '', 0, ?, ?)`,
        ).run(
          targetInstanceId,
          alias.toId,
          `${target.name} #${seq}`,
          seq,
          nowIso,
          nowIso,
        );
      }
    }
    db.prepare(
      `UPDATE forge_records
       SET equipment_id = ?, equipment_name = ?, equipment_image = ?,
           is_hologram = ?, resource_id = ?, instance_id = COALESCE(?, instance_id)
       WHERE equipment_id = ?`,
    ).run(
      alias.toId,
      target.name,
      target.image,
      target.is_hologram,
      target.cost_resource_id,
      targetInstanceId,
      alias.fromId,
    );
    if (hasInstances && targetInstanceId) {
      db.prepare(
        `UPDATE equipment_instances SET archived = 1, updated_at = ?
         WHERE type_id = ? AND id <> ?`,
      ).run(nowIso, alias.fromId, targetInstanceId);
      db.prepare(
        `UPDATE equipment_items SET archived_at = COALESCE(archived_at, ?), updated_at = ?
         WHERE id = ? AND is_custom = 0`,
      ).run(nowIso, nowIso, alias.fromId);
    } else {
      db.prepare('DELETE FROM equipment_items WHERE id = ? AND is_custom = 0').run(alias.fromId);
    }
  }
  // 内置装备统一中文名；只同步仍引用内置项的记录，自定义装备历史快照保持原样。
  db.prepare(
    `UPDATE forge_records
     SET equipment_name = (SELECT name FROM equipment_items WHERE id = forge_records.equipment_id),
         equipment_image = (SELECT image FROM equipment_items WHERE id = forge_records.equipment_id),
         is_hologram = (SELECT is_hologram FROM equipment_items WHERE id = forge_records.equipment_id),
         resource_id = (SELECT cost_resource_id FROM equipment_items WHERE id = forge_records.equipment_id)
     WHERE EXISTS (
       SELECT 1 FROM equipment_items
       WHERE equipment_items.id = forge_records.equipment_id
         AND equipment_items.is_custom = 0
     )`,
  ).run();
  ensureForgeCatalog(db, nowIso);
  setSetting(db, 'catalogVersion', '6');
}

/**
 * 目录 v7：资源主名称简洁中文化、全 BOSS 通用掉落挂入 BOSS 活动；
 * 删除 3 件内置装备但保留历史强化记录的旧名称/图片快照。
 */
export function upgradeCatalogToV7(db: DatabaseSync, nowIso: string): void {
  if (Number(settingValue(db, 'catalogVersion') ?? 0) >= 7) return;
  const updateResource = db.prepare(
    'UPDATE resources SET name = ?, aliases = ?, updated_at = ? WHERE id = ?',
  );
  const updateLootSnapshot = db.prepare(
    'UPDATE loot_entries SET resource_name_snapshot = ? WHERE resource_id = ?',
  );
  const updateBossLootSnapshot = db.prepare(
    'UPDATE boss_loot_entries SET resource_name_snapshot = ? WHERE resource_id = ?',
  );
  for (const [resourceId, display] of Object.entries(RESOURCE_RENAMES_V7)) {
    updateResource.run(display.name, display.aliases, nowIso, resourceId);
    updateLootSnapshot.run(display.name, resourceId);
    updateBossLootSnapshot.run(display.name, resourceId);
  }
  const updateResourceIcon = db.prepare(
    'UPDATE resources SET icon = ?, updated_at = ? WHERE id = ?',
  );
  for (const [resourceId, file] of BOSS_RESOURCE_ICON_FILES) {
    if (file) updateResourceIcon.run(file, nowIso, resourceId);
  }
  const insertScope = db.prepare(
    'INSERT OR IGNORE INTO resource_scopes (resource_id, activity) VALUES (?, ?)',
  );
  for (const resourceId of BOSS_COMMON_DROP_RESOURCE_IDS) {
    insertScope.run(resourceId, 'boss');
  }
  const deleteEquipment = db.prepare(
    `UPDATE equipment_items
     SET archived_at = COALESCE(archived_at, ?), updated_at = ?
     WHERE id = ? AND is_custom = 0`,
  );
  const archiveInstances = db.prepare(
    `UPDATE equipment_instances SET archived = 1, updated_at = ?
     WHERE type_id = ? AND archived = 0`,
  );
  for (const equipmentId of FORGE_EQUIPMENT_REMOVED_IDS) {
    deleteEquipment.run(nowIso, nowIso, equipmentId);
    archiveInstances.run(nowIso, equipmentId);
  }
  // 巨大恐惧/全息巨大恐惧改用稳定 ASCII 文件名；历史强化记录跟着内置装备更新图片快照。
  const genericSlots = DEFAULT_GENERIC_EQUIPMENT_IDS.map(() => '?').join(', ');
  db.prepare(
    `UPDATE forge_records
     SET equipment_image = (
       SELECT image FROM equipment_items WHERE equipment_items.id = forge_records.equipment_id
     )
     WHERE EXISTS (
       SELECT 1 FROM equipment_items
       WHERE equipment_items.id = forge_records.equipment_id
         AND equipment_items.is_custom = 0
         AND equipment_items.id NOT IN (${genericSlots})
     )`,
  ).run(...DEFAULT_GENERIC_EQUIPMENT_IDS);
  setSetting(db, 'catalogVersion', '7');
}

/**
 * 目录 v8：补齐金票 BOSS 通用掉落与 3 金票统一池所需的新物品，移除
 * 索尔艾尔达碎片 / 六色宝石的 BOSS 适用标记，并给旧 BOSS 记录补上掉落池快照。
 */
export function upgradeCatalogToV8(db: DatabaseSync, nowIso: string): void {
  if (Number(settingValue(db, 'catalogVersion') ?? 0) >= 8) return;
  const insertResource = db.prepare(
    `INSERT OR IGNORE INTO resources
      (id, name, category, kind, aliases, sort_order, active, icon, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
  );
  const insertScope = db.prepare(
    'INSERT OR IGNORE INTO resource_scopes (resource_id, activity) VALUES (?, ?)',
  );
  for (const resource of SEED_RESOURCES) {
    insertResource.run(
      resource.id,
      resource.name,
      resource.category,
      resource.kind,
      resource.aliases,
      resource.order,
      resource.icon,
      nowIso,
      nowIso,
    );
  }
  for (const resource of SEED_RESOURCES) {
    for (const scope of resource.scopes) insertScope.run(resource.id, scope);
  }
  const updateResource = db.prepare(
    'UPDATE resources SET name = ?, aliases = ?, icon = ?, updated_at = ? WHERE id = ?',
  );
  const updateLootSnapshot = db.prepare(
    'UPDATE loot_entries SET resource_name_snapshot = ? WHERE resource_id = ?',
  );
  const updateBossLootSnapshot = db.prepare(
    'UPDATE boss_loot_entries SET resource_name_snapshot = ? WHERE resource_id = ?',
  );
  const iconByResource = new Map(
    SEED_RESOURCES.map((resource) => [resource.id, resource.icon]),
  );
  for (const [resourceId, display] of Object.entries(RESOURCE_RENAMES_V8)) {
    updateResource.run(
      display.name,
      display.aliases,
      iconByResource.get(resourceId) ?? null,
      nowIso,
      resourceId,
    );
    updateLootSnapshot.run(display.name, resourceId);
    updateBossLootSnapshot.run(display.name, resourceId);
  }
  for (const resourceId of [
    'prismatic-jewel-gem',
    'purple-jewel',
    'gray-jewel',
    'blue-jewel',
    'green-jewel',
    'red-jewel',
    'sol-erda-fragment',
  ]) {
    db.prepare(
      "DELETE FROM resource_scopes WHERE resource_id = ? AND activity = 'boss'",
    ).run(resourceId);
  }
  for (const resourceId of BOSS_COMMON_DROP_RESOURCE_IDS) {
    insertScope.run(resourceId, 'boss');
  }
  const records = db
    .prepare("SELECT id, boss_id, difficulty, drop_pool_json FROM boss_records")
    .all() as unknown as {
    id: string;
    boss_id: string;
    difficulty: string;
    drop_pool_json: string;
  }[];
  const lootRows = db.prepare(
    'SELECT DISTINCT resource_id FROM boss_loot_entries WHERE boss_record_id = ? ORDER BY id',
  );
  const updatePool = db.prepare(
    'UPDATE boss_records SET drop_pool_json = ? WHERE id = ?',
  );
  for (const record of records) {
    let existing: string[] = [];
    try {
      const parsed = JSON.parse(record.drop_pool_json || '[]') as unknown;
      if (Array.isArray(parsed)) {
        existing = parsed.filter((id): id is string => typeof id === 'string');
      }
    } catch {
      existing = [];
    }
    if (existing.length > 0) continue;
    const pool = bossDefaultDrops(record.boss_id, record.difficulty).map(
      (drop) => drop.resourceId,
    );
    for (const row of lootRows.all(record.id) as unknown as { resource_id: string }[]) {
      if (!pool.includes(row.resource_id)) pool.push(row.resource_id);
    }
    updatePool.run(JSON.stringify(pool), record.id);
  }
  setSetting(db, 'catalogVersion', '8');
}

/**
 * 物理删除两个已取消的道具，同时让旧掉落保留可读快照。
 * 只删除目录行和现有资源行；已确认局、掉落行、修正记录和统计历史不删除。
 */
export function purgeRemovedResources(db: DatabaseSync): void {
  const snapshot = db.prepare(
    `UPDATE loot_entries
     SET resource_name_snapshot = COALESCE(
           NULLIF(resource_name_snapshot, ''),
           (SELECT name FROM resources WHERE id = loot_entries.resource_id),
           resource_id
         )
     WHERE resource_name_snapshot IS NULL OR resource_name_snapshot = ''`,
  );
  snapshot.run();
  db.prepare(
    `UPDATE loot_entries
     SET variant_label_snapshot = (
       SELECT label FROM resource_variants WHERE id = loot_entries.variant_id
     )
     WHERE variant_label_snapshot IS NULL AND variant_id IS NOT NULL`,
  ).run();
  const placeholders = REMOVED_RESOURCE_IDS.map(() => '?').join(', ');
  db.prepare(`DELETE FROM inventory WHERE resource_id IN (${placeholders})`).run(
    ...REMOVED_RESOURCE_IDS,
  );
  db.prepare(`DELETE FROM resources WHERE id IN (${placeholders})`).run(
    ...REMOVED_RESOURCE_IDS,
  );
}

/** 爬塔楼层统一从 1 层开始；旧字段保留，历史结束层不变。 */
export function normalizeTowerFloorStarts(db: DatabaseSync): void {
  db.prepare(
    "UPDATE sessions SET floor_start = 1 WHERE activity = 'tower' AND floor_end IS NOT NULL AND floor_start IS NOT 1",
  ).run();
}
