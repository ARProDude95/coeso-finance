"use server";

import { get, run, hashPassword, verifyPassword, setSetting, transaction, nowIso } from "@/lib/db";
import { setSessionCookie, clearSessionCookie, getSession, loginBlockedMinutes, recordLoginFailure, clearLoginFailures } from "@/lib/auth";
import { seedDemo } from "@/lib/seed";
import { todayStr, monthStart, monthEnd } from "@/lib/dates";
import type { ActionResult } from "@/components/ui";

export async function setupOwner(formData: FormData): Promise<ActionResult> {
  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const company = String(formData.get("company") || "Coeso").trim();
  const currency = String(formData.get("currency") || "USD");
  const target = Number(formData.get("target") || 0);
  const demo = String(formData.get("demo") || "0") === "1";

  if (name.length < 2) return { ok: false, error: "Enter your full name." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Enter a valid email address." };
  if (password.length < 8) return { ok: false, error: "Use a password with at least 8 characters." };

  const existing = await get<any>("SELECT id FROM users WHERE email = ?", [email]);
  if (existing) return { ok: false, error: "An account with this email already exists. Sign in instead." };

  let userId = 0;
  try {
    await transaction(async () => {
      const now = nowIso();
      userId = Number(
        (
          await run(
            `INSERT INTO users (name, email, password_hash, role, commission_rate, commission_fixed, target_amount, join_date, status, demo, created_at)
           VALUES (?, ?, ?, 'OWNER', 0, 0, ?, ?, 'Active', 0, ?)`,
            [name, email, hashPassword(password), target, todayStr(), now]
          )
        ).lastInsertRowid
      );
      await setSetting("company_name", company);
      await setSetting("base_currency", currency);
      await setSetting("company_email", email);
      await setSetting("onboarded", "1");
      await setSetting("demo_mode", demo ? "1" : "0");
      if (target > 0) {
        await run(
          `INSERT INTO goals (name, metric, period, target_amount, currency, start_date, end_date, priority, status, description, demo, created_at)
           VALUES (?, 'Total revenue', 'Monthly', ?, ?, ?, ?, 'High', 'Not Started', 'Initial monthly revenue target set during onboarding.', 0, ?)`,
          [`Monthly revenue target`, target, currency, monthStart(todayStr()), monthEnd(todayStr()), now]
        );
      }
      if (demo) await seedDemo();
    });
  } catch (err: any) {
    return { ok: false, error: err?.message ?? "Could not create the workspace." };
  }

  await setSessionCookie(userId);
  return { ok: true, message: "Workspace created." };
}

export async function login(formData: FormData): Promise<ActionResult> {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const wait = loginBlockedMinutes(email);
  if (wait > 0) return { ok: false, error: `Too many failed sign-in tries. Wait ${wait} minute${wait === 1 ? "" : "s"} and try again.` };
  const user = await get<any>("SELECT id, password_hash, status FROM users WHERE email = ?", [email]);
  if (!user) {
    recordLoginFailure(email);
    return { ok: false, error: "Email or password is not correct." };
  }
  if (user.status !== "Active") return { ok: false, error: "This account is not active. Ask the owner for access." };
  if (!verifyPassword(password, user.password_hash)) {
    recordLoginFailure(email);
    return { ok: false, error: "Email or password is not correct." };
  }
  clearLoginFailures(email);
  await setSessionCookie(user.id);
  return { ok: true };
}

export async function logout(): Promise<ActionResult> {
  await clearSessionCookie();
  return { ok: true };
}

export async function changeOwnPassword(formData: FormData): Promise<ActionResult> {
  const user = await getSession();
  if (!user) return { ok: false, error: "Sign in again to continue." };
  const current = String(formData.get("current") || "");
  const next = String(formData.get("next") || "");
  if (next.length < 8) return { ok: false, error: "The new password needs at least 8 characters." };
  const row = await get<any>("SELECT password_hash FROM users WHERE id = ?", [user.id]);
  if (!row || !verifyPassword(current, row.password_hash))
    return { ok: false, error: "Your current password is not correct." };
  await run("UPDATE users SET password_hash = ? WHERE id = ?", [hashPassword(next), user.id]);
  return { ok: true, message: "Password updated." };
}
