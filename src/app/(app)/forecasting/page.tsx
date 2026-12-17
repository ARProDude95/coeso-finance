import { getSession } from "@/lib/auth";
import { setting } from "@/lib/db";
import { allScenarios, projection } from "@/lib/forecast";
import { monthlySeries } from "@/lib/analytics";
import { fmtMoney } from "@/lib/format";
import { prettyDate, todayStr, monthStart } from "@/lib/dates";
import { can } from "@/lib/types";
import { PageHead, Card, CardHead, Kpi, Badge, Note, TextField } from "@/components/ui";
import { BarChart, LineChart } from "@/components/charts";
import { ActionForm } from "@/components/Drawer";
import { Icon } from "@/components/icons";
import { monthsShort } from "@/lib/series";
import { saveSettings } from "@/app/actions/finance";

export const dynamic = "force-dynamic";

export default async function ForecastingPage() {
  const user = await getSession();
  const base = await setting("base_currency", "USD");
  const scenarios = await allScenarios();
  const expected = await projection("Expected");
  const history = await monthlySeries(12);
  const canEdit = can(user!.role, "manage:settings");

  const tableRows = [
    { label: "Current month projection (same in all scenarios)", values: scenarios.map((s) => s.currentMonthRevenue), actual: expected.mtdRevenue },
    { label: "Projected next 3 months", values: scenarios.map((s) => s.next3) },
    { label: "Projected next 6 months", values: scenarios.map((s) => s.next6) },
    { label: "Projected next 12 months revenue", values: scenarios.map((s) => s.yearProjection), actual: expected.yearActual },
    { label: "Projected next 12 months expenses", values: scenarios.map((s) => s.yearExpenseProjection), actual: expected.yearExpenseActual },
    { label: "Projected next 12 months net profit", values: scenarios.map((s) => s.yearProfit) },
  ];

  return (
    <>
      <PageHead
        eyebrow="Financial forecasting"
        title="Forecasting scenarios"
        sub="Estimates only. Actual results will differ. Historic revenue is shown separately from projections."
        actions={<Badge tone="gold">Estimates, not actuals</Badge>}
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Current month estimate" value={fmtMoney(expected.currentMonthRevenue, base)} icon="forecast" foot={<span>{fmtMoney(expected.mtdRevenue, base)} received so far</span>} accent="#C5A15B" />
        <Kpi label="Next 3 months" value={fmtMoney(expected.next3, base)} icon="calendar" foot={<span>expected scenario</span>} />
        <Kpi label="Next 6 months" value={fmtMoney(expected.next6, base)} icon="calendar" foot={<span>expected scenario</span>} />
        <Kpi label="Next 12 months profit" value={fmtMoney(expected.yearProfit, base)} icon="sales" foot={<span>estimate, expenses included</span>} accent={expected.yearProfit >= 0 ? "#22C55E" : "#F87171"} />
      </div>

      <Card className="mb-16">
        <CardHead
          title="Scenario comparison"
          sub="Conservative, expected and optimistic growth assumptions"
          right={
            canEdit ? (
              <details className="no-print" style={{ position: "relative" }}>
                <summary className="btn btn-sm" style={{ listStyle: "none", cursor: "pointer" }}>
                  <Icon name="settings" size={13} /> Assumptions
                </summary>
                <div
                  className="card assump-pop"
                  style={{ position: "absolute", right: 0, top: 40, padding: 16, zIndex: 20 }}
                >
                  <ActionForm action={saveSettings} submitLabel="Save assumptions" small>
                    <input type="hidden" name="__keys" value="forecast_growth_conservative,forecast_growth_expected,forecast_growth_optimistic,forecast_expense_growth" />
                    <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                      <TextField name="forecast_growth_conservative" label="Conservative % / month" type="number" step="0.1" defaultValue={await setting("forecast_growth_conservative", "3")} />
                      <TextField name="forecast_growth_expected" label="Expected % / month" type="number" step="0.1" defaultValue={await setting("forecast_growth_expected", "8")} />
                      <TextField name="forecast_growth_optimistic" label="Optimistic % / month" type="number" step="0.1" defaultValue={await setting("forecast_growth_optimistic", "18")} />
                      <TextField name="forecast_expense_growth" label="Expense growth % / month" type="number" step="0.1" defaultValue={await setting("forecast_expense_growth", "2")} />
                    </div>
                  </ActionForm>
                </div>
              </details>
            ) : undefined
          }
        />
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Measure</th>
                <th className="num">Conservative ({scenarios[0].growth}%/mo)</th>
                <th className="num">Expected ({scenarios[1].growth}%/mo)</th>
                <th className="num">Optimistic ({scenarios[2].growth}%/mo)</th>
                <th className="num">Actual to date</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.map((r) => (
                <tr key={r.label}>
                  <td className="cell-strong">{r.label}</td>
                  {r.values.map((v, i) => (
                    <td className="num" key={i} style={{ color: i === 1 ? "var(--text)" : "var(--text-2)" }}>
                      {fmtMoney(v, base)}
                    </td>
                  ))}
                  <td className="num muted">{r.actual !== undefined ? fmtMoney(r.actual, base) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid cols-2 mb-16">
        <Card>
          <CardHead title="Actual revenue history" sub="Collected revenue, last 12 months" right={<Badge tone="green">Actual</Badge>} />
          <div className="card-body">
            <LineChart labels={monthsShort(history)} series={[{ name: "Collected revenue", values: history.map((h) => h.revenue), color: "#22C55E" }]} currency={base} height={220} />
          </div>
        </Card>
        <Card>
          <CardHead title="Projected revenue" sub="Expected scenario, next 12 months" right={<Badge tone="gold">Estimate</Badge>} />
          <div className="card-body">
            <BarChart data={expected.monthsAhead.map((m) => ({ label: m.label, value: m.revenue, color: "#C5A15B" }))} currency={base} height={220} />
          </div>
        </Card>
      </div>

      <Card className="mb-16">
        <CardHead title="Monthly projection detail" sub="Expected scenario with estimated expenses" />
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Month</th>
                <th className="num">Projected revenue</th>
                <th className="num">Projected expenses</th>
                <th className="num">Projected profit</th>
                <th>Basis</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="cell-strong">{new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" })} (current)</td>
                <td className="num">{fmtMoney(expected.currentMonthRevenue, base)}</td>
                <td className="num">{fmtMoney(expected.currentMonthExpenses, base)}</td>
                <td className="num">{fmtMoney(expected.currentMonthRevenue - expected.currentMonthExpenses, base)}</td>
                <td className="muted small">Month to date plus run rate</td>
              </tr>
              {expected.monthsAhead.slice(0, 6).map((m) => (
                <tr key={m.key}>
                  <td>{m.label}</td>
                  <td className="num">{fmtMoney(m.revenue, base)}</td>
                  <td className="num">{fmtMoney(m.expenses, base)}</td>
                  <td className="num">{fmtMoney(m.profit, base)}</td>
                  <td className="muted small">Growth model · {expected.growth}% / month</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid cols-3">
        <Card>
          <CardHead title="Projection basis" />
          <div className="card-body stack">
            <div className="between"><span className="muted small">Revenue baseline (3 month average)</span><span className="small">{fmtMoney(expected.baseline, base)}</span></div>
            <div className="between"><span className="muted small">Committed MRR</span><span className="small">{fmtMoney(expected.mrr, base)}</span></div>
            <div className="between"><span className="muted small">Received this month</span><span className="small">{fmtMoney(expected.mtdRevenue, base)}</span></div>
            <div className="between"><span className="muted small">Run rate this month</span><span className="small">{fmtMoney(expected.runRateRevenue, base)}</span></div>
            <div className="between"><span className="muted small">Calendar month</span><span className="small">{prettyDate(monthStart(todayStr()))} → {prettyDate(todayStr())}</span></div>
          </div>
        </Card>
        <Card className="span-2">
          <CardHead title="How to read these numbers" />
          <div className="card-body stack">
            <Note tone="warn">
              These figures are projections, not actual financial results. They never replace recorded revenue and are excluded
              from all collected revenue, profit and report totals.
            </Note>
            <Note>
              Conservative uses {scenarios[0].growth}% monthly growth on the 3 month revenue average, expected {scenarios[1].growth}%
              and optimistic {scenarios[2].growth}%. Expense projections use the recorded average with{" "}
              {await setting("forecast_expense_growth", "2")}% monthly growth. The current month figure uses money received so far plus
              your run rate, so all three scenarios show the same value. All yearly figures cover the next 12 months, not the
              calendar year.
            </Note>
            {!canEdit && <Note>Only owners and finance managers can change forecasting assumptions.</Note>}
          </div>
        </Card>
      </div>
    </>
  );
}
