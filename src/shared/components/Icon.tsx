import type { ReactNode } from 'react';

const shapes = {
  pulse: <path d="M2 12h4l3-7 5 14 3-7h5" />,
  home: (
    <>
      <path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M9 21v-7h6v7" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
  library: (
    <>
      <path d="M4 4v16M9 4v16m5-15 5 14" />
    </>
  ),
  playlist: (
    <>
      <path d="M4 6h16M4 11h16M4 16h8m5-1 4 3-4 3z" />
    </>
  ),
  heart: (
    <path d="M20.8 8.7c0 4.4-8.8 9.7-8.8 9.7S3.2 13.1 3.2 8.7a4.4 4.4 0 0 1 8.8-.2 4.4 4.4 0 0 1 8.8.2Z" />
  ),
  music: (
    <>
      <path d="M9 17V5l11-2v12M9 8l11-2" />
      <ellipse cx="6" cy="17" rx="3" ry="2" />
      <ellipse cx="17" cy="15" rx="3" ry="2" />
    </>
  ),
  queue: (
    <>
      <path d="M4 6h16M4 12h16M4 18h11" />
      <circle cx="20" cy="18" r=".6" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <path d="M9 4v4m6 2v4m-6 2v4" strokeWidth="3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  play: <path d="m9 5 11 7-11 7z" fill="currentColor" />,
  pause: (
    <>
      <path d="M9 5v14m6-14v14" strokeWidth="3.2" />
    </>
  ),
  previous: (
    <>
      <path d="M5 5v14" />
      <path d="m18 5-10 7 10 7z" fill="currentColor" />
    </>
  ),
  next: (
    <>
      <path d="M19 5v14" />
      <path d="m6 5 10 7-10 7z" fill="currentColor" />
    </>
  ),
  shuffle: (
    <path d="M3 6h3c5 0 6 12 11 12h4m-3-3 3 3-3 3M3 18h3c1.4 0 2.6-1 3.6-2.4m4.7-7.2C15.2 7 16 6 18 6h3m-3-3 3 3-3 3" />
  ),
  repeat: (
    <path d="m16 3 4 4-4 4m4-4H7a3 3 0 0 0-3 3v1m4 10-4-4 4-4m-4 4h13a3 3 0 0 0 3-3v-1" />
  ),
  volume: (
    <path d="M3 9v6h4l5 4V5L7 9zm13-1a6 6 0 0 1 0 8m2-11a9 9 0 0 1 0 14" />
  ),
  database: (
    <>
      <ellipse cx="12" cy="6" rx="8" ry="3" />
      <path d="M4 6v6c0 4 16 4 16 0V6M4 12v6c0 4 16 4 16 0v-6" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12m-4-4 4 4 4-4M5 17v3h14v-3" />
    </>
  ),
  check: <path d="m5 12 4 4 10-10" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof shapes;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {shapes[name]}
    </svg>
  );
}
