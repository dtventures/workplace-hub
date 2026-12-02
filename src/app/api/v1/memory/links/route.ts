import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { linkObjects, unlinkObjects } from "@/lib/memory";
import { RELATIONS, type Relation } from "@/lib/ontology";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

async function body(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { from?: string; rel?: string; to?: string };
  if (!b.from || !b.to || !b.rel || !(b.rel in RELATIONS)) return null;
  return b as { from: string; rel: Relation; to: string };
}

/** POST /api/v1/memory/links {from, rel, to}  Relate two records (rel from GET /api/v1/ontology). */
export async function POST(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const b = await body(req);
  if (!b) return badRequest("Send {from, rel, to}");
  try {
    linkObjects(user, b.from, b.rel, b.to);
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : "Couldn't link");
  }
  audit(user, "api", "memory.linked", b.from, b);
  return NextResponse.json({ ok: true });
}

/** DELETE /api/v1/memory/links {from, rel, to}  Remove a link made in the hub. */
export async function DELETE(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const b = await body(req);
  if (!b) return badRequest("Send {from, rel, to}");
  try {
    unlinkObjects(user, b.from, b.rel, b.to);
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : "Couldn't unlink");
  }
  audit(user, "api", "memory.unlinked", b.from, b);
  return NextResponse.json({ ok: true });
}
