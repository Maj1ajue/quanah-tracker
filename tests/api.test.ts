import { request as httpRequest } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createGmsrqServer,
  type AppServerOptions,
} from '../src/server/index.ts';
import type {
  ApiErrorBody,
  BackupFile,
  SessionView,
  StatsResponse,
} from '../src/shared/types.ts';

interface Harness {
  base: string;
  advance: (ms: number) => void;
  cleanup: () => Promise<void>;
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function startHarness(extra: Omit<AppServerOptions, 'now'> = {}): Promise<Harness> {
  let now = Date.UTC(2026, 1, 3, 9, 0, 0);
  const dataDir = mkdtempSync(join(tmpdir(), 'gmsrq-api-'));
  const app = createGmsrqServer({
    dataDir,
    now: () => now,
    staticDir: resolve('dist/client'),
    ...extra,
  });
  await new Promise<void>((resolveListen, reject) => {
    app.server.once('error', reject);
    app.server.listen(0, '127.0.0.1', () => resolveListen());
  });
  const address = app.server.address();
  if (!address || typeof address !== 'object') throw new Error('未取得测试端口');
  const base = `http://127.0.0.1:${address.port}`;
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    app.server.closeAllConnections?.();
    await new Promise<void>((resolveClose) => app.server.close(() => resolveClose()));
    try {
      app.db.close();
    } catch {
      // 服务优雅退出或测试收尾时可能已经关闭连接。
    }
    rmSync(dataDir, { recursive: true, force: true });
  };
  cleanups.push(cleanup);
  return {
    base,
    advance(ms) {
      now += ms;
    },
    cleanup,
  };
}

async function json<T>(
  base: string,
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<{ status: number; data: T }> {
  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(isWrite ? { Origin: base } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: (await response.json()) as T };
}

function rawHostStatus(port: number, host: string): Promise<number> {
  return new Promise((resolveStatus, reject) => {
    const request = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/health',
        headers: { Host: host },
      },
      (response) => {
        response.resume();
        response.on('end', () => resolveStatus(response.statusCode ?? 0));
      },
    );
    request.on('error', reject);
    request.end();
  });
}

function rawWriteStatus(
  port: number,
  path: string,
  headers: Record<string, string>,
  body = '{}',
): Promise<number> {
  return new Promise((resolveStatus, reject) => {
    const request = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'PATCH',
        headers: {
          Host: `127.0.0.1:${port}`,
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(body)),
          ...headers,
        },
      },
      (response) => {
        response.resume();
        response.on('end', () => resolveStatus(response.statusCode ?? 0));
      },
    );
    request.on('error', reject);
    request.end(body);
  });
}

