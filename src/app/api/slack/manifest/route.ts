import { NextResponse } from "next/server";
import { slackManifest } from "@/lib/bot";

export const dynamic = "force-dynamic";

/** Paste into api.slack.com/apps → Create New App → From an app manifest. */
export function GET() {
  return new NextResponse(JSON.stringify(slackManifest(), null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="hub-slack-manifest.json"' },
  });
}
