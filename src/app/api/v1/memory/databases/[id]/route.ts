import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { addRow, getCollection } from "@/lib/collections";

export const dynamic = "force-dynamic";

/** GET /api/v1/memory/databases/:id  Columns and rows you may see (private columns and others' rows are left out). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const c = getCollection(user, (await params).id);
  return c ? NextResponse.json(c) : badRequest("Not found", 404);
}

/** POST /api/v1/memory/databases/:id {cells}  Add a row. Version numbers, timestamps and authors fill themselves in. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const b = (await req.json().catch(() => ({}))) as { cells?: Record<string, string> };
  try {
    return NextResponse.json(addRow(user, (await params).id, b.cells ?? {}), { status: 201 });
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : "Couldn't add the row");
  }
}
