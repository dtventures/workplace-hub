import { after, NextResponse } from "next/server";
import { answerSlashCommand, verifySlackSignature } from "@/lib/bot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The /hub slash command. Acknowledges at once, then answers privately via response_url. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySlackSignature(raw, req.headers.get("x-slack-request-timestamp"), req.headers.get("x-slack-signature"), process.env.SLACK_SIGNING_SECRET ?? ""))
    return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  const form = new URLSearchParams(raw);
  const p = { user_id: form.get("user_id") ?? "", text: form.get("text") ?? "", response_url: form.get("response_url") ?? "" };
  if (!p.response_url.startsWith("https://hooks.slack.com/")) return NextResponse.json({ error: "Bad response_url" }, { status: 400 });
  after(() => answerSlashCommand(p).catch((err) => console.warn("[slack bot]", err instanceof Error ? err.message : err)));
  return NextResponse.json({ response_type: "ephemeral", text: "Looking in Memory…" });
}
