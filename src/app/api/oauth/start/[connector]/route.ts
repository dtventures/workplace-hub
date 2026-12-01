import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/session";
import { getConnector } from "@/lib/connectors/registry";
import { beginAuthorization } from "@/lib/oauth";
import { safeReturnTo } from "@/lib/routing";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ connector: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL("/signin", req.url));
  const c = getConnector((await params).connector);
  if (!c) return NextResponse.json({ error: "Unknown connector" }, { status: 404 });
  const url = beginAuthorization(user, c, safeReturnTo(req.nextUrl.searchParams.get("returnTo")));
  return NextResponse.redirect(new URL(url, req.url));
}
