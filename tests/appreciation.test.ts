import { afterEach, describe, expect, it } from 'vitest';
import {
  APPRECIATION_FLOAT_CHANGE_EVENT,
  APPRECIATION_FLOAT_STORAGE_KEY,
  APPRECIATION_POSTER_SRC,
  readAppreciationFloatPreferences,
  setAppreciationFloatVisible,
  writeAppreciationFloatPreferences,
} from '../src/client/appreciation.ts';
import {
  APP_UPDATE_EXTRACT_CODE,
  APP_UPDATE_MANUAL_MESSAGE,
  APP_UPDATE_URL,
} from '../src/shared/appUpdate.ts';

const originalWindow = (globalThis as { window?: unknown }).window;

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
});

function installFakeWindow() {
  const store = new Map<string, string>();
  const events: string[] = [];
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem(key: string) {
        return store.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        store.set(key, value);
      },
    },
    dispatchEvent(event: Event) {
      events.push(event.type);
    },
  };
  return { store, events };
}

describe('赞赏悬浮入口偏好与手动更新信息', () => {
  it('默认显示悬浮入口且未固定自定义位置', () => {
    installFakeWindow();
    expect(readAppreciationFloatPreferences()).toEqual({ visible: true, x: null, y: null });
  });

  it('位置和关闭状态写入 localStorage，重新开启保留位置', () => {
    const { store, events } = installFakeWindow();
    writeAppreciationFloatPreferences({ visible: true, x: 321, y: 210 });
    expect(events).toContain(APPRECIATION_FLOAT_CHANGE_EVENT);
    expect(JSON.parse(store.get(APPRECIATION_FLOAT_STORAGE_KEY)!)).toEqual({
      visible: true, x: 321, y: 210,
    });
    setAppreciationFloatVisible(false);
    expect(readAppreciationFloatPreferences()).toEqual({ visible: false, x: 321, y: 210 });
    setAppreciationFloatVisible(true);
    expect(readAppreciationFloatPreferences()).toEqual({ visible: true, x: 321, y: 210 });
  });

  it('损坏或越界字段安全回退', () => {
    const { store } = installFakeWindow();
    store.set(APPRECIATION_FLOAT_STORAGE_KEY, '{bad-json');
    expect(readAppreciationFloatPreferences()).toEqual({ visible: true, x: null, y: null });
    store.set(APPRECIATION_FLOAT_STORAGE_KEY, JSON.stringify({ visible: false, x: 'bad', y: Infinity }));
    expect(readAppreciationFloatPreferences()).toEqual({ visible: false, x: null, y: null });
  });

  it('更新信息固定为手动入口，赞赏码走项目相对静态路径', () => {
    expect(APP_UPDATE_URL).toBe('https://wwayl.lanzouw.com/b0hehvzlg');
    expect(APP_UPDATE_EXTRACT_CODE).toBe('6666');
    expect(APP_UPDATE_MANUAL_MESSAGE).toBe('请前往蓝奏云下载最新版');
    expect(APPRECIATION_POSTER_SRC).toBe('/item-icons/about/sponsor-code.png');
    expect(APPRECIATION_POSTER_SRC).not.toMatch(/^[A-Za-z]:/);
  });
});
