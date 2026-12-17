import { createClient, type Client, type ResultSet, type Transaction } from "@libsql/client";
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import crypto from "node:crypto";

type Runner = Pick<Client, "execute">;

declare global {
  // eslint-disable-next-line no-var
  var __coesoClient: Client | undefined;
  // eslint-disable-next-line no-var
  var __coesoReady: Promise<void> | undefined;
}

function client(): Client {
  if (global.__coesoClient) return global.__coesoClient;
  const remote = process.env.TURSO_DATABASE_URL || process.env.COESO_DATABASE_URL || "";
  if (remote) {
    global.__coesoClient = createClient({ url: remote, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
    return global.__coesoClient;
  }
  // Local file for development and tests. On Vercel without a hosted URL this
  // falls back to the temporary /tmp folder, which does not keep data.
  const dir = process.env.COESO_DATA_DIR || (process.env.VERCEL ? "/tmp/coeso" : path.join(process.cwd(), "data"));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "coeso.db");
  global.__coesoClient = createClient({ url: pathToFileURL(file).href });
  return global.__coesoClient;
}

const txStore = new AsyncLocalStorage<Transaction>();

function runner(): Runner {
  return txStore.getStore() ?? client();
}

function ready(): Promise<void> {
  if (!global.__coesoReady) global.__coesoReady = migrate();
  return global.__coesoReady;
}

function clean(params: any[]): any[] {
  return params.map((p) => (p === undefined ? null : typeof p === "boolean" ? (p ? 1 : 0) : p));
}

function plain(rs: ResultSet): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  for (const row of rs.rows) {
    const o: Record<string, any> = {};
    for (let i = 0; i < rs.columns.length; i++) o[rs.columns[i]] = row[i];
    out.push(o);
  }
  return out;
}

export async function all<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  await ready();
  const rs = await runner().execute({ sql, args: clean(params) });
  return plain(rs) as T[];
}

export async function get<T = any>(sql: string, params: any[] = []): Promise<T | undefined> {
  const rows = await all<T>(sql, params);
  return rows[0];
}

export async function run(sql: string, params: any[] = []) {
  await ready();
  const rs = await runner().execute({ sql, args: clean(params) });
  return {
    changes: Number(rs.rowsAffected),
    lastInsertRowid: Number(rs.lastInsertRowid ?? 0),
  };
}

export async function transaction<T>(fn: () => Promise<T> | T): Promise<T> {
  await ready();
  if (txStore.getStore()) return fn();
  const tx = await client().transaction("write");
  try {
    const result = await txStore.run(tx, fn);
    await tx.commit();
    return result;
  } catch (err) {
    try {
      await tx.rollback();
    } catch {}
    throw err;
  }
}

export function nowIso() {
  return new Date().toISOString();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sales_teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  target_amount REAL NOT NULL DEFAULT 0,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'SALESPERSON',
  team_id INTEGER REFERENCES sales_teams(id) ON DELETE SET NULL,
  commission_rate REAL NOT NULL DEFAULT 10,
  commission_fixed REAL NOT NULL DEFAULT 0,
  target_amount REAL NOT NULL DEFAULT 0,
  join_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active',
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS financial_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#22C55E',
  archived INTEGER NOT NULL DEFAULT 0,
  demo INTEGER NOT NULL DEFAULT 0,
  UNIQUE(name, kind)
);

