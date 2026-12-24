import type { CSSProperties } from 'react';

const LEAVES = [
  { left: '9%', size: 16, duration: 24, delay: -4, drift: 44, opacity: 0.16 },
  { left: '28%', size: 11, duration: 31, delay: -17, drift: -30, opacity: 0.12 },
  { left: '53%', size: 14, duration: 27, delay: -9, drift: 56, opacity: 0.13 },
  { left: '72%', size: 18, duration: 35, delay: -23, drift: -42, opacity: 0.15 },
  { left: '89%', size: 12, duration: 29, delay: -13, drift: 34, opacity: 0.12 },
];

const LEAF_PATH =
  'M16 1.8 18.4 7l3-1.3-.5 4 4.6-1.5-1.8 4.2 4.1 1.3-3.2 3.2 3.6 2.1-4.2 2 .8 3-4.6-.8-1.3 4.7-1.2-4.7-4.6.8.8-3-4.2-2 3.6-2.1-3.2-3.2 4.1-1.3-1.8-4.2 4.6 1.5-.5-4 3 1.3L16 1.8Z';

/** 固定定位的少量枫叶，不接收鼠标事件。 */
export function AmbientDecor() {
  return (
    <div className="ambient-decor" aria-hidden="true">
      {LEAVES.map((leaf, index) => {
        const style = {
          left: leaf.left,
          width: leaf.size,
          height: leaf.size,
          '--leaf-duration': `${leaf.duration}s`,
          '--leaf-delay': `${leaf.delay}s`,
          '--leaf-drift': `${leaf.drift}px`,
          '--leaf-opacity': leaf.opacity,
        } as CSSProperties;
        return (
          <span className={`maple-leaf leaf-${index + 1}`} style={style} key={index}>
            <svg viewBox="0 0 32 32">
              <path d={LEAF_PATH} />
              <path d="M16 10v20" />
            </svg>
          </span>
        );
      })}
    </div>
  );
}
