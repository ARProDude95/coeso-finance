import { all, demoFlag, setting } from "@/lib/db";
import { prettyDateTime } from "@/lib/dates";
import { PageHead, Card, CardHead, Badge, Empty, Note, SelectField } from "@/components/ui";
import { ActionForm } from "@/components/Drawer";
import { InlineButton } from "@/components/ConfirmAction";
import { Icon } from "@/components/icons";
import { deleteNotification, generateAlerts, markAllNotificationsRead, markNotificationRead, saveSettings } from "@/app/actions/finance";
import { can } from "@/lib/types";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = {
  revenue_milestone: "Revenue milestone",
  target_achieved: "Target achieved",
  target_at_risk: "Target at risk",
  payment_received: "Payment received",
  payment_overdue: "Payment overdue",
  new_subscription: "New subscription",
  subscription_cancelled: "Subscription cancelled",
  expense_limit: "Expense limit",
  deal_won: "Deal won",
  salesperson_target: "Salesperson target",
};

const LEVEL_TONE: Record<string, string> = { success: "green", warn: "amber", danger: "red", info: "blue" };

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSession();
  const sp = await searchParams;
  const filter = typeof sp.filter === "string" ? sp.filter : "all";
  const rows = await all<any>(
    `SELECT * FROM notifications WHERE demo = ? ${filter === "unread" ? "AND read_at IS NULL" : ""} ORDER BY created_at DESC, id DESC LIMIT 200`,
    [await demoFlag()]
  );
  const unread = (await all<any>("SELECT COUNT(*) AS c FROM notifications WHERE demo = ? AND read_at IS NULL", [await demoFlag()]))[0];
  const canManage = can(user!.role, "manage:settings");

  return (
    <>
      <PageHead
        eyebrow="Notifications"
        title="Notification centre"
        sub={`${unread?.c ?? 0} unread · alerts are generated from your own records`}
        actions={
          <>
            {canManage && (
              <InlineButton action={generateAlerts} payload={{}} label="Refresh alerts" icon="sparkles" variant="default" />
            )}
            <InlineButton action={markAllNotificationsRead} payload={{}} label="Mark all read" icon="check" variant="primary" />
          </>
        }
      />

      <div className="grid" style={{ gridTemplateColumns: "1fr 340px" }}>
        <div className="stack">
          <div className="btn-row">
            <a href="/notifications?filter=all" className={`chip-link ${filter === "all" ? "active" : ""}`}>All</a>
            <a href="/notifications?filter=unread" className={`chip-link ${filter === "unread" ? "active" : ""}`}>Unread</a>
          </div>
          <Card>
            {rows.length === 0 ? (
              <Empty title="No notifications" sub="Alerts about payments, targets, subscriptions and deals appear here." />
            ) : (
              <div>
                {rows.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      display: "flex",
                      gap: 12,
                      padding: "13px 18px",
                      borderBottom: "1px solid var(--line)",
                      background: n.read_at ? "transparent" : "rgba(34,197,94,0.035)",
                    }}
                  >
                    <span
                      className="kpi-icon"
                      style={{
                        background: n.level === "danger" ? "var(--danger-soft)" : n.level === "warn" ? "var(--warn-soft)" : n.level === "success" ? "var(--accent-soft)" : "var(--info-soft)",
                        color: n.level === "danger" ? "#fca5a5" : n.level === "warn" ? "#fcd34d" : n.level === "success" ? "#4ade80" : "#93c5fd",
                      }}
                    >
                      <Icon name={n.type === "payment_received" ? "card" : n.type.includes("target") ? "target" : n.type.includes("subscription") ? "subscriptions" : n.type === "deal_won" ? "clients" : "bell"} size={13} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="between" style={{ alignItems: "flex-start" }}>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: n.read_at ? 500 : 650 }}>{n.title}</div>
                          <div className="small muted" style={{ marginTop: 2 }}>{n.message}</div>
                        </div>
                        <div className="btn-row" style={{ gap: 4, flexShrink: 0 }}>
                          {!n.read_at && <InlineButton action={markNotificationRead} payload={{ id: n.id }} label="Read" icon="check" variant="ghost" />}
                          <InlineButton action={deleteNotification} payload={{ id: n.id }} label="Delete" icon="trash" variant="ghost" />
                        </div>
                      </div>
                      <div className="mt-8" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <Badge tone={LEVEL_TONE[n.level] ?? "grey"}>{TYPE_LABEL[n.type] ?? n.type}</Badge>
                        <span className="small muted">{prettyDateTime(n.created_at)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <Card>
          <CardHead title="Preferences" sub="Which alerts this workspace raises" />
          <div className="card-body">
            <ActionForm action={saveSettings} submitLabel="Save preferences" small>
              <input type="hidden" name="__keys" value="notify_milestones,notify_targets,notify_payments,notify_subscriptions,notify_expenses,notify_deals,notify_email" />
              <div className="stack">
                <SelectField name="notify_milestones" label="Revenue milestones" defaultValue={await setting("notify_milestones", "1")} options={[{ value: "1", label: "On" }, { value: "0", label: "Off" }]} />
                <SelectField name="notify_targets" label="Goal and target alerts" defaultValue={await setting("notify_targets", "1")} options={[{ value: "1", label: "On" }, { value: "0", label: "Off" }]} />
                <SelectField name="notify_payments" label="Payments received and overdue" defaultValue={await setting("notify_payments", "1")} options={[{ value: "1", label: "On" }, { value: "0", label: "Off" }]} />
                <SelectField name="notify_subscriptions" label="Subscriptions" defaultValue={await setting("notify_subscriptions", "1")} options={[{ value: "1", label: "On" }, { value: "0", label: "Off" }]} />
                <SelectField name="notify_expenses" label="Expense limit alerts" defaultValue={await setting("notify_expenses", "1")} options={[{ value: "1", label: "On" }, { value: "0", label: "Off" }]} />
                <SelectField name="notify_deals" label="Deal notifications" defaultValue={await setting("notify_deals", "1")} options={[{ value: "1", label: "On" }, { value: "0", label: "Off" }]} />
                <SelectField name="notify_email" label="Email digests" defaultValue={await setting("notify_email", "0")} options={[{ value: "0", label: "Off" }, { value: "1", label: "On (requires mail setup)" }]} />
              </div>
            </ActionForm>
            <div className="divider" />
            <Note>
              In-app alerts work now. Email delivery needs an email service connected; until then email digests stay off even
              when switched on.
            </Note>
          </div>
        </Card>
      </div>
    </>
  );
}
