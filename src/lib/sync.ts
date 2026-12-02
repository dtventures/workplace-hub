import "server-only";
import { db } from "./db";
import { enabledStreams, getConnector, resolveStreamSettings } from "./connectors/registry";
import { freshAccessToken } from "./oauth";
import { allConnections, connectionsByExternalRef, getConnection, getUser, markFullSync, recordEvent, setConnectionStatus, type Connection, type User } from "./repo";
import { ingestItem, syncConnector } from "./intake";
import { pruneObjects } from "./memory";
import type { SyncSpec } from "./connectors/types";

/**
 * Continuous sync. Apps that can tell us something changed (webhooks, directly or forwarded by
 * Nango) trigger a pull right away; everything else is pulled on a schedule. Pulls are
 * incremental: each stream keeps a cursor, so a run asks the app only for what changed and
 * applies explicit deletes. Once a day an incremental app also gets a full pass that sweeps
 * anything the app no longer has (mark and sweep, skipped if the pass fails partway).
 * Connectors without a sync spec re-sync everything on the schedule.
 */

const INTERVAL_MS: Record<SyncSpec["schedule"], number> = { "5m": 5 * 6e4, "15m": 15 * 6e4, "1h": 36e5, "1d": 864e5 };
const FULL_EVERY_MS = 864e5;
const MAX_PAGES = 50;

const running = new Set<string>();
const queued = new Map<string, NodeJS.Timeout>();
const keyOf = (userId: string, connectorId: string) => `${userId}:${connectorId}`;

function loadState(connectionId: string, stream: string): unknown {
  const r = db.prepare("SELECT state FROM sync_state WHERE connection_id = ? AND stream = ?").get(connectionId, stream) as { state: string | null } | undefined;
  return r?.state ? JSON.parse(r.state) : {};
}
function saveState(connectionId: string, stream: string, state: unknown) {
  db.prepare(
    "INSERT INTO sync_state (connection_id, stream, state) VALUES (?, ?, ?) ON CONFLICT (connection_id, stream) DO UPDATE SET state = excluded.state, updated_at = datetime('now')"
  ).run(connectionId, stream, JSON.stringify(state ?? {}));
}

export function syncStates(connectionId: string): { stream: string; state: unknown; updated_at: string }[] {
  return (db.prepare("SELECT stream, state, updated_at FROM sync_state WHERE connection_id = ?").all(connectionId) as { stream: string; state: string; updated_at: string }[]).map((r) => ({
    ...r,
    state: JSON.parse(r.state || "{}"),
  }));
}

export type SyncTrigger = "manual" | "schedule" | "push" | "connect";

/** Run one sync now. `full` re-reads everything and sweeps what's gone. */
export async function runSync(user: User, connectorId: string, { trigger = "manual", full = false }: { trigger?: SyncTrigger; full?: boolean } = {}): Promise<{ count: number; deleted: number }> {
  const c = getConnector(connectorId);
  const conn = getConnection(user.id, connectorId);
  if (!c || !conn) throw new Error("Not connected");
  const key = keyOf(user.id, c.id);
  if (running.has(key)) return { count: 0, deleted: 0 };
  running.add(key);
  try {
    if (conn.mode === "mock" || !c.sync) return { ...(await syncConnector(user, c.id)), deleted: 0 };
    return await incremental(user, c.id, conn, trigger, full || !conn.last_full_sync_at);
  } finally {
    running.delete(key);
  }
}

