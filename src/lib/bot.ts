import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { env } from "./env";
import { recordEvent, teamOf, type User } from "./repo";
import { saveToMemory, searchMemory, type SearchHit } from "./memory";
import { matchSkills } from "./skills";
import { audit } from "./audit";

/**
 * The Hub bot: the same Memory, answered where people already talk. In Slack, mention @Hub in a
 * channel, DM it, or use /hub. It answers as the person who asked (matched by their Slack email),
 * so it never shows anyone something they couldn't open in the hub.
 *
 *   @Hub where is the Northwind migration plan?   → answer from Memory, with links
 *   /hub save Deploys now use make ship            → saved to your team's knowledge
 *   /hub skill make a deck for the Q1 review       → the shared skill for it, if one exists
 */

export const slackBotConfigured = () => Boolean(process.env.SLACK_BOT_TOKEN && process.env.SLACK_SIGNING_SECRET);

/* ───────────── request verification ───────────── */

/** Slack signs every request: v0=HMAC_SHA256(secret, "v0:{timestamp}:{raw body}"). */
export function verifySlackSignature(rawBody: string, timestamp: string | null, signature: string | null, secret: string, now = Date.now()) {
  if (!timestamp || !signature || !secret) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > 60 * 5) return false; // replay window
  const expected = "v0=" + createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/* ───────────── answering ───────────── */

export interface BotReply {
  text: string;
  hits: SearchHit[];
}

const link = (h: SearchHit) => (h.kind === "object" ? `${env.appUrl}/hub/memory/${h.id}` : h.url?.startsWith("http") ? h.url : `${env.appUrl}/hub?db=items&iq=${encodeURIComponent(h.title)}`);

/** Handle one message to the bot as `user`. Works the same from Slack, the hub's preview, or tests. */
export async function handleBotMessage(user: User, raw: string, via: "slack" | "preview" = "slack"): Promise<BotReply> {
  const text = raw.replace(/<@[A-Z0-9]+>/g, "").trim();
  const [cmd, ...rest] = text.split(/\s+/);
  const arg = rest.join(" ").trim();

  if (!text || /^help$/i.test(text)) {
    return {
      hits: [],
      text: "Ask me anything in Memory, like *where is the Northwind migration plan?*\n• `save <note>` saves it to your team's knowledge\n• `skill <task>` finds the shared skill for a task",
    };
  }

  if (/^save$/i.test(cmd) && arg) {
    const location = `teams/${teamOf(user)}/knowledge/slack`;
    saveToMemory(user, {
      visibility: "team",
      location,
      source: "agent",
      connectorId: "bot",
      externalId: randomUUID(),
      kind: "memory",
      title: arg.slice(0, 120),
      body: arg,
      author: user.name,
      occurredAt: new Date().toISOString(),
    });
    recordEvent(user, "context.written", { title: arg.slice(0, 120), location, via: "Slack bot" });
    audit(user, "slack", "bot.saved", location, { title: arg.slice(0, 120) });
    return { hits: [], text: `Saved to \`${location}\`. Your team and their agents can find it now.` };
  }

  if (/^skill$/i.test(cmd) && arg) {
    const [m] = matchSkills(user, arg);
    audit(user, "slack", "bot.skill_match", null, { task: arg.slice(0, 200) });
    return m
      ? { hits: [], text: `*${m.skill.name}* handles that: ${m.skill.description}\n<${env.appUrl}/hub/skills/${m.skill.slug}|Open the skill>` }
      : { hits: [], text: "No shared skill does that yet. If it comes up again, turn it into one in the hub's Skills tab." };
  }

  const hits = (await searchMemory(user, text, { limit: 5 })).filter((h) => h.score > 0.15);
  audit(user, via === "slack" ? "slack" : "web", "bot.asked", null, { query: text.slice(0, 200), results: hits.length });
  if (!hits.length) return { hits, text: `I couldn't find anything you can see about "${text}". Try other words, or \`save\` it so the next person finds it.` };
  const summary = process.env.ANTHROPIC_API_KEY ? await summarize(text, hits).catch(() => null) : null;
  const list = hits.map((h) => `• <${link(h)}|${h.title}>${h.snippet ? ` · ${h.snippet.slice(0, 120)}` : ""}`).join("\n");
  return { hits, text: summary ? `${summary}\n\n${list}` : `Here's what I found:\n${list}` };
}

