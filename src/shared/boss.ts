export type BossDifficulty = 'hard' | 'chaos' | 'extreme';
export type BossRateMode = 'at_least_one' | 'expected_quantity';

export const BOSS_DIFFICULTY_LABELS: Record<BossDifficulty, string> = {
  hard: '困难',
  chaos: '混沌',
  extreme: '极限',
};

export interface BossDropRateConfig {
  resourceId: string;
  baseRateBp: number | null;
}

export interface BossDifficultyConfig {
  id: BossDifficulty;
  name: string;
  ticketResourceId: 'silver-ticket' | 'gold-ticket';
  ticketsPerClear: number;
  drops: BossDropRateConfig[];
}

export interface BossConfig {
  id: string;
  name: string;
  englishName: string;
  aliases: string;
  difficulties: BossDifficultyConfig[];
}

const commonTwilight: BossDropRateConfig = {
  resourceId: 'twilight-mark',
  baseRateBp: 2000,
};

export const BOSSES: BossConfig[] = [
  {
    id: 'lotus', name: '斯乌', englishName: 'Lotus', aliases: 'Lotus 斯乌',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: [
          { resourceId: 'controlling-machine-mark', baseRateBp: 50 },
        ],
      },
      {
        id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 2,
        drops: [
          { resourceId: 'controlling-machine-mark', baseRateBp: 500 },
          { resourceId: 'complete-control', baseRateBp: 100 },
        ],
      },
    ],
  },
  {
    id: 'damien', name: '戴米安', englishName: 'Damien', aliases: 'Damien 戴米安',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: [{ resourceId: 'magic-eyepatch', baseRateBp: 800 }],
      },
    ],
  },
  {
    id: 'lucid', name: '露希妲', englishName: 'Lucid', aliases: 'Lucid 露希妲',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: [
          { resourceId: 'dreamy-belt', baseRateBp: 10 },
          commonTwilight,
          { resourceId: 'eternal-chaos-dark-box', baseRateBp: null },
        ],
      },
    ],
  },
  {
    id: 'will', name: '威尔', englishName: 'Will', aliases: 'Will 威尔',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: [
          { resourceId: 'twilight-mark', baseRateBp: 2500 },
          { resourceId: 'cursed-spellbook-box', baseRateBp: 300 },
        ],
      },
    ],
  },
  {
    id: 'gloom', name: '至暗魔晶', englishName: 'Gloom', aliases: 'Gloom 格朗 大眼 至暗魔晶',
    difficulties: [
      {
        id: 'chaos', name: '混沌', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: [
          { resourceId: 'huge-fear', baseRateBp: 200 },
          { resourceId: 'estella-earrings', baseRateBp: 2500 },
        ],
      },
    ],
  },
  {
    id: 'darknell', name: '敦凯尔', englishName: 'Darknell', aliases: 'Darknell 达克内尔 戴克内尔 顿凯尔 敦凯尔',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: [
          { resourceId: 'estella-earrings', baseRateBp: 2000 },
          { resourceId: 'commander-earring', baseRateBp: 500 },
        ],
      },
    ],
  },
  {
    id: 'verus-hilla', name: '真·希拉', englishName: 'Verus Hilla', aliases: 'Verus Hilla 真希拉 真·希拉',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: [
          { resourceId: 'source-of-suffering', baseRateBp: 500 },
          { resourceId: 'daybreak-pendant', baseRateBp: 2000 },
        ],
      },
    ],
  },
  {
    id: 'chosen-seren', name: '神选者塞伦', englishName: 'Chosen Seren', aliases: 'Chosen Seren 塞伦 神选者塞伦',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 1,
        drops: [
          { resourceId: 'daybreak-pendant', baseRateBp: 800 },
          { resourceId: 'mitras-rage-box', baseRateBp: 150 },
        ],
      },
      {
        id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 3,
        drops: [
          { resourceId: 'daybreak-pendant', baseRateBp: 2000 },
          { resourceId: 'mitras-rage-box', baseRateBp: 300 },
        ],
      },
    ],
  },
  {
    id: 'kalos', name: '监视者卡尔洛斯', englishName: 'Kalos', aliases: 'Kalos 卡尔洛斯 监视者卡尔洛斯',
    difficulties: [
      {
        id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 3,
        drops: [{ resourceId: 'advanced-quanah-eternal-armor-box', baseRateBp: null }],
      },
    ],
  },
  {
    id: 'first-adversary', name: '最初的对抗者', englishName: 'First Adversary', aliases: 'First Adversary 最初的对抗者',
    difficulties: [
      {
        id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 3,
        drops: [{ resourceId: 'advanced-quanah-eternal-armor-box', baseRateBp: null }],
      },
    ],
  },
  {
    id: 'kaling', name: '卡琳', englishName: 'Kaling', aliases: 'Kaling 卡琳',
    difficulties: [
      { id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 3, drops: [] },
      { id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 3, drops: [] },
    ],
  },
  {
    id: 'malefic-star', name: '灿烂的凶星', englishName: 'Malefic Star', aliases: 'Malefic Star 灿烂的凶星 灾星',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 3,
        drops: [
          { resourceId: 'eternal-chaos-dark-box', baseRateBp: null },
          { resourceId: 'quanah-eternal-armor-box', baseRateBp: null },
        ],
      },
    ],
  },
  {
    id: 'limbo', name: '林波', englishName: 'Limbo', aliases: 'Limbo 林波',
    difficulties: [
      { id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 3, drops: [] },
    ],
  },
  {
    id: 'baldrix', name: '瓦尔德里克斯', englishName: 'Baldrix', aliases: 'Baldrix 瓦尔德里克斯',
    difficulties: [
      { id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 3, drops: [] },
    ],
  },
  {
    id: 'guardian-angel-slime', name: '守护天使绿水灵', englishName: 'Guardian Angel Slime', aliases: 'Guardian Angel Slime 绿水灵 守护天使绿水灵',
    difficulties: [
      {
        id: 'chaos', name: '混沌', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: [],
      },
    ],
  },
  {
    id: 'black-mage', name: '黑魔法师', englishName: 'Black Mage', aliases: 'Black Mage 黑魔法师',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 1,
        drops: [],
      },
      {
        id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 2,
        drops: [],
      },
    ],
  },
];

