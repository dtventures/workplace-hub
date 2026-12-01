"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

export const HUB_TABS = [
  { id: "context", label: "Context" },
  { id: "skills", label: "Skills" },
  { id: "workflows", label: "Workflows" },
  { id: "drive", label: "Drive" },
  { id: "apps", label: "Apps" },
  { id: "agents", label: "Agents" },
] as const;

export function HubNav() {
  const pathname = usePathname();
  const params = useSearchParams();
  const active = pathname.startsWith("/hub/skills") ? "skills" : pathname.startsWith("/hub/workflows") ? "workflows" : (params.get("tab") ?? "context");
  return (
    <nav className="flex items-center gap-1 overflow-x-auto">
      {HUB_TABS.map((t) => (
        <Link
          key={t.id}
          href={t.id === "context" ? "/hub" : `/hub?tab=${t.id}`}
          aria-current={active === t.id ? "page" : undefined}
          className={cn(
            "rounded-md px-3 py-1.5 text-sm whitespace-nowrap",
            active === t.id ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
