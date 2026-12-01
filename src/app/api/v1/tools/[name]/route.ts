import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { callTool } from "@/lib/toolbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/v1/tools/web.search  { "input": { "query": "…" } } */
export async function POST(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const body = (await req.json().catch(() => ({}))) as { input?: unknown };
  try {
    return NextResponse.json({ result: await callTool(user, (await params).name, body.input) });
  } catch (e) {
    const status = (e as { status?: number }).status ?? 502;
    return badRequest(e instanceof Error ? e.message : "Tool failed", status);
  }
}
