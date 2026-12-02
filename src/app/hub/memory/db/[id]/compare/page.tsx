import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { requireUser } from "@/lib/session";
import { compareRows, getCollection } from "@/lib/collections";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ComparePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ a?: string; b?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { a, b } = await searchParams;
  const data = getCollection(user, id);
  if (!data || !a || !b) notFound();
  let cmp;
  try {
    cmp = compareRows(user, id, a, b);
  } catch {
    notFound();
  }
  const name = (r: typeof cmp.a) => (data.collection.columns.some((c) => c.kind === "autonumber") ? `v${r.seq}` : `Row ${r.seq}`);
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <Button variant="ghost" size="sm" asChild>
        <Link href={`/hub/memory/db/${id}`}>
          <ArrowLeft /> {data.collection.title}
        </Link>
      </Button>
      <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight" data-testid="compare-title">
        {name(cmp.a)} <ArrowRight className="text-muted-foreground size-5" /> {name(cmp.b)}
      </h1>
      <Card>
        <CardHeader>
          <CardTitle>Fields</CardTitle>
          <CardDescription>{cmp.fields.length ? `${cmp.fields.length} changed` : "No short fields changed"}</CardDescription>
        </CardHeader>
        {cmp.fields.length > 0 && (
          <CardContent>
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-[10rem_1fr]">
              {cmp.fields.map((f) => (
                <div key={f.key} className="contents">
                  <dt className="text-muted-foreground">{f.label}</dt>
                  <dd className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-red-50 px-1.5 text-red-900 line-through dark:bg-red-950/40 dark:text-red-200">{f.before || "empty"}</span>
                    <ArrowRight className="text-muted-foreground size-3.5" />
                    <span className="rounded bg-emerald-50 px-1.5 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">{f.after || "empty"}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </CardContent>
        )}
      </Card>
      {cmp.text.map((t) => (
        <Card key={t.key} data-testid="text-diff">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {t.label}
              <Badge variant="outline" className="text-emerald-700 dark:text-emerald-300">+{t.added}</Badge>
              <Badge variant="outline" className="text-red-700 dark:text-red-300">-{t.removed}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="max-h-[60vh] overflow-auto rounded-lg border text-xs leading-6">
              {t.diff.map((l, i) => (
                <div
                  key={i}
                  className={cn(
                    "px-3 whitespace-pre-wrap",
                    l.op === "add" && "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
                    l.op === "del" && "bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200"
                  )}
                >
                  <span className="text-muted-foreground mr-2 select-none">{l.op === "add" ? "+" : l.op === "del" ? "-" : " "}</span>
                  {l.text || " "}
                </div>
              ))}
            </pre>
          </CardContent>
        </Card>
      ))}
    </main>
  );
}
