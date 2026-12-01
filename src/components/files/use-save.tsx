"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { saveFileContentAction } from "@/app/actions";
import type { FileContent } from "@/lib/drive";
import { Button } from "@/components/ui/button";

/**
 * Shared save behaviour for every editor: a dirty flag, Ctrl/Cmd+S, a warning before leaving with
 * unsaved changes, and a Save button. Each save writes a real Office file as a new version.
 */
export function useSave(id: string, getContent: () => FileContent) {
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const get = useRef(getContent);
  get.current = getContent;

  const save = useCallback(() => {
    if (pending) return;
    start(async () => {
      const res = await saveFileContentAction(id, get.current());
      if (res.error) return void toast.error(res.error);
      setDirty(false);
      toast.success(res.ok);
      router.refresh();
    });
  }, [id, pending, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty) save();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [dirty, save]);

  return { dirty, markDirty: () => setDirty(true), save, saving: pending };
}

export function SaveButton({
  dirty,
  saving,
  save,
  readOnly,
}: {
  dirty: boolean;
  saving: boolean;
  save: () => void;
  readOnly?: boolean;
}) {
  if (readOnly) return null;
  return (
    <div className="flex items-center gap-2">
      <span
        className="text-muted-foreground hidden text-xs sm:inline"
        data-testid="save-state"
      >
        {saving ? "Saving…" : dirty ? "Unsaved changes" : "All changes saved"}
      </span>
      <Button
        size="sm"
        onClick={save}
        disabled={!dirty || saving}
        data-testid="save-file"
      >
        {saving ? (
          <Loader2 className="animate-spin" />
        ) : dirty ? (
          <Save />
        ) : (
          <Check />
        )}{" "}
        Save
      </Button>
    </div>
  );
}

/** The thin bar above every editor: tools on the left, save on the right. */
export function EditorBar({
  children,
  right,
}: {
  children?: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="bg-background sticky top-14 z-[5] flex min-h-11 flex-wrap items-center gap-1 border-b px-3 py-1.5">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5">
        {children}
      </div>
      {right}
    </div>
  );
}
