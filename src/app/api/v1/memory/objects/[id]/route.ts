import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { getObject } from "@/lib/memory";

export const dynamic = "force-dynamic";

/** GET /api/v1/memory/objects/:id  Properties, related objects (and how) and the items it came from. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const o = getObject(user, (await params).id);
  if (!o) return badRequest("Not found", 404);
  return NextResponse.json(o);
}
