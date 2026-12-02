"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Check, GitCompare, Loader2, Lock, Plus, Settings2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { addDatabaseRow, newDatabase, removeDatabaseRow, saveColumn, saveDatabaseRow, saveRowAccess, type Result } from "@/app/memory-actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Column, ColumnKind } from "@/lib/ontology";
import { cn } from "@/lib/utils";

const report = (r: Result): void => {
  if (r.error) toast.error(r.error);
  else if (r.ok) toast.success(r.ok);
};

type Template = { id: string; label: string; description: string };

/** One click to add structure: a draft tracker, decision log or checklist inside this record. */
export function NewDatabase({ parentId, space, templates }: { parentId?: string; space?: string; templates: Template[] }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!open)
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="new-database">
        <Plus /> Add a database
      </Button>
    );
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="database-templates">
      {templates.map((t) => (
        <button
          key={t.id}
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await newDatabase({ parentId, space, template: t.id });
              report(r);
              if (r.id) router.push(`/hub/memory/db/${r.id}`);
            })
          }
          className="hover:bg-accent/60 rounded-lg border p-3 text-left transition-colors disabled:opacity-60"
          data-template={t.id}
        >
          <div className="text-sm font-medium">{t.label}</div>
          <div className="text-muted-foreground text-xs">{t.description}</div>
        </button>
      ))}
      <Button variant="ghost" size="sm" className="sm:col-span-2 sm:justify-self-start" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </div>
  );
}

type Row = { id: string; seq: number; cells: Record<string, string>; created_by_name: string | null };
const AUTO: ColumnKind[] = ["autonumber", "created", "created_by"];

function show(c: Column, v?: string) {
  if (!v) return "";
  if (c.kind === "created") return new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return v;
}

