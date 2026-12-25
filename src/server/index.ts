#!/usr/bin/env node
import { spawn } from 'node:child_process';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  statSync,
} from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Activity } from '../shared/domain.ts';
import { RuleError } from '../shared/domain.ts';
import type {
  CorrectionInput,
  CreateSessionInput,
  InventoryChangeInput,
  LootEntryInput,
  SaveDetailsInput,
  StatsFilters,
  TimeGranularity,
  TimeGrouping,
  UpdateSessionInput,
} from '../shared/types.ts';
import { statsToCsv } from './csv.ts';
import { openDatabase } from './db.ts';
import { Extras } from './extras.ts';
import { ExpOcr } from './ocr.ts';
import { APP_VERSION, AppError, Ledger } from './service.ts';
import type { BossStatsFilters } from '../shared/boss.ts';
import type { ForgeStatsFilters } from '../shared/forge.ts';

const API_CACHE = 'no-store';

export function defaultDataDir(): string {
  const override =
    process.env.QUANAH_TRACKER_DATA_DIR || process.env.GMSRQ_DATA_DIR;
  if (override) return resolve(override);
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    return join(base, 'GMSRQ');
  }
  const base = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
  return join(base, 'gmsrq');
}

export function openLedger(options: {
  dataDir?: string;
  now?: () => number;
} = {}): { ledger: Ledger; db: ReturnType<typeof openDatabase>; dataDir: string } {
  const dataDir = resolve(options.dataDir ?? defaultDataDir());
  mkdirSync(dataDir, { recursive: true });
  const now = options.now ?? (() => Date.now());
  const db = openDatabase(join(dataDir, 'gmsrq.sqlite3'), new Date(now()).toISOString());
  const ledger = new Ledger(db, { dataDir, now, appVersion: APP_VERSION });
  return { ledger, db, dataDir };
}

function sendJson(
  response: ServerResponse,
  status: number,
  value: unknown,
  headers: Record<string, string> = {},
): void {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': API_CACHE,
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(body);
}

function sendText(
  response: ServerResponse,
  status: number,
  body: string,
  contentType: string,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': API_CACHE,
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(body);
}

async function readJson(
  request: IncomingMessage,
  maxBytes = 4 * 1024 * 1024,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > maxBytes) {
      throw new AppError(413, 'BODY_TOO_LARGE', '提交的数据过大。');
    }
    chunks.push(buffer);
  }
  if (bytes === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AppError(400, 'INVALID_JSON', '提交的数据不是有效的 JSON。');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError(400, 'INVALID_BODY', '请求体必须是 JSON 对象。');
  }
  return parsed as Record<string, unknown>;
}

