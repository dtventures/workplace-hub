import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { compareRows } from "@/lib/collections";

export const dynamic = "force-dynamic";

/** GET /api/v1/memory/databases/:id/compare?a=2&b=5  What changed between two rows (row numbers or ids). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const p = new URL(req.url).searchParams;
  if (!p.get("a") || !p.get("b")) return badRequest("Pass a and b");
  try {
    return NextResponse.json(compareRows(user, (await params).id, p.get("a")!, p.get("b")!));
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : "Couldn't compare", 404);
  }
}
