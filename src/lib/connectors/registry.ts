import type { ConnectorDefinition, StreamSetting } from "./types";
import { slackConnector } from "./slack";
import { google } from "./google";
import { github } from "./github";
import { notion } from "./notion";
import { linear } from "./linear";
import { jira } from "./jira";
import { nangoApps } from "./nango-apps";

/** Order here is the order shown in onboarding: native connectors first, then apps through Nango. */
export const connectors: ConnectorDefinition[] = [slackConnector, google, github, notion, linear, jira, ...nangoApps];

const byId = new Map(connectors.map((c) => [c.id, c]));

export function getConnector(id: string): ConnectorDefinition | undefined {
  return byId.get(id);
}

export function defaultStreamSettings(c: ConnectorDefinition): Record<string, StreamSetting> {
  return Object.fromEntries(c.streams.map((s) => [s.id, s.defaultEnabled ? s.defaultVisibility : "off"]));
}

/** Fill in any streams missing from stored settings (e.g. a connector gained a stream). */
export function resolveStreamSettings(c: ConnectorDefinition, stored: Record<string, StreamSetting>): Record<string, StreamSetting> {
  return { ...defaultStreamSettings(c), ...stored };
}

export function enabledStreams(settings: Record<string, StreamSetting>): string[] {
  return Object.entries(settings).filter(([, v]) => v !== "off").map(([k]) => k);
}

export type { ConnectorDefinition } from "./types";
