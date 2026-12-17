import Link from "next/link";
import { getSession } from "@/lib/auth";
import { all, demoFlag } from "@/lib/db";
import { prettyDate } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { PageHead, Card, CardHead, Badge, Empty } from "@/components/ui";
import { Icon } from "@/components/icons";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSession();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const q = (typeof sp.q === "string" ? sp.q : "").trim();
  const like = `%${q.toLowerCase()}%`;

  const transactions = q
    ? await all<any>(
        `SELECT t.*, s.name AS stream_name FROM transactions t LEFT JOIN revenue_streams s ON s.id = t.stream_id
         WHERE t.demo = ? AND (lower(t.title) LIKE ? OR lower(t.code) LIKE ? OR lower(COALESCE(t.client_name,'')) LIKE ? OR lower(COALESCE(t.invoice_no,'')) LIKE ?)
         ORDER BY t.tx_date DESC LIMIT 25`,
        [await demoFlag(), like, like, like, like]
      )
    : [];
  const clients = q
    ? await all<any>("SELECT * FROM clients WHERE demo = ? AND (lower(name) LIKE ? OR lower(COALESCE(company,'')) LIKE ? OR lower(COALESCE(email,'')) LIKE ?) LIMIT 15", [await demoFlag(), like, like, like])
    : [];
  const deals = q
    ? await all<any>("SELECT d.*, c.name AS client_name FROM deals d LEFT JOIN clients c ON c.id = d.client_id WHERE d.demo = ? AND (lower(d.name) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ?) LIMIT 15", [await demoFlag(), like, like])
    : [];
  const subscriptions = q
    ? await all<any>("SELECT * FROM subscriptions WHERE demo = ? AND (lower(customer_name) LIKE ? OR lower(COALESCE(email,'')) LIKE ?) LIMIT 15", [await demoFlag(), like, like])
    : [];
  const expenses = q
    ? await all<any>("SELECT * FROM expenses WHERE demo = ? AND (lower(description) LIKE ? OR lower(COALESCE(vendor,'')) LIKE ?) LIMIT 15", [await demoFlag(), like, like])
    : [];

  const total = transactions.length + clients.length + deals.length + subscriptions.length + expenses.length;

  return (
    <>
      <PageHead eyebrow="Global search" title={q ? `Results for “${q}”` : "Search"} sub={q ? `${total} matching records across the workspace` : "Use the search field in the top bar."} />
      {!q && (
        <Card>
          <Empty title="Type to search" sub="Search transactions, clients, deals, subscriptions and expenses from the top bar." />
        </Card>
      )}
      {q && total === 0 && (
        <Card>
          <Empty title="Nothing found" sub="Try a different name, code or invoice number." />
        </Card>
      )}

      <div className="stack">
        {transactions.length > 0 && (
          <Card>
            <CardHead title="Transactions" sub={`${transactions.length} matches`} right={<Link href="/transactions" className="btn btn-sm btn-ghost">Open module</Link>} />
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Transaction</th>
                    <th>Client</th>
                    <th>Stream</th>
                    <th className="num">Amount</th>
                    <th>Status</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <div className="cell-main">
                          <span className="cell-strong">{t.title}</span>
                          <span className="cell-sub mono">{t.code}</span>
                        </div>
                      </td>
                      <td className="muted">{t.client_name ?? "—"}</td>
                      <td className="muted">{t.stream_name ?? "—"}</td>
                      <td className="num">{fmtMoney(t.amount, t.currency)}</td>
                      <td><Badge>{t.status}</Badge></td>
                      <td className="muted small">{prettyDate(t.tx_date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {clients.length > 0 && (
          <Card>
            <CardHead title="Clients" sub={`${clients.length} matches`} />
            <div className="card-body">
              {clients.map((c) => (
                <div className="list-row" key={c.id}>
                  <Icon name="clients" size={15} className="muted" />
                  <div className="grow">
                    <div className="small cell-strong">{c.name}</div>
                    <div className="small muted">{c.email ?? c.company ?? "—"}</div>
                  </div>
                  <Link href="/clients" className="btn btn-sm btn-ghost">Open</Link>
                </div>
              ))}
            </div>
          </Card>
        )}

        {deals.length > 0 && (
          <Card>
            <CardHead title="Deals" sub={`${deals.length} matches`} />
            <div className="card-body">
              {deals.map((d) => (
                <div className="list-row" key={d.id}>
                  <Icon name="sales" size={15} className="muted" />
                  <div className="grow">
                    <div className="small cell-strong">{d.name}</div>
                    <div className="small muted">{d.client_name ?? "No client"} · {d.status}</div>
                  </div>
                  <span className="small">{fmtMoney(d.value, d.currency)}</span>
                </div>
              ))}
            </div>
          </Card>
        )}

        {subscriptions.length > 0 && (
          <Card>
            <CardHead title="Subscriptions" sub={`${subscriptions.length} matches`} />
            <div className="card-body">
              {subscriptions.map((s) => (
                <div className="list-row" key={s.id}>
                  <Icon name="subscriptions" size={15} className="muted" />
                  <div className="grow">
                    <div className="small cell-strong">{s.customer_name}</div>
                    <div className="small muted">{s.email ?? "—"} · {s.status}</div>
                  </div>
                  <span className="small">{fmtMoney(s.amount, s.currency)}</span>
                </div>
              ))}
            </div>
          </Card>
        )}

        {expenses.length > 0 && (
          <Card>
            <CardHead title="Expenses" sub={`${expenses.length} matches`} />
            <div className="card-body">
              {expenses.map((e) => (
                <div className="list-row" key={e.id}>
                  <Icon name="expenses" size={15} className="muted" />
                  <div className="grow">
                    <div className="small cell-strong">{e.description}</div>
                    <div className="small muted">{e.vendor ?? "—"} · {prettyDate(e.date)}</div>
                  </div>
                  <span className="small">{fmtMoney(e.amount, e.currency)}</span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
