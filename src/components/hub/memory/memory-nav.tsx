import Link from "next/link";
import { Inbox, LayoutGrid } from "lucide-react";
import { OBJECT_TYPES, TYPES, type ObjectType } from "@/lib/ontology";
import { cn } from "@/lib/utils";
import { TypeIcon } from "./type-icon";

export function MemoryNav({ active, counts, items }: { active: string; counts: Record<ObjectType, number>; items: number }) {
  const row = (href: string, id: string, icon: React.ReactNode, label: string, n?: number) => (
    <Link
      key={id}
      href={href}
      aria-current={active === id ? "page" : undefined}
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap lg:w-full",
        active === id ? "bg-background font-medium shadow-xs lg:shadow-none lg:bg-accent" : "text-muted-foreground hover:text-foreground hover:bg-accent/60"
      )}
    >
      {icon}
      <span className="flex-1">{label}</span>
      {n !== undefined && <span className="text-muted-foreground text-xs tabular-nums">{n}</span>}
    </Link>
  );
  return (
    <nav aria-label="Memory" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
      {row("/hub", "overview", <LayoutGrid className="text-muted-foreground size-4" />, "Overview")}
      <div className="text-muted-foreground hidden px-2.5 pt-4 pb-1 text-xs font-medium lg:block">Databases</div>
      {OBJECT_TYPES.map((t) => row(`/hub?db=${TYPES[t].slug}`, TYPES[t].slug, <TypeIcon type={t} />, TYPES[t].label, counts[t]))}
      <div className="text-muted-foreground hidden px-2.5 pt-4 pb-1 text-xs font-medium lg:block">Raw items</div>
      {row("/hub?db=items", "items", <Inbox className="text-muted-foreground size-4" />, "Everything synced", items)}
    </nav>
  );
}
