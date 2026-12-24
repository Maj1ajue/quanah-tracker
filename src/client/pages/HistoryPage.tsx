import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SessionStatus } from '../../shared/domain.ts';
import { formatClock, formatDuration } from '../../shared/domain.ts';
import type {
  SessionListResponse,
  SessionView,
} from '../../shared/types.ts';
import { api, errorMessage } from '../api.ts';
import { Icon } from '../icons.tsx';
import {
  ActivityMark,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  StatusBadge,
} from '../ui.tsx';
import {
  formatDropRate,
  formatPanelValue,
  formatShortDateTime,
  sessionTitle,
  STATUS_LABELS,
} from '../utils.ts';
import { navigate } from '../App.tsx';

const FILTERS: Array<{ value: 'all' | SessionStatus; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'running', label: '计时中' },
  { value: 'pending', label: '待确认' },
  { value: 'completed', label: '已完成' },
  { value: 'void', label: '已作废' },
];

function recordedResourceCount(session: SessionView, positiveOnly = false): number {
  return new Set(
    session.loot
      .filter((line) => !positiveOnly || line.quantity > 0)
      .map((line) => line.resourceId),
  ).size;
}

export function HistoryPage() {
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | SessionStatus>('all');

  const load = useCallback(async () => {
    try {
      const data = await api<SessionListResponse>('/api/sessions');
      setSessions(data.sessions);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hasRunning = sessions.some((session) => session.status === 'running');
  useEffect(() => {
    if (!hasRunning) return;
    const timer = window.setInterval(() => void load(), 1000);
    return () => window.clearInterval(timer);
  }, [hasRunning, load]);

  const counts = useMemo(() => {
    const result: Record<string, number> = { all: sessions.length };
    for (const session of sessions) {
      result[session.status] = (result[session.status] ?? 0) + 1;
    }
    return result;
  }, [sessions]);
  const visible =
    filter === 'all'
      ? sessions
      : sessions.filter((session) => session.status === filter);
  const completedCount = sessions.filter((s) => s.status === 'completed').length;
  const completedEffective = sessions
    .filter((s) => s.status === 'completed')
    .reduce((sum, s) => sum + (s.effectiveSeconds ?? 0), 0);

  return (
    <div className="page history-page">
      <header className="page-heading">
        <div>
          <div className="eyebrow">SESSION ARCHIVE</div>
          <h1>每一局，都有来路。</h1>
          <p>正在计时、待确认、已完成和作废的记录都在这里。点开任意一局，查看它的物品和计算过程。</p>
        </div>
        <button className="button button-quiet" onClick={() => void load()}>
          <Icon name="rotate" size={17} /> 刷新
        </button>
      </header>

      <div className="summary-row">
        <div className="summary-tile">
          <span>记录总数</span>
          <strong>{sessions.length}</strong>
          <small>包含进行中和已作废</small>
        </div>
        <div className="summary-tile">
          <span>已完成</span>
          <strong>{completedCount}</strong>
          <small>进入统计的局数</small>
        </div>
        <div className="summary-tile">
          <span>累计有效用时</span>
          <strong>{formatClock(completedEffective)}</strong>
          <small>只计算已完成的局</small>
        </div>
      </div>

      <div className="filter-row" role="group" aria-label="按状态筛选">
        {FILTERS.map((item) => (
          <button
            key={item.value}
            className={`filter-pill${filter === item.value ? ' active' : ''}`}
            aria-pressed={filter === item.value}
            onClick={() => setFilter(item.value)}
          >
            {item.label}
            <span>{counts[item.value] ?? 0}</span>
          </button>
        ))}
      </div>

      {error && <ErrorBlock message={error} onRetry={() => void load()} />}

      {loading ? (
        <LoadingBlock label="正在翻找记录…" />
      ) : visible.length === 0 ? (
        <div className="card">
          <EmptyState
            title={sessions.length === 0 ? '还没有任何记录' : '这个状态下没有记录'}
            description={
              sessions.length === 0
                ? '从计时工作台开始第一局。每局结束后，这里会留下时间、掉落和均产。'
                : '换一个状态筛选，或者回到计时工作台开始新的一局。'
            }
            action={
              sessions.length === 0 ? (
                <button className="button button-primary" onClick={() => navigate('/home')}>
                  <Icon name="plus" size={17} /> 开始第一局
                </button>
              ) : (
                <button className="button button-quiet" onClick={() => setFilter('all')}>
                  查看全部
                </button>
              )
            }
          />
        </div>
      ) : (
        <div className="table-card">
          <div className="table-scroll">
            <table className="history-table">
              <thead>
                <tr>
                  <th>开始时间</th>
                  <th>这一局</th>
                  <th>装备方案快照</th>
                  <th>用时</th>
                  <th>已录物品</th>
                  <th>状态</th>
                  <th><span className="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((session) => (
                  <tr key={session.id} className={session.status === 'void' ? 'row-void' : undefined}>
                    <td>
                      <span className="date-primary">{formatShortDateTime(session.startedAt)}</span>
                      <span className="date-secondary">{new Date(session.startedAt).getFullYear()} 年</span>
                    </td>
                    <td>
                      <div className="history-title-cell">
                        <ActivityMark activity={session.activity} compact />
                        <strong>{sessionTitle(session)}</strong>
                      </div>
                      {session.note && <small className="history-note">{session.note}</small>}
                    </td>
                    <td className="history-loadout-cell">
                      {session.loadout ? (
                        <>
                          <strong className="history-loadout-name">{session.loadout.name}</strong>
                          <small className="history-medium">
                            面板 {formatPanelValue(session.loadout.panelValue)}
                          </small>
                          <small className="history-medium">
                            掉率 {formatDropRate(session.loadout.dropRateBp)}
                          </small>
                        </>
                      ) : (
                        <>
                          <strong className="history-loadout-name">未记录</strong>
                          <small className="history-medium">面板 未记录</small>
                          <small className="history-medium">掉率 未记录</small>
                        </>
                      )}
                    </td>
                    <td>
                      {session.status === 'running' ? (
                        <span className="muted-number">计时中</span>
                      ) : session.actualMs !== null ? (
                        <>
                          <span className="mono-value">{formatDuration(Math.floor(session.actualMs / 1000))}</span>
                          {session.status === 'completed' && session.effectiveSeconds !== null && (
                            <small className="history-medium">
                              有效 {formatDuration(session.effectiveSeconds)}
                            </small>
                          )}
                        </>
                      ) : (
                        <span className="muted-number">—</span>
                      )}
                    </td>
                    <td>
                      {recordedResourceCount(session) === 0 ? (
                        <span className="muted-number">未记录</span>
                      ) : (
                        <>
                          <strong className="mono-value">
                            {recordedResourceCount(session)} 项
                          </strong>
                          <small className="history-medium">
                            {recordedResourceCount(session, true)} 项有数量
                          </small>
                        </>
                      )}
                    </td>
                    <td><StatusBadge status={session.status} /></td>
                    <td className="history-action-cell">
                      <a
                        className="row-open"
                        href={`#/session/${session.id}`}
                        aria-label={`打开 ${sessionTitle(session)} ${STATUS_LABELS[session.status]}`}
                      >
                        打开 <Icon name="chevronRight" size={16} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
