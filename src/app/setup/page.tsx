import { redirect } from "next/navigation";
import { setting, get } from "@/lib/db";
import { SetupForm } from "@/components/auth-forms";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if (await setting("onboarded", "0") === "1") {
    const users = await get<any>("SELECT COUNT(*) AS c FROM users");
    if (Number(users?.c ?? 0) > 0) redirect("/login");
  }

  return (
    <div className="auth-wrap">
      <div className="auth-aside">
        <div className="auth-hero">
          <span className="brand-mark" style={{ width: 46, height: 46, fontSize: 19, borderRadius: 14 }}>
            CF
          </span>
          <h1>
            Set up your
            <br />
            <span style={{ color: "var(--accent)" }}>financial command centre.</span>
          </h1>
          <p>
            Three short steps. Your data stays on this machine in a private database, and every figure in the app is calculated
            from it.
          </p>
          <div className="hero-stat">
            <div>
              <b>14</b>
              <span>Modules</span>
            </div>
            <div>
              <b>USD</b>
              <span>Base currency</span>
            </div>
            <div>
              <b>9</b>
              <span>Expense categories</span>
            </div>
          </div>
        </div>
        <div className="auth-card">
          <div className="brand" style={{ padding: "0 0 18px" }}>
            <span className="brand-mark">CF</span>
            <span>
              <span className="brand-name">Coeso Finance</span>
              <span className="brand-sub" style={{ display: "block" }}>
                Onboarding
              </span>
            </span>
          </div>
          <SetupForm />
        </div>
      </div>
    </div>
  );
}
