import { NextResponse } from "next/server";
import { apiUser, unauthorized } from "@/lib/api-auth";
import { claimRun, getFactory } from "@/lib/factories";

export const dynamic = "force-dynamic";

/** The factory's worker claims the next queued run, with the exact instructions version to use. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const f = getFactory(user, (await params).id);
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (f.manager_id !== user.id) return NextResponse.json({ error: "Only the factory's manager can run its worker" }, { status: 403 });
  const run = claimRun(f.id);
  return run ? NextResponse.json({ run }) : new NextResponse(null, { status: 204 });
}
