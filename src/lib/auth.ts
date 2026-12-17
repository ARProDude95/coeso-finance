import { cookies } from "next/headers";
import crypto from "node:crypto";
import { get, setting, setSetting } from "./db";
import type { Role } from "./types";

export const SESSION_COOKIE = "coeso_session";

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  role: Role;
  team_id: number | null;
  status: string;
};

let secretCache: string | null = null;

async function secret(): Promise<string> {
  // A fixed env secret keeps sessions valid when the database file is replaced.
  if (process.env.COESO_AUTH_SECRET) return process.env.COESO_AUTH_SECRET;
  if (secretCache) return secretCache;
  let s = await setting("auth_secret", "");
  if (!s) {
    s = crypto.randomBytes(32).toString("hex");
    await setSetting("auth_secret", s);
  }
  secretCache = s;
  return s;
}

async function sign(payload: string): Promise<string> {
  return crypto.createHmac("sha256", await secret()).update(payload).digest("base64url");
}

export async function createToken(userId: number): Promise<string> {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + 1000 * 60 * 60 * 24 * 14 })
  ).toString("base64url");
  return `${payload}.${await sign(payload)}`;
}

async function readToken(token: string): Promise<number | null> {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = await sign(payload);
  if (
    expected.length !== sig.length ||
    !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))
  )
    return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!data.exp || data.exp < Date.now()) return null;
    return data.uid as number;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const uid = await readToken(token);
  if (!uid) return null;
  const user = await get<SessionUser>(
    "SELECT id, name, email, role, team_id, status FROM users WHERE id = ?",
    [uid]
  );
  if (!user || user.status !== "Active") return null;
  return user;
}

export async function setSessionCookie(userId: number) {
  const store = await cookies();
  store.set(SESSION_COOKIE, await createToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 14,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

// Simple sign-in attempt limit per email: 5 failures in 15 minutes locks for 15 minutes.
type LoginAttempt = { count: number; first: number; until?: number };

declare global {
  // eslint-disable-next-line no-var
  var __coesoLoginAttempts: Map<string, LoginAttempt> | undefined;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;

function loginAttempts(): Map<string, LoginAttempt> {
  if (!global.__coesoLoginAttempts) global.__coesoLoginAttempts = new Map();
  return global.__coesoLoginAttempts;
}

export function loginBlockedMinutes(email: string): number {
  const map = loginAttempts();
  const now = Date.now();
  const a = map.get(email);
  if (!a) return 0;
  if (a.until) {
    if (a.until > now) return Math.ceil((a.until - now) / 60000);
    map.delete(email);
    return 0;
  }
  if (now - a.first > LOGIN_WINDOW_MS) map.delete(email);
  return 0;
}

export function recordLoginFailure(email: string) {
  const map = loginAttempts();
  const now = Date.now();
  let a = map.get(email);
  if (!a || now - a.first > LOGIN_WINDOW_MS) a = { count: 0, first: now };
  a.count += 1;
  if (a.count >= LOGIN_MAX_FAILURES) a.until = now + LOGIN_WINDOW_MS;
  map.set(email, a);
  if (map.size > 5000) {
    for (const [k, v] of map) if (now - v.first > LOGIN_WINDOW_MS) map.delete(k);
  }
}

export function clearLoginFailures(email: string) {
  loginAttempts().delete(email);
}