/** With ANTHROPIC_API_KEY set, a two-sentence answer written only from the results the asker can see. */
async function summarize(question: string, hits: SearchHit[]): Promise<string | null> {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const res = await new Anthropic().beta.messages.create({
    model: process.env.BOT_MODEL || "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low" },
    system: "Answer the question in at most two sentences using only the search results given. If they don't answer it, say so. Plain text, no lists.",
    messages: [{ role: "user", content: `Question: ${question}\n\nResults:\n${hits.map((h, i) => `${i + 1}. ${h.title}: ${h.snippet}`).join("\n")}` }],
  });
  if (res.stop_reason === "refusal") return null;
  return res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim() || null;
}

/* ───────────── Slack plumbing ───────────── */

async function slack<T>(method: string, body: Record<string, unknown>): Promise<T> {
  const r = await fetch(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}`, "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  const j = (await r.json()) as T & { ok: boolean; error?: string };
  if (!j.ok) throw new Error(`Slack ${method}: ${j.error}`);
  return j;
}

/** Slack user → hub user, by email (needs the users:read.email scope). Cached per process. */
const people = new Map<string, string | null>();
export async function hubUserForSlack(slackUserId: string): Promise<User | null> {
  if (!people.has(slackUserId)) {
    const info = await slack<{ user?: { profile?: { email?: string } } }>("users.info", { user: slackUserId }).catch(() => null);
    const email = info?.user?.profile?.email?.toLowerCase();
    const row = email ? (db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined) : undefined;
    people.set(slackUserId, row?.id ?? null);
  }
  const id = people.get(slackUserId);
  return id ? ((db.prepare("SELECT * FROM users WHERE id = ?").get(id) as unknown as User) ?? null) : null;
}

const notLinked = () => `I don't know who you are in the hub yet. Sign in at ${env.appUrl} with the same email you use in Slack, then ask again.`;

export async function replyInSlack(evt: { user: string; text: string; channel: string; ts: string; thread_ts?: string }) {
  const user = await hubUserForSlack(evt.user);
  const reply = user ? await handleBotMessage(user, evt.text) : { text: notLinked() };
  await slack("chat.postMessage", { channel: evt.channel, thread_ts: evt.thread_ts ?? evt.ts, text: reply.text, unfurl_links: false });
}

export async function answerSlashCommand(p: { user_id: string; text: string; response_url: string }) {
  const user = await hubUserForSlack(p.user_id);
  const reply = user ? await handleBotMessage(user, p.text) : { text: notLinked() };
  await fetch(p.response_url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ response_type: "ephemeral", text: reply.text }) });
}

/** Slack retries events it thinks we missed; answer each one once. */
const seen = new Set<string>();
export function firstTime(eventId: string) {
  if (seen.has(eventId)) return false;
  seen.add(eventId);
  if (seen.size > 5000) seen.delete(seen.values().next().value!);
  return true;
}

/** App manifest for api.slack.com/apps → Create from manifest. */
export function slackManifest() {
  return {
    display_information: { name: "Hub", description: "Ask your company's Memory from Slack", background_color: "#18181b" },
    features: {
      bot_user: { display_name: "Hub", always_online: true },
      app_home: { messages_tab_enabled: true, messages_tab_read_only_enabled: false },
      slash_commands: [{ command: "/hub", url: `${env.appUrl}/api/slack/commands`, description: "Ask Memory, save a note, or find a skill", usage_hint: "[question] | save [note] | skill [task]" }],
    },
    oauth_config: { scopes: { bot: ["app_mentions:read", "chat:write", "commands", "im:history", "users:read", "users:read.email"] } },
    settings: {
      event_subscriptions: { request_url: `${env.appUrl}/api/slack/events`, bot_events: ["app_mention", "message.im"] },
      org_deploy_enabled: false,
      socket_mode_enabled: false,
    },
  };
}
