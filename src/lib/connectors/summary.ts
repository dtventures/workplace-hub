import "server-only";
import { connectors } from "./registry";
import { connectorMode, type ConnectorMode } from "../oauth";
import { countEntriesByConnector, listConnections, type Connection } from "../repo";
import { syncPlan } from "../sync";
import type { ConnectorCategory, StreamDefinition } from "./types";

/** Serializable view of a connector + the user's connection, for client components. */
export interface ConnectorSummary {
  id: string;
  name: string;
  description: string;
  category: ConnectorCategory;
  brand: { color: string; monogram: string };
  mode: ConnectorMode;
  envPrefix: string;
  streams: StreamDefinition[];
  connection: Connection | null;
  entryCount: number;
  /** How it signs in, and how it stays current. */
  via: "oauth" | "nango";
  sync: { mode: string; schedule: string; push: boolean } | null;
}

export function connectorSummaries(userId: string): ConnectorSummary[] {
  const conns = new Map(listConnections(userId).map((c) => [c.connector_id, c]));
  const counts = countEntriesByConnector(userId);
  return connectors.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    category: c.category,
    brand: c.brand,
    mode: connectorMode(c),
    envPrefix: c.envPrefix,
    streams: c.streams,
    connection: conns.get(c.id) ?? null,
    entryCount: counts[c.id] ?? 0,
    via: c.nango ? ("nango" as const) : ("oauth" as const),
    sync: syncPlan(c.id),
  }));
}
