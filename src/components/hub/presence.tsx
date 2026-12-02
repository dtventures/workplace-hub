"use client";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useLive } from "./live";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

export function PresenceStack() {
  const { online, connected } = useLive();
  return (
    <div className="flex items-center gap-2">
      <span className={cn("size-2 rounded-full", connected ? "bg-emerald-500" : "bg-muted-foreground/40")} />
      <div className="flex -space-x-2">
        {online.slice(0, 6).map((p) => (
          <Tooltip key={p.userId}>
            <TooltipTrigger asChild>
              <Avatar className="ring-background size-7 ring-2">
                <AvatarFallback className="text-[10px]">{initials(p.name)}</AvatarFallback>
              </Avatar>
            </TooltipTrigger>
            <TooltipContent>
              {p.name} · {p.team}
            </TooltipContent>
          </Tooltip>
        ))}
      </div>
      <span className="text-muted-foreground hidden text-xs md:inline" data-testid="online-count">
        {online.length} online
      </span>
    </div>
  );
}
