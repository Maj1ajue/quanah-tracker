export const APPRECIATION_FLOAT_STORAGE_KEY = 'quanah-craze.appreciation-float';
export const APPRECIATION_FLOAT_CHANGE_EVENT = 'quanah-craze:appreciation-float-change';
export const APPRECIATION_POSTER_SRC = '/item-icons/about/sponsor-code.png';

export interface AppreciationFloatPreferences {
  visible: boolean;
  x: number | null;
  y: number | null;
}

export const DEFAULT_APPRECIATION_FLOAT_PREFERENCES: AppreciationFloatPreferences = {
  visible: true,
  x: null,
  y: null,
};

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function readAppreciationFloatPreferences(): AppreciationFloatPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_APPRECIATION_FLOAT_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(APPRECIATION_FLOAT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPRECIATION_FLOAT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<AppreciationFloatPreferences> | null;
    return {
      visible: parsed?.visible !== false,
      x: finiteOrNull(parsed?.x),
      y: finiteOrNull(parsed?.y),
    };
  } catch {
    return { ...DEFAULT_APPRECIATION_FLOAT_PREFERENCES };
  }
}

export function writeAppreciationFloatPreferences(
  preferences: AppreciationFloatPreferences,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(APPRECIATION_FLOAT_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // 本地存储不可用时仅保留本次页面内存状态。
  }
  window.dispatchEvent(new Event(APPRECIATION_FLOAT_CHANGE_EVENT));
}

export function setAppreciationFloatVisible(visible: boolean): void {
  writeAppreciationFloatPreferences({
    ...readAppreciationFloatPreferences(),
    visible,
  });
}

export function subscribeAppreciationFloatPreferences(
  listener: (preferences: AppreciationFloatPreferences) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onChange = () => listener(readAppreciationFloatPreferences());
  const onStorage = (event: StorageEvent) => {
    if (event.key === APPRECIATION_FLOAT_STORAGE_KEY || event.key === null) onChange();
  };
  window.addEventListener(APPRECIATION_FLOAT_CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(APPRECIATION_FLOAT_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}