async function incremental(user: User, connectorId: string, conn: Connection, trigger: SyncTrigger, full: boolean) {
  const c = getConnector(connectorId)!;
  const spec = c.sync!;
  const settings = resolveStreamSettings(c, conn.stream_settings);
  const streams = enabledStreams(settings);
  setConnectionStatus(user.id, c.id, "syncing");
  recordEvent(user, "sync.started", { connector: c.id, name: c.name, trigger, mode: full ? "full" : "incremental" });
  let count = 0;
  let deleted = 0;
  try {
    const token = await freshAccessToken(user, c);
    for (const stream of streams) {
      let state = full ? {} : loadState(conn.id, stream);
      const seen: string[] = [];
      let complete = false;
      for (let page = 0; page < MAX_PAGES; page++) {
        const res = await spec.execute(token, { stream, state, full });
        for (const ch of res.changes) {
          if (ch.type === "upsert") {
            const saved = ingestItem(user, c, settings, ch.item, Boolean(conn.last_synced_at));
            if (saved) (seen.push(saved.id), count++);
          } else {
            deleted += db.prepare("DELETE FROM entries WHERE owner_id = ? AND connector_id = ? AND external_id = ?").run(user.id, c.id, ch.externalId).changes as number;
          }
        }
        state = res.nextState;
        // Save progress after every page: a run that stops halfway picks up where it left off.
        saveState(conn.id, stream, state);
        if (!res.hasMore) {
          complete = true;
          break;
        }
      }
      if (full && complete) {
        const ph = seen.map(() => "?").join(",") || "''";
        deleted += db.prepare(`DELETE FROM entries WHERE owner_id = ? AND connector_id = ? AND stream = ? AND id NOT IN (${ph})`).run(user.id, c.id, stream, ...seen).changes as number;
      }
    }
    // Streams switched off since the last run take their items with them.
    const on = streams.map(() => "?").join(",") || "''";
    deleted += db.prepare(`DELETE FROM entries WHERE owner_id = ? AND connector_id = ? AND stream NOT IN (${on})`).run(user.id, c.id, ...streams).changes as number;
    pruneObjects();
    setConnectionStatus(user.id, c.id, "connected");
    if (full) markFullSync(user.id, c.id);
    recordEvent(user, "sync.completed", { connector: c.id, name: c.name, count, deleted, trigger, mode: full ? "full" : "incremental" });
    return { count, deleted };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    setConnectionStatus(user.id, c.id, "error", message);
    recordEvent(user, "sync.failed", { connector: c.id, name: c.name, error: message, trigger });
    throw err;
  }
}

/** A push from an app: pull its changes a moment later, coalescing bursts of webhooks into one run. */
export function queueSync(userId: string, connectorId: string, trigger: SyncTrigger = "push", delayMs = 3000) {
  const key = keyOf(userId, connectorId);
  clearTimeout(queued.get(key));
  queued.set(
    key,
    setTimeout(() => {
      queued.delete(key);
      const user = getUser(userId);
      if (user) runSync(user, connectorId, { trigger }).catch((e) => console.warn(`[sync] ${connectorId} push sync failed:`, e.message));
    }, delayMs)
  );
}

/** Webhook for a Nango connection id: sync whoever owns it. */
export function queueSyncForExternal(ref: string) {
  const conns = connectionsByExternalRef(ref);
  for (const c of conns) queueSync(c.user_id, c.connector_id);
  return conns.length;
}

/** Webhook for an app connected the native way: sync every live connection to it. */
export function queueSyncForConnector(connectorId: string) {
  const conns = allConnections().filter((c) => c.connector_id === connectorId && c.mode === "live");
  for (const c of conns) queueSync(c.user_id, c.connector_id);
  return conns.length;
}

const age = (ts: string | null | undefined) => (ts ? Date.now() - new Date(ts.replace(" ", "T") + "Z").getTime() : Infinity);

/** Called by the scheduler every 30 seconds: start whatever is due, in the background. */
export function runDueSyncs() {
  const fallback = (process.env.SYNC_INTERVAL as SyncSpec["schedule"]) || "1h";
  for (const conn of allConnections()) {
    if (conn.mode !== "live") continue;
    const c = getConnector(conn.connector_id);
    if (!c) continue;
    const every = INTERVAL_MS[c.sync?.schedule ?? fallback] ?? INTERVAL_MS["1h"];
    const stuck = conn.status === "syncing" && age(conn.last_synced_at) > 30 * 6e4;
    if (conn.status === "syncing" && !stuck) continue;
    if (running.has(keyOf(conn.user_id, conn.connector_id))) continue;
    const full = Boolean(c.sync) && age(conn.last_full_sync_at) > FULL_EVERY_MS;
    if (age(conn.last_synced_at) < every && !full) continue;
    const user = getUser(conn.user_id);
    if (!user) continue;
    runSync(user, conn.connector_id, { trigger: "schedule", full }).catch((e) => console.warn(`[sync] ${conn.connector_id} scheduled sync failed:`, e.message));
  }
}

/** How each app stays current, for the Apps screen and agents. */
export function syncPlan(connectorId: string) {
  const c = getConnector(connectorId);
  if (!c) return null;
  const fallback = (process.env.SYNC_INTERVAL as SyncSpec["schedule"]) || "1h";
  return {
    mode: c.sync ? "incremental" : "full",
    schedule: c.sync?.schedule ?? fallback,
    push: Boolean(c.sync?.push || ["github", "linear", "jira"].includes(c.id)),
  };
}
