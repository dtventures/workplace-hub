import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { listRuns, requestRun } from "@/lib/factories";

export const dynamic = "force-dynamic";

/** POST: a personal agent hands a task to the factory. GET: run history (for managers/debugging). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const parsed = z
    .object({ input: z.string().min(1).max(50_000), via: z.string().max(80).optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("Body must be { input: string, via?: string }");
  try {
    const run = requestRun(user, (await params).id, parsed.data.input, parsed.data.via);
    return NextResponse.json({ run }, { status: 202 });
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : "Failed", 404);
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  return NextResponse.json({ runs: listRuns(user, (await params).id) });
}
