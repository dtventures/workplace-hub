"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Link2, Loader2, Lock, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { createRecord, linkRecords, saveFieldValue, unlinkRecords, updateRecord, type Result } from "@/app/memory-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { ObjectType, Relation } from "@/lib/ontology";

export type Option = { id: string; title: string; type: ObjectType };
export type SpaceOption = { id: string; name: string };

const report = (r: Result): void => {
  if (r.error) toast.error(r.error);
  else if (r.ok) toast.success(r.ok);
};

/** "New project" / "New meeting": name it, pick where it lives, done. */
export function NewRecord({ type, singular, spaces, defaultSpace = "org" }: { type: ObjectType; singular: string; spaces: SpaceOption[]; defaultSpace?: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const options = type === "meeting" ? [...spaces, { id: "attendees", name: "Restricted: attendees only" }] : spaces;
  if (!open)
    return (
      <Button size="sm" onClick={() => setOpen(true)} data-testid="new-record">
        <Plus /> New {singular.toLowerCase()}
      </Button>
    );
  return (
    <form
      className="bg-card flex w-full flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center"
      data-testid="new-record-form"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const props: Record<string, string> = {};
        if (f.get("date")) props.date = String(f.get("date"));
        start(async () => {
          const r = await createRecord({ type, title: String(f.get("title")), space: String(f.get("space")), props });
          report(r);
          if (r.id) router.push(`/hub/memory/${r.id}`);
        });
      }}
    >
      <Input name="title" required autoFocus placeholder={type === "plan" ? "Q1 2027" : `${singular} name`} aria-label="Name" className="sm:flex-1" />
      {type === "meeting" && <Input name="date" type="date" aria-label="Date" className="sm:w-40" defaultValue={new Date().toISOString().slice(0, 10)} />}
      <NativeSelect name="space" defaultValue={defaultSpace} aria-label="Who can see it" className="w-full sm:w-56">
        {options.map((s) => (
          <NativeSelectOption key={s.id} value={s.id}>
            {s.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Check />} Create
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Editable properties (status, due, date…) and private fields the viewer may read. */
export function PropEditor({ id, prop, label, value, kind, field }: { id: string; prop: string; label: string; value: string; kind?: string; field?: boolean }) {
  const [v, setV] = useState(value);
  const [pending, start] = useTransition();
  const save = () => {
    if (v === value) return;
    start(async () => report(field ? await saveFieldValue(id, prop, v) : await updateRecord(id, { props: { [prop]: v } })));
  };
  return (
    <Input
      value={v}
      type={kind === "date" ? "date" : kind === "number" ? "number" : "text"}
      onChange={(e) => setV(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
      aria-label={label}
      placeholder="Add…"
      disabled={pending}
      className={`h-8 border-transparent bg-transparent px-2 shadow-none hover:border-[var(--border)] focus-visible:bg-[var(--card)] ${kind === "date" ? "w-44" : ""}`}
      data-prop={prop}
    />
  );
}

/** Move a record to another space (only its creator or an admin). */
export function SpaceSelect({ id, space, spaces, disabled, meeting }: { id: string; space: string | null; spaces: SpaceOption[]; disabled?: boolean; meeting?: boolean }) {
  const [pending, start] = useTransition();
  const options = meeting ? [...spaces, { id: "attendees", name: "Restricted: attendees only" }] : spaces;
  return (
    <NativeSelect
      size="sm"
      aria-label="Who can see it"
      defaultValue={space ?? ""}
      disabled={disabled || pending}
      data-testid="space-select"
      onChange={(e) => start(async () => report(await updateRecord(id, { space: e.target.value })))}
    >
      {!space && <NativeSelectOption value="">Shared from its app</NativeSelectOption>}
      {options.map((s) => (
        <NativeSelectOption key={s.id} value={s.id}>
          {s.name}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

export type RelChoice = { rel: Relation; direction: "out" | "in"; label: string; targets: Option[] };

/** Link this record to another: pick how they relate, then which record. */
export function AddLink({ id, choices }: { id: string; choices: RelChoice[] }) {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [pending, start] = useTransition();
  if (!choices.length) return null;
  if (!open)
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="add-link">
        <Link2 /> Add link
      </Button>
    );
  const c = choices[i];
  return (
    <form
      className="flex flex-col gap-2"
      data-testid="add-link-form"
      onSubmit={(e) => {
        e.preventDefault();
        const to = String(new FormData(e.currentTarget).get("to"));
        if (!to) return;
        start(async () => {
          const r = c.direction === "out" ? await linkRecords(id, c.rel, to) : await linkRecords(to, c.rel, id);
          report(r);
          if (!r.error) setOpen(false);
        });
      }}
    >
      <NativeSelect aria-label="Relation" value={String(i)} onChange={(e) => setI(Number(e.target.value))} className="w-full">
        {choices.map((x, n) => (
          <NativeSelectOption key={`${x.rel}:${x.direction}`} value={n}>
            {x.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect name="to" aria-label="Record" className="w-full" key={i}>
        {c.targets.length === 0 && <NativeSelectOption value="">Nothing to link yet</NativeSelectOption>}
        {c.targets.map((t) => (
          <NativeSelectOption key={t.id} value={t.id}>
            {t.title}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={pending || !c.targets.length}>
          {pending ? <Loader2 className="animate-spin" /> : <Check />} Link
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function Unlink({ from, rel, to, label }: { from: string; rel: Relation; to: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      aria-label={`Remove link to ${label}`}
      title="Remove this link"
      disabled={pending}
      onClick={(e) => {
        e.preventDefault();
        start(async () => report(await unlinkRecords(from, rel, to)));
      }}
      className="text-muted-foreground hover:text-foreground rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
    >
      {pending ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />}
    </button>
  );
}

export function PrivateBadge({ readers }: { readers: string[] }) {
  return (
    <span className="text-muted-foreground inline-flex items-center gap-1 text-[11px]" title={`Only ${readers.join(", ")} (and admins) can see this`}>
      <Lock className="size-3" /> {readers.join(", ")}
    </span>
  );
}
