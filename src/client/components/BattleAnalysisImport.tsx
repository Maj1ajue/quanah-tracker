import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { BattleAnalysisOcrResult, SessionView } from '../../shared/types.ts';
import { formatDuration } from '../../shared/domain.ts';
import { api, errorMessage } from '../api.ts';
import { prepareBattleScreenshot } from '../battleImport.ts';
import { Icon } from '../icons.tsx';
import { Modal, useToast } from '../ui.tsx';
import { normalizeCountInput, parseCountInput } from '../utils.ts';

export interface BattleAnalysisSuggestion {
  kills: number | null;
  exp: number | null;
  mesos: number | null;
  durationSeconds: number | null;
}

interface PreviewState {
  originalUrl: string;
  processedDataUrl: string;
  result: BattleAnalysisOcrResult;
}

/**
 * Battle Analysis 截图识别：上传或 Ctrl+V 粘贴截图 → 本机离线 OCR → 可编辑确认区
 * → 只有点击“应用到表单”才把建议值交给父组件；失败或缺字段可继续手动录入。
 */
export function BattleAnalysisImport({
  session,
  editable,
  onApply,
}: {
  session: SessionView;
  editable: boolean;
  onApply: (suggestion: BattleAnalysisSuggestion) => void | Promise<void>;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isTower = session.activity === 'tower';

  async function handleFile(file: File) {
    setBusy(true);
    let originalUrl: string | null = null;
    try {
      const prepared = await prepareBattleScreenshot(file);
      originalUrl = prepared.originalUrl;
      const result = await api<BattleAnalysisOcrResult>('/api/ocr/battle', {
        method: 'POST',
        body: { imageDataUrl: prepared.processedDataUrl },
      });
      setPreview({
        originalUrl: prepared.originalUrl,
        processedDataUrl: prepared.processedDataUrl,
        result,
      });
    } catch (caught) {
      if (originalUrl) URL.revokeObjectURL(originalUrl);
      toast(`${errorMessage(caught)} 仍可继续手动填写。`, 'error');
    } finally {
      setBusy(false);
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void handleFile(file);
  }

  useEffect(() => {
    if (!editable || preview || busy) return;
    const onPaste = (event: ClipboardEvent) => {
      const item = [...(event.clipboardData?.items ?? [])].find(
        (entry) => entry.kind === 'file' && entry.type.startsWith('image/'),
      );
      if (!item) return;
      const file = item.getAsFile();
      if (!file) return;
      event.preventDefault();
      void handleFile(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [editable, preview, busy]);

  if (!editable) return null;

  return (
    <div className="battle-analysis-import">
      <input
        ref={fileRef}
        id={`battle-analysis-file-${session.id}`}
        className="sr-only"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={chooseFile}
      />
      <button
        type="button"
        className="button button-quiet"
        onClick={() => fileRef.current?.click()}
        disabled={busy}
      >
        <Icon name="camera" size={17} />
        {busy ? '正在识别…' : 'Battle Analysis 截图识别'}
      </button>
      <small>上传截图，或在本页直接按 Ctrl+V 粘贴。识别结果会先弹出确认区。</small>
      {preview && (
        <BattleAnalysisOcrDialog
          preview={preview}
          isTower={isTower}
          currentActualSeconds={
            session.actualMs === null ? null : Math.floor(session.actualMs / 1000)
          }
          onClose={() => {
            URL.revokeObjectURL(preview.originalUrl);
            setPreview(null);
          }}
          onApply={async (suggestion) => {
            await onApply(suggestion);
            URL.revokeObjectURL(preview.originalUrl);
            setPreview(null);
          }}
        />
      )}
    </div>
  );
}

function BattleAnalysisOcrDialog({
  preview,
  isTower,
  currentActualSeconds,
  onClose,
  onApply,
}: {
  preview: PreviewState;
  isTower: boolean;
  currentActualSeconds: number | null;
  onClose: () => void;
  onApply: (suggestion: BattleAnalysisSuggestion) => Promise<void>;
}) {
  const result = preview.result;
  const [kills, setKills] = useState(
    result.enemiesDefeated === null ? '' : String(result.enemiesDefeated),
  );
  const [exp, setExp] = useState(
    result.expAcquired === null ? '' : String(result.expAcquired),
  );
  const [mesos, setMesos] = useState(
    result.mesosAcquired === null ? '' : String(result.mesosAcquired),
  );
  const [duration, setDuration] = useState(
    result.battleDurationSeconds === null ? '' : String(result.battleDurationSeconds),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function apply() {
    setError(null);
    const parsed: Record<'kills' | 'exp' | 'mesos' | 'duration', number | null> = {
      kills: null,
      exp: null,
      mesos: null,
      duration: null,
    };
    const inputs = { kills, exp, mesos, duration };
    for (const key of Object.keys(inputs) as (keyof typeof inputs)[]) {
      const text = inputs[key].trim();
      if (text === '') continue;
      const value = parseCountInput(text);
      if (value === null) {
        setError('识别建议值必须是非负整数，或留空表示不采用。');
        return;
      }
      parsed[key] = value;
    }
    if (isTower && parsed.duration !== null && parsed.duration <= 0) {
      setError('爬塔用时必须大于 0 秒；也可以留空忽略这一项。');
      return;
    }
    setBusy(true);
    try {
      await onApply({
        kills: parsed.kills,
        exp: parsed.exp,
        mesos: parsed.mesos,
        durationSeconds: isTower ? parsed.duration : null,
      });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      wide
      title="核对 Battle Analysis 截图识别"
      eyebrow="BATTLE ANALYSIS · OFFLINE OCR"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button button-quiet" onClick={onClose} disabled={busy}>
            改用手动填写
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => void apply()}
            disabled={busy}
          >
            {busy ? '正在应用…' : '应用到表单'}
          </button>
        </>
      }
    >
      <div className="battle-ocr-layout">
        <div className="ocr-preview-wrap">
          <img className="ocr-original" src={preview.originalUrl} alt="上传的 Battle Analysis 截图" />
        </div>
        <div className="battle-ocr-fields">
          <div className="inline-warning">
            自动识别只是辅助：像素字体可能把个别数字认错，请对照原图确认。
            只有点击“应用到表单”才会把建议值填入编辑区；不会直接保存记录。
          </div>
          <div className="dialog-grid">
            <label className="field-block">
              <span className="field-label">Enemies Defeated → 击杀数量</span>
              <input
                aria-label="OCR建议击杀数量"
                inputMode="numeric"
                value={kills}
                placeholder="未识别，可留空"
                onChange={(event) => setKills(normalizeCountInput(event.target.value))}
              />
            </label>
            <label className="field-block">
              <span className="field-label">EXP Acquired → 本局经验值</span>
              <input
                aria-label="OCR建议经验值"
                inputMode="numeric"
                value={exp}
                placeholder="未识别，可留空"
                onChange={(event) => setExp(normalizeCountInput(event.target.value))}
              />
            </label>
            <label className="field-block">
              <span className="field-label">Mesos Acquired → 金币获取</span>
              <input
                aria-label="OCR建议金币获取"
                inputMode="numeric"
                value={mesos}
                placeholder="未识别，可留空"
                onChange={(event) => setMesos(normalizeCountInput(event.target.value))}
              />
            </label>
            <label className="field-block">
              <span className="field-label">
                Battle Duration → {isTower ? '爬塔用时（秒）' : '刷怪忽略（仍手动补录实际用时）'}
              </span>
              <input
                aria-label="OCR建议用时秒数"
                inputMode="numeric"
                value={duration}
                placeholder="未识别"
                disabled={!isTower}
                onChange={(event) => setDuration(normalizeCountInput(event.target.value))}
              />
            </label>
          </div>
          {isTower && (
            <p className="helper-text">
              OCR 识别用时 {result.battleDurationSeconds === null ? '未识别' : formatDuration(result.battleDurationSeconds)}；
              当前记录用时 {currentActualSeconds === null ? '未记录' : formatDuration(currentActualSeconds)}。
              {result.battleDurationSeconds !== null &&
                currentActualSeconds !== null &&
                result.battleDurationSeconds !== currentActualSeconds &&
                ' 两者不一致，请以实际计时核对后再决定是否采用建议值。'}
            </p>
          )}
          {!isTower && (
            <p className="helper-text">
              刷怪忽略 Battle Duration；实际用时仍按首页填写的分钟 / 秒为准。
            </p>
          )}
          <div className="ocr-raw">
            <span>OCR 原文</span>
            <code>{preview.result.rawText || '（没有读到文字）'}</code>
          </div>
          <details className="ocr-details">
            <summary>查看处理后的识别图</summary>
            <img src={preview.processedDataUrl} alt="用于识别的灰度处理图" />
          </details>
          {error && <div className="inline-error" role="alert">{error}</div>}
        </div>
      </div>
    </Modal>
  );
}
