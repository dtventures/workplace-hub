"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { endSession, requireUser, startSession } from "@/lib/session";
import {
  createApiToken,
  deleteConnection,
  getConnection,
  getConnectionTokens,
  listConnections,
  markOnboarded,
  recordEvent,
  revokeApiToken,
  setStreamSettings,
  teamOf,
  updateProfile,
  upsertUserByEmail,
  getUser,
  isAdmin,
} from "@/lib/repo";
import { editEntryBody, getEntryFor, listEntryVersions, pruneObjects, syncDirectory } from "@/lib/memory";
import { audit, setAccess } from "@/lib/audit";
import { decideDocUpdate } from "@/lib/freshness";
import { handOverRunFiles } from "@/lib/drive";
import { getConnector, resolveStreamSettings } from "@/lib/connectors/registry";
import { runSync } from "@/lib/sync";
import { createSkill, findManagedByName, publishVersion, reviewRun, setReviewRequired, updateSkill } from "@/lib/skills";
import { parseSkillMd } from "@/lib/skill-md";
import { createWorkflow, deleteWorkflow, deliverWorkflowResult, fireTeamEvent, listWorkflows, runWorkflow, setWorkflowStatus } from "@/lib/workflows";
import { setSuggestionState, suggestWorkflows } from "@/lib/suggestions";
import { setUpHubForTeam } from "@/lib/team-setup";
import { seedSampleFiles } from "@/lib/sample-files";
import { TOOL_NAMES } from "@/lib/toolbox";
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
  timezone: z
    .string()
    .max(64)
    .optional()
    .refine((tz) => {
      if (!tz) return true;
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }),
});

export async function saveProfile(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = profileSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  updateProfile(user.id, parsed.data);
  const fresh = getUser(user.id);
  if (fresh) syncDirectory(fresh);
  if (form.get("intent") === "settings") {
    revalidatePath("/", "layout");
    return { ok: "Profile saved" };
  }
  redirect("/onboarding/tools");
}

export async function disconnect(connectorId: string) {
  const user = await requireUser();
  const c = getConnector(connectorId);
  if (c?.nango) {
    // Revoke at Nango too, so the app's credentials don't outlive the connection.
    const ref = getConnectionTokens(user.id, connectorId)?.accessToken;
    const { nangoConfigured, deleteNangoConnection } = await import("@/lib/nango");
    if (ref && nangoConfigured() && getConnection(user.id, connectorId)?.mode === "live") await deleteNangoConnection(c.nango.integration, ref);
  }
  deleteConnection(user.id, connectorId);
  pruneObjects();
  recordEvent(user, "connector.disconnected", { connector: connectorId, name: c?.name ?? connectorId });
  revalidatePath("/", "layout");
}

export async function syncNow(connectorId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    const { count, deleted } = await runSync(user, connectorId, { trigger: "manual" });
    revalidatePath("/", "layout");
    return { ok: `Synced ${count} new or changed item${count === 1 ? "" : "s"}${deleted ? `, removed ${deleted}` : ""}` };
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
      if (!v.success) continue;
      if (v.data !== "off" && s.allowedVisibilities && !s.allowedVisibilities.includes(v.data)) continue;
      next[s.id] = v.data;
    }
    setStreamSettings(user.id, c.id, next);
    try {
      await runSync(user, c.id, { trigger: "manual", full: true });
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
  setUpHubForTeam(user);
  await seedSampleFiles(user).catch((e) => console.warn("[hub] sample files:", e instanceof Error ? e.message : e));
  markOnboarded(user.id);
  recordEvent(user, "member.joined", { name: user.name, role: user.role }, "org");
  fireTeamEvent(teamOf(user), "hub.member_joined", { title: user.name, body: user.role ?? "" }, user.id);
  redirect("/hub");
}

/* ───────────── workflows ───────────── */

export async function acceptSuggestion(key: string): Promise<FormState> {
  const user = await requireUser();
  const s = suggestWorkflows(user).find((x) => x.key === key);
  if (!s) return { error: "That suggestion is no longer available" };
  createWorkflow(user, s.input);
  setSuggestionState(user, key, "accepted");
  revalidatePath("/hub");
  return { ok: `"${s.name}" is on` };
}

