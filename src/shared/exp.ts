import { GMS_LEVEL_EXP_REQUIRED } from './gmsExpTable.ts';

export interface ExpTableEntry {
  level: number;
  expRequired: number;
}

export function buildDefaultExpTable(): ExpTableEntry[] {
  return GMS_LEVEL_EXP_REQUIRED.map((expRequired, index) => ({
    level: index + 1,
    expRequired,
  }));
}

export const DEFAULT_EXP_TABLE: ExpTableEntry[] = buildDefaultExpTable();

export interface ExpProgress {
  required: number | null;
  percent: number | null;
  remaining: number | null;
  reached: boolean;
  nextLevelAvailable: boolean;
  covered: boolean;
  maxLevel: boolean;
}

export function expProgressFor(
  level: number,
  expInLevel: number | null,
  table: ExpTableEntry[],
): ExpProgress {
  const requirements = new Map(
    table.map((entry) => [entry.level, entry.expRequired]),
  );
  const covered = requirements.has(level);
  const rawRequired = requirements.get(level);
  const maxLevel = covered && rawRequired === 0;
  const required = rawRequired !== undefined && rawRequired > 0 ? rawRequired : null;
  if (required === null) {
    return {
      required: null,
      percent: null,
      remaining: null,
      reached: false,
      nextLevelAvailable: covered && !maxLevel && requirements.has(level + 1),
      covered,
      maxLevel,
    };
  }
  const amount = expInLevel ?? 0;
  return {
    required,
    percent: (amount / required) * 100,
    remaining: Math.max(0, required - amount),
    reached: amount >= required,
    nextLevelAvailable: requirements.has(level + 1),
    covered: true,
    maxLevel: false,
  };
}

export interface ExpCarryResult {
  level: number;
  expInLevel: number;
  moved: boolean;
  nextLevelMissing: boolean;
}

/**
 * 仅在当前级与下一级都在经验表中时自动进位，避免在未覆盖区间猜测所需经验。
 */
export function carryExpLevel(
  currentLevel: number,
  expInLevel: number,
  table: ExpTableEntry[],
): ExpCarryResult {
  const requirements = new Map(
    table.map((entry) => [entry.level, entry.expRequired]),
  );
  let level = currentLevel;
  let exp = expInLevel;
  let moved = false;
  let nextLevelMissing = false;
  while (true) {
    const required = requirements.get(level);
    if (required === undefined || required <= 0 || exp < required) break;
    if (!requirements.has(level + 1)) {
      nextLevelMissing = true;
      break;
    }
    exp -= required;
    level += 1;
    moved = true;
  }
  return { level, expInLevel: exp, moved, nextLevelMissing };
}
