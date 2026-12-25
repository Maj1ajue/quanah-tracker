export const BOSS_DIFFICULTY_IDS = ['normal', 'hard', 'chaos', 'extreme'] as const;
export type BossDifficulty = (typeof BOSS_DIFFICULTY_IDS)[number];
export const BOSS_DIFFICULTY_LABELS: Record<BossDifficulty, string> = {
  normal: '普通',
  hard: '困难',
  chaos: '混沌',
  extreme: '极限',
};

export interface BossDropConfig {
  resourceId: string;
}

export interface BossDifficultyConfig {
  id: BossDifficulty;
  name: string;
  ticketResourceId: 'silver-ticket' | 'gold-ticket';
  ticketsPerClear: number;
  drops: BossDropConfig[];
}

export interface BossConfig {
  id: string;
  name: string;
  englishName: string;
  aliases: string;
  difficulties: BossDifficultyConfig[];
}

export const BOSS_CHAOTIC_BOX_RESOURCE_ID = 'chaotic-pitched-accessory-box' as const;
export const BOSS_GIANT_MASS_RESOURCE_ID = 'giant-quanah-crystal-mass' as const;
export const BOSS_GRINDSTONE_RESOURCE_ID = 'grindstone-of-life' as const;
export const BOSS_MAPAE_FRAGMENT_RESOURCE_ID = 'mapae-fragment' as const;
export const BOSS_QCOIN_VARIANT_ID = 'qcoin-10' as const;

/** 金票 BOSS 的通用掉落。索尔艾尔达碎片与六色宝石不再属于 BOSS 掉落池。 */
export const BOSS_COMMON_DROP_RESOURCE_IDS = [
  BOSS_GRINDSTONE_RESOURCE_ID,
  BOSS_MAPAE_FRAGMENT_RESOURCE_ID,
] as const;

/** 所有消耗 3 金票/次的 BOSS 难度共用这一套完整掉落池。 */
export const BOSS_GOLD3_DROP_RESOURCE_IDS = [
  'advanced-quanah-eternal-armor-box',
  'qcoin',
  BOSS_CHAOTIC_BOX_RESOURCE_ID,
  BOSS_GIANT_MASS_RESOURCE_ID,
  BOSS_GRINDSTONE_RESOURCE_ID,
  BOSS_MAPAE_FRAGMENT_RESOURCE_ID,
] as const;

/** 混沌漆黑饰品箱每次开启必须由玩家手动选择其中 1 项。 */
export const BOSS_CHAOTIC_BOX_CHOICES = [
  { resourceId: 'berserked', label: 'Berserked（狂暴）' },
  { resourceId: 'magic-eyepatch', label: 'Magic Eyepatch（蕴藏魔力的眼罩）' },
  { resourceId: 'dreamy-belt', label: 'Dreamy Belt（梦幻腰带）' },
  { resourceId: 'cursed-spellbook-box', label: "Will's Cursed Spellbook Selection Box（被诅咒的魔道书选择箱）" },
  { resourceId: 'huge-fear', label: 'Endless Terror（巨大的恐惧 / 无尽恐惧）' },
  { resourceId: 'commander-earring', label: 'Commanding Force Earring（支配之力耳环）' },
  { resourceId: 'source-of-suffering', label: 'Source of Suffering（痛苦根源）' },
] as const;

export const BOSS_CHAOTIC_BOX_CHOICE_IDS = BOSS_CHAOTIC_BOX_CHOICES.map(
  (item) => item.resourceId,
);
export const BOSS_GIANT_MASS_QCOIN_VALUE = 100;

function drops(...resourceIds: string[]): BossDropConfig[] {
  return resourceIds.map((resourceId) => ({ resourceId }));
}

const GOLD3_DROPS = drops(...BOSS_GOLD3_DROP_RESOURCE_IDS);
const GOLD_COMMON_DROPS = drops(...BOSS_COMMON_DROP_RESOURCE_IDS);

function goldDrops(...specificIds: string[]): BossDropConfig[] {
  return drops(...specificIds, 'qcoin', ...BOSS_COMMON_DROP_RESOURCE_IDS);
}

