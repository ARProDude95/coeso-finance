import Link from "next/link";
import { getSession } from "@/lib/auth";
import { all, demoFlag, setting } from "@/lib/db";
import { goalProgress } from "@/lib/analytics";
import { fmtMoney } from "@/lib/format";
import { prettyDate, todayStr } from "@/lib/dates";
import { can, MILESTONES } from "@/lib/types";
import { PageHead, Card, CardHead, Kpi, Badge, Empty, Progress, Note } from "@/components/ui";
import { Drawer } from "@/components/Drawer";
import { ConfirmAction, InlineButton } from "@/components/ConfirmAction";
import { GoalForm } from "@/components/forms/GoalForm";
import { Ring } from "@/components/charts";
import { Icon } from "@/components/icons";
import { deleteGoal, saveGoal, setCompanyGoal } from "@/app/actions/finance";
import { companyGoalId, pickCompanyGoal } from "@/lib/companyGoal";
import { streams, people, teams } from "@/lib/lookups";

export const dynamic = "force-dynamic";

const TONES: Record<string, string> = {
  "On Track": "green",
  "At Risk": "amber",
  Achieved: "green",
  Missed: "red",
  "Not Started": "grey",
};

export default async function GoalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSession();
  const sp = await searchParams;
  const base = await setting("base_currency", "USD");
  const filter = typeof sp.filter === "string" ? sp.filter : "active";

  let sql = "SELECT g.*, s.name AS stream_name, u.name AS user_name, t.name AS team_name FROM goals g LEFT JOIN revenue_streams s ON s.id = g.stream_id LEFT JOIN users u ON u.id = g.user_id LEFT JOIN sales_teams t ON t.id = g.team_id WHERE g.demo = ?";
  const params: any[] = [await demoFlag()];
  if (filter === "active") {
    sql += " AND g.end_date >= ?";
    params.push(todayStr());
  } else if (filter === "history") {
    sql += " AND g.end_date < ?";
    params.push(todayStr());
  }
  sql += " ORDER BY g.end_date DESC, g.id DESC";
  const goalRows = await all<any>(sql, params);
  const rows = [];
  for (const g of goalRows) rows.push({ ...g, progress: await goalProgress(g) });

  const active = rows.filter((g) => g.end_date >= todayStr());
  const achieved = rows.filter((g) => g.progress.percent >= 100);
  const atRisk = rows.filter((g) => g.progress.status === "At Risk");
  const totalTarget = active.reduce((s, g) => s + g.progress.targetBase, 0);
  const totalAchieved = active.reduce((s, g) => s + g.progress.achieved, 0);
  const goalStreams = await streams(true);
  const goalPeople = await people();
  const goalTeams = await teams();
  const canManage = can(user!.role, "manage:goals");
  const isOwner = can(user!.role, "manage:settings");
  const pinnedId = await companyGoalId((await demoFlag()) === 1);
  const { goal: companyGoal, pinned: companyGoalPinned } = pickCompanyGoal(active, pinnedId);

  const milestones = await all<any>(
    `SELECT m.*, g.name AS goal_name FROM goal_milestones m JOIN goals g ON g.id = m.goal_id
     WHERE g.demo = ? ORDER BY m.reached_at DESC LIMIT 8`,
    [await demoFlag()]
  );

  const TABS = [
    { key: "active", label: "Active goals" },
    { key: "history", label: "Past goals" },
    { key: "all", label: "All goals" },
  ];

  return (
    <>
      <PageHead
        eyebrow="Goals & targets"
        title="Goals and performance targets"
        sub="Progress is calculated live from collected revenue. History is preserved across every month."
        actions={
          <>
            <Link href="/goals/history" className="btn">
              <Icon name="reports" size={15} /> Goal history
            </Link>
            {canManage && (
              <Drawer label="New goal" title="Create goal" action={saveGoal} submitLabel="Create goal">
                <GoalForm streams={goalStreams} people={goalPeople} teams={goalTeams} defaultCurrency={base} />
              </Drawer>
            )}
          </>
        }
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Active goals" value={String(active.length)} icon="goals" foot={<span>{rows.length} total records</span>} />
        <Kpi label="Combined target" value={fmtMoney(totalTarget, base, { compact: true })} icon="target" foot={<span>active goals only</span>} accent="#C5A15B" />
        <Kpi label="Achieved against target" value={`${totalTarget ? ((totalAchieved / totalTarget) * 100).toFixed(1) : "0.0"}%`} icon="sales" foot={<span>{fmtMoney(totalAchieved, base, { compact: true })} collected</span>} />
        <Kpi label="Goals at risk" value={String(atRisk.length)} icon="warning" foot={<span>{achieved.length} achieved</span>} accent="#FBBF24" />
      </div>

      {companyGoal && (
        <Card className="mb-16">
          <CardHead
            title="Company goal"
            sub={`${companyGoal.name} · ${companyGoalPinned ? "pinned by the owner" : "company-wide goal"}`}
            right={
              <div className="btn-row" style={{ gap: 6 }}>
                {companyGoalPinned && <Badge tone="gold">Pinned</Badge>}
                <Badge tone={TONES[companyGoal.progress.status]}>{companyGoal.progress.status}</Badge>
              </div>
            }
          />
          <div className="card-body">
            <div style={{ display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap" }}>
              <Ring percent={companyGoal.progress.percent} size={92} thickness={8} label={`${companyGoal.progress.percent.toFixed(0)}%`} color={companyGoal.progress.percent >= 100 ? "#22C55E" : "#C5A15B"} />
              <div style={{ flex: 1, minWidth: 240 }}>
                <div className="between" style={{ marginBottom: 6 }}>
                  <span className="small muted">Achieved {fmtMoney(companyGoal.progress.achieved, base)} of {fmtMoney(companyGoal.progress.targetBase, base)}</span>
                  <span className="small muted">Expected {companyGoal.progress.expectedPercent.toFixed(0)}%</span>
                </div>
                <div style={{ position: "relative" }}>
                  <Progress value={companyGoal.progress.percent} />
                  <span
                    style={{
                      position: "absolute",
                      left: `${Math.min(100, companyGoal.progress.expectedPercent)}%`,
                      top: -3,
                      height: 13,
                      width: 2,
                      background: "var(--gold)",
                      borderRadius: 2,
                    }}
                    title="Expected progress"
                  />
                </div>
                <div className="btn-row mt-16" style={{ gap: 16 }}>
                  <span className="small muted">Remaining <b style={{ color: "var(--text)" }}>{fmtMoney(companyGoal.progress.remaining, base)}</b></span>
                  <span className="small muted">Needed per day <b style={{ color: "var(--text)" }}>{fmtMoney(companyGoal.progress.requiredDaily, base)}</b></span>
                  <span className="small muted">Projected finish <b style={{ color: "var(--text)" }}>{companyGoal.progress.projectedDate ? prettyDate(companyGoal.progress.projectedDate) : "—"}</b></span>
                  <span className="small muted">{companyGoal.progress.daysRemaining} days left</span>
                </div>
                <div className="mt-16" style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                  {MILESTONES.map((m) => (
                    <span
                      key={m}
                      className="badge"
                      style={{
                        color: companyGoal.progress.percent >= m ? "#04140b" : "var(--muted)",
                        background: companyGoal.progress.percent >= m ? "#22C55E" : "rgba(255,255,255,0.05)",
                        borderColor: "transparent",
                      }}
                    >
                      {m}%
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}

      <div className="btn-row mb-16" style={{ justifyContent: "space-between" }}>
        <div className="tabs">
          {TABS.map((t) => (
            <Link key={t.key} href={`/goals?filter=${t.key}`} className={`tab ${filter === t.key ? "active" : ""}`}>
              {t.label}
            </Link>
          ))}
        </div>
        <span className="small muted">{rows.length} goals</span>
      </div>

      {rows.length === 0 ? (
        <Card>
          <Empty
            title="No goals here yet"
            sub="Set a daily, weekly, monthly, quarterly or annual target to track performance."
            action={
              canManage ? (
                <Drawer label="Create goal" title="Create goal" action={saveGoal} submitLabel="Create goal" variant="primary">
                  <GoalForm streams={goalStreams} people={goalPeople} teams={goalTeams} defaultCurrency={base} />
                </Drawer>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid cols-2">
          {rows.map((g) => {
            const p = g.progress;
            return (
              <Card key={g.id}>
                <div className="card-pad">
                  <div className="between" style={{ alignItems: "flex-start" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        <Badge tone={TONES[p.status]}>{p.status}</Badge>
                        <Badge tone={g.priority === "Critical" ? "red" : g.priority === "High" ? "amber" : "grey"}>{g.priority}</Badge>
                        {companyGoal?.id === g.id && <Badge tone="gold">Company goal</Badge>}
                        <span className="small muted">{g.period} · {g.metric}</span>
                      </div>
                      <h2 style={{ fontSize: 15, marginTop: 8 }} className="truncate">{g.name}</h2>
                      <div className="small muted mt-8">
                        {g.stream_name || g.user_name || g.team_name || "Company-wide"} · {prettyDate(g.start_date)} → {prettyDate(g.end_date)}
                      </div>
                    </div>
                    <div className="btn-row" style={{ gap: 4 }}>
                      {canManage && (
                        <>
                          <Drawer label="Edit" icon="edit" title={`Edit ${g.name}`} action={saveGoal} submitLabel="Save goal" triggerClassName="icon-btn" hideTriggerLabel wide>
                            <GoalForm goal={g} streams={goalStreams} people={goalPeople} teams={goalTeams} defaultCurrency={base} />
                          </Drawer>
                          <ConfirmAction action={deleteGoal} id={g.id} title="Delete this goal?" message="Progress history for this goal is removed. Past revenue records stay untouched." />
                        </>
                      )}
                    </div>
                  </div>

                  {isOwner && (
                    <div className="mt-8">
                      {pinnedId === g.id ? (
                        <InlineButton action={setCompanyGoal} payload={{ id: "" }} label="Unpin company goal" icon="target" variant="ghost" />
                      ) : (
                        <InlineButton action={setCompanyGoal} payload={{ id: g.id }} label="Set as company goal" icon="target" variant="ghost" />
                      )}
                    </div>
                  )}

                  <div className="mt-16">
                    <div className="between" style={{ marginBottom: 6 }}>
                      <span className="small tnum" style={{ color: "var(--text)" }}>
                        {fmtMoney(p.achieved, base)} <span className="muted">/ {fmtMoney(p.targetBase, base)}</span>
                      </span>
                      <span style={{ fontSize: 13, fontWeight: 650 }} className={p.percent >= 100 ? "green" : ""}>{p.percent.toFixed(1)}%</span>
                    </div>
                    <div style={{ position: "relative" }}>
                      <Progress value={p.percent} gold={p.status === "At Risk"} />
                      <span style={{ position: "absolute", left: `${Math.min(100, p.expectedPercent)}%`, top: -3, height: 13, width: 2, background: "var(--gold)", borderRadius: 2 }} title="Expected progress" />
                    </div>
                    <div style={{ display: "flex", gap: 4, marginTop: 8 }}>
                      {MILESTONES.map((m) => (
                        <span key={m} title={`${m}%`} style={{ flex: 1, height: 3, borderRadius: 2, background: p.percent >= m ? "#22C55E" : "rgba(255,255,255,0.07)" }} />
                      ))}
                    </div>
                  </div>

                  <div className="grid cols-2 mt-16" style={{ gap: 8 }}>
                    <Stat label="Remaining" value={fmtMoney(p.remaining, base)} />
                    <Stat label="Needed per day" value={fmtMoney(p.requiredDaily, base)} />
                    <Stat label="Projected finish" value={p.projectedDate ? prettyDate(p.projectedDate) : "—"} />
                    <Stat label="Expected progress" value={`${p.expectedPercent.toFixed(0)}%`} />
                  </div>
                  {p.milestones.some((m: any) => m.reached) && (
                    <div className="small muted" style={{ marginTop: 10 }}>
                      Milestones: {p.milestones.filter((m: any) => m.reached).map((m: any) => m.threshold).join("% · ")}%
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="grid cols-2 mt-24">
        <Card>
          <CardHead title="Milestone celebrations" sub="25 · 50 · 75 · 90 · 100 · 125 · 150%" />
          <div className="card-body">
            {milestones.length === 0 && <Empty title="No milestones reached yet" sub="Milestones are recorded the moment a goal crosses them." />}
            {milestones.map((m) => (
              <div className="list-row" key={m.id}>
                <span className="kpi-icon" style={{ background: "var(--gold-soft)", color: "var(--gold)" }}>
                  <Icon name="sparkles" size={13} />
                </span>
                <div className="grow">
                  <div className="small cell-strong truncate">{m.goal_name}</div>
                  <div className="small muted">Reached {m.threshold}% · {prettyDate(m.reached_at.slice(0, 10))}</div>
                </div>
                <Badge tone="gold">{m.threshold}%</Badge>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHead title="How goals are measured" />
          <div className="card-body stack">
            <Note>
              Achieved revenue uses collected payments only, inside the goal dates. All goals convert to {base} with the stored
              exchange rate.
            </Note>
            <Note>
              A goal is On Track when progress is within 8 percentage points of expected progress for elapsed time. It becomes At
              Risk when it falls behind, Achieved at 100%, and Missed after the end date without reaching the target.
            </Note>
            <Note>
              The Company goal card shows the goal the owner pinned. If no goal is pinned, it shows the active company-wide Total
              revenue goal with the largest target. Progress percent does not decide it.
            </Note>
            <Note tone="warn">
              Goals do not reset at the end of a month. Every goal stays in the history and compares target against actual
              performance.
            </Note>
          </div>
        </Card>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--line)", borderRadius: 9, padding: "7px 9px" }}>
      <div className="small muted" style={{ fontSize: 10.5 }}>{label}</div>
      <div style={{ fontSize: 12.5, fontWeight: 550, marginTop: 2 }} className="tnum">{value}</div>
    </div>
  );
}
