import { getSession } from "@/lib/auth";
import { setting } from "@/lib/db";
import { monthlyValue, subscriptionStats } from "@/lib/analytics";
import { addMonths, monthKey, prettyDate, todayStr, lastNMonthKeys, daysBetween } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { can, CURRENCIES, SUB_STATUSES } from "@/lib/types";
import { PageHead, Card, CardHead, Kpi, Badge, Empty, Note, TextField, SelectField } from "@/components/ui";
import { Drawer } from "@/components/Drawer";
import { ConfirmAction, InlineButton } from "@/components/ConfirmAction";
import { Filters } from "@/components/Filters";
import { BarChart, DonutChart } from "@/components/charts";
import { Icon } from "@/components/icons";
import {
  deleteSubscription,
  renewSubscription,
  runSubscriptionBilling,
  savePlan,
  saveSubscription,
  setSubscriptionStatus,
} from "@/app/actions/finance";
import { plans } from "@/lib/lookups";

export const dynamic = "force-dynamic";

function SubForm({ sub, planList }: { sub?: any; planList: any[] }) {
  return (
    <div className="form-grid">
      {sub && <input type="hidden" name="id" value={sub.id} />}
      <TextField name="customer_name" label="Customer name" defaultValue={sub?.customer_name} required full />
      <TextField name="email" label="Email" type="email" defaultValue={sub?.email} />
      <SelectField name="plan_id" label="Membership plan" defaultValue={sub?.plan_id ?? planList[0]?.id ?? ""} options={planList.map((p) => ({ value: p.id, label: `${p.name} — ${fmtMoney(p.amount, p.currency)}/${p.interval}` }))} />
      <TextField name="amount" label="Monthly value" type="number" step="0.01" min="0" defaultValue={sub?.amount ?? planList[0]?.amount} required />
      <SelectField name="currency" label="Currency" defaultValue={sub?.currency ?? "USD"} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
      <SelectField name="interval" label="Billing interval" defaultValue={sub?.interval ?? "monthly"} options={[{ value: "monthly", label: "Monthly" }, { value: "quarterly", label: "Quarterly" }, { value: "annual", label: "Annual" }]} />
      <TextField name="start_date" label="Start date" type="date" defaultValue={sub?.start_date ?? todayStr()} />
      <TextField name="renewal_date" label="Renewal date" type="date" defaultValue={sub?.renewal_date ?? addMonths(todayStr(), 1)} />
      <SelectField name="status" label="Status" defaultValue={sub?.status ?? "Active"} options={SUB_STATUSES.map((s) => ({ value: s, label: s }))} />
      <SelectField name="payment_status" label="Payment status" defaultValue={sub?.payment_status ?? "Paid"} options={[{ value: "Paid", label: "Paid" }, { value: "Pending", label: "Pending" }, { value: "Failed", label: "Failed" }]} />
      <div className="field full">
        <label htmlFor="sub-notes">Notes</label>
        <textarea className="textarea" id="sub-notes" name="notes" defaultValue={sub?.notes ?? ""} />
      </div>
    </div>
  );
}

function PlanForm({ plan }: { plan?: any }) {
  return (
    <div className="form-grid">
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <TextField name="name" label="Plan name" defaultValue={plan?.name} required full />
      <TextField name="amount" label="Price" type="number" step="0.01" min="0" defaultValue={plan?.amount} required />
      <SelectField name="currency" label="Currency" defaultValue={plan?.currency ?? "USD"} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
      <SelectField name="interval" label="Billing interval" defaultValue={plan?.interval ?? "monthly"} options={[{ value: "monthly", label: "Monthly" }, { value: "quarterly", label: "Quarterly" }, { value: "annual", label: "Annual" }]} />
      <div className="field full">
        <label htmlFor="plan-desc">Description</label>
        <textarea className="textarea" id="plan-desc" name="description" defaultValue={plan?.description ?? ""} />
      </div>
    </div>
  );
}

