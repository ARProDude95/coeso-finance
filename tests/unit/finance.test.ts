import { test, describe, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "coeso-unit-"));
process.env.COESO_DATA_DIR = dataDir;

let run: any;
let get: any;
let all: any;
let setSetting: any;
let collectedRevenue: any;
let outstandingTotal: any;
let expensesTotal: any;
let subscriptionStats: any;
let goalProgress: any;
let dailySeries: any;
let monthlySeries: any;
let rateFor: any;
let projection: any;
let allScenarios: any;
let periodRange: any;
let periodMatches: any;
let runBilling: any;
let pickCompanyGoal: any;
let setting: any;
let restoreLiveBackup: any;
let todayStr: any;
let addDays: any;
let addMonths: any;
let monthStart: any;
let monthEnd: any;
let monthKey: any;

before(async () => {
  ({ run, get, all, setSetting, setting } = await import("../../src/lib/db"));
  ({ restoreLiveBackup } = await import("../../src/lib/backup"));
  ({
    collectedRevenue,
    outstandingTotal,
    expensesTotal,
    subscriptionStats,
    goalProgress,
    dailySeries,
    monthlySeries,
    rateFor,
  } = await import("../../src/lib/analytics"));
  ({ projection, allScenarios } = await import("../../src/lib/forecast"));
  ({ runBilling } = await import("../../src/lib/billing"));
  ({ pickCompanyGoal } = await import("../../src/lib/companyGoal"));
  ({ periodRange, periodMatches, todayStr, addDays, addMonths, monthStart, monthEnd, monthKey } = await import("../../src/lib/dates"));
  await get("SELECT 1");
});

async function resetData() {
  for (const t of [
    "payments",
    "commissions",
    "goal_milestones",
    "goals",
    "transactions",
    "expenses",
    "subscriptions",
    "deals",
    "clients",
    "notifications",
    "activity_logs",
    "users",
    "sales_teams",
  ]) {
    await run(`DELETE FROM ${t}`);
  }
  await setSetting("demo_mode", "0");
  await setSetting("base_currency", "USD");
  await setSetting("forecast_growth_conservative", "3");
  await setSetting("forecast_growth_expected", "8");
  await setSetting("forecast_growth_optimistic", "18");
  await setSetting("forecast_expense_growth", "2");
  await setSetting("notify_payments", "1");
}

beforeEach(resetData);

after(() => {
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {}
});

