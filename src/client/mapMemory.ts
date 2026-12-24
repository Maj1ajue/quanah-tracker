interface SceneOption {
  id: string;
  name: string;
  active: boolean;
}

export const LAST_SCENE_STORAGE_KEY = 'quanah-craze.last-scene-id';

/** 只记住当前有效的场景；首次或失效时回到 1-1。 */
export function readLastSceneId(scenes: SceneOption[]): string {
  const active = scenes.filter((scene) => scene.active);
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(LAST_SCENE_STORAGE_KEY);
  } catch {
    stored = null;
  }
  if (stored && active.some((scene) => scene.id === stored)) return stored;
  return active.find((scene) => scene.name === '1-1')?.id ?? active[0]?.id ?? '';
}

export function rememberSceneId(sceneId: string): void {
  try {
    localStorage.setItem(LAST_SCENE_STORAGE_KEY, sceneId);
  } catch {
    // 浏览器禁用本地存储时，本次页面仍保留当前选择。
  }
}