function CellInput({ c, value, onChange }: { c: Column; value: string; onChange: (v: string) => void }) {
  if (c.kind === "longtext") return <Textarea value={value} onChange={(e) => onChange(e.target.value)} rows={6} aria-label={c.label} className="font-mono text-xs" />;
  if (c.kind === "checkbox") return <Checkbox checked={value === "true"} onCheckedChange={(v) => onChange(v ? "true" : "")} aria-label={c.label} />;
  if (c.kind === "select")
    return (
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)} aria-label={c.label} className="w-full">
        <NativeSelectOption value="">-</NativeSelectOption>
        {(c.options ?? []).map((o) => (
          <NativeSelectOption key={o} value={o}>
            {o}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    );
  return <Input value={value} type={c.kind === "date" ? "date" : c.kind === "number" ? "number" : "text"} onChange={(e) => onChange(e.target.value)} aria-label={c.label} />;
}

/** A small typed table: add and edit rows, pick two to compare. */
export function DatabaseTable({ id, columns, rows, canManage, groups, rowAccess }: { id: string; columns: Column[]; rows: Row[]; canManage: boolean; groups: { id: string; name: string }[]; rowAccess: "all" | "author" }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [pick, setPick] = useState<string[]>([]);
  const [settings, setSettings] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const shown = useMemo(() => columns.filter((c) => c.kind !== "longtext"), [columns]);
  const long = columns.filter((c) => c.kind === "longtext");
  const editable = columns.filter((c) => !AUTO.includes(c.kind));
  const compareKey = columns.find((c) => c.kind === "autonumber") ? "seq" : "id";

  const openRow = (r?: Row) => {
    setEditing(r ? r.id : "new");
    setDraft(r ? { ...r.cells } : {});
  };
  const save = () =>
    start(async () => {
      const cells = Object.fromEntries(editable.map((c) => [c.key, draft[c.key] ?? ""]));
      const r = editing === "new" ? await addDatabaseRow(id, cells) : await saveDatabaseRow(id, editing!, cells);
      report(r);
      if (!r.error) setEditing(null);
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => openRow()} data-testid="add-row">
          <Plus /> New row
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={pick.length !== 2}
          onClick={() => {
            const [a, b] = pick.map((p) => rows.find((r) => r.id === p)!).sort((x, y) => x.seq - y.seq);
            router.push(`/hub/memory/db/${id}/compare?a=${compareKey === "seq" ? a.seq : a.id}&b=${compareKey === "seq" ? b.seq : b.id}`);
          }}
          data-testid="compare"
        >
          <GitCompare /> Compare {pick.length === 2 ? "these two" : "two rows"}
        </Button>
        {canManage && (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSettings((s) => !s)} data-testid="db-settings">
            <Settings2 /> Access
          </Button>
        )}
      </div>

      {settings && canManage && (
        <div className="bg-muted/40 space-y-3 rounded-xl border p-4 text-sm" data-testid="db-access">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="font-medium sm:w-40">Rows</span>
            <NativeSelect defaultValue={rowAccess} aria-label="Who sees which rows" onChange={(e) => start(async () => report(await saveRowAccess(id, e.target.value as "all" | "author")))}>
              <NativeSelectOption value="all">Everyone sees every row</NativeSelectOption>
              <NativeSelectOption value="author">People see only rows they wrote</NativeSelectOption>
            </NativeSelect>
          </div>
          {columns.map((c) => (
            <div key={c.key} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="sm:w-40">{c.label}</span>
              <NativeSelect
                defaultValue={c.readers?.[0] ?? ""}
                aria-label={`Who can see ${c.label}`}
                data-column={c.key}
                onChange={(e) => start(async () => report(await saveColumn(id, { ...c, readers: e.target.value ? [e.target.value] : [] })))}
              >
                <NativeSelectOption value="">Everyone who can see this table</NativeSelectOption>
                {groups.map((g) => (
                  <NativeSelectOption key={g.id} value={g.id}>
                    Only {g.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          ))}
          <AddColumn id={id} />
        </div>
      )}

      {editing && (
        <form
          className="bg-card space-y-3 rounded-xl border p-4"
          data-testid="row-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {editable.map((c) => (
            <label key={c.key} className="grid gap-1 text-sm">
              <span className="text-muted-foreground flex items-center gap-1 text-xs font-medium">
                {c.label} {c.readers?.length ? <Lock className="size-3" /> : null}
              </span>
              <CellInput c={c} value={draft[c.key] ?? ""} onChange={(v) => setDraft((d) => ({ ...d, [c.key]: v }))} />
            </label>
          ))}
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Check />} {editing === "new" ? "Add row" : "Save"}
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            {editing !== "new" && (
              <Button
                size="sm"
                variant="ghost"
                type="button"
                className="text-destructive ml-auto"
                onClick={() =>
                  start(async () => {
                    const r = await removeDatabaseRow(id, editing);
                    report(r);
                    if (!r.error) setEditing(null);
                  })
                }
              >
                <Trash2 /> Delete
              </Button>
            )}
          </div>
        </form>
      )}

      {rows.length === 0 ? (
        <p className="text-muted-foreground py-10 text-center text-sm">No rows yet. Add the first one.</p>
      ) : (
        <Table data-testid="db-table">
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <span className="sr-only">Compare</span>
              </TableHead>
              {shown.map((c) => (
                <TableHead key={c.key} className={cn(c.kind === "autonumber" && "w-16")}>
                  <span className="inline-flex items-center gap-1">
                    {c.label}
                    {c.readers?.length ? <Lock className="size-3" aria-label="Restricted column" /> : null}
                  </span>
                </TableHead>
              ))}
              {long.length > 0 && <TableHead className="hidden md:table-cell">{long[0].label}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => openRow(r)} data-row={r.seq}>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    aria-label={`Pick row ${r.seq} to compare`}
                    checked={pick.includes(r.id)}
                    onCheckedChange={(v) => setPick((p) => (v ? [...p.filter((x) => x !== r.id), r.id].slice(-2) : p.filter((x) => x !== r.id)))}
                  />
                </TableCell>
                {shown.map((c) => (
                  <TableCell key={c.key} className={cn("max-w-56 truncate", c.kind === "autonumber" && "font-medium tabular-nums")}>
                    {c.kind === "checkbox" ? (r.cells[c.key] === "true" ? "✓" : "") : c.kind === "autonumber" ? `v${r.cells[c.key] ?? r.seq}` : show(c, r.cells[c.key]) || <span className="text-muted-foreground">-</span>}
                  </TableCell>
                ))}
                {long.length > 0 && <TableCell className="text-muted-foreground hidden max-w-72 truncate md:table-cell">{r.cells[long[0].key]?.split("\n")[0]}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function AddColumn({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-2 border-t pt-3 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const form = e.currentTarget;
        start(async () => {
          const r = await saveColumn(id, { label: String(f.get("label")), kind: String(f.get("kind")) as ColumnKind });
          report(r);
          if (!r.error) form.reset();
        });
      }}
    >
      <Input name="label" required placeholder="New column" aria-label="Column name" className="sm:flex-1" />
      <NativeSelect name="kind" aria-label="Column type" defaultValue="text">
        {(["text", "longtext", "number", "date", "checkbox", "person", "url"] as ColumnKind[]).map((k) => (
          <NativeSelectOption key={k} value={k}>
            {k === "longtext" ? "long text" : k}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <Button size="sm" type="submit" disabled={pending}>
        <Plus /> Add column
      </Button>
    </form>
  );
}

export function DatabaseLink({ id, title, rows, template }: { id: string; title: string; rows: number; template: string }) {
  return (
    <Link href={`/hub/memory/db/${id}`} className="hover:bg-accent/60 -mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm" data-template={template}>
      <span className="truncate font-medium">{title}</span>
      <span className="text-muted-foreground ml-auto text-xs tabular-nums">
        {rows} row{rows === 1 ? "" : "s"}
      </span>
    </Link>
  );
}
