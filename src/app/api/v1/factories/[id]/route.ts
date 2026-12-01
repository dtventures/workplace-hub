import { NextResponse } from "next/server";
import { apiUser, unauthorized } from "@/lib/api-auth";
import { getFactory } from "@/lib/factories";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const f = getFactory(user, (await params).id);
  return f ? NextResponse.json({ factory: f }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
