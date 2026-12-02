"use client";

import { useEffect, useRef, useState } from "react";
import Nango from "@nangohq/frontend";
import { Loader2 } from "lucide-react";
import { finishNangoConnect, startNangoConnect } from "@/app/actions";
import { ConnectorLogo } from "@/components/connector-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Gets a Connect session, opens Nango's sign-in for this app, and saves the connection it returns. */
export function NangoConnect({ id, name, brand, state }: { id: string; name: string; brand: { color: string; monogram: string }; state: string }) {
  const [status, setStatus] = useState<"opening" | "waiting" | "saving" | "error">("opening");
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const s = await startNangoConnect(id);
      if (!s.token) return (setStatus("error"), setError(s.error ?? "Couldn't start"));
      setStatus("waiting");
      const nango = new Nango({ connectSessionToken: s.token, ...(s.apiUrl ? { host: s.apiUrl } : {}) });
      const ui = nango.openConnectUI({
        ...(s.connectUrl ? { baseURL: s.connectUrl } : {}),
        ...(s.apiUrl ? { apiURL: s.apiUrl } : {}),
        themeOverride: "light",
        onEvent: async (ev) => {
          if (ev.type === "connect") {
            setStatus("saving");
            ui.close();
            const r = await finishNangoConnect(id, state, ev.payload.connectionId);
            if (r.returnTo) window.location.assign(r.returnTo);
            else (setStatus("error"), setError(r.error ?? "Connection failed"));
          } else if (ev.type === "close") {
            setStatus((cur) => (cur === "saving" ? cur : "error"));
            setError((cur) => cur || "Closed before connecting.");
          } else if (ev.type === "error") {
            setStatus("error");
            setError(ev.payload.errorMessage);
          }
        },
      });
    })();
  }, [id, state]);

  return (
    <Card className="w-full">
      <CardHeader className="flex items-center gap-3">
        <ConnectorLogo id={id} brand={brand} />
        <div className="grid gap-1">
          <CardTitle>Connect {name}</CardTitle>
          <CardDescription>Sign-in is handled by Nango. We keep only a reference to the connection.</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {status !== "error" ? (
          <p className="text-muted-foreground flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" />
            {status === "opening" ? "Opening sign-in…" : status === "waiting" ? `Finish signing in to ${name} in the window that opened.` : "Connected. Syncing your first items…"}
          </p>
        ) : (
          <>
            <p className="text-destructive">{error}</p>
            <Button variant="outline" onClick={() => history.back()}>
              Go back
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
