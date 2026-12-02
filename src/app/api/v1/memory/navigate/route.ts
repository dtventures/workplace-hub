import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { navigate } from "@/lib/memory";
import { OBJECT_TYPES, type ObjectType } from "@/lib/ontology";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/memory/navigate?to=Q4 2026&types=meeting,document,task&depth=2
 * Jump to a record by name or id and get everything linked to it, grouped by type, newest first.
 */
export async function GET(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const p = new URL(req.url).searchParams;
  const to = p.get("to");
  if (!to) return badRequest("Pass to=<name or id>");
  const types = (p.get("types") ?? "").split(",").filter(Boolean) as ObjectType[];
  if (types.some((t) => !OBJECT_TYPES.includes(t))) return badRequest(`types must be from ${OBJECT_TYPES.join(", ")}`);
  const r = navigate(user, to, { types, depth: p.get("depth") === "2" ? 2 : 1, limit: Number(p.get("limit") ?? 25) });
  if (!r) return badRequest(`Nothing called "${to}" that you can see`, 404);
  return NextResponse.json(r);
}
