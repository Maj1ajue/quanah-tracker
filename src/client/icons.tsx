import type { SVGProps } from 'react';

export type IconName =
  | 'home'
  | 'history'
  | 'inventory'
  | 'camera'
  | 'chart'
  | 'catalog'
  | 'settings'
  | 'play'
  | 'stop'
  | 'check'
  | 'plus'
  | 'edit'
  | 'archive'
  | 'rotate'
  | 'download'
  | 'upload'
  | 'clock'
  | 'sword'
  | 'tower'
  | 'chevronLeft'
  | 'chevronRight'
  | 'save'
  | 'close'
  | 'info'
  | 'search'
  | 'shield'
  | 'spark'
  | 'target'
  | 'eyeOff'
  | 'void';

const paths: Record<IconName, React.ReactNode> = {
  home: (
    <>
      <path d="M3 10.8 12 3l9 7.8" />
      <path d="M5.5 9.5V21h13V9.5M9.5 21v-6h5v6" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </>
  ),
  inventory: (
    <>
      <path d="M5 8V5.5A1.5 1.5 0 0 1 6.5 4h11A1.5 1.5 0 0 1 19 5.5V8" />
      <path d="M4 8h16l1 4v8H3v-8l1-4Z" />
      <path d="M3 12h18M9 12v2h6v-2" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l1.5-2h7L17 8h3v11H4V8Z" />
      <circle cx="12" cy="13.3" r="3.3" />
    </>
  ),
  chart: (
    <>
      <path d="M4 20V4M4 20h17" />
      <path d="m7 15 4-5 3 3 5-7" />
    </>
  ),
  catalog: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6 1.7 1.7 0 0 0 10 3v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" />
    </>
  ),
  play: <path d="m8 5 11 7-11 7V5Z" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="1.5" />,
  check: <path d="m5 12.5 4.5 4.5L19 6.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  edit: (
    <>
      <path d="m4 20 4.2-1 10.7-10.7-3.2-3.2L5 15.8 4 20Z" />
      <path d="m13.8 7 3.2 3.2" />
    </>
  ),
  archive: (
    <>
      <path d="M4 8h16v12H4zM3 4h18v4H3z" />
      <path d="M9.5 12h5" />
    </>
  ),
  rotate: (
    <>
      <path d="M20 7v5h-5" />
      <path d="M4 17v-5h5M19 12a7 7 0 0 0-12-5L4 10M5 12a7 7 0 0 0 12 5l3-3" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5" />
      <path d="M4 17v3h16v-3" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
      <path d="M4 17v3h16v-3" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  sword: (
    <>
      <path d="m14 4 6 6-8.5 8.5-3.5.8.8-3.5L17.3 6.3" />
      <path d="m6 13 5 5M4 20l3.5-3.5" />
    </>
  ),
  tower: (
    <>
      <path d="M7 21V8l5-5 5 5v13M5 21h14" />
      <path d="M10 21v-4h4v4M10 10h.01M14 10h.01M12 13h.01" />
    </>
  ),
  chevronLeft: <path d="m15 5-7 7 7 7" />,
  chevronRight: <path d="m9 5 7 7-7 7" />,
  save: (
    <>
      <path d="M5 3h12l3 3v15H4V3h1Z" />
      <path d="M8 3v6h8V3M8 21v-7h8v7" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7h.01" />
    </>
  ),
  search: (
    <>
      <circle cx="10.7" cy="10.7" r="6.7" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 20 6v6c0 4.4-3.2 7.3-8 9-4.8-1.7-8-4.6-8-9V6l8-3Z" />
      <path d="m8.5 12 2.2 2.2 4.8-4.7" />
    </>
  ),
  spark: (
    <path d="m12 2 1.7 6.3L20 10l-6.3 1.7L12 18l-1.7-6.3L4 10l6.3-1.7L12 2ZM19 17l.7 2.3L22 20l-2.3.7L19 23l-.7-2.3L16 20l2.3-.7L19 17Z" />
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" />
    </>
  ),
  eyeOff: (
    <>
      <path d="m3 3 18 18" />
      <path d="M10.6 6.2A10.8 10.8 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-3.2 3.8M6.2 7.2C4.3 8.6 3 10.6 2.5 12c0 0 4 6 9.5 6 1.5 0 2.8-.3 4-.9" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </>
  ),
  void: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m9 9 6 6M15 9l-6 6" />
    </>
  ),
};

export function Icon({
  name,
  size = 20,
  ...rest
}: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {paths[name]}
    </svg>
  );
}
