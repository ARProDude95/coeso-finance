import { getSession } from "@/lib/auth";
import { all, get, demoFlag, setting } from "@/lib/db";
import { collectedRevenue, dealsSummary } from "@/lib/analytics";
import { resolveRange, prettyDate, type RangeKey } from "@/lib/dates";
import { fmtMoney, fmtPct } from "@/lib/format";
import { can, roleLabel } from "@/lib/types";
import { PageHead, Card, CardHead, Kpi, Badge, Empty, Progress, Avatar, Note } from "@/components/ui";
import { BarChart } from "@/components/charts";
import { RangeBar } from "@/components/Filters";
import { InlineButton } from "@/components/ConfirmAction";
import { setCommissionStatus } from "@/app/actions/finance";

export const dynamic = "force-dynamic";

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSession();
  const sp = await searchParams;
  const base = await setting("base_currency", "USD");
  const range = resolveRange((sp.range as RangeKey) || "this-month", sp.from as string | undefined, sp.to as string | undefined);
  const tab = typeof sp.view === "string" ? sp.view : "people";

  const sellers = await all<any>(
    `SELECT u.*, t.name AS team_name FROM users u LEFT JOIN sales_teams t ON t.id = u.team_id
     WHERE u.demo = ? AND u.status = 'Active' AND u.role IN ('SALESPERSON','SALES_MANAGER','FINANCE_MANAGER','OWNER')
     ORDER BY u.name`,
    [await demoFlag()]
  );

  const stats: any[] = [];
  for (const p of sellers) {
    const rev = await collectedRevenue(range.start, range.end, { userId: p.id });
    const prev = await collectedRevenue(range.prevStart, range.prevEnd, { userId: p.id });
    const won = await get<any>(
      "SELECT COUNT(*) AS c, COALESCE(SUM(base_amount),0) AS v FROM deals WHERE demo = ? AND salesperson_id = ? AND status = 'Won'",
      [await demoFlag(), p.id]
    );
    const lost = await get<any>("SELECT COUNT(*) AS c FROM deals WHERE demo = ? AND salesperson_id = ? AND status = 'Lost'", [await demoFlag(), p.id]);
    const pending = await get<any>(
      "SELECT COUNT(*) AS c FROM deals WHERE demo = ? AND salesperson_id = ? AND status IN ('Lead','Contacted','Negotiation','Proposal Sent')",
      [await demoFlag(), p.id]
    );
    const comm = await get<any>(
      "SELECT COALESCE(SUM(amount),0) AS earned, COALESCE(SUM(CASE WHEN status='Paid' THEN amount ELSE 0 END),0) AS paid FROM commissions WHERE user_id = ? AND earned_on >= ? AND earned_on <= ?",
      [p.id, range.start, range.end]
    );
    const wonCount = Number(won?.c ?? 0);
    const lostCount = Number(lost?.c ?? 0);
    stats.push({
      ...p,
      revenue: rev.amount,
      txCount: rev.count,
      growth: prev.amount > 0 ? ((rev.amount - prev.amount) / prev.amount) * 100 : rev.amount > 0 ? 100 : 0,
      wonCount,
      wonValue: Number(won?.v ?? 0),
      pendingCount: Number(pending?.c ?? 0),
      conversion: wonCount + lostCount > 0 ? (wonCount / (wonCount + lostCount)) * 100 : 0,
      commission: Number(comm?.earned ?? 0),
      commissionPaid: Number(comm?.paid ?? 0),
      targetPct: p.target_amount > 0 ? (rev.amount / p.target_amount) * 100 : 0,
    });
  }

  const teamRows = (await all<any>("SELECT * FROM sales_teams WHERE demo = ?", [await demoFlag()])).map((t) => {
    const members = stats.filter((s) => s.team_id === t.id);
    return {
      ...t,
      members: members.length,
      revenue: members.reduce((s, m) => s + m.revenue, 0),
      won: members.reduce((s, m) => s + m.wonValue, 0),
      commission: members.reduce((s, m) => s + m.commission, 0),
    };
  });

  const totalRevenue = stats.reduce((s, p) => s + p.revenue, 0);
  const totalCommission = stats.reduce((s, p) => s + p.commission, 0);
  const totalPaid = stats.reduce((s, p) => s + p.commissionPaid, 0);
  const deals = await dealsSummary(range.start, range.end);
  const leaderboard = stats.slice().sort((a, b) => b.revenue - a.revenue);
  const commissions = await all<any>(
    `SELECT c.*, u.name AS user_name, t.code, t.title FROM commissions c
     JOIN users u ON u.id = c.user_id LEFT JOIN transactions t ON t.id = c.transaction_id
     WHERE c.demo = ? ORDER BY c.earned_on DESC, c.id DESC LIMIT 60`,
    [await demoFlag()]
  );

  return (
    <>
      <PageHead
        eyebrow="Sales performance"
        title="Team and commission performance"
        sub={`${range.label} · individual, team and commission tracking in ${base}`}
        actions={<RangeBar basePath="/sales" active={range.key} from={range.start} to={range.end} />}
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Revenue generated" value={fmtMoney(totalRevenue, base)} icon="sales" foot={<span>{stats.reduce((s, p) => s + p.txCount, 0)} transactions</span>} />
        <Kpi label="Deals won" value={String(stats.reduce((s, p) => s + p.wonCount, 0))} icon="clients" foot={<span>{fmtMoney(deals.won, base, { compact: true })} value</span>} accent="#22C55E" />
        <Kpi label="Commission earned" value={fmtMoney(totalCommission, base)} icon="card" foot={<span>{fmtMoney(totalPaid, base)} paid</span>} accent="#C5A15B" />
        <Kpi label="Conversion rate" value={`${deals.conversion.toFixed(1)}%`} icon="target" foot={<span>{deals.openDeals} open deals</span>} accent="#38BDF8" />
      </div>

      <div className="grid cols-3 mb-16" style={{ gridTemplateColumns: "1.5fr 1fr" }}>
        <Card>
          <CardHead title="Revenue by salesperson" sub={range.label} right={<span className="small muted">{leaderboard.length} people</span>} />
          <div className="card-body">
            <BarChart data={leaderboard.map((p) => ({ label: p.name.split(" ")[0], value: p.revenue }))} currency={base} height={200} />
          </div>
        </Card>
        <Card>
          <CardHead title="Monthly leaderboard" sub="Current month" />
          <div className="card-body">
            {leaderboard.slice(0, 5).map((p, i) => (
              <div className="list-row" key={p.id}>
                <span
                  className="avatar"
                  style={{
                    background: i === 0 ? "linear-gradient(145deg,#d8b978,#b8903f)" : undefined,
                    color: i === 0 ? "#1d1607" : undefined,
                  }}
                >
                  {i + 1}
                </span>
                <div className="grow">
                  <div className="small cell-strong truncate">{p.name}</div>
                  <div className="small muted">{p.team_name ?? "No team"} · {p.txCount} deals</div>
                </div>
                <div className="right">
                  <div className="small cell-strong tnum">{fmtMoney(p.revenue, base, { compact: true })}</div>
                  <div className="small muted">{fmtPct(p.growth)}</div>
                </div>
              </div>
            ))}
            {leaderboard.length === 0 && <Empty title="No sales team" sub="Invite team members in Team Management." />}
          </div>
        </Card>
      </div>

      <div className="btn-row mb-16" style={{ justifyContent: "space-between" }}>
        <div className="tabs">
          <a href="/sales?view=people" className={`tab ${tab === "people" ? "active" : ""}`}>Individuals</a>
          <a href="/sales?view=teams" className={`tab ${tab === "teams" ? "active" : ""}`}>Teams</a>
          <a href="/sales?view=commissions" className={`tab ${tab === "commissions" ? "active" : ""}`}>Commissions</a>
        </div>
        {user && !can(user.role, "view:all-finance") && <span className="small muted">You can only see your own figures.</span>}
      </div>

      {tab === "people" && (
        <Card>
          <CardHead title="Individual performance" sub={`${range.label} · target comes from each person's revenue target`} />
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Salesperson</th>
                  <th>Role</th>
                  <th>Team</th>
                  <th className="num">Revenue</th>
                  <th className="num">Deals won</th>
                  <th className="num">Open deals</th>
                  <th className="num">Conversion</th>
                  <th className="num">Commission</th>
                  <th style={{ minWidth: 140 }}>Target</th>
                </tr>
              </thead>
              <tbody>
                {stats.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                        <Avatar name={p.name} />
                        <div className="cell-main">
                          <span className="cell-strong">{p.name}</span>
                          <span className="cell-sub">{p.email}</span>
                        </div>
                      </div>
                    </td>
                    <td><Badge>{roleLabel(p.role)}</Badge></td>
                    <td className="muted">{p.team_name ?? "—"}</td>
                    <td className="num cell-strong">{fmtMoney(p.revenue, base)}</td>
                    <td className="num">{p.wonCount}</td>
                    <td className="num">{p.pendingCount}</td>
                    <td className="num">{p.conversion.toFixed(0)}%</td>
                    <td className="num">
                      {fmtMoney(p.commission, base)}
                      <div className="small muted">{fmtMoney(p.commissionPaid, base)} paid</div>
                    </td>
                    <td>
                      <div className="small" style={{ marginBottom: 4 }}>{p.targetPct.toFixed(0)}% of {fmtMoney(p.target_amount, base, { compact: true })}</div>
                      <Progress value={p.targetPct} gold={p.targetPct < 100} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "teams" && (
        <div className="grid cols-3">
          {teamRows.map((t) => (
            <Card key={t.id}>
              <div className="card-pad">
                <div className="between">
                  <h2 style={{ fontSize: 14 }}>{t.name}</h2>
                  <Badge tone="blue">{t.members} members</Badge>
                </div>
                <div className="small muted mt-8">{t.description ?? "Sales team"}</div>
                <div className="mt-16" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <div className="small muted">Revenue</div>
                    <div style={{ fontSize: 16, fontWeight: 600 }} className="tnum">{fmtMoney(t.revenue, base, { compact: true })}</div>
                  </div>
                  <div>
                    <div className="small muted">Won deals</div>
                    <div style={{ fontSize: 16, fontWeight: 600 }} className="tnum">{fmtMoney(t.won, base, { compact: true })}</div>
                  </div>
                </div>
                <div className="mt-16">
                  <div className="between" style={{ marginBottom: 5 }}>
                    <span className="small muted">Team target</span>
                    <span className="small">{t.target_amount > 0 ? `${((t.revenue / t.target_amount) * 100).toFixed(0)}%` : "No target"}</span>
                  </div>
                  <Progress value={t.target_amount > 0 ? (t.revenue / t.target_amount) * 100 : 0} />
                </div>
                <div className="small muted mt-8">Commission {fmtMoney(t.commission, base)}</div>
              </div>
            </Card>
          ))}
          {teamRows.length === 0 && (
            <Card>
              <Empty title="No teams yet" sub="Create sales teams in Team Management." />
            </Card>
          )}
        </div>
      )}

      {tab === "commissions" && (
        <Card>
          <CardHead
            title="Commission records"
            sub={`Calculated per eligible transaction · ${await setting("commission_rate", "10")}% default rate`}
            right={<span className="small muted">{commissions.filter((c) => c.status !== "Paid").length} pending</span>}
          />
          {commissions.length === 0 ? (
            <Empty title="No commissions recorded" sub="Commission is created when a payment is received for a transaction with a salesperson." />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Salesperson</th>
                    <th>Transaction</th>
                    <th>Earned</th>
                    <th className="num">Rate</th>
                    <th className="num">Amount</th>
                    <th>Status</th>
                    <th className="right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {commissions.map((c) => (
                    <tr key={c.id}>
                      <td className="cell-strong">{c.user_name}</td>
                      <td>
                        <div className="cell-main">
                          <span className="truncate" style={{ maxWidth: 220 }}>{c.title ?? "—"}</span>
                          <span className="cell-sub mono">{c.code ?? "—"}</span>
                        </div>
                      </td>
                      <td className="muted small">{prettyDate(c.earned_on)}</td>
                      <td className="num muted">{c.rate}%</td>
                      <td className="num cell-strong">{fmtMoney(c.amount, base)}</td>
                      <td><Badge>{c.status}</Badge></td>
                      <td className="right">
                        {c.status !== "Paid" ? (
                          <InlineButton action={setCommissionStatus} payload={{ id: c.id, status: "Paid" }} label="Mark paid" icon="check" variant="ghost" />
                        ) : (
                          <span className="small muted">Paid</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <div className="mt-16">
        <Note>
          Commission is recorded from the rate on each person&apos;s profile at the time the payment is received, and marked paid
          when finance settles it. Revenue targets are set in Team Management.
        </Note>
      </div>
    </>
  );
}
