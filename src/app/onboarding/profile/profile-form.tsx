"use client";

import { useActionState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { saveProfile } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ProfileForm({ defaults }: { defaults: { name: string; role: string; team: string } }) {
  const [state, action, pending] = useActionState(saveProfile, undefined);
  return (
    <form action={action} className="grid gap-5 sm:grid-cols-2">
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
      </div>
      {state?.error && <p className="text-destructive text-sm sm:col-span-2">{state.error}</p>}
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          Continue
          <ArrowRight />
        </Button>
      </div>
    </form>
  );
}
