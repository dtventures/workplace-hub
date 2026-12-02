"use client";

import { Activity } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { HubEvent } from "@/lib/bus";
import { useLive } from "./live";

export function timeAgo(iso: string) {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  const abs = Math.abs(s);
  const fmt = (n: number, u: string) => `${n}${u}`;
  const v = abs < 60 ? fmt(abs, "s") : abs < 3600 ? fmt(Math.round(abs / 60), "m") : abs < 86400 ? fmt(Math.round(abs / 3600), "h") : fmt(Math.round(abs / 86400), "d");
  return s >= 0 ? `${v} ago` : `in ${v}`;
}

function describe(e: HubEvent): string {
  const p = e.payload as Record<string, string | number | undefined>;
  switch (e.type) {
    case "member.joined":
      return `joined the hub${p.role ? ` as ${p.role}` : ""}`;
    case "connector.connected":
      return `connected ${p.name}`;
    case "connector.disconnected":
      return `disconnected ${p.name}`;
    case "app.requested":
      return `asked for ${p.name} to be added to Apps`;
    case "sync.started":
      return `is syncing ${p.name}…`;
    case "sync.completed":
      return `synced ${p.count} items from ${p.name}`;
    case "sync.failed":
      return `hit an error syncing ${p.name}`;
    case "context.written":
      return `${p.via ? `'s agent (${p.via})` : ""} wrote "${p.title}" to ${p.location}`;
    case "skill.created":
      return `created the ${p.name} skill`;
    case "skill.versioned":
      return `shipped v${p.version} of ${p.name}: ${p.changelog}`;
    case "skill.requested":
      return `sent a task to ${p.name}${p.via ? ` via ${p.via}` : ""}`;
    case "skill.run_succeeded":
      return `${p.name} finished a run`;
    case "skill.run_failed":
      return `${p.name} run failed`;
    case "drive.uploaded":
      return `added ${p.name} to Drive`;
    case "drive.generated":
      return `'s ${p.skill} skill saved ${p.name} to Drive`;
    case "workflow.created":
      return `turned on the ${p.name} workflow`;
    case "workflow.ran":
      return `'s ${p.name} workflow ran (${p.cause})`;
    case "workflow.result_ready":
      return `'s ${p.name} workflow has a ${p.failed ? "failed run" : "new result"}${p.skill ? ` from ${p.skill}` : ""}`;
    case "skill.run_needs_review":
      return `${p.name} has a result waiting for review`;
    case "skill.run_approved":
      return `approved a ${p.name} result`;
    case "skill.run_sent_back":
      return `sent a ${p.name} result back for changes`;
    case "doc.update_suggested":
      return `has a suggested update for "${p.title}"`;
    case "doc.updated":
      return `approved an update to "${p.title}"`;
    case "hub.set_up":
      return `got a hub set up for ${p.template} with ${p.skills} new skills and ${p.workflows} workflows`;
    default:
      return e.type;
  }
}

export function ActivityFeed() {
  const { events } = useLive();
  const visible = events.filter((e) => e.type !== "sync.started");
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Activity className="size-4" /> Live activity
        </CardTitle>
        <CardDescription>Your team and company-wide</CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        <ScrollArea className="h-[420px] px-6">
          <ul className="space-y-3" data-testid="activity">
            {visible.length === 0 && <li className="text-muted-foreground text-sm">Nothing yet.</li>}
            {visible.map((e, i) => (
              <li key={e.id ?? i} className="text-sm leading-snug">
                <span className="font-medium">{e.actor?.name ?? "Someone"}</span>
                {describe(e).startsWith("'") ? "" : " "}
                <span className="text-muted-foreground">{describe(e)}</span>
                <div className="text-muted-foreground/70 text-xs">{timeAgo(e.at)}</div>
              </li>
            ))}
          </ul>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
