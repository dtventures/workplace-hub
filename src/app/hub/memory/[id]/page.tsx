import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, Users, Building } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getObject, type Related } from "@/lib/memory";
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

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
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
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-6">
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
        <div className="space-y-6">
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
