import Link from "next/link";
import { getSession } from "@/lib/auth";
import { all, demoFlag, setting } from "@/lib/db";
import { collectedRevenue } from "@/lib/analytics";
import { monthKey, monthStart, todayStr, addMonths, parseDay } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { can } from "@/lib/types";
import { PageHead, Card, CardHead, Kpi, Empty, Progress, Note, TextField } from "@/components/ui";
import { Drawer } from "@/components/Drawer";
import { ConfirmAction, InlineButton } from "@/components/ConfirmAction";
import { Icon } from "@/components/icons";
import { deleteStream, saveStream, toggleStreamArchive } from "@/app/actions/finance";

export const dynamic = "force-dynamic";

function StreamForm({ stream }: { stream?: any }) {
  return (
    <div className="form-grid">
      {stream && <input type="hidden" name="id" value={stream.id} />}
      <TextField name="name" label="Stream name" defaultValue={stream?.name} required full />
      <TextField name="target_amount" label="Revenue target" type="number" step="100" min="0" defaultValue={stream?.target_amount ?? 0} />
      <TextField name="color" label="Colour" type="color" defaultValue={stream?.color ?? "#22C55E"} />
      <div className="field full">
        <label htmlFor="stream-desc">Description</label>
        <textarea className="textarea" id="stream-desc" name="description" defaultValue={stream?.description ?? ""} />
      </div>
    </div>
  );
}

