import { NextResponse } from "next/server";
import { apiUser, unauthorized } from "@/lib/api-auth";
import { getSkill } from "@/lib/skills";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const f = getSkill(user, (await params).id);
  return f ? NextResponse.json({ skill: f }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