export async function dismissSuggestion(key: string) {
  const user = await requireUser();
  setSuggestionState(user, key, "dismissed");
  revalidatePath("/hub");
}

export async function toggleWorkflow(id: string, status: "active" | "paused") {
  const user = await requireUser();
  setWorkflowStatus(user, id, status);
  revalidatePath("/hub");
}

export async function removeWorkflow(id: string) {
  const user = await requireUser();
  deleteWorkflow(user, id);
  revalidatePath("/hub");
}

export async function runWorkflowNow(id: string): Promise<FormState> {
  const user = await requireUser();
  const w = listWorkflows(user).find((x) => x.id === id && x.owner_id === user.id);
  if (!w) return { error: "Workflow not found" };
  const ids = runWorkflow(w, "Run manually", { title: "Manual run" });
  revalidatePath("/hub");
  return { ok: ids.length ? `Queued ${ids.length} skill run${ids.length === 1 ? "" : "s"}. Results show under Results.` : "Sent to your agent's inbox" };
}

const workflowSchema = z.object({
  name: z.string().trim().min(2, "Give it a name").max(80),
  trigger_type: z.enum(["schedule", "event"]),
  freq: z.enum(["daily", "weekdays", "weekly", "biweekly", "monthly"]).optional(),
  day: z.coerce.number().int().min(0).max(28).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  event: z.string().optional(),
  skill: z.string().optional(),
  prompt: z.string().trim().min(2, "Say what should happen").max(2000),
  visibility: z.enum(["private", "team"]),
});

export async function createWorkflowAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = workflowSchema.safeParse(Object.fromEntries([...form].filter(([, v]) => v !== "")));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  try {
    createWorkflow(user, {
      name: d.name,
      description: d.prompt.slice(0, 200),
      trigger:
        d.trigger_type === "schedule"
          ? { type: "schedule", schedule: { freq: d.freq ?? "weekly", day: d.day, time: d.time ?? "09:00", tz: user.timezone || "UTC" } }
          : { type: "event", event: d.event ?? "" },
      steps: [{ skillId: d.skill || undefined, prompt: d.prompt }],
      visibility: d.visibility,
    });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't create workflow" };
  }
  revalidatePath("/hub");
  return { ok: `"${d.name}" is on` };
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

const skillSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80),
  description: z.string().trim().min(2, "Add a one-line description").max(300),
  instructions: z.string().trim().min(2, "Add instructions").max(20_000),
  triggers: z.string().trim().max(2000),
  visibility: z.enum(["team", "org"]),
});

export async function createSkillAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = skillSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const triggers = parsed.data.triggers.split("\n").map((t) => t.trim()).filter(Boolean);
  createSkill(user, { ...parsed.data, triggers: triggers.length ? triggers : [parsed.data.name] });
  revalidatePath("/hub");
  return { ok: `Skill "${parsed.data.name}" is live` };
}

/** Upload a SKILL.md. Re-uploading a skill you manage ships it as a new version. */
export async function uploadSkill(_: FormState, form: FormData): Promise<FormState & { slug?: string }> {
  const user = await requireUser();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a SKILL.md file to upload" };
  if (file.size > 200_000) return { error: "That file is over 200 KB. Skills are instructions, not data." };
  if (!/\.(md|markdown|txt)$/i.test(file.name)) return { error: "Upload a Markdown file (SKILL.md)" };
  const parsed = parseSkillMd(await file.text(), file.name);
  if ("error" in parsed) return { error: parsed.error };
  const unknown = parsed.tools.filter((t) => !TOOL_NAMES.includes(t));
  if (unknown.length) return { error: `Unknown tools: ${unknown.join(", ")}. Available: ${TOOL_NAMES.join(", ")}` };
  const visibility = form.get("visibility") === "org" ? "org" : "team";
  const existing = findManagedByName(user, parsed.name);
  if (existing) {
    const v = publishVersion(
      user,
      existing.id,
      parsed.instructions,
      `Uploaded ${file.name}`,
      parsed.triggers.length ? parsed.triggers : undefined,
      parsed.tools
    );
    revalidatePath("/hub");
    return { ok: `Shipped v${v} of "${existing.name}"`, slug: existing.slug };
  }
  const s = createSkill(user, { ...parsed, triggers: parsed.triggers.length ? parsed.triggers : [parsed.name], visibility });
  revalidatePath("/hub");
  return { ok: `Skill "${s.name}" is live`, slug: s.slug };
}

