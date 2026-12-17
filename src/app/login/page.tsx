import { redirect } from "next/navigation";
import { setting, get } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { LoginForm } from "@/components/auth-forms";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect("/");
  if (await setting("onboarded", "0") !== "1") redirect("/setup");
  const count = await get<any>("SELECT COUNT(*) AS c FROM users WHERE status = 'Active'");

  return (
    <div className="auth-wrap">
      <div className="auth-aside">
        <div className="auth-hero">
          <span className="brand-mark" style={{ width: 46, height: 46, fontSize: 19, borderRadius: 14 }}>
            CF
          </span>
          <h1>
            Revenue intelligence
            <br />
            <span style={{ color: "var(--accent)" }}>for Coeso.</span>
          </h1>
          <p>
            One command centre for revenue, expenses, goals, subscriptions and the team that drives them. Every figure comes
            from your own records.
          </p>
          <div className="hero-stat">
            <div>
              <b>{count ? String(count.c).padStart(2, "0") : "01"}</b>
              <span>Team accounts</span>
            </div>
            <div>
              <b>14</b>
              <span>Modules</span>
            </div>
            <div>
              <b>100%</b>
              <span>Your data</span>
            </div>
          </div>
        </div>
        <div className="auth-card">
          <div className="brand" style={{ padding: "0 0 18px" }}>
            <span className="brand-mark">CF</span>
            <span>
              <span className="brand-name">Coeso Finance</span>
              <span className="brand-sub" style={{ display: "block" }}>
                {await setting("company_name", "Coeso")}
              </span>
            </span>
          </div>
          <h2 style={{ marginBottom: 4 }}>Sign in</h2>
          <p className="muted small mb-16" style={{ marginBottom: 18 }}>
            Authorised finance and sales team members only.
          </p>
          <LoginForm />
          <p className="muted small mt-16" style={{ textAlign: "center" }}>
            Accounts are created by the owner in Team Management.
          </p>
        </div>
      </div>
    </div>
  );
}
