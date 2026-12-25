export const SOL_ERDA_START_DRAFT_KEY = 'quanah-craze:sol-erda-start-draft';

export interface SolErdaStartDraft {
  quantity: number;
  savedAt: string;
}

/** 刷怪开始前可先把索尔艾尔达碎片数量记在本机浏览器，结束时用来回填“开始前数量”。 */
export function readSolErdaStartDraft(): SolErdaStartDraft | null {
  try {
    const raw = localStorage.getItem(SOL_ERDA_START_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SolErdaStartDraft> | null;
    if (
      !parsed ||
      typeof parsed.quantity !== 'number' ||
      !Number.isSafeInteger(parsed.quantity) ||
      parsed.quantity < 0 ||
      typeof parsed.savedAt !== 'string'
    ) {
      return null;
    }
    return { quantity: parsed.quantity, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function writeSolErdaStartDraft(quantity: number, now = new Date().toISOString()): SolErdaStartDraft {
  const draft = { quantity, savedAt: now };
  try {
    localStorage.setItem(SOL_ERDA_START_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // 本地存储不可用时仍可由玩家在结束后手动填写开始前数量。
  }
  window.dispatchEvent(new Event('quanah-craze:sol-erda-draft-change'));
  return draft;
}

export function clearSolErdaStartDraft(): void {
  try {
    localStorage.removeItem(SOL_ERDA_START_DRAFT_KEY);
  } catch {
    // 忽略。
  }
  window.dispatchEvent(new Event('quanah-craze:sol-erda-draft-change'));
}
