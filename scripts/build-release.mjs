import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOSS_ICON_PLAN, FORGE_ICON_PLAN } from '../src/shared/gameIcons.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const releaseRoot = resolve(root, 'release');
const outDir = resolve(releaseRoot, 'QuanahTracker');
const require = createRequire(import.meta.url);
const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const version = String(packageJson.version);

function fail(message) {
  throw new Error(`[build-release] ${message}`);
}

function copyFile(source, destination) {
  if (!existsSync(source)) fail(`缺少文件：${relative(root, source)}`);
  mkdirSync(dirname(destination), { recursive: true });
  cpSync(source, destination);
}

function copyDirectory(source, destination) {
  if (!existsSync(source)) fail(`缺少目录：${relative(root, source)}`);
  mkdirSync(dirname(destination), { recursive: true });
  cpSync(source, destination, { recursive: true });
}

function findDependency(packageDir, name) {
  let current = packageDir;
  while (true) {
    const candidate = join(current, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  fail(`无法解析运行时依赖：${name}`);
}

function collectTesseractDependencies() {
  const start = realpathSync(require.resolve('tesseract.js/package.json'));
  const queue = [dirname(start)];
  const packages = new Map();
  while (queue.length > 0) {
    const dir = queue.shift();
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    if (pkg.name === 'opencollective-postinstall') continue;
    if (packages.has(pkg.name) && packages.get(pkg.name).dir !== dir) {
      fail(`运行时依赖存在多版本冲突：${pkg.name}`);
    }
    if (packages.has(pkg.name)) continue;
    packages.set(pkg.name, { dir, version: pkg.version });
    for (const dependency of Object.keys(pkg.dependencies ?? {})) {
      queue.push(findDependency(dir, dependency));
    }
  }
  return [...packages.entries()]
    .map(([name, value]) => ({ name, ...value }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const TESSERACT_CORE_FILES = [
  'package.json',
  'LICENSE',
  'index.js',
  // tesseract.js 的 Node worker 实际会按传参加载对应内核；同时保留 LSTM/non-LSTM 的
  // relaxed-SIMD、SIMD 与普通 CPU 回退，避免不同 CPU/上游版本选择不同文件。
  'tesseract-core-relaxedsimd-lstm.js',
  'tesseract-core-relaxedsimd-lstm.wasm',
  'tesseract-core-simd-lstm.js',
  'tesseract-core-simd-lstm.wasm',
  'tesseract-core-lstm.js',
  'tesseract-core-lstm.wasm',
  'tesseract-core-relaxedsimd.js',
  'tesseract-core-relaxedsimd.wasm',
  'tesseract-core-simd.js',
  'tesseract-core-simd.wasm',
  'tesseract-core.js',
  'tesseract-core.wasm',
];

function copyRuntimePackage(name, sourceDir, destinationRoot) {
  const destination = join(destinationRoot, name);
  if (name === 'tesseract.js-core') {
    mkdirSync(destination, { recursive: true });
    for (const fileName of TESSERACT_CORE_FILES) {
      copyFile(join(sourceDir, fileName), join(destination, fileName));
    }
    return;
  }
  if (name === 'tesseract.js') {
    copyDirectory(join(sourceDir, 'src'), join(destination, 'src'));
    for (const fileName of ['package.json', 'LICENSE.md']) {
      copyFile(join(sourceDir, fileName), join(destination, fileName));
    }
    return;
  }
  if (name === 'zlibjs') {
    copyFile(join(sourceDir, 'package.json'), join(destination, 'package.json'));
    copyFile(join(sourceDir, 'LICENSE'), join(destination, 'LICENSE'));
    // zlibjs 的 main 只指向该单文件浏览器 bundle；其余开发/备用构建不进入运行包。
    copyFile(join(sourceDir, 'bin', 'node-zlib.js'), join(destination, 'bin', 'node-zlib.js'));
    return;
  }
  mkdirSync(destination, { recursive: true });
  cpSync(sourceDir, destination, {
    recursive: true,
    filter(source) {
      const rel = relative(sourceDir, source).replaceAll(sep, '/');
      if (!rel) return true;
      return !/(^|\/)(tests?|docs|examples|\.github)(\/|$)/.test(rel);
    },
  });
}

function directorySize(path) {
  if (!existsSync(path)) return 0;
  const stat = statSync(path);
  if (stat.isFile()) return stat.size;
  let size = 0;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    size += directorySize(join(path, entry.name));
  }
  return size;
}

function toMb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function walkFiles(directory) {
  const files = [];
  if (!existsSync(directory)) return files;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

function pruneUnusedReleaseAssets() {
  const clientDir = join(outDir, 'dist', 'client');
  const aboutDir = join(clientDir, 'item-icons', 'about');
  // 运行中的关于区只引用压缩后的 PNG；JPG 是仓库里的设计副本，不进入发布包。
  rmSync(join(aboutDir, 'sponsor-code.jpg'), { force: true });
  const bossDir = join(clientDir, 'item-icons', 'boss');
  const activeBossFiles = new Set(
    BOSS_ICON_PLAN
      .filter((item) => item.file?.startsWith('boss/'))
      .map((item) => item.file.slice('boss/'.length)),
  );
  for (const entry of readdirSync(bossDir, { withFileTypes: true })) {
    if (entry.isFile() && !activeBossFiles.has(entry.name)) {
      rmSync(join(bossDir, entry.name), { force: true });
    }
  }
  // forge 目录保留全部历史装备图标，旧强化快照仍可显示；当前活动的 104 个图标也在其中。
  const activeForgeFiles = FORGE_ICON_PLAN
    .filter((item) => item.file.startsWith('forge/'))
    .map((item) => item.file.slice('forge/'.length));
  const missingForge = activeForgeFiles.filter(
    (fileName) => !existsSync(join(clientDir, 'item-icons', 'forge', fileName)),
  );
  if (missingForge.length > 0) fail(`发布包缺少活动强化图标：${missingForge.join(', ')}`);
}

function validateRelease() {
  const allowedTopLevel = new Set([
    'dist',
    'runtime',
    'LICENSE',
    '使用说明.txt',
    '启动QuanahTracker.cmd',
  ]);
  const actualTopLevel = readdirSync(outDir).sort();
  for (const entry of actualTopLevel) {
    if (!allowedTopLevel.has(entry)) fail(`发布包出现未列入白名单的顶层条目：${entry}`);
  }
  const allFiles = walkFiles(outDir);
  const forbidden = allFiles.filter((file) => {
    const rel = relative(outDir, file).replaceAll(sep, '/');
    return (
      /(^|\/)(tests?|test-results|playwright-report|docs|\.git|backups)(\/|$)/i.test(rel) ||
      /\.(log|sqlite3?|sqlite3-shm|sqlite3-wal|db|map)$/i.test(rel)
    );
  });
  if (forbidden.length > 0) {
    fail(`发布包包含禁止的个人/测试文件：${forbidden.slice(0, 5).join(', ')}`);
  }
  for (const critical of [
    'runtime/node.exe',
    'runtime/tessdata/eng.traineddata',
    'runtime/node_modules/tesseract.js/src/index.js',
    'runtime/node_modules/tesseract.js-core/tesseract-core-lstm.wasm',
    'dist/server.mjs',
    'dist/client/index.html',
    'dist/client/item-icons/about/sponsor-code.png',
    '启动QuanahTracker.cmd',
    '使用说明.txt',
  ]) {
    if (!existsSync(join(outDir, critical))) fail(`发布包缺少关键文件：${critical}`);
  }
  const launcher = readFileSync(join(outDir, '启动QuanahTracker.cmd'), 'utf8');
  if (/[A-Za-z]:\\/.test(launcher)) fail('启动脚本不能写死盘符或绝对路径。');
}

if (!existsSync(resolve(root, 'dist', 'server.mjs')) || !existsSync(resolve(root, 'dist', 'client', 'index.html'))) {
  fail('请先运行 build:web 与 build:server 生成 dist。');
}
if (!existsSync(resolve(root, 'runtime', 'node.exe'))) fail('缺少 runtime/node.exe。');

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

copyDirectory(resolve(root, 'dist'), join(outDir, 'dist'));
copyFile(resolve(root, '启动QuanahTracker.cmd'), join(outDir, '启动QuanahTracker.cmd'));
copyFile(resolve(root, 'LICENSE'), join(outDir, 'LICENSE'));

const runtimeOut = join(outDir, 'runtime');
mkdirSync(runtimeOut, { recursive: true });
copyFile(resolve(root, 'runtime', 'node.exe'), join(runtimeOut, 'node.exe'));
copyFile(resolve(root, 'runtime', 'NODE-LICENSE.txt'), join(runtimeOut, 'NODE-LICENSE.txt'));
copyFile(resolve(root, 'runtime', 'tessdata', 'eng.traineddata'), join(runtimeOut, 'tessdata', 'eng.traineddata'));

const dependencies = collectTesseractDependencies();
for (const pkg of dependencies) {
  copyRuntimePackage(pkg.name, pkg.dir, join(runtimeOut, 'node_modules'));
}

pruneUnusedReleaseAssets();
writeFileSync(
  join(outDir, '使用说明.txt'),
  [
    `Quanah Tracker v${version} · 本地服务 + 浏览器运行包`,
    '',
    '请先把整个 ZIP 完整解压到真实文件夹，再双击其中的“启动QuanahTracker.cmd”。',
    '不要在压缩包预览窗口里直接运行启动脚本，也不要只把脚本单独复制出来运行。',
    '解压后，启动脚本、dist 文件夹和 runtime 文件夹必须位于同一级目录。',
    '',
    '首次使用：双击“启动QuanahTracker.cmd”。本地服务只监听 127.0.0.1，并会用系统默认浏览器打开。',
    '关闭启动后的控制台窗口，或在“设置与备份 → 版本与更新”点击“退出本地服务”，都会停止本地 Node 服务。',
    '默认端口被占用时会自动选择本机空闲端口；同版本服务已经启动时会直接复用，不重复起多个进程。',
    '',
    '数据位置：默认 %LocalAppData%\\GMSRQ（首次启动自动创建空库）。不要删除或覆盖该目录及 backups。',
    '本发布包不包含任何数据库、个人备份、日志、测试截图、测试或源码。',
    '',
    '请把本工具放在游戏目录之外，不要与游戏注入工具、封包工具等混用。',
    '本工具不读取游戏内存、不注入、不拦截封包、不模拟键鼠、不安装全局钩子、不自动操作游戏。',
    '',
    '手动更新：',
    '  1. 关闭旧的控制台窗口。',
    '  2. 打开 https://wwayl.lanzouw.com/b0hehvzlg ，提取码 6666。',
    '  3. 下载并解压新包，覆盖程序文件（启动脚本、dist、runtime 等）。',
    '  4. 不要删除或覆盖本机数据目录 %LocalAppData%\\GMSRQ 与 backups；现有数据会自动保留。',
    '',
    '应用不会抓取蓝奏云、不做静默自动覆盖更新；无法自动检测版本时请前往蓝奏云下载最新版。',
    '',
    '致谢：支持作者 / 赞赏。赞赏完全自愿，不影响任何功能。',
    '',
  ].join('\r\n'),
  'utf8',
);

validateRelease();

const size = directorySize(outDir);
const staticSize = directorySize(join(outDir, 'dist', 'client', 'item-icons'));
console.log(`已生成轻量运行包：${relative(root, outDir)} （${toMb(size)}）`);
console.log(`  dist：${toMb(directorySize(join(outDir, 'dist')))}`);
console.log(`  runtime：${toMb(directorySize(runtimeOut))}（其中 OCR 依赖 ${toMb(directorySize(join(runtimeOut, 'node_modules')))}）`);
console.log(`  静态图标：${staticSize.toLocaleString()} bytes`);
console.log(`  测试/源码/开发依赖/真实数据：已排除（白名单校验通过）`);

// 额外生成可直接分发的 ZIP；ZIP 根直接放启动脚本、dist、runtime，避免解压后再套一层。
// Windows 自带 tar.exe 支持 -a 自动按扩展名选择 zip 格式。
const archivePath = join(releaseRoot, `QuanahTracker-${version}-win-x64.zip`);
rmSync(archivePath, { force: true });
const archiveEntries = readdirSync(outDir).sort();
const archive = spawnSync(
  'tar.exe',
  ['-a', '-c', '-f', archivePath, '-C', outDir, ...archiveEntries],
  { windowsHide: true, stdio: 'inherit' },
);
if (archive.status === 0 && existsSync(archivePath)) {
  const listing = spawnSync('tar.exe', ['-tf', archivePath], {
    windowsHide: true,
    encoding: 'utf8',
  });
  const names = listing.stdout.split(/\r?\n/).filter(Boolean);
  if (!names.includes('runtime/node.exe') || !names.includes('dist/server.mjs') || names.some((name) => name.startsWith('QuanahTracker/'))) {
    fail('ZIP 根必须直接包含同级 runtime/node.exe、dist 与启动脚本。');
  }
  console.log(`  分发压缩包：${relative(root, archivePath)}（${toMb(directorySize(archivePath))}）`);
} else {
  console.warn('  提示：未能生成 ZIP 分发包，但运行包目录已完整生成。');
}
