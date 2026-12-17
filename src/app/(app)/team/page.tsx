import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { all, demoFlag, setting } from "@/lib/db";
import { prettyDate, prettyDateTime, todayStr } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { can, ROLES, permissionsFor, roleLabel } from "@/lib/types";
import { PageHead, Card, CardHead, Badge, Empty, Note, TextField, SelectField, Avatar, Kpi } from "@/components/ui";
import { Drawer } from "@/components/Drawer";
import { ConfirmAction } from "@/components/ConfirmAction";
import { Icon } from "@/components/icons";
import { deleteMember, deleteTeam, saveTeam, saveTeamMember } from "@/app/actions/finance";
import { teams } from "@/lib/lookups";

export const dynamic = "force-dynamic";

function MemberForm({ member, teamList }: { member?: any; teamList: any[] }) {
  return (
    <div className="form-grid">
      {member && <input type="hidden" name="id" value={member.id} />}
      <TextField name="name" label="Full name" defaultValue={member?.name} required full />
      <TextField name="email" label="Email" type="email" defaultValue={member?.email} required />
      <TextField name="password" label={member ? "New password (optional)" : "Temporary password"} type="password" placeholder="At least 8 characters" required={!member} />
      <SelectField name="role" label="Role" defaultValue={member?.role ?? "SALESPERSON"} options={ROLES.map((r) => ({ value: r.value, label: r.label }))} />
      <SelectField name="team_id" label="Sales team" defaultValue={member?.team_id ?? ""} options={[{ value: "", label: "No team" }, ...teamList.map((t) => ({ value: t.id, label: t.name }))]} />
      <TextField name="commission_rate" label="Commission %" type="number" step="0.1" min="0" max="100" defaultValue={member?.commission_rate ?? 10} />
      <TextField name="commission_fixed" label="Fixed commission per payment" type="number" step="0.01" min="0" defaultValue={member?.commission_fixed ?? 0} />
      <TextField name="target_amount" label="Monthly revenue target" type="number" step="100" min="0" defaultValue={member?.target_amount ?? 0} />
      <TextField name="join_date" label="Joining date" type="date" defaultValue={member?.join_date ?? todayStr()} />
      <SelectField name="status" label="Account status" defaultValue={member?.status ?? "Active"} options={[{ value: "Active", label: "Active" }, { value: "Inactive", label: "Inactive" }]} />
    </div>
  );
}

function TeamForm({ team }: { team?: any }) {
  return (
    <div className="form-grid">
      {team && <input type="hidden" name="id" value={team.id} />}
      <TextField name="name" label="Team name" defaultValue={team?.name} required full />
      <TextField name="target_amount" label="Team revenue target" type="number" step="100" min="0" defaultValue={team?.target_amount ?? 0} />
      <TextField name="description" label="Description" defaultValue={team?.description} full />
    </div>
  );
}

