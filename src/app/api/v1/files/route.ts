import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { listFiles, saveFile } from "@/lib/drive";
import type { Visibility } from "@/lib/connectors/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VIS = new Set(["private", "team", "org"]);

/** GET: files you can see. POST (multipart): upload one or more `file` fields, optional `visibility`. */
export async function GET(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  return NextResponse.json({ files: listFiles(user) });
}

export async function POST(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const form = await req.formData().catch(() => null);
  if (!form) return badRequest("Send multipart/form-data with one or more `file` fields");
  const vis = String(form.get("visibility") ?? "private");
  if (!VIS.has(vis)) return badRequest("visibility must be private, team or org");
  const files = form.getAll("file").filter((f): f is File => f instanceof File);
  if (!files.length) return badRequest("No files received");
  if (files.length > 20) return badRequest("Upload at most 20 files at a time");
  const saved = [];
  const errors: string[] = [];
  for (const f of files) {
    try {
      saved.push(await saveFile(user, { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }, vis as Visibility));
    } catch (e) {
      errors.push(e instanceof Error ? e.message : `${f.name} failed`);
    }
  }
  return NextResponse.json({ files: saved, errors }, { status: saved.length ? 201 : 400 });
}
