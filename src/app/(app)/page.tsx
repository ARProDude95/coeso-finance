import Link from "next/link";
import { getSession } from "@/lib/auth";
import { all, get, demoFlag, setting } from "@/lib/db";
import { resolveRange, prettyDate, prettyDateTime, monthKey, todayStr, type RangeKey } from "@/lib/dates";
import {
  dashboardData,
  collectedRevenue,
  expensesTotal,
  subscriptionStats,
  goalProgress,
  monthlySeries,
} from "@/lib/analytics";
import { fmtMoney, fmtPct } from "@/lib/format";
import { PageHead, Card, CardHead, Kpi, Badge, Empty, Progress, Avatar, Note } from "@/components/ui";
import { LineChart, BarChart, DonutChart, Ring } from "@/components/charts";
import { RangeBar } from "@/components/Filters";
import { Icon } from "@/components/icons";
import { monthsShort } from "@/lib/series";

export const dynamic = "force-dynamic";

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSession();
  const sp = await searchParams;
  const range = resolveRange(
    ((sp.range as RangeKey) || "this-month") as RangeKey,
    sp.from as string | undefined,
    sp.to as string | undefined
  );
  const base = await setting("base_currency", "USD");
  const currencyLabel = base;

  if (user?.role === "SALESPERSON") {
    return <SalespersonOverview userId={user.id} rangeKey={range.key} />;
  }

  const d = await dashboardData(range);
  const subs = await subscriptionStats();

  const kpis = [
    { label: "Total revenue", value: fmtMoney(d.collected, base), icon: "revenue", delta: d.growth, foot: <span>vs previous period</span> },
    { label: "Net profit", value: fmtMoney(d.netProfit, base), icon: "sales", foot: <span>collected − paid expenses</span> },
    { label: "Total expenses", value: fmtMoney(d.expensesPaid, base), icon: "expenses", foot: <span>{fmtMoney(d.expensesTotal - d.expensesPaid, base)} unpaid</span> },
    { label: "MRR", value: fmtMoney(d.mrr, base), icon: "subscriptions", foot: <span>{d.activeSubscribers} active subscribers</span> },
    { label: "Outstanding", value: fmtMoney(d.outstanding, base), icon: "clock", foot: <span>{d.outstandingCount} open invoices</span> },
  ];

  const monthRevenue = (await collectedRevenue(`${monthKey(todayStr())}-01`, todayStr())).amount;
  const weekStart = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const weekRevenue = (await collectedRevenue(weekStart, todayStr())).amount;
  const todayRevenue = (await collectedRevenue(todayStr(), todayStr())).amount;
  const monthlyExpenses = (await expensesTotal(`${monthKey(todayStr())}-01`, todayStr())).paid;

  const dayLabels = d.revenueSeries.map((p) => p.date.slice(5).replace("-", "/"));
  const chartLabels = range.days > 92 ? monthsShort(d.months) : dayLabels;
  const chartSeries =
    range.days > 92
      ? [
          { name: "Revenue", values: d.months.map((m) => m.revenue), color: "#22C55E" },
          { name: "Expenses", values: d.months.map((m) => m.expenses), color: "#C5A15B" },
        ]
      : [
          { name: "Revenue", values: d.revenueSeries.map((p) => p.revenue), color: "#22C55E" },
          { name: "Expenses", values: d.revenueSeries.map((p) => p.expenses), color: "#C5A15B" },
        ];

  const categoryRows = d.streams.slice(0, 6).map((s, i) => ({
    label: s.name,
    value: s.amount,
    color: s.color || ["#22C55E", "#C5A15B", "#38BDF8", "#A78BFA", "#F472B6", "#FB923C"][i % 6],
  }));

  const colRows = d.revenueSeries
    .slice(-14)
    .map((p) => ({ label: p.date.slice(5).replace("-", "/"), value: p.revenue }));

  return (
    <>
      <PageHead
        eyebrow="Executive dashboard"
        title="Company overview"
        sub={`${range.label} · all values converted to ${currencyLabel} at the stored exchange rate`}
        actions={<RangeBar basePath="/" active={range.key} from={range.start} to={range.end} />}
      />

      {await setting("onboarding_hint", "1") === "1" && d.totalTransactions === 0 && (
        <Card className="mb-16">
          <div className="card-pad between wrap">
            <div>
              <h2 style={{ fontSize: 14 }}>Your workspace is empty</h2>
              <p className="muted small mt-8">
                Add your first revenue transaction, or switch on the demo workspace in Settings to explore the platform with
                fictional data.
              </p>
            </div>
            <div className="btn-row">
              <Link href="/transactions" className="btn btn-primary">
                <Icon name="plus" size={15} /> Add revenue
              </Link>
              <Link href="/settings" className="btn">
                Open settings
              </Link>
            </div>
          </div>
        </Card>
      )}

      <div className="grid cols-5 mb-16">
        {kpis.map((k) => (
          <Kpi key={k.label} label={k.label} value={k.value} icon={k.icon} delta={k.delta} foot={k.foot} />
        ))}
      </div>

      <div className="grid cols-5 mb-16">
        <Kpi label="Revenue this month" value={fmtMoney(monthRevenue, base)} icon="calendar" foot={<span>{range.label === "This month" ? "selected period" : "month to date"}</span>} accent="#22C55E" />
        <Kpi label="Revenue this week" value={fmtMoney(weekRevenue, base)} icon="calendar" foot={<span>last 7 days</span>} accent="#38BDF8" />
        <Kpi label="Revenue today" value={fmtMoney(todayRevenue, base)} icon="clock" foot={<span>{prettyDate(todayStr())}</span>} accent="#C5A15B" />
        <Kpi label="Expenses this month" value={fmtMoney(monthlyExpenses, base)} icon="expenses" foot={<span>paid only</span>} accent="#F87171" />
        <Kpi
          label="Active subscribers"
          value={String(d.activeSubscribers)}
          icon="subscriptions"
          foot={<span>{subs.newThisMonth} new · {subs.cancelledThisMonth} lost</span>}
          accent="#A78BFA"
        />
      </div>

      <div className="grid cols-3 mb-16" style={{ gridTemplateColumns: "1.6fr 1fr" }}>
        <Card>
          <CardHead
            title="Revenue versus expenses"
            sub={range.days > 92 ? "Last 12 months" : range.label}
            right={
              <span className="small muted">
                Net <b style={{ color: d.netProfit >= 0 ? "var(--accent)" : "var(--danger)" }}>{fmtMoney(d.netProfit, base)}</b>
              </span>
            }
          />
          <div className="card-body">
            <LineChart labels={chartLabels} series={chartSeries} currency={base} height={252} />
          </div>
        </Card>

        <Card>
          <CardHead title="Revenue by category" sub="Share of collected revenue" />
          <div className="card-body">
            <DonutChart
              data={categoryRows}
              currency={base}
              centerLabel="Collected"
              centerValue={fmtMoney(d.collected, base, { compact: true })}
            />
            <div className="divider" />
            <div className="between">
              <span className="muted small">Revenue growth</span>
              <span className={`badge ${d.growth >= 0 ? "green" : "red"}`}>{fmtPct(d.growth)}</span>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid cols-3 mb-16">
        <Card>
          <CardHead title="Monthly revenue" sub="Last 12 months" />
          <div className="card-body">
            <BarChart data={d.months.map((m) => ({ label: new Date(`${m.key}-02`).toLocaleDateString("en-US", { month: "short" }), value: m.revenue }))} currency={base} height={168} />
          </div>
        </Card>
        <Card>
          <CardHead title="Daily revenue trend" sub="Last 14 recorded days in range" />
          <div className="card-body">
            <BarChart data={colRows} currency={base} height={168} color="#38BDF8" />
          </div>
        </Card>
        <Card>
          <CardHead title="Revenue target progress" sub="Active goals" right={<Link href="/goals" className="btn btn-sm btn-ghost">All goals <Icon name="arrowRight" size={12} /></Link>} />
          <div className="card-body">
            {d.goals.length === 0 && <Empty title="No active goals" sub="Create a goal to track progress against targets." action={<Link href="/goals" className="btn btn-sm">Create goal</Link>} />}
            {d.goals.slice(0, 3).map((g: any) => (
              <div key={g.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "7px 0" }}>
                <Ring percent={g.progress.percent} size={50} color={g.progress.status === "At Risk" ? "#FBBF24" : g.progress.percent >= 100 ? "#22C55E" : "#38BDF8"} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="truncate" style={{ fontSize: 12.5, fontWeight: 550 }}>{g.name}</div>
                  <div className="small muted">
                    {fmtMoney(g.progress.achieved, base, { compact: true })} of {fmtMoney(g.progress.targetBase, base, { compact: true })}
                  </div>
                </div>
                <Badge>{g.progress.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid mb-16" style={{ gridTemplateColumns: "1.7fr 1fr" }}>
        <Card>
          <CardHead
            title="Recent transactions"
            sub="Latest revenue records"
            right={<Link href="/transactions" className="btn btn-sm btn-ghost">View all <Icon name="arrowRight" size={12} /></Link>}
          />
          {d.recent.length === 0 ? (
            <Empty title="No transactions yet" sub="Add revenue to see it here." />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Transaction</th>
                    <th>Stream</th>
                    <th>Status</th>
                    <th className="num">Amount</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {d.recent.map((t: any) => (
                    <tr key={t.id}>
                      <td>
                        <div className="cell-main">
                          <span className="cell-strong truncate" style={{ maxWidth: 240 }}>{t.title}</span>
                          <span className="cell-sub mono">{t.code}</span>
                        </div>
                      </td>
                      <td className="muted">{t.stream_name ?? "—"}</td>
                      <td><Badge>{t.status}</Badge></td>
                      <td className="num cell-strong">{fmtMoney(t.amount, t.currency)}</td>
                      <td className="muted small">{prettyDate(t.tx_date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <CardHead title="Top revenue streams" sub={range.label} right={<Link href="/streams" className="btn btn-sm btn-ghost">Details</Link>} />
          <div className="card-body">
            {d.streams.filter((s: any) => s.amount > 0).length === 0 && <Empty title="No stream revenue" sub="No collected revenue in this period." />}
            {d.streams
              .filter((s: any) => s.amount > 0)
              .slice(0, 6)
              .map((s: any) => (
                <div key={s.id} style={{ marginBottom: 12 }}>
                  <div className="between" style={{ marginBottom: 5 }}>
                    <span className="small truncate" style={{ maxWidth: 190 }}>
                      <span className="dot" style={{ background: s.color, marginRight: 7 }} />
                      {s.name}
                    </span>
                    <span className="small tnum" style={{ color: "var(--text-2)" }}>{fmtMoney(s.amount, base, { compact: true })}</span>
                  </div>
                  <Progress value={d.collected ? (s.amount / d.collected) * 100 : 0} />
                </div>
              ))}
          </div>
        </Card>
      </div>

      <div className="grid cols-3">
        <Card>
          <CardHead title="Top salespeople" sub={range.label} right={<Link href="/sales" className="btn btn-sm btn-ghost">Sales</Link>} />
          <div className="card-body">
            {d.sellers.length === 0 && <Empty title="No sales team yet" sub="Add team members in Team Management." />}
            {d.sellers.map((p: any) => (
              <div className="list-row" key={p.id}>
                <Avatar name={p.name} />
                <div className="grow">
                  <div className="small cell-strong truncate">{p.name}</div>
                  <div className="small muted">{p.team_name ?? p.role.replace("_", " ").toLowerCase()}</div>
                </div>
                <div className="right">
                  <div className="small cell-strong tnum">{fmtMoney(p.revenue, base, { compact: true })}</div>
                  <div className="small muted">{p.deals} deals</div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHead title="Deal pipeline" sub={range.label} right={<Link href="/clients" className="btn btn-sm btn-ghost">CRM</Link>} />
          <div className="card-body">
            <div className="between" style={{ marginBottom: 10 }}>
              <span className="muted small">Pipeline value</span>
              <span style={{ fontWeight: 600 }}>{fmtMoney(d.deals.pipelineValue, base)}</span>
            </div>
            <div className="between" style={{ marginBottom: 10 }}>
              <span className="muted small">Closed revenue</span>
              <span style={{ fontWeight: 600, color: "var(--accent)" }}>{fmtMoney(d.deals.won, base)}</span>
            </div>
            <div className="between" style={{ marginBottom: 10 }}>
              <span className="muted small">Conversion rate</span>
              <span style={{ fontWeight: 600 }}>{d.deals.conversion.toFixed(1)}%</span>
            </div>
            <div className="divider" />
            {["Lead", "Contacted", "Negotiation", "Proposal Sent", "Won", "Lost"].map((stage) => (
              <div className="between" key={stage} style={{ padding: "4px 0" }}>
                <Badge>{stage}</Badge>
                <span className="small tnum">{fmtMoney(d.deals.map[stage]?.value ?? 0, base, { compact: true })}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHead title="Financial activity" sub="Audit log" right={<Link href="/reports" className="btn btn-sm btn-ghost">Reports</Link>} />
          <div className="card-body">
            {d.activity.length === 0 && <Empty title="No activity yet" sub="Actions you take are logged here." />}
            {d.activity.slice(0, 6).map((a: any) => (
              <div className="list-row" key={a.id}>
                <span className="kpi-icon" style={{ background: "rgba(197,161,91,0.12)", color: "var(--gold)" }}>
                  <Icon name="clock" size={13} />
                </span>
                <div className="grow">
                  <div className="small truncate">
                    <b style={{ fontWeight: 550 }}>{a.user_name}</b> {a.action.toLowerCase()} {a.entity}
                  </div>
                  <div className="small muted truncate">{a.detail}</div>
                </div>
                <span className="small muted">{prettyDateTime(a.created_at)}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="mt-24">
        <Note>
          Collected revenue counts only received payments. {fmtMoney(d.outstanding, base)} across {d.outstandingCount} invoices is
          still outstanding. All figures are calculated from your stored records and converted to {currencyLabel}.
        </Note>
      </div>
    </>
  );
}

async function SalespersonOverview({ userId, rangeKey }: { userId: number; rangeKey: RangeKey }) {
  const range = resolveRange(rangeKey);
  const base = await setting("base_currency", "USD");
  const mine = await collectedRevenue(range.start, range.end, { userId });
  const prev = await collectedRevenue(range.prevStart, range.prevEnd, { userId });
  const person = await get<any>("SELECT * FROM users WHERE id = ?", [userId]);
  const myGoalRows = await all<any>("SELECT * FROM goals WHERE demo = ? AND user_id = ? ORDER BY end_date DESC LIMIT 4", [await demoFlag(), userId]);
  const myGoals = [];
  for (const g of myGoalRows) myGoals.push({ ...g, progress: await goalProgress(g) });
  const myDeals = await all<any>(
    "SELECT d.*, c.name AS client_name FROM deals d LEFT JOIN clients c ON c.id = d.client_id WHERE d.demo = ? AND d.salesperson_id = ? ORDER BY d.created_at DESC LIMIT 6",
    [await demoFlag(), userId]
  );
  const commission = await get<any>(
    "SELECT COALESCE(SUM(CASE WHEN status='Paid' THEN amount ELSE 0 END),0) AS paid, COALESCE(SUM(CASE WHEN status!='Paid' THEN amount ELSE 0 END),0) AS pending FROM commissions WHERE user_id = ?",
    [userId]
  );
  const growth = prev.amount > 0 ? ((mine.amount - prev.amount) / prev.amount) * 100 : 0;
  const chart = (await monthlySeries(6)).map((m) => ({ label: new Date(`${m.key}-02`).toLocaleDateString("en-US", { month: "short" }), value: m.revenue }));

  return (
    <>
      <PageHead eyebrow="Personal performance" title={`Hello, ${person?.name?.split(" ")[0] ?? "there"}`} sub={`${range.label} · your own figures only`} actions={<RangeBar basePath="/" active={rangeKey} />} />
      <div className="grid cols-4 mb-16">
        <Kpi label="My revenue" value={fmtMoney(mine.amount, base)} icon="revenue" delta={growth} foot={<span>{mine.count} transactions</span>} />
        <Kpi label="My commission paid" value={fmtMoney(Number(commission?.paid ?? 0), base)} icon="card" foot={<span>{fmtMoney(Number(commission?.pending ?? 0), base)} pending</span>} />
        <Kpi label="My deals" value={String(myDeals.length)} icon="clients" foot={<span>open and closed</span>} />
        <Kpi label="Monthly quota" value={fmtMoney(person?.target_amount ?? 0, base)} icon="target" foot={<span>set by your manager</span>} />
      </div>
      <div className="grid cols-2">
        <Card>
          <CardHead title="My revenue trend" sub="Last 6 months (company revenue)" />
          <div className="card-body">
            <BarChart data={chart} currency={base} height={170} />
          </div>
        </Card>
        <Card>
          <CardHead title="My goals" sub="Quotas assigned to you" />
          <div className="card-body">
            {myGoals.length === 0 && <Empty title="No goals assigned" sub="Your manager can assign a revenue quota." />}
            {myGoals.map((g) => (
              <div key={g.id} style={{ marginBottom: 12 }}>
                <div className="between" style={{ marginBottom: 4 }}>
                  <span className="small truncate">{g.name}</span>
                  <Badge>{g.progress.status}</Badge>
                </div>
                <Progress value={g.progress.percent} />
                <div className="small muted mt-8">
                  {fmtMoney(g.progress.achieved, base)} of {fmtMoney(g.progress.targetBase, base)} · {g.progress.percent.toFixed(0)}%
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <Card className="mt-16">
        <CardHead title="My deals" sub="Assigned to you" right={<Link href="/clients" className="btn btn-sm">Open deals</Link>} />
        {myDeals.length === 0 ? (
          <Empty title="No deals assigned" sub="Deals assigned to you will appear here." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Deal</th>
                  <th>Client</th>
                  <th>Stage</th>
                  <th className="num">Value</th>
                  <th>Expected close</th>
                </tr>
              </thead>
              <tbody>
                {myDeals.map((deal) => (
                  <tr key={deal.id}>
                    <td className="cell-strong">{deal.name}</td>
                    <td className="muted">{deal.client_name ?? "—"}</td>
                    <td><Badge>{deal.status}</Badge></td>
                    <td className="num">{fmtMoney(deal.value, deal.currency)}</td>
                    <td className="muted small">{prettyDate(deal.expected_close)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
