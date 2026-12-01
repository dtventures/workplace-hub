import { NextResponse } from "next/server";
import { apiUser, unauthorized } from "@/lib/api-auth";
import { locationCounts, teamOf } from "@/lib/repo";

export const dynamic = "force-dynamic";

/** The location tree the caller can read, plus where they're allowed to write. */
export async function GET(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  return NextResponse.json({
    you: { handle: user.handle, team: teamOf(user) },
    writable: [`people/${user.handle}/`, `teams/${teamOf(user)}/`, "org/"],
    locations: locationCounts(user),
  });
}
