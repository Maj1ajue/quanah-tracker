import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LAST_SCENE_STORAGE_KEY,
  readLastSceneId,
  rememberSceneId,
} from '../src/client/mapMemory.ts';

const scenes = [
  { id: 'stage-1-1', name: '1-1', active: true },
  { id: 'stage-1-2', name: '1-2', active: true },
  { id: 'stage-9-9', name: '9-9', active: false },
];

function fakeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('刷怪地图记忆', () => {
  it('没有记录或记录失效时默认 1-1，选择后立即记住', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    expect(readLastSceneId(scenes)).toBe('stage-1-1');
    rememberSceneId('stage-1-2');
    expect(localStorage.getItem(LAST_SCENE_STORAGE_KEY)).toBe('stage-1-2');
    expect(readLastSceneId(scenes)).toBe('stage-1-2');
    localStorage.setItem(LAST_SCENE_STORAGE_KEY, 'stage-9-9');
    expect(readLastSceneId(scenes)).toBe('stage-1-1');
    localStorage.setItem(LAST_SCENE_STORAGE_KEY, 'not-a-scene');
    expect(readLastSceneId(scenes)).toBe('stage-1-1');
  });

  it('本地存储不可用时仍返回可用的场景', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(readLastSceneId(scenes)).toBe('stage-1-1');
    expect(() => rememberSceneId('stage-1-2')).not.toThrow();
  });
});
