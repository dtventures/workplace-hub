import "server-only";
import JSZip from "jszip";

/**
 * Office formats in and out. The editors work on simple JSON models; these functions turn real
 * files (.docx, .xlsx, .csv, .pptx) into those models and back, so what people edit in the hub
 * still downloads as a normal file anyone can open.
 */

export type FileKind =
  | "pdf"
  | "doc"
  | "sheet"
  | "slides"
  | "text"
  | "image"
  | "other";

export function kindOf(name: string, mime: string): FileKind {
  const n = name.toLowerCase();
  if (mime === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (n.endsWith(".docx") || mime.includes("wordprocessingml")) return "doc";
  if (
    n.endsWith(".xlsx") ||
    n.endsWith(".csv") ||
    mime.includes("spreadsheetml") ||
    mime === "text/csv"
  )
    return "sheet";
  if (n.endsWith(".pptx") || mime.includes("presentationml")) return "slides";
  if (mime.startsWith("image/") && !mime.includes("svg")) return "image";
  if (mime.startsWith("text/") || /\.(md|markdown|txt|json|ya?ml|log)$/.test(n))
    return "text";
  return "other";
}

export const MIME = {
  doc: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  sheet: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  slides:
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
} as const;

/* ───────────── documents (.docx) ───────────── */

/** Rich-text model: the editor's JSON (ProseMirror shape). */
export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: { type: string }[];
}

export async function readDoc(bytes: Buffer): Promise<{ html: string }> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.convertToHtml({ buffer: bytes });
  return { html: value || "<p></p>" };
}

export async function writeDoc(
  doc: DocNode,
  title = "Document",
): Promise<Buffer> {
  const d = await import("docx");
  const runs = (
    nodes: DocNode[] = [],
    extra: { italics?: boolean } = {},
  ): InstanceType<typeof d.TextRun>[] =>
    nodes.flatMap((n) => {
      if (n.type === "hardBreak")
        return [new d.TextRun({ text: "", break: 1 })];
      if (n.type !== "text") return runs(n.content, extra);
      const m = new Set((n.marks ?? []).map((x) => x.type));
      return [
        new d.TextRun({
          text: n.text ?? "",
          bold: m.has("bold"),
          italics: m.has("italic") || extra.italics,
          strike: m.has("strike"),
          font: m.has("code") ? "Consolas" : undefined,
        }),
      ];
    });
  const HEADINGS = [
    d.HeadingLevel.HEADING_1,
    d.HeadingLevel.HEADING_2,
    d.HeadingLevel.HEADING_3,
    d.HeadingLevel.HEADING_4,
  ];
  const blocks = (
    nodes: DocNode[] = [],
    list?: { ordered: boolean; level: number },
  ): InstanceType<typeof d.Paragraph>[] =>
    nodes.flatMap((n) => {
      switch (n.type) {
        case "heading":
          return [
            new d.Paragraph({
              heading: HEADINGS[Math.min(4, Number(n.attrs?.level ?? 1)) - 1],
              children: runs(n.content),
            }),
          ];
        case "paragraph":
          return [
            new d.Paragraph({
              children: runs(n.content),
              ...(list
                ? list.ordered
                  ? { numbering: { reference: "numbers", level: list.level } }
                  : { bullet: { level: list.level } }
                : {}),
            }),
          ];
        case "bulletList":
        case "orderedList":
          return (n.content ?? []).flatMap((li) =>
            blocks(li.content, {
              ordered: n.type === "orderedList",
              level: list ? list.level + 1 : 0,
            }),
          );
        case "blockquote":
          return (n.content ?? []).map(
            (p) =>
              new d.Paragraph({
                indent: { left: 720 },
                children: runs(p.content, { italics: true }),
              }),
          );
        case "codeBlock":
          return [
            new d.Paragraph({
              children: [
                new d.TextRun({
                  text: (n.content ?? []).map((t) => t.text).join(""),
                  font: "Consolas",
                }),
              ],
            }),
          ];
        case "horizontalRule":
          return [new d.Paragraph({ thematicBreak: true, children: [] })];
        default:
          return n.content ? blocks(n.content, list) : [];
      }
    });
  const docx = new d.Document({
    title,
    numbering: {
      config: [
        {
          reference: "numbers",
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: d.LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: d.AlignmentType.START,
            style: {
              paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } },
            },
          })),
        },
      ],
    },
    sections: [{ children: blocks(doc.content) }],
  });
  return d.Packer.toBuffer(docx);
}

/* ───────────── spreadsheets (.xlsx, .csv) ───────────── */

export type Cell = string | number | null;
export interface SheetModel {
  sheets: { name: string; rows: Cell[][] }[];
}

function parseCsv(text: string): Cell[][] {
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') ((cur += '"'), i++);
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") (row.push(cur), (cur = ""));
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      (row.push(cur), rows.push(row), (row = []), (cur = ""));
    } else cur += c;
  }
  if (cur || row.length) (row.push(cur), rows.push(row));
  return rows.map((r) =>
    r.map((v) => (v !== "" && !isNaN(Number(v)) ? Number(v) : v)),
  );
}

