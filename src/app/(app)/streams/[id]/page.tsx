import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get, demoFlag, setting } from "@/lib/db";
import { collectedRevenue, monthlySeries } from "@/lib/analytics";
import { addMonths, monthStart, parseDay, prettyDate, todayStr } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { PageHead, Card, CardHead, Kpi, Badge, Empty, Progress, Note } from "@/components/ui";
import { BarChart } from "@/components/charts";
import { Icon } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function StreamDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stream = await get<any>("SELECT * FROM revenue_streams WHERE id = ?", [Number(id)]);
  if (!stream) notFound();
  const base = await setting("base_currency", "USD");

  const lifetime = await collectedRevenue("2000-01-01", "2999-12-31", { streamId: stream.id });
  const month = await collectedRevenue(monthStart(todayStr()), todayStr(), { streamId: stream.id });
  const prevStart = monthStart(addMonths(monthStart(todayStr()), -1));
  const prevEnd = new Date(parseDay(monthStart(todayStr())).getTime() - 86400000).toISOString().slice(0, 10);
  const prev = await collectedRevenue(prevStart, prevEnd, { streamId: stream.id });
  const growth = prev.amount > 0 ? ((month.amount - prev.amount) / prev.amount) * 100 : month.amount > 0 ? 100 : 0;
  const totalAll = (await collectedRevenue("2000-01-01", "2999-12-31")).amount;
  const contribution = totalAll > 0 ? (lifetime.amount / totalAll) * 100 : 0;
  const avg = lifetime.count ? lifetime.amount / lifetime.count : 0;

  const months = await monthlySeries(12);
  const streamMonths = [];
  for (const m of months) {
    streamMonths.push({
      label: new Date(`${m.key}-02`).toLocaleDateString("en-US", { month: "short" }),
      key: m.key,
      value: (await collectedRevenue(`${m.key}-01`, new Date(Number(m.key.slice(0, 4)), Number(m.key.slice(5, 7)), 0).toISOString().slice(0, 10), { streamId: stream.id })).amount,
    });
  }

  const txRows = await all<any>(
    `SELECT t.*, c.name AS client_name FROM transactions t LEFT JOIN clients c ON c.id = t.client_id
     WHERE t.demo = ? AND t.stream_id = ? ORDER BY t.tx_date DESC LIMIT 40`,
    [await demoFlag(), stream.id]
  );
  const openTx = txRows.filter((t) => ["Pending", "Partially Paid", "Overdue"].includes(t.status));

  return (
    <>
      <PageHead
        eyebrow="Revenue stream"
        title={stream.name}
        sub={stream.description || "Stream analytics based on collected payments."}
        actions={
          <Link href="/streams" className="btn">
            <Icon name="chevron" size={14} /> All streams
          </Link>
        }
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Lifetime revenue" value={fmtMoney(lifetime.amount, base)} icon="revenue" foot={<span>{lifetime.count} transactions</span>} />
        <Kpi label="This month" value={fmtMoney(month.amount, base)} icon="calendar" delta={growth} foot={<span>vs previous month</span>} accent="#22C55E" />
        <Kpi label="Average transaction" value={fmtMoney(avg, base)} icon="streams" foot={<span>collected only</span>} accent="#38BDF8" />
        <Kpi label="Share of revenue" value={`${contribution.toFixed(1)}%`} icon="target" foot={<span>of {fmtMoney(totalAll, base, { compact: true })} all streams</span>} accent="#C5A15B" />
      </div>

      <div className="grid cols-3 mb-16" style={{ gridTemplateColumns: "1.7fr 1fr" }}>
        <Card>
          <CardHead title="Monthly revenue trend" sub="Collected, last 12 months" />
          <div className="card-body">
            <BarChart data={streamMonths} currency={base} height={210} color={stream.color} />
          </div>
        </Card>
        <Card>
          <CardHead title="Target achievement" sub="Monthly target" />
          <div className="card-body">
            <div className="between" style={{ marginBottom: 8 }}>
              <span className="small muted">This month</span>
              <span style={{ fontWeight: 600 }}>{stream.target_amount > 0 ? `${((month.amount / stream.target_amount) * 100).toFixed(1)}%` : "No target"}</span>
            </div>
            <Progress value={stream.target_amount > 0 ? (month.amount / stream.target_amount) * 100 : 0} gold />
            <div className="divider" />
            <div className="between" style={{ padding: "5px 0" }}>
              <span className="muted small">Achieved</span>
              <span>{fmtMoney(month.amount, base)}</span>
            </div>
            <div className="between" style={{ padding: "5px 0" }}>
              <span className="muted small">Previous month</span>
              <span>{fmtMoney(prev.amount, base)}</span>
            </div>
            <div className="between" style={{ padding: "5px 0" }}>
              <span className="muted small">Target</span>
              <span>{fmtMoney(stream.target_amount, base)}</span>
            </div>
            <div className="between" style={{ padding: "5px 0" }}>
              <span className="muted small">Remaining</span>
              <span>{fmtMoney(Math.max(0, stream.target_amount - month.amount), base)}</span>
            </div>
            <div className="divider" />
            <div className="between">
              <span className="muted small">Open (unpaid) invoices</span>
              <Badge tone="amber">{openTx.length}</Badge>
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <CardHead title="Stream transactions" sub="Latest 40 records" right={<Link href={`/transactions?stream=${stream.id}`} className="btn btn-sm">Open in transactions</Link>} />
        {txRows.length === 0 ? (
          <Empty title="No transactions in this stream" sub="Add revenue and select this stream." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Transaction</th>
                  <th>Client</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th className="num">Amount</th>
                  <th className="num">USD value</th>
                </tr>
              </thead>
              <tbody>
                {txRows.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <div className="cell-main">
                        <span className="cell-strong">{t.title}</span>
                        <span className="cell-sub mono">{t.code}</span>
                      </div>
                    </td>
                    <td className="muted">{t.client_name ?? "—"}</td>
                    <td className="muted small">{prettyDate(t.tx_date)}</td>
                    <td><Badge>{t.status}</Badge></td>
                    <td className="num">{fmtMoney(t.amount, t.currency)}</td>
                    <td className="num cell-strong">{fmtMoney(t.base_amount, "USD")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-16">
        <Note>
          Growth compares this month with the previous month using collected revenue. Unpaid invoices are excluded from all
          revenue figures until the payment is recorded.
        </Note>
      </div>
    </>
  );
}
