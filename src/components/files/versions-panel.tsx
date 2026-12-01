"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { History, Loader2, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { restoreFileVersionAction } from "@/app/actions";
import type { FileVersion } from "@/lib/drive";
import { Button } from "@/components/ui/button";
import { RelativeTime } from "@/components/hub/relative-time";
import { cn } from "@/lib/utils";

const iso = (s: string) => new Date(s.replace(" ", "T") + "Z").toISOString();

export function VersionsButton({
  id,
  versions,
  current,
  viewing,
  canEdit,
}: {
  id: string;
  versions: FileVersion[];
  current: number;
  viewing: number;
  canEdit: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const restore = (v: number) =>
    start(async () => {
      const res = await restoreFileVersionAction(id, v);
      if (res?.error) return void toast.error(res?.error);
      toast.success(res?.ok);
      setOpen(false);
      // A full load so the editor starts from the restored content.
      window.location.assign(`/hub/drive/${id}`);
    });

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        data-testid="versions"
      >
        <History /> <span className="hidden sm:inline">Versions</span>
        <span className="text-muted-foreground text-xs tabular-nums">
          {versions.length}
        </span>
      </Button>
      {open && (
        <div className="fixed inset-0 z-40" onClick={() => setOpen(false)}>
          <aside
            className="bg-background absolute top-0 right-0 flex h-full w-full max-w-sm flex-col border-l shadow-xl"
            onClick={(e) => e.stopPropagation()}
            aria-label="Version history"
            data-testid="versions-panel"
          >
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="font-semibold">Version history</h2>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close"
                onClick={() => setOpen(false)}
              >
                <X />
              </Button>
            </div>
            <ol className="flex-1 divide-y overflow-auto">
              {versions.map((v) => (
                <li
                  key={v.version}
                  className={cn(
                    "flex items-start gap-3 px-4 py-3",
                    v.version === viewing && "bg-muted/60",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <Link
                      href={
                        v.version === current
                          ? `/hub/drive/${id}`
                          : `/hub/drive/${id}?v=${v.version}`
                      }
                      onClick={() => setOpen(false)}
                      className="text-sm font-medium hover:underline"
                    >
                      Version {v.version}
                      {v.version === current && (
                        <span className="text-muted-foreground font-normal">
                          {" "}
                          · current
                        </span>
                      )}
                    </Link>
                    <p className="text-muted-foreground text-xs">
                      {v.author_name ?? "Someone"} ·{" "}
                      <RelativeTime iso={iso(v.created_at)} />
                    </p>
                    {v.note && (
                      <p className="text-muted-foreground mt-0.5 truncate text-xs">
                        {v.note}
                      </p>
                    )}
                  </div>
                  {canEdit && v.version !== current && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={() => restore(v.version)}
                      aria-label={`Restore version ${v.version}`}
                    >
                      {pending ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <RotateCcw />
                      )}{" "}
                      Restore
                    </Button>
                  )}
                </li>
              ))}
            </ol>
          </aside>
        </div>
      )}
    </>
  );
}

export function RestoreBanner({
  id,
  version,
  current,
  canEdit,
}: {
  id: string;
  version: number;
  current: number;
  canEdit: boolean;
}) {
  const [pending, start] = useTransition();
  return (
    <div
      className="flex flex-wrap items-center gap-3 border-b bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
      data-testid="old-version"
    >
      <span className="flex-1">
        You&apos;re looking at version {version}. The current version is{" "}
        {current}.
      </span>
      <Button variant="ghost" size="sm" asChild>
        <Link href={`/hub/drive/${id}`}>Back to current</Link>
      </Button>
      {canEdit && (
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await restoreFileVersionAction(id, version);
              if (res?.error) return void toast.error(res?.error);
              toast.success(res?.ok);
              window.location.assign(`/hub/drive/${id}`);
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : <RotateCcw />}{" "}
          Restore this version
        </Button>
      )}
    </div>
  );
}