export async function readSheet(
  bytes: Buffer,
  name: string,
): Promise<SheetModel> {
  if (name.toLowerCase().endsWith(".csv"))
    return {
      sheets: [
        {
          name: name.replace(/\.csv$/i, ""),
          rows: parseCsv(bytes.toString("utf8")),
        },
      ],
    };
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  const sheets: SheetModel["sheets"] = [];
  wb.eachSheet((ws) => {
    const rows: Cell[][] = [];
    ws.eachRow({ includeEmpty: true }, (r, rn) => {
      const out: Cell[] = [];
      r.eachCell({ includeEmpty: true }, (c, cn) => {
        const v = c.value as unknown;
        let cell: Cell = null;
        if (v == null) cell = null;
        else if (typeof v === "number" || typeof v === "string") cell = v;
        else if (v instanceof Date) cell = v.toISOString().slice(0, 10);
        else if (typeof v === "object" && v && "formula" in v)
          cell = "=" + (v as { formula: string }).formula;
        else if (typeof v === "object" && v && "richText" in v)
          cell = (v as { richText: { text: string }[] }).richText
            .map((t) => t.text)
            .join("");
        else if (typeof v === "object" && v && "text" in v)
          cell = String((v as { text: string }).text);
        else cell = String(v);
        out[cn - 1] = cell;
      });
      rows[rn - 1] = Array.from(out, (x) => x ?? null);
    });
    sheets.push({ name: ws.name, rows: Array.from(rows, (r) => r ?? []) });
  });
  return { sheets: sheets.length ? sheets : [{ name: "Sheet1", rows: [] }] };
}

export async function writeSheet(model: SheetModel): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  for (const s of model.sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31) || "Sheet");
    s.rows.forEach((r, i) =>
      r.forEach((v, j) => {
        if (v === null || v === "") return;
        const cell = ws.getCell(i + 1, j + 1);
        cell.value =
          typeof v === "string" && v.startsWith("=")
            ? { formula: v.slice(1) }
            : v;
      }),
    );
    ws.getRow(1).font = { bold: true };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ───────────── presentations (.pptx) ───────────── */

export interface SlidesModel {
  slides: { title: string; body: string; notes?: string }[];
}

const xmlText = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

export async function readSlides(bytes: Buffer): Promise<SlidesModel> {
  const zip = await JSZip.loadAsync(bytes);
  const files = Object.keys(zip.files)
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const slides: SlidesModel["slides"] = [];
  for (const f of files) {
    const xml = await zip.file(f)!.async("string");
    let title = "";
    const body: string[] = [];
    for (const sp of xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? []) {
      const isTitle = /<p:ph[^>]*type="(title|ctrTitle)"/.test(sp);
      const paras = (sp.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? [])
        .map((p) =>
          (p.match(/<a:t>([\s\S]*?)<\/a:t>/g) ?? [])
            .map((t) => xmlText(t.replace(/<\/?a:t>/g, "")))
            .join(""),
        )
        .filter((t) => t.trim());
      if (isTitle && !title) title = paras.join(" ");
      else body.push(...paras);
    }
    if (!title && body.length) title = body.shift()!;
    slides.push({ title, body: body.join("\n") });
  }
  return { slides: slides.length ? slides : [{ title: "Untitled", body: "" }] };
}

export async function writeSlides(
  model: SlidesModel,
  title = "Presentation",
): Promise<Buffer> {
  const Pptx = (await import("pptxgenjs")).default;
  const p = new Pptx();
  p.layout = "LAYOUT_WIDE";
  p.title = title;
  model.slides.forEach((s, i) => {
    const slide = p.addSlide();
    const lines = s.body.split("\n").filter((l) => l.trim());
    if (i === 0) {
      slide.background = { color: "18181B" };
      slide.addText(s.title || " ", {
        x: 0.8,
        y: 2.4,
        w: 11.7,
        h: 1.4,
        fontSize: 40,
        bold: true,
        color: "FFFFFF",
        fontFace: "Arial",
      });
      if (lines.length)
        slide.addText(lines.join("\n"), {
          x: 0.8,
          y: 3.9,
          w: 11.7,
          h: 1.2,
          fontSize: 20,
          color: "A1A1AA",
          fontFace: "Arial",
        });
    } else {
      slide.addText(s.title || " ", {
        x: 0.6,
        y: 0.4,
        w: 12.1,
        h: 1,
        fontSize: 30,
        bold: true,
        color: "18181B",
        fontFace: "Arial",
      });
      if (lines.length)
        slide.addText(
          lines.map((l) => ({
            text: l.replace(/^[-•*]\s*/, ""),
            options: { bullet: true, breakLine: true },
          })),
          {
            x: 0.8,
            y: 1.6,
            w: 11.7,
            h: 5.2,
            fontSize: 20,
            color: "3F3F46",
            fontFace: "Arial",
            valign: "top",
            paraSpaceAfter: 8,
          },
        );
    }
    if (s.notes) slide.addNotes(s.notes);
  });
  return (await p.write({ outputType: "nodebuffer" })) as Buffer;
}

/* ───────────── text for search ───────────── */

export async function extractText(
  kind: FileKind,
  bytes: Buffer,
  name: string,
): Promise<string | null> {
  try {
    if (kind === "doc")
      return (await (await import("mammoth")).extractRawText({ buffer: bytes }))
        .value;
    if (kind === "sheet")
      return (await readSheet(bytes, name)).sheets
        .map(
          (s) =>
            `${s.name}\n` +
            s.rows
              .map((r) => r.filter((c) => c !== null).join(" | "))
              .join("\n"),
        )
        .join("\n\n");
    if (kind === "slides")
      return (await readSlides(bytes)).slides
        .map((s) => `${s.title}\n${s.body}`)
        .join("\n\n");
    if (kind === "pdf") {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const doc = await pdfjs.getDocument({
        data: new Uint8Array(bytes),
        useSystemFonts: true,
      }).promise;
      const out: string[] = [];
      for (let i = 1; i <= Math.min(doc.numPages, 30); i++) {
        const c = await (await doc.getPage(i)).getTextContent();
        out.push(c.items.map((it) => ("str" in it ? it.str : "")).join(" "));
      }
      return out.join("\n");
    }
  } catch (e) {
    console.warn(
      "[office] couldn't read text from",
      name,
      e instanceof Error ? e.message : e,
    );
  }
  return null;
}