function numberParam(search: URLSearchParams, key: string): number | undefined {
  const raw = search.get(key);
  if (raw === null || raw === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : Number.NaN;
}

function statsFilters(search: URLSearchParams): StatsFilters {
  const filters: StatsFilters = {};
  const activity = search.get('activity');
  if (activity) filters.activity = activity as Activity;
  const sceneId = search.get('sceneId');
  if (sceneId) filters.sceneId = sceneId;
  const modeId = search.get('modeId');
  if (modeId) filters.modeId = modeId;
  const from = search.get('from');
  if (from) filters.from = from;
  const to = search.get('to');
  if (to) filters.to = to;
  const precision = numberParam(search, 'precision');
  if (precision !== undefined) filters.precision = precision;
  const floorFrom = numberParam(search, 'floorFrom');
  if (floorFrom !== undefined) filters.floorFrom = floorFrom;
  const floorTo = numberParam(search, 'floorTo');
  if (floorTo !== undefined) filters.floorTo = floorTo;
  const loadoutSlot = numberParam(search, 'loadoutSlot');
  if (loadoutSlot !== undefined) filters.loadoutSlot = loadoutSlot;
  const timeGrouping = search.get('timeGrouping');
  if (timeGrouping) filters.timeGrouping = timeGrouping as TimeGrouping;
  const timeGranularity = search.get('timeGranularity');
  if (timeGranularity) filters.timeGranularity = timeGranularity as TimeGranularity;
  const countBucketSize = numberParam(search, 'countBucketSize');
  if (countBucketSize !== undefined) filters.countBucketSize = countBucketSize;
  return filters;
}

function bossStatsFilters(search: URLSearchParams): BossStatsFilters {
  const filters: BossStatsFilters = {};
  const bossId = search.get('bossId');
  if (bossId) filters.bossId = bossId;
  const difficulty = search.get('difficulty');
  if (difficulty) filters.difficulty = difficulty as BossStatsFilters['difficulty'];
  const from = search.get('from');
  if (from) filters.from = from;
  const to = search.get('to');
  if (to) filters.to = to;
  return filters;
}

function forgeStatsFilters(search: URLSearchParams): ForgeStatsFilters {
  const filters: ForgeStatsFilters = {};
  const from = search.get('from');
  if (from) filters.from = from;
  const to = search.get('to');
  if (to) filters.to = to;
  const type = search.get('type');
  if (type) filters.type = type as ForgeStatsFilters['type'];
  if (search.get('hologramOnly') === '1') filters.hologramOnly = true;
  return filters;
}

function hasLoopbackHost(request: IncomingMessage): boolean {
  const host = request.headers.host;
  if (!host) return false;
  try {
    const parsed = new URL(`http://${host}`);
    const localPort = request.socket.localPort;
    return (
      ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname) &&
      (localPort === undefined ||
        Number(parsed.port || (parsed.protocol === 'http:' ? 80 : 443)) === localPort)
    );
  } catch {
    return false;
  }
}

function hasStrictSameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (!origin || !host) return false;
  try {
    const parsedOrigin = new URL(origin);
    const parsedHost = new URL(`http://${host}`);
    return (
      parsedOrigin.protocol === 'http:' &&
      parsedOrigin.host.toLowerCase() === parsedHost.host.toLowerCase() &&
      !parsedOrigin.username &&
      !parsedOrigin.password
    );
  } catch {
    return false;
  }
}

function decodeImageDataUrl(value: unknown, label: string): Buffer {
  if (typeof value !== 'string') {
    throw new AppError(400, 'MISSING_IMAGE', `请选择${label}截图。`);
  }
  const imageMatch = value.match(
    /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/,
  );
  if (!imageMatch) {
    throw new AppError(400, 'INVALID_IMAGE', '截图格式必须是 PNG、JPG 或 WebP。');
  }
  const image = Buffer.from(imageMatch[1]!, 'base64');
  if (image.length === 0 || image.length > 12 * 1024 * 1024) {
    throw new AppError(400, 'INVALID_IMAGE_SIZE', '截图大小需在 12MB 以内。');
  }
  return image;
}

function decodeId(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new AppError(400, 'INVALID_PATH', '请求路径无效。');
  }
}

