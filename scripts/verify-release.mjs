import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const releaseDir = resolve(root, 'release', 'QuanahTracker');
const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const version = String(packageJson.version);
const archivePath = resolve(root, 'release', `QuanahTracker-${version}-win-x64.zip`);
const workRoot = resolve(tmpdir(), 'Quanah Tracker 发布验收 副本');
const extractRoot = join(workRoot, '程序 中文 空 格 副本');
const appDir = extractRoot;
const fakeLocalAppData = join(workRoot, 'Local App Data 验收副本');
const dataDir = join(fakeLocalAppData, 'GMSRQ');
const commandProcessor = process.env.ComSpec || 'cmd.exe';
const runtimeNode = join(appDir, 'runtime', 'node.exe');
const launcher = join(appDir, '启动QuanahTracker.cmd');
const startedChildren = new Set();

function fail(message) {
  throw new Error(`[verify-release] ${message}`);
}

function check(condition, message) {
  if (!condition) fail(message);
}

function log(message) {
  console.log(`✓ ${message}`);
}

async function freePort() {
  return await new Promise((resolvePort, reject) => {
    const server = createNetServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address !== 'object') {
        server.close();
        reject(new Error('无法取得空闲端口'));
        return;
      }
      const port = address.port;
      server.close(() => resolvePort(port));
    });
  });
}

function launchWithScript(port, localAppData) {
  const env = { ...process.env };
  for (const key of ['QUANAH_TRACKER_DATA_DIR', 'GMSRQ_DATA_DIR', 'QUANAH_TRACKER_PORT', 'GMSRQ_PORT']) {
    delete env[key];
  }
  Object.assign(env, {
    QUANAH_TRACKER_NO_BROWSER: '1',
    GMSRQ_NO_BROWSER: '1',
    LOCALAPPDATA: localAppData,
    QUANAH_TRACKER_PORT: String(port),
  });
  const child = spawn(
    commandProcessor,
    // cmd /S 会剥离最外层引号；路径含空格时需要再包一层，保留内层引号。
    ['/d', '/s', '/c', `""${launcher}""`],
    {
      cwd: appDir,
      env,
      windowsHide: true,
      windowsVerbatimArguments: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  startedChildren.add(child);
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdoutText = '';
  child.stderrText = '';
  child.stdout.on('data', (chunk) => { child.stdoutText += chunk; });
  child.stderr.on('data', (chunk) => { child.stderrText += chunk; });
  child.once('exit', () => startedChildren.delete(child));
  return child;
}

function waitForExit(child, timeoutMs = 10000) {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode);
  return new Promise((resolveExit, reject) => {
    const timer = setTimeout(() => reject(new Error('等待子进程退出超时')), timeoutMs);
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolveExit(code);
    });
  });
}

async function getJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: options.signal ?? AbortSignal.timeout(6000),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) fail(`${options.method ?? 'GET'} ${url} -> ${response.status} ${text.slice(0, 200)}`);
  return data;
}

function writeJson(base, path, method, body) {
  return getJson(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify(body ?? {}),
  });
}

