import Link from "next/link";
import { all, demoFlag, setting } from "@/lib/db";
import { goalProgress, collectedRevenue } from "@/lib/analytics";
import { lastNMonthKeys, monthLabel, prettyDate, todayStr } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { PageHead, Card, CardHead, Badge, Empty, Progress, Note } from "@/components/ui";
import { BarChart } from "@/components/charts";
import { Icon } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function GoalHistoryPage() {
  const base = await setting("base_currency", "USD");
  const keys = lastNMonthKeys(12);
  const goalRows = await all<any>("SELECT * FROM goals WHERE demo = ? ORDER BY start_date DESC", [await demoFlag()]);
  const goals = [];
  for (const g of goalRows) goals.push({ ...g, progress: await goalProgress(g) });

  const rows = [];
  for (const k of keys) {
    const monthGoals = goals.filter((g) => g.start_date.slice(0, 7) <= k && g.end_date.slice(0, 7) >= k && g.period === "Monthly" && g.metric === "Total revenue");
    const target = monthGoals.reduce((s, g) => s + g.progress.targetBase, 0);
    const start = `${k}-01`;
    const end = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)), 0).toISOString().slice(0, 10);
    const actualMonth = (await collectedRevenue(start, end)).amount;
    rows.push({
      key: k,
      label: monthLabel(k, true),
      target,
      actual: actualMonth,
      percent: target > 0 ? (actualMonth / target) * 100 : null,
      goals: monthGoals,
    });
  }

  const pastGoals = goals.filter((g) => g.end_date < todayStr());
  const totalTarget = rows.reduce((s, r) => s + r.target, 0);
  const totalActual = rows.reduce((s, r) => s + r.actual, 0);

  return (
    <>
      <PageHead
        eyebrow="Goals & targets"
        title="Goal history"
        sub="Targets against actual collected revenue for every month. Historical goals are never reset."
        actions={
          <Link href="/goals" className="btn">
            <Icon name="goals" size={15} /> Back to goals
          </Link>
        }
      />

      <Card className="mb-16">
        <CardHead title="Target vs actual — last 12 months" sub={base} right={<span className="small muted">{totalTarget ? ((totalActual / totalTarget) * 100).toFixed(1) : "0.0"}% overall</span>} />
        <div className="card-body">
          <BarChart
            data={rows.map((r) => ({ label: r.label.slice(0, 3), value: r.actual, color: r.percent !== null && r.percent >= 100 ? "#22C55E" : "#C5A15B" }))}
            currency={base}
            height={190}
            showValues
          />
          <div className="legend mt-16">
            <span><span className="sw" style={{ background: "#22C55E" }} /> Target met or exceeded</span>
            <span><span className="sw" style={{ background: "#C5A15B" }} /> Below target</span>
          </div>
        </div>
      </Card>

      <Card className="mb-16">
        <CardHead title="Monthly comparison" sub="Target comes from the monthly goals that covered each month" />
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Month</th>
                <th className="num">Target</th>
                <th className="num">Actual</th>
                <th className="num">Variance</th>
                <th className="num">Achievement</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows
                .slice()
                .reverse()
                .map((r) => (
                  <tr key={r.key}>
                    <td className="cell-strong">{r.label}</td>
                    <td className="num">{r.target ? fmtMoney(r.target, base) : <span className="muted">no goal</span>}</td>
                    <td className="num">{fmtMoney(r.actual, base)}</td>
                    <td className="num" style={{ color: r.target && r.actual < r.target ? "var(--danger)" : "var(--accent)" }}>
                      {r.target ? fmtMoney(r.actual - r.target, base) : "—"}
                    </td>
                    <td className="num">{r.percent !== null ? `${r.percent.toFixed(1)}%` : "—"}</td>
                    <td style={{ width: 120 }}>
                      {r.percent !== null && <Progress value={r.percent} gold={r.percent < 100} />}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHead title="Past goals" sub="Closed goals keep their final result" />
        {pastGoals.length === 0 ? (
          <Empty title="No closed goals yet" sub="Once a goal passes its end date it moves here with its result." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Goal</th>
                  <th>Period covered</th>
                  <th className="num">Target</th>
                  <th className="num">Achieved</th>
                  <th className="num">Result</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {pastGoals.map((g) => (
                  <tr key={g.id}>
                    <td className="cell-strong">{g.name}</td>
                    <td className="muted small">{prettyDate(g.start_date)} → {prettyDate(g.end_date)}</td>
                    <td className="num">{fmtMoney(g.progress.targetBase, base)}</td>
                    <td className="num">{fmtMoney(g.progress.achieved, base)}</td>
                    <td className="num">{g.progress.percent.toFixed(1)}%</td>
                    <td><Badge>{g.progress.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-16">
        <Note>
          Months without a monthly goal show no target. Actual revenue is always the collected amount for that month, converted
          to {base}.
        </Note>
      </div>
    </>
  );
}
