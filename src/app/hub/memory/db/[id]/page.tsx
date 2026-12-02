import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, EyeOff, Lock } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getCollection } from "@/lib/collections";
import { allGroups } from "@/lib/memory";
import { COLLECTION_TEMPLATES, TYPES } from "@/lib/ontology";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DatabaseTable } from "@/components/hub/memory/database-forms";
import { TypeIcon } from "@/components/hub/memory/type-icon";

export const dynamic = "force-dynamic";

export default async function DatabasePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const data = getCollection(user, (await params).id);
  if (!data) notFound();
  const { collection: c, rows, parent, hidden_columns, hidden_rows, can_manage } = data;
  const back = parent ? { href: `/hub/memory/${parent.id}`, label: parent.title } : { href: `/hub?space=${encodeURIComponent(c.space ?? "org")}`, label: "Teamspace" };
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <Button variant="ghost" size="sm" asChild>
        <Link href={back.href}>
          <ArrowLeft /> {back.label}
        </Link>
      </Button>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{c.title}</h1>
        <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {parent && (
            <span className="inline-flex items-center gap-1">
              <TypeIcon type={parent.type} /> Inside {TYPES[parent.type].singular.toLowerCase()} {parent.title}
            </span>
          )}
          <span>{COLLECTION_TEMPLATES[c.template]?.label ?? "Table"}</span>
          {c.row_access === "author" && (
            <span className="inline-flex items-center gap-1">
              <Lock className="size-3.5" /> Each person sees only the rows they wrote
            </span>
          )}
          {(hidden_columns > 0 || hidden_rows > 0) && (
            <span className="inline-flex items-center gap-1" data-testid="hidden-note">
              <EyeOff className="size-3.5" />
              {[hidden_columns && `${hidden_columns} column${hidden_columns > 1 ? "s" : ""}`, hidden_rows && `${hidden_rows} row${hidden_rows > 1 ? "s" : ""}`].filter(Boolean).join(" and ")} hidden from you
            </span>
          )}
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Rows</CardTitle>
          <CardDescription>Click a row to open it. Tick two to see what changed between them.</CardDescription>
        </CardHeader>
        <CardContent>
          <DatabaseTable
            id={c.id}
            columns={c.columns}
            rows={rows}
            canManage={can_manage}
            rowAccess={c.row_access}
            groups={allGroups()}
          />
        </CardContent>
      </Card>
    </main>
  );
}
