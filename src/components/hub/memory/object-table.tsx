import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { TYPES, type ObjectType } from "@/lib/ontology";
import type { MemoryObject } from "@/lib/memory";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TypeIcon } from "./type-icon";

const STATUS_DONE = /done|closed|merged|complete/i;

export function PropValue({ kind, value }: { kind?: string; value?: string }) {
  if (!value) return <span className="text-muted-foreground">-</span>;
  if (kind === "url")
    return (
      <a href={value} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
        Open <ExternalLink className="size-3" />
      </a>
    );
  if (kind === "status") return <Badge variant={STATUS_DONE.test(value) ? "secondary" : "outline"}>{value}</Badge>;
  return <span>{value}</span>;
}

export function ObjectTable({ type, objects }: { type: ObjectType; objects: MemoryObject[] }) {
  const def = TYPES[type];
  if (!objects.length)
    return <p className="text-muted-foreground py-12 text-center text-sm">No {def.label.toLowerCase()} yet. They appear as your apps and agents add items.</p>;
  return (
    <Table data-testid="object-table">
      <TableHeader>
        <TableRow>
          <TableHead className="w-[40%]">Name</TableHead>
          {def.props.map((p) => (
            <TableHead key={p.key} className="hidden md:table-cell">
              {p.label}
            </TableHead>
          ))}
          <TableHead className="text-right">Links</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {objects.map((o) => (
          <TableRow key={o.id}>
            <TableCell className="max-w-0 whitespace-normal">
              <Link href={`/hub/memory/${o.id}`} className="flex items-center gap-2 font-medium hover:underline">
                <TypeIcon type={o.type} />
                <span className="truncate">{o.title}</span>
              </Link>
            </TableCell>
            {def.props.map((p) => (
              <TableCell key={p.key} className="hidden md:table-cell">
                <PropValue kind={p.kind} value={o.props[p.key]} />
              </TableCell>
            ))}
            <TableCell className="text-muted-foreground text-right tabular-nums">{o.link_count ?? 0}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