export default async function StreamsPage() {
  const user = await getSession();
  const base = await setting("base_currency", "USD");
  const rows = await all<any>("SELECT * FROM revenue_streams WHERE demo = ? OR demo = 0 ORDER BY archived, name", [await demoFlag()]);
  const unique = Array.from(new Map(rows.map((r) => [r.name, r])).values());

  const thisMonthKey = monthKey(todayStr());
  const prevStart = monthStart(addMonths(monthStart(todayStr()), -1));
  const prevEnd = new Date(parseDay(monthStart(todayStr())).getTime() - 86400000).toISOString().slice(0, 10);
  const totalAll = (await collectedRevenue("2000-01-01", "2999-12-31")).amount;
  const totalMonth = (await collectedRevenue(monthStart(todayStr()), todayStr())).amount;

  const data = [];
  for (const s of unique) {
    const lifetime = await collectedRevenue("2000-01-01", "2999-12-31", { streamId: s.id });
    const month = await collectedRevenue(monthStart(todayStr()), todayStr(), { streamId: s.id });
    const prev = await collectedRevenue(prevStart, prevEnd, { streamId: s.id });
    data.push({
      ...s,
      lifetime: lifetime.amount,
      txCount: lifetime.count,
      month: month.amount,
      prev: prev.amount,
      growth: prev.amount > 0 ? ((month.amount - prev.amount) / prev.amount) * 100 : month.amount > 0 ? 100 : 0,
      avg: lifetime.count ? lifetime.amount / lifetime.count : 0,
      targetPct: s.target_amount > 0 ? (month.amount / s.target_amount) * 100 : null,
    });
  }

  const canManage = can(user!.role, "manage:streams");
  const active = data.filter((d) => !d.archived);

  return (
    <>
      <PageHead
        eyebrow="Revenue streams"
        title="Revenue stream performance"
        sub="Every stream has its own analytics, target and contribution to collected revenue."
        actions={
          canManage ? (
            <Drawer label="New stream" title="Create revenue stream" action={saveStream} submitLabel="Create stream">
              <StreamForm />
            </Drawer>
          ) : undefined
        }
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Active streams" value={String(active.length)} icon="streams" foot={<span>{data.length - active.length} archived</span>} />
        <Kpi label="Lifetime revenue" value={fmtMoney(data.reduce((s, d) => s + d.lifetime, 0), base)} icon="revenue" foot={<span>all collected payments</span>} />
        <Kpi label="This month" value={fmtMoney(totalMonth, base)} icon="calendar" foot={<span>{thisMonthKey}</span>} accent="#22C55E" />
        <Kpi label="Best performer" value={data.slice().sort((a, b) => b.month - a.month)[0]?.name ?? "—"} icon="sales" foot={<span>{fmtMoney(data.slice().sort((a, b) => b.month - a.month)[0]?.month ?? 0, base)} this month</span>} accent="#C5A15B" />
      </div>

      <div className="grid cols-3">
        {active.map((s) => (
          <Card key={s.id}>
            <div className="card-pad">
              <div className="between">
                <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                  <span className="kpi-icon" style={{ background: `${s.color}22`, color: s.color }}>
                    <Icon name="streams" size={14} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="cell-strong truncate" style={{ fontSize: 13 }}>{s.name}</div>
                    <div className="small muted">{s.txCount} transactions</div>
                  </div>
                </div>
                <span className={`trend ${s.growth > 0 ? "up" : s.growth < 0 ? "down" : "flat"}`}>
                  {s.growth > 0 ? "▲" : s.growth < 0 ? "▼" : "•"} {Math.abs(s.growth).toFixed(1)}%
                </span>
              </div>

              <div className="mt-16" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <div className="small muted">Lifetime</div>
                  <div style={{ fontSize: 15, fontWeight: 600 }} className="tnum">{fmtMoney(s.lifetime, base, { compact: true })}</div>
                </div>
                <div>
                  <div className="small muted">This month</div>
                  <div style={{ fontSize: 15, fontWeight: 600 }} className="tnum">{fmtMoney(s.month, base, { compact: true })}</div>
                </div>
              </div>

              <div className="mt-16">
                <div className="between" style={{ marginBottom: 5 }}>
                  <span className="small muted">Share of revenue</span>
                  <span className="small">{totalAll ? ((s.lifetime / totalAll) * 100).toFixed(1) : "0.0"}%</span>
                </div>
                <Progress value={totalAll ? (s.lifetime / totalAll) * 100 : 0} />
              </div>

              <div className="mt-16">
                <div className="between" style={{ marginBottom: 5 }}>
                  <span className="small muted">Monthly target</span>
                  <span className="small">{s.targetPct === null ? "No target" : `${s.targetPct.toFixed(0)}%`}</span>
                </div>
                <Progress value={s.targetPct ?? 0} gold />
                <div className="small muted" style={{ marginTop: 4 }}>
                  {fmtMoney(s.month, base)} of {fmtMoney(s.target_amount, base)} · avg {fmtMoney(s.avg, base)}
                </div>
              </div>

              <div className="between mt-16">
                <Link href={`/streams/${s.id}`} className="btn btn-sm btn-ghost">
                  Open analytics <Icon name="arrowRight" size={12} />
                </Link>
                {canManage && (
                  <div className="btn-row" style={{ gap: 4 }}>
                    <Drawer label="Edit" icon="edit" title={`Edit ${s.name}`} action={saveStream} submitLabel="Save stream" triggerClassName="icon-btn" hideTriggerLabel>
                      <StreamForm stream={s} />
                    </Drawer>
                    <InlineButton action={toggleStreamArchive} payload={{ id: s.id }} label="Archive" icon="box" />
                    <ConfirmAction
                      action={deleteStream}
                      id={s.id}
                      title={`Delete ${s.name}?`}
                      message="Streams with transactions cannot be deleted; archive them instead to keep history."
                    />
                  </div>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>

      {active.length === 0 && (
        <Card>
          <Empty title="No revenue streams" sub="Create a stream to categorise your revenue." />
        </Card>
      )}

      {data.filter((d) => d.archived).length > 0 && (
        <Card className="mt-16">
          <CardHead title="Archived streams" sub="Kept for historical reporting" />
          <div className="card-body">
            {data
              .filter((d) => d.archived)
              .map((s) => (
                <div className="list-row" key={s.id}>
                  <span className="grow small cell-strong">{s.name}</span>
                  <span className="small muted tnum">{fmtMoney(s.lifetime, base)} lifetime</span>
                  {canManage && <InlineButton action={toggleStreamArchive} payload={{ id: s.id }} label="Restore" variant="ghost" />}
                </div>
              ))}
          </div>
        </Card>
      )}

      <div className="mt-16">
        <Note>
          Contribution percentages use collected revenue from all time. Monthly targets reset each calendar month but the stream
          keeps its full history.
        </Note>
      </div>
    </>
  );
}
