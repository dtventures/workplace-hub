import "server-only";
import { getConnector, enabledStreams, resolveStreamSettings } from "./connectors/registry";
import { locationFor } from "./routing";
import { freshAccessToken } from "./oauth";
import {
  getConnection,
  pruneEntries,
  recordEvent,
  setConnectionStatus,
  teamOf,
  type User,
} from "./repo";
import type { ConnectorDefinition, ContextItemInput, StreamSetting, Visibility } from "./connectors/types";
import { eventsForItem } from "./events-catalog";
import { fireEvent } from "./workflows";
import { pruneObjects, saveToMemory } from "./memory";

/**
 * Intake: pull context from a connected tool, route each item to its location
 * in the shared store according to the employee's sharing choices, and announce it live.
 */
export async function syncConnector(user: User, connectorId: string): Promise<{ count: number }> {
  const c = getConnector(connectorId);
  const conn = getConnection(user.id, connectorId);
  if (!c || !conn) throw new Error("Not connected");

  const settings = resolveStreamSettings(c, conn.stream_settings);
  // A stream switched on after connecting may need scopes the token doesn't have yet.
  const granted = new Set((conn.scopes ?? "").split(/[\s,]+/).filter(Boolean));
  const missing = conn.mode === "live"
    ? c.streams.filter((s) => settings[s.id] !== "off" && s.scopes?.some((sc) => !granted.has(sc)))
    : [];
  const streams = enabledStreams(settings).filter((id) => !missing.some((s) => s.id === id));
  setConnectionStatus(user.id, c.id, "syncing");
  recordEvent(user, "sync.started", { connector: c.id, name: c.name });

  try {
    const items =
      conn.mode === "mock"
        ? c.mock(user, { streams }).items
        : await c.fetchContext(await freshAccessToken(user, c), { streams });

    const keep: string[] = [];
    const routed: Record<string, number> = {};
    for (const item of items) {
      const saved = ingestItem(user, c, settings, item, Boolean(conn.last_synced_at));
      if (!saved) continue;
      keep.push(saved.id);
      routed[saved.location] = (routed[saved.location] ?? 0) + 1;
    }
    pruneEntries(user.id, c.id, keep);
    pruneObjects();
    if (missing.length) {
      const msg = `Reconnect ${c.name} to grant access for: ${missing.map((s) => s.label).join(", ")}`;
      setConnectionStatus(user.id, c.id, "error", msg);
      recordEvent(user, "sync.completed", { connector: c.id, name: c.name, count: keep.length, routed, needsReconnect: true });
      return { count: keep.length };
    }
    setConnectionStatus(user.id, c.id, "connected");
    recordEvent(user, "sync.completed", { connector: c.id, name: c.name, count: keep.length, routed });
    return { count: keep.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    setConnectionStatus(user.id, c.id, "error", message);
    recordEvent(user, "sync.failed", { connector: c.id, name: c.name, error: message });
    throw err;
  }
}

/**
 * Route one item from an app into Memory by the person's sharing choice for its stream, and
 * map it onto the ontology. Returns null when that stream is off. Shared by full syncs,
 * incremental syncs and webhook pushes, so every change is organized the same way.
 */
export function ingestItem(
  user: User,
  c: ConnectorDefinition,
  settings: Record<string, StreamSetting>,
  item: ContextItemInput,
  announce: boolean
): { id: string; created: boolean; location: string } | null {
  const setting = settings[item.stream];
  if (!setting || setting === "off") return null;
  const def = c.streams.find((s) => s.id === item.stream);
  const visibility = setting as Visibility;
  const location = locationFor({ visibility, area: def?.area ?? item.stream, source: c.id, handle: user.handle, team: teamOf(user) });
  const saved = saveToMemory(user, {
    visibility,
    location,
    source: "connector",
    connectorId: c.id,
    stream: item.stream,
    externalId: item.externalId,
    kind: item.kind,
    title: item.title,
    body: item.body,
    url: item.url,
    author: item.author,
    occurredAt: item.occurredAt,
    refs: item.refs,
  });
  // New items fire event-driven workflows, except on the very first sync (that's history, not news).
  if (saved.created && announce) for (const ev of eventsForItem(c.id, item.stream, item.kind)) fireEvent(user, ev, { title: item.title, body: item.body, url: item.url });
  return { ...saved, location };
}
