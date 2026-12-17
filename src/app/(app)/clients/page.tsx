import { getSession } from "@/lib/auth";
import { all, demoFlag, setting } from "@/lib/db";
import { COLLECTED, OUTSTANDING, dealsSummary } from "@/lib/analytics";
import { prettyDate, todayStr, addMonths } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { can, CLIENT_CATEGORIES, CLIENT_SOURCES, DEAL_STATUSES, CURRENCIES } from "@/lib/types";
import { PageHead, Card, CardHead, Kpi, Badge, Empty, Note, TextField, SelectField, Progress } from "@/components/ui";
import { Drawer } from "@/components/Drawer";
import { ConfirmAction, InlineButton } from "@/components/ConfirmAction";
import { Filters } from "@/components/Filters";
import { DonutChart } from "@/components/charts";
import { deleteClient, deleteDeal, saveClient, saveDeal, convertDeal } from "@/app/actions/finance";
import { streams, people, clients as clientRows } from "@/lib/lookups";

export const dynamic = "force-dynamic";

async function ClientForm({ client }: { client?: any }) {
  return (
    <div className="form-grid">
      {client && <input type="hidden" name="id" value={client.id} />}
      <TextField name="name" label="Client name" defaultValue={client?.name} required full />
      <TextField name="company" label="Company" defaultValue={client?.company} />
      <TextField name="email" label="Email" type="email" defaultValue={client?.email} />
      <TextField name="phone" label="Contact number" defaultValue={client?.phone} />
      <SelectField name="category" label="Client category" defaultValue={client?.category ?? ""} options={[{ value: "", label: "Select" }, ...CLIENT_CATEGORIES.map((c) => ({ value: c, label: c }))]} />
      <SelectField name="source" label="Acquisition source" defaultValue={client?.source ?? ""} options={[{ value: "", label: "Select" }, ...CLIENT_SOURCES.map((c) => ({ value: c, label: c }))]} />
      <SelectField name="salesperson_id" label="Assigned salesperson" defaultValue={client?.salesperson_id ?? ""} options={[{ value: "", label: "Unassigned" }, ...(await people()).map((p) => ({ value: p.id, label: p.name }))]} />
      <div className="field full">
        <label htmlFor="client-notes">Notes</label>
        <textarea className="textarea" id="client-notes" name="notes" defaultValue={client?.notes ?? ""} />
      </div>
    </div>
  );
}