export const BOSSES: BossConfig[] = [
  {
    id: 'lotus', name: '斯乌', englishName: 'Lotus', aliases: 'Lotus 斯乌',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: drops('controlling-machine-mark', 'qcoin'),
      },
      {
        id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 2,
        drops: goldDrops('controlling-machine-mark', 'complete-control'),
      },
    ],
  },
  {
    id: 'damien', name: '戴米安', englishName: 'Damien', aliases: 'Damien 戴米安',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: drops('magic-eyepatch', 'qcoin'),
      },
    ],
  },
  {
    id: 'lucid', name: '露希妲', englishName: 'Lucid', aliases: 'Lucid 露希妲',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: drops('dreamy-belt', 'twilight-mark', 'eternal-chaos-dark-box', 'qcoin'),
      },
    ],
  },
  {
    id: 'will', name: '威尔', englishName: 'Will', aliases: 'Will 威尔',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: drops('twilight-mark', 'cursed-spellbook-box', 'qcoin'),
      },
    ],
  },
  {
    id: 'gloom', name: '至暗魔晶', englishName: 'Gloom', aliases: 'Gloom 格朗 大眼 至暗魔晶',
    difficulties: [
      {
        id: 'chaos', name: '混沌', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: drops('huge-fear', 'estella-earrings', 'qcoin'),
      },
    ],
  },
  {
    id: 'darknell', name: '敦凯尔', englishName: 'Darknell', aliases: 'Darknell 达克内尔 戴克内尔 顿凯尔 敦凯尔',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        // 敦凯尔·困难只有这 3 项：星耀耳环、船长姿态耳环、Q币 ×10。
        drops: drops('estella-earrings', 'commander-earring', 'qcoin'),
      },
    ],
  },
  {
    id: 'verus-hilla', name: '真·希拉', englishName: 'Verus Hilla', aliases: 'Verus Hilla 真希拉 真·希拉',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: drops('source-of-suffering', 'daybreak-pendant', 'qcoin'),
      },
    ],
  },
  {
    id: 'chosen-seren', name: '神选者塞伦', englishName: 'Chosen Seren', aliases: 'Chosen Seren 塞伦 神选者塞伦',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 1,
        drops: goldDrops('daybreak-pendant', 'mitras-rage-box'),
      },
      {
        id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 3,
        drops: GOLD3_DROPS,
      },
    ],
  },
  {
    id: 'kalos', name: '监视者卡尔洛斯', englishName: 'Kalos', aliases: 'Kalos 卡尔洛斯 监视者卡尔洛斯',
    difficulties: [
      {
        id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 3,
        drops: GOLD3_DROPS,
      },
    ],
  },
  {
    id: 'first-adversary', name: '最初的对抗者', englishName: 'First Adversary', aliases: 'First Adversary 最初的对抗者',
    difficulties: [
      {
        id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 3,
        drops: GOLD3_DROPS,
      },
    ],
  },
  {
    id: 'kaling', name: '卡琳', englishName: 'Kaling', aliases: 'Kaling 卡琳',
    difficulties: [
      { id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 3, drops: GOLD3_DROPS },
      { id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 3, drops: GOLD3_DROPS },
    ],
  },
  {
    id: 'malefic-star', name: '灿烂的凶星', englishName: 'Malefic Star', aliases: 'Malefic Star 灿烂的凶星 凶星 灾星',
    difficulties: [
      {
        id: 'normal', name: '普通', ticketResourceId: 'gold-ticket', ticketsPerClear: 1,
        drops: goldDrops('eternal-chaos-dark-box', 'quanah-eternal-armor-box'),
      },
      {
        id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 3,
        drops: GOLD3_DROPS,
      },
    ],
  },
  {
    id: 'limbo', name: '林波', englishName: 'Limbo', aliases: 'Limbo 林波',
    difficulties: [
      { id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 3, drops: GOLD3_DROPS },
    ],
  },
  {
    id: 'baldrix', name: '瓦尔德里克斯', englishName: 'Baldrix', aliases: 'Baldrix 瓦尔德里克斯',
    difficulties: [
      { id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 3, drops: GOLD3_DROPS },
    ],
  },
  {
    id: 'guardian-angel-slime', name: '守护天使绿水灵', englishName: 'Guardian Angel Slime', aliases: 'Guardian Angel Slime 绿水灵 守护天使绿水灵',
    difficulties: [
      {
        id: 'chaos', name: '混沌', ticketResourceId: 'silver-ticket', ticketsPerClear: 2,
        drops: drops('qcoin'),
      },
    ],
  },
  {
    id: 'black-mage', name: '黑魔法师', englishName: 'Black Mage', aliases: 'Black Mage 黑魔法师',
    difficulties: [
      {
        id: 'hard', name: '困难', ticketResourceId: 'gold-ticket', ticketsPerClear: 1,
        drops: goldDrops(),
      },
      {
        id: 'extreme', name: '极限', ticketResourceId: 'gold-ticket', ticketsPerClear: 2,
        drops: goldDrops(),
      },
    ],
  },
];