export const BOSS_EXCLUSIVE_DROP_RESOURCE_IDS = [
  'magic-eyepatch',
  'controlling-machine-mark',
  'complete-control',
  'dreamy-belt',
  'twilight-mark',
  'cursed-spellbook-box',
  'source-of-suffering',
  'daybreak-pendant',
  'huge-fear',
  'estella-earrings',
  'commander-earring',
  'mitras-rage-box',
  'dawn-guardian-angel-ring',
  'genesis-badge',
  'eternal-chaos-dark-box',
  'quanah-eternal-armor-box',
  'advanced-quanah-eternal-armor-box',
] as const;

export const BOSS_COMMON_DROP_RESOURCE_IDS = [
  'prismatic-jewel-gem',
  'purple-jewel',
  'gray-jewel',
  'blue-jewel',
  'green-jewel',
  'red-jewel',
  'sacred-symbol-selector-coupon',
  'arcane-symbol-selector-coupon',
  'sol-erda-fragment',
] as const;

/** 可录入 BOSS 掉落的全部资源：BOSS 专属 + 全 BOSS 通用。 */
export const BOSS_DROP_RESOURCE_IDS = [
  ...BOSS_EXCLUSIVE_DROP_RESOURCE_IDS,
  ...BOSS_COMMON_DROP_RESOURCE_IDS,
] as const;

export const BOSS_COMMON_DROPS: BossDropRateConfig[] =
  BOSS_COMMON_DROP_RESOURCE_IDS.map((resourceId) => ({
    resourceId,
    baseRateBp: null,
  }));

export function isBossCommonDropResource(resourceId: string): boolean {
  return (BOSS_COMMON_DROP_RESOURCE_IDS as readonly string[]).includes(resourceId);
}

/** 某 BOSS 难度默认带出的全部掉落：专属预设在前，通用掉落始终追加。 */
export function bossDefaultDrops(
  bossId: string,
  difficulty: string,
): BossDropRateConfig[] {
  const found = findBossDifficulty(bossId, difficulty);
  if (!found) return [];
  const seen = new Set(found.difficulty.drops.map((drop) => drop.resourceId));
  return [
    ...found.difficulty.drops,
    ...BOSS_COMMON_DROPS.filter((drop) => !seen.has(drop.resourceId)),
  ];
}

export interface BossDropResourceSeed {
  id: string;
  name: string;
  aliases: string;
}

export const BOSS_DROP_RESOURCE_SEEDS: BossDropResourceSeed[] = [
  { id: 'magic-eyepatch', name: '蕴藏魔力的眼罩', aliases: '附有魔力的眼罩 Magic Eyepatch 1022278' },
  { id: 'controlling-machine-mark', name: '失控机械标记', aliases: '1012632' },
  { id: 'complete-control', name: '完全掌控', aliases: '1672095' },
  { id: 'dreamy-belt', name: '梦幻腰带', aliases: '1132308' },
  { id: 'twilight-mark', name: '暮光祝福标记', aliases: '暮光印记 Twilight Mark 1012757' },
  { id: 'cursed-spellbook-box', name: '被诅咒的魔道书选择箱', aliases: '受诅咒的魔导书选择箱 2633926' },
  { id: 'source-of-suffering', name: '痛苦根源', aliases: '苦痛的根源 Source of Suffering 1122430' },
  { id: 'daybreak-pendant', name: '破晓坠饰', aliases: 'Daybreak Pendant 拂晓吊坠 1122443' },
  { id: 'huge-fear', name: '巨大的恐惧', aliases: '1113306' },
  { id: 'estella-earrings', name: '星耀耳环', aliases: 'Estella Earrings 艾斯泰拉耳环 1032330' },
  { id: 'commander-earring', name: '船长姿态耳环', aliases: '指挥官力量耳环 Commanding Force Earring 1032316' },
  { id: 'mitras-rage-box', name: '密特拉之愤怒选择箱', aliases: '2633927' },
  { id: 'dawn-guardian-angel-ring', name: '黎明守护者天使戒指', aliases: '黎明之守护天使戒指 Dawn Guardian Angel Ring 1113316' },
  { id: 'genesis-badge', name: '创世的胸章', aliases: 'Genesis Badge 1182285' },
  { id: 'eternal-chaos-dark-box', name: '永恒混沌漆黑饰品箱', aliases: '混沌漆黑饰品箱' },
];