export default async function TeamPage() {
  const user = await getSession();
  if (!user) redirect("/login");
  if (!can(user.role, "manage:users") && !can(user.role, "view:all-finance")) redirect("/");
  const base = await setting("base_currency", "USD");
  const canManage = can(user.role, "manage:users");

  const members = await all<any>(
    `SELECT u.*, t.name AS team_name FROM users u LEFT JOIN sales_teams t ON t.id = u.team_id WHERE u.demo = ? ORDER BY u.role, u.name`,
    [await demoFlag()]
  );
  const teamList = await teams();
  const logs = await all<any>("SELECT * FROM activity_logs WHERE demo = ? ORDER BY id DESC LIMIT 40", [await demoFlag()]);

  return (
    <>
      <PageHead
        eyebrow="Team and permissions"
        title="Team management"
        sub="Roles decide what each person can see and change. Permissions are enforced on the server."
        actions={
          canManage ? (
            <Drawer label="Invite member" title="Add team member" action={saveTeamMember} submitLabel="Create account">
              <MemberForm teamList={teamList} />
            </Drawer>
          ) : undefined
        }
      />

      <div className="grid cols-4 mb-16">
        <Kpi label="Team members" value={String(members.length)} icon="team" foot={<span>{members.filter((m) => m.status === "Active").length} active</span>} />
        <Kpi label="Sales teams" value={String(teamList.length)} icon="users" foot={<span>grouped revenue</span>} accent="#38BDF8" />
        <Kpi label="Owners" value={String(members.filter((m) => m.role === "OWNER").length)} icon="target" foot={<span>full access</span>} accent="#C5A15B" />
        <Kpi label="Logged actions" value={String(logs.length)} icon="reports" foot={<span>most recent activity</span>} accent="#A78BFA" />
      </div>

      <Card className="mb-16">
        <CardHead title="People" sub="Commission, target and access for each account" />
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th>Team</th>
                <th>Joined</th>
                <th className="num">Target</th>
                <th className="num">Commission</th>
                <th>Status</th>
                <th className="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                      <Avatar name={m.name} />
                      <div className="cell-main">
                        <span className="cell-strong">{m.name}</span>
                        <span className="cell-sub">{m.email}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <Badge>{roleLabel(m.role)}</Badge>
                  </td>
                  <td className="muted">{m.team_name ?? "—"}</td>
                  <td className="muted small">{prettyDate(m.join_date)}</td>
                  <td className="num">{fmtMoney(m.target_amount, base)}</td>
                  <td className="num">{m.commission_rate}%{m.commission_fixed ? ` + ${fmtMoney(m.commission_fixed, base)}` : ""}</td>
                  <td><Badge tone={m.status === "Active" ? "green" : "grey"}>{m.status}</Badge></td>
                  <td>
                    <div className="btn-row" style={{ justifyContent: "flex-end", gap: 4 }}>
                      {canManage && (
                        <>
                          <Drawer label="Edit" icon="edit" title={`Edit ${m.name}`} action={saveTeamMember} submitLabel="Save member" triggerClassName="icon-btn" hideTriggerLabel>
                            <MemberForm member={m} teamList={teamList} />
                          </Drawer>
                          {m.id !== user.id && (
                            <ConfirmAction action={deleteMember} id={m.id} title={`Deactivate ${m.name}?`} message="The account can no longer sign in. Their revenue history stays in reports." confirmLabel="Deactivate" icon="logout" />
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid cols-2 mb-16">
        <Card>
          <CardHead title="Sales teams" sub="Targets and grouping" right={canManage ? <Drawer label="New team" title="Create team" action={saveTeam} submitLabel="Create team" triggerClassName="btn btn-sm">New team</Drawer> : undefined} />
          <div className="card-body">
            {teamList.length === 0 && <Empty title="No teams yet" sub="Create a team to group salespeople." />}
            {teamList.map((t) => (
              <div className="list-row" key={t.id}>
                <span className="kpi-icon" style={{ background: "var(--info-soft)", color: "#93c5fd" }}>
                  <Icon name="users" size={13} />
                </span>
                <div className="grow">
                  <div className="small cell-strong">{t.name}</div>
                  <div className="small muted">
                    {members.filter((m) => m.team_id === t.id).length} members · target {fmtMoney(t.target_amount, base)}
                  </div>
                </div>
                {canManage && (
                  <>
                    <Drawer label="Edit" icon="edit" title={`Edit ${t.name}`} action={saveTeam} submitLabel="Save team" triggerClassName="icon-btn" hideTriggerLabel>
                      <TeamForm team={t} />
                    </Drawer>
                    <ConfirmAction action={deleteTeam} id={t.id} title={`Delete ${t.name}?`} message="Members stay in the workspace but lose this team assignment." />
                  </>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHead title="Roles and permissions" sub="Enforced server-side on every action" />
          <div className="card-body stack">
            {ROLES.map((r) => (
              <div key={r.value}>
                <div className="between">
                  <Badge>{r.label}</Badge>
                  <span className="small muted">{permissionsFor(r.value).length} permission{permissionsFor(r.value).length === 1 ? "" : "s"}</span>
                </div>
                <p className="small muted" style={{ marginTop: 4 }}>{r.blurb}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card>
        <CardHead title="Activity log" sub="Who changed what, and when" right={<span className="small muted">Last 40 actions</span>} />
        {logs.length === 0 ? (
          <Empty title="No activity yet" sub="Create, edit and delete actions are recorded here." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Action</th>
                  <th>Record</th>
                  <th>Detail</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="cell-strong">{l.user_name}</td>
                    <td className="muted">{l.action}</td>
                    <td className="muted">{l.entity} {l.entity_id ? `#${l.entity_id}` : ""}</td>
                    <td className="truncate" style={{ maxWidth: 320 }}>{l.detail}</td>
                    <td className="muted small">{prettyDateTime(l.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-16">
        <Note>
          Deactivating a person keeps their financial history so reports stay correct. Role checks run on the server for every
          create, edit and delete action, not only in the interface.
        </Note>
      </div>
    </>
  );
}
