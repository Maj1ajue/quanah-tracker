import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import type { CatalogResponse, ResourceView } from '../../shared/types.ts';
import { api, errorMessage } from '../api.ts';
import { readPlainScreenshot } from '../battleImport.ts';
import { Icon } from '../icons.tsx';
import { Modal, useToast } from '../ui.tsx';
import { normalizeCountInput, parseCountInput } from '../utils.ts';
import { lootKey } from '../loot.ts';

export interface BackpackRecognizedItem {
  resourceId: string;
  variantId: string | null;
  quantity: number;
}

interface BackpackRow {
  key: string;
  row: number;
  col: number;
  resourceId: string;
  variantId: string | null;
  quantity: string;
  score: number | null;
  included: boolean;
  note: string;
  thumb: string;
}

interface Template {
  resource: ResourceView;
  mask: number[];
  vector: number[];
  norm: number;
}

const MATCH_SIZE = 32;
const MATCH_THRESHOLD = 0.42;

function iconUrl(icon: string): string {
  return icon.startsWith('/') ? icon : `/item-icons/${icon}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('无法读取物品图标。'));
    image.src = src;
  });
}

/**
 * 背包截图识别确认区：按网格切槽位 → 本地 item-icons 模板匹配 → 本机离线 OCR 数量 →
 * 可编辑确认后由父组件写入表单。仅在本机浏览器 + 本机 OCR 中处理，不请求外网。
 */
export function BackpackImport({
  catalog,
  allowedResourceIds,
  onApply,
  triggerLabel = '背包截图识别',
  disabled = false,
}: {
  catalog: CatalogResponse;
  allowedResourceIds: string[];
  onApply: (items: BackpackRecognizedItem[]) => void | Promise<void>;
  triggerLabel?: string;
  disabled?: boolean;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<{
    bitmap: ImageBitmap;
    originalUrl: string;
    width: number;
    height: number;
  } | null>(null);
  const [columns, setColumns] = useState('8');
  const [rows, setRows] = useState('6');
  const [offsetX, setOffsetX] = useState('0');
  const [offsetY, setOffsetY] = useState('0');
  const [busy, setBusy] = useState(false);
  const [recognizing, setRecognizing] = useState(false);
  const [rowsResult, setRowsResult] = useState<BackpackRow[]>([]);
  const [skippedEmpty, setSkippedEmpty] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const allowed = useMemo(() => new Set(allowedResourceIds), [allowedResourceIds]);
  const hidden = useMemo(
    () => new Set(catalog.settings.hiddenResourceIds),
    [catalog.settings.hiddenResourceIds],
  );
  const resourceMap = useMemo(
    () => new Map(catalog.resources.map((resource) => [resource.id, resource])),
    [catalog.resources],
  );
  const allowedResources = useMemo(
    () => catalog.resources.filter((resource) => allowed.has(resource.id)),
    [catalog.resources, allowed],
  );
  const templateResources = useMemo(
    () =>
      catalog.resources.filter(
        (resource) => resource.icon !== null && resource.id !== 'exp',
      ),
    [catalog.resources],
  );
  const grid = useMemo(() => {
    const c = Math.max(1, Math.min(16, Number(columns) || 8));
    const r = Math.max(1, Math.min(16, Number(rows) || 6));
    const ox = Math.max(0, Number(offsetX) || 0);
    const oy = Math.max(0, Number(offsetY) || 0);
    return { columns: c, rows: r, offsetX: ox, offsetY: oy };
  }, [columns, rows, offsetX, offsetY]);

  function releaseSource() {
    if (source) {
      source.bitmap.close();
      URL.revokeObjectURL(source.originalUrl);
    }
    setSource(null);
    setRowsResult([]);
    setSkippedEmpty(0);
    setError(null);
  }

  function closeDialog() {
    releaseSource();
    setOpen(false);
  }

  async function useFile(file: File) {
    setBusy(true);
    setError(null);
    try {
      const { originalUrl, bitmap } = await readPlainScreenshot(file);
      if (source) {
        source.bitmap.close();
        URL.revokeObjectURL(source.originalUrl);
      }
      setSource({
        bitmap,
        originalUrl,
        width: bitmap.width,
        height: bitmap.height,
      });
      setRowsResult([]);
      setSkippedEmpty(0);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void useFile(file);
  }

  async function pasteFromClipboard() {
    if (!navigator.clipboard?.read) {
      toast('当前浏览器不支持读取剪贴板，请上传截图，或打开确认区后按 Ctrl+V。', 'info');
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((value) => value.startsWith('image/'));
        if (!type) continue;
        const blob = await item.getType(type);
        setOpen(true);
        await useFile(new File([blob], 'clipboard.png', { type }));
        return;
      }
      toast('剪贴板里没有图片。', 'info');
    } catch {
      toast('无法读取剪贴板；请上传截图，或打开确认区后按 Ctrl+V。', 'info');
    }
  }

  // 弹窗打开时捕获粘贴事件：先于页面上其它 OCR 的粘贴监听处理，避免重复响应。
  useEffect(() => {
    if (!open) return;
    const onPaste = (event: ClipboardEvent) => {
      const item = [...(event.clipboardData?.items ?? [])].find(
        (entry) => entry.kind === 'file' && entry.type.startsWith('image/'),
      );
      if (!item) return;
      const file = item.getAsFile();
      if (!file) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void useFile(file);
    };
    window.addEventListener('paste', onPaste, true);
    return () => window.removeEventListener('paste', onPaste, true);
  }, [open, source]);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !open || !source) return;
    const maxWidth = 720;
    const displayScale = Math.min(1, maxWidth / source.width);
    const displayWidth = Math.max(1, Math.round(source.width * displayScale));
    const displayHeight = Math.max(1, Math.round(source.height * displayScale));
    canvas.width = displayWidth;
    canvas.height = displayHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, displayWidth, displayHeight);
    ctx.drawImage(source.bitmap, 0, 0, displayWidth, displayHeight);
    ctx.strokeStyle = 'rgba(255, 214, 90, 0.9)';
    ctx.lineWidth = 1;
    const cellW = (source.width - grid.offsetX) / grid.columns;
    const cellH = (source.height - grid.offsetY) / grid.rows;
    for (let col = 0; col <= grid.columns; col += 1) {
      const x = (grid.offsetX + col * cellW) * displayScale;
      ctx.beginPath();
      ctx.moveTo(x, grid.offsetY * displayScale);
      ctx.lineTo(x, displayHeight);
      ctx.stroke();
    }
    for (let row = 0; row <= grid.rows; row += 1) {
      const y = (grid.offsetY + row * cellH) * displayScale;
      ctx.beginPath();
      ctx.moveTo(grid.offsetX * displayScale, y);
      ctx.lineTo(displayWidth, y);
      ctx.stroke();
    }
  }, [open, source, grid]);

  function resetResult() {
    setRowsResult([]);
    setSkippedEmpty(0);
    setError(null);
  }

  async function runRecognition() {
    if (!source) return;
    setRecognizing(true);
    setError(null);
    const { bitmap, width, height } = source;
    const cellW = (width - grid.offsetX) / grid.columns;
    const cellH = (height - grid.offsetY) / grid.rows;
    if (cellW < 12 || cellH < 12) {
      setError('网格过大或边距过大，切出的槽位太小。请调整列数 / 行数 / 边距。');
      setRecognizing(false);
      return;
    }
    try {
      const sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = width;
      sourceCanvas.height = height;
      const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
      if (!sourceCtx) throw new Error('浏览器无法创建 canvas。');
      sourceCtx.drawImage(bitmap, 0, 0);
      const fullImage = sourceCtx.getImageData(0, 0, width, height);
      const data = fullImage.data;

      const templates: Template[] = [];
      for (const resource of templateResources) {
        if (!resource.icon) continue;
        try {
          const image = await loadImage(iconUrl(resource.icon));
          const canvas = document.createElement('canvas');
          canvas.width = MATCH_SIZE;
          canvas.height = MATCH_SIZE;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) continue;
          ctx.clearRect(0, 0, MATCH_SIZE, MATCH_SIZE);
          ctx.drawImage(image, 0, 0, MATCH_SIZE, MATCH_SIZE);
          const pixels = ctx.getImageData(0, 0, MATCH_SIZE, MATCH_SIZE).data;
          const mask: number[] = [];
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          for (let index = 0; index < MATCH_SIZE * MATCH_SIZE; index += 1) {
            if (pixels[index * 4 + 3]! > 40) {
              mask.push(index);
              sumR += pixels[index * 4]!;
              sumG += pixels[index * 4 + 1]!;
              sumB += pixels[index * 4 + 2]!;
            }
          }
          if (mask.length < 40) continue;
          const meanR = sumR / mask.length;
          const meanG = sumG / mask.length;
          const meanB = sumB / mask.length;
          const vector: number[] = [];
          let sumSquares = 0;
          for (const index of mask) {
            const r = pixels[index * 4]! - meanR;
            const g = pixels[index * 4 + 1]! - meanG;
            const b = pixels[index * 4 + 2]! - meanB;
            vector.push(r, g, b);
            sumSquares += r * r + g * g + b * b;
          }
          if (sumSquares <= 0) continue;
          templates.push({ resource, mask, vector, norm: Math.sqrt(sumSquares) });
        } catch {
          // 单个图标载入失败时跳过该模板，其余物品仍可匹配。
        }
      }

      const slotCanvas = document.createElement('canvas');
      slotCanvas.width = MATCH_SIZE;
      slotCanvas.height = MATCH_SIZE;
      const slotCtx = slotCanvas.getContext('2d', { willReadFrequently: true });
      if (!slotCtx) throw new Error('浏览器无法创建槽位画布。');
      const thumbCanvas = document.createElement('canvas');
      const quantityCanvas = document.createElement('canvas');
      const quantityCtx = quantityCanvas.getContext('2d', { willReadFrequently: true });
      if (!quantityCtx) throw new Error('浏览器无法创建数量裁剪画布。');

      const recognized: {
        key: string;
        row: number;
        col: number;
        resourceId: string;
        score: number | null;
        thumb: string;
        quantityCrop: string;
        note: string;
      }[] = [];
      let emptyCount = 0;

      for (let row = 0; row < grid.rows; row += 1) {
        for (let col = 0; col < grid.columns; col += 1) {
          const x = Math.round(grid.offsetX + col * cellW);
          const y = Math.round(grid.offsetY + row * cellH);
          const w = Math.round(cellW);
          const h = Math.round(cellH);
          if (w < 8 || h < 8) continue;
          // 以槽位内沿一圈的中位亮度判断是否有物品：空槽位几乎只有均匀底色。
          const border: number[] = [];
          const inset = Math.max(2, Math.round(Math.min(w, h) * 0.1));
          for (let sx = x + inset; sx < x + w - inset; sx += Math.max(1, Math.round(w / 12))) {
            border.push(luminanceAt(data, width, sx, y + inset));
            border.push(luminanceAt(data, width, sx, y + h - inset - 1));
          }
          for (let sy = y + inset; sy < y + h - inset; sy += Math.max(1, Math.round(h / 12))) {
            border.push(luminanceAt(data, width, x + inset, sy));
            border.push(luminanceAt(data, width, x + w - inset - 1, sy));
          }
          border.sort((a, b) => a - b);
          const bgLum = border[Math.floor(border.length / 2)] ?? 128;
          let different = 0;
          let counted = 0;
          const step = Math.max(1, Math.round(Math.min(w, h) / 22));
          for (let sy = y + inset; sy < y + h - inset; sy += step) {
            for (let sx = x + inset; sx < x + w - inset; sx += step) {
              counted += 1;
              if (Math.abs(luminanceAt(data, width, sx, sy) - bgLum) > 42) different += 1;
            }
          }
          if (counted === 0 || different / counted < 0.06) {
            emptyCount += 1;
            continue;
          }

          // 槽位缩成 32×32 后与本地 item-icons 模板做归一化相关性匹配。
          const innerPad = Math.max(2, Math.round(Math.min(w, h) * 0.08));
          slotCtx.clearRect(0, 0, MATCH_SIZE, MATCH_SIZE);
          slotCtx.drawImage(
            sourceCanvas,
            x + innerPad,
            y + innerPad,
            Math.max(4, w - innerPad * 2),
            Math.max(4, h - innerPad * 2),
            0,
            0,
            MATCH_SIZE,
            MATCH_SIZE,
          );
          const slotPixels = slotCtx.getImageData(0, 0, MATCH_SIZE, MATCH_SIZE).data;
          let best: { template: Template; score: number } | null = null;
          for (const template of templates) {
            let sumR = 0;
            let sumG = 0;
            let sumB = 0;
            for (const index of template.mask) {
              sumR += slotPixels[index * 4]!;
              sumG += slotPixels[index * 4 + 1]!;
              sumB += slotPixels[index * 4 + 2]!;
            }
            const count = template.mask.length;
            const meanR = sumR / count;
            const meanG = sumG / count;
            const meanB = sumB / count;
            let dot = 0;
            let squares = 0;
            for (let maskIndex = 0; maskIndex < count; maskIndex += 1) {
              const index = template.mask[maskIndex]!;
              const r = slotPixels[index * 4]! - meanR;
              const g = slotPixels[index * 4 + 1]! - meanG;
              const b = slotPixels[index * 4 + 2]! - meanB;
              dot += r * template.vector[maskIndex * 3]! + g * template.vector[maskIndex * 3 + 1]! + b * template.vector[maskIndex * 3 + 2]!;
              squares += r * r + g * g + b * b;
            }
            if (squares <= 0) continue;
            const score = dot / (template.norm * Math.sqrt(squares));
            if (!best || score > best.score) best = { template, score };
          }

          thumbCanvas.width = Math.min(64, w);
          thumbCanvas.height = Math.min(64, h);
          const thumbCtx = thumbCanvas.getContext('2d');
          thumbCtx?.drawImage(sourceCanvas, x, y, w, h, 0, 0, thumbCanvas.width, thumbCanvas.height);
          const thumb = thumbCanvas.toDataURL('image/png');

          // 数量区域：槽位右下角；放大并转成深字浅底后交给本机 OCR。
          const qx = x + Math.round(w * 0.42);
          const qy = y + Math.round(h * 0.5);
          const qw = Math.max(4, x + w - qx);
          const qh = Math.max(4, y + h - qy);
          const qScale = Math.max(2, Math.min(5, Math.round(72 / Math.max(qw, qh))));
          quantityCanvas.width = qw * qScale;
          quantityCanvas.height = qh * qScale;
          quantityCtx.imageSmoothingEnabled = true;
          quantityCtx.imageSmoothingQuality = 'high';
          quantityCtx.drawImage(sourceCanvas, qx, qy, qw, qh, 0, 0, quantityCanvas.width, quantityCanvas.height);
          const qImage = quantityCtx.getImageData(0, 0, quantityCanvas.width, quantityCanvas.height);
          let lumSum = 0;
          const qData = qImage.data;
          for (let index = 0; index < qData.length; index += 4) {
            lumSum += qData[index]! * 0.299 + qData[index + 1]! * 0.587 + qData[index + 2]! * 0.114;
          }
          const qInvert = lumSum / Math.max(1, qData.length / 4) < 128;
          for (let index = 0; index < qData.length; index += 4) {
            const gray = qData[index]! * 0.299 + qData[index + 1]! * 0.587 + qData[index + 2]! * 0.114;
            const value = Math.max(0, Math.min(255, (qInvert ? 255 - gray : gray)));
            qData[index] = value;
            qData[index + 1] = value;
            qData[index + 2] = value;
            qData[index + 3] = 255;
          }
          quantityCtx.putImageData(qImage, 0, 0);

          const matched =
            best && best.score >= MATCH_THRESHOLD ? best : null;
          recognized.push({
            key: `${row}-${col}`,
            row,
            col,
            resourceId: matched?.template.resource.id ?? '',
            score: matched ? Math.round(matched.score * 1000) / 1000 : null,
            thumb,
            quantityCrop: quantityCanvas.toDataURL('image/png'),
            note: matched ? '' : '未匹配图标，可手动选择物品',
          });
        }
      }

      let quantities: (number | null)[] = recognized.map(() => null);
      if (recognized.length > 0) {
        try {
          const response = await api<{ quantities: (number | null)[] }>(
            '/api/ocr/quantities',
            {
              method: 'POST',
              body: { images: recognized.map((item) => item.quantityCrop) },
            },
          );
          quantities = recognized.map((_, index) => response.quantities[index] ?? null);
        } catch (caught) {
          setError(`数量识别失败：${errorMessage(caught)}；可先手动补填数量。`);
        }
      }

      let nextRows: BackpackRow[] = recognized.map((item, index) => {
        const allowedHere =
          item.resourceId !== '' &&
          allowed.has(item.resourceId) &&
          !hidden.has(item.resourceId);
        const hiddenOrBlocked =
          item.resourceId !== '' &&
          (!allowedHere || hidden.has(item.resourceId));
        const quantity = quantities[index];
        return {
          key: item.key,
          row: item.row,
          col: item.col,
          resourceId: item.resourceId,
          variantId: null,
          quantity: quantity === null ? '' : String(quantity),
          score: item.score,
          included: allowedHere && quantity !== null,
          note: hiddenOrBlocked
            ? hidden.has(item.resourceId)
              ? '已隐藏，已跳过'
              : '不适用于当前表单，已跳过'
            : item.note || (quantity === null ? '数字不清，请手动补填' : ''),
          thumb: item.thumb,
        };
      });

      // Q币三种规格共用同一图标：同一图标多槽位时按行优先顺序映射 单颗 → ×10 → ×100；
      // 仅出现 1–2 个槽位（或超过 3 个的额外槽位）时由用户在确认区指定规格。
      const qcoinRows = nextRows.filter((row) => row.resourceId === 'qcoin');
      qcoinRows.forEach((row, index) => {
        if (qcoinRows.length === 3) {
          row.variantId = ['qcoin-1', 'qcoin-10', 'qcoin-100'][index] ?? null;
        } else if (qcoinRows.length > 3 && index < 3) {
          row.variantId = ['qcoin-1', 'qcoin-10', 'qcoin-100'][index] ?? null;
        } else {
          row.variantId = null;
          if (!row.note) row.note = '请选择 Q币规格';
        }
      });
      nextRows = nextRows.map((row) => {
        if (row.resourceId !== 'qcoin' || row.variantId !== null) return row;
        return {
          ...row,
          included: false,
          note: row.note.includes('请选择 Q币规格') ? row.note : '请选择 Q币规格',
        };
      });
      setRowsResult(nextRows);
      setSkippedEmpty(emptyCount);
      if (nextRows.length === 0) {
        setError('没有识别到已放置物品的槽位；请调整网格列数 / 行数 / 边距后重试，或手动填写。');
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setRecognizing(false);
    }
  }

  function updateRow(key: string, patch: Partial<BackpackRow>) {
    setRowsResult((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function changeRowResource(key: string, resourceId: string) {
    setRowsResult((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        const blocked = !allowed.has(resourceId) || hidden.has(resourceId);
        return {
          ...row,
          resourceId,
          variantId: null,
          included:
            resourceId === 'qcoin' ? false : blocked ? false : row.included,
          note:
            resourceId === 'qcoin'
              ? '请选择 Q币规格'
              : blocked
                ? '不适用于当前表单，已跳过'
                : '',
        };
      }),
    );
  }

  async function applyRows() {
    setError(null);
    const includedRows = rowsResult.filter((row) => row.included);
    if (includedRows.length === 0) {
      setError('请至少勾选一条有效识别结果。');
      return;
    }
    const aggregated = new Map<string, BackpackRecognizedItem>();
    for (const row of includedRows) {
      const resource = resourceMap.get(row.resourceId);
      if (!resource || !allowed.has(row.resourceId) || hidden.has(row.resourceId)) {
        setError('有勾选行未选择物品或不适用于当前表单，请调整后再应用。');
        return;
      }
      let variantId: string | null = null;
      if (resource.variants.length > 0) {
        if (!row.variantId || !resource.variants.some((item) => item.id === row.variantId)) {
          setError(`“${resource.name}”有多个规格，请在确认区选择规格后再应用。`);
          return;
        }
        variantId = row.variantId;
      }
      const quantity = parseCountInput(row.quantity);
      if (quantity === null) {
        setError('勾选行的数量必须是非负整数；数字不清的行可手动补填或取消勾选。');
        return;
      }
      const key = lootKey(resource.id, variantId);
      const current = aggregated.get(key);
      if (current) current.quantity += quantity;
      else aggregated.set(key, { resourceId: resource.id, variantId, quantity });
    }
    try {
      await onApply([...aggregated.values()]);
      toast(`已把 ${aggregated.size} 条背包识别结果填入表单，请核对后保存。`, 'info');
      closeDialog();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  const imageOriginal = source;
  return (
    <>
      <div className="backpack-import-trigger">
        <input
          ref={fileRef}
          id="backpack-screenshot-file"
          className="sr-only"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={chooseFile}
        />
        <button
          type="button"
          className="button button-quiet"
          onClick={() => {
            setOpen(true);
            fileRef.current?.click();
          }}
          disabled={disabled || busy}
        >
          <Icon name="camera" size={17} />
          {busy ? '正在读取…' : triggerLabel}
        </button>
        <button
          type="button"
          className="button button-quiet"
          onClick={() => void pasteFromClipboard()}
          disabled={disabled || busy}
        >
          粘贴{triggerLabel.replace('识别', '')}
        </button>
      </div>
      {open && (
        <Modal
          open
          wide
          title="核对背包截图识别"
          eyebrow="BACKPACK SCAN · OFFLINE OCR"
          onClose={closeDialog}
          footer={
            <>
              <button type="button" className="button button-quiet" onClick={closeDialog} disabled={recognizing}>
                改用手动填写
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => void applyRows()}
                disabled={recognizing || rowsResult.length === 0}
              >
                应用到表单
              </button>
            </>
          }
        >
          <p className="modal-lead">
            请尽量只截取背包物品格（或调整列数、行数、左边距、上边距对齐黄色网格）。
            模板匹配和数字 OCR 都在本机离线完成；结果只是建议，确认“应用到表单”后才会填入。
          </p>
          <div className="backpack-grid-controls">
            <label className="field-block">
              <span className="field-label">列数</span>
              <input aria-label="背包网格列数" inputMode="numeric" value={columns} onChange={(event) => { setColumns(normalizeCountInput(event.target.value)); resetResult(); }} />
            </label>
            <label className="field-block">
              <span className="field-label">行数</span>
              <input aria-label="背包网格行数" inputMode="numeric" value={rows} onChange={(event) => { setRows(normalizeCountInput(event.target.value)); resetResult(); }} />
            </label>
            <label className="field-block">
              <span className="field-label">左边距（px）</span>
              <input aria-label="背包网格左边距" inputMode="numeric" value={offsetX} onChange={(event) => { setOffsetX(normalizeCountInput(event.target.value)); resetResult(); }} />
            </label>
            <label className="field-block">
              <span className="field-label">上边距（px）</span>
              <input aria-label="背包网格上边距" inputMode="numeric" value={offsetY} onChange={(event) => { setOffsetY(normalizeCountInput(event.target.value)); resetResult(); }} />
            </label>
          </div>
          {!imageOriginal ? (
            <div className="backpack-empty-drop">
              <Icon name="camera" size={24} />
              <p>
                还没有截图。点击上方“{triggerLabel}”上传，或打开此确认区后直接按 <kbd>Ctrl</kbd>+<kbd>V</kbd> 粘贴背包截图。
              </p>
              <div>
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => fileRef.current?.click()}
                >
                  上传截图
                </button>
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => void pasteFromClipboard()}
                >
                  从剪贴板粘贴
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="backpack-preview-wrap">
                <canvas ref={previewRef} className="backpack-preview" aria-label="背包截图与网格预览" />
                <div className="backpack-preview-side">
                  <strong>{imageOriginal.width} × {imageOriginal.height} px</strong>
                  <small>
                    网格 {grid.columns} 列 × {grid.rows} 行
                  </small>
                  <button type="button" className="button button-quiet" onClick={() => fileRef.current?.click()}>
                    更换截图
                  </button>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void runRecognition()}
                    disabled={recognizing}
                  >
                    {recognizing ? '正在匹配图标与数量…' : '开始识别'}
                  </button>
                </div>
              </div>
              {rowsResult.length > 0 && (
                <div className="backpack-result">
                  <div className="backpack-result-head">
                    <strong>识别结果（已跳过 {skippedEmpty} 个空槽位）</strong>
                    <small>勾选要应用的槽位；可修改物品、Q币规格和数量。</small>
                  </div>
                  <div className="backpack-result-list">
                    {rowsResult.map((row) => {
                      const resource = resourceMap.get(row.resourceId) ?? null;
                      return (
                        <div className={`backpack-result-row${row.included ? ' included' : ''}`} key={row.key}>
                          <label className="forge-check">
                            <input
                              type="checkbox"
                              aria-label={`应用槽位 第${row.row + 1}行 第${row.col + 1}列`}
                              checked={row.included}
                              onChange={(event) => updateRow(row.key, { included: event.target.checked })}
                            />
                          </label>
                          <img src={row.thumb} alt="" className="backpack-slot-thumb" />
                          <small className="backpack-slot-index">R{row.row + 1} C{row.col + 1}</small>
                          <select
                            aria-label={`槽位 第${row.row + 1}行 第${row.col + 1}列 物品`}
                            value={row.resourceId}
                            onChange={(event) => changeRowResource(row.key, event.target.value)}
                          >
                            <option value="">未匹配 / 手动选择</option>
                            {allowedResources.map((item) => (
                              <option key={item.id} value={item.id}>{item.name}</option>
                            ))}
                          </select>
                          {resource?.kind === 'qcoin' && (
                            <select
                              aria-label={`槽位 第${row.row + 1}行 第${row.col + 1}列 Q币规格`}
                              value={row.variantId ?? ''}
                              onChange={(event) =>
                                updateRow(row.key, {
                                  variantId: event.target.value || null,
                                  note: event.target.value ? '' : '请选择 Q币规格',
                                  included:
                                    event.target.value !== '' && row.quantity.trim() !== ''
                                      ? true
                                      : false,
                                })
                              }
                            >
                              <option value="">选择规格</option>
                              {resource.variants.map((variant) => (
                                <option key={variant.id} value={variant.id}>{variant.label}</option>
                              ))}
                            </select>
                          )}
                          <input
                            className="backpack-qty"
                            aria-label={`槽位 第${row.row + 1}行 第${row.col + 1}列 数量`}
                            inputMode="numeric"
                            placeholder="数量"
                            value={row.quantity}
                            onChange={(event) => updateRow(row.key, { quantity: normalizeCountInput(event.target.value) })}
                          />
                          <small className={`backpack-row-note${row.note ? ' has-note' : ''}`}>
                            {row.note || (row.score !== null ? `匹配度 ${(row.score * 100).toFixed(0)}%` : '')}
                          </small>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
          {error && <div className="inline-error" role="alert">{error}</div>}
        </Modal>
      )}
    </>
  );
}

function luminanceAt(data: Uint8ClampedArray, width: number, x: number, y: number): number {
  const index = (y * width + x) * 4;
  return data[index]! * 0.299 + data[index + 1]! * 0.587 + data[index + 2]! * 0.114;
}
