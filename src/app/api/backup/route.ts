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
    settings: all("SELECT key, value FROM settings WHERE key <> 'auth_secret' ORDER BY key"),
    sales_teams: all("SELECT * FROM sales_teams WHERE demo = 0 ORDER BY id"),
    users: all("SELECT * FROM users WHERE demo = 0 ORDER BY id"),
    financial_categories: all("SELECT * FROM financial_categories WHERE demo = 0 ORDER BY id"),
    revenue_streams: all("SELECT * FROM revenue_streams WHERE demo = 0 ORDER BY id"),
    exchange_rates: all("SELECT * FROM exchange_rates ORDER BY id"),
    clients: all("SELECT * FROM clients WHERE demo = 0 ORDER BY id"),
    transactions: all("SELECT * FROM transactions WHERE demo = 0 ORDER BY id"),
    payments: all(
      "SELECT p.* FROM payments p JOIN transactions t ON t.id = p.transaction_id WHERE t.demo = 0 ORDER BY p.id"
    ),
    subscription_plans: all("SELECT * FROM subscription_plans WHERE demo = 0 ORDER BY id"),
    subscriptions: all("SELECT * FROM subscriptions WHERE demo = 0 ORDER BY id"),
    deals: all("SELECT * FROM deals WHERE demo = 0 ORDER BY id"),
    goals: all("SELECT * FROM goals WHERE demo = 0 ORDER BY id"),
    goal_milestones: all(
      "SELECT m.* FROM goal_milestones m JOIN goals g ON g.id = m.goal_id WHERE g.demo = 0 ORDER BY m.id"
    ),
    expenses: all("SELECT * FROM expenses WHERE demo = 0 ORDER BY id"),
    commissions: all("SELECT * FROM commissions WHERE demo = 0 ORDER BY id"),
    notifications: all("SELECT * FROM notifications WHERE demo = 0 ORDER BY id"),
    activity_logs: all("SELECT * FROM activity_logs WHERE demo = 0 ORDER BY id"),
  };

  const payload = {
    app: "Coeso Finance",
    version: 1,
    exportedAt: new Date().toISOString(),
    company: setting("company_name", "Coeso"),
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
