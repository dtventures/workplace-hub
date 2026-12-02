"use client";

import { useEffect, useState } from "react";
import { timeAgo } from "./activity-feed";

/** Renders after mount to avoid server/client clock mismatches. */
export function RelativeTime({ iso }: { iso: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => setText(timeAgo(iso)), [iso]);
  return <time dateTime={iso}>{text ?? new Date(iso).toISOString().slice(0, 10)}</time>;
}
