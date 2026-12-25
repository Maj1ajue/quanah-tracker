import { useCallback, useEffect, useRef, useState } from 'react';
import type { BackupFile, CatalogResponse } from '../../shared/types.ts';
import { api, downloadFile, errorMessage } from '../api.ts';
import {
  COUNTDOWN_TARGET_LABEL,
  readCountdownPreferences,
  resetCountdownPreferences,
  saveCountdownPreferences,
  subscribeCountdownPreferences,
  type CountdownPreferences,
} from '../countdown.ts';
import {
  readDecorEnabled,
  resetDecorPreference,
  saveDecorEnabled,
  subscribeDecorPreference,
} from '../decor.ts';
import { Icon } from '../icons.tsx';
import { AboutSettings } from '../components/AboutSettings.tsx';
import { BATTLE_ANALYSIS_HINT_KEY } from '../components/BattleAnalysisHint.tsx';
import { VersionUpdateSettings } from '../components/VersionUpdateSettings.tsx';
import { ResourceIcon } from '../components/ResourceIcon.tsx';
import { Modal, useToast } from '../ui.tsx';
import { formatDateTime, localDateInputValue } from '../utils.ts';
import { navigate } from '../App.tsx';

interface Props {
  catalog: CatalogResponse;
  refreshCatalog: () => Promise<CatalogResponse>;
}

interface HealthInfo {
  ok: boolean;
  app: string;
  version: string;
  dataDir?: string;
}

interface BackupsInfo {
  directory: string;
  retention: number;
  entries: {
    name: string;
    size: number;
    modifiedAt: string;
    kind: string;
  }[];
}

function formatBackupSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function SettingsPage({ catalog, refreshCatalog }: Props) {
  const toast = useToast();
  const [step, setStep] = useState(String(catalog.settings.defaultRoundingStepSeconds));
  const [decimals, setDecimals] = useState(String(catalog.settings.defaultRateDecimals));
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [defaultsError, setDefaultsError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [backupsInfo, setBackupsInfo] = useState<BackupsInfo | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [candidate, setCandidate] = useState<BackupFile | null>(null);
  const [candidateName, setCandidateName] = useState('');
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [hiddenIds, setHiddenIds] = useState<string[]>(
    catalog.settings.hiddenResourceIds,
  );
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [visibilityError, setVisibilityError] = useState<string | null>(null);
  const [countdownPrefs, setCountdownPrefs] = useState<CountdownPreferences>(
    readCountdownPreferences,
  );
  const [decorEnabled, setDecorEnabled] = useState(readDecorEnabled);
  const [battleHintEnabled, setBattleHintEnabled] = useState(
    () => localStorage.getItem(BATTLE_ANALYSIS_HINT_KEY) !== '1',
  );
  const [resetOpen, setResetOpen] = useState(false);
  const [resetWord, setResetWord] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadBackups = useCallback(async () => {
    try {
      setBackupsInfo(await api<BackupsInfo>('/api/backups'));
    } catch {
      setBackupsInfo(null);
    }
  }, []);

  useEffect(() => {
    api<HealthInfo>('/api/health')
      .then(setHealth)
      .catch(() => undefined);
    void loadBackups();
  }, [loadBackups]);
  useEffect(() => {
    setStep(String(catalog.settings.defaultRoundingStepSeconds));
    setDecimals(String(catalog.settings.defaultRateDecimals));
  }, [catalog.settings]);
  useEffect(() => subscribeCountdownPreferences(setCountdownPrefs), []);
  useEffect(() => subscribeDecorPreference(setDecorEnabled), []);
  useEffect(() => {
    setHiddenIds(catalog.settings.hiddenResourceIds);
  }, [catalog.settings.hiddenResourceIds.join('|')]);

  async function saveDefaults(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDefaultsError(null);
    const stepValue = Number(step);
    const decimalsValue = Number(decimals);
    if (!Number.isInteger(stepValue) || stepValue < 1 || stepValue > 1800) {
      setDefaultsError('默认取整单位必须是 1–1800 之间的整数秒。');
      return;
    }
    if (
      !Number.isInteger(decimalsValue) ||
      decimalsValue < 0 ||
      decimalsValue > 6
    ) {
      setDefaultsError('默认均产小数位必须是 0–6。');
      return;
    }
    setSavingDefaults(true);
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: {
          defaultRoundingStepSeconds: stepValue,
          defaultRateDecimals: decimalsValue,
        },
      });
      await refreshCatalog();
      toast('默认口径已保存，只影响之后开始的新局。');
    } catch (error) {
      setDefaultsError(errorMessage(error));
    } finally {
      setSavingDefaults(false);
    }
  }

  async function downloadBackup() {
    setBackingUp(true);
    try {
      await downloadFile(
        '/api/backup',
        `QuanahTracker-backup-${localDateInputValue()}.json`,
      );
      toast('完整备份已下载。请把它保存到你信任的位置。');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBackingUp(false);
    }
  }

  async function openDataFolder(target: 'data' | 'backups') {
    try {
      const result = await api<{ opened: boolean; path: string }>(
        '/api/data/open',
        { method: 'POST', body: { target } },
      );
      if (result.opened) {
        toast(
          target === 'data' ? '已打开数据目录。' : '已打开自动备份目录。',
          'info',
        );
      } else {
        toast(`系统无法自动打开，请按页面上的路径手动打开：${result.path}`, 'info');
      }
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  }

  async function saveVisibility(nextIds: string[], message: string) {
    setSavingVisibility(true);
    setVisibilityError(null);
    try {
      const settings = await api<CatalogResponse['settings']>(
        '/api/settings/visibility',
        {
          method: 'PATCH',
          body: { hiddenResourceIds: nextIds },
        },
      );
      setHiddenIds(settings.hiddenResourceIds);
      await refreshCatalog();
      toast(message);
    } catch (error) {
      setVisibilityError(errorMessage(error));
    } finally {
      setSavingVisibility(false);
    }
  }

  function toggleHidden(id: string) {
    setHiddenIds((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  }

  function changeCountdown(next: CountdownPreferences) {
    setCountdownPrefs(next);
    saveCountdownPreferences(next);
  }

  function changeDecor(enabled: boolean) {
    setDecorEnabled(enabled);
    saveDecorEnabled(enabled);
  }

  function changeBattleHint(enabled: boolean) {
    setBattleHintEnabled(enabled);
    try {
      if (enabled) localStorage.removeItem(BATTLE_ANALYSIS_HINT_KEY);
      else localStorage.setItem(BATTLE_ANALYSIS_HINT_KEY, '1');
    } catch {
      // 本地存储不可用时仅保留本次页面状态。
    }
    window.dispatchEvent(new StorageEvent('storage', { key: BATTLE_ANALYSIS_HINT_KEY }));
  }

  function openResetDialog() {
    setResetWord('');
    setResetError(null);
    setResetOpen(true);
  }

  function closeResetDialog() {
    if (resetting) return;
    setResetOpen(false);
    setResetWord('');
    setResetError(null);
  }

  async function confirmResetAll() {
    if (resetWord.trim() !== '清除' || resetting) return;
    setResetting(true);
    setResetError(null);
    try {
      await api('/api/data/reset', {
        method: 'POST',
        body: { confirmation: resetWord.trim() },
      });
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {
        // 浏览器禁用本地存储时，仍继续派发默认偏好并刷新页面状态。
      }
      setCountdownPrefs(resetCountdownPreferences());
      resetDecorPreference();
      setDecorEnabled(true);
      const fresh = await refreshCatalog();
      setStep(String(fresh.settings.defaultRoundingStepSeconds));
      setDecimals(String(fresh.settings.defaultRateDecimals));
      setHiddenIds(fresh.settings.hiddenResourceIds);
      setCandidate(null);
      setCandidateName('');
      setRestoreError(null);
      if (fileRef.current) fileRef.current.value = '';
      setResetOpen(false);
      setResetWord('');
      navigate('/home');
      toast('已清除所有数据，已恢复初始状态');
    } catch (error) {
      setResetError(errorMessage(error));
    } finally {
      setResetting(false);
    }
  }

  async function readBackup(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setRestoreError(null);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('这个文件不是有效的 JSON。');
      }
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        (parsed as Partial<BackupFile>).format !== 'gmsrq-backup' ||
        ![1, 2, 3, 4, 5, 6, 7].includes(Number((parsed as Partial<BackupFile>).version)) ||
        !(parsed as Partial<BackupFile>).data
      ) {
        throw new Error('这不是受支持的 Quanah Tracker 备份文件。');
      }
      setCandidate(parsed as BackupFile);
      setCandidateName(file.name);
    } catch (error) {
      setCandidate(null);
      setCandidateName('');
      setRestoreError(errorMessage(error));
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function restoreBackup() {
    if (!candidate) return;
    if (
      !window.confirm(
        '恢复会替换当前全部物品、记录和设置。程序会先自动保存一份当前数据到本机 backups 目录，确定继续吗？',
      )
    ) {
      return;
    }
    setRestoring(true);
    setRestoreError(null);
    try {
      await api('/api/restore', { method: 'POST', body: candidate });
      await refreshCatalog();
      await loadBackups();
      toast('备份已恢复。请重新打开记录查看恢复后的统计。');
      setCandidate(null);
      setCandidateName('');
      if (fileRef.current) fileRef.current.value = '';
    } catch (error) {
      setRestoreError(errorMessage(error));
    } finally {
      setRestoring(false);
    }
  }

  const counts = candidate
    ? {
        sessions: Array.isArray(candidate.data.sessions)
          ? candidate.data.sessions.length
          : 0,
        resources: Array.isArray(candidate.data.resources)
          ? candidate.data.resources.length
          : 0,
      }
    : null;

  return (
    <div className="page settings-page">
      <header className="page-heading">
        <div>
          <div className="eyebrow">LOCAL SETTINGS</div>
          <h1>数据和默认值，由你掌握。</h1>
          <p>默认口径只管新局；完整备份可以带走全部本机资料。工具不会联网发送任何记录。</p>
        </div>
      </header>

      <div className="settings-grid">
        <section className="card settings-card">
          <div className="settings-card-head">
            <div className="settings-icon"><Icon name="clock" size={21} /></div>
            <div>
              <div className="eyebrow">DEFAULT ROUNDING</div>
              <h2>新局的默认口径</h2>
            </div>
          </div>
          <p className="settings-lead">
            开始新局时会自动带入。每一局仍可单独修改，已完成的记录不会因为这里改变而重算。
          </p>
          <form className="defaults-form" onSubmit={saveDefaults}>
            <div className="two-column-fields">
              <label className="field-block">
                <span className="field-label">用时向下取整</span>
                <div className="input-with-suffix">
                  <input
                    aria-label="默认用时取整单位（秒）"
                    type="number"
                    min={1}
                    max={1800}
                    value={step}
                    onChange={(event) => setStep(event.target.value)}
                  />
                  <span>秒</span>
                </div>
                <small className="field-help">13 分 40 秒按 60 秒取整 → 13 分钟。</small>
              </label>
              <label className="field-block">
                <span className="field-label">均产小数位</span>
                <select
                  aria-label="默认均产小数位"
                  value={decimals}
                  onChange={(event) => setDecimals(event.target.value)}
                >
                  {[0, 1, 2, 3, 4, 5, 6].map((value) => (
                    <option key={value} value={value}>
                      {value} 位小数
                    </option>
                  ))}
                </select>
                <small className="field-help">每分钟均产向下截断，不四舍五入。</small>
              </label>
            </div>
            {defaultsError && <div className="inline-error" role="alert">{defaultsError}</div>}
            <div className="settings-form-foot">
              <span>默认取整单位上限 1800 秒，保证刷怪新局可以正常使用。</span>
              <button className="button button-primary" type="submit" disabled={savingDefaults}>
                <Icon name="save" size={17} />
                {savingDefaults ? '正在保存…' : '保存默认口径'}
              </button>
            </div>
          </form>
        </section>

        <section className="card settings-card data-card">
          <div className="settings-card-head">
            <div className="settings-icon"><Icon name="shield" size={21} /></div>
            <div>
              <div className="eyebrow">LOCAL DATA</div>
              <h2>这台电脑上的数据</h2>
            </div>
          </div>
          <dl className="data-facts">
            <div>
              <dt>存放位置</dt>
              <dd className="path-value">{health?.dataDir ?? '正在读取…'}</dd>
            </div>
            <div>
              <dt>数据库</dt>
              <dd>本地 SQLite 数据文件</dd>
            </div>
            <div>
              <dt>自动备份目录</dt>
              <dd className="path-value">
                {backupsInfo?.directory ?? '正在读取…'}
              </dd>
            </div>
            <div>
              <dt>版本</dt>
              <dd>Quanah Tracker {health?.version ?? '1.5.0'}</dd>
            </div>
            <div>
              <dt>联网</dt>
              <dd>无外部请求 · 仅监听 127.0.0.1</dd>
            </div>
          </dl>
          <p className="settings-lead small">
            直接复制数据库文件可能复制到未落盘的写入。需要迁移或长期保存时，请使用完整备份。
          </p>
          <div className="data-folder-actions">
            <button
              type="button"
              className="button button-quiet"
              onClick={() => void openDataFolder('data')}
            >
              <Icon name="catalog" size={15} /> 打开数据目录
            </button>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => void openDataFolder('backups')}
            >
              <Icon name="archive" size={15} /> 打开最近的备份目录
            </button>
          </div>
          <div className="recent-backups">
            <div className="recent-backups-head">
              <strong>最近自动备份</strong>
              <small>
                保留最近 {backupsInfo?.retention ?? 20} 份 · 结算、修正、恢复前自动生成
              </small>
            </div>
            {backupsInfo && backupsInfo.entries.length > 0 ? (
              <ul>
                {backupsInfo.entries.slice(0, 3).map((entry) => (
                  <li key={entry.name}>
                    <span title={entry.name}>{entry.name}</span>
                    <small>
                      {formatDateTime(entry.modifiedAt)} · {formatBackupSize(entry.size)}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p>还没有自动备份。确认结算、保存修正或恢复备份前会自动写入。</p>
            )}
          </div>
        </section>
      </div>

      <section className="card settings-card visibility-card">
        <div className="settings-card-head">
          <div className="settings-icon"><Icon name="catalog" size={21} /></div>
          <div>
            <div className="eyebrow">ITEM DISPLAY</div>
            <h2>道具显示管理</h2>
          </div>
        </div>
        <p className="settings-lead">
          勾选你希望在录入和统计中看到的道具。隐藏不会删除历史数据；已记录在旧局中的行仍保留，重新显示后可查看，统计页和 CSV 会跳过隐藏项。
        </p>
        <div className="visibility-grid">
          {catalog.resources.map((resource) => {
            const hidden = hiddenIds.includes(resource.id);
            return (
              <label
                className={`visibility-item${hidden ? ' is-hidden' : ''}`}
                key={resource.id}
              >
                <input
                  type="checkbox"
                  checked={!hidden}
                  aria-label={`显示 ${resource.name}`}
                  onChange={() => toggleHidden(resource.id)}
                />
                <ResourceIcon resource={resource} size={30} className="visibility-icon" />
                <span className="visibility-copy">
                  <strong>{resource.name}</strong>
                  <small>{catalog.categories.find((item) => item.id === resource.category)?.name ?? '其他'}</small>
                </span>
                <span className="visibility-state">{hidden ? '已隐藏' : '显示'}</span>
              </label>
            );
          })}
        </div>
        {visibilityError && <div className="inline-error" role="alert">{visibilityError}</div>}
        <div className="visibility-actions">
          <div>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => void saveVisibility([], '已显示全部道具。')}
              disabled={savingVisibility || hiddenIds.length === 0}
            >
              全部显示
            </button>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => void saveVisibility([], '已恢复默认显示。')}
              disabled={savingVisibility}
            >
              恢复默认
            </button>
          </div>
          <button
            type="button"
            className="button button-primary"
            onClick={() => void saveVisibility(hiddenIds, '道具显示设置已保存。')}
            disabled={savingVisibility}
          >
            <Icon name="save" size={17} />
            {savingVisibility ? '正在保存…' : '保存显示设置'}
          </button>
        </div>
      </section>

      <section className="card settings-card countdown-settings-card">
        <div className="settings-card-head">
          <div className="settings-icon"><Icon name="clock" size={21} /></div>
          <div>
            <div className="eyebrow">GLOBAL COUNTDOWN</div>
            <h2>Q区倒计时</h2>
          </div>
        </div>
        <p className="settings-lead">
          在所有页面顶部显示“Q区结束还剩 …”。目标时间固定为 {COUNTDOWN_TARGET_LABEL}（UTC
          2027-03-09T23:59:00Z），到期后显示“已结束”。
        </p>
        <div className="countdown-settings-grid">
          <label className="toggle-line countdown-toggle">
            <input
              type="checkbox"
              checked={countdownPrefs.enabled}
              onChange={(event) =>
                changeCountdown({ ...countdownPrefs, enabled: event.target.checked })
              }
            />
            <span>
              <strong>显示全局倒计时</strong>
              <small>设置保存在本机浏览器；关闭后所有页面顶部都不显示。</small>
            </span>
          </label>
          <div>
            <div className="field-label">倒计时样式</div>
            <div className="countdown-style-options" role="group" aria-label="倒计时样式">
              <button
                type="button"
                className={countdownPrefs.style === 'pill' ? 'active' : undefined}
                aria-pressed={countdownPrefs.style === 'pill'}
                disabled={!countdownPrefs.enabled}
                onClick={() => changeCountdown({ ...countdownPrefs, style: 'pill' })}
              >
                <strong>活动横幅</strong>
                <small>金边木牌文字，适合顶栏</small>
              </button>
              <button
                type="button"
                className={countdownPrefs.style === 'blocks' ? 'active' : undefined}
                aria-pressed={countdownPrefs.style === 'blocks'}
                disabled={!countdownPrefs.enabled}
                onClick={() => changeCountdown({ ...countdownPrefs, style: 'blocks' })}
              >
                <strong>像素时钟</strong>
                <small>天／时／分／秒分格显示</small>
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="card settings-card decor-settings-card">
        <div className="settings-card-head">
          <div className="settings-icon"><Icon name="spark" size={21} /></div>
          <div>
            <div className="eyebrow">APPEARANCE</div>
            <h2>装饰动效 / 简洁模式</h2>
          </div>
        </div>
        <p className="settings-lead">
          开启时显示低透明度枫叶、像素砖纹、卡片菱形角标和轻轻的高光；关闭即简洁模式，只保留米白、墨绿、金棕的基础界面。
        </p>
        <label className="toggle-line decor-toggle">
          <input
            type="checkbox"
            aria-label="启用装饰动效"
            checked={decorEnabled}
            onChange={(event) => changeDecor(event.target.checked)}
          />
          <span>
            <strong>{decorEnabled ? '当前：装饰模式' : '当前：简洁模式'}</strong>
            <small>
              只保存在本机浏览器；关闭后会立即隐藏装饰，不影响数据、统计或计时。
            </small>
          </span>
        </label>
        <label className="toggle-line">
          <input
            type="checkbox"
            aria-label="显示 Battle Analysis F9 提示"
            checked={battleHintEnabled}
            onChange={(event) => changeBattleHint(event.target.checked)}
          />
          <span>
            <strong>{battleHintEnabled ? 'Battle Analysis 提示：已开启' : 'Battle Analysis 提示：已关闭'}</strong>
            <small>
              默认开启：在刷怪录入区与爬塔开始计时按钮附近显示 F9 轻量提示条，不阻塞操作。
              只保存在本机浏览器，不写入数据库或备份。
            </small>
          </span>
        </label>
      </section>

      <section className="card backup-card">
        <div className="backup-copy">
          <div className="eyebrow">PORTABLE BACKUP</div>
          <h2>完整备份与恢复</h2>
          <p>
            备份是一个 JSON 文件，包含物品目录、场景模式、全部局、掉落、修正记录和设置。
            恢复会整体替换本机现有数据；替换前，程序会在数据目录的 <code>backups</code>{' '}
            文件夹里自动保存恢复前的数据。
          </p>
          <ul className="backup-points">
            <li><Icon name="check" size={16} /> 用 UTF-8 文本保存，可以自行复制到别处。</li>
            <li><Icon name="check" size={16} /> 恢复前先校验；文件损坏或引用不完整时不会改动现有数据。</li>
            <li><Icon name="check" size={16} /> 导出 CSV 只含当前统计筛选结果，不代替完整备份。</li>
          </ul>
        </div>
        <div className="backup-actions">
          <button className="button button-primary button-large" onClick={() => void downloadBackup()} disabled={backingUp}>
            <Icon name="download" size={18} />
            {backingUp ? '正在生成备份…' : '下载完整备份'}
          </button>
          <input
            ref={fileRef}
            id="restore-file"
            className="sr-only"
            type="file"
            accept="application/json,.json"
            onChange={(event) => void readBackup(event)}
          />
          <label className="button button-quiet button-large file-button" htmlFor="restore-file">
            <Icon name="upload" size={18} /> 选择备份来恢复
          </label>
          {candidate && counts && (
            <div className="restore-preview">
              <div>
                <span>已读取备份</span>
                <strong>{candidateName}</strong>
              </div>
              <dl>
                <div><dt>导出时间</dt><dd>{formatDateTime(candidate.exportedAt)}</dd></div>
                <div><dt>包含内容</dt><dd>{counts.sessions} 局 · {counts.resources} 种物品</dd></div>
              </dl>
              <button
                className="button button-danger"
                onClick={() => void restoreBackup()}
                disabled={restoring}
              >
                {restoring ? '正在恢复…' : '确认恢复并替换当前数据'}
              </button>
            </div>
          )}
          {restoreError && <div className="inline-error" role="alert">{restoreError}</div>}
        </div>
      </section>

      <section className="card reset-zone" aria-labelledby="reset-zone-title">
        <div className="reset-copy">
          <div className="eyebrow">DANGER ZONE</div>
          <h2 id="reset-zone-title">危险操作：清除所有数据</h2>
          <p>
            此操作不可恢复。将清空全部刷怪／爬塔历史与统计、进行中计时和待确认局、现有资源、囤货目标、装备方案、道具隐藏设置、自定义目录以及浏览器中的地图记忆、倒计时和装饰偏好，并恢复内置默认配置。
          </p>
          <p className="reset-recommend">
            <Icon name="download" size={15} />
            建议先下载上方完整备份；已下载到本机的备份文件不会被删除。
          </p>
        </div>
        <div className="reset-actions">
          <button
            type="button"
            className="button button-danger"
            onClick={openResetDialog}
            disabled={resetting}
          >
            <Icon name="void" size={17} />
            清除所有数据（从头开始）
          </button>
        </div>
      </section>

      <AboutSettings />

      <VersionUpdateSettings version={health?.version ?? '—'} />

      <section className="privacy-strip">
        <Icon name="shield" size={20} />
        <div>
          <strong>本机工具的边界</strong>
          <p>
            Quanah Tracker 不登录游戏账号、不读取游戏内存、不拦截封包，也不会自动操作游戏。
            所有物品数量来自你的手动录入；所有历史统计都以已确认的记录为准。
          </p>
        </div>
      </section>

      <Modal
        open={resetOpen}
        wide
        title="清除所有数据（从头开始）"
        eyebrow="IRREVERSIBLE RESET"
        onClose={closeResetDialog}
        footer={
          <>
            <button
              type="button"
              className="button button-quiet"
              autoFocus
              onClick={closeResetDialog}
              disabled={resetting}
            >
              取消
            </button>
            <button
              type="button"
              className="button button-danger"
              disabled={resetting || resetWord.trim() !== '清除'}
              onClick={() => void confirmResetAll()}
            >
              {resetting ? '正在清除…' : '确认清除所有数据'}
            </button>
          </>
        }
      >
        <div className="reset-dialog">
          <p className="modal-lead">
            此操作<strong>不可恢复</strong>。确认后会一次性清除以下全部内容，并恢复 Quanah Tracker 的内置默认状态：
          </p>
          <ul className="reset-scope-list">
            <li><Icon name="history" size={16} /> 全部刷怪／爬塔历史记录、统计、修正记录和临时状态</li>
            <li><Icon name="clock" size={16} /> 进行中的计时器、待确认队列和自动结束状态</li>
            <li><Icon name="inventory" size={16} /> 现有资源数量与经验值数据</li>
            <li><Icon name="target" size={16} /> 本机浏览器中的囤货目标和估算配置</li>
            <li><Icon name="sword" size={16} /> 全部装备方案，包括名称、备注、面板和掉率</li>
            <li><Icon name="eyeOff" size={16} /> 道具隐藏／显示设置与所有自定义物品、场景、模式</li>
            <li><Icon name="settings" size={16} /> 地图／模式记忆、倒计时开关与样式、装饰动效偏好，以及默认口径</li>
          </ul>
          <div className="reset-backup-hint">
            <div>
              <strong>还在犹豫？先留一份完整备份。</strong>
              <span>清空完成后会回到初始首页；已下载到别处的备份文件不会被删除。</span>
            </div>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => void downloadBackup()}
              disabled={backingUp || resetting}
            >
              <Icon name="download" size={16} />
              {backingUp ? '正在生成备份…' : '先下载完整备份'}
            </button>
          </div>
          <label className="field-block reset-confirm-field">
            <span className="field-label">输入确认词</span>
            <input
              aria-label="重置确认词"
              type="text"
              autoComplete="off"
              spellCheck={false}
              placeholder="请输入：清除"
              value={resetWord}
              onChange={(event) => {
                setResetWord(event.target.value);
                setResetError(null);
              }}
              disabled={resetting}
            />
            <small className="field-help">
              仅在输入“清除”后，确认按钮才会启用。按 Esc 或点“取消”会安全退出，不会清除任何数据。
            </small>
          </label>
          {resetError && <div className="inline-error" role="alert">{resetError}</div>}
        </div>
      </Modal>
    </div>
  );
}
