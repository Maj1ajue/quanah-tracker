import type { CSSProperties } from 'react';
import type { ResourceView } from '../../shared/types.ts';

type IconResource = Pick<ResourceView, 'id' | 'name' | 'category' | 'icon'>;

/**
 * 有游戏图标时直接使用；无图标时用 CSS/内联 SVG 画宝石、卷轴或木牌，并保留首字。
 */
export function ResourceIcon({
  resource,
  size = 32,
  className = '',
}: {
  resource: IconResource;
  size?: number;
  className?: string;
}) {
  const style = { '--resource-icon-size': `${size}px` } as CSSProperties;
  const tone =
    resource.id === 'qcoin' || resource.id === 'allotment-card'
      ? 'special'
      : resource.category === 'jewel'
        ? 'jewel'
        : resource.category === 'equipment'
          ? 'chest'
          : 'plain';
  if (resource.icon) {
    return (
      <span
        className={`resource-icon resource-icon-image tone-${tone} ${className}`}
        style={style}
      >
        <img
          src={`/item-icons/${resource.icon}`}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
        />
      </span>
    );
  }
  const shape =
    resource.category === 'jewel'
      ? 'gem'
      : resource.category === 'coupon'
        ? 'scroll'
        : 'plaque';
  return (
    <span
      className={`resource-icon resource-icon-fallback fallback-${shape} ${className}`}
      style={style}
      aria-hidden="true"
    >
      {shape === 'gem' && (
        <svg viewBox="0 0 48 48">
          <path className="fallback-base" d="M13 8h22l8 12-19 22L5 20 13 8Z" />
          <path className="fallback-line" d="M5 20h38M13 8l11 12L35 8M24 20v22" />
          <path className="fallback-light" d="m13 8 11 12-7 0L9 16Z" />
        </svg>
      )}
      {shape === 'scroll' && (
        <svg viewBox="0 0 48 48">
          <path className="fallback-base" d="M10 12h28v24H10z" />
          <path className="fallback-roll" d="M7 10c0-4 7-4 7 0v4H7v-4Zm0 24c0-4 7-4 7 0v4H7v-4Zm27-22c0-4 7-4 7 0v4h-7v-4Zm0 24c0-4 7-4 7 0v4h-7v-4Z" />
          <path className="fallback-line" d="M16 18h16M16 24h16M16 30h10" />
        </svg>
      )}
      {shape === 'plaque' && (
        <svg viewBox="0 0 48 48">
          <path className="fallback-base" d="M8 11h32l4 6v14l-4 6H8l-4-6V17l4-6Z" />
          <path className="fallback-line" d="M8 16h32M8 32h32" />
          <circle className="fallback-nail" cx="10" cy="24" r="1.8" />
          <circle className="fallback-nail" cx="38" cy="24" r="1.8" />
        </svg>
      )}
      <span className="resource-icon-letter">{resource.name.slice(0, 1)}</span>
    </span>
  );
}
