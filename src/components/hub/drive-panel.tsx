import Link from "next/link";
import { Building2, LayoutGrid, List, Lock, Sparkles, Users } from "lucide-react";
import type { User } from "@/lib/repo";
import { formatBytes, listFiles } from "@/lib/drive";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { DriveUpload, DeleteFile, NewOfficeFile } from "./drive-client";
import { RelativeTime } from "./relative-time";
import { FileIcon, FILE_TYPES, extOf, fileType } from "./file-icon";

const VIS = {
  private: { label: "Just me", icon: Lock },
  team: { label: "My team", icon: Users },
  org: { label: "Everyone", icon: Building2 },
} as const;

const FILTERS = [
  { id: "all", label: "All files" },
  { id: "upload", label: "Uploaded" },
  { id: "generated", label: "Generated" },
] as const;

const THUMB = /^image\/(png|jpeg|gif|webp)$/;

const href = (filter: string, view: string) => {
  const q = new URLSearchParams({ tab: "drive" });
  if (filter !== "all") q.set("files", filter);
  if (view === "grid") q.set("view", "grid");
  return `/hub?${q}`;
};

export function DrivePanel({ user, filter = "all", view = "list" }: { user: User; filter?: string; view?: string }) {
  const all = listFiles(user);
  const files = filter === "all" ? all : all.filter((f) => f.origin === filter);
  const counts = { all: all.length, upload: all.filter((f) => f.origin === "upload").length, generated: all.filter((f) => f.origin === "generated").length };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Drive</h2>
        <p className="text-muted-foreground text-sm">
          Files you and your team upload, plus everything skills and workflows generate. Open documents, sheets, slides and PDFs right here.
          Every save keeps the last version, text inside files is searchable from Memory, and agents can read anything you can.
        </p>
      </div>
      <NewOfficeFile />
      <DriveUpload />
      <Card className="gap-4">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div className="bg-muted inline-flex w-fit rounded-lg p-[3px]" role="tablist" aria-label="Filter files">
            {FILTERS.map((f) => (
              <Link
                key={f.id}
                role="tab"
                aria-selected={filter === f.id}
                href={href(f.id, view)}
                className={cn(
                  "rounded-md px-3 py-1 text-sm font-medium whitespace-nowrap",
                  filter === f.id ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {f.label} <span className="text-muted-foreground text-xs">{counts[f.id]}</span>
              </Link>
            ))}
          </div>
          <div className="bg-muted inline-flex rounded-lg p-[3px]" role="group" aria-label="View">
            {[
              { id: "list", label: "List view", Icon: List },
              { id: "grid", label: "Icon view", Icon: LayoutGrid },
            ].map((v) => (
              <Link
                key={v.id}
                href={href(filter, v.id)}
                aria-label={v.label}
                aria-pressed={view === v.id}
                title={v.label}
                data-testid={`view-${v.id}`}
                className={cn("rounded-md p-1.5", view === v.id ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground")}
              >
                <v.Icon className="size-4" />
              </Link>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {files.length === 0 ? (
            <p className="text-muted-foreground py-10 text-center text-sm">
              {filter === "generated" ? "Nothing generated yet. Skill runs that produce files will land here." : "No files yet. Drop some above."}
            </p>
          ) : view === "grid" ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" data-testid="files-grid">
              {files.map((f) => {
                const t = FILE_TYPES[fileType(f.name, f.mime)];
                const V = VIS[f.visibility];
                return (
                  <li key={f.id} className="group bg-card hover:border-ring/40 relative overflow-hidden rounded-xl border transition-colors">
                    <Link href={`/hub/drive/${f.id}`} className="block" data-testid="file-link">
                      <div className={cn("relative flex aspect-[4/3] items-center justify-center", t.tile)}>
                        {THUMB.test(f.mime) ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={`/api/v1/files/${f.id}`} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                        ) : (
                          <t.Icon className={cn("size-10", t.tint)} strokeWidth={1.5} aria-label={t.label} />
                        )}
                        {extOf(f.name) && (
                          <span className="bg-card/90 text-muted-foreground absolute bottom-2 left-2 rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide">
                            {extOf(f.name)}
                          </span>
                        )}
                      </div>
                      <div className="space-y-0.5 p-3">
                        <div className="flex items-center gap-1.5 text-sm font-medium">
                          <FileIcon name={f.name} mime={f.mime} className="size-3.5" />
                          <span className="truncate" title={f.name}>
                            {f.name}
                          </span>
                        </div>
                        <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
                          <V.icon className="size-3 shrink-0" />
                          <span className="truncate">
                            {f.origin === "generated" ? f.generated_by : f.owner_id === user.id ? "You" : f.owner_name} ·{" "}
                            <RelativeTime iso={new Date(f.created_at + "Z").toISOString()} />
                          </span>
                        </div>
                      </div>
                    </Link>
                    {f.owner_id === user.id && (
                      <div className="bg-card/90 absolute top-1.5 right-1.5 rounded-md opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                        <DeleteFile id={f.id} name={f.name} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="files">
                <thead className="text-muted-foreground text-left text-xs">
                  <tr className="border-b">
                    <th className="py-2 pr-3 font-medium">Name</th>
                    <th className="hidden py-2 pr-3 font-medium lg:table-cell">Type</th>
                    <th className="hidden py-2 pr-3 font-medium md:table-cell">From</th>
                    <th className="py-2 pr-3 font-medium">Shared with</th>
                    <th className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Size</th>
                    <th className="hidden py-2 pr-3 font-medium sm:table-cell">Added</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {files.map((f) => {
                    const V = VIS[f.visibility];
                    return (
                      <tr key={f.id} className="border-b last:border-0">
                        <td className="py-2.5 pr-3">
                          <Link href={`/hub/drive/${f.id}`} className="flex min-w-0 items-center gap-2 font-medium hover:underline" data-testid="file-link">
                            <FileIcon name={f.name} mime={f.mime} />
                            <span className="truncate">{f.name}</span>
                            {f.version > 1 && <span className="text-muted-foreground shrink-0 text-xs font-normal">v{f.version}</span>}
                          </Link>
                        </td>
                        <td className="text-muted-foreground hidden py-2.5 pr-3 whitespace-nowrap lg:table-cell">{FILE_TYPES[fileType(f.name, f.mime)].label}</td>
                        <td className="text-muted-foreground hidden py-2.5 pr-3 md:table-cell">
                          {f.origin === "generated" ? (
                            <Badge variant="secondary" className="gap-1">
                              <Sparkles /> {f.generated_by}
                            </Badge>
                          ) : f.owner_id === user.id ? (
                            "You"
                          ) : (
                            f.owner_name
                          )}
                        </td>
                        <td className="text-muted-foreground py-2.5 pr-3">
                          <span className="flex items-center gap-1.5 whitespace-nowrap">
                            <V.icon className="size-3.5" /> {V.label}
                          </span>
                        </td>
                        <td className="text-muted-foreground hidden py-2.5 pr-3 text-right whitespace-nowrap tabular-nums sm:table-cell">{formatBytes(f.size)}</td>
                        <td className="text-muted-foreground hidden py-2.5 pr-3 whitespace-nowrap sm:table-cell">
                          <RelativeTime iso={new Date(f.created_at + "Z").toISOString()} />
                        </td>
                        <td className="py-2.5 text-right">{f.owner_id === user.id && <DeleteFile id={f.id} name={f.name} />}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
