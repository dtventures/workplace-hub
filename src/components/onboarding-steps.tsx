"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const STEPS = [
  { href: "/onboarding/profile", label: "Profile" },
  { href: "/onboarding/tools", label: "Connect tools" },
  { href: "/onboarding/sharing", label: "Sharing" },
  { href: "/onboarding/review", label: "Review" },
];

export function OnboardingSteps() {
  const pathname = usePathname();
  const current = Math.max(0, STEPS.findIndex((s) => pathname.startsWith(s.href)));
  return (
    <ol className="flex w-full items-center gap-2 text-sm">
      {STEPS.map((step, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={step.href} className="flex flex-1 items-center gap-2">
            <Link
              href={step.href}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-center gap-2 whitespace-nowrap",
                active ? "text-foreground font-medium" : "text-muted-foreground",
                i > current && "pointer-events-none"
              )}
            >
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs",
                  done && "bg-primary text-primary-foreground border-primary",
                  active && "border-primary"
                )}
              >
                {done ? <Check className="size-3.5" /> : i + 1}
              </span>
              <span className="hidden sm:inline">{step.label}</span>
            </Link>
            {i < STEPS.length - 1 && <div className={cn("h-px flex-1", done ? "bg-primary" : "bg-border")} />}
          </li>
        );
      })}
    </ol>
  );
}
