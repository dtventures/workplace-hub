import { after, NextResponse } from "next/server";
import { firstTime, replyInSlack, verifySlackSignature } from "@/lib/bot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Payload =
  | { type: "url_verification"; challenge: string }
  | {
      type: "event_callback";
      event_id: string;
      event: { type: string; user?: string; bot_id?: string; subtype?: string; text?: string; channel: string; channel_type?: string; ts: string; thread_ts?: string };
    };

/** Slack Events API: @Hub mentions in channels and direct messages to the bot. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySlackSignature(raw, req.headers.get("x-slack-request-timestamp"), req.headers.get("x-slack-signature"), process.env.SLACK_SIGNING_SECRET ?? ""))
    return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  const body = JSON.parse(raw) as Payload;
  if (body.type === "url_verification") return NextResponse.json({ challenge: body.challenge });
  if (body.type === "event_callback" && firstTime(body.event_id)) {
    const e = body.event;
    const forUs = e.type === "app_mention" || (e.type === "message" && e.channel_type === "im");
    // Ignore bots (including ourselves) and edits/joins, so the bot never talks to itself.
    if (forUs && e.user && !e.bot_id && !e.subtype && e.text) {
      const evt = { user: e.user, text: e.text, channel: e.channel, ts: e.ts, thread_ts: e.thread_ts };
      // Slack wants an answer within 3 seconds; reply after acknowledging.
      after(() => replyInSlack(evt).catch((err) => console.warn("[slack bot]", err instanceof Error ? err.message : err)));
    }
  }
  return new Response(null, { status: 200 });
}
