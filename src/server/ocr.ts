import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Worker } from 'tesseract.js';
import { MAX_QUANTITY } from '../shared/domain.ts';
import type { OcrExpResult } from '../shared/types.ts';

const DIGIT_EQ: Record<string, string> = {
  O: '0',
  o: '0',
  D: '0',
  Q: '0',
  I: '1',
  l: '1',
  i: '1',
  '|': '1',
  '!': '1',
  Z: '2',
  z: '2',
  S: '5',
  s: '5',
  B: '8',
  G: '6',
  b: '6',
  g: '9',
  q: '9',
};

function digitText(value: string): string {
  return [...value]
    .map((char) => DIGIT_EQ[char] ?? char)
    .join('');
}

/**
 * 从 OCR 文本提取经验数值与百分比。识别结果只作为截图导入的建议，
 * 界面上还会让玩家对照原图确认或修改后才写入现有资源。
 */
export function parseExpOcrText(rawValue: string): Pick<
  OcrExpResult,
  'expValue' | 'percentMillionths'
> {
  const raw = rawValue.replace(/\s+/g, ' ').trim();
  if (!raw) return { expValue: null, percentMillionths: null };

  let percentMillionths: number | null = null;
  const percentIndex = raw.lastIndexOf('%');
  if (percentIndex >= 0) {
    const head = raw.slice(0, percentIndex);
    const match = head.match(/([0-9OoDQIlizZsSBGbgq|!]+)[.,]([0-9OoDQIlizZsSBGbgq|!]+)[\s\])]*$/);
    if (match) {
      const whole = digitText(match[1]!);
      const fraction = digitText(match[2]!);
      if (/^\d+$/.test(whole) && /^\d+$/.test(fraction)) {
        const parsed =
          Number(whole) * 1_000_000 +
          Number((fraction + '000000').slice(0, 6));
        if (Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 100_000_000) {
          percentMillionths = parsed;
        }
      }
    }
  }

  let left = raw;
  const bracketIndex = raw.indexOf('[');
  if (bracketIndex >= 0) {
    left = raw.slice(0, bracketIndex);
  } else if (percentIndex >= 0) {
    left = raw
      .slice(0, percentIndex)
      .replace(/[0-9OoDQIlizZsSBGbgq|!]+\s*[.,]\s*[0-9OoDQIlizZsSBGbgq|!]+\s*$/, '');
  }
  const digits = digitText(left).replace(/[^0-9]/g, '');
  let expValue: number | null = null;
  if (digits && (/[0-9]/.test(left) || digits.length >= 2)) {
    const value = Number(digits);
    if (Number.isSafeInteger(value) && value >= 0 && value <= MAX_QUANTITY) {
      expValue = value;
    }
  }
  return { expValue, percentMillionths };
}

function findLangPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), 'runtime', 'tessdata'),
    resolve(here, '..', 'runtime', 'tessdata'),
    resolve(here, '..', '..', 'runtime', 'tessdata'),
  ];
  const found = candidates.find((candidate) =>
    existsSync(resolve(candidate, 'eng.traineddata')),
  );
  if (!found) {
    throw new Error(
      '找不到离线 OCR 模型 runtime/tessdata/eng.traineddata，请确认应用文件完整。',
    );
  }
  return found;
}

/**
 * Windows 复制/移动项目后，pnpm 顶层的 junction 可能被展开为普通目录，
 * 导致 tesseract.js 从顶层目录找不到同级的 regenerator-runtime 等依赖。
 * 优先从项目自带的 .pnpm 实体目录加载，不依赖工作目录或原安装路径。
 */
function findTesseractEntry(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  // 轻量发布包把精简后的 OCR 依赖放在 runtime/node_modules；开发环境也可直接命中顶层 node_modules。
  for (const candidate of [
    resolve(here, '..', 'runtime', 'node_modules', 'tesseract.js', 'src', 'index.js'),
    resolve(here, '..', 'node_modules', 'tesseract.js', 'src', 'index.js'),
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  const pnpmRoots = [
    resolve(here, '..', 'node_modules', '.pnpm'),
    resolve(here, '..', '..', 'node_modules', '.pnpm'),
  ];
  for (const pnpmRoot of pnpmRoots) {
    if (!existsSync(pnpmRoot)) continue;
    for (const entry of readdirSync(pnpmRoot)) {
      if (!entry.startsWith('tesseract.js@')) continue;
      const candidate = resolve(
        pnpmRoot,
        entry,
        'node_modules',
        'tesseract.js',
        'src',
        'index.js',
      );
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

type TesseractModule = {
  createWorker: typeof import('tesseract.js').createWorker;
  PSM: typeof import('tesseract.js').PSM;
};

let tesseractModule: TesseractModule | null = null;

function loadTesseract() {
  let loaded = tesseractModule;
  if (!loaded) {
    const projectRequire = createRequire(import.meta.url);
    const relocatedEntry = findTesseractEntry();
    loaded = relocatedEntry
      ? (projectRequire(relocatedEntry) as TesseractModule)
      : (projectRequire('tesseract.js') as TesseractModule);
    tesseractModule = loaded;
  }
  return loaded;
}

/**
 * 经验值截图 OCR。图片由浏览器先做提亮/二值化，再上传；这里在独立 worker 中识别。
 * 只使用英文数字模型，模型随应用放在 runtime/tessdata，不需要联网。
 */
export class ExpOcr {
  private workerPromise: Promise<Worker> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  private async worker(): Promise<Worker> {
    if (!this.workerPromise) {
      this.workerPromise = (async () => {
        const { createWorker, PSM } = loadTesseract();
        const worker = await createWorker('eng', 1, {
          langPath: findLangPath(),
          gzip: false,
          cacheMethod: 'none',
        });
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_LINE,
          tessedit_char_whitelist: '0123456789,.[]%',
          user_defined_dpi: '300',
        });
        return worker;
      })();
      this.workerPromise.catch(() => {
        this.workerPromise = null;
      });
    }
    return this.workerPromise;
  }

  async recognize(image: Buffer): Promise<OcrExpResult> {
    const run = this.queue.then(async () => {
      const worker = await this.worker();
      const result = await worker.recognize(image);
      const rawText = result.data.text.trim();
      return {
        rawText,
        ...parseExpOcrText(rawText),
        engine: 'Tesseract.js · eng（离线）',
      } satisfies OcrExpResult;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  async close(): Promise<void> {
    const promise = this.workerPromise;
    this.workerPromise = null;
    if (!promise) return;
    try {
      const worker = await promise;
      await worker.terminate();
    } catch {
      // worker 未成功启动时无需处理。
    }
  }
}