export async function saveSkillAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = String(form.get("id") ?? "");
  const list = (k: string) => form.getAll(k).map(String);
  const visibility = form.get("visibility") === "org" ? "org" : "team";
  const status = (["active", "paused", "draft"] as const).find((s) => s === form.get("status")) ?? "active";
  try {
    const res = updateSkill(user, id, {
      name: String(form.get("name") ?? ""),
      description: String(form.get("description") ?? ""),
      visibility,
      status,
      instructions: String(form.get("instructions") ?? ""),
      triggers: list("trigger"),
      tools: list("tool").filter((t) => TOOL_NAMES.includes(t)),
      changelog: String(form.get("changelog") ?? ""),
    });
    revalidatePath("/hub", "layout");
    return { ok: res.shipped ? `Saved. Shipped v${res.version}` : "Saved" };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save" };
  }
}

/** Used by the mock consent screen. */
export async function mockConnectionExists(connectorId: string) {
  const user = await requireUser();
  return Boolean(getConnection(user.id, connectorId));
}

/* ───────────── apps ───────────── */

export async function requestApp(appId: string): Promise<FormState> {
  const user = await requireUser();
  const { CATALOG } = await import("@/lib/connectors/catalog");
  const app = CATALOG.find((a) => a.id === appId);
  if (!app) return { error: "Unknown app" };
  recordEvent(user, "app.requested", { app: app.id, name: app.name }, "org");
  return { ok: `Requested ${app.name}` };
}

/* ───────────── review, doc freshness, roles, versions ───────────── */

export async function setSkillReview(skillId: string, on: boolean): Promise<FormState> {
  const user = await requireUser();
  try {
    setReviewRequired(user, skillId, on);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't change review" };
  }
  audit(user, "web", on ? "skill.review_on" : "skill.review_off", skillId);
  revalidatePath("/hub", "layout");
  return { ok: on ? "Results now wait for your approval" : "Results go straight to the requester" };
}

export async function reviewSkillRun(runId: string, decision: "approve" | "send_back", note?: string): Promise<FormState> {
  const user = await requireUser();
  try {
    const run = reviewRun(user, runId, decision, note?.slice(0, 2000));
    if (decision === "approve") {
      const requester = getUser(run.requester_id);
      if (requester) handOverRunFiles(run.id, requester);
      deliverWorkflowResult(run.id);
    }
    audit(user, "web", decision === "approve" ? "skill.run_approved" : "skill.run_sent_back", runId, { note });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save review" };
  }
  revalidatePath("/hub", "layout");
  return { ok: decision === "approve" ? "Approved and sent" : "Sent back with your note" };
}

export async function decideDocUpdateAction(id: string, decision: "approve" | "dismiss"): Promise<FormState> {
  const user = await requireUser();
  try {
    const status = decideDocUpdate(user, id, decision);
    revalidatePath("/hub", "layout");
    return { ok: status === "approved" ? "Doc updated" : decision === "approve" ? "The doc already changed, so this was dismissed" : "Dismissed" };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't update the doc" };
  }
}

export async function restoreVersion(entryId: string, version: number): Promise<FormState> {
  const user = await requireUser();
  const e = getEntryFor(user, entryId);
  if (!e || (e.owner_id !== user.id && !isAdmin(user))) return { error: "Only the owner or an admin can restore" };
  const v = listEntryVersions(user, entryId).find((x) => x.version === version);
  if (!v) return { error: "Version not found" };
  editEntryBody(user, entryId, v.body ?? "", "restore", `Restored version ${version}`);
  audit(user, "web", "doc.restored", entryId, { version });
  revalidatePath("/hub", "layout");
  return { ok: `Restored version ${version}` };
}

