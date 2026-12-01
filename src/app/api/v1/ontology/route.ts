import { NextResponse } from "next/server";
import { apiUser, unauthorized } from "@/lib/api-auth";
import { describeOntology } from "@/lib/ontology";
import { objectCounts } from "@/lib/memory";

export const dynamic = "force-dynamic";

/** GET /api/v1/ontology  The object types, relations and how to navigate them, with counts you can see. */
export async function GET(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  return NextResponse.json({ ...describeOntology(), counts: objectCounts(user) });
}
