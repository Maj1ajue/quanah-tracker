import { BOSS_DROP_RESOURCE_SEEDS } from './boss.ts';

export type ForgeType = 'star' | 'potential' | 'spark';
export type ForgeInstanceStatus = 'in_use' | 'backup' | 'retired';

export const FORGE_TYPES: { value: ForgeType; label: string; maxNodes: number }[] = [
  { value: 'star', label: '上星', maxNodes: 6 },
  { value: 'potential', label: '洗潜能', maxNodes: 6 },
  { value: 'spark', label: '上火花', maxNodes: 1 },
];

export const FORGE_INSTANCE_STATUS_LABELS: Record<ForgeInstanceStatus, string> = {
  in_use: '使用中',
  backup: '备用',
  retired: '已退役',
};

export function forgeTypeLabel(type: ForgeType): string {
  return FORGE_TYPES.find((item) => item.value === type)?.label ?? type;
}

export interface ForgeEquipmentView {
  id: string;
  name: string;
  costResourceId: 'qcoin' | 'mapae-fragment';
  isHologram: boolean;
  isCustom: boolean;
  isConsumable: boolean;
  archivedAt: string | null;
  image: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ForgeNodeInput {
  name: string;
  remaining: number;
}

export interface ForgeNodeView {
  name: string;
  remaining: number;
  intervalConsumed: number;
  cumulativeConsumed: number;
}

export interface ForgeRecordView {
  id: string;
  equipmentId: string;
  /** 普通装备绑定备件实例；全息装备不分备件，恒为 null。 */
  instanceId: string | null;
  instanceLabel: string;
  instanceStatus: ForgeInstanceStatus;
  instanceCurrentStar: number;
  instancePotentialTier: string;
  instanceArchived: boolean;
  equipmentName: string;
  equipmentImage: string | null;
  isHologram: boolean;
  resourceId: 'qcoin' | 'mapae-fragment';
  type: ForgeType;
  note: string;
  initialQuantity: number;
  totalConsumed: number;
  nodes: ForgeNodeView[];
  createdAt: string;
  updatedAt: string;
}

export interface ForgeRecordInput {
  equipmentId: string;
  /** 旧调用可以省略，由服务端绑定该类型的默认实例。 */
  instanceId?: string;
  type: ForgeType;
  nodes: ForgeNodeInput[];
  note?: string;
}

export interface ForgeInstanceView {
  id: string;
  typeId: string;
  label: string;
  seq: number;
  status: ForgeInstanceStatus;
  currentStar: number;
  potentialTier: string;
  note: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ForgeInstanceInput {
  typeId: string;
  label?: string;
  status?: ForgeInstanceStatus;
  currentStar?: number;
  potentialTier?: string;
  note?: string;
}

export interface ForgeInstanceUpdateInput {
  label?: string;
  status?: ForgeInstanceStatus;
  currentStar?: number;
  potentialTier?: string;
  note?: string;
}

export interface ForgeEquipmentInput {
  name: string;
  image?: string | null;
  isHologram?: boolean;
  costResourceId?: 'qcoin' | 'mapae-fragment';
}

export interface ForgeCurrencyTotals {
  recordCount: number;
  qcoin: number;
  mapae: number;
  total: number;
}

export interface ForgeEquipmentSummary extends ForgeCurrencyTotals {
  equipmentId: string;
  equipmentName: string;
  equipmentImage: string | null;
  isHologram: boolean;
  /** 全息装备统一汇总可能同时包含 Q币与马牌，此时为 mixed。 */
  resourceId: 'qcoin' | 'mapae-fragment' | 'mixed';
  star: number;
  potential: number;
  spark: number;
}

export interface ForgeTypeSummary extends ForgeCurrencyTotals {
  type: ForgeType;
}

export interface ForgeStatsResponse {
  equipment: ForgeEquipmentSummary[];
  types: ForgeTypeSummary[];
  global: ForgeCurrencyTotals;
  hologram: ForgeCurrencyTotals;
  records: ForgeRecordView[];
}

export interface ForgeStatsFilters {
  from?: string;
  to?: string;
  type?: ForgeType;
  hologramOnly?: boolean;
}

export interface ForgeEquipmentSeed {
  id: string;
  name: string;
  legacyName: string;
  sourceName: string | null;
  costResourceId: 'qcoin' | 'mapae-fragment';
  isHologram: boolean;
}

export const DEFAULT_GENERIC_EQUIPMENT_IDS: readonly string[] = [
  'generic-weapon',
  'generic-offhand',
  'generic-emblem',
];

const BOSS_DROP_ICON_SOURCES: Record<string, string> = {
  'magic-eyepatch': '蕴藏魔力的眼罩',
  'controlling-machine-mark': '失控机械标记',
  'complete-control': '完全掌控',
  'dreamy-belt': '梦幻腰带',
  'twilight-mark': '暮光祝福标记',
  'cursed-spellbook-box': '被诅咒的魔道书选择箱',
  'source-of-suffering': '痛苦根源',
  'daybreak-pendant': 'Daybreak Pendant',
  'huge-fear': 'Endless Terror（巨大的恐惧）',
  'estella-earrings': 'Estella Earrings',
  'commander-earring': '船长姿态耳环',
  'mitras-rage-box': '密特拉之愤怒选择箱',
  'dawn-guardian-angel-ring': '黎明之守护天使戒指',
  'genesis-badge': '[Hologram] Genesis Badge',
  'eternal-chaos-dark-box': '永恒混沌漆黑饰品箱',
  'quanah-eternal-armor-box': 'Quanah Eternal Armor Box（辉耀箱子：上四）',
  'advanced-quanah-eternal-armor-box': 'Advanced Quanah Eternal Armor Box（辉耀箱子：下三）',
};

function buildForgeEquipmentSeeds(): ForgeEquipmentSeed[] {
  const seeds: ForgeEquipmentSeed[] = [];
  const add = (
    legacyName: string,
    name: string,
    options: { costResourceId?: 'qcoin' | 'mapae-fragment'; isHologram?: boolean; sourceName?: string | null } = {},
  ) => {
    seeds.push({
      id: forgeSeedId(legacyName),
      name,
      legacyName,
      sourceName: options.sourceName === undefined ? legacyName : options.sourceName,
      costResourceId: options.costResourceId ?? 'qcoin',
      isHologram: options.isHologram ?? /\[hologram\]|全息/i.test(name),
    });
  };

  const nonForgeDropIds = new Set([
    'berserked',
    'chaotic-pitched-accessory-box',
    'giant-quanah-crystal-mass',
  ]);
  for (const resource of BOSS_DROP_RESOURCE_SEEDS) {
    if (nonForgeDropIds.has(resource.id)) continue;
    add(resource.name, resource.name, {
      sourceName: BOSS_DROP_ICON_SOURCES[resource.id] ?? resource.name,
    });
  }
  add('Quanah Eternal Armor Box（辉耀箱子：上四）', '辉耀箱子：上四');
  add('Advanced Quanah Eternal Armor Box（辉耀箱子：下三）', '辉耀箱子：下三');
  add('Princess Nos Floral Jewel', '诺斯的花卉宝石');
  add('Inspector', '监察官马牌（Inspector Mapae）', {
    costResourceId: 'mapae-fragment',
    sourceName: 'Inspectors Mapae',
  });
  seeds.push(
    {
      id: 'generic-weapon', name: '武器', legacyName: 'generic-weapon',
      sourceName: null, costResourceId: 'qcoin', isHologram: false,
    },
    {
      id: 'generic-offhand', name: '副手', legacyName: 'generic-offhand',
      sourceName: null, costResourceId: 'qcoin', isHologram: false,
    },
    {
      id: 'generic-emblem', name: '纹章', legacyName: 'generic-emblem',
      sourceName: null, costResourceId: 'qcoin', isHologram: false,
    },
  );

  const holograms: [string, string][] = [
    ['Berserked', '附有魔力的眼罩'],
    ['Commanding Force Earring', '船长姿态耳环'],
    ['Dreamy Belt', '梦幻腰带'],
    ['Endless Terror', '巨大的恐惧'],
    ['Genesis Badge', '创世的胸章'],
    ['Magic Eyepatch', '魔法眼罩'],
    ['Source of Suffering', '苦痛的根源'],
    ['Total Control', '完全掌控'],
  ];
  for (const [legacy, chinese] of holograms) {
    add(`[Hologram] ${legacy}`, `[全息] ${chinese}`, { isHologram: true });
  }

  const eternalClasses: Record<string, string> = {
    Knight: '骑士', Mage: '法师', Archer: '弓箭手', Thief: '飞侠', Pirate: '海盗',
  };
  const eternalPieces: Record<string, string> = {
    Armor: '铠甲', Cape: '披风', Gloves: '手套', Hat: '帽子', Helm: '头盔',
    Hood: '兜帽', Pants: '护腿', Robe: '长袍', Shoes: '鞋子', Shirt: '上衣',
    Coat: '大衣', Shoulder: '护肩', Bandana: '头巾',
  };
  const eternal: Record<string, string[]> = {
    Archer: ['Cape', 'Gloves', 'Hat', 'Hood', 'Pants', 'Shoes', 'Shoulder'],
    Knight: ['Armor', 'Cape', 'Gloves', 'Helm', 'Pants', 'Shoes', 'Shoulder'],
    Mage: ['Cape', 'Gloves', 'Hat', 'Pants', 'Robe', 'Shoes', 'Shoulder'],
    Pirate: ['Cape', 'Coat', 'Gloves', 'Hat', 'Pants', 'Shoes', 'Shoulder'],
    Thief: ['Bandana', 'Cape', 'Gloves', 'Pants', 'Shirt', 'Shoes', 'Shoulder'],
  };
  for (const [role, pieces] of Object.entries(eternal)) {
    for (const piece of pieces) {
      const pieceName =
        piece === 'Shoes' && role === 'Knight' ? '战靴' : eternalPieces[piece]!;
      add(`Eternal ${role} ${piece}`, `永恒${eternalClasses[role]}${pieceName}`);
    }
  }

  const arcaneClasses: Record<string, { name: string; suit: string }> = {
    Knight: { name: '战士', suit: '铠甲' },
    Mage: { name: '法师', suit: '长袍' },
    Archer: { name: '弓箭手', suit: '套服' },
    Pirate: { name: '海盗', suit: '套服' },
  };
  const arcane: Record<string, string[]> = {
    Archer: ['Cape', 'Gloves', 'Hat', 'Shoes', 'Shoulder', 'Suit'],
    Knight: ['Cape', 'Gloves', 'Hat', 'Shoes', 'Shoulder', 'Suit'],
    Mage: ['Cape', 'Gloves', 'Hat', 'Shoes', 'Shoulder', 'Suit'],
    Pirate: ['Cape', 'Gloves', 'Hat', 'Shoes', 'Shoulder', 'Suit'],
  };
  for (const [role, pieces] of Object.entries(arcane)) {
    for (const piece of pieces) {
      add(
        `Arcane Umbra ${role} ${piece}`,
        `神秘之影${arcaneClasses[role]!.name}${piece === 'Suit' ? arcaneClasses[role]!.suit : eternalPieces[piece]}`,
      );
    }
  }
  add('Arcane Umbra Bandit Suit', '神秘之影飞侠套服');
  for (const piece of ['Cape', 'Gloves', 'Hat', 'Shoes', 'Shoulder']) {
    add(`Arcane Umbra Thief ${piece}`, `神秘之影飞侠${eternalPieces[piece]}`);
  }
  const mitras: [string, string][] = [
    ['Warrior', '战士'], ['Bowman', '弓箭手'], ['Magician', '法师'],
    ['Thief', '飞侠'], ['Pirate', '海盗'],
  ];
  for (const [job, chinese] of mitras) {
    add(`Mitras Rage ${job}`, `密特拉之愤怒${chinese}`);
  }
  const libaes: [string, string][] = [
    ['Cape (Warrior)', '披风'],
    ['Gloves (Warrior)', '手套'],
    ['Hat (Warrior)', '帽子'],
    ['Pants (Warrior)', '护腿'],
    ['Shoes (Warrior)', '鞋子'],
    ['Shoulder Accessory (Warrior)', '护肩饰品'],
    ['Top (Warrior)', '上衣'],
  ];
  for (const [item, chinese] of libaes) {
    add(`Libaes Supercharged ${item}`, `利巴斯超载战士${chinese}`);
  }
  return seeds;
}

export const FORGE_EQUIPMENT_SEEDS: ForgeEquipmentSeed[] = buildForgeEquipmentSeeds();

export const FORGE_EQUIPMENT_MERGED_IDS: { fromId: string; toId: string }[] = [
  { fromId: forgeSeedId('Endless Terror'), toId: forgeSeedId('巨大的恐惧') },
  { fromId: forgeSeedId('Mapae'), toId: forgeSeedId('Inspector') },
];

export const FORGE_EQUIPMENT_REMOVED_IDS: readonly string[] = [
  forgeSeedId('Genesis Two-handed Sword'),
  forgeSeedId('Crystal Maple Leaf Emblem'),
  forgeSeedId('Libaes Supercharged Desperado'),
];

export function forgeSeedId(name: string): string {
  let hash = 2166136261;
  for (let index = 0; index < name.length; index += 1) {
    hash ^= name.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `builtin-${(hash >>> 0).toString(36)}`;
}

export function forgeCurrencyTotals(
  records: { resourceId: 'qcoin' | 'mapae-fragment'; totalConsumed: number }[],
): ForgeCurrencyTotals {
  const qcoin = records
    .filter((record) => record.resourceId === 'qcoin')
    .reduce((sum, record) => sum + record.totalConsumed, 0);
  const mapae = records
    .filter((record) => record.resourceId === 'mapae-fragment')
    .reduce((sum, record) => sum + record.totalConsumed, 0);
  return { recordCount: records.length, qcoin, mapae, total: qcoin + mapae };
}
