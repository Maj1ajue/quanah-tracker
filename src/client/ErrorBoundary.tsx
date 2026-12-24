import { Component, type ErrorInfo, type ReactNode } from 'react';

export class AppErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Quanah Tracker 页面渲染失败', error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="fatal-shell">
        <div className="fatal-card">
          <div className="fatal-mark">!</div>
          <div>
            <div className="eyebrow">LOCAL UI ERROR</div>
            <h1>页面临时没有加载成功</h1>
            <p>
              这通常是旧版本机服务还在运行，或页面缓存与程序版本不一致。请关闭旧版黑色的
              Quanah Tracker 控制台窗口，重新双击“启动QuanahTracker.cmd”，再刷新此页。
            </p>
            <p className="fatal-detail">{this.state.error.message}</p>
            <button
              className="button button-primary button-large"
              onClick={() => window.location.reload()}
            >
              重新加载页面
            </button>
          </div>
        </div>
      </div>
    );
  }
}
