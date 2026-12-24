import { useCallback, useEffect, useState } from 'react';
import type { CatalogResponse } from '../shared/types.ts';
import { api, errorMessage } from './api.ts';
import { AmbientDecor } from './AmbientDecor.tsx';
import { AppreciationFloat } from './components/AppreciationFloat.tsx';
import { BossPage } from './pages/BossPage.tsx';
import { ForgePage } from './pages/ForgePage.tsx';
import { GlobalCountdown } from './GlobalCountdown.tsx';
import { Icon, type IconName } from './icons.tsx';
import { CatalogPage } from './pages/CatalogPage.tsx';
import { GoalsPage } from './pages/GoalsPage.tsx';
import { HistoryPage } from './pages/HistoryPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { InventoryPage } from './pages/InventoryPage.tsx';
import { SessionPage } from './pages/SessionPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { StatsPage } from './pages/StatsPage.tsx';
import { ErrorBlock, LoadingBlock, useToast } from './ui.tsx';

export type Route =
  | { name: 'home' }
  | { name: 'history' }
  | { name: 'inventory' }
  | { name: 'stats' }
  | { name: 'goals' }
  | { name: 'boss' }
  | { name: 'forge' }
  | { name: 'catalog' }
  | { name: 'settings' }
  | { name: 'session'; id: string };

export function navigate(path: string): void {
  window.location.hash = path;
}

