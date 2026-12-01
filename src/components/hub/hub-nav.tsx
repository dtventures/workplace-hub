"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

export const HUB_TABS = [
  { id: "memory", label: "Memory" },
  { id: "skills", label: "Skills" },
  { id: "workflows", label: "Workflows" },
  { id: "drive", label: "Drive" },
  { id: "agents", label: "Agents" },
  { id: "bot", label: "Bot" },
] as const;

export function HubNav() {
  const pathname = usePathname();
  const params = useSearchParams();
  const active = pathname.startsWith("/hub/skills")
    ? "skills"
    : pathname.startsWith("/hub/workflows")
      ? "workflows"
      : pathname.startsWith("/hub/drive")
      ? "drive"
      : pathname.startsWith("/hub/memory")
      ? "memory"
      : pathname.startsWith("/hub/settings")
        ? "settings"
        : (params.get("tab") ?? "memory");
  return (
    <nav className="flex items-center gap-1 overflow-x-auto">
      {HUB_TABS.map((t) => (
        <Link
          key={t.id}
          href={t.id === "memory" ? "/hub" : `/hub?tab=${t.id}`}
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
