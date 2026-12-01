import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { AUTO_ROUTE_THRESHOLD, matchSkills } from "@/lib/skills";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/skills/match?task=make a slide deck for the Q1 review
 * Agents call this before doing a task. `route_to` is set when a skill should take it;
 * otherwise `suggest_skill` tells the agent to offer turning the task into one.
 */
export async function GET(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const task = new URL(req.url).searchParams.get("task")?.trim();
  if (!task) return badRequest("Pass ?task=");
  const matches = matchSkills(user, task);
  const best = matches[0];
  return NextResponse.json({
    task,
    threshold: AUTO_ROUTE_THRESHOLD,
    route_to: best?.autoRoute ? { id: best.skill.id, slug: best.skill.slug, name: best.skill.name } : null,
    suggest_skill: !best?.autoRoute,
    matches: matches.map((m) => ({ id: m.skill.id, slug: m.skill.slug, name: m.skill.name, score: m.score })),
  });
}
