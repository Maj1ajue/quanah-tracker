export const COUNTDOWN_TARGET_MS = Date.parse('2027-03-09T23:59:00Z');
export const COUNTDOWN_TARGET_LABEL = '北京时间 2027-03-10 07:59:00';

export interface CountdownPreferences {
  enabled: boolean;
  style: 'pill' | 'blocks';
}

export const DEFAULT_COUNTDOWN_PREFERENCES: CountdownPreferences = {
  enabled: true,
  style: 'pill',
};

const STORAGE_KEY = 'quanah-craze.countdown';
const CHANGE_EVENT = 'quanah-craze:countdown-change';

export function readCountdownPreferences(): CountdownPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COUNTDOWN_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<CountdownPreferences>;
    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_COUNTDOWN_PREFERENCES.enabled,
      style: parsed.style === 'blocks' ? 'blocks' : 'pill',
    };
  } catch {
    return { ...DEFAULT_COUNTDOWN_PREFERENCES };
  }
}

export function saveCountdownPreferences(preferences: CountdownPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // 浏览器禁用本地存储时，本次会话仍可用内存状态生效。
  }
  window.dispatchEvent(
    new CustomEvent<CountdownPreferences>(CHANGE_EVENT, { detail: preferences }),
  );
}

export function resetCountdownPreferences(): CountdownPreferences {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 本地存储不可用时，仍把当前界面恢复到默认值。
  }
  const defaults = { ...DEFAULT_COUNTDOWN_PREFERENCES };
  window.dispatchEvent(
    new CustomEvent<CountdownPreferences>(CHANGE_EVENT, { detail: defaults }),
  );
  return defaults;
}

export function subscribeCountdownPreferences(
  listener: (preferences: CountdownPreferences) => void,
): () => void {
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<CountdownPreferences>).detail;
    listener(detail ?? readCountdownPreferences());
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener(readCountdownPreferences());
  };
  window.addEventListener(CHANGE_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export function countdownParts(
  nowMs: number,
  targetMs: number = COUNTDOWN_TARGET_MS,
): {
  ended: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
} {
  const remainingMs = Math.max(0, targetMs - nowMs);
  if (remainingMs === 0) {
    return { ended: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSeconds = Math.ceil(remainingMs / 1000);
  return {
    ended: false,
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}
