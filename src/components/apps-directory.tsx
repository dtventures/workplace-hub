"use client";

import { useMemo, useState, useTransition } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { requestApp } from "@/app/actions";
import { ConnectorCard } from "@/components/connector-card";
import { ConnectorLogo } from "@/components/connector-logo";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle, CardAction } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ConnectorSummary } from "@/lib/connectors/summary";
import type { CatalogApp } from "@/lib/connectors/catalog";
import { cn } from "@/lib/utils";

/**
 * Every app the hub knows about: native connectors you can connect now, plus a catalog of
 * apps you can request. Used in onboarding and in Settings → Apps.
 */
export function AppsDirectory({
  apps,
  catalog,
  returnTo,
  hints = {},
  title = "All apps",
}: {
  apps: ConnectorSummary[];
  catalog: CatalogApp[];
  returnTo: string;
  hints?: Record<string, string>;
  title?: string;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const categories = useMemo(() => [...new Set([...apps.map((a) => a.category), ...catalog.map((a) => a.category)])].sort(), [apps, catalog]);
  const match = (a: { name: string; description: string; category: string }) =>
    (!cat || a.category === cat) && (!q || `${a.name} ${a.description} ${a.category}`.toLowerCase().includes(q.toLowerCase()));
  const shown = apps.filter(match).sort((a, b) => Number(!!b.connection) - Number(!!a.connection));
  const more = catalog.filter(match);

  return (
    <section className="space-y-4" data-testid="apps-directory">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="font-medium">{title}</h2>
        <div className="relative sm:w-64">
          <Search className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search apps" aria-label="Search apps" className="bg-background pl-8" />
        </div>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Filter by category">
        {[null, ...categories].map((c) => (
          <button
            key={c ?? "all"}
            type="button"
            aria-pressed={cat === c}
            onClick={() => setCat(c)}
            className={cn(
              "h-7 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors",
              cat === c ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-accent"
            )}
          >
            {c ?? "All"}
          </button>
        ))}
      </div>
      {shown.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => (
            <ConnectorCard key={c.id} c={c} returnTo={returnTo} hint={hints[c.id]} />
          ))}
        </div>
      )}
      {more.length > 0 && (
        <div className="space-y-3">
          <p className="text-muted-foreground text-sm">Not connected to the hub yet. Ask for the ones your team needs and we&apos;ll add them next.</p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {more.map((a) => (
              <Card key={a.id} className="gap-0 py-4" data-app={a.id}>
                <CardHeader className="flex items-center gap-3 px-4">
                  <ConnectorLogo brand={a.brand} className="size-8 text-[11px]" />
                  <div className="grid min-w-0 gap-0.5">
                    <CardTitle className="text-sm">{a.name}</CardTitle>
                    <CardDescription className="truncate text-xs">{a.description}</CardDescription>
                  </div>
                  <CardAction className="self-center">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending || requested.has(a.id)}
                      onClick={() =>
                        start(async () => {
                          const r = await requestApp(a.id);
                          if (r?.error) return void toast.error(r.error);
                          setRequested((s) => new Set(s).add(a.id));
                          toast.success(`${a.name} requested. Your team will see it in activity.`);
                        })
                      }
                    >
                      {requested.has(a.id) ? "Requested" : "Request"}
                    </Button>
                  </CardAction>
                </CardHeader>
              </Card>
            ))}
          </div>
        </div>
      )}
      {!shown.length && !more.length && <p className="text-muted-foreground py-8 text-center text-sm">No apps match.</p>}
    </section>
  );
}
