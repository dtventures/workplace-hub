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
  upsertEntry,
  type User,
} from "./repo";
import type { Visibility } from "./connectors/types";

/**
 * Intake: pull context from a connected tool, route each item to its location
 * in the shared store according to the employee's sharing choices, and announce it live.
 */
export async function syncConnector(user: User, connectorId: string): Promise<{ count: number }> {
  const c = getConnector(connectorId);
  const conn = getConnection(user.id, connectorId);
  if (!c || !conn) throw new Error("Not connected");

  const settings = resolveStreamSettings(c, conn.stream_settings);
  const streams = enabledStreams(settings);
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
      const setting = settings[item.stream];
      if (!setting || setting === "off") continue;
      const def = c.streams.find((s) => s.id === item.stream);
      const visibility = setting as Visibility;
      const location = locationFor({
        visibility,
        area: def?.area ?? item.stream,
        source: c.id,
        handle: user.handle,
        team: teamOf(user),
      });
      keep.push(
        upsertEntry(user, {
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
        })
      );
      routed[location] = (routed[location] ?? 0) + 1;
    }
    pruneEntries(user.id, c.id, keep);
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
