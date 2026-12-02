import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/session";
import { getConnector } from "@/lib/connectors/registry";
import { completeAuthorization } from "@/lib/oauth";
import { runSync } from "@/lib/sync";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ connector: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL("/signin", req.url));
  const { connector } = await params;
  const c = getConnector(connector);
  let returnTo = "/onboarding/tools";
  try {
    returnTo = await completeAuthorization(user, connector, req.nextUrl.searchParams);
  } catch (e) {
    const url = new URL(returnTo, req.url);
    url.searchParams.set("error", e instanceof Error ? e.message : "Connection failed");
    return NextResponse.redirect(url);
  }
  const url = new URL(returnTo, req.url);
  try {
    await runSync(user, connector, { trigger: "connect", full: true });
    url.searchParams.set("connected", c?.name ?? connector);
  } catch (e) {
    url.searchParams.set("error", `${c?.name} connected, but the first sync failed: ${e instanceof Error ? e.message : e}`);
  }
  return NextResponse.redirect(url);
}
