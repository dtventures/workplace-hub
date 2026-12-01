import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Download,
  File,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lock,
  Presentation,
  Users,
} from "lucide-react";
import { requireUser } from "@/lib/session";
import {
  canEditFile,
  formatBytes,
  listFileVersions,
  openFile,
} from "@/lib/drive";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DocEditor } from "@/components/files/doc-editor";
import { PdfViewer } from "@/components/files/pdf-viewer";
import { SheetEditor } from "@/components/files/sheet-editor";
import { SlidesEditor } from "@/components/files/slides-editor";
import { TextEditor } from "@/components/files/text-editor";
import {
  RestoreBanner,
  VersionsButton,
} from "@/components/files/versions-panel";

export const dynamic = "force-dynamic";

const ICON = {
  doc: FileText,
  sheet: FileSpreadsheet,
  slides: Presentation,
  pdf: FileText,
  text: FileText,
  image: ImageIcon,
  other: File,
};
const TINT = {
  doc: "text-blue-600",
  sheet: "text-emerald-600",
  slides: "text-orange-600",
  pdf: "text-red-600",
  text: "text-muted-foreground",
  image: "text-violet-600",
  other: "text-muted-foreground",
};
const VIS = {
  private: { label: "Just me", icon: Lock },
  team: { label: "My team", icon: Users },
  org: { label: "Everyone", icon: Building2 },
} as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const { getFileFor } = await import("@/lib/drive");
  return { title: getFileFor(user, (await params).id)?.name ?? "File" };
}

/** Every Drive file opens here: documents, sheets and slides are editable; PDFs and images are viewable. */
export default async function FilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const user = await requireUser();
  const id = (await params).id;
  const asked = Number((await searchParams).v) || undefined;
  const versions = listFileVersions(user, id);
  const v =
    asked && versions.some((x) => x.version === asked) ? asked : undefined;
  const found = await openFile(user, id, v).catch(() => null);
  if (!found) notFound();
  const { file, opened, kind } = found;
  const viewing = v ?? file.version;
  const old = viewing !== file.version;
  const canEdit = canEditFile(user, file);
  const readOnly = old || !canEdit;
  const src = `/api/v1/files/${id}${old ? `?v=${viewing}` : ""}`;
  const Icon = ICON[kind];
  const V = VIS[file.visibility];

  return (
    <main
      className="min-h-[calc(100svh-3.5rem)]"
      data-testid="file-page"
      data-kind={kind}
    >
      <div className="bg-background flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-3 py-2 sm:px-4">
        <Button variant="ghost" size="icon" asChild aria-label="Back to Drive">
          <Link href="/hub?tab=drive">
            <ArrowLeft />
          </Link>
        </Button>
        <Icon className={`size-5 shrink-0 ${TINT[kind]}`} />
        <div className="min-w-0 flex-1">
          <h1
            className="truncate text-sm font-semibold sm:text-base"
            data-testid="file-name"
          >
            {file.name}
          </h1>
          <p className="text-muted-foreground flex items-center gap-1.5 truncate text-xs">
            <V.icon className="size-3" /> {V.label} · {formatBytes(file.size)}
            {!canEdit && (
              <Badge variant="outline" className="ml-1 h-4 px-1.5 text-[10px]">
                View only
              </Badge>
            )}
          </p>
        </div>
        <VersionsButton
          id={id}
          versions={versions}
          current={file.version}
          viewing={viewing}
          canEdit={canEdit}
        />
        <Button variant="outline" size="sm" asChild>
          <a
            href={`${src}${src.includes("?") ? "&" : "?"}download=1`}
            download={file.name}
          >
            <Download /> <span className="hidden sm:inline">Download</span>
          </a>
        </Button>
      </div>
      {old && (
        <RestoreBanner
          id={id}
          version={viewing}
          current={file.version}
          canEdit={canEdit}
        />
      )}

      <div key={viewing}>
        {opened.kind === "doc" ? (
          <DocEditor id={id} html={opened.html} readOnly={readOnly} />
        ) : opened.kind === "sheet" ? (
          <SheetEditor id={id} model={opened.model} readOnly={readOnly} />
        ) : opened.kind === "slides" ? (
          <SlidesEditor id={id} model={opened.model} readOnly={readOnly} />
        ) : opened.kind === "text" ? (
          <TextEditor id={id} text={opened.text} readOnly={readOnly} />
        ) : opened.kind === "pdf" ? (
          <PdfViewer src={src} />
        ) : opened.kind === "image" ? (
          <div className="flex justify-center p-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={file.name}
              className="max-h-[80vh] max-w-full rounded-md shadow-sm"
            />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 px-4 py-24 text-center">
            <File className="text-muted-foreground size-10" />
            <p className="font-medium">
              This file can&apos;t be previewed in the hub
            </p>
            <p className="text-muted-foreground max-w-sm text-sm">
              Download it to open it on your computer. Its text is still
              searchable from Memory if we could read it.
            </p>
            <Button asChild>
              <a href={src} download={file.name}>
                <Download /> Download
              </a>
            </Button>
          </div>
        )}
      </div>
    </main>
  );
}
