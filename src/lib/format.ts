const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  INR: "₹",
  EUR: "€",
  GBP: "£",
  AED: "AED ",
  SGD: "S$",
};

export function fmtMoney(value: number, currency = "USD", opts?: { compact?: boolean; decimals?: number }) {
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const abs = Math.abs(value);
  if (opts?.compact) {
    if (abs >= 1_000_000) return `${value < 0 ? "-" : ""}${symbol}${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 10_000) return `${value < 0 ? "-" : ""}${symbol}${(abs / 1_000).toFixed(1)}K`;
  }
  const digits = opts?.decimals ?? 0;
  return `${value < 0 ? "-" : ""}${symbol}${abs.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function fmtPct(value: number | null | undefined, digits = 1) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}%`;
}

export function pct(part: number, whole: number) {
  if (!whole) return 0;
  return (part / whole) * 100;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}
