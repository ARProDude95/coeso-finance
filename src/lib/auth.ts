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

function secret(): string {
  let s = setting("auth_secret", "");
  if (!s) {
    s = crypto.randomBytes(32).toString("hex");
    setSetting("auth_secret", s);
  }
  return s;
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createToken(userId: number): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + 1000 * 60 * 60 * 24 * 14 })
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function readToken(token: string): number | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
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
  const uid = readToken(token);
  if (!uid) return null;
  const user = get<SessionUser>(
    "SELECT id, name, email, role, team_id, status FROM users WHERE id = ?",
    [uid]
  );
  if (!user || user.status !== "Active") return null;
  return user;
}

export async function setSessionCookie(userId: number) {
  const store = await cookies();
  store.set(SESSION_COOKIE, createToken(userId), {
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