async function handleApi(
  request: IncomingMessage,
  response: ServerResponse,
  ledger: Ledger,
  url: URL,
  ocr: ExpOcr,
  openPath: (path: string) => boolean,
  extras: Extras,
): Promise<void> {
  const method = request.method ?? 'GET';
  const path = url.pathname;

  if (path === '/api/health' && method === 'GET') {
    sendJson(response, 200, {
      ok: true,
      app: 'gmsrq',
      version: ledger.appVersion,
      dataDir: ledger.dataDir,
    });
    return;
  }
  if (path === '/api/catalog' && method === 'GET') {
    sendJson(response, 200, ledger.getCatalog());
    return;
  }
  if (path === '/api/settings' && method === 'PATCH') {
    const body = await readJson(request);
    sendJson(
      response,
      200,
      ledger.updateSettings({
        defaultRoundingStepSeconds: body.defaultRoundingStepSeconds,
        defaultRateDecimals: body.defaultRateDecimals,
      }),
    );
    return;
  }
  if (path === '/api/settings/visibility' && method === 'PATCH') {
    const body = await readJson(request);
    sendJson(
      response,
      200,
      ledger.updateResourceVisibility(body.hiddenResourceIds),
    );
    return;
  }
  if (path === '/api/exp-table' && method === 'GET') {
    sendJson(response, 200, ledger.getExpTableView());
    return;
  }
  let match = path.match(/^\/api\/loadouts\/([^/]+)$/);
  if (match && method === 'PATCH') {
    const body = await readJson(request);
    sendJson(
      response,
      200,
      ledger.updateLoadout(decodeId(match[1]!), {
        name: body.name,
        note: body.note,
        panelValue: body.panelValue,
        dropRateBp: body.dropRateBp,
      }),
    );
    return;
  }
  match = path.match(/^\/api\/loadouts\/([^/]+)\/activate$/);
  if (match && method === 'POST') {
    sendJson(response, 200, ledger.activateLoadout(decodeId(match[1]!)));
    return;
  }

  if (path === '/api/inventory/ledger' && method === 'GET') {
    sendJson(response, 200, extras.getResourceLedger());
    return;
  }
  if (path === '/api/inventory' && method === 'GET') {
    sendJson(response, 200, ledger.getInventory());
    return;
  }
  if (path === '/api/inventory' && method === 'PATCH') {
    const body = await readJson(request);
    if (!Array.isArray(body.entries)) {
      throw new AppError(400, 'INVALID_INVENTORY', '现有资源更新必须是列表。');
    }
    sendJson(
      response,
      200,
      ledger.updateInventory(
        body.entries as InventoryChangeInput[],
        body.expLevel,
      ),
    );
    return;
  }
  if (path === '/api/inventory/consume' && method === 'POST') {
    sendJson(response, 201, extras.consumeInventory(await readJson(request)));
    return;
  }

  if (path === '/api/ocr/exp' && method === 'POST') {
    const body = await readJson(request, 24 * 1024 * 1024);
    if (typeof body.imageDataUrl !== 'string') {
      throw new AppError(400, 'MISSING_IMAGE', '请选择经验值截图。');
    }
    const imageMatch = body.imageDataUrl.match(
      /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/,
    );
    if (!imageMatch) {
      throw new AppError(
        400,
        'INVALID_IMAGE',
        '截图格式必须是 PNG、JPG 或 WebP。',
      );
    }
    const image = Buffer.from(imageMatch[1]!, 'base64');
    if (image.length === 0 || image.length > 12 * 1024 * 1024) {
      throw new AppError(400, 'INVALID_IMAGE_SIZE', '截图大小需在 12MB 以内。');
    }
    try {
      sendJson(response, 200, await ocr.recognize(image));
    } catch (error) {
      throw new AppError(
        503,
        'OCR_UNAVAILABLE',
        error instanceof Error
          ? `经验值识别失败：${error.message}`
          : '经验值识别失败，请改用手动填写。',
      );
    }
    return;
  }
  if (path === '/api/ocr/battle' && method === 'POST') {
    const body = await readJson(request, 24 * 1024 * 1024);
    const image = decodeImageDataUrl(body.imageDataUrl, ' Battle Analysis ');
    try {
      sendJson(response, 200, await ocr.recognizeBattle(image));
    } catch (error) {
      throw new AppError(
        503,
        'OCR_UNAVAILABLE',
        error instanceof Error
          ? `Battle Analysis 识别失败：${error.message}`
          : 'Battle Analysis 识别失败，请继续手动填写。',
      );
    }
    return;
  }
  if (path === '/api/ocr/quantities' && method === 'POST') {
    const body = await readJson(request, 24 * 1024 * 1024);
    if (!Array.isArray(body.images) || body.images.length === 0) {
      throw new AppError(400, 'MISSING_IMAGE', '请提供要识别的背包槽位数量截图。');
    }
    if (body.images.length > 60) {
      throw new AppError(400, 'TOO_MANY_IMAGES', '一次最多识别 60 个槽位数量。');
    }
    const images = body.images.map((item, index) =>
      decodeImageDataUrl(item, `背包槽位 #${index + 1} 数量`),
    );
    try {
      const quantities = await ocr.recognizeQuantities(images);
      sendJson(response, 200, {
        quantities,
        engine: 'Tesseract.js · eng（离线）',
      });
    } catch (error) {
      throw new AppError(
        503,
        'OCR_UNAVAILABLE',
        error instanceof Error
          ? `背包数量识别失败：${error.message}`
          : '背包数量识别失败，请手动填写数量。',
      );
    }
    return;
  }

  if (path === '/api/sessions' && method === 'GET') {
    sendJson(response, 200, { sessions: ledger.listSessions() });
    return;
  }
  if (path === '/api/sessions' && method === 'POST') {
    const body = await readJson(request);
    sendJson(response, 201, ledger.createSession(body as unknown as CreateSessionInput));
    return;
  }

  match = path.match(/^\/api\/sessions\/([^/]+)$/);
  if (match) {
    const id = decodeId(match[1]!);
    if (method === 'GET') {
      sendJson(response, 200, ledger.getSession(id));
      return;
    }
    if (method === 'PATCH') {
      const body = await readJson(request);
      sendJson(response, 200, ledger.updateSession(id, body as UpdateSessionInput));
      return;
    }
    if (method === 'DELETE') {
      sendJson(response, 200, ledger.deleteCompletedSession(id));
      return;
    }
  }
  match = path.match(/^\/api\/sessions\/([^/]+)\/stop$/);
  if (match && method === 'POST') {
    sendJson(response, 200, ledger.stopSession(decodeId(match[1]!)));
    return;
  }
  match = path.match(/^\/api\/sessions\/([^/]+)\/finalize$/);
  if (match && method === 'POST') {
    sendJson(response, 200, ledger.finalizeSession(decodeId(match[1]!)));
    return;
  }
  match = path.match(/^\/api\/sessions\/([^/]+)\/loot$/);
  if (match && method === 'PUT') {
    const body = await readJson(request);
    if (!Array.isArray(body.entries)) {
      throw new AppError(400, 'INVALID_LOOT', '物品记录必须是列表。');
    }
    sendJson(
      response,
      200,
      ledger.saveSessionDetails(decodeId(match[1]!), {
        entries: body.entries as LootEntryInput[],
        monsterKills: body.monsterKills as number | null | undefined,
        dismantleTotalSingleQcoin: body.dismantleTotalSingleQcoin as
          | number
          | null
          | undefined,
        solErdaStart: body.solErdaStart as number | null | undefined,
        solErdaEnd: body.solErdaEnd as number | null | undefined,
        solErdaClampZero: body.solErdaClampZero === true,
      } satisfies SaveDetailsInput),
    );
    return;
  }
  match = path.match(/^\/api\/sessions\/([^/]+)\/correction$/);
  if (match && method === 'POST') {
    const body = await readJson(request);
    sendJson(
      response,
      200,
      ledger.correctSession(decodeId(match[1]!), body as unknown as CorrectionInput),
    );
    return;
  }
  match = path.match(/^\/api\/sessions\/([^/]+)\/void$/);
  if (match && method === 'POST') {
    const body = await readJson(request);
    sendJson(response, 200, ledger.voidSession(decodeId(match[1]!), body.reason));
    return;
  }

  if (path === '/api/boss' && method === 'GET') {
    sendJson(response, 200, { records: extras.listBossRecords() });
    return;
  }
  if (path === '/api/boss' && method === 'POST') {
    const body = await readJson(request);
    sendJson(response, 201, extras.createBossRecord(body as never));
    return;
  }
  if (path === '/api/boss/stats' && method === 'GET') {
    sendJson(response, 200, extras.getBossStats(bossStatsFilters(url.searchParams)));
    return;
  }
  if (path === '/api/boss/export.csv' && method === 'GET') {
    const stats = extras.getBossStats(bossStatsFilters(url.searchParams));
    sendText(response, 200, extras.bossStatsCsv(stats), 'text/csv; charset=utf-8', {
      'Content-Disposition': `attachment; filename="QuanahTracker-boss-stats-${stats.generatedAt.slice(0, 10)}.csv"`,
    });
    return;
  }
  match = path.match(/^\/api\/boss\/([^/]+)$/);
  if (match && method === 'GET') {
    sendJson(response, 200, extras.getBossRecord(decodeId(match[1]!)));
    return;
  }
  if (match && method === 'PATCH') {
    const body = await readJson(request);
    sendJson(
      response,
      200,
      extras.correctBossRecord(decodeId(match[1]!), body as never),
    );
    return;
  }
  if (match && method === 'DELETE') {
    sendJson(response, 200, extras.deleteBossRecord(decodeId(match[1]!)));
    return;
  }
  match = path.match(/^\/api\/boss\/([^/]+)\/finalize$/);
  if (match && method === 'POST') {
    sendJson(response, 200, extras.finalizeBossRecord(decodeId(match[1]!)));
    return;
  }
  match = path.match(/^\/api\/boss\/([^/]+)\/void$/);
  if (match && method === 'POST') {
    const body = await readJson(request);
    sendJson(response, 200, extras.voidBossRecord(decodeId(match[1]!), body.reason));
    return;
  }

  if (path === '/api/instances' && method === 'GET') {
    sendJson(response, 200, {
      instances: extras.listForgeInstances(
        url.searchParams.get('typeId') ?? undefined,
        url.searchParams.get('includeArchived') === '1',
      ),
    });
    return;
  }
  if (path === '/api/instances' && method === 'POST') {
    sendJson(response, 201, extras.createForgeInstance((await readJson(request)) as never));
    return;
  }
  match = path.match(/^\/api\/instances\/([^/]+)$/);
  if (match && method === 'PATCH') {
    sendJson(
      response,
      200,
      extras.updateForgeInstance(decodeId(match[1]!), await readJson(request)),
    );
    return;
  }
  if (match && method === 'DELETE') {
    sendJson(
      response,
      200,
      extras.deleteForgeInstance(decodeId(match[1]!)),
    );
    return;
  }

  if (path === '/api/forge/equipment' && method === 'GET') {
    sendJson(response, 200, { equipment: extras.listForgeEquipment() });
    return;
  }
  if (path === '/api/forge/equipment' && method === 'POST') {
    const body = await readJson(request);
    sendJson(response, 201, extras.createForgeEquipment(body as never));
    return;
  }
  match = path.match(/^\/api\/forge\/equipment\/([^/]+)$/);
  if (match && method === 'PATCH') {
    const body = await readJson(request);
    sendJson(
      response,
      200,
      extras.updateForgeEquipment(decodeId(match[1]!), body as never),
    );
    return;
  }
  if (match && method === 'DELETE') {
    sendJson(response, 200, extras.deleteForgeEquipment(decodeId(match[1]!)));
    return;
  }
  if (path === '/api/forge/records' && method === 'GET') {
    sendJson(response, 200, { records: extras.listForgeRecords() });
    return;
  }
  if (path === '/api/forge/records' && method === 'POST') {
    const body = await readJson(request);
    sendJson(response, 201, extras.createForgeRecord(body as never));
    return;
  }
  if (path === '/api/forge/stats' && method === 'GET') {
    sendJson(response, 200, extras.getForgeStats(forgeStatsFilters(url.searchParams)));
    return;
  }
  if (path === '/api/forge/export.csv' && method === 'GET') {
    const stats = extras.getForgeStats(forgeStatsFilters(url.searchParams));
    sendText(response, 200, extras.forgeStatsCsv(stats), 'text/csv; charset=utf-8', {
      'Content-Disposition': `attachment; filename="QuanahTracker-forge-${new Date().toISOString().slice(0, 10)}.csv"`,
    });
    return;
  }
  match = path.match(/^\/api\/forge\/records\/([^/]+)$/);
  if (match && method === 'GET') {
    sendJson(response, 200, extras.getForgeRecord(decodeId(match[1]!)));
    return;
  }
  if (match && method === 'PATCH') {
    const body = await readJson(request);
    sendJson(
      response,
      200,
      extras.updateForgeRecord(decodeId(match[1]!), body as never),
    );
    return;
  }
  if (match && method === 'DELETE') {
    sendJson(response, 200, extras.deleteForgeRecord(decodeId(match[1]!)));
    return;
  }

  if ((path === '/api/stats' || path === '/api/stats.csv') && method === 'GET') {
    const stats = ledger.getStats(statsFilters(url.searchParams));
    if (path === '/api/stats') {
      sendJson(response, 200, stats);
      return;
    }
    const date = new Date().toISOString().slice(0, 10);
    sendText(
      response,
      200,
      statsToCsv(stats),
      'text/csv; charset=utf-8',
      {
        'Content-Disposition': `attachment; filename="QuanahTracker-stats-${date}.csv"`,
      },
    );
    return;
  }

  if (path === '/api/backup' && method === 'GET') {
    const backup = ledger.createBackup();
    const date = backup.exportedAt.slice(0, 10);
    sendJson(response, 200, backup, {
      'Content-Disposition': `attachment; filename="QuanahTracker-backup-${date}.json"`,
    });
    return;
  }
  if (path === '/api/restore' && method === 'POST') {
    const body = await readJson(request, 60 * 1024 * 1024);
    sendJson(response, 200, ledger.restoreBackup(body));
    return;
  }
  if (path === '/api/data/reset' && method === 'POST') {
    const body = await readJson(request);
    sendJson(response, 200, ledger.resetAllData(body.confirmation));
    return;
  }
  if (path === '/api/backups' && method === 'GET') {
    sendJson(response, 200, ledger.listAutoBackups());
    return;
  }
  if (path === '/api/data/open' && method === 'POST') {
    const body = await readJson(request);
    const target = body.target;
    if (target !== 'data' && target !== 'backups') {
      throw new AppError(400, 'INVALID_OPEN_TARGET', '只能打开数据目录或备份目录。');
    }
    const path = target === 'backups' ? ledger.getBackupDirectory() : ledger.dataDir;
    const opened = existsSync(path) ? openPath(path) : false;
    sendJson(response, 200, { opened, path, target });
    return;
  }

  if (path === '/api/resources' && method === 'POST') {
    sendJson(response, 201, ledger.createResource(await readJson(request)));
    return;
  }
  match = path.match(/^\/api\/resources\/([^/]+)$/);
  if (match && method === 'PATCH') {
    sendJson(
      response,
      200,
      ledger.updateResource(decodeId(match[1]!), await readJson(request)),
    );
    return;
  }
  if (path === '/api/scenes' && method === 'POST') {
    sendJson(response, 201, ledger.createScene(await readJson(request)));
    return;
  }
  match = path.match(/^\/api\/scenes\/([^/]+)$/);
  if (match && method === 'PATCH') {
    sendJson(
      response,
      200,
      ledger.updateScene(decodeId(match[1]!), await readJson(request)),
    );
    return;
  }
  if (path === '/api/modes' && method === 'POST') {
    sendJson(response, 201, ledger.createMode(await readJson(request)));
    return;
  }
  match = path.match(/^\/api\/modes\/([^/]+)$/);
  if (match && method === 'PATCH') {
    sendJson(
      response,
      200,
      ledger.updateMode(decodeId(match[1]!), await readJson(request)),
    );
    return;
  }

  throw new AppError(404, 'API_NOT_FOUND', '找不到这个接口。');
}

