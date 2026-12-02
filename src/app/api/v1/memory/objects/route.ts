import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { listObjects } from "@/lib/memory";
import { OBJECT_TYPES, type ObjectType } from "@/lib/ontology";

export const dynamic = "force-dynamic";

/** GET /api/v1/memory/objects?type=customer&q=north&limit=100  Objects of a type you can see, newest first. */
export async function GET(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const p = new URL(req.url).searchParams;
  const type = p.get("type") as ObjectType | null;
  if (type && !OBJECT_TYPES.includes(type)) return badRequest(`type must be one of ${OBJECT_TYPES.join(", ")}`);
  return NextResponse.json({
    objects: listObjects(user, { type: type ?? undefined, q: p.get("q") ?? undefined, limit: Number(p.get("limit") ?? 100) }),
  });
}
