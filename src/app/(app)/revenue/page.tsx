import { all, get, demoFlag, setting } from "@/lib/db";
import { resolveRange, type RangeKey } from "@/lib/dates";
import { COLLECTED, OUTSTANDING, collectedRevenue, dailySeries, monthlySeries, outstandingTotal, streamBreakdown } from "@/lib/analytics";
import { fmtMoney, fmtPct } from "@/lib/format";
import { PageHead, Card, CardHead, Kpi, Progress, Badge, Empty, Note } from "@/components/ui";
import { LineChart, BarChart, DonutChart } from "@/components/charts";
import { RangeBar } from "@/components/Filters";
import { Icon } from "@/components/icons";
import { monthsShort } from "@/lib/series";

export const dynamic = "force-dynamic";

export default async function RevenuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const base = await setting("base_currency", "USD");
  const range = resolveRange((sp.range as RangeKey) || "this-month", sp.from as string | undefined, sp.to as string | undefined);
  const current = await collectedRevenue(range.start, range.end);
  const previous = await collectedRevenue(range.prevStart, range.prevEnd);
  const growth = previous.amount > 0 ? ((current.amount - previous.amount) / previous.amount) * 100 : current.amount > 0 ? 100 : 0;
  const outstanding = await outstandingTotal(range.start, range.end);

  const statusRows = await all<any>(
    `SELECT t.status, COUNT(*) AS c, COALESCE(SUM(t.base_amount),0) AS gross,
      COALESCE(SUM(${COLLECTED}),0) AS collected,
      COALESCE(SUM(${OUTSTANDING}),0) AS open
     FROM transactions t WHERE t.demo = ? AND t.tx_date >= ? AND t.tx_date <= ? GROUP BY t.status`,
    [await demoFlag(), range.start, range.end]
  );
  const refunded = statusRows.find((r) => r.status === "Refunded");
  const statusData = statusRows.map((r) => ({
    label: `${r.status} (${r.c})`,
    value: Number(r.open ?? 0) > 0 ? Number(r.open) : Number(r.collected),
    color:
      r.status === "Paid" ? "#22C55E" : r.status === "Pending" ? "#FBBF24" : r.status === "Partially Paid" ? "#C5A15B" : r.status === "Overdue" ? "#F87171" : r.status === "Refunded" ? "#A78BFA" : "#64748B",
  }));

  const streamsRows = await streamBreakdown(range.start, range.end);
  const series = await dailySeries(range.start, range.end);
  const labelFmt = (k: string) => k.slice(5).replace("-", "/");
  const daily = series.length > 92 ? null : series;

  const months = await monthlySeries(12);
  const monthGoal = await get<any>(
    `SELECT * FROM goals WHERE demo = ? AND period = 'Monthly' AND metric = 'Total revenue'
      AND stream_id IS NULL AND user_id IS NULL AND team_id IS NULL
      AND start_date <= ? AND end_date >= ? ORDER BY id DESC LIMIT 1`,
    [await demoFlag(), range.end, range.end]
  );

  const topClients = await all<any>(
    `SELECT t.client_name, COALESCE(SUM(${COLLECTED}),0) AS amount, COUNT(*) AS count
     FROM transactions t WHERE t.demo = ? AND t.tx_date >= ? AND t.tx_date <= ? AND t.client_name IS NOT NULL
     GROUP BY t.client_name ORDER BY amount DESC LIMIT 6`,
    [await demoFlag(), range.start, range.end]
  );
  const totalClients = topClients.reduce((s, c) => s + Number(c.amount), 0);

  const avg = current.count ? current.amount / current.count : 0;
  const outstandingPct = current.amount + outstanding.amount > 0 ? (outstanding.amount / (current.amount + outstanding.amount)) * 100 : 0;

  return (
    <>
      <PageHead
        eyebrow="Revenue management"
        title="Revenue analytics"
        sub={`${range.label} · ${current.count} transactions · converted to ${base}`}
        actions={
          <>
            <a className="btn" href={`/api/export?type=transactions`}>
              <Icon name="download" size={15} /> Export CSV
            </a>
            <RangeBar basePath="/revenue" active={range.key} from={range.start} to={range.end} />
          </>
        }
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Collected revenue" value={fmtMoney(current.amount, base)} icon="revenue" delta={growth} foot={<span>vs {fmtMoney(previous.amount, base, { compact: true })} previous</span>} />
        <Kpi label="Outstanding" value={fmtMoney(outstanding.amount, base)} icon="clock" foot={<span>{outstanding.count} open invoices</span>} accent="#FBBF24" />
        <Kpi label="Average transaction" value={fmtMoney(avg, base)} icon="streams" foot={<span>{current.count} transactions</span>} accent="#38BDF8" />
        <Kpi label="Refunded" value={fmtMoney(Number(refunded?.gross ?? 0), base)} icon="transactions" foot={<span>{refunded?.c ?? 0} refunds</span>} accent="#A78BFA" />
      </div>

      <div className="grid cols-3 mb-16" style={{ gridTemplateColumns: "1.6fr 1fr" }}>
        <Card>
          <CardHead title="Collected revenue trend" sub={daily ? range.label : "Last 12 months"} />
          <div className="card-body">
            {daily ? (
              <LineChart labels={daily.map((p) => labelFmt(p.date))} series={[{ name: "Revenue", values: daily.map((p) => p.revenue), color: "#22C55E" }]} currency={base} height={250} />
            ) : (
              <LineChart labels={monthsShort(months)} series={[{ name: "Revenue", values: months.map((m) => m.revenue), color: "#22C55E" }]} currency={base} height={250} />
            )}
          </div>
        </Card>
        <Card>
          <CardHead title="Payment status split" sub="Open value where unpaid" />
          <div className="card-body">
            <DonutChart data={statusData} currency={base} centerLabel="Collected" centerValue={fmtMoney(current.amount, base, { compact: true })} />
            <div className="divider" />
            <div className="between">
              <span className="muted small">Uncollected share</span>
              <Badge tone={outstandingPct > 20 ? "amber" : "green"}>{outstandingPct.toFixed(1)}%</Badge>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid cols-2 mb-16">
        <Card>
          <CardHead title="Monthly revenue" sub="Collected, last 12 months" />
          <div className="card-body">
            <BarChart data={months.map((m) => ({ label: new Date(`${m.key}-02`).toLocaleDateString("en-US", { month: "short" }), value: m.revenue }))} currency={base} height={190} />
          </div>
        </Card>
        <Card>
          <CardHead title="Revenue against target" sub={monthGoal ? monthGoal.name : "No monthly goal set"} right={<a href="/goals" className="btn btn-sm btn-ghost">Manage goals</a>} />
          <div className="card-body">
            {monthGoal ? (
              (async () => {
                const achieved = (await collectedRevenue(monthGoal.start_date, monthGoal.end_date)).amount;
                const pct = monthGoal.target_amount > 0 ? (achieved / monthGoal.target_amount) * 100 : 0;
                return (
                  <div>
                    <div className="between" style={{ marginBottom: 8 }}>
                      <span className="muted small">{fmtMoney(achieved, base)} achieved</span>
                      <span style={{ fontWeight: 600 }}>{pct.toFixed(1)}%</span>
                    </div>
                    <Progress value={pct} gold={pct < 100} />
                    <div className="between mt-16">
                      <span className="muted small">Target</span>
                      <span>{fmtMoney(monthGoal.target_amount, monthGoal.currency)}</span>
                    </div>
                    <div className="between" style={{ marginTop: 6 }}>
                      <span className="muted small">Remaining</span>
                      <span>{fmtMoney(Math.max(0, monthGoal.target_amount - achieved), monthGoal.currency)}</span>
                    </div>
                    <div className="between" style={{ marginTop: 6 }}>
                      <span className="muted small">Status</span>
                      <Badge>{pct >= 100 ? "Achieved" : pct >= 60 ? "On Track" : "At Risk"}</Badge>
                    </div>
                  </div>
                );
              })()
            ) : (
              <Empty title="No monthly target yet" sub="Create a monthly revenue goal to track target progress." action={<a href="/goals" className="btn btn-sm">Create goal</a>} />
            )}
          </div>
        </Card>
      </div>

      <div className="grid cols-2">
        <Card>
          <CardHead title="Revenue by stream" sub={range.label} right={<a href="/streams" className="btn btn-sm btn-ghost">Stream analytics</a>} />
          {streamsRows.filter((s) => s.amount > 0).length === 0 ? (
            <Empty title="No collected revenue in this period" />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Stream</th>
                    <th className="num">Revenue</th>
                    <th className="num">Share</th>
                    <th className="num">Txns</th>
                  </tr>
                </thead>
                <tbody>
                  {streamsRows
                    .filter((s) => s.amount > 0)
                    .map((s) => (
                      <tr key={s.id}>
                        <td>
                          <span className="dot" style={{ background: s.color, marginRight: 8 }} />
                          {s.name}
                        </td>
                        <td className="num cell-strong">{fmtMoney(s.amount, base)}</td>
                        <td className="num muted">{current.amount ? ((s.amount / current.amount) * 100).toFixed(1) : "0.0"}%</td>
                        <td className="num muted">{s.count}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <CardHead title="Top clients by revenue" sub={range.label} right={<a href="/clients" className="btn btn-sm btn-ghost">CRM</a>} />
          <div className="card-body">
            {topClients.length === 0 && <Empty title="No client revenue in this period" />}
            {topClients.map((c) => (
              <div key={c.client_name} style={{ marginBottom: 11 }}>
                <div className="between" style={{ marginBottom: 4 }}>
                  <span className="small truncate" style={{ maxWidth: 220 }}>{c.client_name}</span>
                  <span className="small tnum" style={{ color: "var(--text-2)" }}>{fmtMoney(Number(c.amount), base, { compact: true })}</span>
                </div>
                <Progress value={totalClients ? (Number(c.amount) / totalClients) * 100 : 0} />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="mt-16">
        <Note>
          Collected revenue of {fmtMoney(current.amount, base)} in {range.label.toLowerCase()} is based on received payments only.
          {outstanding.amount > 0 && ` A further ${fmtMoney(outstanding.amount, base)} is still unpaid.`} Growth is {fmtPct(growth)} against the
          previous period.
        </Note>
      </div>
    </>
  );
}
