"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Lock, Plus } from "lucide-react";
import { toast } from "sonner";
import { addPrivateField, addTeamspace, setTeamspaceMember, type Result } from "@/app/memory-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { ObjectType } from "@/lib/ontology";

const report = (r: Result): void => {
  if (r.error) toast.error(r.error);
  else if (r.ok) toast.success(r.ok);
};

/** Admins: a new group (Leadership, People Ops, a launch team). Access then follows membership. */
export function NewTeamspace() {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!open)
    return (
      <Button variant="ghost" size="sm" className="text-muted-foreground w-full justify-start" onClick={() => setOpen(true)} data-testid="new-teamspace">
        <Plus /> New teamspace
      </Button>
    );
  return (
    <form
      className="space-y-2 px-1"
      onSubmit={(e) => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get("name"));
        start(async () => {
          const r = await addTeamspace(name);
          report(r);
          if (r.id) router.push(`/hub?space=${encodeURIComponent(r.id)}`);
        });
      }}
    >
      <Input name="name" required autoFocus placeholder="People Ops" aria-label="Teamspace name" className="h-8" />
      <div className="flex gap-1">
        <Button size="sm" type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Check />} Create
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Admins: who's in a teamspace. Adding someone shares everything in it with them. */
export function MemberToggle({ space, userId, name, member, locked }: { space: string; userId: string; name: string; member: boolean; locked?: boolean }) {
  const [on, setOn] = useState(member);
  const [pending, start] = useTransition();
  return (
    <Switch
      checked={on}
      disabled={locked || pending}
      aria-label={`${name} is a member`}
      onCheckedChange={(v) =>
        start(async () => {
          const r = await setTeamspaceMember(space, userId, v);
          report(r);
          if (!r.error) setOn(v);
        })
      }
    />
  );
}

/** Admins: add a property to a core database that only some groups can read (Salary on People). */
export function AddPrivateField({ type, groups }: { type: ObjectType; groups: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  if (!open)
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="add-field">
        <Lock /> Add a private property
      </Button>
    );
  return (
    <form
      className="bg-card flex w-full flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center"
      data-testid="add-field-form"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        start(async () => {
          const reader = String(f.get("readers"));
          const r = await addPrivateField(type, String(f.get("label")), reader ? [reader] : [], String(f.get("kind")) as "text");
          report(r);
          if (!r.error) setOpen(false);
        });
      }}
    >
      <Input name="label" required autoFocus placeholder="Salary" aria-label="Property name" className="sm:flex-1" />
      <NativeSelect name="kind" aria-label="Type" defaultValue="text">
        <NativeSelectOption value="text">Text</NativeSelectOption>
        <NativeSelectOption value="number">Number</NativeSelectOption>
        <NativeSelectOption value="date">Date</NativeSelectOption>
      </NativeSelect>
      <NativeSelect name="readers" aria-label="Who can see it" defaultValue={groups[0]?.id ?? ""}>
        <NativeSelectOption value="">Everyone</NativeSelectOption>
        {groups.map((g) => (
          <NativeSelectOption key={g.id} value={g.id}>
            Only {g.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <Button size="sm" type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Check />} Add
      </Button>
    </form>
  );
}