export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSession();
  const sp = await searchParams;
  const base = await setting("base_currency", "USD");
  const q = typeof sp.q === "string" ? sp.q : "";
  const statusFilter = typeof sp.status === "string" ? sp.status : "";
  const planFilter = typeof sp.plan === "string" ? sp.plan : "";

  const stats = await subscriptionStats();
  const planList = await plans();

  let subs = stats.rows;
  if (q) {
    const needle = q.toLowerCase();
    subs = subs.filter((s) => s.customer_name.toLowerCase().includes(needle) || (s.email ?? "").toLowerCase().includes(needle));
  }
  if (statusFilter) subs = subs.filter((s) => s.status === statusFilter);
  if (planFilter) subs = subs.filter((s) => String(s.plan_id) === planFilter);

  const canManage = can(user!.role, "manage:subscriptions");
  const totalSubs = subs.length;
  const perPage = 50;
  const pageCount = Math.max(1, Math.ceil(totalSubs / perPage));
  const page = Math.min(pageCount, Math.max(1, Number(typeof sp.page === "string" ? sp.page : 1)));
  const pageSubs = subs.slice((page - 1) * perPage, page * perPage);
  const buildHref = (n: number) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (statusFilter) p.set("status", statusFilter);
    if (planFilter) p.set("plan", planFilter);
    p.set("page", String(n));
    return `/subscriptions?${p.toString()}`;
  };
  const keys = lastNMonthKeys(9);
  const growth = keys.map((k) => ({
    label: new Date(`${k}-02`).toLocaleDateString("en-US", { month: "short" }),
    value: stats.rows.filter((r) => monthKey(r.start_date) === k).length,
    color: "#22C55E",
  }));
  const churnSeries = keys.map((k) => ({
    label: new Date(`${k}-02`).toLocaleDateString("en-US", { month: "short" }),
    value: stats.cancelled.filter((r) => r.cancelled_at && monthKey(r.cancelled_at) === k).length,
    color: "#F87171",
  }));

  const planMix = planList.map((p, i) => ({
    label: p.name,
    value: stats.active.filter((s) => s.plan_id === p.id).reduce((a, s) => a + monthlyValue(s), 0),
    color: ["#22C55E", "#C5A15B", "#38BDF8", "#A78BFA", "#F472B6"][i % 5],
  }));

  const renewals = stats.rows
    .filter((r) => r.status === "Active" && r.renewal_date)
    .sort((a, b) => (a.renewal_date < b.renewal_date ? -1 : 1))
    .slice(0, 6);

  return (
    <>
      <PageHead
        eyebrow="Coeso Plus"
        title="Subscription analytics"
        sub={`${stats.activeCount} active subscribers · MRR ${fmtMoney(stats.mrr, base)} · ARR ${fmtMoney(stats.arr, base)}`}
        actions={
          <>
            <Drawer label="Plans" icon="settings" title="Membership plans" action={savePlan} submitLabel="Add plan">
              <PlanForm />
            </Drawer>
            {canManage && <InlineButton action={runSubscriptionBilling} payload={{}} label="Run billing" icon="card" variant="primary" />}
            {canManage && (
              <Drawer label="New subscriber" title="Add subscriber" action={saveSubscription} submitLabel="Add subscriber">
                <SubForm planList={planList} />
              </Drawer>
            )}
          </>
        }
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Active subscribers" value={String(stats.activeCount)} icon="subscriptions" foot={<span>{stats.newThisMonth} joined this month</span>} />
        <Kpi label="MRR" value={fmtMoney(stats.mrr, base)} icon="revenue" foot={<span>from active subscriptions only</span>} accent="#22C55E" />
        <Kpi label="ARPU" value={fmtMoney(stats.arpu, base)} icon="users" foot={<span>average per active subscriber</span>} accent="#C5A15B" />
        <Kpi label="Monthly churn" value={`${stats.churn.toFixed(1)}%`} icon="warning" foot={<span>{stats.cancelledThisMonth} cancelled this month</span>} accent="#F87171" />
      </div>

      <div className="grid cols-3 mb-16" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
        <Card>
          <CardHead title="New subscribers" sub="Last 9 months" />
          <div className="card-body">
            <BarChart data={growth} height={150} />
          </div>
        </Card>
        <Card>
          <CardHead title="Cancellations" sub="Last 9 months" />
          <div className="card-body">
            <BarChart data={churnSeries} height={150} color="#F87171" />
          </div>
        </Card>
        <Card>
          <CardHead title="MRR by plan" sub="Active subscriptions" />
          <div className="card-body">
            <DonutChart data={planMix} currency={base} size={140} thickness={16} centerLabel="MRR" />
          </div>
        </Card>
      </div>

      <div className="grid cols-3 mb-16" style={{ gridTemplateColumns: "1fr 1fr 320px" }}>
        <Card>
          <CardHead title="Plans" sub="Editable by the owner and finance" />
          <div className="card-body">
            {planList.map((p) => {
              const count = stats.active.filter((s) => s.plan_id === p.id).length;
              return (
                <div className="list-row" key={p.id}>
                  <span className="kpi-icon" style={{ background: "var(--gold-soft)", color: "var(--gold)" }}>
                    <Icon name="subscriptions" size={13} />
                  </span>
                  <div className="grow">
                    <div className="small cell-strong">{p.name}</div>
                    <div className="small muted">{count} active · {p.interval}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div className="small cell-strong">{fmtMoney(p.amount, p.currency)}</div>
                    <div className="small muted">per {p.interval === "annual" ? "year" : p.interval === "quarterly" ? "quarter" : "month"}</div>
                  </div>
                  {canManage && (
                    <Drawer label="Edit" icon="edit" title={`Edit ${p.name}`} action={savePlan} submitLabel="Save plan" triggerClassName="icon-btn" hideTriggerLabel>
                      <PlanForm plan={p} />
                    </Drawer>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        <Card>
          <CardHead title="Upcoming renewals" sub="Next due dates" />
          <div className="card-body">
            {renewals.length === 0 && <Empty title="No renewals scheduled" />}
            {renewals.map((r) => (
              <div className="list-row" key={r.id}>
                <div className="grow">
                  <div className="small cell-strong truncate">{r.customer_name}</div>
                  <div className="small muted">{r.plan_name ?? "Plan removed"} · {fmtMoney(r.amount, r.currency)}</div>
                </div>
                <div className="right">
                  <div className="small">{prettyDate(r.renewal_date)}</div>
                  <div className="small muted">{daysBetween(todayStr(), r.renewal_date)} days</div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHead title="Needs attention" sub="Failed or overdue payments" />
          <div className="card-body">
            {stats.pastDue.length === 0 ? (
              <Empty title="All payments are current" />
            ) : (
              <>
                <div className="between mb-16">
                  <span className="muted small">Subscriptions past due</span>
                  <Badge tone="red">{stats.pastDue.length}</Badge>
                </div>
                {stats.pastDue.slice(0, 5).map((s) => (
                  <div className="list-row" key={s.id}>
                    <div className="grow">
                      <div className="small cell-strong truncate">{s.customer_name}</div>
                      <div className="small muted">{fmtMoney(s.amount, s.currency)} · {prettyDate(s.renewal_date)}</div>
                    </div>
                    {canManage && <InlineButton action={setSubscriptionStatus} payload={{ id: s.id, status: "Active" }} label="Resolve" icon="check" variant="ghost" />}
                  </div>
                ))}
              </>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <div className="card-body">
          <Filters
            items={[
              { name: "q", label: "Search subscribers", type: "text", placeholder: "Name or email…" },
              { name: "status", label: "Status", options: [{ value: "", label: "All statuses" }, ...SUB_STATUSES.map((s) => ({ value: s, label: s }))] },
              { name: "plan", label: "Plan", options: [{ value: "", label: "All plans" }, ...planList.map((p) => ({ value: String(p.id), label: p.name }))] },
            ]}
          />
        </div>
        <CardHead
          title={`${subs.length} subscription${subs.length === 1 ? "" : "s"}`}
          sub={`${totalSubs} records · page ${page} of ${pageCount} · cancelled subscriptions never count in MRR`}
          right={<a className="btn btn-sm" href="/api/export?type=subscriptions"><Icon name="download" size={13} /> Export</a>}
        />
        {subs.length === 0 ? (
          <Empty title="No subscriptions match" sub="Adjust the filters or add a subscriber." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Plan</th>
                  <th>Start</th>
                  <th>Renewal</th>
                  <th>Status</th>
                  <th className="num">Value</th>
                  <th className="num">MRR</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageSubs.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="cell-main">
                        <span className="cell-strong">{s.customer_name}</span>
                        <span className="cell-sub">{s.email ?? "—"}</span>
                      </div>
                    </td>
                    <td className="muted">{s.plan_name ?? "—"}</td>
                    <td className="muted small">{prettyDate(s.start_date)}</td>
                    <td className="muted small">{prettyDate(s.renewal_date)}</td>
                    <td>
                      <Badge>{s.status}</Badge>
                    </td>
                    <td className="num">{fmtMoney(s.amount, s.currency)}<div className="small muted">{s.interval}</div></td>
                    <td className="num cell-strong">{s.status === "Active" ? fmtMoney(monthlyValue(s), base) : <span className="muted">—</span>}</td>
                    <td>
                      <div className="btn-row" style={{ justifyContent: "flex-end", gap: 4 }}>
                        {canManage && (
                          <>
                            {s.status === "Active" ? (
                              <ConfirmAction
                                action={setSubscriptionStatus}
                                id={s.id}
                                extra={{ status: "Cancelled" }}
                                label="Cancel"
                                icon={null}
                                compact={false}
                                triggerClassName="btn btn-sm btn-ghost"
                                title={`Cancel ${s.customer_name}'s subscription?`}
                                message={`This removes ${fmtMoney(monthlyValue(s), base)} per month from MRR. The record stays in history and can be reactivated later.`}
                                confirmLabel="Cancel subscription"
                              />
                            ) : (
                              <InlineButton action={setSubscriptionStatus} payload={{ id: s.id, status: "Active" }} label="Reactivate" variant="ghost" />
                            )}
                            <InlineButton action={renewSubscription} payload={{ id: s.id }} label="Renew" icon="clock" variant="ghost" />
                            <Drawer label="Edit" icon="edit" title={`Edit ${s.customer_name}`} action={saveSubscription} submitLabel="Save subscription" triggerClassName="icon-btn" hideTriggerLabel>
                              <SubForm sub={s} planList={planList} />
                            </Drawer>
                            <ConfirmAction action={deleteSubscription} id={s.id} title={`Delete subscription for ${s.customer_name}?`} message="This removes the record and reduces MRR. Cancelling keeps the history." />
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pageCount > 1 && (
              <div className="between" style={{ padding: "12px 16px", borderTop: "1px solid var(--line)" }}>
                <span className="small muted">Showing {(page - 1) * perPage + 1}–{Math.min(totalSubs, page * perPage)} of {totalSubs}</span>
                <div className="btn-row">
                  <a href={buildHref(Math.max(1, page - 1))} className="btn btn-sm">Previous</a>
                  <span className="small muted">Page {page} / {pageCount}</span>
                  <a href={buildHref(Math.min(pageCount, page + 1))} className="btn btn-sm">Next</a>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      <div className="mt-16">
        <Note>
          MRR = monthly value of active subscriptions. Annual and quarterly plans are divided by 12 and 4. Cancelled
          subscriptions keep their history but add nothing to MRR. Run billing creates a pending revenue transaction for
          each active subscription whose renewal date has arrived, then moves the renewal date to the next period. Past-due
          payments raise one alert per subscription each day.
        </Note>
      </div>
    </>
  );
}
