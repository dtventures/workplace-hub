/**
 * The connector contract. Adding a tool to the hub means writing one object that satisfies
 * `ConnectorDefinition` and registering it in `registry.ts`. Everything else (OAuth dance,
 * token storage, refresh, syncing into the skill, the UI) is generic.
 */

export type ContextKind =
  | "message"
  | "channel"
  | "document"
  | "event"
  | "repo"
  | "issue"
  | "pull_request"
  | "file"
  /** Something to do that the hub itself created, e.g. a workflow dropping work in your inbox. */
  | "task"
  /** Written by an agent or a person directly, not pulled from a tool. */
  | "memory";

/**
 * Who can read an entry. `private` lives under people/<handle>, `team` under teams/<team>,
 * `org` under org/. Every agent reads the union of what its user can see.
 */
export type Visibility = "private" | "team" | "org";
export const VISIBILITIES: Visibility[] = ["private", "team", "org"];

/** Per-stream sharing choice an employee makes during onboarding. */
export type StreamSetting = Visibility | "off";

export type ConnectorCategory = "Communication" | "Docs & knowledge" | "Engineering" | "Planning";

/** A normalized piece of context emitted by a connector. */
export interface ContextItemInput {
  /** Stable id within the connector, used for idempotent upserts. */
  externalId: string;
  stream: string;
  kind: ContextKind;
  title: string;
  body?: string;
  url?: string;
  author?: string;
  occurredAt: string; // ISO timestamp
  /** Structured hints for the Memory ontology, when the tool knows them (project, assignee…). */
  refs?: ItemRefs;
}

/** What a connector knows about how an item relates to the core object types. */
export interface ItemRefs {
  project?: string;
  status?: string;
  assignee?: string;
  due?: string;
  people?: string[];
  emails?: string[];
  customer?: string;
  team?: string;
}

/** A slice of a tool the employee can choose to share or withhold. */
export interface StreamDefinition {
  id: string;
  label: string;
  description: string;
  defaultEnabled: boolean;
  /** Sub-area of the location tree this stream lands in, e.g. "calendar" or "code". */
  area: string;
  /** Where it's routed unless the employee changes it. */
  defaultVisibility: Visibility;
  /** Sharing levels the employee may pick. Defaults to all; sensitive streams (DMs) stay private. */
  allowedVisibilities?: Visibility[];
  /** Extra OAuth scopes needed only when this stream is on. Requested at connect time, not before. */
  scopes?: string[];
}

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes?: string;
  /** Some providers return the account name with the token (Notion, Slack). */
  accountLabel?: string;
}

export interface OAuthConfig {
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  scopeSeparator?: string;
  /** Name of the scope query param. Slack uses `user_scope` for user tokens. */
  scopeParam?: string;
  pkce?: boolean;
  /** How client credentials are sent to the token endpoint. */
  clientAuth?: "body" | "basic";
  /** Token endpoint body encoding. */
  bodyFormat?: "form" | "json";
  extraAuthorizeParams?: Record<string, string>;
  /** Override when the provider's token response isn't the standard shape. */
  parseToken?: (json: Record<string, unknown>) => TokenSet;
}

export interface FetchContextOptions {
  streams: string[];
  since?: Date;
}

export interface MockProfile {
  name: string;
  email: string;
  team?: string | null;
  role?: string | null;
}

export interface ConnectorDefinition {
  id: string;
  name: string;
  category: ConnectorCategory;
  description: string;
  /** Tile colour + monogram, so we don't ship third-party logos. */
  brand: { color: string; monogram: string };
  /** Env prefix for `${PREFIX}_CLIENT_ID` / `${PREFIX}_CLIENT_SECRET`. */
  envPrefix: string;
  docsUrl: string;
  oauth: OAuthConfig;
  streams: StreamDefinition[];
  fetchAccountLabel(accessToken: string): Promise<string>;
  fetchContext(accessToken: string, opts: FetchContextOptions): Promise<ContextItemInput[]>;
  /** Realistic sample data used when the connector has no OAuth credentials configured. */
  mock(profile: MockProfile, opts: FetchContextOptions): { accountLabel: string; items: ContextItemInput[] };
}
