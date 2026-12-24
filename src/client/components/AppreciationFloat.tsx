import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Modal } from '../ui.tsx';
import {
  APPRECIATION_POSTER_SRC,
  readAppreciationFloatPreferences,
  setAppreciationFloatVisible,
  subscribeAppreciationFloatPreferences,
  writeAppreciationFloatPreferences,
} from '../appreciation.ts';

const POSTER_SRC = APPRECIATION_POSTER_SRC;

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * 全局赞赏入口：默认贴在右侧，可拖动、刷新后保留位置；关闭后可在设置页重新开启。
 * 只显示本地海报/赞赏码，不发起任何网络请求。
 */
export function AppreciationFloat() {
  const [preferences, setPreferences] = useState(readAppreciationFloatPreferences);
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [viewportTick, setViewportTick] = useState(0);
  const rootRef = useRef<HTMLElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => subscribeAppreciationFloatPreferences(setPreferences), []);
  useEffect(() => {
    if (!preferences.visible) setOpen(false);
  }, [preferences.visible]);
  useEffect(() => {
    const onResize = () => setViewportTick((value) => value + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!preferences.visible) return null;

  const rootWidth = rootRef.current?.offsetWidth ?? 112;
  const rootHeight = rootRef.current?.offsetHeight ?? 170;
  const positionedStyle =
    preferences.x !== null && preferences.y !== null
      ? {
          left: `${clamp(preferences.x, 8, window.innerWidth - rootWidth - 8)}px`,
          top: `${clamp(preferences.y, 8, window.innerHeight - rootHeight - 8)}px`,
          right: 'auto',
        }
      : undefined;

  function pointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      lastX: rect.left,
      lastY: rect.top,
      moved: false,
    };
    suppressClickRef.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    drag.moved = true;
    suppressClickRef.current = true;
    setDragging(true);
    const width = rootRef.current?.offsetWidth ?? rootWidth;
    const height = rootRef.current?.offsetHeight ?? rootHeight;
    const x = clamp(drag.originX + dx, 8, window.innerWidth - width - 8);
    const y = clamp(drag.originY + dy, 8, window.innerHeight - height - 8);
    drag.lastX = x;
    drag.lastY = y;
    setPreferences((current) => ({ ...current, x, y }));
  }

  function finishPointer(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // 指针捕获可能已由浏览器释放。
    }
    setDragging(false);
    if (drag.moved) {
      writeAppreciationFloatPreferences({
        ...readAppreciationFloatPreferences(),
        x: drag.lastX,
        y: drag.lastY,
      });
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
  }

  return (
    <>
      <aside
        ref={rootRef}
        className={`appreciation-float${dragging ? ' is-dragging' : ''}`}
        aria-label="赞赏悬浮入口"
        style={positionedStyle}
        data-viewport-tick={viewportTick}
      >
        <button
          type="button"
          className="appreciation-float-main"
          aria-label="打开赞赏支持"
          aria-haspopup="dialog"
          onClick={() => {
            if (suppressClickRef.current) return;
            setOpen(true);
          }}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={finishPointer}
        >
          <span className="appreciation-float-glyph" aria-hidden="true">赏</span>
          <strong>赞赏</strong>
          <small>{missing ? '码暂缺' : '支持作者'}</small>
        </button>
        <button
          type="button"
          className="appreciation-float-close"
          aria-label="关闭赞赏悬浮入口"
          title="关闭赞赏悬浮入口"
          onClick={() => setAppreciationFloatVisible(false)}
        >
          ×
        </button>
      </aside>
      {open && (
        <Modal
          open
          wide
          title="支持作者 / 赞赏"
          eyebrow="APPRECIATION"
          onClose={() => setOpen(false)}
          footer={
            <button type="button" className="button button-quiet" onClick={() => setOpen(false)}>
              关闭预览
            </button>
          }
        >
          {missing ? (
            <div className="sponsor-placeholder sponsor-modal-placeholder">
              赞赏码图片暂未找到；可先通过邮箱或 QQ 联系作者。
            </div>
          ) : (
            <div className="sponsor-modal-image">
              <img src={POSTER_SRC} alt="支持作者的赞赏码" onError={() => setMissing(true)} />
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