export const BOSS_EXCLUSIVE_DROP_RESOURCE_IDS = [
  'berserked',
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
  BOSS_CHAOTIC_BOX_RESOURCE_ID,
  BOSS_GIANT_MASS_RESOURCE_ID,
  'quanah-eternal-armor-box',
  'advanced-quanah-eternal-armor-box',
] as const;

/** 旧版 BOSS 默认列表里的两个道具：不再作为新录入选项，但旧记录修正仍可按原样保存。 */
export const BOSS_LEGACY_DROP_RESOURCE_IDS = [
  'sacred-symbol-selector-coupon',
  'arcane-symbol-selector-coupon',
] as const;

/** 可录入 BOSS 掉落的全部资源：BOSS 专属 + 金票通用 + Q币 ×10。 */
export const BOSS_DROP_RESOURCE_IDS = [
  ...BOSS_EXCLUSIVE_DROP_RESOURCE_IDS,
  ...BOSS_COMMON_DROP_RESOURCE_IDS,
  'qcoin',
] as const;

export const BOSS_COMMON_DROPS: BossDropConfig[] = [...GOLD_COMMON_DROPS];

export const BOSS_DROP_NOTES: Record<string, string> = {
  [BOSS_GRINDSTONE_RESOURCE_ID]:
    '不可交易。消耗研磨石和金币，对不可交易的 4 级特殊技能戒指进行洗练，有几率升至 5 级；成功率与金币消耗取决于使用的研磨石数量。适用：Ring of Restraint Level 4、Continuous Ring Level 4。',
  [BOSS_MAPAE_FRAGMENT_RESOURCE_ID]:
    'Mapae Fragment（马牌碎片）。不可交易；破损的 Mapae 碎片，可用于强化 / 制作更强的 Mapae。',
  [BOSS_CHAOTIC_BOX_RESOURCE_ID]:
    '不可交易。不是系统随机自动分配，而是玩家根据实际获得的物品手动自选；每记录 1 次，从 7 项中选择 1 件，使对应物品数量 +1。',
  [BOSS_GIANT_MASS_RESOURCE_ID]:
    '不可交易。使用后可获得 Quanah Crystal ×100；确认结算时按 Q币 ×100 入账。',
};

export function isBossCommonDropResource(resourceId: string): boolean {
  return (BOSS_COMMON_DROP_RESOURCE_IDS as readonly string[]).includes(resourceId);
}

/** 某 BOSS 难度默认带出的完整掉落池（按配置顺序）。 */
export function bossDefaultDrops(
  bossId: string,
  difficulty: string,
): BossDropConfig[] {
  const found = findBossDifficulty(bossId, difficulty);
  return found ? found.difficulty.drops.map((drop) => ({ ...drop })) : [];
}

export interface BossDropResourceSeed {
  id: string;
  name: string;
  aliases: string;
}

