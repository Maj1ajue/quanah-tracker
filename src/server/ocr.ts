import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Worker } from 'tesseract.js';
import { MAX_QUANTITY } from '../shared/domain.ts';
import type { BattleAnalysisOcrResult, OcrExpResult } from '../shared/types.ts';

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

function numericCandidate(value: string): number | null {
  const normalized = digitText(value).replace(/[^0-9]/g, '');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= MAX_QUANTITY
    ? parsed
    : null;
}

/** 数字不清时的建议值解析；只保留纯整数。 */
export function parseQuantityOcrText(rawValue: string): number | null {
  const text = rawValue.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const match = digitText(text).match(/[0-9][0-9,.\s]*/);
  if (!match) return null;
  return numericCandidate(match[0]);
}

/** Battle Duration 转秒：支持 HH:MM:SS、MM:SS、1h 2m 3s、3 min 25 sec 等写法。 */
export function parseDurationTextToSeconds(value: string): number | null {
  const text = value
    .toLowerCase()
    .replace(/[：]/g, ':')
    .replace(/[^0-9a-z:.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  const colon = text.match(/(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?/);
  if (colon) {
    const first = Number(colon[1]);
    const second = Number(colon[2]);
    const third = colon[3] === undefined ? null : Number(colon[3]);
    if (third !== null) {
      if (second > 59 || third > 59) return null;
      return first * 3600 + second * 60 + third;
    }
    if (second > 59) return null;
    return first * 60 + second;
  }
  let seconds = 0;
  let matched = false;
  const hours = text.match(/(\d+)\s*(?:h|hr|hrs|hour|hours)\b/);
  if (hours) {
    seconds += Number(hours[1]) * 3600;
    matched = true;
  }
  const minutes = text.match(/(\d+)\s*(?:m|min|mins|minute|minutes)\b/);
  if (minutes) {
    seconds += Number(minutes[1]) * 60;
    matched = true;
  }
  const secs = text.match(/(\d+)\s*(?:s|sec|secs|second|seconds)\b/);
  if (secs) {
    seconds += Number(secs[1]);
    matched = true;
  }
  if (!matched) return null;
  return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : null;
}

const BATTLE_LABELS = {
  duration: /battle\s*duration|(?:^|\s)duration\b/i,
  enemies: /enem(?:y|ies)\s*defeated|\bdefeated\b/i,
  exp: /\bexp\b[^a-z]{0,6}acquired|\bexp\s*acquired\b/i,
  mesos: /mesos?\s*acquired|\bmesos\b/i,
} as const;

/**
 * 从 Battle Analysis 截图的 OCR 原文读取四项：用时、击杀、经验、金币。
 * Total Damage / Average Damage / Average EXP 等无关项一律忽略；
 * 所有大数字都经数字字符清洗后转成纯整数，字段缺失时为 null，不阻塞手动录入。
 */
export function parseBattleAnalysisOcrText(rawValue: string): Pick<
  BattleAnalysisOcrResult,
  'battleDurationSeconds' | 'enemiesDefeated' | 'expAcquired' | 'mesosAcquired'
> {
  const lines = rawValue
    .split(/\r?\n/)
    .map((line) => line.replace(/[|]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
  const result: Pick<
    BattleAnalysisOcrResult,
    'battleDurationSeconds' | 'enemiesDefeated' | 'expAcquired' | 'mesosAcquired'
  > = {
    battleDurationSeconds: null,
    enemiesDefeated: null,
    expAcquired: null,
    mesosAcquired: null,
  };

  type Field = keyof typeof result;
  const targets: { key: Field; label: RegExp; rowKey: string; duration: boolean }[] = [
    { key: 'battleDurationSeconds', label: BATTLE_LABELS.duration, rowKey: 'duration', duration: true },
    { key: 'enemiesDefeated', label: BATTLE_LABELS.enemies, rowKey: 'enemies', duration: false },
    { key: 'expAcquired', label: BATTLE_LABELS.exp, rowKey: 'exp', duration: false },
    { key: 'mesosAcquired', label: BATTLE_LABELS.mesos, rowKey: 'mesos', duration: false },
  ];

  const readFrom = (text: string, duration: boolean): number | null => {
    if (duration) return parseDurationTextToSeconds(text);
    const token = text.trim().split(/\s+/)[0] ?? '';
    return numericCandidate(token);
  };

  for (const target of targets) {
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]!;
      const match = line.match(target.label);
      if (!match || match.index === undefined) continue;
      // 排除 Average EXP / Average Damage 等无关行（EXP 标签要求同时出现 acquired）。
      if (target.rowKey === 'exp' && /average/i.test(line)) continue;
      const afterLabel = line.slice(match.index + match[0].length).replace(/^[\s:=\-]+/, '');
      let value = afterLabel ? readFrom(afterLabel, target.duration) : null;
      if (value === null) {
        // 标签与数值分两行：最多向下看两行，遇到另一个标签则停止。
        for (let offset = 1; offset <= 2 && index + offset < lines.length; offset += 1) {
          const next = lines[index + offset]!;
          if (targets.some((item) => item.rowKey !== target.rowKey && item.label.test(next))) break;
          value = readFrom(next, target.duration);
          if (value !== null) break;
        }
      }
      if (value !== null) {
        result[target.key] = value;
        break;
      }
    }
  }
  return result;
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
  private workers: Partial<Record<'exp' | 'battle' | 'quantity', Promise<Worker>>> = {};
  private queue: Promise<unknown> = Promise.resolve();

  private async worker(kind: 'exp' | 'battle' | 'quantity'): Promise<Worker> {
    let promise = this.workers[kind];
    if (!promise) {
      promise = (async () => {
        const { createWorker, PSM } = loadTesseract();
        const worker = await createWorker('eng', 1, {
          langPath: findLangPath(),
          gzip: false,
          cacheMethod: 'none',
        });
        if (kind === 'battle') {
          await worker.setParameters({
            tessedit_pageseg_mode: PSM.AUTO,
            user_defined_dpi: '300',
          });
        } else {
          await worker.setParameters({
            tessedit_pageseg_mode: PSM.SINGLE_LINE,
            tessedit_char_whitelist:
              kind === 'exp' ? '0123456789,.[]%' : '0123456789,.',
            user_defined_dpi: '300',
          });
        }
        return worker;
      })();
      this.workers[kind] = promise;
      promise.catch(() => {
        delete this.workers[kind];
      });
    }
    return promise;
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async recognize(image: Buffer): Promise<OcrExpResult> {
    return this.enqueue(async () => {
      const worker = await this.worker('exp');
      const result = await worker.recognize(image);
      const rawText = result.data.text.trim();
      return {
        rawText,
        ...parseExpOcrText(rawText),
        engine: 'Tesseract.js · eng（离线）',
      } satisfies OcrExpResult;
    });
  }

  /** Battle Analysis 截图：整图识别文字标签与数值，结果在界面确认前不写入任何记录。 */
  async recognizeBattle(image: Buffer): Promise<BattleAnalysisOcrResult> {
    return this.enqueue(async () => {
      const worker = await this.worker('battle');
      const result = await worker.recognize(image);
      const rawText = result.data.text.trim();
      return {
        rawText,
        ...parseBattleAnalysisOcrText(rawText),
        engine: 'Tesseract.js · eng（离线）',
      } satisfies BattleAnalysisOcrResult;
    });
  }

  /** 背包槽位数量裁剪图：只读取整数数量，逗号 / 点 / 空白均清洗掉。 */
  async recognizeQuantities(images: Buffer[]): Promise<(number | null)[]> {
    return this.enqueue(async () => {
      const worker = await this.worker('quantity');
      const results: (number | null)[] = [];
      for (const image of images) {
        const result = await worker.recognize(image);
        results.push(parseQuantityOcrText(result.data.text.trim()));
      }
      return results;
    });
  }

  async close(): Promise<void> {
    const promises = Object.values(this.workers);
    this.workers = {};
    for (const promise of promises) {
      if (!promise) continue;
      try {
        const worker = await promise;
        await worker.terminate();
      } catch {
        // worker 未成功启动时无需处理。
      }
    }
  }
}