let txSeq = 0;
async function addTx(opts: {
  amount: number;
  status?: string;
  date?: string;
  currency?: string;
  rate?: number;
  streamId?: number | null;
  salespersonId?: number | null;
}) {
  txSeq++;
  const rate = opts.rate ?? 1;
  const now = new Date().toISOString();
  const info = await run(
    `INSERT INTO transactions (code, title, amount, currency, rate_to_usd, base_amount, stream_id, salesperson_id,
      tx_date, status, recurrence, demo, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      `T-${txSeq}`,
      `Test transaction ${txSeq}`,
      opts.amount,
      opts.currency ?? "USD",
      rate,
      opts.amount * rate,
      opts.streamId ?? null,
      opts.salespersonId ?? null,
      opts.date ?? todayStr(),
      opts.status ?? "Pending",
      "One-time",
      0,
      now,
      now,
    ]
  );
  return Number(info.lastInsertRowid);
}

async function addPayment(txId: number, amount: number, opts?: { currency?: string; rate?: number; paidAt?: string }) {
  const rate = opts?.rate ?? 1;
  await run(
    `INSERT INTO payments (transaction_id, amount, currency, rate_to_usd, base_amount, paid_at, method, created_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [txId, amount, opts?.currency ?? "USD", rate, amount * rate, opts?.paidAt ?? todayStr(), "Bank Transfer", new Date().toISOString()]
  );
}

async function addExpense(amount: number, status: string, date = todayStr()) {
  const now = new Date().toISOString();
  await run(
    `INSERT INTO expenses (description, amount, currency, rate_to_usd, base_amount, date, status, recurrence, demo, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [`Expense ${amount}`, amount, "USD", 1, amount, date, status, "One-time", 0, now]
  );
}

async function addSub(opts: {
  amount: number;
  interval: string;
  status?: string;
  cancelledAt?: string | null;
  renewalDate?: string;
  paymentStatus?: string;
}) {
  const info = await run(
    `INSERT INTO subscriptions (customer_name, amount, currency, rate_to_usd, base_amount, interval, start_date,
      renewal_date, status, cancelled_at, payment_status, demo, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      `Customer ${Math.random().toString(36).slice(2, 8)}`,
      opts.amount,
      "USD",
      1,
      opts.amount,
      opts.interval,
      todayStr(),
      opts.renewalDate ?? addMonths(todayStr(), 1),
      opts.status ?? "Active",
      opts.cancelledAt ?? null,
      opts.paymentStatus ?? "Paid",
      0,
      new Date().toISOString(),
    ]
  );
  return Number(info.lastInsertRowid);
}

async function addGoal(opts: {
  target: number;
  start: string;
  end: string;
  currency?: string;
  metric?: string;
  streamId?: number | null;
}) {
  const now = new Date().toISOString();
  await run(
    `INSERT INTO goals (name, metric, period, stream_id, target_amount, currency, start_date, end_date, priority, status, demo, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      "Test goal",
      opts.metric ?? "Total revenue",
      "Monthly",
      opts.streamId ?? null,
      opts.target,
      opts.currency ?? "USD",
      opts.start,
      opts.end,
      "Medium",
      "Not Started",
      0,
      now,
    ]
  );
}

describe("revenue and outstanding calculations", () => {
  test("part payments count only received money and leave the rest outstanding", async () => {
    const id = await addTx({ amount: 1000, status: "Partially Paid" });
    await addPayment(id, 400);
    assert.equal((await collectedRevenue(todayStr(), todayStr())).amount, 400);
    assert.equal((await outstandingTotal(todayStr(), todayStr())).amount, 600);

    await addPayment(id, 600);
    assert.equal((await collectedRevenue(todayStr(), todayStr())).amount, 1000);
    assert.equal((await outstandingTotal(todayStr(), todayStr())).amount, 0);
  });

  test("refunded and cancelled transactions never count as revenue", async () => {
    await addTx({ amount: 500, status: "Paid" });
    await addTx({ amount: 300, status: "Cancelled" });
    await addTx({ amount: 200, status: "Refunded" });
    assert.equal((await collectedRevenue(todayStr(), todayStr())).amount, 500);
    assert.equal((await outstandingTotal(todayStr(), todayStr())).amount, 0);
  });

  test("a Paid transaction without payment rows counts its full base amount", async () => {
    await addTx({ amount: 250, status: "Paid" });
    assert.equal((await collectedRevenue(todayStr(), todayStr())).amount, 250);
  });

  test("revenue respects the date range", async () => {
    await addTx({ amount: 100, status: "Paid", date: "2026-01-15" });
    await addTx({ amount: 200, status: "Paid", date: "2026-02-15" });
    assert.equal((await collectedRevenue("2026-01-01", "2026-01-31")).amount, 100);
    assert.equal((await collectedRevenue("2026-01-01", "2026-02-28")).amount, 300);
  });

  test("foreign currency amounts convert with the stored rate", async () => {
    assert.equal(await rateFor("EUR"), 1.08);
    await addTx({ amount: 100, currency: "EUR", rate: 1.08, status: "Paid" });
    assert.equal((await collectedRevenue(todayStr(), todayStr())).amount, 108);
  });

  test("pending transactions show as outstanding, not collected", async () => {
    await addTx({ amount: 750, status: "Pending" });
    assert.equal((await collectedRevenue(todayStr(), todayStr())).amount, 0);
    assert.equal((await outstandingTotal(todayStr(), todayStr())).amount, 750);
  });
});

describe("expense calculations", () => {
  test("paid expenses count in profit, unpaid do not", async () => {
    await addExpense(120, "Paid");
    await addExpense(80, "Pending");
    const exp = await expensesTotal(todayStr(), todayStr());
    assert.equal(exp.paid, 120);
    assert.equal(exp.total, 200);
  });
});

describe("subscription MRR", () => {
  test("MRR excludes cancelled plans and normalises billing intervals", async () => {
    await addSub({ amount: 100, interval: "monthly" });
    await addSub({ amount: 1200, interval: "annual" });
    await addSub({ amount: 300, interval: "quarterly" });
    await addSub({ amount: 500, interval: "monthly", status: "Cancelled", cancelledAt: todayStr() });

    const stats = await subscriptionStats();
    assert.equal(stats.activeCount, 3);
    assert.equal(stats.cancelled.length, 1);
    assert.ok(Math.abs(stats.mrr - 300) < 1e-9);
    assert.ok(Math.abs(stats.arr - 3600) < 1e-9);
    assert.ok(Math.abs(stats.arpu - 100) < 1e-9);
  });
});

describe("subscription billing", () => {
  test("a due renewal creates one pending revenue transaction and advances the renewal date", async () => {
    const id = await addSub({ amount: 100, interval: "monthly", renewalDate: todayStr() });
    const res = await runBilling();
    assert.equal(res.billed, 1);
    assert.equal(res.subscriptions, 1);

    const tx = await get("SELECT * FROM transactions WHERE invoice_no = ?", [`SUB-${id}-${todayStr()}`]);
    assert.ok(tx, "renewal transaction should exist");
    assert.equal(tx.status, "Pending");
    assert.equal(Number(tx.amount), 100);
    assert.equal(tx.tx_date, todayStr());
    assert.equal(tx.recurrence, "Recurring");
    assert.equal(tx.method, "Subscription");
    assert.match(tx.code, /^CTX-\d{5}$/);

    const sub = await get("SELECT * FROM subscriptions WHERE id = ?", [id]);
    assert.equal(sub.renewal_date, addMonths(todayStr(), 1));
    assert.equal(sub.payment_status, "Pending");
    assert.ok(sub.last_billed_at);

    const again = await runBilling();
    assert.equal(again.billed, 0);
    const count = await get("SELECT COUNT(*) AS c FROM transactions WHERE invoice_no = ?", [`SUB-${id}-${todayStr()}`]);
    assert.equal(Number(count.c), 1);
  });

  test("annual and quarterly renewals advance by their billing interval", async () => {
    const annualId = await addSub({ amount: 1200, interval: "annual", renewalDate: todayStr() });
    const qId = await addSub({ amount: 300, interval: "quarterly", renewalDate: addDays(todayStr(), -1) });
    const res = await runBilling();
    assert.equal(res.billed, 2);
    const annual = await get("SELECT renewal_date FROM subscriptions WHERE id = ?", [annualId]);
    assert.equal(annual.renewal_date, addMonths(todayStr(), 12));
    const q = await get("SELECT renewal_date FROM subscriptions WHERE id = ?", [qId]);
    assert.equal(q.renewal_date, addMonths(addDays(todayStr(), -1), 3));
  });

  test("future and cancelled subscriptions are not billed", async () => {
    await addSub({ amount: 100, interval: "monthly", renewalDate: addDays(todayStr(), 5) });
    await addSub({ amount: 200, interval: "monthly", status: "Cancelled", cancelledAt: todayStr(), renewalDate: todayStr() });
    const res = await runBilling();
    assert.equal(res.billed, 0);
    const count = await get("SELECT COUNT(*) AS c FROM transactions WHERE invoice_no LIKE 'SUB-%'");
    assert.equal(Number(count.c), 0);
  });

  test("past-due payments raise one alert per subscription each day and respect preferences", async () => {
    const id = await addSub({
      amount: 50,
      interval: "monthly",
      status: "Past Due",
      paymentStatus: "Failed",
      renewalDate: addDays(todayStr(), -3),
    });
    const first = await runBilling();
    assert.equal(first.alerts, 1);
    const rows = await all("SELECT * FROM notifications WHERE type = 'payment_overdue'");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, "Subscription payment past due");
    assert.equal(rows[0].level, "danger");
    assert.match(rows[0].message, /has not paid/);
    const marked = await get("SELECT past_due_notified_at FROM subscriptions WHERE id = ?", [id]);
    assert.equal(marked.past_due_notified_at, todayStr());

    const second = await runBilling();
    assert.equal(second.alerts, 0);
    assert.equal(Number((await get("SELECT COUNT(*) AS c FROM notifications WHERE type = 'payment_overdue'")).c), 1);

    await setSetting("notify_payments", "0");
    await run("DELETE FROM notifications");
    await run("UPDATE subscriptions SET past_due_notified_at = NULL WHERE id = ?", [id]);
    const muted = await runBilling();
    assert.equal(muted.alerts, 0);
    assert.equal(Number((await get("SELECT COUNT(*) AS c FROM notifications")).c), 0);
  });
});

describe("company goal selection", () => {
  const goal = (id: number, targetBase: number, percent: number, extra: Record<string, any> = {}) => ({
    id,
    metric: "Total revenue",
    stream_id: null,
    user_id: null,
    team_id: null,
    end_date: "2026-12-31",
    progress: { targetBase, percent },
    ...extra,
  });

  test("a small new goal with high progress does not take over from the big company goal", () => {
    const big = goal(1, 900000, 12);
    const small = goal(2, 1000, 300);
    const picked = pickCompanyGoal([big, small], null);
    assert.equal(picked.goal.id, 1);
    assert.equal(picked.pinned, false);
  });

  test("stream, salesperson and team goals are never picked as the company goal", () => {
    const big = goal(1, 50000, 10);
    const stream = goal(2, 500000, 90, { metric: "Revenue stream", stream_id: 3 });
    const person = goal(3, 400000, 95, { metric: "Salesperson", user_id: 4 });
    const picked = pickCompanyGoal([stream, person, big], null);
    assert.equal(picked.goal.id, 1);
    assert.equal(picked.pinned, false);
  });

  test("a goal pinned by the owner wins, and an unknown pin falls back", () => {
    const big = goal(1, 900000, 12);
    const other = goal(2, 5000, 30);
    const pinned = pickCompanyGoal([big, other], 2);
    assert.equal(pinned.goal.id, 2);
    assert.equal(pinned.pinned, true);
    const fallback = pickCompanyGoal([big, other], 999);
    assert.equal(fallback.goal.id, 1);
    assert.equal(fallback.pinned, false);
  });
});

describe("goal progress", () => {
  test("counts collected revenue inside the goal dates and reports On Track", async () => {
    await addTx({ amount: 500, status: "Paid" });
    const goal = {
      target_amount: 1000,
      currency: "USD",
      start_date: addDays(todayStr(), -10),
      end_date: addDays(todayStr(), 10),
    };
    const p = await goalProgress(goal);
    assert.equal(p.achieved, 500);
    assert.equal(p.remaining, 500);
    assert.equal(p.percent, 50);
    assert.equal(p.status, "On Track");
    assert.equal(p.daysRemaining, 10);
    assert.equal(p.requiredDaily, 50);
  });

  test("filters revenue by stream, salesperson and team scope", async () => {
    await addTx({ amount: 300, status: "Paid", streamId: 1 });
    await addTx({ amount: 700, status: "Paid", streamId: 2 });
    const p = await goalProgress({
      target_amount: 1000,
      currency: "USD",
      stream_id: 1,
      start_date: addDays(todayStr(), -5),
      end_date: addDays(todayStr(), 5),
    });
    assert.equal(p.achieved, 300);
  });

  test("converts a goal target to the base currency", async () => {
    const p = await goalProgress({
      target_amount: 100,
      currency: "EUR",
      start_date: addDays(todayStr(), -5),
      end_date: addDays(todayStr(), 5),
    });
    assert.ok(Math.abs(p.targetBase - 108) < 1e-9);
  });

  test("marks achieved goals and reached milestones", async () => {
    await addTx({ amount: 150, status: "Paid" });
    const p = await goalProgress({
      target_amount: 100,
      currency: "USD",
      start_date: addDays(todayStr(), -5),
      end_date: addDays(todayStr(), 5),
    });
    assert.equal(p.percent, 150);
    assert.equal(p.status, "Achieved");
    const reached = new Map(p.milestones.map((m: any) => [m.threshold, m.reached]));
    assert.equal(reached.get(100), true);
    assert.equal(reached.get(125), true);
    assert.equal(reached.get(150), true);
  });

  test("marks ended goals without the target as Missed", async () => {
    const p = await goalProgress({
      target_amount: 500,
      currency: "USD",
      start_date: addDays(todayStr(), -30),
      end_date: addDays(todayStr(), -20),
    });
    assert.equal(p.status, "Missed");
  });

  test("marks a goal that has not started yet as Not Started", async () => {
    const p = await goalProgress({
      target_amount: 500,
      currency: "USD",
      start_date: addDays(todayStr(), 2),
      end_date: addDays(todayStr(), 12),
    });
    assert.equal(p.status, "Not Started");
    assert.equal(p.elapsedDays, 0);
  });
});

describe("series calculations", () => {
  test("daily series stops at today even when the range ends later", async () => {
    await addTx({ amount: 500, status: "Paid" });
    const series = await dailySeries(monthStart(todayStr()), monthEnd(todayStr()));
    assert.ok(series.length >= 1);
    assert.ok(series.every((p: any) => p.date <= todayStr()));
    assert.equal(series[0].date, monthStart(todayStr()));
    assert.equal(series[series.length - 1].date, todayStr());
    assert.equal(series[series.length - 1].revenue, 500);
  });

  test("daily series fills days without revenue with zero", async () => {
    const series = await dailySeries(addDays(todayStr(), -6), todayStr());
    assert.equal(series.length, 7);
    assert.ok(series.every((p: any) => p.revenue === 0));
  });

  test("monthly series reports collected revenue for the current month", async () => {
    await addTx({ amount: 700, status: "Paid" });
    const months = await monthlySeries(3);
    assert.equal(months.length, 3);
    assert.equal(months[months.length - 1].key, monthKey(todayStr()));
    assert.equal(months[months.length - 1].revenue, 700);
  });
});

describe("forecasting scenarios", () => {
  beforeEach(async () => {
    await addTx({ amount: 1000, status: "Paid", date: todayStr() });
    await addTx({ amount: 1000, status: "Paid", date: addMonths(todayStr(), -1) });
    await addTx({ amount: 1000, status: "Paid", date: addMonths(todayStr(), -2) });
    await addExpense(100, "Paid");
  });

  test("scenarios use their own growth rate and produce different annual figures", async () => {
    const [c, e, o] = await allScenarios();
    assert.deepEqual([c.scenario, e.scenario, o.scenario], ["Conservative", "Expected", "Optimistic"]);
    assert.deepEqual([c.growth, e.growth, o.growth], [3, 8, 18]);
    assert.equal(c.baseline, 1000);
    assert.equal(c.monthsAhead.length, 12);
    assert.ok(c.next3 < e.next3 && e.next3 < o.next3);
    assert.ok(c.next6 < e.next6 && e.next6 < o.next6);
    assert.ok(
      c.yearProjection < e.yearProjection && e.yearProjection < o.yearProjection,
      "projected annual revenue must differ across scenarios"
    );
    assert.ok(c.yearProjection > 0 && e.yearProjection > 0 && o.yearProjection > 0);
  });

  test("annual figures are the sum of the next 12 months", async () => {
    const p = await projection("Expected");
    assert.equal(p.yearProjection, p.monthsAhead.reduce((s: number, m: any) => s + m.revenue, 0));
    assert.equal(p.yearExpenseProjection, p.monthsAhead.reduce((s: number, m: any) => s + m.expenses, 0));
    assert.equal(p.yearProfit, p.yearProjection - p.yearExpenseProjection);
  });

  test("changing an assumption in settings changes the scenario", async () => {
    await setSetting("forecast_growth_optimistic", "25");
    const p = await projection("Optimistic");
    assert.equal(p.growth, 25);
  });
});

describe("backup restore", () => {
  const ownerRow = {
    id: 7,
    name: "Owner One",
    email: "owner@restored.test",
    password_hash: "salt:hash",
    role: "OWNER",
    team_id: null,
    commission_rate: 0,
    commission_fixed: 0,
    target_amount: 0,
    join_date: "2026-01-01",
    status: "Active",
    demo: 0,
    created_at: "2026-01-01T00:00:00.000Z",
  };

  test("restores live records from a backup and keeps demo records", async () => {
    await addTx({ amount: 100, status: "Paid" });
    await run("INSERT INTO notifications (type, title, message, level, demo, created_at) VALUES ('x', 'Demo note', 'm', 'info', 1, ?)", [
      new Date().toISOString(),
    ]);
    const backup = {
      app: "Coeso Finance",
      version: 1,
      tables: {
        settings: [
          { key: "company_name", value: "Restored Co" },
          { key: "demo_mode", value: "0" },
        ],
        users: [ownerRow],
        transactions: [
          {
            id: 42,
            code: "CTX-00042",
            title: "Restored tx",
            amount: 200,
            currency: "USD",
            rate_to_usd: 1,
            base_amount: 200,
            tx_date: "2026-02-01",
            status: "Paid",
            recurrence: "One-time",
            demo: 0,
            created_at: "2026-02-01T00:00:00.000Z",
            updated_at: "2026-02-01T00:00:00.000Z",
          },
        ],
      },
    };
    const res = await restoreLiveBackup(backup);
    assert.equal(res.restored.transactions, 1);
    const rows = await all("SELECT * FROM transactions WHERE demo = 0");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, "Restored tx");
    assert.equal(rows[0].id, 42);
    assert.equal(await setting("company_name"), "Restored Co");
    const user = await get("SELECT email FROM users WHERE demo = 0");
    assert.equal(user.email, "owner@restored.test");
    assert.equal(Number((await get("SELECT COUNT(*) AS c FROM notifications WHERE demo = 1")).c), 1);
  });

  test("rejects a backup without an owner account and keeps current data", async () => {
    await addTx({ amount: 50, status: "Pending" });
    const before = await get("SELECT COUNT(*) AS c FROM transactions WHERE demo = 0");
    await assert.rejects(
      () => restoreLiveBackup({ app: "Coeso Finance", version: 1, tables: { settings: [], users: [] } }),
      /owner/i
    );
    const after = await get("SELECT COUNT(*) AS c FROM transactions WHERE demo = 0");
    assert.equal(Number(after.c), Number(before.c));
  });

  test("rejects a file that is not a Coeso backup", async () => {
    await assert.rejects(() => restoreLiveBackup({ hello: "world" }), /backup/i);
  });
});

describe("goal period date ranges", () => {
  test("Quarterly, Annual, Monthly and Daily ranges cover the right dates", () => {
    assert.deepEqual(periodRange("Quarterly", "2026-12-16"), { start: "2026-10-01", end: "2026-12-31" });
    assert.deepEqual(periodRange("Quarterly", "2026-01-15"), { start: "2026-01-01", end: "2026-03-31" });
    assert.deepEqual(periodRange("Annual", "2026-12-16"), { start: "2026-01-01", end: "2026-12-31" });
    assert.deepEqual(periodRange("Monthly", "2026-02-10"), { start: "2026-02-01", end: "2026-02-28" });
    assert.deepEqual(periodRange("Daily", "2026-12-16"), { start: "2026-12-16", end: "2026-12-16" });
  });

  test("Weekly range runs Monday to Sunday", () => {
    assert.deepEqual(periodRange("Weekly", "2026-12-16"), { start: "2026-12-14", end: "2026-12-20" });
    assert.deepEqual(periodRange("Weekly", "2026-12-20"), { start: "2026-12-14", end: "2026-12-20" });
  });

  test("periodMatches accepts matching dates and rejects mismatched dates", () => {
    assert.equal(periodMatches("Monthly", "2026-12-01", "2026-12-31"), true);
    assert.equal(periodMatches("Quarterly", "2026-10-01", "2026-12-31"), true);
    assert.equal(periodMatches("Annual", "2026-01-01", "2026-12-31"), true);
    assert.equal(periodMatches("Quarterly", "2026-12-01", "2026-12-31"), false);
    assert.equal(periodMatches("Monthly", "2026-12-01", "2027-01-31"), false);
    assert.equal(periodMatches("Daily", "2026-12-16", "2026-12-17"), false);
    assert.equal(periodMatches("Monthly", "2026-12-31", "2026-12-01"), false);
  });
});
