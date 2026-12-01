import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, Users, Building, History, Sparkles, ExternalLink } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getObject, listEntryVersions, type Related } from "@/lib/memory";
import { listDocUpdates } from "@/lib/freshness";
import { isAdmin } from "@/lib/repo";
import { DocUpdateActions, RestoreButton } from "@/components/hub/review-client";
import { RelativeTime } from "@/components/hub/relative-time";
import { TYPES } from "@/lib/ontology";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EntryList } from "@/components/hub/entry-list";
import { PropValue } from "@/components/hub/memory/object-table";
import { TypeIcon } from "@/components/hub/memory/type-icon";

export const dynamic = "force-dynamic";

export default async function MemoryObjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const data = getObject(user, (await params).id);
  if (!data) notFound();
  const { object: o, related, sources, mentions } = data;
  const def = TYPES[o.type];
  const groups = new Map<string, Related[]>();
  for (const r of related) groups.set(r.label, [...(groups.get(r.label) ?? []), r]);
  const shared = [...sources, ...mentions].map((e) => e.visibility);
  const widest = o.base_visibility === "org" || shared.includes("org") ? "org" : shared.includes("team") ? "team" : "private";
  const Vis = { org: Building, team: Users, private: Lock }[widest];
  const record = sources[0];
  const updates = record ? listDocUpdates(user, { entryId: record.id }) : [];
  const versions = record && o.type === "document" ? listEntryVersions(user, record.id) : [];
  const canEdit = record && (record.owner_id === user.id || isAdmin(user));
  const fileId = record?.url?.match(/^\/api\/v1\/files\/([\w-]+)$/)?.[1];
  const KIND: Record<string, string> = { sync: "Synced", edit: "Edited", agent: "Saved by an agent", approved_update: "Approved update", restore: "Restored" };

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
      <Button variant="ghost" size="sm" asChild>
        <Link href={`/hub?db=${def.slug}`}>
          <ArrowLeft /> {def.label}
        </Link>
      </Button>
      <div className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <TypeIcon type={o.type} className="text-foreground size-5" /> {o.title}
        </h1>
        <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="secondary">{def.singular}</Badge>
          <span className="inline-flex items-center gap-1">
            <Vis className="size-3.5" />
            {widest === "org" ? "Everyone can see this" : widest === "team" ? "Your team can see this" : "Only you can see this"}
          </span>
          {fileId && (
            <Button size="sm" className="ml-auto" asChild>
              <Link href={`/hub/drive/${fileId}`} data-testid="open-file">
                <ExternalLink /> Open file
              </Link>
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-8">
          {def.props.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Properties</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm" data-testid="props">
                  {def.props.map((p) => (
                    <div key={p.key} className="contents">
                      <dt className="text-muted-foreground">{p.label}</dt>
                      <dd className="min-w-0 truncate">
                        <PropValue kind={p.kind} value={o.props[p.key]} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Related</CardTitle>
              <CardDescription>How this connects to the rest of memory</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4" data-testid="related">
              {groups.size === 0 && <p className="text-muted-foreground text-sm">Nothing linked yet.</p>}
              {[...groups].map(([label, rs]) => (
                <div key={label} className="space-y-1">
                  <div className="text-muted-foreground text-xs font-medium">
                    {def.singular} {label}
                  </div>
                  {rs.map((r) => (
                    <Link key={r.object.id + r.rel} href={`/hub/memory/${r.object.id}`} className="hover:bg-accent/60 -mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm">
                      <TypeIcon type={r.object.type} />
                      <span className="truncate">{r.object.title}</span>
                      <span className="text-muted-foreground ml-auto text-xs">{TYPES[r.object.type].singular}</span>
                    </Link>
                  ))}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
        <div className="space-y-8">
          {updates.length > 0 && (
            <Card className="border-amber-300 dark:border-amber-700" data-testid="doc-updates">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="size-4" /> Suggested update{updates.length > 1 ? "s" : ""}
                </CardTitle>
                <CardDescription>
                  Newer items say part of this doc is out of date.{" "}
                  {updates[0].owner_id === user.id ? "You own it, so it's your call." : `${updates[0].owner_name} owns it and decides.`}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {updates.map((u) => (
                  <div key={u.id} className="space-y-2" data-testid="doc-update">
                    <p className="text-sm">{u.reason}</p>
                    <div className="space-y-1 font-mono text-xs">
                      <div className="rounded bg-red-50 px-2 py-1 text-red-900 line-through dark:bg-red-950/40 dark:text-red-200">{u.old_text}</div>
                      <div className="rounded bg-emerald-50 px-2 py-1 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">{u.new_text}</div>
                    </div>
                    {u.evidence && (
                      <p className="text-muted-foreground text-xs">
                        Evidence: {u.evidence.title}
                        {u.evidence.author ? ` · ${u.evidence.author}` : ""} · found by {u.detector === "claude" ? "Claude" : "change rules"}
                      </p>
                    )}
                    <DocUpdateActions id={u.id} canDecide={u.owner_id === user.id || isAdmin(user)} />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          {record?.body && o.type === "document" && (
            <Card>
              <CardHeader>
                <CardTitle>Content</CardTitle>
              </CardHeader>
              <CardContent>
                <pre className="max-h-96 overflow-auto text-sm leading-relaxed whitespace-pre-wrap" data-testid="doc-body">
                  {record.body}
                </pre>
              </CardContent>
            </Card>
          )}
          {sources.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Source</CardTitle>
                <CardDescription>The item this {def.singular.toLowerCase()} was mapped from</CardDescription>
              </CardHeader>
              <CardContent>
                <EntryList entries={sources} viewerId={user.id} />
              </CardContent>
            </Card>
          )}
          {versions.length > 0 && (
            <Card data-testid="history">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <History className="size-4" /> History
                </CardTitle>
                <CardDescription>Every version of this doc kept in Memory</CardDescription>
              </CardHeader>
              <CardContent>
                <ol className="divide-y text-sm">
                  {versions.map((v, i) => (
                    <li key={v.version} className="flex flex-wrap items-center gap-2 py-2">
                      <Badge variant={i === 0 ? "default" : "outline"}>v{v.version}</Badge>
                      <span>{KIND[v.change_kind] ?? v.change_kind}</span>
                      {v.changed_by_name && <span className="text-muted-foreground">by {v.changed_by_name}</span>}
                      <span className="text-muted-foreground">
                        · <RelativeTime iso={new Date(v.created_at + "Z").toISOString()} />
                      </span>
                      {v.note && <span className="text-muted-foreground w-full text-xs">{v.note}</span>}
                      {i > 0 && canEdit && (
                        <span className="ml-auto">
                          <RestoreButton entryId={record!.id} version={v.version} />
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Mentioned in</CardTitle>
              <CardDescription>Items you can see that point to this {def.singular.toLowerCase()}</CardDescription>
            </CardHeader>
            <CardContent>
              {mentions.length ? <EntryList entries={mentions} viewerId={user.id} /> : <p className="text-muted-foreground text-sm">No mentions yet.</p>}
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  );
}
