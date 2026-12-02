import "server-only";
import { env, oauthCredentials } from "./env";
import { teamSharingDefaults } from "./team-setup";
import { pkceChallenge, randomToken } from "./crypto";
import { getConnector, defaultStreamSettings, resolveStreamSettings } from "./connectors/registry";
import type { ConnectorDefinition, TokenSet } from "./connectors/types";
import {
  consumeOAuthState,
  createOAuthState,
  getConnection,
  getConnectionTokens,
  recordEvent,
  saveConnection,
  setConnectionProvider,
  updateTokens,
  type User,
} from "./repo";

export type ConnectorMode = "live" | "mock";

/**
 * A connector runs live when its client id + secret are in the environment (or, for apps that
 * connect through Nango, when NANGO_SECRET_KEY is set); otherwise it runs on sample data.
 */
export function connectorMode(c: ConnectorDefinition): ConnectorMode {
  if (c.nango) return process.env.NANGO_SECRET_KEY ? "live" : "mock";
  return oauthCredentials(c.envPrefix) ? "live" : "mock";
}

export const redirectUri = (c: ConnectorDefinition) => `${env.appUrl}/api/oauth/callback/${c.id}`;

/** Step 1: build the provider URL (or the local mock consent screen) to send the user to. */
/** Base scopes plus the extra scopes of each stream the employee has switched on. */
export function scopesFor(c: ConnectorDefinition, settings: Record<string, string>): string[] {
  const extra = c.streams.filter((s) => s.scopes && settings[s.id] && settings[s.id] !== "off").flatMap((s) => s.scopes!);
  return [...new Set([...c.oauth.scopes, ...extra])];
}

export function beginAuthorization(user: User, c: ConnectorDefinition, returnTo: string): string {
  const verifier = randomToken(48);
  const state = createOAuthState(user.id, c.id, verifier, returnTo);
  if (c.nango) {
    // Nango apps sign in through Nango Connect UI, opened from our own page.
    return connectorMode(c) === "live"
      ? `/connect/${c.id}?state=${encodeURIComponent(state)}`
      : `/oauth/mock/${c.id}?state=${encodeURIComponent(state)}`;
  }
  const creds = oauthCredentials(c.envPrefix);
  if (!creds) return `/oauth/mock/${c.id}?state=${encodeURIComponent(state)}`;

  const params = new URLSearchParams({
    client_id: creds.clientId,
    redirect_uri: redirectUri(c),
    response_type: "code",
    state,
    ...c.oauth.extraAuthorizeParams,
  });
  const existing = getConnection(user.id, c.id);
  const scopes = scopesFor(c, existing ? resolveStreamSettings(c, existing.stream_settings) : defaultStreamSettings(c));
  if (scopes.length) params.set(c.oauth.scopeParam ?? "scope", scopes.join(c.oauth.scopeSeparator ?? " "));
  if (c.oauth.pkce) {
    params.set("code_challenge", pkceChallenge(verifier));
    params.set("code_challenge_method", "S256");
  }
  return `${c.oauth.authorizeUrl}?${params}`;
}

function parseStandardToken(json: Record<string, unknown>): TokenSet {
  if (!json.access_token) throw new Error(`Token response missing access_token: ${String(json.error_description ?? json.error ?? "")}`);
  const expiresIn = Number(json.expires_in);
  return {
    accessToken: String(json.access_token),
    refreshToken: json.refresh_token ? String(json.refresh_token) : undefined,
    expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : undefined,
    scopes: typeof json.scope === "string" ? json.scope : undefined,
  };
}

async function tokenRequest(c: ConnectorDefinition, body: Record<string, string>): Promise<TokenSet> {
  const creds = oauthCredentials(c.envPrefix)!;
  const headers: Record<string, string> = { Accept: "application/json" };
  const payload = { ...body };
  if (c.oauth.clientAuth === "basic") {
    headers.Authorization = `Basic ${Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64")}`;
  } else {
    payload.client_id = creds.clientId;
    payload.client_secret = creds.clientSecret;
  }
  let encoded: string;
  if (c.oauth.bodyFormat === "json") {
    headers["Content-Type"] = "application/json";
    encoded = JSON.stringify(payload);
  } else {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    encoded = new URLSearchParams(payload).toString();
  }
  const res = await fetch(c.oauth.tokenUrl, { method: "POST", headers, body: encoded, cache: "no-store" });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`${c.name} token exchange failed (${res.status}): ${JSON.stringify(json).slice(0, 200)}`);
  return (c.oauth.parseToken ?? parseStandardToken)(json);
}