async function waitForHealth(port, child, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      fail(`服务提前退出：\n${child.stdoutText}\n${child.stderrText}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
        signal: AbortSignal.timeout(500),
      });
      if (response.ok) return await response.json();
    } catch {
      // 继续等待服务开始监听。
    }
    await sleep(120);
  }
  fail(`等待服务启动超时：\n${child.stdoutText}\n${child.stderrText}`);
}

async function assertPortClosed(port) {
  try {
    await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(500),
    });
    fail(`服务退出后端口 ${port} 仍可访问`);
  } catch (error) {
    if (error instanceof Error && error.message.includes('仍可访问')) throw error;
  }
}

try {
  check(existsSync(archivePath), '请先运行 pnpm build:release 生成 ZIP 分发包');
  rmSync(workRoot, { recursive: true, force: true });
  mkdirSync(extractRoot, { recursive: true });
  const extraction = spawnSync(
    'tar.exe',
    ['-xf', archivePath, '-C', extractRoot],
    { windowsHide: true, encoding: 'utf8' },
  );
  check(extraction.status === 0, `从 ZIP 解压失败：${extraction.stderr || extraction.stdout}`);
  for (const sibling of ['runtime/node.exe', 'dist/server.mjs', 'dist/client/index.html', '启动QuanahTracker.cmd']) {
    check(existsSync(join(appDir, sibling)), `ZIP 解压后缺少同级文件：${sibling}`);
  }
  check(existsSync(launcher), '发布包缺少启动脚本');
  check(!existsSync(dataDir), '测试数据目录必须在启动前为空');
  log(`ZIP 已解压到含空格/中文/副本的隔离目录：${appDir}`);

  const port = await freePort();
  const child = launchWithScript(port, fakeLocalAppData);
  const health = await waitForHealth(port, child);
  check(health.app === 'gmsrq' && health.version === version, '发布包健康检查版本不匹配');
  check(resolve(health.dataDir).toLowerCase() === resolve(dataDir).toLowerCase(), '发布包未使用预期的空数据目录');
  const base = `http://127.0.0.1:${port}`;
  log(`空数据目录启动成功：${base}，版本 ${version}`);

  const second = launchWithScript(port, fakeLocalAppData);
  const secondCode = await waitForExit(second, 10000);
  check(secondCode === 0, '同版本重复启动脚本未正常退出');
  check(second.stdoutText.includes('已经在本机运行'), '同版本重复启动没有复用已运行服务');
  check((await getJson(`${base}/api/health`)).ok, '同版本重复启动后原服务不可用');
  log('同版本再次启动复用现有服务，没有重复起进程');

  const initialCatalog = await getJson(`${base}/api/catalog`);
  const initialEquipment = await getJson(`${base}/api/forge/equipment`);
  const initialSessions = await getJson(`${base}/api/sessions`);
  const initialInventory = await getJson(`${base}/api/inventory`);
  const initialLedger = await getJson(`${base}/api/inventory/ledger`);
  check(initialCatalog.resources.length === 35, '初始资源目录数量不是 35');
  check(initialEquipment.equipment.length === 107, '初始装备池不是 107 件');
  check(initialSessions.sessions.length === 0, '新数据目录不是空记录');
  check(initialInventory.entries.length === 0, '新数据目录不是空库存');
  check(initialLedger.entries.length === 35, '初始资源台账未覆盖全部资源');
  log('空数据初始化：35 资源、107 装备、空记录、空库存、35 条只读台账');

  const hunt = await writeJson(base, '/api/sessions', 'POST', {
    activity: 'hunt', sceneId: 'stage-1-1', modeId: 'mode-solo',
    durationSeconds: 600, roundingStepSeconds: 10, rateDecimals: 2,
  });
  await writeJson(base, `/api/sessions/${hunt.id}/loot`, 'PUT', {
    entries: [
      { resourceId: 'mesos', quantity: 100 },
      { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 2 },
      { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
      { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 4 },
    ],
    dismantleTotalSingleQcoin: 20,
  });
  await writeJson(base, `/api/sessions/${hunt.id}/finalize`, 'POST');
  log('刷怪记录 + 多规格 Q币 + 分解结算成功');

  const tower = await writeJson(base, '/api/sessions', 'POST', {
    activity: 'tower', roundingStepSeconds: 1, rateDecimals: 2,
  });
  await writeJson(base, `/api/sessions/${tower.id}/loot`, 'PUT', {
    entries: [{ resourceId: 'prismatic-jewel-gem', quantity: 5 }],
  });
  await sleep(1100);
  await writeJson(base, `/api/sessions/${tower.id}/stop`, 'POST');
  await writeJson(base, `/api/sessions/${tower.id}`, 'PATCH', { floorStart: 1, floorEnd: 3 });
  await writeJson(base, `/api/sessions/${tower.id}/finalize`, 'POST');
  log('爬塔记录 + 彩宝石结算成功');

  await writeJson(base, '/api/inventory', 'PATCH', {
    entries: [
      { resourceId: 'silver-ticket', quantity: 10 },
      { resourceId: 'gold-ticket', quantity: 10 },
      { resourceId: 'mapae-fragment', quantity: 10 },
    ],
  });
  const boss = await writeJson(base, '/api/boss', 'POST', {
    bossId: 'will', difficulty: 'hard', clears: 2, ticketsUsed: 3,
    note: '发布包验收', entries: [
      { resourceId: 'twilight-mark', quantity: 2, dropClears: 1 },
      { resourceId: 'prismatic-jewel-gem', quantity: 7, dropClears: 2 },
    ],
  });
  await writeJson(base, `/api/boss/${boss.id}/finalize`, 'POST');
  const bossStats = await getJson(`${base}/api/boss/stats`);
  check(bossStats.global.clears === 2 && bossStats.global.silverTickets === 3, 'BOSS 统计结果不符合预期');
  log('BOSS 待确认 → 确认结算 → 掉率统计成功');

  const equipment = (await getJson(`${base}/api/forge/equipment`)).equipment;
  const hat = equipment.find((item) => item.name === '永恒法师帽子');
  check(Boolean(hat), '发布包缺少永恒法师帽子');
  const forge = await writeJson(base, '/api/forge/records', 'POST', {
    equipmentId: hat.id, type: 'star',
    nodes: [{ name: '16星', remaining: 430 }], note: '发布包验收',
  });
  check(forge.totalConsumed === 20, '强化扣减不符合预期');
  const forgeStats = await getJson(`${base}/api/forge/stats`);
  check(forgeStats.global.qcoin === 20, '强化统计不符合预期');
  const stats = await getJson(`${base}/api/stats`);
  check(stats.groups.length === 2, '刷怪/爬塔统计分组数量不符合预期');
  const ledger = await getJson(`${base}/api/inventory/ledger`);
  const qcoin = ledger.entries.find((entry) => entry.resourceId === 'qcoin');
  check(qcoin.totalAcquired === 450 && qcoin.totalConsumed === 20 && qcoin.currentQuantity === 430, '资源总获取/总消耗/当前库存不符合预期');
  log('装备强化、统计和资源三项台账成功');

  for (const path of [
    '/item-icons/endless-terror.png',
    '/item-icons/hologram-endless-terror.png',
    '/item-icons/boss/magic-eyepatch.png',
    '/item-icons/about/sponsor-code.png',
  ]) {
    const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(5000) });
    check(response.status === 200 && response.headers.get('content-type')?.startsWith('image/'), `图标不可用：${path}`);
    await response.arrayBuffer();
  }
  log('BOSS/全息/资源/赞赏码静态图标可访问');

  const ocrImage = readFileSync(resolve(root, 'tests', 'fixtures', 'exp-sample.png')).toString('base64');
  let ocr;
  try {
    ocr = await getJson(`${base}/api/ocr/exp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ imageDataUrl: `data:image/png;base64,${ocrImage}` }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (error) {
    console.error('OCR 失败时服务输出：\n', child.stdoutText, '\n', child.stderrText);
    throw error;
  }
  // 原始小图未经过浏览器端提亮/二值化，允许经验值为空；关键是精简 runtime 的 Tesseract worker 已真实运行并返回。
  check(
    typeof ocr.rawText === 'string' && String(ocr.engine ?? '').includes('Tesseract.js'),
    `精简 runtime 的 OCR 未正常运行：${JSON.stringify(ocr).slice(0, 200)}`,
  );
  log('精简 runtime + tessdata 的离线 OCR 可用');

  const backup = await getJson(`${base}/api/backup`);
  check(backup.format === 'gmsrq-backup', '备份文件格式异常');
  await writeJson(base, '/api/inventory', 'PATCH', { entries: [{ resourceId: 'mesos', quantity: 999 }] });
  const restored = await writeJson(base, '/api/restore', 'POST', backup);
  const afterRestore = await getJson(`${base}/api/inventory`);
  check(restored.restored === true, '备份恢复未成功');
  check(afterRestore.entries.find((entry) => entry.resourceId === 'mesos')?.quantity === 100, '备份恢复后库存未回滚');
  log('完整备份与恢复成功');

  await writeJson(base, '/api/data/reset', 'POST', { confirmation: '清除' });
  const afterResetSessions = await getJson(`${base}/api/sessions`);
  const afterResetInventory = await getJson(`${base}/api/inventory`);
  check(afterResetSessions.sessions.length === 0 && afterResetInventory.entries.length === 0, '清除所有数据不完整');
  log('清除所有数据成功并恢复空初始状态');

  const shutdown = await writeJson(base, '/api/shutdown', 'POST', {});
  check(shutdown.ok === true && shutdown.shuttingDown === true, '退出接口返回异常');
  const exitCode = await waitForExit(child, 10000);
  check(exitCode === 0, `退出后启动脚本返回码异常：${exitCode}`);
  await assertPortClosed(port);
  const psCheck = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-Command', '@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $env:QT_NODE_PATH }).Count'],
    { env: { ...process.env, QT_NODE_PATH: runtimeNode }, encoding: 'utf8', timeout: 15000 },
  );
  check(Number(psCheck.stdout.trim()) === 0, `退出后仍有运行该发布包 Node 的进程：${psCheck.stdout.trim()}`);
  log('退出本地服务后端口关闭、脚本退出码 0、无残留 Node 进程');

  const blockedPort = await freePort();
  const blocker = createNetServer();
  const blockerSockets = new Set();
  blocker.on('connection', (socket) => {
    blockerSockets.add(socket);
    socket.on('close', () => blockerSockets.delete(socket));
  });
  await new Promise((resolveListen, reject) => {
    blocker.once('error', reject);
    blocker.listen(blockedPort, '127.0.0.1', resolveListen);
  });
  const fallbackLocal = join(workRoot, 'Local App Data 端口冲突副本');
  const fallback = launchWithScript(blockedPort, fallbackLocal);
  let fallbackPort = null;
  try {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline && fallbackPort === null) {
      if (fallback.exitCode !== null) fail(`端口冲突回退启动提前退出：\n${fallback.stdoutText}\n${fallback.stderrText}`);
      const match = fallback.stdoutText.match(/地址：http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) fallbackPort = Number(match[1]);
      else await sleep(120);
    }
    check(fallbackPort !== null && fallbackPort !== blockedPort, '端口被占用时未自动选择空闲端口');
    const fallbackHealth = await getJson(`http://127.0.0.1:${fallbackPort}/api/health`);
    check(fallbackHealth.app === 'gmsrq', '自动端口上的服务健康检查失败');
    await writeJson(`http://127.0.0.1:${fallbackPort}`, '/api/shutdown', 'POST', {});
    check((await waitForExit(fallback, 10000)) === 0, '自动端口实例退出失败');
    await assertPortClosed(fallbackPort);
    log(`端口被占用时自动改用本机空闲端口 ${fallbackPort}`);
  } finally {
    for (const socket of blockerSockets) socket.destroy();
    await new Promise((resolveClose) => blocker.close(() => resolveClose()));
  }

  log(`真实数据目录未传入；本次验收数据均在隔离目录：${workRoot}`);
  log('发布包验收全部通过');
} finally {
  for (const child of [...startedChildren]) {
    if (child.exitCode === null) {
      spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    }
  }
  await sleep(400);
  try {
    rmSync(workRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  } catch (error) {
    console.warn(`[verify-release] 清理临时目录时遇到占用：${error.message}`);
  }
}
