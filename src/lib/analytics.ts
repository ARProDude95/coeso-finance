import { all, get, demoFlag, setting } from "./db";
import { daysBetween, lastNMonthKeys, monthKey, monthStart, todayStr, type ResolvedRange } from "./dates";
import { pct } from "./format";
import { MILESTONES } from "./types";

export const COLLECTED = `(CASE WHEN t.status IN ('Refunded','Cancelled') THEN 0
  ELSE COALESCE((SELECT SUM(p.base_amount) FROM payments p WHERE p.transaction_id = t.id),
       CASE WHEN t.status = 'Paid' THEN t.base_amount ELSE 0 END) END)`;

export const OUTSTANDING = `(CASE WHEN t.status IN ('Refunded','Cancelled') THEN 0
  ELSE MAX(0, t.base_amount - COALESCE((SELECT SUM(p.base_amount) FROM payments p WHERE p.transaction_id = t.id), 0)) END)`;

export function num(v: any): number {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export async function rateFor(currency: string): Promise<number> {
  if (!currency || currency === "USD") return 1;
  const row = await get<{ rate_to_usd: number }>(
    "SELECT rate_to_usd FROM exchange_rates WHERE currency = ? ORDER BY effective_date DESC, id DESC LIMIT 1",
    [currency]
  );
  return row?.rate_to_usd ?? 1;
}

async function baseCurrency(): Promise<string> {
  return await setting("base_currency", "USD");
}

// ---------------------------------------------------------------- revenue

export async function collectedRevenue(start: string, end: string, opts?: { streamId?: number; userId?: number; teamId?: number }) {
  const d = await demoFlag();
  let sql = `SELECT COALESCE(SUM(${COLLECTED}), 0) AS v, COUNT(*) AS c
    FROM transactions t LEFT JOIN users u ON u.id = t.salesperson_id
    WHERE t.demo = ? AND t.tx_date >= ? AND t.tx_date <= ?`;
  const params: any[] = [d, start, end];
  if (opts?.streamId) {
    sql += " AND t.stream_id = ?";
    params.push(opts.streamId);
  }
  if (opts?.userId) {
    sql += " AND t.salesperson_id = ?";
    params.push(opts.userId);
  }
  if (opts?.teamId) {
    sql += " AND u.team_id = ?";
    params.push(opts.teamId);
  }
  const row = await get<any>(sql, params);
  return { amount: num(row?.v), count: num(row?.c) };
}

export async function outstandingTotal(start: string, end: string) {
  const row = await get<any>(
    `SELECT COALESCE(SUM(${OUTSTANDING}), 0) AS v, COUNT(*) AS c FROM transactions t
     WHERE t.demo = ? AND t.tx_date >= ? AND t.tx_date <= ? AND t.status IN ('Pending','Partially Paid','Overdue')`,
    [await demoFlag(), start, end]
  );
  return { amount: num(row?.v), count: num(row?.c) };
}

export async function expensesTotal(start: string, end: string) {
  const d = await demoFlag();
  const paid = await get<any>(
    `SELECT COALESCE(SUM(e.base_amount), 0) AS v FROM expenses e WHERE e.demo = ? AND e.status = 'Paid' AND e.date >= ? AND e.date <= ?`,
    [d, start, end]
  );
  const allExp = await get<any>(
    `SELECT COALESCE(SUM(e.base_amount), 0) AS v FROM expenses e WHERE e.demo = ? AND e.date >= ? AND e.date <= ?`,
    [d, start, end]
  );
  const recurring = await get<any>(
    `SELECT COALESCE(SUM(e.base_amount), 0) AS v FROM expenses e WHERE e.demo = ? AND e.recurrence = 'Recurring' AND e.date >= ? AND e.date <= ?`,
    [d, start, end]
  );
  return { paid: num(paid?.v), total: num(allExp?.v), recurring: num(recurring?.v) };
}

export async function subscriptionStats() {
  const d = await demoFlag();
  const rows = await all<any>(
    `SELECT s.*, p.name AS plan_name FROM subscriptions s LEFT JOIN subscription_plans p ON p.id = s.plan_id WHERE s.demo = ?`,
    [d]
  );
  const active = rows.filter((r) => r.status === "Active");
  const mrr = active.reduce((sum, r) => sum + monthlyValue(r), 0);
  const cancelled = rows.filter((r) => r.status === "Cancelled");
  const pastDue = rows.filter((r) => r.status === "Past Due" || r.payment_status === "Failed");
  const thisMonthKey = monthKey(todayStr());
  const newThisMonth = rows.filter((r) => monthKey(r.start_date) === thisMonthKey).length;
  const cancelledThisMonth = cancelled.filter(
    (r) => r.cancelled_at && monthKey(r.cancelled_at) === thisMonthKey
  ).length;
  const arpu = active.length ? mrr / active.length : 0;
  const startOfMonthActive = active.length + cancelledThisMonth - newThisMonth;
  const churn = startOfMonthActive > 0 ? (cancelledThisMonth / startOfMonthActive) * 100 : 0;
  return {
    rows,
    active,
    cancelled,
    pastDue,
    mrr,
    arr: mrr * 12,
    arpu,
    newThisMonth,
    cancelledThisMonth,
    churn,
    activeCount: active.length,
  };
}

export function monthlyValue(sub: any): number {
  const base = num(sub.base_amount);
  if (sub.interval === "annual" || sub.interval === "yearly") return base / 12;
  if (sub.interval === "quarterly") return base / 3;
  return base;
}

// ---------------------------------------------------------------- series

export async function monthlySeries(months = 12) {
  const d = await demoFlag();
  const keys = lastNMonthKeys(months);
  const start = `${keys[0]}-01`;
  const rev = await all<any>(
    `SELECT substr(t.tx_date,1,7) AS k, COALESCE(SUM(${COLLECTED}),0) AS v FROM transactions t
     WHERE t.demo = ? AND t.tx_date >= ? GROUP BY k`,
    [d, start]
  );
  const exp = await all<any>(
    `SELECT substr(e.date,1,7) AS k, COALESCE(SUM(e.base_amount),0) AS v FROM expenses e
     WHERE e.demo = ? AND e.status = 'Paid' AND e.date >= ? GROUP BY k`,
    [d, start]
  );
  const revMap = new Map(rev.map((r) => [r.k, num(r.v)]));
  const expMap = new Map(exp.map((r) => [r.k, num(r.v)]));
  return keys.map((k) => ({
    key: k,
    revenue: revMap.get(k) ?? 0,
    expenses: expMap.get(k) ?? 0,
    profit: (revMap.get(k) ?? 0) - (expMap.get(k) ?? 0),
  }));
}

export async function dailySeries(start: string, end: string) {
  const d = await demoFlag();
  const today = todayStr();
  const last = end > today ? today : end;
  const first = start > last ? last : start;
  const rows = await all<any>(
    `SELECT t.tx_date AS k, COALESCE(SUM(${COLLECTED}),0) AS v FROM transactions t
     WHERE t.demo = ? AND t.tx_date >= ? AND t.tx_date <= ? GROUP BY k ORDER BY k`,
    [d, first, last]
  );
  const expRows = await all<any>(
    `SELECT e.date AS k, COALESCE(SUM(e.base_amount),0) AS v FROM expenses e
     WHERE e.demo = ? AND e.status='Paid' AND e.date >= ? AND e.date <= ? GROUP BY k`,
    [d, first, last]
  );
  const map = new Map(rows.map((r) => [r.k, num(r.v)]));
  const expMap = new Map(expRows.map((r) => [r.k, num(r.v)]));
  const out: { date: string; revenue: number; expenses: number }[] = [];
  const span = Math.min(daysBetween(first, last), 400);
  const base = new Date(first + "T00:00:00");
  for (let i = 0; i <= span; i++) {
    const dt = new Date(base);
    dt.setDate(dt.getDate() + i);
    const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
      dt.getDate()
    ).padStart(2, "0")}`;
    out.push({ date: k, revenue: map.get(k) ?? 0, expenses: expMap.get(k) ?? 0 });
  }
  return out;
}

export async function streamBreakdown(start: string, end: string, metric: "revenue" | "pipeline" = "revenue") {
  const d = await demoFlag();
  if (metric === "pipeline") {
    const rows = await all<any>(
      `SELECT s.id, s.name, s.color, s.target_amount, COUNT(t.id) AS count,
        COALESCE(SUM(t.base_amount),0) AS amount
       FROM revenue_streams s LEFT JOIN transactions t ON t.stream_id = s.id AND t.demo = ?
       WHERE s.demo = 0 OR s.demo = ?
       GROUP BY s.id ORDER BY amount DESC`,
      [d, d]
    );
    return rows.map((r) => ({ ...r, amount: num(r.amount), count: num(r.count) }));
  }
  const rows = await all<any>(
    `SELECT s.id, s.name, s.color, s.target_amount, COUNT(t.id) AS count,
      COALESCE(SUM(${COLLECTED}),0) AS amount
     FROM revenue_streams s
     LEFT JOIN transactions t ON t.stream_id = s.id AND t.demo = ? AND t.tx_date >= ? AND t.tx_date <= ?
     WHERE s.archived = 0
     GROUP BY s.id ORDER BY amount DESC`,
    [d, start, end]
  );
  return rows.map((r) => ({ ...r, amount: num(r.amount), count: num(r.count) }));
}

export async function expenseBreakdown(start: string, end: string) {
  const d = await demoFlag();
  const rows = await all<any>(
    `SELECT c.id, c.name, c.color, COALESCE(SUM(e.base_amount),0) AS amount, COUNT(e.id) AS count
     FROM expenses e JOIN financial_categories c ON c.id = e.category_id
     WHERE e.demo = ? AND e.date >= ? AND e.date <= ? AND e.status='Paid'
     GROUP BY c.id ORDER BY amount DESC`,
    [d, start, end]
  );
  return rows.map((r) => ({ ...r, amount: num(r.amount), count: num(r.count) }));
}

export async function topSalespeople(start: string, end: string, limit = 5) {
  const d = await demoFlag();
  const rows = await all<any>(
    `SELECT u.id, u.name, u.role, u.target_amount, tm.name AS team_name,
      COALESCE(SUM(${COLLECTED}),0) AS revenue,
      SUM(CASE WHEN ${COLLECTED} > 0 THEN 1 ELSE 0 END) AS deals
     FROM users u
     LEFT JOIN transactions t ON t.salesperson_id = u.id AND t.demo = ? AND t.tx_date >= ? AND t.tx_date <= ?
     LEFT JOIN sales_teams tm ON tm.id = u.team_id
     WHERE u.demo = ? AND u.status = 'Active'
     GROUP BY u.id ORDER BY revenue DESC LIMIT ?`,
    [d, start, end, d, limit]
  );
  return rows.map((r) => ({ ...r, revenue: num(r.revenue), deals: num(r.deals) }));
}

export async function dealsSummary(start: string, end: string) {
  const d = await demoFlag();
  const rows = await all<any>(
    `SELECT status, COALESCE(SUM(base_amount),0) AS v, COUNT(*) AS c FROM deals
     WHERE demo = ? AND (expected_close IS NULL OR (expected_close >= ? AND expected_close <= ?))
     GROUP BY status`,
    [d, start, end]
  );
  const map: Record<string, { value: number; count: number }> = {};
  for (const r of rows) map[r.status] = { value: num(r.v), count: num(r.c) };
  const pipelineStatuses = ["Lead", "Contacted", "Negotiation", "Proposal Sent"];
  const pipelineValue = pipelineStatuses.reduce((s, k) => s + (map[k]?.value ?? 0), 0);
  const won = map["Won"]?.value ?? 0;
  const lost = map["Lost"]?.value ?? 0;
  const wonCount = map["Won"]?.count ?? 0;
  const lostCount = map["Lost"]?.count ?? 0;
  return {
    map,
    pipelineValue,
    won,
    lost,
    conversion: pct(wonCount, wonCount + lostCount),
    openDeals: pipelineStatuses.reduce((s, k) => s + (map[k]?.count ?? 0), 0),
  };
}

// ---------------------------------------------------------------- dashboard

export async function dashboardData(range: ResolvedRange) {
  const d = await demoFlag();
  const collected = (await collectedRevenue(range.start, range.end)).amount;
  const prev = (await collectedRevenue(range.prevStart, range.prevEnd)).amount;
  const expenses = await expensesTotal(range.start, range.end);
  const outstanding = await outstandingTotal(range.start, range.end);
  const subs = await subscriptionStats();
  const growth = prev > 0 ? ((collected - prev) / prev) * 100 : collected > 0 ? 100 : 0;

  const countRow = await get<any>(
    `SELECT COUNT(*) AS c FROM transactions t WHERE t.demo = ? AND t.tx_date >= ? AND t.tx_date <= ?`,
    [d, range.start, range.end]
  );

  const revenueSeries = await dailySeries(range.start, range.end);
  const months = await monthlySeries(12);
  const streams = await streamBreakdown(range.start, range.end);
  const expenseCats = await expenseBreakdown(range.start, range.end);
  const sellers = await topSalespeople(range.start, range.end, 5);
  const deals = await dealsSummary(range.start, range.end);

  const recent = await all<any>(
    `SELECT t.*, s.name AS stream_name, c.name AS category_name, u.name AS salesperson_name
     FROM transactions t
     LEFT JOIN revenue_streams s ON s.id = t.stream_id
     LEFT JOIN financial_categories c ON c.id = t.category_id
     LEFT JOIN users u ON u.id = t.salesperson_id
     WHERE t.demo = ? ORDER BY t.tx_date DESC, t.id DESC LIMIT 8`,
    [d]
  );

  const activity = await all<any>(
    "SELECT * FROM activity_logs WHERE demo = ? ORDER BY id DESC LIMIT 8",
    [d]
  );

  const goalRows = await all<any>(
    `SELECT * FROM goals WHERE demo = ? AND end_date >= ? ORDER BY end_date ASC LIMIT 5`,
    [d, monthStart(todayStr())]
  );
  const goals = [];
  for (const g of goalRows) goals.push({ ...g, progress: await goalProgress(g) });

  const totalTransactions = num(countRow?.c);

  return {
    collected,
    prevCollected: prev,
    growth,
    expensesPaid: expenses.paid,
    expensesTotal: expenses.total,
    outstanding: outstanding.amount,
    outstandingCount: outstanding.count,
    netProfit: collected - expenses.paid,
    mrr: subs.mrr,
    activeSubscribers: subs.activeCount,
    totalTransactions,
    revenueSeries,
    months,
    streams,
    expenseCats,
    sellers,
    deals,
    recent,
    activity,
    goals,
  };
}

// ---------------------------------------------------------------- goals

export async function goalProgress(goal: any) {
  const rate = await rateFor(goal.currency || "USD");
  const targetBase = num(goal.target_amount) * (goal.currency === (await baseCurrency()) ? 1 : rate);
  const achieved = (
    await collectedRevenue(goal.start_date, goal.end_date, {
      streamId: goal.stream_id || undefined,
      userId: goal.user_id || undefined,
      teamId: goal.team_id || undefined,
    })
  ).amount;
  const remaining = Math.max(0, targetBase - achieved);
  const percent = targetBase > 0 ? (achieved / targetBase) * 100 : 0;
  const totalDays = Math.max(1, daysBetween(goal.start_date, goal.end_date) + 1);
  const elapsedDays = Math.min(
    totalDays,
    Math.max(0, daysBetween(goal.start_date, todayStr()) + 1)
  );
  const daysRemaining = Math.max(0, daysBetween(todayStr(), goal.end_date));
  const expectedPercent = (elapsedDays / totalDays) * 100;
  const requiredDaily = daysRemaining > 0 ? remaining / daysRemaining : remaining;
  const runRate = elapsedDays > 0 ? achieved / elapsedDays : 0;
  const projectedDate =
    runRate > 0 && remaining > 0
      ? new Date(Date.now() + (remaining / runRate) * 86400000).toISOString().slice(0, 10)
      : percent >= 100
        ? todayStr()
        : null;

  let status: string = goal.status;
  if (percent >= 100) status = "Achieved";
  else if (elapsedDays === 0) status = "Not Started";
  else {
    const delta = percent - expectedPercent;
    status = delta >= -8 ? "On Track" : "At Risk";
  }
  if (percent < 100 && todayStr() > goal.end_date) status = "Missed";

  return {
    targetBase,
    achieved,
    remaining,
    percent,
    expectedPercent,
    requiredDaily,
    runRate,
    projectedDate,
    daysRemaining,
    totalDays,
    elapsedDays,
    status,
    milestones: MILESTONES.map((m) => ({
      threshold: m,
      reached: percent >= m,
    })),
  };
}
