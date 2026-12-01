import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { createFactory, listFactories } from "@/lib/factories";

export const dynamic = "force-dynamic";

/** GET: factories the caller can use. POST: turn a task into a factory (caller becomes manager). */
export async function GET(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  return NextResponse.json({ factories: listFactories(user) });
}

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().min(2).max(300),
  instructions: z.string().trim().min(2).max(50_000),
  triggers: z.array(z.string().trim().min(2).max(200)).max(50).default([]),
  visibility: z.enum(["team", "org"]).default("team"),
});

export async function POST(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const f = createFactory(user, { ...parsed.data, triggers: parsed.data.triggers.length ? parsed.data.triggers : [parsed.data.name] });
  return NextResponse.json({ factory: f }, { status: 201 });
}
