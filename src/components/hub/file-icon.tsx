import {
  BookOpenText,
  File,
  FileArchive,
  FileBraces,
  FileCode,
  FileImage,
  FileMusic,
  FileSpreadsheet,
  FileText,
  FileVideoCamera,
  NotebookText,
  Presentation,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type FileType = "doc" | "sheet" | "slides" | "pdf" | "text" | "image" | "video" | "audio" | "archive" | "code" | "data" | "other";

/** Each kind of file gets its own glyph and colour, so a folder of mixed files reads at a glance. */
export const FILE_TYPES: Record<FileType, { label: string; Icon: LucideIcon; tint: string; tile: string }> = {
  doc: { label: "Document", Icon: FileText, tint: "text-blue-600 dark:text-blue-400", tile: "bg-blue-50 dark:bg-blue-950/40" },
  sheet: { label: "Spreadsheet", Icon: FileSpreadsheet, tint: "text-emerald-600 dark:text-emerald-400", tile: "bg-emerald-50 dark:bg-emerald-950/40" },
  slides: { label: "Presentation", Icon: Presentation, tint: "text-orange-600 dark:text-orange-400", tile: "bg-orange-50 dark:bg-orange-950/40" },
  pdf: { label: "PDF", Icon: BookOpenText, tint: "text-red-600 dark:text-red-400", tile: "bg-red-50 dark:bg-red-950/40" },
  text: { label: "Text", Icon: NotebookText, tint: "text-slate-600 dark:text-slate-300", tile: "bg-slate-100 dark:bg-slate-800/50" },
  image: { label: "Image", Icon: FileImage, tint: "text-violet-600 dark:text-violet-400", tile: "bg-violet-50 dark:bg-violet-950/40" },
  video: { label: "Video", Icon: FileVideoCamera, tint: "text-pink-600 dark:text-pink-400", tile: "bg-pink-50 dark:bg-pink-950/40" },
  audio: { label: "Audio", Icon: FileMusic, tint: "text-amber-600 dark:text-amber-400", tile: "bg-amber-50 dark:bg-amber-950/40" },
  archive: { label: "Archive", Icon: FileArchive, tint: "text-stone-600 dark:text-stone-300", tile: "bg-stone-100 dark:bg-stone-800/50" },
  code: { label: "Code", Icon: FileCode, tint: "text-cyan-600 dark:text-cyan-400", tile: "bg-cyan-50 dark:bg-cyan-950/40" },
  data: { label: "Data", Icon: FileBraces, tint: "text-teal-600 dark:text-teal-400", tile: "bg-teal-50 dark:bg-teal-950/40" },
  other: { label: "File", Icon: File, tint: "text-muted-foreground", tile: "bg-muted" },
};

const BY_EXT: [RegExp, FileType][] = [
  [/\.(docx?|odt|rtf|pages)$/i, "doc"],
  [/\.(xlsx?|csv|tsv|ods|numbers)$/i, "sheet"],
  [/\.(pptx?|odp|key)$/i, "slides"],
  [/\.pdf$/i, "pdf"],
  [/\.(md|markdown|txt|log)$/i, "text"],
  [/\.(png|jpe?g|gif|webp|svg|heic|avif|bmp)$/i, "image"],
  [/\.(mp4|mov|webm|mkv|avi)$/i, "video"],
  [/\.(mp3|wav|m4a|ogg|flac|vtt)$/i, "audio"],
  [/\.(zip|tar|gz|tgz|rar|7z)$/i, "archive"],
  [/\.(ts|tsx|js|jsx|py|go|rb|rs|java|sh|sql|html|css)$/i, "code"],
  [/\.(json|ya?ml|xml|toml)$/i, "data"],
];

export function fileType(name: string, mime = ""): FileType {
  const hit = BY_EXT.find(([re]) => re.test(name));
  if (hit) return hit[1];
  if (mime.includes("pdf")) return "pdf";
  for (const t of ["image", "video", "audio"] as const) if (mime.startsWith(`${t}/`)) return t;
  return mime.startsWith("text/") ? "text" : "other";
}

export const extOf = (name: string) => (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? "").toUpperCase();

/** The icon on its own (list rows, links) or on a tinted tile (grid cards, headers). */
export function FileIcon({ name, mime, tile, className }: { name: string; mime?: string; tile?: boolean; className?: string }) {
  const t = FILE_TYPES[fileType(name, mime)];
  const icon = <t.Icon className={cn(tile ? "size-5" : "size-4", "shrink-0", t.tint, !tile && className)} aria-label={t.label} />;
  if (!tile) return icon;
  return <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", t.tile, className)}>{icon}</span>;
}