export function findBoss(id: string): BossConfig | undefined {
  return BOSSES.find((boss) => boss.id === id);
}

export function findBossDifficulty(
  bossId: string,
  difficulty: string,
): { boss: BossConfig; difficulty: BossDifficultyConfig } | undefined {
  const boss = findBoss(bossId);
  const found = boss?.difficulties.find((item) => item.id === difficulty);
  return boss && found ? { boss, difficulty: found } : undefined;
}

export function presetDropRateBp(
  bossId: string,
  difficulty: string,
  resourceId: string,
): number | null {
  const found = findBossDifficulty(bossId, difficulty);
  if (!found) return null;
  return (
    found.difficulty.drops.find((drop) => drop.resourceId === resourceId)
      ?.baseRateBp ?? null
  );
}

export function actualPresetRateBp(baseRateBp: number, dropRateBp: number | null): number {
  const bonus = dropRateBp ?? 0;
  return Math.min(10_000, Math.round((baseRateBp * (10_000 + bonus)) / 10_000));
}

export interface BossDropLineInput {
  resourceId: string;
  variantId?: string | null;
  quantity: number;
  dropClears?: number | null;
  manualBaseRateBp?: number | null;
}

export interface BossRecordInput {
  bossId: string;
  difficulty: BossDifficulty;
  clears: number;
  ticketsUsed?: number | null;
  actualSeconds?: number | null;
  loadoutSlot?: number | null;
  note?: string;
  entries: BossDropLineInput[];
}

export interface BossDropLineView {
  resourceId: string;
  variantId: string | null;
  resourceName: string;
  variantLabel: string | null;
  quantity: number;
  normalizedQuantity: number;
  faceValue: number | null;
  dropClears: number | null;
  resolvedDropClears: number;
  dropClearsFallback: boolean;
  manualBaseRateBp: number | null;
  baseRateBp: number | null;
  baseRateSource: 'preset' | 'manual' | 'unknown';
}

export interface BossRecordView {
  id: string;
  bossId: string;
  bossName: string;
  bossEnglishName: string;
  difficulty: BossDifficulty;
  difficultyName: string;
  clears: number;
  ticketResourceId: 'silver-ticket' | 'gold-ticket';
  ticketPerClear: number;
  ticketsDefault: number;
  ticketsUsed: number;
  ticketsManual: boolean;
  actualMs: number | null;
  loadout: {
    slot: number | null;
    name: string;
    note: string;
    panelValue: number | null;
    dropRateBp: number | null;
  } | null;
  note: string;
  status: 'pending' | 'completed' | 'void';
  inventoryApplied: boolean;
  createdAt: string;
  updatedAt: string;
  finalizedAt: string | null;
  voidReason: string | null;
  voidedAt: string | null;
  loot: BossDropLineView[];
}

export interface BossDropStat {
  resourceId: string;
  resourceName: string;
  quantity: number;
  recordedClears: number;
  totalClears: number;
  actualAtLeastOneRate: number | null;
  actualExpectedQuantity: number | null;
  actualAtLeastOneFallback: boolean;
  presetAtLeastOneRate: number | null;
  presetExpectedQuantity: number | null;
  presetQuotedRateBp: number | null;
}

export interface BossStatsBucket {
  key: string;
  bossId: string;
  bossName: string;
  difficulty: BossDifficulty | null;
  difficultyName: string | null;
  recordCount: number;
  clears: number;
  silverTickets: number;
  goldTickets: number;
  ticketsTotal: number;
  totalQuantity: number;
  avgTicketsPerClear: number | null;
  avgQuantityPerClear: number | null;
  drops: BossDropStat[];
}

export interface BossStatsResponse {
  rateMode: BossRateMode;
  generatedAt: string;
  difficultyGroups: BossStatsBucket[];
  bossGroups: BossStatsBucket[];
  global: BossStatsBucket;
}

export interface BossStatsFilters {
  bossId?: string;
  difficulty?: BossDifficulty;
  from?: string;
  to?: string;
  rateMode?: BossRateMode;
}
