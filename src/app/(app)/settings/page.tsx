import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { all, setting } from "@/lib/db";
import { prettyDate, todayStr } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { can, CURRENCIES } from "@/lib/types";
import { PageHead, Card, CardHead, Badge, Note, TextField, SelectField } from "@/components/ui";
import { ActionForm, Drawer } from "@/components/Drawer";
import { ConfirmAction, InlineButton } from "@/components/ConfirmAction";
import { Icon } from "@/components/icons";
import {
  addExchangeRate,
  clearDemoData,
  deleteCategory,
  saveCategory,
  saveSettings,
  restoreBackup,
  setDemoMode,
} from "@/app/actions/finance";
import { changeOwnPassword } from "@/app/actions/auth";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getSession();
  if (!user) redirect("/login");
  if (!can(user.role, "manage:settings")) redirect("/");
  const base = await setting("base_currency", "USD");
  const demoOn = await setting("demo_mode", "0") === "1";
  const cats = await all<any>("SELECT * FROM financial_categories ORDER BY kind, name");
  const rates = await all<any>("SELECT * FROM exchange_rates ORDER BY effective_date DESC, currency LIMIT 40");
  const revenueCats = cats.filter((c) => c.kind === "revenue");
  const expenseCats = cats.filter((c) => c.kind === "expense");

  return (
    <>
      <PageHead
        eyebrow="Settings"
        title="Workspace settings"
        sub="Company profile, currency, categories, commissions, alerts and data."
        actions={<Badge tone={demoOn ? "gold" : "green"}>{demoOn ? "Demo workspace active" : "Live workspace"}</Badge>}
      />

      <div className="grid" style={{ gridTemplateColumns: "1fr" }}>
        <Card className="mb-16">
          <CardHead title="Company and branding" sub="Shown on reports and the sidebar" />
          <div className="card-body">
            <ActionForm action={saveSettings} submitLabel="Save company settings">
              <input type="hidden" name="__keys" value="company_name,company_tagline,company_email,company_website,company_address" />
              <div className="form-grid">
                <TextField name="company_name" label="Company name" defaultValue={await setting("company_name", "Coeso")} />
                <TextField name="company_website" label="Website" defaultValue={await setting("company_website", "coeso.com")} />
                <TextField name="company_tagline" label="Tagline" defaultValue={await setting("company_tagline", "Revenue Intelligence & Business Performance")} full />
                <TextField name="company_email" label="Finance contact email" type="email" defaultValue={await setting("company_email", "")} />
                <TextField name="company_address" label="Registered address" defaultValue={await setting("company_address", "")} />
              </div>
            </ActionForm>
          </div>
        </Card>

        <div className="grid cols-2 mb-16">
          <Card>
            <CardHead title="Financial settings" sub="Reporting currency and year" />
            <div className="card-body">
              <ActionForm action={saveSettings} submitLabel="Save financial settings">
                <input type="hidden" name="__keys" value="base_currency,fiscal_year_start,expense_limit,goal_default_currency" />
                <div className="form-grid">
                  <SelectField name="base_currency" label="Base reporting currency" defaultValue={base} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
                  <SelectField name="goal_default_currency" label="Default goal currency" defaultValue={await setting("goal_default_currency", base)} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
                  <TextField name="fiscal_year_start" label="Financial year starts (MM-DD)" defaultValue={await setting("fiscal_year_start", "01-01")} placeholder="04-01" />
                  <TextField name="expense_limit" label="Expense alert limit (USD)" type="number" step="100" min="0" defaultValue={await setting("expense_limit", "5000")} />
                </div>
              </ActionForm>
              <div className="divider" />
              <Note>
                Transactions keep their original currency and amount. Totals convert with the stored rate for each record. The
                original currency is never lost.
              </Note>
            </div>
          </Card>

          <Card>
            <CardHead title="Commission settings" sub="Applied to sales roles" />
            <div className="card-body">
              <ActionForm action={saveSettings} submitLabel="Save commission settings">
                <input type="hidden" name="__keys" value="commission_rate,commission_fixed,commission_enabled" />
                <div className="form-grid">
                  <TextField name="commission_rate" label="Default commission %" type="number" step="0.1" min="0" max="100" defaultValue={await setting("commission_rate", "10")} />
                  <TextField name="commission_fixed" label="Fixed amount per payment (USD)" type="number" step="0.01" min="0" defaultValue={await setting("commission_fixed", "0")} />
                  <SelectField name="commission_enabled" label="Automatic commission records" defaultValue={await setting("commission_enabled", "1")} options={[{ value: "1", label: "On" }, { value: "0", label: "Off" }]} />
                </div>
              </ActionForm>
              <div className="divider" />
              <Note tone="warn">
                Saving the default rate updates the rate for every salesperson and sales manager. Individual rates can be changed
                in Team Management.
              </Note>
            </div>
          </Card>
        </div>

        <div className="grid cols-2 mb-16">
          <Card>
            <CardHead title="Revenue categories" sub="Used on transaction records" />
            <div className="card-body">
              {revenueCats.map((c) => (
                <div className="list-row" key={c.id}>
                  <span className="dot" style={{ background: c.color }} />
                  <span className="grow small">{c.name}</span>
                  <ConfirmAction action={deleteCategory} id={c.id} title={`Remove ${c.name}?`} message="Categories in use cannot be removed." icon="x" />
                </div>
              ))}
              <div className="divider" />
              <ActionForm action={saveCategory} submitLabel="Add category" small>
                <input type="hidden" name="kind" value="revenue" />
                <input type="hidden" name="color" value="#22C55E" />
                <TextField name="name" label="New revenue category" placeholder="e.g. Licensing" />
              </ActionForm>
            </div>
          </Card>

          <Card>
            <CardHead title="Expense categories" sub="Used on expense records" />
            <div className="card-body">
              {expenseCats.map((c) => (
                <div className="list-row" key={c.id}>
                  <span className="dot" style={{ background: c.color }} />
                  <span className="grow small">{c.name}</span>
                  <ConfirmAction action={deleteCategory} id={c.id} title={`Remove ${c.name}?`} message="Categories in use cannot be removed." icon="x" />
                </div>
              ))}
              <div className="divider" />
              <ActionForm action={saveCategory} submitLabel="Add category" small>
                <input type="hidden" name="kind" value="expense" />
                <input type="hidden" name="color" value="#F87171" />
                <TextField name="name" label="New expense category" placeholder="e.g. Travel" />
              </ActionForm>
            </div>
          </Card>
        </div>

        <Card className="mb-16">
          <CardHead title="Exchange rates" sub="USD per one unit of the currency, with the date it applies from" />
          <div className="card-body" style={{ paddingBottom: 0 }}>
            <ActionForm action={addExchangeRate} submitLabel="Save rate" small>
              <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr auto", alignItems: "end" }}>
                <TextField name="currency" label="Currency code" placeholder="INR" defaultValue="INR" />
                <TextField name="rate_to_usd" label="Rate to USD" type="number" step="0.0001" min="0" placeholder="0.012" />
                <TextField name="effective_date" label="Effective date" type="date" defaultValue={todayStr()} />
              </div>
            </ActionForm>
          </div>
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>Currency</th>
                  <th className="num">Rate to USD</th>
                  <th>Effective from</th>
                  <th className="num">Example</th>
                </tr>
              </thead>
              <tbody>
                {rates.map((r) => (
                  <tr key={r.id}>
                    <td className="cell-strong">{r.currency}</td>
                    <td className="num">{r.rate_to_usd}</td>
                    <td className="muted small">{prettyDate(r.effective_date)}</td>
                    <td className="num muted">1,000 {r.currency} = {fmtMoney(1000 * r.rate_to_usd, "USD")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="grid cols-2 mb-16">
          <Card>
            <CardHead title="Workspace mode" sub="Demo data is stored separately from live records" />
            <div className="card-body stack">
              <div className="between">
                <div>
                  <div className="small cell-strong">Demo workspace</div>
                  <div className="small muted">Fictional sample data, clearly labelled everywhere.</div>
                </div>
                <Badge tone={demoOn ? "gold" : "grey"}>{demoOn ? "On" : "Off"}</Badge>
              </div>
              <div className="btn-row">
                <InlineButton action={setDemoMode} payload={{ mode: "on" }} label="Switch to demo" icon="sparkles" />
                <InlineButton action={setDemoMode} payload={{ mode: "off" }} label="Switch to live" icon="arrowRight" variant="ghost" />
              </div>
              <div className="divider" />
              <ConfirmAction
                action={clearDemoData}
                id="demo"
                compact={false}
                label="Delete all demo data"
                title="Delete every demo record?"
                message="All fictional demo records are removed. Live company records are not touched. This cannot be undone."
                confirmLabel="Delete demo data"
                icon="trash"
              />
            </div>
          </Card>

          <Card>
            <CardHead title="Data export" sub="CSV downloads of your own records" />
            <div className="card-body">
              {[
                ["Transactions", "transactions"],
                ["Expenses", "expenses"],
                ["Clients", "clients"],
                ["Deals", "deals"],
                ["Subscriptions", "subscriptions"],
                ["Goals", "goals"],
              ].map(([label, key]) => (
                <div className="list-row" key={key}>
                  <Icon name="reports" size={14} className="muted" />
                  <span className="grow small">{label}</span>
                  <a className="btn btn-sm btn-ghost" href={`/api/export?type=${key}`}>
                    <Icon name="download" size={12} /> CSV
                  </a>
                </div>
              ))}
              <div className="divider" />
              <div className="list-row">
                <Icon name="reports" size={14} className="muted" />
                <span className="grow small">Full backup (JSON, live records)</span>
                <a className="btn btn-sm btn-ghost" href="/api/backup">
                  <Icon name="download" size={12} /> JSON
                </a>
              </div>
              <div className="divider" />
              <div className="between" style={{ gap: 10 }}>
                <div>
                  <div className="small cell-strong">Restore from backup</div>
                  <div className="small muted">Load live records back from a full backup JSON file.</div>
                </div>
                <Drawer
                  label="Restore"
                  icon="reports"
                  title="Restore live records"
                  subtitle="Upload a full backup JSON from Settings → Data export"
                  action={restoreBackup}
                  submitLabel="Restore live data"
                  variant="ghost"
                  triggerClassName="btn btn-sm btn-ghost"
                >
                  <div className="field">
                    <label htmlFor="backup-file">Backup file (JSON)</label>
                    <input className="input" id="backup-file" name="file" type="file" accept="application/json,.json" required />
                  </div>
                  <div className="mt-16">
                    <Note tone="warn">
                      This replaces all live records, including team accounts and settings, with the backup contents. Demo data
                      is not changed. This cannot be undone.
                    </Note>
                  </div>
                </Drawer>
              </div>
            </div>
          </Card>
        </div>

        <Card>
          <CardHead title="Account" sub={`${user.name} · ${user.email}`} />
          <div className="card-body" style={{ maxWidth: 560 }}>
            <ActionForm action={changeOwnPassword} submitLabel="Update password">
              <div className="form-grid">
                <TextField name="current" label="Current password" type="password" required />
                <TextField name="next" label="New password" type="password" required />
              </div>
            </ActionForm>
            <div className="divider" />
            <Note>
              Roles are managed in Team Management. Owners have full access; finance managers handle money data and reports; sales
              managers handle deals and commissions; salespeople see only their own performance.
            </Note>
          </div>
        </Card>
      </div>

      <div className="mt-16">
        <Note tone="warn">
          This application stores data in a local database file (<code>data/coeso.db</code>). Back it up by copying that file.
        </Note>
      </div>
    </>
  );
}
