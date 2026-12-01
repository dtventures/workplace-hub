"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, FileSpreadsheet, FileText, Loader2, Lock, Presentation, Trash2, Upload, Users } from "lucide-react";
import { createOfficeFileAction } from "@/app/actions";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

export function DriveUpload() {
  const [visibility, setVisibility] = useState("private");
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    const form = new FormData();
    form.set("visibility", visibility);
    for (const f of Array.from(list)) form.append("file", f);
    try {
      const res = await fetch("/api/v1/files", { method: "POST", body: form });
      const data = (await res.json()) as { files?: { name: string }[]; errors?: string[]; error?: string };
      if (data.files?.length) toast.success(`Uploaded ${data.files.length} file${data.files.length === 1 ? "" : "s"}`);
      for (const e of data.errors ?? []) toast.error(e);
      if (data.error) toast.error(data.error);
      router.refresh();
    } catch {
      toast.error("Upload failed. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        upload(e.dataTransfer.files);
      }}
      className={cn(
        "bg-card flex flex-col items-center gap-4 rounded-xl border border-dashed p-6 text-center sm:flex-row sm:text-left",
        drag && "border-primary bg-accent"
      )}
      data-testid="dropzone"
    >
      <div className="bg-muted flex size-10 shrink-0 items-center justify-center rounded-full">
        {busy ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}
      </div>
      <div className="flex-1">
        <div className="font-medium">Drop files here</div>
        <div className="text-muted-foreground text-sm">Up to 25 MB each. Docs, sheets, images, PDFs, anything.</div>
      </div>
      <div className="flex flex-col items-center gap-2 sm:items-end">
        <ToggleGroup type="single" variant="outline" size="sm" value={visibility} onValueChange={(v) => v && setVisibility(v)} aria-label="Share uploads with">
          <ToggleGroupItem value="private">
            <Lock /> Just me
          </ToggleGroupItem>
          <ToggleGroupItem value="team">
            <Users /> My team
          </ToggleGroupItem>
          <ToggleGroupItem value="org">
            <Building2 /> Everyone
          </ToggleGroupItem>
        </ToggleGroup>
        <Button size="sm" disabled={busy} onClick={() => input.current?.click()}>
          <Upload /> Upload files
        </Button>
      </div>
      <input ref={input} id="drive-files" type="file" multiple className="sr-only" onChange={(e) => upload(e.target.files)} />
    </div>
  );
}

export function DeleteFile({ id, name }: { id: string; name: string }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  if (confirm)
    return (
      <span className="inline-flex items-center gap-1">
        <Button
          size="sm"
          variant="destructive"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await fetch(`/api/v1/files/${id}`, { method: "DELETE" });
              if (r.ok) toast(`Deleted ${name}`);
              else toast.error("Couldn't delete that file");
              router.refresh();
            })
          }
        >
          Delete
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
          Keep
        </Button>
      </span>
    );
  return (
    <Button size="icon" variant="ghost" aria-label={`Delete ${name}`} onClick={() => setConfirm(true)}>
      <Trash2 />
    </Button>
  );
}

const NEW = [
  { kind: "doc", label: "Document", icon: FileText, tint: "text-blue-600" },
  { kind: "sheet", label: "Spreadsheet", icon: FileSpreadsheet, tint: "text-emerald-600" },
  { kind: "slides", label: "Presentation", icon: Presentation, tint: "text-orange-600" },
] as const;

/** Blank Word, Excel and PowerPoint files, shared with your team, opened straight in the editor. */
export function NewOfficeFile() {
  const [pending, start] = useTransition();
  const [which, setWhich] = useState<string | null>(null);
  return (
    <div className="grid grid-cols-3 gap-3" data-testid="new-file">
      {NEW.map((n) => (
        <button
          key={n.kind}
          disabled={pending}
          onClick={() => {
            setWhich(n.kind);
            start(() => createOfficeFileAction(n.kind));
          }}
          className="bg-card hover:bg-accent flex flex-col items-center gap-2 rounded-xl border p-4 text-sm font-medium transition-colors disabled:opacity-60 sm:flex-row sm:text-left"
        >
          {pending && which === n.kind ? <Loader2 className="size-5 animate-spin" /> : <n.icon className={cn("size-5", n.tint)} />}
          <span>
            <span className="text-muted-foreground hidden text-xs font-normal sm:block">New</span>
            {n.label}
          </span>
        </button>
      ))}
    </div>
  );
}
