import { getSession } from "@/lib/auth";
import { all, get, demoFlag, setting } from "@/lib/db";
import { collectedRevenue, expenseBreakdown, expensesTotal, monthlySeries } from "@/lib/analytics";
import { resolveRange, prettyDate, todayStr, type RangeKey } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { can, CURRENCIES, EXPENSE_STATUSES, PAYMENT_METHODS } from "@/lib/types";
import { PageHead, Card, CardHead, Kpi, Badge, Empty, Note, TextField, SelectField } from "@/components/ui";
import { Drawer } from "@/components/Drawer";
import { ConfirmAction, InlineButton } from "@/components/ConfirmAction";
import { Filters, RangeBar } from "@/components/Filters";
import { BarChart, DonutChart, LineChart } from "@/components/charts";
import { Icon } from "@/components/icons";
import { deleteExpense, saveExpense, setExpenseStatus } from "@/app/actions/finance";
import { categories } from "@/lib/lookups";
import { monthsShort } from "@/lib/series";

export const dynamic = "force-dynamic";

function ExpenseForm({ expense, cats }: { expense?: any; cats: any[] }) {
  return (
    <div className="form-grid">
      {expense && <input type="hidden" name="id" value={expense.id} />}
      <TextField name="description" label="Description" defaultValue={expense?.description} required full />
      <TextField name="amount" label="Amount" type="number" step="0.01" min="0" defaultValue={expense?.amount} required />
      <SelectField name="currency" label="Currency" defaultValue={expense?.currency ?? "USD"} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
      <SelectField name="category_id" label="Category" defaultValue={expense?.category_id ?? ""} options={[{ value: "", label: "Select category" }, ...cats.map((c) => ({ value: c.id, label: c.name }))]} />
      <TextField name="date" label="Date" type="date" defaultValue={expense?.date ?? todayStr()} />
      <SelectField name="status" label="Payment status" defaultValue={expense?.status ?? "Paid"} options={EXPENSE_STATUSES.map((s) => ({ value: s, label: s }))} />
      <SelectField name="method" label="Payment method" defaultValue={expense?.method ?? "Credit Card"} options={PAYMENT_METHODS.map((m) => ({ value: m, label: m }))} />
      <SelectField name="recurrence" label="Type" defaultValue={expense?.recurrence ?? "One-time"} options={[{ value: "One-time", label: "One-time" }, { value: "Recurring", label: "Recurring" }]} />
      <TextField name="vendor" label="Vendor" defaultValue={expense?.vendor} />
      <TextField name="invoice_ref" label="Invoice reference" defaultValue={expense?.invoice_ref} />
      <div className="field full">
        <label htmlFor="exp-notes">Notes</label>
        <textarea className="textarea" id="exp-notes" name="notes" defaultValue={expense?.notes ?? ""} />
      </div>
    </div>
  );
}

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSession();
  const sp = await searchParams;
  const base = await setting("base_currency", "USD");
  const range = resolveRange((sp.range as RangeKey) || "this-month", sp.from as string | undefined, sp.to as string | undefined);
  const q = typeof sp.q === "string" ? sp.q : "";
  const cat = typeof sp.cat === "string" ? sp.cat : "";
  const status = typeof sp.status === "string" ? sp.status : "";

  const cats = await categories("expense");
  const totals = await expensesTotal(range.start, range.end);
  const revenue = (await collectedRevenue(range.start, range.end)).amount;
  const net = revenue - totals.paid;
  const breakdown = await expenseBreakdown(range.start, range.end);
  const months = await monthlySeries(12);

  let sql = `SELECT e.*, c.name AS category_name, c.color FROM expenses e
    LEFT JOIN financial_categories c ON c.id = e.category_id WHERE e.demo = ? AND e.date >= ? AND e.date <= ?`;
  const params: any[] = [await demoFlag(), range.start, range.end];
  if (q) {
    sql += " AND (lower(e.description) LIKE ? OR lower(COALESCE(e.vendor,'')) LIKE ?)";
    const like = `%${q.toLowerCase()}%`;
    params.push(like, like);
  }
  if (cat) {
    sql += " AND e.category_id = ?";
    params.push(Number(cat));
  }
  if (status) {
    sql += " AND e.status = ?";
    params.push(status);
  }
  sql += " ORDER BY e.date DESC, e.id DESC LIMIT 300";
  const rows = await all<any>(sql, params);

  const outstanding = await get<any>(
    "SELECT COALESCE(SUM(base_amount),0) AS v, COUNT(*) AS c FROM expenses WHERE demo = ? AND status != 'Paid' AND date >= ? AND date <= ?",
    [await demoFlag(), range.start, range.end]
  );
  const canManage = can(user!.role, "manage:expenses");

  return (
    <>
      <PageHead
        eyebrow="Expense management"
        title="Expenses"
        sub={`${range.label} · net profit ${fmtMoney(net, base)} after paid expenses`}
        actions={
          <>
            <a className="btn" href="/api/export?type=expenses">
              <Icon name="download" size={15} /> Export CSV
            </a>
            <RangeBar basePath="/expenses" active={range.key} from={range.start} to={range.end} />
            {canManage && (
              <Drawer label="New expense" title="Add expense" action={saveExpense} submitLabel="Add expense">
                <ExpenseForm cats={cats} />
              </Drawer>
            )}
          </>
        }
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Total expenses" value={fmtMoney(totals.total, base)} icon="expenses" foot={<span>{range.label}</span>} accent="#F87171" />
        <Kpi label="Paid expenses" value={fmtMoney(totals.paid, base)} icon="card" foot={<span>reduces net profit</span>} />
        <Kpi label="Outstanding" value={fmtMoney(Number(outstanding?.v ?? 0), base)} icon="clock" foot={<span>{outstanding?.c ?? 0} unpaid</span>} accent="#FBBF24" />
        <Kpi label="Net profit" value={fmtMoney(net, base)} icon="sales" foot={<span>{fmtMoney(revenue, base, { compact: true })} revenue − expenses</span>} accent={net >= 0 ? "#22C55E" : "#F87171"} />
      </div>

      <div className="grid cols-3 mb-16" style={{ gridTemplateColumns: "1.5fr 1fr" }}>
        <Card>
          <CardHead title="Expense trend" sub="Paid expenses, last 12 months" right={<span className="small muted">recurring {fmtMoney(totals.recurring, base)} in period</span>} />
          <div className="card-body">
            <BarChart data={months.map((m) => ({ label: new Date(`${m.key}-02`).toLocaleDateString("en-US", { month: "short" }), value: m.expenses }))} currency={base} height={200} color="#F87171" />
          </div>
        </Card>
        <Card>
          <CardHead title="Category breakdown" sub="Paid expenses in period" />
          <div className="card-body">
            <DonutChart
              data={breakdown.map((b) => ({ label: b.name, value: b.amount, color: b.color }))}
              currency={base}
              size={160}
              thickness={18}
              centerLabel="Expenses"
            />
          </div>
        </Card>
      </div>

      <Card className="mb-16">
        <CardHead title="Revenue versus expenses" sub="Last 12 months" />
        <div className="card-body">
          <LineChart
            labels={monthsShort(months)}
            series={[
              { name: "Revenue", values: months.map((m) => m.revenue), color: "#22C55E" },
              { name: "Expenses", values: months.map((m) => m.expenses), color: "#F87171" },
              { name: "Net profit", values: months.map((m) => m.profit), color: "#C5A15B" },
            ]}
            currency={base}
            height={220}
            area={false}
          />
        </div>
      </Card>

      <Card>
        <div className="card-body">
          <Filters
            items={[
              { name: "q", label: "Search", type: "text", placeholder: "Description or vendor…" },
              { name: "cat", label: "Category", options: [{ value: "", label: "All categories" }, ...cats.map((c) => ({ value: String(c.id), label: c.name }))] },
              { name: "status", label: "Status", options: [{ value: "", label: "All statuses" }, ...EXPENSE_STATUSES.map((s) => ({ value: s, label: s }))] },
            ]}
          />
        </div>
        <CardHead title={`${rows.length} expense${rows.length === 1 ? "" : "s"}`} sub={`${range.label} · amounts converted at the stored rate`} />
        {rows.length === 0 ? (
          <Empty title="No expenses in this period" sub="Add an expense or change the date range." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Category</th>
                  <th>Vendor</th>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th className="num">Amount</th>
                  <th className="num">USD value</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <div className="cell-main">
                        <span className="cell-strong truncate" style={{ maxWidth: 250 }}>{e.description}</span>
                        <span className="cell-sub">{e.invoice_ref ?? "No reference"} · {e.method ?? "—"}</span>
                      </div>
                    </td>
                    <td className="muted">
                      {e.category_name && <span className="dot" style={{ background: e.color, marginRight: 7 }} />}
                      {e.category_name ?? "—"}
                    </td>
                    <td className="muted">{e.vendor ?? "—"}</td>
                    <td className="muted small">{prettyDate(e.date)}</td>
                    <td><Badge>{e.recurrence}</Badge></td>
                    <td><Badge>{e.status}</Badge></td>
                    <td className="num cell-strong">{fmtMoney(e.amount, e.currency)}</td>
                    <td className="num">{fmtMoney(e.base_amount, "USD")}</td>
                    <td>
                      <div className="btn-row" style={{ justifyContent: "flex-end", gap: 4 }}>
                        {canManage && (
                          <>
                            {e.status !== "Paid" && <InlineButton action={setExpenseStatus} payload={{ id: e.id, status: "Paid" }} label="Mark paid" icon="check" variant="ghost" />}
                            <Drawer label="Edit" icon="edit" title="Edit expense" action={saveExpense} submitLabel="Save expense" triggerClassName="icon-btn" hideTriggerLabel>
                              <ExpenseForm expense={e} cats={cats} />
                            </Drawer>
                            <ConfirmAction action={deleteExpense} id={e.id} title="Delete this expense?" message="The expense is removed and net profit recalculates." />
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-16">
        <Note>
          Net profit = collected revenue − paid expenses ({fmtMoney(revenue, base)} − {fmtMoney(totals.paid, base)} = {fmtMoney(net, base)}).
          Unpaid expenses are shown separately and do not reduce profit yet.
        </Note>
      </div>
    </>
  );
}
