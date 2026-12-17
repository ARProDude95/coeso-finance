import Link from "next/link";
import { getSession } from "@/lib/auth";
import { all, get, demoFlag, setting } from "@/lib/db";
import { prettyDate, dayStr } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { TX_STATUSES, PAYMENT_METHODS, CURRENCIES, can } from "@/lib/types";
import { PageHead, Card, CardHead, Kpi, Badge, Empty, Note } from "@/components/ui";
import { Drawer } from "@/components/Drawer";
import { ConfirmAction } from "@/components/ConfirmAction";
import { TransactionForm } from "@/components/forms/TransactionForm";
import { Filters } from "@/components/Filters";
import { Icon } from "@/components/icons";
import { deleteTransaction, saveTransaction, addPayment, deletePayment } from "@/app/actions/finance";
import { streams, categories, clients as allClients, people } from "@/lib/lookups";

export const dynamic = "force-dynamic";

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSession();
  const sp = await searchParams;
  const base = await setting("base_currency", "USD");
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const q = str("q");
  const streamId = str("stream");
  const status = str("status");
  const clientId = str("client");
  const from = str("from");
  const to = str("to");

  const streamRows = await streams(true);
  const catRows = await categories("revenue");
  const clientRows = await allClients();
  const peopleRows = await people();

  let where = "WHERE t.demo = ?";
  const whereParams: any[] = [await demoFlag()];
  if (q) {
    where += " AND (lower(t.title) LIKE ? OR lower(t.code) LIKE ? OR lower(COALESCE(t.client_name,'')) LIKE ? OR lower(COALESCE(t.invoice_no,'')) LIKE ?)";
    const like = `%${q.toLowerCase()}%`;
    whereParams.push(like, like, like, like);
  }
  if (streamId) {
    where += " AND t.stream_id = ?";
    whereParams.push(Number(streamId));
  }
  if (status) {
    where += " AND t.status = ?";
    whereParams.push(status);
  }
  if (clientId) {
    where += " AND t.client_id = ?";
    whereParams.push(Number(clientId));
  }
  if (from) {
    where += " AND t.tx_date >= ?";
    whereParams.push(from);
  }
  if (to) {
    where += " AND t.tx_date <= ?";
    whereParams.push(to);
  }
  const total = Number((await get<any>(`SELECT COUNT(*) AS c FROM transactions t ${where}`, whereParams))?.c ?? 0);
  const perPage = 25;
  const pageCount = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(pageCount, Math.max(1, Number(str("page") || 1)));
  const sql = `SELECT t.*, s.name AS stream_name, c.name AS category_name, u.name AS salesperson_name
    FROM transactions t
    LEFT JOIN revenue_streams s ON s.id = t.stream_id
    LEFT JOIN financial_categories c ON c.id = t.category_id
    LEFT JOIN users u ON u.id = t.salesperson_id
    ${where}
    ORDER BY t.tx_date DESC, t.id DESC LIMIT ? OFFSET ?`;
  const rows = await all<any>(sql, [...whereParams, perPage, (page - 1) * perPage]);
  const buildHref = (n: number) => {
    const p = new URLSearchParams();
    ["q", "stream", "status", "client", "from", "to"].forEach((k) => {
      if (str(k)) p.set(k, str(k));
    });
    p.set("page", String(n));
    return `/transactions?${p.toString()}`;
  };

  const ids = rows.map((r) => r.id);
  const paymentRows =
    ids.length > 0
      ? await all<any>(
          `SELECT * FROM payments WHERE transaction_id IN (${ids.map(() => "?").join(",")}) ORDER BY paid_at DESC, id DESC`,
          ids
        )
      : [];
  const paymentsByTx = new Map<number, any[]>();
  for (const p of paymentRows) {
    const list = paymentsByTx.get(p.transaction_id) ?? [];
    list.push(p);
    paymentsByTx.set(p.transaction_id, list);
  }

  const collected = rows.reduce((s, r) => {
    if (r.status === "Refunded" || r.status === "Cancelled") return s;
    const paid = (paymentsByTx.get(r.id) ?? []).reduce((a: number, p: any) => a + p.base_amount, 0);
    return s + (paid > 0 ? paid : r.status === "Paid" ? r.base_amount : 0);
  }, 0);
  const outstanding = rows.reduce((s, r) => {
    if (["Refunded", "Cancelled"].includes(r.status)) return s;
    const paid = (paymentsByTx.get(r.id) ?? []).reduce((a: number, p: any) => a + p.base_amount, 0);
    return s + Math.max(0, r.base_amount - paid);
  }, 0);
  const refunded = rows.filter((r) => r.status === "Refunded").reduce((s, r) => s + r.base_amount, 0);

  const canManage = can(user!.role, "manage:revenue");
  const queryForExport = new URLSearchParams({ type: "transactions" });
  ["q", "stream", "status", "client", "from", "to"].forEach((k) => {
    if (str(k)) queryForExport.set(k, str(k));
  });

  return (
    <>
      <PageHead
        eyebrow="Revenue management"
        title="Transactions"
        sub="Every revenue record with payment history. Collected revenue counts received payments only."
        actions={
          <>
            <a className="btn" href={`/api/export?${queryForExport.toString()}`}>
              <Icon name="download" size={15} /> Export CSV
            </a>
            {canManage && (
              <Drawer label="New transaction" title="Add revenue transaction" action={saveTransaction} submitLabel="Create transaction">
                <TransactionForm streams={await streams()} categories={catRows} clients={clientRows} people={peopleRows} />
              </Drawer>
            )}
          </>
        }
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Collected (filtered)" value={fmtMoney(collected, base)} icon="revenue" foot={<span>{rows.length} records</span>} />
        <Kpi label="Outstanding (filtered)" value={fmtMoney(outstanding, base)} icon="clock" foot={<span>pending, partial and overdue</span>} />
        <Kpi label="Refunded" value={fmtMoney(refunded, base)} icon="transactions" foot={<span>excluded from revenue</span>} />
        <Kpi
          label="Average transaction"
          value={fmtMoney(rows.length ? rows.reduce((s, r) => s + r.base_amount, 0) / rows.length : 0, base)}
          icon="streams"
          foot={<span>gross value per record</span>}
        />
      </div>

      <Card className="mb-16">
        <div className="card-body">
          <Filters
            items={[
              { name: "q", label: "Search", type: "text", placeholder: "Title, code, client, invoice…" },
              {
                name: "stream",
                label: "Revenue stream",
                options: [{ value: "", label: "All streams" }, ...streamRows.map((s) => ({ value: String(s.id), label: s.name }))],
              },
              {
                name: "status",
                label: "Payment status",
                options: [{ value: "", label: "All statuses" }, ...TX_STATUSES.map((s) => ({ value: s, label: s }))],
              },
              {
                name: "client",
                label: "Client",
                options: [{ value: "", label: "All clients" }, ...clientRows.map((c) => ({ value: String(c.id), label: c.name }))],
              },
              { name: "from", label: "From", type: "date" },
              { name: "to", label: "To", type: "date" },
            ]}
          />
        </div>
      </Card>

      <Card>
        <CardHead
          title={`${rows.length} transaction${rows.length === 1 ? "" : "s"}`}
          sub={`${total} records match · page ${page} of ${pageCount}`}
          right={<span className="small muted">Amounts in original currency · USD column uses the stored rate</span>}
        />
        {rows.length === 0 ? (
          <Empty
            title="No transactions match these filters"
            sub="Clear the filters or add a new revenue transaction."
            action={
              canManage ? (
                <Drawer label="Add transaction" title="Add revenue transaction" action={saveTransaction} submitLabel="Create transaction" variant="primary">
                  <TransactionForm streams={await streams()} categories={catRows} clients={clientRows} people={peopleRows} />
                </Drawer>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Transaction</th>
                  <th>Client</th>
                  <th>Stream</th>
                  <th>Owner</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th className="num">Amount</th>
                  <th className="num">USD value</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const pays = paymentsByTx.get(t.id) ?? [];
                  return (
                    <tr key={t.id}>
                      <td>
                        <div className="cell-main">
                          <span className="cell-strong truncate" style={{ maxWidth: 260 }}>
                            {t.title}
                          </span>
                          <span className="cell-sub mono">
                            {t.code} · {t.invoice_no ?? "no invoice"} · {t.recurrence}
                          </span>
                        </div>
                      </td>
                      <td className="muted truncate" style={{ maxWidth: 150 }}>{t.client_name ?? "—"}</td>
                      <td className="muted">{t.stream_name ?? "—"}</td>
                      <td className="muted">{t.salesperson_name ?? "—"}</td>
                      <td className="muted small">{prettyDate(t.tx_date)}</td>
                      <td>
                        <Badge>{t.status}</Badge>
                      </td>
                      <td className="num cell-strong">{fmtMoney(t.amount, t.currency)}</td>
                      <td className="num">{fmtMoney(t.base_amount, "USD")}</td>
                      <td>
                        <div className="btn-row" style={{ justifyContent: "flex-end", gap: 4 }}>
                          <Drawer
                            label="Payments"
                            icon="card"
                            title={`Payment history — ${t.title}`}
                            subtitle={`${fmtMoney(t.amount, t.currency)} · ${t.status}`}
                            action={addPayment}
                            submitLabel="Record payment"
                            triggerClassName="btn btn-sm btn-ghost"
                            hideTriggerLabel
                          >
                            <input type="hidden" name="transaction_id" value={t.id} />
                            <div className="stack" style={{ marginBottom: 16 }}>
                              {pays.length === 0 && <span className="muted small">No payments recorded yet.</span>}
                              {pays.map((p) => (
                                <div className="between" key={p.id} style={{ fontSize: 12.5 }}>
                                  <span>
                                    {fmtMoney(p.amount, p.currency)} · {p.method ?? "—"}
                                    <span className="muted small"> · {prettyDate(p.paid_at)} {p.reference ? `· ${p.reference}` : ""}</span>
                                  </span>
                                  <ConfirmAction
                                    action={deletePayment}
                                    id={p.id}
                                    title="Remove this payment?"
                                    message="The transaction status is recalculated and the revenue figures change."
                                    confirmLabel="Remove payment"
                                  />
                                </div>
                              ))}
                              <div className="between small muted">
                                <span>Total received</span>
                                <span>{fmtMoney(pays.reduce((a: number, p: any) => a + p.base_amount, 0), "USD")} (USD value)</span>
                              </div>
                            </div>
                            <div className="divider" />
                            <div className="form-grid">
                              <div className="field">
                                <label htmlFor={`amt-${t.id}`}>Payment amount</label>
                                <input className="input" id={`amt-${t.id}`} name="amount" type="number" step="0.01" min="0" required defaultValue={Math.max(0, t.amount - pays.reduce((a: number, p: any) => a + p.amount, 0)).toFixed(2)} />
                              </div>
                              <div className="field">
                                <label htmlFor={`cur-${t.id}`}>Currency</label>
                                <select className="select" id={`cur-${t.id}`} name="currency" defaultValue={t.currency}>
                                  {CURRENCIES.map((c) => (
                                    <option key={c} value={c}>{c}</option>
                                  ))}
                                </select>
                              </div>
                              <div className="field">
                                <label htmlFor={`date-${t.id}`}>Payment date</label>
                                <input className="input" id={`date-${t.id}`} name="paid_at" type="date" defaultValue={dayStr(new Date())} />
                              </div>
                              <div className="field">
                                <label htmlFor={`meth-${t.id}`}>Method</label>
                                <select className="select" id={`meth-${t.id}`} name="method" defaultValue={t.method ?? "Bank Transfer"}>
                                  {PAYMENT_METHODS.map((m) => (
                                    <option key={m} value={m}>{m}</option>
                                  ))}
                                </select>
                              </div>
                              <div className="field full">
                                <label htmlFor={`ref-${t.id}`}>Reference</label>
                                <input className="input" id={`ref-${t.id}`} name="reference" placeholder="Bank ref or receipt number" />
                              </div>
                            </div>
                          </Drawer>

                          {canManage && (
                            <>
                              <Drawer
                                label="Edit"
                                icon="edit"
                                title={`Edit ${t.code}`}
                                action={saveTransaction}
                                submitLabel="Save changes"
                                triggerClassName="btn btn-sm btn-ghost"
                                hideTriggerLabel
                                wide
                              >
                                <TransactionForm tx={t} streams={streamRows} categories={catRows} clients={clientRows} people={peopleRows} />
                              </Drawer>
                              <ConfirmAction
                                action={deleteTransaction}
                                id={t.id}
                                title={`Delete ${t.code}?`}
                                message="The transaction and its payment history are permanently removed. Reports and goals recalculate."
                              />
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {pageCount > 1 && (
              <div className="between" style={{ padding: "12px 16px", borderTop: "1px solid var(--line)" }}>
                <span className="small muted">Showing {(page - 1) * perPage + 1}–{Math.min(total, page * perPage)} of {total}</span>
                <div className="btn-row">
                  <Link href={buildHref(Math.max(1, page - 1))} className={`btn btn-sm ${page === 1 ? "btn-ghost" : ""}`} aria-disabled={page === 1}>
                    Previous
                  </Link>
                  <span className="small muted">Page {page} / {pageCount}</span>
                  <Link href={buildHref(Math.min(pageCount, page + 1))} className={`btn btn-sm ${page === pageCount ? "btn-ghost" : ""}`} aria-disabled={page === pageCount}>
                    Next
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      <div className="mt-16">
        <Note>
          A record with status Paid records a full payment automatically. Use the payment button to add part payments; the
          status becomes Partially Paid until the total is received. Refunded and cancelled records never count as revenue.
        </Note>
      </div>
    </>
  );
}
