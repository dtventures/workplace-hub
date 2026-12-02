import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, Users, Building, History, Sparkles, ExternalLink, EyeOff, Table2, UserCheck } from "lucide-react";
import { requireUser } from "@/lib/session";
import { allGroups, listEntryVersions, listObjects, listSpaces, type MemoryObject, type Related } from "@/lib/memory";
import { objectView } from "@/lib/memory-view";
import { COLLECTION_TEMPLATES, RELATIONS, type ObjectType, type Relation } from "@/lib/ontology";
import { AddLink, PrivateBadge, PropEditor, SpaceSelect, Unlink, type RelChoice } from "@/components/hub/memory/record-forms";
import { DatabaseLink, NewDatabase } from "@/components/hub/memory/database-forms";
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
  const data = objectView(user, (await params).id);
  if (!data) notFound();
  const { object: o, related, sources, mentions, fields, hidden_fields, databases } = data;
  const def = TYPES[o.type];
  const groups = new Map<string, Related[]>();
  for (const r of related) groups.set(r.label, [...(groups.get(r.label) ?? []), r]);
  const spaces = listSpaces(user);
  const shared = [...sources, ...mentions].map((e) => e.visibility);
  const widest =
    o.space === "attendees" ? "attendees" : o.base_visibility === "org" || o.space === "org" || shared.includes("org") ? "org" : o.space?.startsWith("team:") || shared.includes("team") ? "team" : "private";
  const Vis = { org: Building, team: Users, private: Lock, attendees: UserCheck }[widest];
  const spaceName = o.space?.startsWith("team:") ? spaces.find((s) => s.id === o.space)?.name : undefined;
  const visText = {
    org: "Everyone can see this",
    team: spaceName ? `Members of ${spaceName} can see this` : "Your team can see this",
    private: "Only you can see this",
    attendees: "Only the people in this meeting can see this",
  }[widest];
  // Relations this record can take, both ways, with the records you could link it to.
  const pool = new Map<ObjectType, MemoryObject[]>();
  const candidates = (types: readonly ObjectType[]) =>
    types.flatMap((t) => (pool.has(t) ? pool.get(t)! : (pool.set(t, listObjects(user, { type: t, limit: 200 })), pool.get(t)!))).filter((x) => x.id !== o.id);
  const isSelf = o.key === `email:${user.email.toLowerCase()}`;
  const choices: RelChoice[] = [];
  for (const [rel, r] of Object.entries(RELATIONS) as [Relation, (typeof RELATIONS)[Relation] & { editable?: boolean; access?: boolean }][]) {
    if (!r.editable) continue;
    if ((rel === "member_of" || rel === "reports_to") && !isAdmin(user) && !(rel === "reports_to" && isSelf)) continue;
    if ((r.from as readonly string[]).includes(o.type))
      choices.push({ rel, direction: "out", label: `${def.singular} ${r.label}…`, targets: candidates(r.to).map(({ id, title, type }) => ({ id, title, type })) });
    if ((r.to as readonly string[]).includes(o.type) && rel !== "reports_to" && rel !== "member_of")
      choices.push({ rel, direction: "in", label: `${def.singular} ${r.inverse}…`, targets: candidates(r.from).map(({ id, title, type }) => ({ id, title, type })) });
  }
  const canMove = o.created_by === user.id || isAdmin(user);
  const groupName = new Map(allGroups().map((g) => [g.id, g.name]));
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
          <span className="inline-flex items-center gap-1" data-testid="visibility">
            <Vis className="size-3.5" />
            {visText}
          </span>
          {(o.space || canMove) && def.type !== "person" && def.type !== "team" && (
            <SpaceSelect id={o.id} space={o.space} spaces={spaces.map(({ id, name }) => ({ id, name }))} disabled={!canMove} meeting={o.type === "meeting"} />
          )}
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
          {(def.props.length > 0 || fields.length > 0 || hidden_fields > 0) && (
            <Card>
              <CardHeader>
                <CardTitle>Properties</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-1.5 text-sm" data-testid="props">
                  {def.props.map((p) => (
                    <div key={p.key} className="contents">
                      <dt className="text-muted-foreground">{p.label}</dt>
                      <dd className="min-w-0 truncate">
                        {p.editable && p.kind !== "url" ? <PropEditor id={o.id} prop={p.key} label={p.label} value={o.props[p.key] ?? ""} kind={p.kind} /> : <PropValue kind={p.kind} value={o.props[p.key]} />}
                      </dd>
                    </div>
                  ))}
                  {fields.map((f) => (
                    <div key={f.key} className="contents" data-field={f.key}>
                      <dt className="text-muted-foreground flex flex-col">
                        {f.label}
                        {f.readers.length > 0 && <PrivateBadge readers={f.readers.map((r) => groupName.get(r) ?? r)} />}
                      </dt>
                      <dd className="min-w-0">
                        <PropEditor id={o.id} prop={f.key} label={f.label} value={f.value} kind={f.kind} field />
                      </dd>
                    </div>
                  ))}
                </dl>
                {hidden_fields > 0 && (
                  <p className="text-muted-foreground flex items-center gap-1 text-xs" data-testid="hidden-fields">
                    <EyeOff className="size-3.5" /> {hidden_fields} private propert{hidden_fields === 1 ? "y" : "ies"} hidden from you
                  </p>
                )}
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
                    <div key={r.object.id + r.rel} className="group hover:bg-accent/60 -mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm">
                      <Link href={`/hub/memory/${r.object.id}`} className="flex min-w-0 flex-1 items-center gap-2">
                        <TypeIcon type={r.object.type} />
                        <span className="truncate">{r.object.title}</span>
                        {r.object.props.date && <span className="text-muted-foreground shrink-0 text-xs">{r.object.props.date}</span>}
                      </Link>
                      <span className="text-muted-foreground text-xs">{TYPES[r.object.type].singular}</span>
                      {r.manual && (RELATIONS[r.rel] as { editable?: boolean }).editable && (
                        <Unlink from={r.direction === "out" ? o.id : r.object.id} rel={r.rel} to={r.direction === "out" ? r.object.id : o.id} label={r.object.title} />
                      )}
                    </div>
                  ))}
                </div>
              ))}
              <AddLink id={o.id} choices={choices} />
            </CardContent>
          </Card>
          {o.type !== "person" && o.type !== "team" && (
            <Card data-testid="databases">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Table2 className="size-4" /> Databases
                </CardTitle>
                <CardDescription>Small tables inside this {def.singular.toLowerCase()}, like a draft tracker with numbered versions</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {databases.map((d) => (
                  <DatabaseLink key={d.id} id={d.id} title={d.title} rows={d.rows} template={d.template} />
                ))}
                <NewDatabase parentId={o.id} templates={Object.entries(COLLECTION_TEMPLATES).map(([id, t]) => ({ id, label: t.label, description: t.description }))} />
              </CardContent>
            </Card>
          )}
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
          {record?.body && (o.type === "document" || o.type === "meeting") && (
            <Card>
              <CardHeader>
                <CardTitle>{o.type === "meeting" ? "Notes and transcript" : "Content"}</CardTitle>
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