function parseRoute(): Route {
  const hash = window.location.hash.replace(/^#/, '') || '/home';
  const session = hash.match(/^\/session\/([^/?#]+)/);
  if (session) {
    try {
      return { name: 'session', id: decodeURIComponent(session[1]!) };
    } catch {
      return { name: 'history' };
    }
  }
  if (hash.startsWith('/history')) return { name: 'history' };
  if (hash.startsWith('/inventory')) return { name: 'inventory' };
  if (hash.startsWith('/stats')) return { name: 'stats' };
  if (hash.startsWith('/goals')) return { name: 'goals' };
  if (hash.startsWith('/boss')) return { name: 'boss' };
  if (hash.startsWith('/forge')) return { name: 'forge' };
  if (hash.startsWith('/catalog')) return { name: 'catalog' };
  if (hash.startsWith('/settings')) return { name: 'settings' };
  return { name: 'home' };
}

const NAV: { key: Route['name']; label: string; path: string; icon: IconName }[] = [
  { key: 'home', label: '计时工作台', path: '/home', icon: 'home' },
  { key: 'history', label: '历史记录', path: '/history', icon: 'history' },
  { key: 'inventory', label: '现有资源', path: '/inventory', icon: 'inventory' },
  { key: 'stats', label: '数据统计', path: '/stats', icon: 'chart' },
  { key: 'goals', label: '囤货目标', path: '/goals', icon: 'target' },
  { key: 'boss', label: 'BOSS 统计', path: '/boss', icon: 'shield' },
  { key: 'forge', label: '装备强化消耗', path: '/forge', icon: 'spark' },
  { key: 'catalog', label: '物品与目录', path: '/catalog', icon: 'catalog' },
  { key: 'settings', label: '设置与备份', path: '/settings', icon: 'settings' },
];

export function App() {
  const [route, setRoute] = useState<Route>(parseRoute);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const toast = useToast();

  useEffect(() => {
    const onHash = () => {
      setRoute(parseRoute());
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const refreshCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const next = await api<CatalogResponse>('/api/catalog');
      if (
        !Array.isArray(next.resources) ||
        !Array.isArray(next.loadouts) ||
        typeof next.settings?.activeLoadoutSlot !== 'number'
      ) {
        throw new Error(
          '本机服务仍是旧版本，与当前页面不匹配。请关闭旧版黑色的 Quanah Tracker 控制台窗口，然后重新双击“启动QuanahTracker.cmd”。',
        );
      }
      setCatalog(next);
      setCatalogError(null);
      return next;
    } catch (error) {
      setCatalogError(errorMessage(error));
      throw error;
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    refreshCatalog().catch((error) => toast(errorMessage(error), 'error'));
  }, [refreshCatalog, toast]);

  const activeNav =
    route.name === 'session' ? 'history' : route.name;

  return (
    <div className="app-shell">
      <AmbientDecor />
      <aside className="sidebar">
        <a className="brand" href="#/home" aria-label="Quanah Tracker 计时工作台">
          <i className="brand-corner brand-corner-tl" aria-hidden="true" />
          <i className="brand-corner brand-corner-tr" aria-hidden="true" />
          <i className="brand-corner brand-corner-bl" aria-hidden="true" />
          <i className="brand-corner brand-corner-br" aria-hidden="true" />
          <span className="brand-mark">
            <svg viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="19" r="12.2" />
              <path className="brand-mark-tail" d="m26 25 7.5 7" />
              <path className="brand-mark-spark" d="m20 7 2.7 5.2L28 15l-5.3 2.8L20 23l-2.7-5.2L12 15l5.3-2.8L20 7Z" />
            </svg>
          </span>
          <span>
            <strong>Quanah Tracker</strong>
            <small>Q区资源记录台</small>
          </span>
        </a>
        <nav className="nav" aria-label="主导航">
          <div className="nav-kicker">工作区</div>
          {NAV.map((item) => (
            <a
              key={item.key}
              href={`#${item.path}`}
              className={`nav-item${activeNav === item.key ? ' active' : ''}`}
              aria-current={activeNav === item.key ? 'page' : undefined}
            >
              <Icon name={item.icon} size={19} />
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
        <div className="sidebar-note">
          <div className="sidebar-note-icon">
            <Icon name="shield" size={18} />
          </div>
          <div>
            <strong>只在这台电脑上</strong>
            <p>没有账号，没有上传，也不接触游戏进程。</p>
          </div>
        </div>
        <div className="sidebar-foot">
          <span>GMS QUANAH WORLD</span>
          <span>v1.4</span>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-crumb">
            <span>QUANAH TRACKER</span>
            <span className="topbar-slash">/</span>
            <span>Q区资源记录台</span>
          </div>
          <div className="topbar-right">
            <GlobalCountdown />
            <div className="local-pill">
              <span className="local-dot" />
              仅本机 · 离线可用
            </div>
          </div>
        </header>
        <main className="page-content">
          {loadingCatalog && !catalog ? (
            <LoadingBlock label="正在整理你的本地记录台…" />
          ) : catalogError && !catalog ? (
            <ErrorBlock
              message={catalogError}
              onRetry={() => void refreshCatalog().catch(() => undefined)}
            />
          ) : catalog ? (
            route.name === 'home' ? (
              <HomePage catalog={catalog} refreshCatalog={refreshCatalog} />
            ) : route.name === 'history' ? (
              <HistoryPage />
            ) : route.name === 'inventory' ? (
              <InventoryPage catalog={catalog} />
            ) : route.name === 'stats' ? (
              <StatsPage catalog={catalog} />
            ) : route.name === 'goals' ? (
              <GoalsPage catalog={catalog} />
            ) : route.name === 'boss' ? (
              <BossPage catalog={catalog} />
            ) : route.name === 'forge' ? (
              <ForgePage catalog={catalog} />
            ) : route.name === 'catalog' ? (
              <CatalogPage catalog={catalog} refreshCatalog={refreshCatalog} />
            ) : route.name === 'settings' ? (
              <SettingsPage catalog={catalog} refreshCatalog={refreshCatalog} />
            ) : (
              <SessionPage
                key={route.id}
                id={route.id}
                catalog={catalog}
                refreshCatalog={refreshCatalog}
              />
            )
          ) : null}
        </main>
        <footer className="app-footer">
          <p>
            <strong>Quanah Tracker</strong> · 非官方粉丝工具，与 Nexon、冒险岛官方及 GMS Quanah World 运营方无关。
          </p>
          <p>
            本地运行 · 手动录入 · 不登录游戏账号 · 不读取内存 · 不拦截封包 · 不自动操作 · 不上传数据。
          </p>
          <p>
            素材版权归原权利方所有，请勿直接分发未授权素材 · 反馈：
            <a href="mailto:ciccicham@outlook.com">ciccicham@outlook.com</a> · QQ 724504353 · MIT License
          </p>
        </footer>
        <AppreciationFloat />
      </div>
    </div>
  );
}
