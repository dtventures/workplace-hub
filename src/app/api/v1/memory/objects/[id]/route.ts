import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { objectView } from "@/lib/memory-view";

export const dynamic = "force-dynamic";

/** GET /api/v1/memory/objects/:id  Properties, fields you may read, related objects grouped by type, its databases and source items. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const o = objectView(user, (await params).id);
  if (!o) return badRequest("Not found", 404);
  return NextResponse.json(o);
}