async function DealForm({ deal, clients }: { deal?: any; clients: any[] }) {
  return (
    <div className="form-grid">
      {deal && <input type="hidden" name="id" value={deal.id} />}
      <TextField name="name" label="Deal name" defaultValue={deal?.name} required full />
      <SelectField name="client_id" label="Client" defaultValue={deal?.client_id ?? ""} options={[{ value: "", label: "Select client" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]} />
      <TextField name="value" label="Deal value" type="number" step="0.01" min="0" defaultValue={deal?.value} required />
      <SelectField name="currency" label="Currency" defaultValue={deal?.currency ?? "USD"} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
      <SelectField name="stream_id" label="Revenue category" defaultValue={deal?.stream_id ?? ""} options={[{ value: "", label: "Select stream" }, ...(await streams()).map((s) => ({ value: s.id, label: s.name }))]} />
      <TextField name="expected_close" label="Expected close date" type="date" defaultValue={deal?.expected_close ?? addMonths(todayStr(), 1)} />
      <SelectField name="salesperson_id" label="Assigned salesperson" defaultValue={deal?.salesperson_id ?? ""} options={[{ value: "", label: "Unassigned" }, ...(await people()).map((p) => ({ value: p.id, label: p.name }))]} />
      <SelectField name="status" label="Deal stage" defaultValue={deal?.status ?? "Lead"} options={DEAL_STATUSES.map((s) => ({ value: s, label: s }))} />
      <div className="field full">
        <label htmlFor="deal-notes">Notes</label>
        <textarea className="textarea" id="deal-notes" name="notes" defaultValue={deal?.notes ?? ""} />
      </div>
    </div>
  );
}

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSession();
  const sp = await searchParams;
  const base = await setting("base_currency", "USD");
  const tab = typeof sp.view === "string" ? sp.view : "clients";
  const q = typeof sp.q === "string" ? sp.q : "";
  const stage = typeof sp.stage === "string" ? sp.stage : "";

  let clientSql = `SELECT c.*, u.name AS owner,
      COALESCE((SELECT SUM(${COLLECTED}) FROM transactions t WHERE t.client_id = c.id),0) AS revenue,
      COALESCE((SELECT SUM(${OUTSTANDING}) FROM transactions t WHERE t.client_id = c.id),0) AS outstanding,
      (SELECT COUNT(*) FROM deals d WHERE d.client_id = c.id) AS deal_count
    FROM clients c LEFT JOIN users u ON u.id = c.salesperson_id WHERE c.demo = ?`;
  const clientParams: any[] = [await demoFlag()];
  if (q) {
    clientSql += " AND (lower(c.name) LIKE ? OR lower(COALESCE(c.company,'')) LIKE ? OR lower(COALESCE(c.email,'')) LIKE ?)";
    const like = `%${q.toLowerCase()}%`;
    clientParams.push(like, like, like);
  }
  clientSql += " ORDER BY revenue DESC, c.name";
  const clientsList = (await all<any>(clientSql, clientParams)).map((c) => ({
    ...c,
    revenue: Number(c.revenue),
    outstanding: Number(c.outstanding),
  }));

  let dealSql = `SELECT d.*, c.name AS client_name, u.name AS owner, s.name AS stream_name FROM deals d
    LEFT JOIN clients c ON c.id = d.client_id LEFT JOIN users u ON u.id = d.salesperson_id
    LEFT JOIN revenue_streams s ON s.id = d.stream_id WHERE d.demo = ?`;
  const dealParams: any[] = [await demoFlag()];
  if (q) {
    dealSql += " AND (lower(d.name) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ?)";
    const like = `%${q.toLowerCase()}%`;
    dealParams.push(like, like);
  }
  if (stage) {
    dealSql += " AND d.status = ?";
    dealParams.push(stage);
  }
  dealSql += " ORDER BY d.created_at DESC, d.id DESC LIMIT 200";
  const deals = await all<any>(dealSql, dealParams);

  const summary = await dealsSummary("2000-01-01", "2999-12-31");
  const totalClientRevenue = clientsList.reduce((s, c) => s + c.revenue, 0);
  const totalOutstanding = clientsList.reduce((s, c) => s + c.outstanding, 0);
  const canClients = can(user!.role, "manage:clients");
  const canDeals = can(user!.role, "manage:deals");
  const dealClientRows = await clientRows();

  const stageRows = DEAL_STATUSES.map((s, i) => ({
    label: s,
    count: deals.filter((d) => d.status === s).length,
    value: deals.filter((d) => d.status === s).reduce((a, d) => a + d.base_amount, 0),
    color: ["#94A3B8", "#38BDF8", "#FBBF24", "#A78BFA", "#22C55E", "#F87171"][i],
  }));

  const sources = CLIENT_SOURCES.map((src, i) => ({
    label: src,
    value: clientsList.filter((c) => c.source === src).length,
    color: ["#22C55E", "#C5A15B", "#38BDF8", "#A78BFA", "#F472B6", "#FB923C", "#94A3B8", "#4ADE80"][i],
  })).filter((s) => s.value > 0);

  return (
    <>
      <PageHead
        eyebrow="Client and deal management"
        title="Clients and pipeline"
        sub={`${clientsList.length} clients · ${deals.length} deals · ${fmtMoney(summary.pipelineValue, base)} in the open pipeline`}
        actions={
          <>
            {canDeals && (
              <Drawer label="New deal" title="Create deal" action={saveDeal} submitLabel="Create deal" variant="default">
                <DealForm clients={dealClientRows} />
              </Drawer>
            )}
            {canClients && (
              <Drawer label="New client" title="Add client" action={saveClient} submitLabel="Add client">
                <ClientForm />
              </Drawer>
            )}
          </>
        }
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Client revenue" value={fmtMoney(totalClientRevenue, base)} icon="revenue" foot={<span>all collected payments</span>} />
        <Kpi label="Outstanding" value={fmtMoney(totalOutstanding, base)} icon="clock" foot={<span>unpaid client invoices</span>} accent="#FBBF24" />
        <Kpi label="Pipeline value" value={fmtMoney(summary.pipelineValue, base)} icon="clients" foot={<span>{summary.openDeals} open deals</span>} accent="#38BDF8" />
        <Kpi label="Conversion rate" value={`${summary.conversion.toFixed(1)}%`} icon="target" foot={<span>{fmtMoney(summary.won, base, { compact: true })} won</span>} accent="#22C55E" />
      </div>

      <div className="btn-row mb-16" style={{ justifyContent: "space-between" }}>
        <div className="tabs">
          <a href="/clients?view=clients" className={`tab ${tab === "clients" ? "active" : ""}`}>Clients</a>
          <a href="/clients?view=deals" className={`tab ${tab === "deals" ? "active" : ""}`}>Deal pipeline</a>
        </div>
        <div className="small muted">Only received payments count as collected revenue</div>
      </div>

      {tab === "clients" ? (
        <div className="grid" style={{ gridTemplateColumns: "1fr 320px" }}>
          <Card>
            <div className="card-body">
              <Filters items={[{ name: "q", label: "Search clients", type: "text", placeholder: "Name, company or email…" }]} />
            </div>
            {clientsList.length === 0 ? (
              <Empty title="No clients yet" sub="Add a client to start tracking revenue and deals." />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Category</th>
                      <th>Source</th>
                      <th>Owner</th>
                      <th className="num">Deals</th>
                      <th className="num">Revenue</th>
                      <th className="num">Outstanding</th>
                      <th className="right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientsList.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <div className="cell-main">
                            <span className="cell-strong">{c.name}</span>
                            <span className="cell-sub">{c.email ?? c.phone ?? "No contact"}</span>
                          </div>
                        </td>
                        <td className="muted">{c.category ?? "—"}</td>
                        <td className="muted">{c.source ?? "—"}</td>
                        <td className="muted">{c.owner ?? "—"}</td>
                        <td className="num">{c.deal_count}</td>
                        <td className="num cell-strong">{fmtMoney(c.revenue, base)}</td>
                        <td className="num" style={{ color: c.outstanding > 0 ? "#fcd34d" : undefined }}>{fmtMoney(c.outstanding, base)}</td>
                        <td>
                          <div className="btn-row" style={{ justifyContent: "flex-end", gap: 4 }}>
                            {canClients && (
                              <>
                                <Drawer label="Edit" icon="edit" title={`Edit ${c.name}`} action={saveClient} submitLabel="Save client" triggerClassName="icon-btn" hideTriggerLabel>
                                  <ClientForm client={c} />
                                </Drawer>
                                <ConfirmAction action={deleteClient} id={c.id} title={`Remove ${c.name}?`} message="Clients with revenue history cannot be deleted." />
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
          <div className="stack">
            <Card>
              <CardHead title="Acquisition sources" sub="Clients added" />
              <div className="card-body">
                <DonutChart data={sources} centerLabel="Clients" centerValue={String(clientsList.length)} size={150} thickness={18} />
              </div>
            </Card>
            <Card>
              <CardHead title="Top clients" sub="By revenue" />
              <div className="card-body">
                {clientsList.slice(0, 6).map((c) => (
                  <div key={c.id} style={{ marginBottom: 10 }}>
                    <div className="between" style={{ marginBottom: 4 }}>
                      <span className="small truncate" style={{ maxWidth: 190 }}>{c.name}</span>
                      <span className="small tnum">{fmtMoney(c.revenue, base, { compact: true })}</span>
                    </div>
                    <Progress value={totalClientRevenue ? (c.revenue / totalClientRevenue) * 100 : 0} />
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      ) : (
        <div className="stack">
          <Card>
            <CardHead title="Pipeline by stage" sub="Value in each stage" />
            <div className="card-body">
              <div className="grid cols-3" style={{ gridTemplateColumns: "repeat(6, minmax(0,1fr))" }}>
                {stageRows.map((s) => (
                  <div key={s.label} style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--line)", borderRadius: 11, padding: "10px 12px" }}>
                    <div className="small muted truncate">{s.label}</div>
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 3 }} className="tnum">{fmtMoney(s.value, base, { compact: true })}</div>
                    <div className="small muted">{s.count} deals</div>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          <Card>
            <div className="card-body">
              <Filters
                items={[
                  { name: "q", label: "Search deals", type: "text", placeholder: "Deal or client…" },
                  { name: "stage", label: "Stage", options: [{ value: "", label: "All stages" }, ...DEAL_STATUSES.map((s) => ({ value: s, label: s }))] },
                ]}
              />
            </div>
            {deals.length === 0 ? (
              <Empty title="No deals match" sub="Add a deal or clear the filters." />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Deal</th>
                      <th>Client</th>
                      <th>Stage</th>
                      <th>Owner</th>
                      <th>Expected close</th>
                      <th className="num">Value</th>
                      <th className="right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deals.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <div className="cell-main">
                            <span className="cell-strong">{d.name}</span>
                            <span className="cell-sub">{d.stream_name ?? "No category"}</span>
                          </div>
                        </td>
                        <td className="muted">{d.client_name ?? "—"}</td>
                        <td><Badge>{d.status}</Badge></td>
                        <td className="muted">{d.owner ?? "—"}</td>
                        <td className="muted small">{prettyDate(d.expected_close)}</td>
                        <td className="num cell-strong">{fmtMoney(d.value, d.currency)}</td>
                        <td>
                          <div className="btn-row" style={{ justifyContent: "flex-end", gap: 4 }}>
                            {canDeals && d.status !== "Won" && d.status !== "Lost" && can(user!.role, "manage:revenue") && (
                              <InlineButton action={convertDeal} payload={{ id: d.id }} label="Convert" icon="arrowRight" variant="ghost" />
                            )}
                            {canDeals && (
                              <>
                                <Drawer label="Edit" icon="edit" title={`Edit ${d.name}`} action={saveDeal} submitLabel="Save deal" triggerClassName="icon-btn" hideTriggerLabel>
                                  <DealForm deal={d} clients={dealClientRows} />
                                </Drawer>
                                <ConfirmAction action={deleteDeal} id={d.id} title={`Delete ${d.name}?`} message="This deal is removed from the pipeline. Revenue records are not affected." />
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
          <Note>
            Winning a deal does not create revenue. Use Convert to create a pending revenue transaction, then record the payment
            when the money arrives. Only then does it count as collected revenue.
          </Note>
        </div>
      )}
    </>
  );
}
