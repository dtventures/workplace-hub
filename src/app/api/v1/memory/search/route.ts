import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { searchMemory } from "@/lib/memory";
import { OBJECT_TYPES, type ObjectType } from "@/lib/ontology";

export const dynamic = "force-dynamic";

/** GET /api/v1/memory/search?q=northwind+migration&type=task&limit=10  Keyword + vector search. */
export async function GET(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const p = new URL(req.url).searchParams;
  const q = (p.get("q") ?? "").slice(0, 400);
  const type = p.get("type") as ObjectType | null;
  if (!q.trim()) return badRequest("q is required");
  if (type && !OBJECT_TYPES.includes(type)) return badRequest(`type must be one of ${OBJECT_TYPES.join(", ")}`);
  return NextResponse.json({ results: await searchMemory(user, q, { type: type ?? undefined, limit: Number(p.get("limit") ?? 20) }) });
}