export async function setMemberAccess(userId: string, access: "admin" | "member"): Promise<FormState> {
  const user = await requireUser();
  try {
    setAccess(user, userId, access);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't change role" };
  }
  revalidatePath("/hub/settings");
  return { ok: "Role updated" };
}

/* ───────────── bot ───────────── */

export async function askBot(text: string): Promise<{ text: string; error?: string }> {
  const user = await requireUser();
  if (!text.trim()) return { text: "", error: "Ask something" };
  const { handleBotMessage } = await import("@/lib/bot");
  const r = await handleBotMessage(user, text.slice(0, 2000), "preview");
  revalidatePath("/hub");
  return { text: r.text };
}

/* ───────────── documents, sheets and slides ───────────── */

export async function createOfficeFileAction(kind: "doc" | "sheet" | "slides", visibility: "private" | "team" | "org" = "team") {
  const user = await requireUser();
  const { createOfficeFile } = await import("@/lib/drive");
  const title = { doc: "Untitled document", sheet: "Untitled spreadsheet", slides: "Untitled presentation" }[kind];
  const f = await createOfficeFile(user, kind, title, visibility);
  audit(user, "web", "file.created", f.id, { name: f.name });
  redirect(`/hub/drive/${f.id}`);
}

export async function saveFileContentAction(id: string, content: import("@/lib/drive").FileContent, note?: string): Promise<FormState & { version?: number }> {
  const user = await requireUser();
  const { saveFileContent } = await import("@/lib/drive");
  try {
    const f = await saveFileContent(user, id, content, note?.slice(0, 200));
    revalidatePath(`/hub/drive/${id}`);
    return { ok: `Saved version ${f.version}`, version: f.version };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save" };
  }
}

export async function restoreFileVersionAction(id: string, version: number): Promise<FormState> {
  const user = await requireUser();
  const { restoreFileVersion } = await import("@/lib/drive");
  try {
    await restoreFileVersion(user, id, version);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't restore" };
  }
  revalidatePath(`/hub/drive/${id}`);
  return { ok: `Restored version ${version}` };
}

/* ───────────── connecting apps through Nango ───────────── */

/** A Connect UI session for one app, so the browser can open Nango's sign-in. */
export async function startNangoConnect(connectorId: string): Promise<{ token?: string; connectUrl?: string; apiUrl?: string; error?: string }> {
  const user = await requireUser();
  const c = getConnector(connectorId);
  if (!c?.nango) return { error: "Unknown app" };
  try {
    const { createConnectSession, nangoConnectUrl, nangoHost } = await import("@/lib/nango");
    return { token: await createConnectSession(user, c.nango.integration), connectUrl: nangoConnectUrl(), apiUrl: nangoHost() };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't reach Nango" };
  }
}

/** Connect UI reported a new connection: verify it, save it, and run the first sync. */
export async function finishNangoConnect(connectorId: string, state: string, connectionId: string): Promise<{ returnTo?: string; error?: string }> {
  const user = await requireUser();
  const c = getConnector(connectorId);
  if (!c?.nango) return { error: "Unknown app" };
  const { completeNangoConnection } = await import("@/lib/oauth");
  let returnTo: string;
  try {
    returnTo = await completeNangoConnection(user, c, state, connectionId);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Connection failed" };
  }
  const sep = returnTo.includes("?") ? "&" : "?";
  try {
    await runSync(user, c.id, { trigger: "connect", full: true });
    revalidatePath("/", "layout");
    return { returnTo: `${returnTo}${sep}connected=${encodeURIComponent(c.name)}` };
  } catch (e) {
    return { returnTo: `${returnTo}${sep}error=${encodeURIComponent(`${c.name} connected, but the first sync failed: ${e instanceof Error ? e.message : e}`)}` };
  }
}
