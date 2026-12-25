import type {
  InventoryConsumptionAction,
  InventoryConsumptionNote,
} from './types.ts';
import { BOSS_GIANT_MASS_RESOURCE_ID } from './boss.ts';

/** 已有独立消耗台账，或按既有强化/分解口径处理，不走普通使用/丢失流水。 */
export const MANUAL_CONSUMPTION_EXCLUDED_IDS = [
  'qcoin',
  'gold-ticket',
  'silver-ticket',
  'mesos',
  'mapae-fragment',
] as const;

const excluded = new Set<string>(MANUAL_CONSUMPTION_EXCLUDED_IDS);

export const ALLOTMENT_CARD_RESOURCE_ID = 'allotment-card';
export const ALLOTMENT_CARD_GOLD_PER_CARD = 2_500_000;

export function isAllotmentCard(resourceId: string): boolean {
  return resourceId === ALLOTMENT_CARD_RESOURCE_ID;
}

/** 所有箱子类（名称含“箱”，如“辉耀箱子”“饰品箱”“选择箱”）优先按“使用”处理。 */
export function isBoxResourceName(name: string): boolean {
  return /箱/.test(name);
}

/**
 * 手动消耗按钮的动作：
 * - 箱子类（名称含“箱子/宝箱”）→ 使用（如辉耀箱子、漆黑饰品箱、魔道书选择箱、密特拉选择箱）；
 * - 分配卡等消耗品/卡片 → 使用；
 * - 装备/饰品/BOSS 掉落装备 → 丢失（取代旧版“破碎”按钮）；
 * - 金票、银票、金币、马牌、Q币 → 不显示普通使用/丢失按钮（服务端也会拒绝）。
 */
export function manualConsumptionAction(resource: {
  id: string;
  name: string;
  category: string;
}): 'use' | 'lost' | null {
  if (excluded.has(resource.id)) return null;
  if (isBoxResourceName(resource.name)) return 'use';
  if (resource.id === BOSS_GIANT_MASS_RESOURCE_ID) return 'use';
  if (resource.category === 'equipment' || resource.category === 'boss-drop') {
    return 'lost';
  }
  return 'use';
}

export function consumptionNote(
  action: InventoryConsumptionAction,
  resourceId?: string,
): InventoryConsumptionNote {
  if (action === 'break') return '手动破碎';
  if (action === 'lost') return '手动丢失';
  return resourceId && isAllotmentCard(resourceId)
    ? '使用分配卡换取金币'
    : '手动使用';
}
