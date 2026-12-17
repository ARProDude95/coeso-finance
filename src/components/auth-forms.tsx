"use client";

import React, { useRef, useState, useTransition } from "react";
import { login, setupOwner } from "@/app/actions/auth";
import { CURRENCIES } from "@/lib/types";
import { Icon } from "./icons";

export function LoginForm() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setError(null);
        start(async () => {
          const res = await login(fd);
          if (res.ok) window.location.href = "/";
          else setError(res.error ?? "Could not sign in.");
        });
      }}
    >
      <div className="stack">
        <div className="field">
          <label htmlFor="email">Work email</label>
          <input className="input" id="email" name="email" type="email" required autoComplete="email" placeholder="you@coeso.com" />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input className="input" id="password" name="password" type="password" required autoComplete="current-password" placeholder="••••••••" />
        </div>
      </div>
      {error && <p style={{ color: "#fca5a5", fontSize: 12.5, marginTop: 12 }}>{error}</p>}
      <button type="submit" className="btn btn-primary mt-16" style={{ width: "100%", padding: "10px" }} disabled={pending}>
        {pending ? "Signing in…" : "Sign in to Coeso Finance"}
        <Icon name="arrowRight" size={15} />
      </button>
    </form>
  );
}

export function SetupForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const value = (name: string) => {
    const el = formRef.current?.elements.namedItem(name) as HTMLInputElement | null;
    return el?.value?.trim() ?? "";
  };

  const goToCompany = () => {
    if (value("name").length < 2) return setError("Enter your full name.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value("email"))) return setError("Enter a valid email address.");
    if (value("password").length < 8) return setError("Use at least 8 characters for the password.");
    setError(null);
    setStep(2);
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!formRef.current) return;
    const fd = new FormData(formRef.current);
    const name = String(fd.get("name") || "").trim();
    const email = String(fd.get("email") || "").trim();
    const password = String(fd.get("password") || "");
    if (name.length < 2) {
      setStep(1);
      setError("Enter your full name.");
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setStep(1);
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setStep(1);
      setError("Use at least 8 characters for the password.");
      return;
    }
    setError(null);
    start(async () => {
      try {
        const res = await setupOwner(fd);
        if (res.ok) window.location.href = "/";
        else setError(res.error ?? "Could not create the workspace.");
      } catch (err: any) {
        setError(err?.message ?? "Could not create the workspace.");
      }
    });
  };

  const stepStyle = (n: number): React.CSSProperties => ({ display: step === n ? "flex" : "none", flexDirection: "column", gap: 12 });

  return (
    <form ref={formRef} onSubmit={submit} noValidate>
      <div className="steps">
        {[1, 2, 3].map((s) => (
          <span key={s} className={s <= step ? "done" : ""} />
        ))}
      </div>

      <div style={stepStyle(1)}>
        <div>
          <h2 style={{ fontSize: 16 }}>Create your owner account</h2>
          <p className="muted small mt-8">You will be the owner with full access to every module.</p>
        </div>
        <div className="field">
          <label htmlFor="s-name">Full name</label>
          <input className="input" id="s-name" name="name" autoComplete="name" placeholder="Aarya Sharma" />
        </div>
        <div className="field">
          <label htmlFor="s-email">Work email</label>
          <input className="input" id="s-email" name="email" type="email" autoComplete="email" placeholder="aarya@coeso.com" />
        </div>
        <div className="field">
          <label htmlFor="s-password">Password</label>
          <input className="input" id="s-password" name="password" type="password" autoComplete="new-password" placeholder="At least 8 characters" />
        </div>
        <button type="button" className="btn btn-primary" style={{ width: "100%", padding: 10 }} onClick={goToCompany}>
          Continue <Icon name="arrowRight" size={15} />
        </button>
      </div>

      <div style={stepStyle(2)}>
        <div>
          <h2 style={{ fontSize: 16 }}>Company profile</h2>
          <p className="muted small mt-8">This sets the reporting currency and the company name used on reports.</p>
        </div>
        <div className="field">
          <label htmlFor="s-company">Company name</label>
          <input className="input" id="s-company" name="company" defaultValue="Coeso" />
        </div>
        <div className="field">
          <label htmlFor="s-currency">Base reporting currency</label>
          <select className="select" id="s-currency" name="currency" defaultValue="USD">
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="s-target">First monthly revenue target (optional)</label>
          <input className="input" id="s-target" name="target" type="number" min="0" step="100" placeholder="e.g. 50000" />
        </div>
        <p className="muted small">
          Eight default revenue streams and the Coeso Plus plans (Founding $19, Standard $29) are created for you. You can edit
          them in Settings and Revenue Streams.
        </p>
        <div className="btn-row">
          <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>
            Back
          </button>
          <button type="button" className="btn btn-primary" style={{ flex: 1, justifyContent: "center" }} onClick={() => setStep(3)}>
            Continue <Icon name="arrowRight" size={15} />
          </button>
        </div>
      </div>

      <div style={stepStyle(3)}>
        <div>
          <h2 style={{ fontSize: 16 }}>Start with data</h2>
          <p className="muted small mt-8">
            Demo data is fictional and kept fully separate from your live records. You can switch it on or off at any time in
            Settings.
          </p>
        </div>
        <label
          style={{
            display: "flex",
            gap: 12,
            padding: 14,
            borderRadius: 12,
            border: "1px solid var(--line)",
            background: "rgba(255,255,255,0.02)",
            cursor: "pointer",
          }}
        >
          <input type="radio" name="demo" value="1" defaultChecked style={{ marginTop: 3 }} />
          <span>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Add a demo workspace (recommended to explore)</span>
            <span className="muted small" style={{ display: "block", marginTop: 3 }}>
              14 months of fictional transactions, clients, deals, goals and subscriptions.
            </span>
          </span>
        </label>
        <label
          style={{
            display: "flex",
            gap: 12,
            padding: 14,
            borderRadius: 12,
            border: "1px solid var(--line)",
            background: "rgba(255,255,255,0.02)",
            cursor: "pointer",
          }}
        >
          <input type="radio" name="demo" value="0" style={{ marginTop: 3 }} />
          <span>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Start empty with real records</span>
            <span className="muted small" style={{ display: "block", marginTop: 3 }}>
              No figures are shown until you add your own transactions.
            </span>
          </span>
        </label>
        <div className="btn-row">
          <button type="button" className="btn btn-ghost" onClick={() => setStep(2)}>
            Back
          </button>
          <button type="submit" className="btn btn-primary" style={{ flex: 1, justifyContent: "center" }} disabled={pending}>
            {pending ? "Building your workspace…" : "Create workspace"}
          </button>
        </div>
      </div>

      {error && <p style={{ color: "#fca5a5", fontSize: 12.5, marginTop: 12 }}>{error}</p>}
    </form>
  );
}