function resolveStaticPath(staticDir: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const root = resolve(staticDir);
  const target = resolve(root, `.${decoded}`);
  if (target !== root && !target.startsWith(root + sep)) return null;
  return target;
}

function contentType(path: string): string {
  const extension = extname(path).toLowerCase();
  const types: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
  };
  return types[extension] ?? 'application/octet-stream';
}

function serveStatic(
  request: IncomingMessage,
  response: ServerResponse,
  staticDir: string,
  pathname: string,
): void {
  const method = request.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(response, 405, 'Method Not Allowed', 'text/plain; charset=utf-8');
    return;
  }
  let file = resolveStaticPath(staticDir, pathname);
  if (!file) {
    sendText(response, 400, 'Bad Request', 'text/plain; charset=utf-8');
    return;
  }
  if (pathname === '/' || !existsSync(file) || statSync(file).isDirectory()) {
    const looksLikeAsset = extname(pathname) !== '' && pathname !== '/';
    const fallback = join(staticDir, 'index.html');
    if (looksLikeAsset || !existsSync(fallback)) {
      sendText(response, 404, 'Not Found', 'text/plain; charset=utf-8');
      return;
    }
    file = fallback;
  }
  const info = statSync(file);
  if (!info.isFile()) {
    sendText(response, 404, 'Not Found', 'text/plain; charset=utf-8');
    return;
  }
  const cache =
    pathname.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';
  response.writeHead(200, {
    'Content-Type': contentType(file),
    'Content-Length': info.size,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  });
  if (method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(file).pipe(response);
}

