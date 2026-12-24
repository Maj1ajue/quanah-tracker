import { MAX_QUANTITY } from '../shared/domain.ts';
import type {
  CatalogResponse,
  LootEntryInput,
  ResourceView,
  SessionView,
} from '../shared/types.ts';
import { parseCountInput } from './utils.ts';

export type LootFormValues = Record<string, string>;

export function lootKey(resourceId: string, variantId?: string | null): string {
  return `${resourceId}|${variantId ?? ''}`;
}

export function formFromSession(session: SessionView): LootFormValues {
  const values: LootFormValues = {};
  for (const line of session.loot) {
    values[lootKey(line.resourceId, line.variantId)] = String(line.quantity);
  }
  return values;
}

export function resourcesForSession(
  session: SessionView,
  catalog: CatalogResponse,
): ResourceView[] {
  const recorded = new Set(session.loot.map((line) => line.resourceId));
  return catalog.resources
    .filter(
      (resource) =>
        recorded.has(resource.id) ||
        (resource.active && resource.scopes.includes(session.activity)),
    )
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function buildLootEntries(
  values: LootFormValues,
  resources: ResourceView[],
): { entries: LootEntryInput[] } | { error: string } {
  const entries: LootEntryInput[] = [];
  for (const resource of resources) {
    if (resource.variants.length > 0) {
      const raw = resource.variants.map(
        (variant) => values[lootKey(resource.id, variant.id)] ?? '',
      );
      if (raw.every((value) => value.trim() === '')) continue;
      for (let index = 0; index < resource.variants.length; index += 1) {
        const variant = resource.variants[index]!;
        const text = raw[index]!.trim();
        const quantity = text === '' ? 0 : parseCountInput(text);
        if (quantity === null) {
          return {
            error: `“${resource.name}”${variant.label}必须填写非负整数。`,
          };
        }
        if (quantity > MAX_QUANTITY) {
          return {
            error: `“${resource.name}”${variant.label}的数量过大。`,
          };
        }
        entries.push({
          resourceId: resource.id,
          variantId: variant.id,
          quantity,
        });
      }
    } else {
      const text = (values[lootKey(resource.id)] ?? '').trim();
      if (text === '') continue;
      const quantity = parseCountInput(text);
      if (quantity === null) {
        return { error: `“${resource.name}”必须填写非负整数。` };
      }
      if (quantity > MAX_QUANTITY) {
        return { error: `“${resource.name}”的数量过大。` };
      }
      entries.push({ resourceId: resource.id, quantity });
    }
  }
  return { entries };
}

export function formatQuantity(value: number): string {
  return value.toLocaleString('zh-CN');
}
