"use client";

import { useTransition } from "react";
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, Unplug, Zap } from "lucide-react";
import { toast } from "sonner";
import { disconnect, syncNow } from "@/app/actions";
import { ConnectorLogo } from "@/components/connector-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ConnectorSummary } from "@/lib/connectors/summary";

export function ConnectorCard({ c, returnTo, hint }: { c: ConnectorSummary; returnTo: string; hint?: string }) {
  const [pending, start] = useTransition();
  const conn = c.connection;

  return (
    <Card className="gap-4" data-connector={c.id}>
      <CardHeader className="flex items-start gap-3">
        <ConnectorLogo id={c.id} brand={c.brand} />
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2">{c.name}</CardTitle>
          <CardDescription>{c.description}</CardDescription>
        </div>
        <CardAction>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant={c.mode === "live" ? "secondary" : "outline"}>{c.mode === "live" ? (c.via === "nango" ? "Nango" : "OAuth") : "Demo"}</Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-60">
              {c.mode === "live"
                ? c.via === "nango"
                  ? "Signs in through Nango Connect. Nango keeps and refreshes the credentials."
                  : "Connects through the provider's real OAuth flow."
                : c.via === "nango"
                  ? "NANGO_SECRET_KEY isn't set, so this uses a simulated sign-in and sample data."
                  : `No ${c.envPrefix}_CLIENT_ID / ${c.envPrefix}_CLIENT_SECRET set, so this uses a simulated consent screen and sample data.`}
            </TooltipContent>
          </Tooltip>
        </CardAction>
      </CardHeader>
      <CardContent className="text-sm">
        {conn ? (
          <div className="flex items-center gap-2">
            {conn.status === "error" ? (
              <AlertCircle className="text-destructive size-4" />
            ) : conn.status === "syncing" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CheckCircle2 className="size-4 text-emerald-600" />
            )}
            <span className="truncate">
              {conn.status === "error" ? (
                <span className="text-destructive">{conn.last_error}</span>
              ) : (
                <>
                  <span className="font-medium">{conn.account_label}</span>
                  <span className="text-muted-foreground"> · {c.entryCount} items in the hub</span>
                </>
              )}
            </span>
          </div>
        ) : (
          <p className="text-muted-foreground">
            Shares: {c.streams.filter((s) => s.defaultEnabled).map((s) => s.label.toLowerCase()).join(", ")}
          </p>
        )}
        {c.sync && (
          <p className="text-muted-foreground mt-2 flex items-center gap-1 text-xs" data-testid="sync-plan">
            {c.sync.push && <Zap className="size-3" />}
            {c.sync.push ? "Live updates when it changes" : "Checks for changes"} · {c.sync.push ? "backup pull " : ""}every {c.sync.schedule.replace("m", " min").replace("h", " hour").replace("1d", "day")}
          </p>
        )}
        {hint && !conn && (
          <p className="mt-2 text-xs font-medium" data-testid="hint">
            {hint}
          </p>
        )}
      </CardContent>
      <CardFooter className="mt-auto gap-2">
        {conn ? (
          <>
            {conn.status === "error" && (
              <Button asChild size="sm">
                <a href={`/api/oauth/start/${c.id}?returnTo=${encodeURIComponent(returnTo)}`}>Reconnect</a>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await syncNow(c.id);
                  if (res?.error) toast.error(res.error);
                  else toast.success(`${c.name}: ${res?.ok}`);
                })
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              Sync
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  await disconnect(c.id);
                  toast(`${c.name} disconnected and its items removed`);
                })
              }
            >
              <Unplug />
              Disconnect
            </Button>
          </>
        ) : (
          <Button asChild size="sm">
            <a href={`/api/oauth/start/${c.id}?returnTo=${encodeURIComponent(returnTo)}`}>Connect {c.name}</a>
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