describe('本机 HTTP 服务和页面', () => {
  it('健康检查、首页、安全 Host 约束和错误结构', async () => {
    const harness = await startHarness();
    const port = new URL(harness.base).port;
    const health = await json<{ app: string; ok: boolean; dataDir: string }>(
      harness.base,
      '/api/health',
    );
    expect(health.status).toBe(200);
    expect(health.data.app).toBe('gmsrq');
    expect(health.data.dataDir).toContain('gmsrq-api-');

    const page = await fetch(`${harness.base}/`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    const pageHtml = await page.text();
    expect(pageHtml).toContain('Quanah Tracker · Q区资源记录台');
    expect(pageHtml).not.toMatch(/疯狂Q世界|Quanah Craze|GMSRQ/);

    expect(await rawHostStatus(Number(port), 'evil.example')).toBe(403);
    expect(await rawHostStatus(Number(port), `127.0.0.1:${port}`)).toBe(200);
    expect(
      await rawHostStatus(Number(port), `127.0.0.1:${Number(port) + 1}`),
    ).toBe(403);
    expect(
      await rawWriteStatus(Number(port), '/api/settings', {}),
    ).toBe(403);
    expect(
      await rawWriteStatus(Number(port), '/api/settings', {
        Origin: 'http://evil.example',
      }),
    ).toBe(403);
    expect(
      await rawWriteStatus(Number(port), '/api/settings', {
        Origin: `http://127.0.0.1:${Number(port) + 1}`,
      }),
    ).toBe(403);
    expect(
      await rawWriteStatus(Number(port), '/api/settings', {
        Origin: harness.base,
      }, JSON.stringify({ defaultRoundingStepSeconds: 60, defaultRateDecimals: 2 })),
    ).toBe(200);

    const missing = await json<ApiErrorBody>(harness.base, '/api/not-a-route');
    expect(missing.status).toBe(404);
    expect(missing.data.error.code).toBe('API_NOT_FOUND');

    const unknownSession = await json<ApiErrorBody>(
      harness.base,
      '/api/sessions/missing',
    );
    expect(unknownSession.status).toBe(404);
    expect(unknownSession.data.error.code).toBe('SESSION_NOT_FOUND');
  });

  it('从 HTTP 完成补录、分解、均产、现有资源、CSV、装备方案和备份恢复', async () => {
    const harness = await startHarness();
    const catalog = await json<{
      settings: { defaultRoundingStepSeconds: number; activeLoadoutSlot: number };
      loadouts: { slot: number; name: string }[];
    }>(harness.base, '/api/catalog');
    expect(catalog.status).toBe(200);
    expect(catalog.data.loadouts).toHaveLength(3);
    expect(catalog.data.settings.activeLoadoutSlot).toBe(1);

    const longHunt = await json<SessionView>(harness.base, '/api/sessions', 'POST', {
      activity: 'hunt',
      sceneId: 'stage-1-1',
      modeId: 'mode-solo',
      durationSeconds: 6000,
    });
    expect(longHunt.status).toBe(201);
    expect(longHunt.data.actualMs).toBe(6_000_000);
    const longVoid = await json<SessionView>(
      harness.base,
      `/api/sessions/${longHunt.data.id}/void`,
      'POST',
      { reason: '验证不设刷怪时长上限' },
    );
    expect(longVoid.status).toBe(200);

    const untimed = await json<SessionView>(harness.base, '/api/sessions', 'POST', {
      activity: 'hunt',
      sceneId: 'stage-1-1',
      modeId: 'mode-solo',
    });
    expect(untimed.status).toBe(201);
    expect(untimed.data.actualMs).toBeNull();
    expect(untimed.data.status).toBe('pending');
    const untimedVoid = await json<SessionView>(
      harness.base,
      `/api/sessions/${untimed.data.id}/void`,
      'POST',
      { reason: '验证多次刷怪可不填用时' },
    );
    expect(untimedVoid.status).toBe(200);

    const created = await json<SessionView>(harness.base, '/api/sessions', 'POST', {
      activity: 'hunt',
      sceneId: 'stage-1-1',
      modeId: 'mode-solo',
      durationSeconds: 820,
      roundingStepSeconds: 60,
      rateDecimals: 2,
    });
    expect(created.status).toBe(201);
    expect(created.data.status).toBe('pending');
    expect(created.data.actualMs).toBe(820_000);
    expect(created.data.loadout?.slot).toBe(1);

    const details = await json<SessionView>(
      harness.base,
      `/api/sessions/${created.data.id}/loot`,
      'PUT',
      {
        entries: [
          { resourceId: 'sacred-symbol-selector-coupon', quantity: 100 },
          { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 2 },
          { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 1 },
          { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 1 },
        ],
        monsterKills: 250,
        dismantleTotalSingleQcoin: 42,
      },
    );
    expect(details.status).toBe(200);
    expect(details.data.dismantledQcoin).toBe(40);
    expect((await json<{ entries: unknown[] }>(harness.base, '/api/inventory')).data.entries)
      .toHaveLength(0);
    expect((await json<{ groups: unknown[] }>(harness.base, '/api/stats')).data.groups)
      .toHaveLength(0);

    const completed = await json<SessionView>(
      harness.base,
      `/api/sessions/${created.data.id}/finalize`,
      'POST',
    );
    expect(completed.data.status).toBe('completed');
    expect(completed.data.effectiveSeconds).toBe(780);

    const stats = await json<{
      precision: number;
      groups: {
        killsTotal: number;
        killsRate: string;
        resources: {
          resourceId: string;
          rate: string;
          quantity: number;
          dismantledQuantity: number;
        }[];
      }[];
    }>(harness.base, '/api/stats?precision=2');
    expect(stats.status).toBe(200);
    expect(stats.data.groups).toHaveLength(1);
    const group = stats.data.groups[0]!;
    const sacred = group.resources.find(
      (item) => item.resourceId === 'sacred-symbol-selector-coupon',
    )!;
    expect(sacred.rate).toBe('7.69');
    const qcoin = group.resources.find((item) => item.resourceId === 'qcoin')!;
    expect(qcoin.quantity).toBe(152);
    expect(qcoin.dismantledQuantity).toBe(40);
    expect(group.killsTotal).toBe(250);
    expect(group.killsRate).toBe('19.23');
    expect((await json<{ groups: unknown[] }>(harness.base, '/api/stats?loadoutSlot=2')).data.groups)
      .toHaveLength(0);
    const daily = await json<StatsResponse>(
      harness.base,
      '/api/stats?precision=2&timeGrouping=day',
    );
    expect(daily.status).toBe(200);
    expect(daily.data.timeGrouping).toBe('day');
    expect(daily.data.timeGroups).toHaveLength(1);
    expect(daily.data.timeGroups[0]!.label).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(
      daily.data.timeGroups[0]!.resources.find(
        (resource) => resource.resourceId === 'qcoin',
      )!.quantity,
    ).toBe(152);
    const invalidGrouping = await json<ApiErrorBody>(
      harness.base,
      '/api/stats?timeGrouping=year',
    );
    expect(invalidGrouping.status).toBe(400);
    expect(invalidGrouping.data.error.code).toBe('INVALID_TIME_GROUPING');

    const inventory = await json<{
      entries: { resourceId: string; variantId: string | null; quantity: number }[];
    }>(harness.base, '/api/inventory');
    const invKey = (resourceId: string, variantId: string | null) =>
      inventory.data.entries.find(
        (entry) => entry.resourceId === resourceId && entry.variantId === variantId,
      )?.quantity;
    expect(invKey('sacred-symbol-selector-coupon', null)).toBe(100);
    expect(invKey('qcoin', 'qcoin-1')).toBe(42);
    expect(invKey('qcoin', 'qcoin-10')).toBe(1);
    expect(invKey('qcoin', 'qcoin-100')).toBe(1);

    const inventoryUpdate = await json<{
      entries: { resourceId: string; quantity: number; percentMillionths: number | null }[];
    }>(harness.base, '/api/inventory', 'PATCH', {
      entries: [{ resourceId: 'exp', quantity: 9876543210, percentMillionths: 81_516_000 }],
    });
    expect(inventoryUpdate.status).toBe(200);
    expect(
      inventoryUpdate.data.entries.find((entry) => entry.resourceId === 'exp')
        ?.percentMillionths,
    ).toBe(81_516_000);

    const csv = await fetch(`${harness.base}/api/stats.csv?precision=2`);
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toContain('text/csv');
    expect(csv.headers.get('content-disposition')).toContain('QuanahTracker-stats-');
    const csvBytes = Buffer.from(await csv.arrayBuffer());
    expect([...csvBytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = csvBytes.subarray(3).toString('utf8');
    expect(csvText.startsWith('活动,场景,模式')).toBe(true);
    expect(csvText).toContain('原初徽章交换券');
    expect(csvText).not.toContain('规格');
    expect(csvText).not.toContain('其中分解所得Q币');
    expect(csvText).not.toContain('合计（含分解Q币）');
    const csvLines = csvText.split(/\r?\n/).filter(Boolean);
    const csvHeader = csvLines[0]!.split(',');
    const itemColumn = csvHeader.indexOf('物品');
    const quantityColumn = csvHeader.indexOf('数量');
    const qcoinCsvRows = csvLines
      .slice(1)
      .filter((line) => line.split(',')[itemColumn] === 'Q币');
    expect(qcoinCsvRows).toHaveLength(1);
    expect(qcoinCsvRows[0]!.split(',')[quantityColumn]).toBe('152');
    expect(csvText).toContain('击杀总数');
    expect(csvText).toContain('装备方案,面板(M),掉率(%)');
    expect(csvText).toContain('7.69');

    const backupResponse = await fetch(`${harness.base}/api/backup`);
    expect(backupResponse.status).toBe(200);
    expect(backupResponse.headers.get('content-disposition')).toContain('QuanahTracker-backup-');
    const backup = (await backupResponse.json()) as BackupFile;
    expect(backup.format).toBe('gmsrq-backup');
    expect(backup.version).toBe(7);
    expect(backup.data.sessions).toHaveLength(3);
    expect(backup.data.loot_entries).toHaveLength(4);
    expect(backup.data.inventory).toHaveLength(5);
    expect(backup.data.loadouts).toHaveLength(3);

    const loadout = await json<{ name: string; panelValue: number; dropRateBp: number }>(
      harness.base,
      '/api/loadouts/1',
      'PATCH',
      { name: '掉率配装', note: '测试备注', panelValue: 12345, dropRateBp: 18050 },
    );
    expect(loadout.status).toBe(200);
    expect(loadout.data.name).toBe('掉率配装');
    expect(loadout.data.dropRateBp).toBe(18050);
    const activated = await json<{ activeLoadoutSlot: number }>(
      harness.base,
      '/api/loadouts/2/activate',
      'POST',
    );
    expect(activated.data.activeLoadoutSlot).toBe(2);

    const added = await json<{ id: string }>(harness.base, '/api/resources', 'POST', {
      name: 'HTTP 测试掉落',
      category: 'other',
      aliases: '',
      scopes: ['tower'],
    });
    expect(added.status).toBe(201);
    const settings = await json<{ defaultRoundingStepSeconds: number; defaultRateDecimals: number }>(
      harness.base,
      '/api/settings',
      'PATCH',
      { defaultRoundingStepSeconds: 30, defaultRateDecimals: 4 },
    );
    expect(settings.status).toBe(200);
    expect(settings.data).toEqual({
      defaultRoundingStepSeconds: 30,
      defaultRateDecimals: 4,
      activeLoadoutSlot: 2,
      hiddenResourceIds: [],
    });
    await json(harness.base, '/api/inventory', 'PATCH', {
      entries: [{ resourceId: 'sacred-symbol-selector-coupon', quantity: 5 }],
    });

    const restored = await json<{ restored: boolean }>(
      harness.base,
      '/api/restore',
      'POST',
      backup,
    );
    expect(restored.status).toBe(200);
    expect(restored.data.restored).toBe(true);
    const catalogAfterRestore = await json<{
      resources: { id: string }[];
      loadouts: { name: string }[];
      settings: { defaultRoundingStepSeconds: number; activeLoadoutSlot: number };
    }>(harness.base, '/api/catalog');
    expect(catalogAfterRestore.data.resources.some((item) => item.id === added.data.id)).toBe(false);
    expect(catalogAfterRestore.data.settings).toEqual({
      defaultRoundingStepSeconds: 60,
      defaultRateDecimals: 2,
      activeLoadoutSlot: 1,
      hiddenResourceIds: [],
    });
    expect(catalogAfterRestore.data.loadouts[0]?.name).toBe('装备方案 A');
    const invAfter = await json<{
      entries: { resourceId: string; quantity: number }[];
    }>(
      harness.base,
      '/api/inventory',
    );
    expect(
      invAfter.data.entries.find(
        (entry) => entry.resourceId === 'sacred-symbol-selector-coupon',
      )?.quantity,
    ).toBe(100);
    expect(invAfter.data.entries.some((entry) => entry.resourceId === 'exp')).toBe(true);
    expect((await json<{ groups: unknown[] }>(harness.base, '/api/stats')).data.groups)
      .toHaveLength(1);
  });

  it('显示设置通过 HTTP 持久化，隐藏项不进入统计和 CSV', async () => {
    const harness = await startHarness();
    const hunt = await json<SessionView>(harness.base, '/api/sessions', 'POST', {
      activity: 'hunt',
      sceneId: 'stage-1-1',
      modeId: 'mode-solo',
      durationSeconds: 600,
    });
    await json(harness.base, `/api/sessions/${hunt.data.id}/loot`, 'PUT', {
      entries: [
        { resourceId: 'sacred-symbol-selector-coupon', quantity: 10 },
        { resourceId: 'arcane-symbol-selector-coupon', quantity: 2 },
      ],
    });
    await json(harness.base, `/api/sessions/${hunt.data.id}/finalize`, 'POST');
    const saved = await json<{ hiddenResourceIds: string[] }>(
      harness.base,
      '/api/settings/visibility',
      'PATCH',
      { hiddenResourceIds: ['sacred-symbol-selector-coupon'] },
    );
    expect(saved.status).toBe(200);
    expect(saved.data.hiddenResourceIds).toEqual(['sacred-symbol-selector-coupon']);
    const stats = await json<{ groups: { resources: { resourceId: string }[] }[] }>(
      harness.base,
      '/api/stats',
    );
    const ids = stats.data.groups[0]!.resources.map((resource) => resource.resourceId);
    expect(ids).not.toContain('sacred-symbol-selector-coupon');
    expect(ids).toContain('arcane-symbol-selector-coupon');
    const csv = await (await fetch(`${harness.base}/api/stats.csv`)).text();
    expect(csv).not.toContain('原初徽章交换券');
    const catalog = await json<{ settings: { hiddenResourceIds: string[] } }>(
      harness.base,
      '/api/catalog',
    );
    expect(catalog.data.settings.hiddenResourceIds).toEqual([
      'sacred-symbol-selector-coupon',
    ]);
    await json(harness.base, '/api/settings/visibility', 'PATCH', {
      hiddenResourceIds: [],
    });
    const shown = await json<{ groups: { resources: { resourceId: string }[] }[] }>(
      harness.base,
      '/api/stats',
    );
    expect(
      shown.data.groups[0]!.resources.map((resource) => resource.resourceId),
    ).toContain('sacred-symbol-selector-coupon');
  });

  it('v5 HTTP：手动使用、备件 API 与归档后历史读取', async () => {
    const harness = await startHarness();
    const inventory = await json<{ entries: { resourceId: string; variantId: string | null; quantity: number }[] }>(
      harness.base,
      '/api/inventory',
      'PATCH',
      {
        entries: [
          { resourceId: 'prismatic-jewel-gem', quantity: 5 },
          { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 2 },
          { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
          { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 4 },
        ],
      },
    );
    expect(inventory.status).toBe(200);
    const consumed = await json<{ id: number; quantity: number; note: string }>(
      harness.base,
      '/api/inventory/consume',
      'POST',
      { resourceId: 'prismatic-jewel-gem', quantity: 2, action: 'use' },
    );
    expect(consumed.status).toBe(201);
    expect(consumed.data).toMatchObject({ quantity: 2, note: '手动使用' });
    const ledger = await json<{
      inventoryConsumptions: { note: string; resourceId: string }[];
    }>(harness.base, '/api/inventory/ledger');
    expect(ledger.data.inventoryConsumptions).toHaveLength(1);
    expect(ledger.data.inventoryConsumptions[0]).toMatchObject({
      resourceId: 'prismatic-jewel-gem',
      note: '手动使用',
    });

    const equipment = await json<{ equipment: { id: string; name: string }[] }>(
      harness.base,
      '/api/forge/equipment',
    );
    expect(equipment.data.equipment.some((item) => item.name === '永恒混沌漆黑饰品箱')).toBe(false);
    const hat = equipment.data.equipment.find((item) => item.name === '永恒法师帽子')!;
    const instance = await json<{ id: string; seq: number; label: string }>(
      harness.base,
      '/api/instances',
      'POST',
      { typeId: hat.id, label: 'API 备件' },
    );
    expect(instance.status).toBe(201);
    expect(instance.data).toMatchObject({ seq: 1, label: 'API 备件' });
    const record = await json<{ id: string; instanceLabel: string }>(
      harness.base,
      '/api/forge/records',
      'POST',
      {
        equipmentId: hat.id,
        instanceId: instance.data.id,
        type: 'star',
        nodes: [{ name: 'API 上星', remaining: 220 }],
      },
    );
    expect(record.status).toBe(201);
    expect(record.data.instanceLabel).toBe('API 备件');
    const patched = await json<{ label: string; status: string; currentStar: number }>(
      harness.base,
      `/api/instances/${instance.data.id}`,
      'PATCH',
      { label: 'API 备件改名', status: 'backup', currentStar: 17, potentialTier: '真3' },
    );
    expect(patched.data).toMatchObject({
      label: 'API 备件改名',
      status: 'backup',
      currentStar: 17,
    });
    const archived = await json<{ recordCount: number }>(
      harness.base,
      `/api/instances/${instance.data.id}`,
      'DELETE',
    );
    expect(archived.data.recordCount).toBe(1);
    const history = await json<{ id: string; instanceArchived: boolean }>(
      harness.base,
      `/api/forge/records/${record.data.id}`,
    );
    expect(history.data.instanceArchived).toBe(true);
  });

  it('退出本地服务接口只接受同源 POST，并触发优雅关闭回调', async () => {
    let shutdownCalls = 0;
    const harness = await startHarness({
      onShutdown: () => {
        shutdownCalls += 1;
      },
    });
    const crossOrigin = await fetch(`${harness.base}/api/shutdown`, {
      method: 'POST',
      headers: { Origin: 'http://evil.example' },
    });
    expect(crossOrigin.status).toBe(403);
    expect((await fetch(`${harness.base}/api/shutdown`)).status).toBe(404);
    expect(shutdownCalls).toBe(0);

    const response = await fetch(`${harness.base}/api/shutdown`, {
      method: 'POST',
      headers: { Origin: harness.base },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, shuttingDown: true });
    await expect.poll(() => shutdownCalls, { timeout: 5000 }).toBe(1);
    expect(shutdownCalls).toBe(1);
  });
});
