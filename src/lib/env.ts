import "server-only";

const DEV_SECRET = "dev-only-insecure-secret-change-me-please-0000";

export const env = {
  appSecret: process.env.APP_SECRET || DEV_SECRET,
  appUrl: (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, ""),
  databasePath: process.env.DATABASE_PATH || "./data/hub.db",
  filesPath: process.env.FILES_PATH || "./data/files",
  isProd: process.env.NODE_ENV === "production",
};

if (env.isProd && env.appSecret === DEV_SECRET && process.env.NEXT_PHASE !== "phase-production-build") {
  console.warn("[hub] APP_SECRET is not set. Sessions and stored tokens use an insecure dev key.");
}

/** Reads `${PREFIX}_CLIENT_ID` / `${PREFIX}_CLIENT_SECRET`. Returns null when either is missing. */
export function oauthCredentials(prefix: string): { clientId: string; clientSecret: string } | null {
  const clientId = process.env[`${prefix}_CLIENT_ID`];
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`];
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}
