import Link from "next/link";
import { FileText } from "lucide-react";
import type { SearchHit } from "@/lib/memory";
import { OBJECT_TYPES, TYPES, type ObjectType } from "@/lib/ontology";
import { Badge } from "@/components/ui/badge";
import { TypeIcon } from "./type-icon";

export function SearchResults({ q, hits }: { q: string; hits: SearchHit[] }) {
  if (!hits.length) return <p className="text-muted-foreground py-12 text-center text-sm">Nothing in memory matches &ldquo;{q}&rdquo;.</p>;
  return (
    <ul className="divide-y" data-testid="search-results">
      {hits.map((h) => {
        const isObj = h.kind === "object" && OBJECT_TYPES.includes(h.type as ObjectType);
        const inner = (
          <>
            {isObj ? <TypeIcon type={h.type as ObjectType} className="mt-0.5" /> : <FileText className="text-muted-foreground mt-0.5 size-4 shrink-0" />}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="truncate font-medium">{h.title}</span>
                <Badge variant={isObj ? "secondary" : "outline"} className="shrink-0">
                  {isObj ? TYPES[h.type as ObjectType].singular : `Item · ${h.type.replace("_", " ")}`}
                </Badge>
              </div>
              {h.snippet && <p className="text-muted-foreground line-clamp-2 text-sm">{h.snippet}</p>}
            </div>
          </>
        );
        return (
          <li key={h.kind + h.id}>
            {isObj ? (
              <Link href={`/hub/memory/${h.id}`} className="hover:bg-accent/50 -mx-2 flex gap-3 rounded-md px-2 py-3">
                {inner}
              </Link>
            ) : (
              <div className="flex gap-3 py-3">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
