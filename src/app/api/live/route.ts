import { currentUser } from "@/lib/session";
import { join, leave, listPresence, subscribe, type HubEvent } from "@/lib/bus";
import { teamOf } from "@/lib/repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Server-sent events: presence plus team/org activity, live. The multiplayer layer.
 * Clients reconnect automatically (EventSource), so a dropped connection heals itself.
 */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const team = teamOf(user);
  const where = new URL(req.url).searchParams.get("where") ?? "hub";
  const enc = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          cleanup();
        }
      };
      const unsub = subscribe((e: HubEvent) => {
        if (e.type === "presence") send("presence", e.payload.online);
        else if (e.team === null || e.team === team) send("activity", e);
      });
      join({ userId: user.id, name: user.name, handle: user.handle, team, role: user.role, where, since: new Date().toISOString() });
      send("presence", listPresence());
      const ping = setInterval(() => send("ping", Date.now()), 25_000);
      let done = false;
      cleanup = () => {
        if (done) return;
        done = true;
        clearInterval(ping);
        unsub();
        leave(user.id);
        try {
          controller.close();
        } catch {}
      };
      req.signal.addEventListener("abort", cleanup);
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
