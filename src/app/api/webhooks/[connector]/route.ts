import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { queueSyncForConnector } from "@/lib/sync";

export const dynamic = "force-dynamic";

const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const hmac = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("hex");

/**
 * POST /api/webhooks/:connector  Push endpoint for apps connected natively. Point the app's
 * webhook here with a shared secret; each verified call pulls that app's changes right away.
 * - github: X-Hub-Signature-256 with GITHUB_WEBHOOK_SECRET
 * - linear: Linear-Signature with LINEAR_WEBHOOK_SECRET
 * - jira (and anything else): ?secret=<CONNECTOR>_WEBHOOK_SECRET in the URL
 */
export async function POST(req: Request, { params }: { params: Promise<{ connector: string }> }) {
  const connector = (await params).connector;
  const secret = process.env[`${connector.toUpperCase()}_WEBHOOK_SECRET`];
  if (!secret) return NextResponse.json({ error: `Set ${connector.toUpperCase()}_WEBHOOK_SECRET to accept pushes from ${connector}` }, { status: 404 });
  const body = await req.text();
  const ok =
    connector === "github"
      ? safeEq(req.headers.get("x-hub-signature-256") ?? "", `sha256=${hmac(secret, body)}`)
      : connector === "linear"
        ? safeEq(req.headers.get("linear-signature") ?? "", hmac(secret, body))
        : safeEq(new URL(req.url).searchParams.get("secret") ?? "", secret);
  if (!ok) return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  return NextResponse.json({ ok: true, queued: queueSyncForConnector(connector) });
}
