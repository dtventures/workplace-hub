import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { OBJECT_TYPES, TYPES, type ObjectType } from "@/lib/ontology";
import { summarize, type MemoryObject } from "@/lib/memory";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TypeIcon } from "./type-icon";

export function MemoryOverview({ counts, recent }: { counts: Record<ObjectType, number>; recent: Record<ObjectType, MemoryObject[]> }) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3" data-testid="memory-overview">
      {OBJECT_TYPES.map((t) => (
        <Card key={t} className="gap-3">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TypeIcon type={t} className="text-foreground" /> {TYPES[t].label}
              <span className="text-muted-foreground ml-auto text-sm font-normal tabular-nums">{counts[t]}</span>
            </CardTitle>
            <CardDescription>{TYPES[t].description}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-1">
            {recent[t].length === 0 && <p className="text-muted-foreground text-sm">None yet.</p>}
            {recent[t].map((o) => (
              <Link key={o.id} href={`/hub/memory/${o.id}`} className="hover:bg-accent/60 -mx-2 rounded-md px-2 py-1.5">
                <div className="truncate text-sm font-medium">{o.title}</div>
                {summarize(o) && <div className="text-muted-foreground truncate text-xs">{summarize(o)}</div>}
              </Link>
            ))}
            {counts[t] > 0 && (
              <Link href={`/hub?db=${TYPES[t].slug}`} className="text-muted-foreground hover:text-foreground mt-auto flex items-center gap-1 pt-2 text-xs">
                View all {TYPES[t].label.toLowerCase()} <ArrowRight className="size-3" />
              </Link>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
