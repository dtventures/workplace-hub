import "server-only";
import { NextResponse } from "next/server";
import { currentUser } from "./session";
import { userForApiToken, type User } from "./repo";

/**
 * Agents authenticate with `Authorization: Bearer hub_…` (personal access token);
 * the browser falls back to the session cookie.
 */
export async function apiUser(req: Request): Promise<User | null> {
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) return userForApiToken(auth.slice(7).trim()) ?? null;
  return currentUser();
}

export const unauthorized = () =>
  NextResponse.json({ error: "Unauthorized. Send Authorization: Bearer <hub token>." }, { status: 401 });

export const badRequest = (error: string, status = 400) => NextResponse.json({ error }, { status });