/** Step 2: validate state, exchange the code (or accept the mock grant), store the connection. */
export async function completeAuthorization(user: User, connectorId: string, params: URLSearchParams): Promise<string> {
  const c = getConnector(connectorId);
  if (!c) throw new Error("Unknown connector");
  const stateRow = consumeOAuthState(params.get("state") ?? "", user.id, c.id);
  if (!stateRow) throw new Error("This sign-in link expired. Please try connecting again.");
  if (params.get("error")) throw new Error(`${c.name} declined: ${params.get("error_description") ?? params.get("error")}`);
  const code = params.get("code");
  if (!code) throw new Error("Missing authorization code");

  const existing = getConnection(user.id, c.id);
  const settings = existing
    ? resolveStreamSettings(c, existing.stream_settings)
    : { ...defaultStreamSettings(c), ...teamSharingDefaults(user, c.id) };

  if (connectorMode(c) === "mock") {
    if (!code.startsWith("mock_")) throw new Error("Unexpected code for a mock connector");
    const { accountLabel } = c.mock(user, { streams: [] });
    saveConnection(user.id, c.id, "mock", null, accountLabel, settings);
  } else {
    const body: Record<string, string> = { grant_type: "authorization_code", code, redirect_uri: redirectUri(c) };
    if (c.oauth.pkce) body.code_verifier = stateRow.code_verifier;
    const tokens = await tokenRequest(c, body);
    const label = tokens.accountLabel ?? (await c.fetchAccountLabel(tokens.accessToken).catch(() => c.name));
    saveConnection(user.id, c.id, "live", tokens, label, settings);
  }
  recordEvent(user, "connector.connected", { connector: c.id, name: c.name });
  return stateRow.return_to;
}

/**
 * Finish connecting a Nango app: check the connection Connect UI reported really exists and is
 * this person's, then save it with the same sharing defaults as any other app.
 */
export async function completeNangoConnection(user: User, c: ConnectorDefinition, state: string, connectionId: string): Promise<string> {
  if (!c.nango) throw new Error("Not a Nango app");
  const stateRow = consumeOAuthState(state, user.id, c.id);
  if (!stateRow) throw new Error("This sign-in link expired. Please try connecting again.");
  const { verifyConnection } = await import("./nango");
  const label = await verifyConnection(user, c.nango.integration, connectionId);
  saveNangoConnection(user, c, connectionId, label);
  return stateRow.return_to;
}

/** Shared by Connect UI and Nango's auth webhook (which covers a closed tab). */
export function saveNangoConnection(user: User, c: ConnectorDefinition, connectionId: string, label?: string) {
  const existing = getConnection(user.id, c.id);
  const settings = existing ? resolveStreamSettings(c, existing.stream_settings) : { ...defaultStreamSettings(c), ...teamSharingDefaults(user, c.id) };
  // The token we keep is Nango's connection id; Nango holds and refreshes the real credentials.
  saveConnection(user.id, c.id, "live", { accessToken: connectionId }, label || existing?.account_label || user.email, settings);
  setConnectionProvider(user.id, c.id, "nango", connectionId);
  if (!existing) recordEvent(user, "connector.connected", { connector: c.id, name: c.name, via: "nango" });
}

/** Returns a usable access token, refreshing it first when it's about to expire. */
export async function freshAccessToken(user: User, c: ConnectorDefinition): Promise<string> {
  const t = getConnectionTokens(user.id, c.id);
  if (!t) throw new Error(`${c.name} is not connected`);
  const expiring = t.expiresAt && new Date(t.expiresAt).getTime() < Date.now() + 60_000;
  if (!expiring) return t.accessToken;
  if (!t.refreshToken) throw new Error(`${c.name} access expired. Reconnect to continue syncing.`);
  const next = await tokenRequest(c, { grant_type: "refresh_token", refresh_token: t.refreshToken });
  updateTokens(user.id, c.id, next);
  return next.accessToken;
}