export interface AppServerOptions {
  dataDir?: string;
  now?: () => number;
  staticDir?: string;
  openPath?: (path: string) => boolean;
  onShutdown?: () => void;
}

function openLocalPath(path: string): boolean {
  if (process.platform !== 'win32') return false;
  try {
    const child = spawn('explorer.exe', [path], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export function createGmsrqServer(options: AppServerOptions = {}): {
  server: ReturnType<typeof createServer>;
  ledger: Ledger;
  db: ReturnType<typeof openDatabase>;
  extras: Extras;
  staticDir: string;
} {
  const { ledger, db } = openLedger(options);
  const extras = new Extras(db, { now: options.now });
  const moduleDir = fileURLToPath(new URL('.', import.meta.url));
  const staticDir =
    options.staticDir ??
    (existsSync(join(moduleDir, 'client'))
      ? join(moduleDir, 'client')
      : join(process.cwd(), 'dist', 'client'));
  const ocr = new ExpOcr();
  const openPath = options.openPath ?? openLocalPath;
  let requestShutdown: (() => void) | null = null;
  const server = createServer(async (request, response) => {
    try {
      const method = request.method ?? '';
      if (!hasLoopbackHost(request)) {
        sendJson(response, 403, {
          error: { code: 'INVALID_HOST', message: '仅允许通过本机地址访问。' },
        });
        return;
      }
      if (
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
        !hasStrictSameOrigin(request)
      ) {
        sendJson(response, 403, {
          error: {
            code: 'INVALID_ORIGIN',
            message: '写操作必须来自当前本机页面（严格同源校验失败）。',
          },
        });
        return;
      }
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/api/shutdown' && method === 'POST') {
        sendJson(response, 200, { ok: true, shuttingDown: true });
        response.once('finish', () => {
          setTimeout(() => requestShutdown?.(), 30);
        });
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        await handleApi(request, response, ledger, url, ocr, openPath, extras);
        return;
      }
      serveStatic(request, response, staticDir, url.pathname);
    } catch (error) {
      if (response.headersSent) {
        response.end();
        return;
      }
      if (error instanceof AppError) {
        sendJson(response, error.status, {
          error: { code: error.code, message: error.message },
        });
      } else if (error instanceof RuleError) {
        sendJson(response, 400, {
          error: { code: error.code, message: error.message },
        });
      } else {
        console.error('[Quanah Tracker] 未处理的错误', error);
        sendJson(response, 500, {
          error: { code: 'INTERNAL_ERROR', message: '本机服务发生错误，请稍后重试。' },
        });
      }
    }
  });
  let shutdownStarted = false;
  let shutdownFinished = false;
  const finishServerShutdown = () => {
    if (shutdownFinished) return;
    shutdownFinished = true;
    try {
      db.close();
    } catch {
      // 数据库连接可能已被宿主环境关闭。
    }
    options.onShutdown?.();
  };
  requestShutdown = () => {
    if (shutdownStarted) return;
    shutdownStarted = true;
    server.close(finishServerShutdown);
    server.closeIdleConnections?.();
    setTimeout(() => {
      server.closeAllConnections?.();
      finishServerShutdown();
    }, 1500).unref();
  };
  server.on('close', () => {
    void ocr.close();
  });
  return { server, ledger, db, extras, staticDir };
}

function openBrowser(url: string): void {
  if (process.platform === 'win32') {
    const child = spawn('cmd', ['/c', 'start', '', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function healthAt(
  port: number,
): Promise<{ app?: string; version?: string } | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) return null;
    const value = (await response.json()) as { app?: string; version?: string };
    return value.app === 'gmsrq' ? value : null;
  } catch {
    return null;
  }
}

async function listen(
  server: ReturnType<typeof createServer>,
  port: number,
): Promise<number> {
  return new Promise((resolveListen, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      const address = server.address();
      if (address && typeof address === 'object') resolveListen(address.port);
      else reject(new Error('无法读取监听端口。'));
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

function parseArgs(argv: string[]): {
  port: number;
  open: boolean;
  dataDir?: string;
} {
  let port = Number(
    process.env.QUANAH_TRACKER_PORT || process.env.GMSRQ_PORT || 47831,
  );
  let open = false;
  let dataDir: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--open') open = true;
    if (arg === '--port') port = Number(argv[index + 1]);
    if (arg === '--data-dir') dataDir = argv[index + 1];
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('端口必须是 0–65535 的整数。');
  }
  return { port, open, dataDir };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const shouldOpen =
    args.open &&
    process.env.QUANAH_TRACKER_NO_BROWSER !== '1' &&
    process.env.GMSRQ_NO_BROWSER !== '1';
  let preferFreshPort = false;
  if (args.port !== 0) {
    const existing = await healthAt(args.port);
    if (existing?.app === 'gmsrq') {
      if (existing.version === APP_VERSION) {
        const url = `http://127.0.0.1:${args.port}`;
        console.log(`Quanah Tracker 已经在本机运行：${url}`);
        if (shouldOpen) openBrowser(url);
        return;
      }
      preferFreshPort = true;
    }
  }
  const app = createGmsrqServer({
    dataDir: args.dataDir,
    onShutdown: () => process.exit(0),
  });
  let port = args.port;
  if (preferFreshPort) {
    port = await listen(app.server, 0);
    console.warn(
      `检测到 ${args.port} 端口上是旧版 Quanah Tracker。新版已改在本机新端口启动，请关闭旧版控制台窗口。`,
    );
  } else {
    try {
      port = await listen(app.server, args.port);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EADDRINUSE' || args.port === 0) throw error;
      port = await listen(app.server, 0);
    }
  }
  const url = `http://127.0.0.1:${port}`;
  console.log('Quanah Tracker · Q区资源记录台 已启动');
  console.log(`地址：${url}`);
  console.log(`数据目录：${app.ledger.dataDir}`);
  console.log('按 Ctrl+C 结束本机服务。');
  if (shouldOpen) openBrowser(url);
  const shutdown = () => {
    app.server.close(() => {
      app.db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
if (invokedPath === modulePath) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
