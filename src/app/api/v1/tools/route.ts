import { NextResponse } from "next/server";
import { apiUser, unauthorized } from "@/lib/api-auth";
import { describeTools } from "@/lib/toolbox";

export const dynamic = "force-dynamic";

/** The toolbox, with JSON Schemas for each tool's input. */
export async function GET(req: Request) {
  if (!(await apiUser(req))) return unauthorized();
  return NextResponse.json({ tools: describeTools() });
}
