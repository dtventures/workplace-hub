import "server-only";
import { EventEmitter } from "node:events";

/**
 * In-process pub/sub for live, multiplayer updates (presence, sync progress, new entries).
 * Single-node for now; swap for Redis pub/sub or Postgres LISTEN/NOTIFY when running >1 instance.
 */
export interface HubEvent {
  id?: number;
  type: string;
  team: string | null;
  actor?: { id: string; name: string; handle: string } | null;
  payload: Record<string, unknown>;
  at: string;
}

export interface Presence {
  userId: string;
  name: string;
  handle: string;
  team: string;
  role: string | null;
  where: string;
  since: string;
}

type Bus = { emitter: EventEmitter; presence: Map<string, Presence & { sockets: number }> };
const g = globalThis as unknown as { __hubBus?: Bus };
const bus: Bus =
  g.__hubBus ??
  (g.__hubBus = { emitter: Object.assign(new EventEmitter(), {}).setMaxListeners(0), presence: new Map() });

export function publish(event: HubEvent) {
  bus.emitter.emit("event", event);
}

export function subscribe(fn: (e: HubEvent) => void): () => void {
  bus.emitter.on("event", fn);
  return () => bus.emitter.off("event", fn);
}

export function listPresence(): Presence[] {
  return [...bus.presence.values()].map(({ sockets: _s, ...p }) => p);
}

export function join(p: Presence) {
  const existing = bus.presence.get(p.userId);
  bus.presence.set(p.userId, { ...(existing ?? p), where: p.where, sockets: (existing?.sockets ?? 0) + 1 });
  if (!existing) publishPresence();
}

export function leave(userId: string) {
  const existing = bus.presence.get(userId);
  if (!existing) return;
  if (existing.sockets <= 1) {
    bus.presence.delete(userId);
    publishPresence();
  } else existing.sockets -= 1;
}

function publishPresence() {
  publish({ type: "presence", team: null, payload: { online: listPresence() }, at: new Date().toISOString() });
}
