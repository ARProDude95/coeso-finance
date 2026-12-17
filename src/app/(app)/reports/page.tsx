import Link from "next/link";
import { getSession } from "@/lib/auth";
import { all, demoFlag, setting, isDemo } from "@/lib/db";
import { collectedRevenue, expenseBreakdown, expensesTotal, goalProgress, monthlySeries, monthlyValue, outstandingTotal, streamBreakdown, subscriptionStats, topSalespeople } from "@/lib/analytics";
import { resolveRange, prettyDate, todayStr, addDays, type RangeKey } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { can } from "@/lib/types";
import { PageHead, Card, Badge, Empty, Note } from "@/components/ui";
import { RangeBar } from "@/components/Filters";
import { PrintButton } from "@/components/PrintButton";
import { Icon } from "@/components/icons";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const TYPES = [
  { key: "monthly", label: "Monthly financial" },
  { key: "daily", label: "Daily financial" },
  { key: "weekly", label: "Weekly revenue" },
  { key: "quarterly", label: "Quarterly financial" },
  { key: "annual", label: "Annual financial" },
  { key: "streams", label: "Revenue stream performance" },
  { key: "salespeople", label: "Salesperson performance" },
  { key: "subscriptions", label: "Subscription performance" },
  { key: "expenses", label: "Expense report" },
  { key: "pnl", label: "Profit and loss" },
  { key: "goals", label: "Goal achievement" },
];

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSession();
  if (!user) redirect("/login");
  if (!can(user.role, "view:reports") && !can(user.role, "view:all-finance")) redirect("/");

  const sp = await searchParams;
  const type = typeof sp.type === "string" ? sp.type : "monthly";
  const base = await setting("base_currency", "USD");
  const company = await setting("company_name", "Coeso");
  const range = resolveRange((sp.range as RangeKey) || "this-month", sp.from as string | undefined, sp.to as string | undefined);
  const demoWorkspace = await isDemo();

  const revenue = await collectedRevenue(range.start, range.end);
  const expenses = await expensesTotal(range.start, range.end);
  const outstanding = await outstandingTotal(range.start, range.end);
  const net = revenue.amount - expenses.paid;
  const subs = await subscriptionStats();

  let title = TYPES.find((t) => t.key === type)?.label ?? "Report";
  let columns: string[] = [];
  let rows: (string | number)[][] = [];
  let summary: { label: string; value: string }[] = [
    { label: "Collected revenue", value: fmtMoney(revenue.amount, base) },
    { label: "Paid expenses", value: fmtMoney(expenses.paid, base) },
    { label: "Net profit", value: fmtMoney(net, base) },
    { label: "Outstanding", value: fmtMoney(outstanding.amount, base) },
  ];
  let csvType: string | null = "transactions";

  if (type === "daily") {
    const day = range.days > 1 ? todayStr() : range.start;
    title = `Daily financial report — ${prettyDate(day)}`;
    const txRows = await all<any>(
      `SELECT t.*, s.name AS stream_name FROM transactions t LEFT JOIN revenue_streams s ON s.id = t.stream_id
       WHERE t.demo = ? AND t.tx_date = ? ORDER BY t.id`,
      [await demoFlag(), day]
    );
    columns = ["Code", "Transaction", "Stream", "Status", "Amount", "USD value"];
    rows = txRows.map((t) => [t.code, t.title, t.stream_name ?? "—", t.status, `${t.amount} ${t.currency}`, fmtMoney(t.base_amount, "USD")]);
    const dayRev = (await collectedRevenue(day, day)).amount;
    const dayExp = (await expensesTotal(day, day)).paid;
    summary = [
      { label: "Collected today", value: fmtMoney(dayRev, base) },
      { label: "Expenses today", value: fmtMoney(dayExp, base) },
      { label: "Net", value: fmtMoney(dayRev - dayExp, base) },
      { label: "Transactions", value: String(txRows.length) },
    ];
  } else if (type === "weekly") {
    const start = addDays(todayStr(), -6);
    title = `Weekly revenue report — ${prettyDate(start)} to ${prettyDate(todayStr())}`;
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    columns = ["Date", "Collected revenue", "Expenses", "Net"];
    rows = [];
    for (const d of days) {
      const r = (await collectedRevenue(d, d)).amount;
      const e = (await expensesTotal(d, d)).paid;
      rows.push([prettyDate(d), fmtMoney(r, base), fmtMoney(e, base), fmtMoney(r - e, base)]);
    }
    const weekRev = (await collectedRevenue(start, todayStr())).amount;
    summary = [
      { label: "Collected this week", value: fmtMoney(weekRev, base) },
      { label: "Transactions", value: String((await collectedRevenue(start, todayStr())).count) },
      { label: "Outstanding", value: fmtMoney((await outstandingTotal(start, todayStr())).amount, base) },
      { label: "Net profit", value: fmtMoney(weekRev - (await expensesTotal(start, todayStr())).paid, base) },
    ];
  } else if (type === "monthly" || type === "quarterly" || type === "annual" || type === "pnl") {
    const months = await monthlySeries(type === "annual" ? 12 : type === "quarterly" ? 3 : 1);
    columns = ["Month", "Revenue", "Expenses", "Net profit"];
    rows = months.map((m) => [m.key, fmtMoney(m.revenue, base), fmtMoney(m.expenses, base), fmtMoney(m.profit, base)]);
    const totalRev = months.reduce((s, m) => s + m.revenue, 0);
    const totalExp = months.reduce((s, m) => s + m.expenses, 0);
    rows.push(["Total", fmtMoney(totalRev, base), fmtMoney(totalExp, base), fmtMoney(totalRev - totalExp, base)]);
    summary = [
      { label: "Revenue", value: fmtMoney(totalRev, base) },
      { label: "Expenses", value: fmtMoney(totalExp, base) },
      { label: "Net profit", value: fmtMoney(totalRev - totalExp, base) },
      { label: "Outstanding", value: fmtMoney(outstanding.amount, base) },
    ];
    csvType = "transactions";
  } else if (type === "streams") {
    const streams = await streamBreakdown(range.start, range.end);
    columns = ["Stream", "Revenue", "Share", "Transactions", "Target", "Achievement"];
    rows = streams.map((s) => {
      const target = Number(s.target_amount ?? 0);
      return [
        s.name,
        fmtMoney(s.amount, base),
        revenue.amount ? `${((s.amount / revenue.amount) * 100).toFixed(1)}%` : "0.0%",
        s.count,
        target ? fmtMoney(target, base) : "No target",
        target ? `${((s.amount / target) * 100).toFixed(1)}%` : "—",
      ];
    });
    csvType = null;
  } else if (type === "salespeople") {
    const people = await topSalespeople(range.start, range.end, 100);
    columns = ["Salesperson", "Revenue", "Transactions", "Target", "Achievement"];
    rows = people.map((p) => [
      p.name,
      fmtMoney(p.revenue, base),
      p.deals,
      p.target_amount ? fmtMoney(p.target_amount, base) : "—",
      p.target_amount ? `${((p.revenue / p.target_amount) * 100).toFixed(1)}%` : "—",
    ]);
    csvType = "transactions";
  } else if (type === "subscriptions") {
    columns = ["Plan", "Active subscribers", "Monthly revenue", "Share of MRR"];
    rows = (await all<any>("SELECT id, name FROM subscription_plans")).map((p) => {
      const active = subs.active.filter((s) => s.plan_id === p.id);
      const value = active.reduce((a, s) => a + monthlyValue(s), 0);
      return [p.name, active.length, fmtMoney(value, base), subs.mrr ? `${((value / subs.mrr) * 100).toFixed(1)}%` : "0.0%"];
    });
    summary = [
      { label: "Active subscribers", value: String(subs.activeCount) },
      { label: "MRR", value: fmtMoney(subs.mrr, base) },
      { label: "ARR", value: fmtMoney(subs.arr, base) },
      { label: "Churn", value: `${subs.churn.toFixed(1)}%` },
    ];
    csvType = "subscriptions";
  } else if (type === "expenses") {
    const cats = await expenseBreakdown(range.start, range.end);
    columns = ["Category", "Amount", "Share", "Records"];
    const total = cats.reduce((s, c) => s + c.amount, 0);
    rows = cats.map((c) => [c.name, fmtMoney(c.amount, base), total ? `${((c.amount / total) * 100).toFixed(1)}%` : "0.0%", c.count]);
    rows.push(["Total", fmtMoney(total, base), "100.0%", cats.reduce((s, c) => s + c.count, 0)]);
    summary = [
      { label: "Paid expenses", value: fmtMoney(expenses.paid, base) },
      { label: "Recorded expenses", value: fmtMoney(expenses.total, base) },
      { label: "Recurring", value: fmtMoney(expenses.recurring, base) },
      { label: "Unpaid", value: fmtMoney(expenses.total - expenses.paid, base) },
    ];
    csvType = "expenses";
  } else if (type === "goals") {
    const goalRows = await all<any>("SELECT * FROM goals WHERE demo = ? ORDER BY start_date DESC", [await demoFlag()]);
    const goals = [];
    for (const g of goalRows) goals.push({ ...g, p: await goalProgress(g) });
    columns = ["Goal", "Period", "Target", "Achieved", "Result", "Status"];
    rows = goals.map((g) => [g.name, `${prettyDate(g.start_date)} → ${prettyDate(g.end_date)}`, fmtMoney(g.p.targetBase, base), fmtMoney(g.p.achieved, base), `${g.p.percent.toFixed(1)}%`, g.p.status]);
    summary = [
      { label: "Goals recorded", value: String(goals.length) },
      { label: "Achieved", value: String(goals.filter((g) => g.p.percent >= 100).length) },
      { label: "At risk", value: String(goals.filter((g) => g.p.status === "At Risk").length) },
      { label: "Missed", value: String(goals.filter((g) => g.p.status === "Missed").length) },
    ];
    csvType = "goals";
  }

  return (
    <>
      <PageHead
        eyebrow="Reporting centre"
        title="Reports and analytics"
        sub="Branded reports from your own records. CSV export works for supported report types; Download PDF opens the print dialog where you can save as PDF."
        actions={
          <>
            {csvType && (
              <a className="btn no-print" href={`/api/export?type=${csvType}`}>
                <Icon name="download" size={15} /> Export CSV
              </a>
            )}
            <PrintButton />
          </>
        }
      />

      <div className="no-print mb-16">
        <Card>
          <div className="card-body">
            <div className="btn-row mb-16" style={{ gap: 6 }}>
              {TYPES.map((t) => (
                <Link key={t.key} href={`/reports?type=${t.key}&range=${range.key}`} className={`chip-link ${type === t.key ? "active" : ""}`}>
                  {t.label}
                </Link>
              ))}
            </div>
            <RangeBar basePath="/reports" active={range.key} from={range.start} to={range.end} keep={{ type }} />
          </div>
        </Card>
      </div>

      <div className="print-report">
        <div className="between mb-16" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <span className="brand-mark" style={{ width: 42, height: 42, fontSize: 17 }}>CF</span>
            <div>
              <div style={{ fontSize: 18, fontWeight: 650 }}>{company} Finance</div>
              <div className="small muted">{await setting("company_tagline", "Revenue Intelligence & Business Performance")}</div>
            </div>
          </div>
          <div className="right">
            <div style={{ fontSize: 13, fontWeight: 600 }}>{title}</div>
            <div className="small muted">
              {prettyDate(range.start)} → {prettyDate(range.end)} · generated {prettyDate(todayStr())}
            </div>
            <div style={{ marginTop: 4 }}>
              {demoWorkspace ? <Badge tone="gold">Demo data — fictional</Badge> : <Badge tone="green">Live records</Badge>}
            </div>
          </div>
        </div>

        <div className="grid cols-4 mb-16">
          {summary.map((s) => (
            <Card key={s.label}>
              <div className="card-pad">
                <div className="kpi-label">{s.label}</div>
                <div className="kpi-value" style={{ fontSize: 19 }}>{s.value}</div>
              </div>
            </Card>
          ))}
        </div>

        <Card>
          <div className="card-head">
            <div>
              <h2>{title}</h2>
              <div className="card-title-sub">All values in {base} unless a currency is shown</div>
            </div>
          </div>
          {rows.length === 0 ? (
            <Empty title="No records for this report" sub="Change the report type or date range." />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    {columns.map((c, i) => (
                      <th key={c} className={i > 0 ? "num" : ""}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, ri) => (
                    <tr key={ri}>
                      {r.map((cell, ci) => (
                        <td key={ci} className={ci > 0 ? "num" : "cell-strong"}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="mt-16 small muted">
          Prepared by {user.name} · {company} Finance. Records reflect the database at the time of generation.
        </div>
      </div>

      <div className="mt-16 no-print">
        <Note>
          PDF output uses the browser print dialog. Choose &quot;Save as PDF&quot; to keep a branded copy. CSV export includes the
          underlying records for supported report types.
        </Note>
      </div>
    </>
  );
}
