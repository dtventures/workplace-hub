import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { rateRun } from "@/lib/factories";

export const dynamic = "force-dynamic";

/** The requester rates a result. Feeds the factory manager's improvement loop. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const parsed = z
    .object({ rating: z.union([z.literal(1), z.literal(-1)]), feedback: z.string().max(5000).optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("Body must be { rating: 1 | -1, feedback?: string }");
  try {
    rateRun(user, (await params).id, parsed.data.rating, parsed.data.feedback);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : "Failed", 404);
  }
}
