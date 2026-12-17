export type RangeKey =
  | "today"
  | "7d"
  | "30d"
  | "this-month"
  | "last-month"
  | "this-quarter"
  | "this-year"
  | "custom"
  | "all";

export const RANGE_OPTIONS: { value: RangeKey; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 Days" },
  { value: "30d", label: "Last 30 Days" },
  { value: "this-month", label: "This Month" },
  { value: "last-month", label: "Last Month" },
  { value: "this-quarter", label: "This Quarter" },
  { value: "this-year", label: "This Year" },
  { value: "custom", label: "Custom Range" },
  { value: "all", label: "All Time" },
];

export function dayStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function todayStr(): string {
  return dayStr(new Date());
}

export function parseDay(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function addDays(s: string, n: number): string {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return dayStr(d);
}

export function addMonths(s: string, n: number): string {
  const d = parseDay(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return dayStr(d);
}

export function monthStart(s: string): string {
  const d = parseDay(s);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

export function monthEnd(s: string): string {
  const d = parseDay(s);
  return dayStr(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

export function monthKey(s: string): string {
  return s.slice(0, 7);
}

export function periodRange(period: string, base = todayStr()): { start: string; end: string } {
  const d = parseDay(base);
  switch (period) {
    case "Daily":
      return { start: base, end: base };
    case "Weekly": {
      const offset = (d.getDay() + 6) % 7;
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
      return { start: dayStr(start), end: dayStr(end) };
    }
    case "Quarterly": {
      const qStart = Math.floor(d.getMonth() / 3) * 3;
      return {
        start: dayStr(new Date(d.getFullYear(), qStart, 1)),
        end: dayStr(new Date(d.getFullYear(), qStart + 3, 0)),
      };
    }
    case "Annual":
      return { start: `${d.getFullYear()}-01-01`, end: `${d.getFullYear()}-12-31` };
    case "Monthly":
    default:
      return { start: monthStart(base), end: monthEnd(base) };
  }
}

export function periodMatches(period: string, start: string, end: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return false;
  if (start > end) return false;
  const expected = periodRange(period, start);
  return expected.start === start && expected.end === end;
}

export function monthLabel(key: string, short = true): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString("en-US", { month: short ? "short" : "long", year: "numeric" });
}

export function prettyDate(s: string | null | undefined): string {
  if (!s) return "—";
  const d = parseDay(s.slice(0, 10));
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function prettyDateTime(s: string | null | undefined): string {
  if (!s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function daysBetween(a: string, b: string): number {
  const ms = parseDay(b).getTime() - parseDay(a).getTime();
  return Math.round(ms / 86400000);
}

export type ResolvedRange = {
  key: RangeKey;
  start: string;
  end: string;
  label: string;
  prevStart: string;
  prevEnd: string;
  days: number;
};

export function resolveRange(key: RangeKey, from?: string, to?: string): ResolvedRange {
  const today = todayStr();
  let start = today;
  let end = today;
  let label = "Today";

  switch (key) {
    case "today":
      break;
    case "7d":
      start = addDays(today, -6);
      label = "Last 7 days";
      break;
    case "30d":
      start = addDays(today, -29);
      label = "Last 30 days";
      break;
    case "this-month":
      start = monthStart(today);
      end = monthEnd(today);
      label = "This month";
      break;
    case "last-month": {
      const prev = addMonths(monthStart(today), -1);
      start = monthStart(prev);
      end = monthEnd(prev);
      label = "Last month";
      break;
    }
    case "this-quarter": {
      const m = parseDay(today).getMonth();
      const qStartMonth = Math.floor(m / 3) * 3;
      const d = parseDay(today);
      start = dayStr(new Date(d.getFullYear(), qStartMonth, 1));
      end = dayStr(new Date(d.getFullYear(), qStartMonth + 3, 0));
      label = "This quarter";
      break;
    }
    case "this-year": {
      const y = parseDay(today).getFullYear();
      start = `${y}-01-01`;
      end = `${y}-12-31`;
      label = "This year";
      break;
    }
    case "custom": {
      start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : monthStart(today);
      end = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : today;
      if (start > end) [start, end] = [end, start];
      label = `${start} → ${end}`;
      break;
    }
    case "all":
      start = "2000-01-01";
      end = "2999-12-31";
      label = "All time";
      break;
  }

  const days = Math.max(1, daysBetween(start, end) + 1);
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(days - 1));
  return { key, start, end, label, prevStart, prevEnd, days };
}

export function lastNMonthKeys(n: number, endKey = monthKey(todayStr())): string[] {
  const keys: string[] = [];
  const d = parseDay(`${endKey}-01`);
  for (let i = n - 1; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    keys.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`);
  }
  return keys;
}
