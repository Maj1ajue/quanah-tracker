import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type { SessionStatus } from '../shared/domain.ts';
import { Icon } from './icons.tsx';
import { STATUS_LABELS } from './utils.ts';

type ToastKind = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

type ToastPush = (message: string, kind?: ToastKind) => void;
const ToastContext = createContext<ToastPush>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Set<number>());

  const remove = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);
  const push = useCallback<ToastPush>(
    (message, kind = 'success') => {
      const id = nextId.current++;
      setItems((current) => [...current.slice(-3), { id, message, kind }]);
      const timer = window.setTimeout(() => {
        timers.current.delete(timer);
        remove(id);
      }, kind === 'error' ? 6500 : 3600);
      timers.current.add(timer);
    },
    [remove],
  );
  useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer);
    },
    [],
  );

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toast-stack" aria-live="polite" aria-atomic="false">
        {items.map((item) => (
          <div className={`toast toast-${item.kind}`} key={item.id} role="status">
            <span className="toast-mark">
              <Icon
                name={item.kind === 'success' ? 'check' : item.kind === 'error' ? 'close' : 'info'}
                size={15}
              />
            </span>
            <span>{item.message}</span>
            <button
              className="toast-dismiss"
              aria-label="关闭提示"
              onClick={() => remove(item.id)}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastPush {
  return useContext(ToastContext);
}

export function Modal({
  open,
  title,
  eyebrow,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={`modal-panel${wide ? ' modal-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="modal-head">
          <div>
            {eyebrow && <div className="eyebrow">{eyebrow}</div>}
            <h2>{title}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="关闭对话框">
            <Icon name="close" />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </section>
    </div>,
    document.body,
  );
}

export function StatusBadge({ status }: { status: SessionStatus }) {
  return (
    <span className={`status-badge status-${status}`}>
      <span className="status-dot" />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function ActivityMark({
  activity,
  compact = false,
}: {
  activity: 'hunt' | 'tower';
  compact?: boolean;
}) {
  return (
    <span className={`activity-mark activity-${activity}${compact ? ' compact' : ''}`}>
      <Icon name={activity === 'hunt' ? 'sword' : 'tower'} size={compact ? 14 : 17} />
      {activity === 'hunt' ? '刷怪' : '爬塔'}
    </span>
  );
}

export function LoadingBlock({ label = '正在读取本机数据…' }: { label?: string }) {
  return (
    <div className="loading-block" role="status">
      <span className="spinner" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBlock({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="error-block" role="alert">
      <div className="error-block-icon">
        <Icon name="info" size={22} />
      </div>
      <div>
        <strong>这一步没有成功</strong>
        <p>{message}</p>
      </div>
      {onRetry && (
        <button className="button button-quiet" onClick={onRetry}>
          重试
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-compass">
        <span />
        <Icon name="spark" size={24} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
