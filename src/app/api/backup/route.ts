import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { all, setting } from "@/lib/db";

export async function GET() {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Sign in to back up data." }, { status: 401 });
  if (user.role === "SALESPERSON")
    return NextResponse.json(
      { error: "Your role cannot export company financial data. Ask the owner for access." },
      { status: 403 }
    );

  const tables: Record<string, unknown[]> = {
    settings: await all("SELECT key, value FROM settings WHERE key <> 'auth_secret' ORDER BY key"),
    sales_teams: await all("SELECT * FROM sales_teams WHERE demo = 0 ORDER BY id"),
    users: await all("SELECT * FROM users WHERE demo = 0 ORDER BY id"),
    financial_categories: await all("SELECT * FROM financial_categories WHERE demo = 0 ORDER BY id"),
    revenue_streams: await all("SELECT * FROM revenue_streams WHERE demo = 0 ORDER BY id"),
    exchange_rates: await all("SELECT * FROM exchange_rates ORDER BY id"),
    clients: await all("SELECT * FROM clients WHERE demo = 0 ORDER BY id"),
    transactions: await all("SELECT * FROM transactions WHERE demo = 0 ORDER BY id"),
    payments: await all(
      "SELECT p.* FROM payments p JOIN transactions t ON t.id = p.transaction_id WHERE t.demo = 0 ORDER BY p.id"
    ),
    subscription_plans: await all("SELECT * FROM subscription_plans WHERE demo = 0 ORDER BY id"),
    subscriptions: await all("SELECT * FROM subscriptions WHERE demo = 0 ORDER BY id"),
    deals: await all("SELECT * FROM deals WHERE demo = 0 ORDER BY id"),
    goals: await all("SELECT * FROM goals WHERE demo = 0 ORDER BY id"),
    goal_milestones: await all(
      "SELECT m.* FROM goal_milestones m JOIN goals g ON g.id = m.goal_id WHERE g.demo = 0 ORDER BY m.id"
    ),
    expenses: await all("SELECT * FROM expenses WHERE demo = 0 ORDER BY id"),
    commissions: await all("SELECT * FROM commissions WHERE demo = 0 ORDER BY id"),
    notifications: await all("SELECT * FROM notifications WHERE demo = 0 ORDER BY id"),
    activity_logs: await all("SELECT * FROM activity_logs WHERE demo = 0 ORDER BY id"),
  };

  const payload = {
    app: "Coeso Finance",
    version: 1,
    exportedAt: new Date().toISOString(),
    company: await setting("company_name", "Coeso"),
    tables,
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="coeso-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
