import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { createCollection } from "@/lib/collections";

export const dynamic = "force-dynamic";

/** POST /api/v1/memory/databases {parent | space, template, title}  A new small database inside a record or space. */
export async function POST(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const b = (await req.json().catch(() => ({}))) as { parent?: string; space?: string; template?: string; title?: string; row_access?: "all" | "author" };
  try {
    return NextResponse.json(createCollection(user, { parentId: b.parent, space: b.space, template: b.template, title: b.title, rowAccess: b.row_access }), { status: 201 });
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : "Couldn't create it");
  }
}
