import Link from "next/link";
import { Building2, File, FileImage, FileText, Lock, Sparkles, Users } from "lucide-react";
import type { User } from "@/lib/repo";
import { formatBytes, listFiles } from "@/lib/drive";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { DriveUpload, DeleteFile } from "./drive-client";
import { RelativeTime } from "./relative-time";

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

const iconFor = (mime: string) => (mime.startsWith("image/") ? FileImage : mime.startsWith("text/") || mime.includes("pdf") ? FileText : File);

export function DrivePanel({ user, filter = "all" }: { user: User; filter?: string }) {
  const all = listFiles(user);
  const files = filter === "all" ? all : all.filter((f) => f.origin === filter);
  const counts = { all: all.length, upload: all.filter((f) => f.origin === "upload").length, generated: all.filter((f) => f.origin === "generated").length };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Drive</h2>
        <p className="text-muted-foreground text-sm">
          Files you and your team upload, plus everything skills and workflows generate. Text inside files is searchable
          from Context, and agents can read anything you can.
        </p>
      </div>
      <DriveUpload />
      <Card className="gap-4">
        <CardHeader>
          <div className="bg-muted inline-flex w-fit rounded-lg p-[3px]" role="tablist" aria-label="Filter files">
            {FILTERS.map((f) => (
              <Link
                key={f.id}
                role="tab"
                aria-selected={filter === f.id}
                href={f.id === "all" ? "/hub?tab=drive" : `/hub?tab=drive&files=${f.id}`}
                className={cn(
                  "rounded-md px-3 py-1 text-sm font-medium whitespace-nowrap",
                  filter === f.id ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {f.label} <span className="text-muted-foreground text-xs">{counts[f.id]}</span>
              </Link>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {files.length === 0 ? (
            <p className="text-muted-foreground py-10 text-center text-sm">
              {filter === "generated" ? "Nothing generated yet. Skill runs that produce files will land here." : "No files yet. Drop some above."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="files">
                <thead className="text-muted-foreground text-left text-xs">
                  <tr className="border-b">
                    <th className="py-2 pr-3 font-medium">Name</th>
                    <th className="hidden py-2 pr-3 font-medium md:table-cell">From</th>
                    <th className="py-2 pr-3 font-medium">Shared with</th>
                    <th className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Size</th>
                    <th className="hidden py-2 pr-3 font-medium sm:table-cell">Added</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {files.map((f) => {
                    const Icon = iconFor(f.mime);
                    const V = VIS[f.visibility];
                    return (
                      <tr key={f.id} className="border-b last:border-0">
                        <td className="py-2.5 pr-3">
                          <a href={`/api/v1/files/${f.id}`} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 font-medium hover:underline">
                            <Icon className="text-muted-foreground size-4 shrink-0" />
                            <span className="truncate">{f.name}</span>
                          </a>
                        </td>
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
