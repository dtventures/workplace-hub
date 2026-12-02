"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { HubEvent, Presence } from "@/lib/bus";

interface LiveState {
  online: Presence[];
  events: HubEvent[];
  connected: boolean;
}

const LiveContext = createContext<LiveState>({ online: [], events: [], connected: false });
export const useLive = () => useContext(LiveContext);

/** Types that change what's on screen, so the page re-fetches server data when they arrive. */
const REFRESH_ON = new Set([
  "sync.completed",
  "context.written",
  "connector.disconnected",
  "skill.created",
  "skill.versioned",
  "skill.requested",
  "skill.run_succeeded",
  "skill.run_failed",
  "member.joined",
  "workflow.created",
  "workflow.ran",
  "drive.uploaded",
  "drive.generated",
]);

export function LiveProvider({ initialEvents, children }: { initialEvents: HubEvent[]; children: React.ReactNode }) {
  const [state, setState] = useState<LiveState>({ online: [], events: initialEvents, connected: false });
  const router = useRouter();
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const es = new EventSource("/api/live?where=hub");
    es.onopen = () => setState((s) => ({ ...s, connected: true }));
    es.onerror = () => setState((s) => ({ ...s, connected: false }));
    es.addEventListener("presence", (e) => {
      const online = JSON.parse((e as MessageEvent).data) as Presence[];
      setState((s) => ({ ...s, online }));
    });
    es.addEventListener("activity", (e) => {
      const ev = JSON.parse((e as MessageEvent).data) as HubEvent;
      setState((s) => (s.events.some((x) => x.id === ev.id) ? s : { ...s, events: [ev, ...s.events].slice(0, 50) }));
      if (REFRESH_ON.has(ev.type)) {
        if (refreshTimer.current) clearTimeout(refreshTimer.current);
        refreshTimer.current = setTimeout(() => router.refresh(), 400);
      }
    });
    return () => es.close();
  }, [router]);

  return <LiveContext.Provider value={state}>{children}</LiveContext.Provider>;
}
