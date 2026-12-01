import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { deleteFile, readFileFor, readFileVersion } from "@/lib/drive";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Only these render in the browser; everything else downloads, so uploaded HTML/SVG can't run script here.
const INLINE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/plain"]);

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const id = (await params).id;
  const url = new URL(req.url);
  const v = Number(url.searchParams.get("v")) || 0;
  // ?v=3 returns an older version from the file's history.
  const found = await (v ? readFileVersion(user, id, v) : readFileFor(user, id)).catch(() => null);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { file, bytes } = found;
  const inline = INLINE.has(file.mime) && !url.searchParams.has("download");
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": inline ? file.mime : "application/octet-stream",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "Cache-Control": "private, max-age=0",
    },
  });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  try {
    await deleteFile(user, (await params).id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : "Failed", 403);
  }
}
