"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Building2, EyeOff, Loader2, Lock, Users } from "lucide-react";
import { saveSharing } from "@/app/actions";
import { ConnectorLogo } from "@/components/connector-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ConnectorSummary } from "@/lib/connectors/summary";
import type { StreamSetting, Visibility } from "@/lib/connectors/types";

const OPTIONS: { value: StreamSetting; label: string; icon: React.ElementType }[] = [
  { value: "off", label: "Off", icon: EyeOff },
  { value: "private", label: "Just me", icon: Lock },
  { value: "team", label: "My team", icon: Users },
  { value: "org", label: "Everyone", icon: Building2 },
];

function preview(setting: StreamSetting, area: string, source: string, handle: string, team: string) {
  if (setting === "off") return "Not collected";
  if (setting === "private") return `people/${handle}/${area}/${source}`;
  if (setting === "team") return `teams/${team}/${area}/${source}`;
  return `org/${area}/${source}`;
}

export function SharingForm({
  connectors,
  handle,
  team,
  mode = "onboarding",
}: {
  connectors: ConnectorSummary[];
  handle: string;
  team: string;
  mode?: "onboarding" | "hub";
}) {
  const [state, action, pending] = useActionState(saveSharing, undefined);
  const [values, setValues] = useState<Record<string, StreamSetting>>(() =>
    Object.fromEntries(
      connectors.flatMap((c) =>
        c.streams.map((s) => [
          `${c.id}:${s.id}`,
          c.connection?.stream_settings[s.id] ?? (s.defaultEnabled ? s.defaultVisibility : "off"),
        ])
      )
    )
  );

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="intent" value={mode} />
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {connectors.map((c) => (
        <Card key={c.id} className="gap-4">
          <CardHeader className="flex items-center gap-3">
            <ConnectorLogo id={c.id} brand={c.brand} className="size-8 text-xs" />
            <div>
              <CardTitle>{c.name}</CardTitle>
              <CardDescription>{c.connection?.account_label}</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {c.streams.map((s, i) => {
              const key = `${c.id}:${s.id}`;
              return (
                <div key={key} className="space-y-3">
                  {i > 0 && <Separator />}
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div className="space-y-1">
                      <div className="text-sm font-medium">{s.label}</div>
                      <div className="text-muted-foreground text-xs">{s.description}</div>
                      <code className="bg-muted text-muted-foreground inline-block rounded px-1.5 py-0.5 text-xs">
                        {preview(values[key], s.area, c.id, handle, team)}
                      </code>
                    </div>
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      size="sm"
                      value={values[key]}
                      onValueChange={(v) => v && setValues((prev) => ({ ...prev, [key]: v as StreamSetting }))}
                      aria-label={`Sharing for ${c.name} ${s.label}`}
                      className="w-full md:w-fit"
                    >
                      {OPTIONS.map((o) => (
                        <ToggleGroupItem
                          key={o.value}
                          value={o.value}
                          className="min-w-0 flex-1 px-2 md:flex-none md:px-2.5"
                          disabled={o.value !== "off" && !!s.allowedVisibilities && !s.allowedVisibilities.includes(o.value as Visibility)}
                        >
                          <o.icon />
                          <span>{o.label}</span>
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ))}
      {state?.error && <p className="text-destructive text-sm">{state.error}</p>}
      {state?.ok && <p className="text-sm text-emerald-600">{state.ok}</p>}
      <div className={mode === "onboarding" ? "step-actions" : "flex justify-between"}>
        {mode === "onboarding" ? (
          <Button variant="ghost" asChild>
            <Link href="/onboarding/tools">
              <ArrowLeft /> Back
            </Link>
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {mode === "onboarding" ? (
            <>
              Save and sync <ArrowRight />
            </>
          ) : (
            "Save and re-sync"
          )}
        </Button>
      </div>
    </form>
  );
}
