export const DECOR_STORAGE_KEY = 'quanah-craze.decor';
const CHANGE_EVENT = 'quanah-craze:decor-change';

export function readDecorEnabled(): boolean {
  try {
    const raw = localStorage.getItem(DECOR_STORAGE_KEY);
    if (raw === null) return true;
    const parsed = JSON.parse(raw) as { enabled?: unknown };
    return parsed.enabled !== false;
  } catch {
    return true;
  }
}

export function applyDecorPreference(enabled: boolean): void {
  document.documentElement.classList.toggle('decor-off', !enabled);
}

export function saveDecorEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(DECOR_STORAGE_KEY, JSON.stringify({ enabled }));
  } catch {
    // 本地存储不可用时，仅在当前页面生效。
  }
  applyDecorPreference(enabled);
  window.dispatchEvent(
    new CustomEvent<boolean>(CHANGE_EVENT, { detail: enabled }),
  );
}

export function resetDecorPreference(): void {
  try {
    localStorage.removeItem(DECOR_STORAGE_KEY);
  } catch {
    // 本地存储不可用时，仍恢复当前页面默认外观。
  }
  applyDecorPreference(true);
  window.dispatchEvent(new CustomEvent<boolean>(CHANGE_EVENT, { detail: true }));
}

export function subscribeDecorPreference(
  listener: (enabled: boolean) => void,
): () => void {
  const onCustom = (event: Event) => {
    listener((event as CustomEvent<boolean>).detail ?? readDecorEnabled());
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === DECOR_STORAGE_KEY) {
      const enabled = readDecorEnabled();
      applyDecorPreference(enabled);
      listener(enabled);
    }
  };
  window.addEventListener(CHANGE_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}