export const BOSS_DROP_RESOURCE_SEEDS: BossDropResourceSeed[] = [
  { id: 'berserked', name: '狂暴', aliases: 'Berserked 狂暴' },
  { id: 'magic-eyepatch', name: '蕴藏魔力的眼罩', aliases: 'Magic Eyepatch 附有魔力的眼罩 魔法眼罩 1022278' },
  { id: 'controlling-machine-mark', name: '失控机械标记', aliases: '1012632' },
  { id: 'complete-control', name: '完全掌控', aliases: '1672095' },
  { id: 'dreamy-belt', name: '梦幻腰带', aliases: 'Dreamy Belt 1132308' },
  { id: 'twilight-mark', name: '暮光祝福标记', aliases: '暮光印记 Twilight Mark 1012757' },
  { id: 'cursed-spellbook-box', name: '被诅咒的魔道书选择箱', aliases: "Will's Cursed Spellbook Selection Box 受诅咒的魔导书选择箱 2633926" },
  { id: 'source-of-suffering', name: '痛苦根源', aliases: '苦痛的根源 Source of Suffering 1122430' },
  { id: 'daybreak-pendant', name: '破晓坠饰', aliases: 'Daybreak Pendant 拂晓吊坠 1122443' },
  { id: 'huge-fear', name: '巨大的恐惧', aliases: 'Endless Terror 无尽恐惧 1113306' },
  { id: 'estella-earrings', name: '星耀耳环', aliases: 'Estella Earrings 艾斯泰拉耳环 1032330' },
  { id: 'commander-earring', name: '船长姿态耳环', aliases: 'Commanding Force Earring 支配之力耳环 1032316' },
  { id: 'mitras-rage-box', name: '密特拉之愤怒选择箱', aliases: '2633927' },
  { id: 'dawn-guardian-angel-ring', name: '黎明守护者天使戒指', aliases: '黎明之守护天使戒指 Dawn Guardian Angel Ring 1113316' },
  { id: 'genesis-badge', name: '创世的胸章', aliases: 'Genesis Badge 1182285' },
  { id: 'eternal-chaos-dark-box', name: '永恒混沌漆黑饰品箱', aliases: '混沌漆黑饰品箱' },
  { id: BOSS_CHAOTIC_BOX_RESOURCE_ID, name: '混沌漆黑饰品箱', aliases: 'Chaotic Pitched Accessory Box 混沌漆黑饰品箱 自选箱' },
  { id: BOSS_GIANT_MASS_RESOURCE_ID, name: '巨型奎纳水晶块', aliases: 'Giant Quanah Crystal Mass Quanah Crystal ×100 奎纳水晶块' },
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

export interface BossDropLineInput {
  resourceId: string;
  variantId?: string | null;
  quantity: number;
  /** 旧版掉率口径字段：仍可随旧调用提交，但服务端不再保存或计算。 */
  dropClears?: number | null;
  manualBaseRateBp?: number | null;
}

export interface BossChaoticBoxChoice {
  resourceId: string;
  quantity: number;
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
  /** 本条记录实际展示的掉落池；可增删条目，未传时使用当前 BOSS/难度默认池。 */
  dropPool?: string[];
  /** 混沌漆黑饰品箱本次开出的自选结果，数量合计须等于记录箱数。 */
  chaoticBoxChoices?: BossChaoticBoxChoice[];
  dismantleTotalSingleQcoin?: number | null;
}

export interface BossDropLineView {
  resourceId: string;
  variantId: string | null;
  resourceName: string;
  variantLabel: string | null;
  quantity: number;
  normalizedQuantity: number;
  faceValue: number | null;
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
  dismantleTotalSingleQcoin: number | null;
  dismantledQcoin: number | null;
  loot: BossDropLineView[];
  dropPool: string[];
  chaoticBoxChoices: BossChaoticBoxChoice[];
}

export interface BossDropStat {
  resourceId: string;
  resourceName: string;
  quantity: number;
  /** 该 BOSS+难度已确认记录的实际通过次数（不是有记录该物品的局数）。 */
  clears: number;
  /** 实际掉落总数 ÷ 实际通过次数；通过次数为 0 时为 null。 */
  avgPerClear: number | null;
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
}
