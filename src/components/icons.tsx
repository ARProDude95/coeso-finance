import React from "react";

const paths: Record<string, string> = {
  overview: "M3 12h7V3H3v9Zm0 9h7v-6H3v6Zm11 0h7V12h-7v9Zm0-18v6h7V3h-7Z",
  revenue: "M4 19h16M7 16V9m5 7V5m5 11v-5",
  transactions: "M4 7h13l-3-3m3 3-3 3M20 17H7l3-3m-3 3 3 3",
  goals: "M12 21a9 9 0 1 0-9-9m9-4v4l3 2m6 3h-4m-2 5-2-4",
  streams:
    "M3 12h4l2.5-6 3 12 2.5-6h6",
  sales: "M3 17l5-5 4 3 8-8M16 7h5v5",
  clients: "M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM21 20v-1a2.6 2.6 0 0 0-2-2.5M15.5 4.2a3.5 3.5 0 0 1 0 6.6",
  subscriptions:
    "M4 5h16v14H4zM4 9h16M8 14h4",
  expenses: "M12 3v18m5-14H9.5a2.5 2.5 0 0 0 0 5H14a2.5 2.5 0 0 1 0 5H7",
  forecast: "M4 18l5-6 4 3 7-9M16 6h4v4",
  reports: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5",
  notifications: "M18 8a6 6 0 1 0-12 0c0 6-3 7-3 7h18s-3-1-3-7M10.5 20a2 2 0 0 0 3 0",
  team: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-6 9v-1a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v1M17 8h4M19 6v4",
  settings:
    "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm8-3.5c0-.6-.1-1.1-.2-1.7l1.7-1.2-1.6-2.8-2 .8c-.9-.7-1.9-1.2-3-1.5L14.5 3h-3.3l-.4 2.1c-1.1.3-2.1.8-3 1.5l-2-.8L4.2 8.6l1.7 1.2a8 8 0 0 0 0 3.4l-1.7 1.2 1.6 2.8 2-.8c.9.7 1.9 1.2 3 1.5l.4 2.1h3.3l.4-2.1c1.1-.3 2.1-.8 3-1.5l2 .8 1.6-2.8-1.7-1.2c.1-.6.2-1.1.2-1.7Z",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 5 5",
  bell: "M18 8a6 6 0 1 0-12 0c0 6-3 7-3 7h18s-3-1-3-7M10.5 20a2 2 0 0 0 3 0",
  plus: "M12 5v14M5 12h14",
  chevron: "M9 6l6 6-6 6",
  down: "M6 9l6 6 6-6",
  download: "M12 3v12m0 0 4-4m-4 4-4-4M4 20h16",
  up: "M12 19V7m0 0-5 5m5-5 5 5",
  check: "M4 12.5l5 5L20 6.5",
  x: "M6 6l12 12M18 6 6 18",
  menu: "M3 6h18M3 12h18M3 18h18",
  logout: "M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h9",
  calendar: "M4 6h16v14H4zM8 3v4M16 3v4M4 11h16",
  filter: "M4 5h16M7 12h10M10 19h4",
  trash: "M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6",
  edit: "M4 20h4l10-10-4-4L4 16v4zM14 6l4 4",
  sparkles: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3ZM19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z",
  warning: "M12 4l9 16H3l9-16Zm0 4v6m0 3v.5",
  users: "M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
  box: "M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 0v9m8-4.5-8 4.5m-8-4.5 8 4.5",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2",
  card: "M3 6h18v12H3zM3 10h18M7 15h4",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-3.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z",
  external: "M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  print: "M7 8V3h10v5M7 17H4V9h16v8h-3M7 13h10v8H7z",
  arrowRight: "M4 12h16m0 0-6-6m6 6-6 6",
};

export function Icon({
  name,
  size = 17,
  className,
  fill = false,
  strokeWidth = 1.7,
}: {
  name: string;
  size?: number;
  className?: string;
  fill?: boolean;
  strokeWidth?: number;
}) {
  const d = paths[name] ?? paths.box;
  const isFilled = fill || ["overview", "check", "target", "sparkles", "warning"].includes(name);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={isFilled ? "currentColor" : "none"}
      stroke={isFilled ? "none" : "currentColor"}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