CREATE TABLE IF NOT EXISTS revenue_streams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  target_amount REAL NOT NULL DEFAULT 0,
  color TEXT NOT NULL DEFAULT '#22C55E',
  archived INTEGER NOT NULL DEFAULT 0,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  company TEXT,
  email TEXT,
  phone TEXT,
  category TEXT,
  source TEXT,
  salesperson_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE DEFAULT '',
  title TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  rate_to_usd REAL NOT NULL DEFAULT 1,
  base_amount REAL NOT NULL,
  category_id INTEGER REFERENCES financial_categories(id) ON DELETE SET NULL,
  stream_id INTEGER REFERENCES revenue_streams(id) ON DELETE SET NULL,
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  client_name TEXT,
  salesperson_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  tx_date TEXT NOT NULL,
  payment_date TEXT,
  method TEXT,
  status TEXT NOT NULL,
  recurrence TEXT NOT NULL DEFAULT 'One-time',
  invoice_no TEXT,
  notes TEXT,
  attachment_name TEXT,
  attachment_data TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  currency TEXT NOT NULL,
  rate_to_usd REAL NOT NULL,
  base_amount REAL NOT NULL,
  paid_at TEXT NOT NULL,
  method TEXT,
  reference TEXT,
  notes TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  interval TEXT NOT NULL DEFAULT 'monthly',
  description TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  demo INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL,
  email TEXT,
  plan_id INTEGER REFERENCES subscription_plans(id) ON DELETE SET NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  rate_to_usd REAL NOT NULL DEFAULT 1,
  base_amount REAL NOT NULL,
  interval TEXT NOT NULL DEFAULT 'monthly',
  start_date TEXT NOT NULL,
  renewal_date TEXT,
  status TEXT NOT NULL DEFAULT 'Active',
  cancelled_at TEXT,
  payment_status TEXT NOT NULL DEFAULT 'Paid',
  last_billed_at TEXT,
  past_due_notified_at TEXT,
  notes TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  value REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  rate_to_usd REAL NOT NULL DEFAULT 1,
  base_amount REAL NOT NULL,
  stream_id INTEGER REFERENCES revenue_streams(id) ON DELETE SET NULL,
  expected_close TEXT,
  salesperson_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Lead',
  notes TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  metric TEXT NOT NULL DEFAULT 'Total revenue',
  period TEXT NOT NULL DEFAULT 'Monthly',
  stream_id INTEGER REFERENCES revenue_streams(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  team_id INTEGER REFERENCES sales_teams(id) ON DELETE SET NULL,
  target_amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'Medium',
  status TEXT NOT NULL DEFAULT 'Not Started',
  description TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS goal_milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  threshold INTEGER NOT NULL,
  reached_at TEXT NOT NULL,
  UNIQUE(goal_id, threshold)
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  description TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  rate_to_usd REAL NOT NULL DEFAULT 1,
  base_amount REAL NOT NULL,
  category_id INTEGER REFERENCES financial_categories(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Paid',
  method TEXT,
  recurrence TEXT NOT NULL DEFAULT 'One-time',
  vendor TEXT,
  invoice_ref TEXT,
  notes TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS commissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  rate REAL NOT NULL DEFAULT 0,
  fixed REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Pending',
  earned_on TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT,
  level TEXT NOT NULL DEFAULT 'info',
  read_at TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  user_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  detail TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exchange_rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  currency TEXT NOT NULL,
  rate_to_usd REAL NOT NULL,
  effective_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(currency, effective_date)
);
`;

async function migrate() {
  const c = client();
  await c.executeMultiple(SCHEMA);
  const subCols = await c.execute("PRAGMA table_info(subscriptions)");
  const subColNames = new Set(subCols.rows.map((r) => String(r["name"])));
  if (!subColNames.has("last_billed_at")) await c.execute("ALTER TABLE subscriptions ADD COLUMN last_billed_at TEXT");
  if (!subColNames.has("past_due_notified_at"))
    await c.execute("ALTER TABLE subscriptions ADD COLUMN past_due_notified_at TEXT");
  const defaults: Record<string, string> = {
    onboarded: "0",
    company_name: "Coeso",
    company_tagline: "Revenue Intelligence & Business Performance",
    company_email: "",
    company_website: "coeso.com",
    base_currency: "USD",
    fiscal_year_start: "01-01",
    demo_mode: "0",
    theme: "forest",
    commission_rate: "10",
    commission_fixed: "0",
    commission_enabled: "1",
    expense_limit: "5000",
    goal_default_currency: "USD",
    notify_milestones: "1",
    notify_targets: "1",
    notify_payments: "1",
    notify_subscriptions: "1",
    notify_expenses: "1",
    notify_deals: "1",
    notify_email: "0",
    forecast_growth_conservative: "3",
    forecast_growth_expected: "8",
    forecast_growth_optimistic: "18",
    forecast_expense_growth: "2",
  };
  for (const [k, v] of Object.entries(defaults)) {
    await c.execute({ sql: "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", args: [k, v] });
  }

  const catCount = await c.execute("SELECT COUNT(*) AS c FROM financial_categories");
  if (!catCount.rows[0] || Number(catCount.rows[0]["c"]) === 0) {
    const revenue: [string, string][] = [
      ["Memberships", "#22C55E"],
      ["Advertising", "#C5A15B"],
      ["Partnerships", "#38BDF8"],
      ["Commissions", "#A78BFA"],
      ["Affiliate", "#F472B6"],
      ["Events", "#FB923C"],
      ["Other Revenue", "#94A3B8"],
    ];
    const expenses: [string, string][] = [
      ["Software & Subscriptions", "#38BDF8"],
      ["Marketing", "#C5A15B"],
      ["Advertising", "#FB923C"],
      ["Employee Payments", "#A78BFA"],
      ["Sales Commissions", "#F472B6"],
      ["Operations", "#22C55E"],
      ["Events", "#F87171"],
      ["Infrastructure", "#60A5FA"],
      ["Other Expenses", "#94A3B8"],
    ];
    const stmts = [
      ...revenue.map(([n, col]) => ({
        sql: "INSERT INTO financial_categories (name, kind, color) VALUES (?, ?, ?)",
        args: [n, "revenue", col],
      })),
      ...expenses.map(([n, col]) => ({
        sql: "INSERT INTO financial_categories (name, kind, color) VALUES (?, ?, ?)",
        args: [n, "expense", col],
      })),
    ];
    await c.batch(stmts, "write");
  }

  const streamCount = await c.execute("SELECT COUNT(*) AS c FROM revenue_streams");
  if (!streamCount.rows[0] || Number(streamCount.rows[0]["c"]) === 0) {
    const ts = nowIso();
    const rows: [string, string, number, string][] = [
      ["Coeso Plus Memberships", "Recurring membership revenue from the Coeso Plus community.", 0, "#22C55E"],
      ["Advertising & Promotions", "Paid placements, promotions and sponsored content.", 0, "#C5A15B"],
      ["Business Partnerships", "Long-term partnership retainers and co-branded programmes.", 0, "#38BDF8"],
      ["Sales Commissions", "Commission revenue earned on partner and client sales.", 0, "#A78BFA"],
      ["Affiliate Marketing", "Affiliate programme payouts and referrals.", 0, "#F472B6"],
      ["Events & Sponsorships", "Ticketed events, workshops and sponsorship packages.", 0, "#FB923C"],
      ["Offers & Other Business Revenue", "One-off offers, audits and consulting packages.", 0, "#94A3B8"],
      ["Other Income", "Miscellaneous income that does not fit another stream.", 0, "#64748B"],
    ];
    await c.batch(
      rows.map((r) => ({
        sql: "INSERT INTO revenue_streams (name, description, target_amount, color, created_at) VALUES (?, ?, ?, ?, ?)",
        args: [r[0], r[1], r[2], r[3], ts],
      })),
      "write"
    );
  }

  const planCount = await c.execute("SELECT COUNT(*) AS c FROM subscription_plans");
  if (!planCount.rows[0] || Number(planCount.rows[0]["c"]) === 0) {
    const sql = "INSERT INTO subscription_plans (name, amount, currency, interval, description) VALUES (?, ?, ?, ?, ?)";
    await c.batch(
      [
        { sql, args: ["Founding Membership", 19, "USD", "monthly", "Locked-in founding member price for early Coeso Plus members."] },
        { sql, args: ["Standard Membership", 29, "USD", "monthly", "Standard Coeso Plus community membership."] },
      ],
      "write"
    );
  }

  const rateCount = await c.execute("SELECT COUNT(*) AS c FROM exchange_rates");
  if (!rateCount.rows[0] || Number(rateCount.rows[0]["c"]) === 0) {
    const ts = nowIso();
    const sql = "INSERT INTO exchange_rates (currency, rate_to_usd, effective_date, created_at) VALUES (?, ?, ?, ?)";
    await c.batch(
      [
        { sql, args: ["USD", 1, "2026-01-01", ts] },
        { sql, args: ["INR", 0.012, "2026-01-01", ts] },
        { sql, args: ["EUR", 1.08, "2026-01-01", ts] },
        { sql, args: ["GBP", 1.27, "2026-01-01", ts] },
        { sql, args: ["AED", 0.2723, "2026-01-01", ts] },
        { sql, args: ["SGD", 0.74, "2026-01-01", ts] },
      ],
      "write"
    );
  }
}

export async function setting(key: string, fallback = ""): Promise<string> {
  const row = await get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key]);
  return row?.value ?? fallback;
}

export async function setSetting(key: string, value: string) {
  await run(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value]
  );
}

export async function settingsMap(): Promise<Record<string, string>> {
  const rows = await all<{ key: string; value: string }>("SELECT key, value FROM settings");
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export async function isDemo(): Promise<boolean> {
  return (await setting("demo_mode", "0")) === "1";
}

export async function demoFlag(): Promise<number> {
  return (await isDemo()) ? 1 : 0;
}

export async function logActivity(
  user: { id: number; name: string } | null,
  action: string,
  entity: string,
  entityId: string | number | null,
  detail: string
) {
  await run(
    "INSERT INTO activity_logs (user_id, user_name, action, entity, entity_id, detail, demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [user?.id ?? null, user?.name ?? "System", action, entity, String(entityId ?? ""), detail, await demoFlag(), nowIso()]
  );
}
