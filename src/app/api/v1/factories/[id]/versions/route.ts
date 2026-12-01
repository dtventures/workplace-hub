import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { publishVersion } from "@/lib/factories";

export const dynamic = "force-dynamic";

/** Manager (or their improver agent) ships new instructions. Future runs use the new version. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const parsed = z
    .object({
      instructions: z.string().min(2).max(50_000),
      changelog: z.string().min(2).max(1000),
      triggers: z.array(z.string().min(2).max(200)).max(50).optional(),
    })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("Body must be { instructions, changelog, triggers? }");
  try {
    const version = publishVersion(user, (await params).id, parsed.data.instructions, parsed.data.changelog, parsed.data.triggers);
    return NextResponse.json({ version }, { status: 201 });
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : "Failed", 403);
  }
}
