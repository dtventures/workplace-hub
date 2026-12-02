import "server-only";
import { Nango } from "@nangohq/node";
import type { User } from "./repo";

/**
 * Nango (open source; cloud or self-hosted) handles sign-in, token refresh and the API proxy for
 * the long tail of apps, so adding one is a fetcher and a mapping, not a new OAuth integration.
 * Set NANGO_SECRET_KEY (and NANGO_HOST when self-hosting). Without a key, Nango apps run in demo
 * mode with sample data, like the native connectors without client credentials.
 */
export const nangoConfigured = () => Boolean(process.env.NANGO_SECRET_KEY);
export const nangoHost = () => (process.env.NANGO_HOST || "https://api.nango.dev").replace(/\/$/, "");
/** Where the browser loads Connect UI from (self-hosted Nango serves its own). */
export const nangoConnectUrl = () => process.env.NANGO_CONNECT_URL || (process.env.NANGO_HOST ? undefined : "https://connect.nango.dev");

let client: Nango | null = null;
export function nango(): Nango {
  if (!nangoConfigured()) throw new Error("NANGO_SECRET_KEY is not set");
  client ??= new Nango({
    host: nangoHost(),
    secretKey: process.env.NANGO_SECRET_KEY!,
    ...(process.env.NANGO_WEBHOOK_SIGNING_KEY ? { webhookSigningKey: process.env.NANGO_WEBHOOK_SIGNING_KEY } : {}),
  } as ConstructorParameters<typeof Nango>[0]);
  return client;
}

/** A short-lived token the browser uses to open Connect UI for one integration. */
export async function createConnectSession(user: User, integration: string): Promise<string> {
  const res = await nango().createConnectSession({
    end_user: { id: user.id, email: user.email, display_name: user.name },
    allowed_integrations: [integration],
  });
  return res.data.token;
}

/** Confirms a connection really exists and belongs to this user before we save it. */
export async function verifyConnection(user: User, integration: string, connectionId: string): Promise<string> {
  const conn = (await nango().getConnection(integration, connectionId)) as unknown as {
    end_user?: { id?: string } | null;
    connection_config?: Record<string, unknown>;
    metadata?: Record<string, unknown> | null;
  };
  const owner = conn.end_user?.id;
  if (owner && owner !== user.id) throw new Error("That connection belongs to someone else");
  const label = conn.connection_config?.email ?? conn.metadata?.email ?? conn.connection_config?.subdomain ?? conn.connection_config?.instance_url;
  return typeof label === "string" ? label : "";
}

export async function deleteNangoConnection(integration: string, connectionId: string) {
  await nango().deleteConnection(integration, connectionId).catch(() => {});
}

/** Proxied call to the app's own API with the connection's credentials (Nango refreshes tokens). */
export function nangoFetch(integration: string) {
  const call = async <T>(method: "GET" | "POST", connectionId: string, endpoint: string, opts: { params?: Record<string, string | number>; data?: unknown; baseUrlOverride?: string } = {}): Promise<T> => {
    const res = await nango().proxy<T>({
      method,
      providerConfigKey: integration,
      connectionId,
      endpoint,
      params: opts.params as Record<string, string>,
      data: opts.data,
      baseUrlOverride: opts.baseUrlOverride,
      retries: 3,
    });
    return res.data;
  };
  return {
    get: <T>(connectionId: string, endpoint: string, params?: Record<string, string | number>, baseUrlOverride?: string) => call<T>("GET", connectionId, endpoint, { params, baseUrlOverride }),
    post: <T>(connectionId: string, endpoint: string, data: unknown, params?: Record<string, string | number>) => call<T>("POST", connectionId, endpoint, { data, params }),
  };
}

/** Webhooks from Nango are signed; anything that fails the check is dropped. */
export function verifyNangoWebhook(body: string, headers: Record<string, unknown>): boolean {
  if (!nangoConfigured()) return false;
  try {
    return nango().verifyIncomingWebhookRequest(body, headers);
  } catch {
    return false;
  }
}
