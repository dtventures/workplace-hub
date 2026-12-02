import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "./env";
import { sign, unsign } from "./crypto";
import { getUser, type User } from "./repo";

/**
 * Minimal signed-cookie session. The sign-in method itself (email today) is isolated in
 * app/signin so it can be swapped for Google/Okta SSO without touching anything else.
 */
const COOKIE = "hub_session";
const MAX_AGE = 60 * 60 * 24 * 30;

export async function startSession(userId: string) {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  (await cookies()).set(COOKIE, sign(`${userId}:${exp}`, env.appSecret), {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProd,
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  const value = raw && unsign(raw, env.appSecret);
  if (!value) return null;
  const [id, exp] = value.split(":");
  if (Number(exp) < Date.now() / 1000) return null;
  return getUser(id) ?? null;
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/signin");
  return user;
}
