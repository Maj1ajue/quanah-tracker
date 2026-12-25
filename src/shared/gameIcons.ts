import { FORGE_EQUIPMENT_SEEDS } from './forge.ts';

/**
 * 图标目录已经复制进 public/item-icons，运行时只引用工程内相对静态路径；
 * 不读取开发机的图片源目录，也不依赖机器绝对路径。
 */
export const BOSS_ICON_PLAN: {
  resourceId: string;
  sourceName: string;
  file: string | null;
}[] = [
  { resourceId: 'magic-eyepatch', sourceName: '蕴藏魔力的眼罩', file: 'boss/magic-eyepatch.png' },
  { resourceId: 'controlling-machine-mark', sourceName: '失控机械标记', file: 'boss/controlling-machine-mark.png' },
  { resourceId: 'complete-control', sourceName: '完全掌控', file: 'boss/complete-control.png' },
  { resourceId: 'dreamy-belt', sourceName: '梦幻腰带', file: 'boss/dreamy-belt.png' },
  { resourceId: 'twilight-mark', sourceName: '暮光祝福标记', file: 'boss/twilight-mark.png' },
  { resourceId: 'cursed-spellbook-box', sourceName: '被诅咒的魔道书选择箱', file: 'boss/cursed-spellbook-box.png' },
  { resourceId: 'source-of-suffering', sourceName: '痛苦根源', file: 'boss/source-of-suffering.png' },
  { resourceId: 'daybreak-pendant', sourceName: 'Daybreak Pendant', file: 'boss/daybreak-pendant.png' },
  { resourceId: 'huge-fear', sourceName: 'Endless Terror（巨大的恐惧）', file: 'endless-terror.png' },
  { resourceId: 'estella-earrings', sourceName: 'Estella Earrings', file: 'boss/estella-earrings.png' },
  { resourceId: 'commander-earring', sourceName: '船长姿态耳环', file: 'boss/commander-earring.png' },
  { resourceId: 'mitras-rage-box', sourceName: '密特拉之愤怒选择箱', file: 'boss/mitras-rage-box.png' },
  { resourceId: 'dawn-guardian-angel-ring', sourceName: '黎明之守护天使戒指', file: 'boss/dawn-guardian-angel-ring.png' },
  // 仅有全息版图标可用，和装备池的 [Hologram] Genesis Badge 使用同一图标文件。
  { resourceId: 'genesis-badge', sourceName: '[Hologram] Genesis Badge', file: 'boss/genesis-badge.png' },
  { resourceId: 'eternal-chaos-dark-box', sourceName: '永恒混沌漆黑饰品箱', file: 'boss/eternal-chaos-dark-box.png' },
  { resourceId: 'chaotic-pitched-accessory-box', sourceName: '混沌漆黑饰品箱', file: 'boss/chaotic-pitched-accessory-box.png' },
  { resourceId: 'giant-quanah-crystal-mass', sourceName: '巨型奎纳水晶块', file: 'qcoin-100.png' },
  { resourceId: 'berserked', sourceName: 'Berserked', file: 'boss/berserked.png' },
  { resourceId: 'quanah-eternal-armor-box', sourceName: 'Quanah Eternal Armor Box（辉耀箱子：上四）', file: 'boss/quanah-eternal-armor-box.png' },
  { resourceId: 'advanced-quanah-eternal-armor-box', sourceName: 'Advanced Quanah Eternal Armor Box（辉耀箱子：下三）', file: 'boss/advanced-quanah-eternal-armor-box.png' },
];

export const BOSS_RESOURCE_ICON_FILES = new Map(
  BOSS_ICON_PLAN.map((item) => [item.resourceId, item.file]),
);

export const MISSING_BOSS_ICON_RESOURCES: string[] = [];

export const FORGE_ICON_MISSING_NAMES: string[] = [];

export const FORGE_ICON_PLAN = FORGE_EQUIPMENT_SEEDS.filter(
  (item) => item.sourceName !== null,
).map((item) => ({
  equipmentId: item.id,
  equipmentName: item.name,
  sourceName: item.sourceName!,
  file:
    item.name === '巨大的恐惧'
      ? 'endless-terror.png'
      : item.name === '[全息] 巨大的恐惧'
        ? 'hologram-endless-terror.png'
        : `forge/${item.id}.png`,
}));

const forgeIconFileByName = new Map(
  FORGE_ICON_PLAN.map((item) => [item.equipmentName, item.file]),
);

export function forgeEquipmentImageUrl(name: string): string | null {
  const file = forgeIconFileByName.get(name);
  return file ? `/item-icons/${file}` : null;
}
