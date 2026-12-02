import { notFound } from "next/navigation";
import { Check, FlaskConical } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getConnector } from "@/lib/connectors/registry";
import { connectorMode } from "@/lib/oauth";
import { randomToken } from "@/lib/crypto";
import { ConnectorLogo } from "@/components/connector-logo";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

export const dynamic = "force-dynamic";

/**
 * Stand-in for a provider's consent screen, used when a connector has no OAuth credentials.
 * It returns to the real callback with a `mock_` code, so the whole flow is exercised.
 */
export default async function MockConsent({
  params,
  searchParams,
}: {
  params: Promise<{ connector: string }>;
  searchParams: Promise<{ state?: string }>;
}) {
  const user = await requireUser();
  const c = getConnector((await params).connector);
  const { state } = await searchParams;
  if (!c || !state || connectorMode(c) !== "mock") notFound();
  const callback = `/api/oauth/callback/${c.id}`;

  return (
    <main className="bg-background flex min-h-svh items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        <Alert>
          <FlaskConical />
          <AlertTitle>Demo connection</AlertTitle>
          <AlertDescription>
            {c.nango
              ? `NANGO_SECRET_KEY isn't set, so this simulates ${c.name}'s sign-in and loads sample data. With a Nango key, Nango's Connect UI opens instead.`
              : `${c.envPrefix}_CLIENT_ID and ${c.envPrefix}_CLIENT_SECRET aren't set, so this simulates ${c.name}'s consent screen and loads sample data.`}
          </AlertDescription>
        </Alert>
        <Card>
          <CardHeader className="items-center text-center">
            <ConnectorLogo id={c.id} brand={c.brand} className="mx-auto mb-2 size-12" />
            <CardTitle className="text-lg">Workplace Hub wants to access your {c.name} account</CardTitle>
            <CardDescription>Signed in as {user.email}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Separator />
            <p className="text-sm font-medium">This will allow Workplace Hub to read:</p>
            <ul className="space-y-2 text-sm">
              {c.streams.map((s) => (
                <li key={s.id} className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                  <span>
                    {s.label}
                    <span className="text-muted-foreground"> · {s.description}</span>
                    {!s.defaultEnabled && <span className="text-muted-foreground"> (off by default)</span>}
                  </span>
                </li>
              ))}
            </ul>
            {c.oauth.scopes.length > 0 && (
              <p className="text-muted-foreground text-xs">Scopes requested in live mode: {c.oauth.scopes.join(", ")}</p>
            )}
          </CardContent>
          <CardFooter className="flex gap-2">
            <form action={callback} method="get" className="flex-1">
              <input type="hidden" name="state" value={state} />
              <input type="hidden" name="error" value="access_denied" />
              <input type="hidden" name="error_description" value="You cancelled the connection" />
              <Button variant="outline" className="w-full" type="submit">
                Cancel
              </Button>
            </form>
            <form action={callback} method="get" className="flex-1">
              <input type="hidden" name="state" value={state} />
              <input type="hidden" name="code" value={`mock_${randomToken(12)}`} />
              <Button className="w-full" type="submit">
                Allow
              </Button>
            </form>
          </CardFooter>
        </Card>
      </div>
    </main>
  );
}
