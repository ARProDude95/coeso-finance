import { all, run, transaction } from "./db";

/**
 * Restores live (demo = 0) records from a full backup JSON.
 * Demo data and the auth secret are never touched. All changes happen in one
 * transaction, so a bad backup leaves the current data as it was.
 */

const DELETE_ORDER: { table: string; sql: string }[] = [
  { table: "payments", sql: "DELETE FROM payments WHERE transaction_id IN (SELECT id FROM transactions WHERE demo = 0)" },
  { table: "goal_milestones", sql: "DELETE FROM goal_milestones WHERE goal_id IN (SELECT id FROM goals WHERE demo = 0)" },
  { table: "commissions", sql: "DELETE FROM commissions WHERE demo = 0" },
  { table: "transactions", sql: "DELETE FROM transactions WHERE demo = 0" },
  { table: "expenses", sql: "DELETE FROM expenses WHERE demo = 0" },
  { table: "subscriptions", sql: "DELETE FROM subscriptions WHERE demo = 0" },
  { table: "deals", sql: "DELETE FROM deals WHERE demo = 0" },
  { table: "goals", sql: "DELETE FROM goals WHERE demo = 0" },
  { table: "clients", sql: "DELETE FROM clients WHERE demo = 0" },
  { table: "notifications", sql: "DELETE FROM notifications WHERE demo = 0" },
  { table: "activity_logs", sql: "DELETE FROM activity_logs WHERE demo = 0" },
  { table: "users", sql: "DELETE FROM users WHERE demo = 0" },
  { table: "sales_teams", sql: "DELETE FROM sales_teams WHERE demo = 0" },
  { table: "financial_categories", sql: "DELETE FROM financial_categories WHERE demo = 0" },
  { table: "revenue_streams", sql: "DELETE FROM revenue_streams WHERE demo = 0" },
  { table: "subscription_plans", sql: "DELETE FROM subscription_plans WHERE demo = 0" },
  { table: "exchange_rates", sql: "DELETE FROM exchange_rates" },
  { table: "settings", sql: "DELETE FROM settings WHERE key <> 'auth_secret'" },
];

const INSERT_ORDER = [
  "settings",
  "financial_categories",
  "revenue_streams",
  "exchange_rates",
  "subscription_plans",
  "sales_teams",
  "users",
  "clients",
  "transactions",
  "payments",
  "subscriptions",
  "deals",
  "goals",
  "goal_milestones",
  "expenses",
  "commissions",
  "notifications",
  "activity_logs",
];

const DEMO_TABLES = new Set([
  "sales_teams",
  "users",
  "financial_categories",
  "revenue_streams",
  "clients",
  "transactions",
  "subscription_plans",
  "subscriptions",
  "deals",
  "goals",
  "expenses",
  "commissions",
  "notifications",
  "activity_logs",
]);

export type RestoreResult = { restored: Record<string, number> };

export async function restoreLiveBackup(payload: any): Promise<RestoreResult> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    throw new Error("This file is not a Coeso Finance backup.");
  if (payload.app !== "Coeso Finance")
    throw new Error("This file is not a Coeso Finance backup. Choose a JSON file downloaded from Settings → Data export.");
  if (Number(payload.version) !== 1)
    throw new Error("This backup version is not supported. Use a backup made by this app.");
  const tables = payload.tables;
  if (!tables || typeof tables !== "object" || Array.isArray(tables))
    throw new Error("This backup file has no table data.");

  const present = new Set<string>();
  for (const def of DELETE_ORDER) {
    const name = def.table;
    if (tables[name] === undefined) continue;
    if (!Array.isArray(tables[name])) throw new Error(`The backup section "${name}" is not a list of rows.`);
    present.add(name);
  }
  if (!present.has("users")) throw new Error("The backup has no team accounts section.");
  if (!present.has("settings")) throw new Error("The backup has no settings section.");

  const users = (tables.users as any[]).filter((u) => u && typeof u === "object");
  if (!users.some((u) => u.role === "OWNER" && u.email && u.password_hash))
    throw new Error("The backup has no owner account. Restore stopped so you do not lose access.");

  const restored: Record<string, number> = {};

  await transaction(async () => {
    for (const def of DELETE_ORDER) {
      if (present.has(def.table)) await run(def.sql);
    }

    for (const table of INSERT_ORDER) {
      if (!present.has(table)) continue;
      const rows = (tables[table] as any[]).filter((r) => r && typeof r === "object");
      const cols = await all<{ name: string }>(`PRAGMA table_info(${table})`);
      const allowed = new Set(cols.map((c) => c.name));
      let count = 0;
      for (const row of rows) {
        let keys = Object.keys(row).filter((k) => allowed.has(k));
        if (table === "settings") keys = keys.filter((k) => k !== "auth_secret");
        if (keys.length === 0) continue;
        const values = keys.map((k) => {
          const v = row[k];
          if (v === undefined) return null;
          if (typeof v === "boolean") return v ? 1 : 0;
          if (v !== null && typeof v === "object") return JSON.stringify(v);
          return v;
        });
        if (DEMO_TABLES.has(table) && allowed.has("demo") && !keys.includes("demo")) {
          keys = [...keys, "demo"];
          values.push(0);
        }
        const sql = `INSERT INTO ${table} (${keys.map((k) => `"${k}"`).join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`;
        await run(sql, values);
        count += 1;
      }
      restored[table] = count;
    }
  });

  return { restored };
}
