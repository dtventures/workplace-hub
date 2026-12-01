"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { endSession, requireUser, startSession } from "@/lib/session";
import {
  createApiToken,
  deleteConnection,
  getConnection,
  listConnections,
  markOnboarded,
  recordEvent,
  revokeApiToken,
  setStreamSettings,
  updateProfile,
  upsertUserByEmail,
} from "@/lib/repo";
import { getConnector, resolveStreamSettings } from "@/lib/connectors/registry";
import { syncConnector } from "@/lib/intake";
import { createFactory } from "@/lib/factories";
import type { StreamSetting } from "@/lib/connectors/types";

export type FormState = { error?: string; ok?: string; token?: string } | undefined;

const signInSchema = z.object({
  email: z.email("Enter a valid work email"),
  name: z.string().trim().min(1, "Tell us your name").max(80),
});

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const parsed = signInSchema.safeParse({ email: form.get("email"), name: form.get("name") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const user = upsertUserByEmail(parsed.data.email.toLowerCase(), parsed.data.name);
  await startSession(user.id);
  redirect(user.onboarded_at ? "/hub" : "/onboarding/profile");
}

export async function signOut() {
  await endSession();
  redirect("/signin");
}

const profileSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  role: z.string().trim().min(1, "Role is required").max(80),
  team: z.string().trim().min(1, "Team is required").max(60),
});

export async function saveProfile(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = profileSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  updateProfile(user.id, parsed.data);
  redirect("/onboarding/tools");
}

export async function disconnect(connectorId: string) {
  const user = await requireUser();
  const c = getConnector(connectorId);
  deleteConnection(user.id, connectorId);
  recordEvent(user, "connector.disconnected", { connector: connectorId, name: c?.name ?? connectorId });
  revalidatePath("/", "layout");
}

export async function syncNow(connectorId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    const { count } = await syncConnector(user, connectorId);
    revalidatePath("/", "layout");
    return { ok: `Synced ${count} items` };
  } catch (e) {
    revalidatePath("/", "layout");
    return { error: e instanceof Error ? e.message : "Sync failed" };
  }
}

const SETTING = z.enum(["off", "private", "team", "org"]);

export async function saveSharing(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const errors: string[] = [];
  for (const conn of listConnections(user.id)) {
    const c = getConnector(conn.connector_id);
    if (!c) continue;
    const next: Record<string, StreamSetting> = { ...resolveStreamSettings(c, conn.stream_settings) };
    for (const s of c.streams) {
      const v = SETTING.safeParse(form.get(`${c.id}:${s.id}`));
      if (v.success) next[s.id] = v.data;
    }
    setStreamSettings(user.id, c.id, next);
    try {
      await syncConnector(user, c.id);
    } catch (e) {
      errors.push(`${c.name}: ${e instanceof Error ? e.message : "sync failed"}`);
    }
  }
  revalidatePath("/", "layout");
  if (form.get("intent") === "hub") return errors.length ? { error: errors.join("; ") } : { ok: "Sharing updated" };
  if (errors.length) return { error: errors.join("; ") };
  redirect("/onboarding/review");
}

export async function finishOnboarding() {
  const user = await requireUser();
  markOnboarded(user.id);
  recordEvent(user, "member.joined", { name: user.name, role: user.role }, "org");
  redirect("/hub");
}

export async function createToken(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const name = String(form.get("name") ?? "").trim() || "My agent";
  const token = createApiToken(user.id, name.slice(0, 60));
  revalidatePath("/hub");
  return { token, ok: `Created token for "${name}"` };
}

export async function revokeToken(id: string) {
  const user = await requireUser();
  revokeApiToken(user.id, id);
  revalidatePath("/hub");
}

const factorySchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80),
  description: z.string().trim().min(2, "Add a one-line description").max(300),
  instructions: z.string().trim().min(2, "Add instructions").max(20_000),
  triggers: z.string().trim().max(2000),
  visibility: z.enum(["team", "org"]),
});

export async function createFactoryAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = factorySchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const triggers = parsed.data.triggers.split("\n").map((t) => t.trim()).filter(Boolean);
  createFactory(user, { ...parsed.data, triggers: triggers.length ? triggers : [parsed.data.name] });
  revalidatePath("/hub");
  return { ok: `Factory "${parsed.data.name}" is live` };
}

/** Used by the mock consent screen. */
export async function mockConnectionExists(connectorId: string) {
  const user = await requireUser();
  return Boolean(getConnection(user.id, connectorId));
}
