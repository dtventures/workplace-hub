"use client";

import { useActionState, useEffect, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { saveProfile } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ProfileForm({ defaults, mode = "onboarding" }: { defaults: { name: string; role: string; team: string }; mode?: "onboarding" | "settings" }) {
  const [state, action, pending] = useActionState(saveProfile, undefined);
  // Workflows run on the employee's own clock.
  const [tz, setTz] = useState("");
  useEffect(() => setTz(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  return (
    <form action={action} className="grid gap-5 sm:grid-cols-2">
      <input type="hidden" name="timezone" value={tz} />
      {mode === "settings" && <input type="hidden" name="intent" value="settings" />}
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor="name">Full name</Label>
        <Input id="name" name="name" defaultValue={defaults.name} required />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="role">Role</Label>
        <Input id="role" name="role" defaultValue={defaults.role} placeholder="Software engineer" required />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="team">Team</Label>
        <Input id="team" name="team" defaultValue={defaults.team} placeholder="Platform" required />
        <p className="text-muted-foreground text-xs">We&apos;ll set up your tools, skills and workflows to match your team.</p>
      </div>
      {state?.error && <p className="text-destructive text-sm sm:col-span-2">{state.error}</p>}
      {state?.ok && <p className="text-sm text-emerald-600 sm:col-span-2">{state.ok}</p>}
      <div className={mode === "onboarding" ? "step-actions" : "flex justify-end sm:col-span-2"}>
        {mode === "onboarding" && <span />}
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {mode === "settings" ? "Save profile" : "Continue"}
          {mode === "onboarding" && <ArrowRight />}
        </Button>
      </div>
    </form>
  );
}
