import { useState } from 'react';
import {
  APP_UPDATE_EXTRACT_CODE,
  APP_UPDATE_MANUAL_MESSAGE,
  APP_UPDATE_URL,
} from '../../shared/appUpdate.ts';
import { api, errorMessage } from '../api.ts';
import { Icon } from '../icons.tsx';
import { useToast } from '../ui.tsx';

export function VersionUpdateSettings({ version }: { version: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [shuttingDown, setShuttingDown] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [shutdownError, setShutdownError] = useState<string | null>(null);

  async function copyExtractCode() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(APP_UPDATE_EXTRACT_CODE);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      const area = document.createElement('textarea');
      area.value = APP_UPDATE_EXTRACT_CODE;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      document.body.removeChild(area);
    }
    setCopied(ok);
    if (ok) toast(`提取码 ${APP_UPDATE_EXTRACT_CODE} 已复制。`, 'info');
    else toast(`复制失败，请手动选择提取码 ${APP_UPDATE_EXTRACT_CODE}。`, 'error');
  }

  async function exitLocalService() {
    if (
      !window.confirm(
        '退出本地服务后，本页面将无法继续读写记录。需要重新双击启动脚本才能再次使用。确定退出本地服务？',
      )
    ) {
      return;
    }
    setShuttingDown(true);
    setShutdownError(null);
    try {
      await api('/api/shutdown', { method: 'POST' });
      setStopped(true);
      toast('本地服务已退出，可以安全关闭此页面。', 'info');
    } catch (caught) {
      setShutdownError(errorMessage(caught));
    } finally {
      setShuttingDown(false);
    }
  }

  return (
    <section className="card settings-card version-update-card" aria-label="版本与更新">
      <div className="settings-card-head">
        <div className="settings-icon"><Icon name="download" size={21} /></div>
        <div>
          <div className="eyebrow">VERSION · MANUAL UPDATE</div>
          <h2>版本与更新</h2>
        </div>
      </div>
      <div className="version-update-summary">
        <div className="version-number-block">
          <span className="field-label">当前版本</span>
          <strong className="version-number">v{version}</strong>
        </div>
        <div className="version-update-link">
          <span className="field-label">手动更新地址</span>
          <a href={APP_UPDATE_URL} target="_blank" rel="noopener noreferrer">
            {APP_UPDATE_URL}
          </a>
          <span className="version-update-manual">{APP_UPDATE_MANUAL_MESSAGE}</span>
        </div>
        <div className="version-code-block">
          <span className="field-label">提取码</span>
          <code className="version-code">{APP_UPDATE_EXTRACT_CODE}</code>
          <button type="button" className="button button-quiet" onClick={() => void copyExtractCode()}>
            <Icon name="catalog" size={15} /> {copied ? '已复制提取码' : '复制提取码'}
          </button>
        </div>
      </div>
      <div className="version-update-actions">
        <a
          className="button button-primary"
          href={APP_UPDATE_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon name="download" size={16} /> 前往下载最新版
        </a>
        <span>蓝奏云 · 手动下载 · 不会静默检测或自动覆盖更新</span>
      </div>
      <div className="version-update-steps">
        <strong>手动更新步骤</strong>
        <ol>
          <li>关闭旧的控制台窗口，确认本地服务已停止。</li>
          <li>打开蓝奏云地址下载最新版，提取码为 <code>{APP_UPDATE_EXTRACT_CODE}</code>。</li>
          <li>解压新包并覆盖程序文件（例如启动脚本、dist、runtime 等）；不要覆盖数据。</li>
          <li>
            不要删除或覆盖本机数据目录 <code>%LocalAppData%\GMSRQ</code> 与其中的 <code>backups</code>；
            现有数据会自动保留。
          </li>
        </ol>
        <p>
          Quanah Tracker 不会抓取蓝奏云页面，也不会自动下载、解压或覆盖程序。自动版本检测不可用时会直接提示
          “{APP_UPDATE_MANUAL_MESSAGE}”，不影响启动和本地记录。
        </p>
      </div>
      <div className="service-exit-panel">
        <div>
          <strong>退出本地服务</strong>
          <p>关闭旧控制台窗口或点击这里都会停止本地 Node 服务；退出后不会在后台残留服务进程。</p>
        </div>
        <button
          type="button"
          className="button button-danger"
          onClick={() => void exitLocalService()}
          disabled={shuttingDown || stopped}
        >
          <Icon name="close" size={16} /> {stopped ? '本地服务已退出' : shuttingDown ? '正在退出…' : '退出本地服务'}
        </button>
      </div>
      {stopped && (
        <p className="service-exit-message" role="status">
          本地服务已退出，可以安全关闭此页面；需要再次使用时重新双击启动脚本。
        </p>
      )}
      {shutdownError && (
        <p className="inline-error" role="alert">退出失败：{shutdownError}</p>
      )}
    </section>
  );
}
