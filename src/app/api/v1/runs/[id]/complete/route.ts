import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { completeRun, getFactory, getRun } from "@/lib/factories";
import { recordEvent } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const run = getRun((await params).id);
  const f = run && getFactory(user, run.factory_id);
  if (!run || !f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (f.manager_id !== user.id) return badRequest("Only the factory's manager can complete runs", 403);
  const parsed = z
    .object({ output: z.string().max(200_000).optional(), error: z.string().max(5000).optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success || (!parsed.data.output && !parsed.data.error)) return badRequest("Body must have output or error");
  completeRun(run.id, parsed.data);
  recordEvent(user, parsed.data.error ? "factory.run_failed" : "factory.run_succeeded", { name: f.name, slug: f.slug, run: run.id });
  return NextResponse.json({ run: getRun(run.id) });
}
