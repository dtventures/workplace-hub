import Link from "next/link";
import { Building2, Lock, Users } from "lucide-react";
import { cn } from "@/lib/utils";

interface Node {
  path: string;
  name: string;
  count: number;
  children: Node[];
}

function build(locations: { location: string; count: number }[]): Node[] {
  const root: Node = { path: "", name: "", count: 0, children: [] };
  for (const { location, count } of locations) {
    let node = root;
    const parts = location.split("/");
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      let child = node.children.find((c) => c.path === path);
      if (!child) node.children.push((child = { path, name: part, count: 0, children: [] }));
      child.count += count;
      node = child;
    });
  }
  return root.children;
}

const ROOT_ICON: Record<string, React.ElementType> = { people: Lock, teams: Users, org: Building2 };

function Branch({ nodes, active, depth }: { nodes: Node[]; active?: string; depth: number }) {
  return (
    <ul className={cn(depth > 0 && "border-l pl-2")}>
      {nodes.map((n) => {
        const Icon = depth === 0 ? ROOT_ICON[n.name] : null;
        const isActive = active === n.path;
        return (
          <li key={n.path}>
            <Link
              href={`/hub?prefix=${encodeURIComponent(n.path)}`}
              className={cn(
                "hover:bg-accent flex items-center justify-between gap-2 rounded-md px-2 py-1 text-sm",
                isActive && "bg-accent font-medium"
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                {Icon && <Icon className="text-muted-foreground size-3.5 shrink-0" />}
                <span className="truncate">{n.name}</span>
              </span>
              <span className="text-muted-foreground text-xs">{n.count}</span>
            </Link>
            {n.children.length > 0 && depth < 3 && <Branch nodes={n.children} active={active} depth={depth + 1} />}
          </li>
        );
      })}
    </ul>
  );
}

export function LocationTree({ locations, active }: { locations: { location: string; count: number }[]; active?: string }) {
  return (
    <nav className="space-y-1" aria-label="Context locations">
      <Link
        href="/hub"
        className={cn("hover:bg-accent block rounded-md px-2 py-1 text-sm", !active && "bg-accent font-medium")}
      >
        Everything you can see
      </Link>
      <Branch nodes={build(locations)} active={active} depth={0} />
    </nav>
  );
}
