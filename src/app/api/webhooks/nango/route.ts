import { NextResponse } from "next/server";
import { connectors } from "@/lib/connectors/registry";
import { verifyNangoWebhook } from "@/lib/nango";
import { saveNangoConnection } from "@/lib/oauth";
import { getUser } from "@/lib/repo";
import { queueSync, queueSyncForExternal } from "@/lib/sync";

export const dynamic = "force-dynamic";

/**
 * POST /api/webhooks/nango  Set this as the webhook URL in your Nango environment.
 * - auth: a new connection (also saves it when the person closed the tab before we could).
 * - forward: the app itself pushed a change (HubSpot, Salesforce, Zendesk…), forwarded by Nango.
 * - sync: a Nango-side sync finished.
 * Pushes trigger an incremental pull for that connection, so changes land in Memory in seconds.
 */
export async function POST(req: Request) {
  const body = await req.text();
  if (!verifyNangoWebhook(body, Object.fromEntries(req.headers))) return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  const ev = JSON.parse(body) as {
    type: "auth" | "forward" | "sync" | string;
    connectionId?: string;
    providerConfigKey?: string;
    success?: boolean;
    operation?: string;
    endUser?: { endUserId?: string } | null;
  };
  const integration = ev.providerConfigKey;
  if (ev.type === "auth" && ev.success && ev.connectionId && ev.endUser?.endUserId && ev.operation === "creation") {
    const user = getUser(ev.endUser.endUserId);
    const c = user && connectors.find((x) => x.nango?.integration === integration);
    if (user && c) {
      saveNangoConnection(user, c, ev.connectionId);
      queueSync(user.id, c.id, "connect", 0);
    }
    return NextResponse.json({ ok: true });
  }
  if ((ev.type === "forward" || ev.type === "sync") && ev.connectionId) return NextResponse.json({ ok: true, queued: queueSyncForExternal(ev.connectionId) });
  return NextResponse.json({ ok: true, ignored: ev.type });
}
