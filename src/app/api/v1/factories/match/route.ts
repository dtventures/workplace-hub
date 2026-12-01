import { NextResponse } from "next/server";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { AUTO_ROUTE_THRESHOLD, matchFactories } from "@/lib/factories";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/factories/match?task=make a slide deck for the Q1 review
 * Agents call this before doing a task. `route_to` is set when a factory should take it;
 * otherwise `suggest_factory` tells the agent to offer turning the task into one.
 */
export async function GET(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const task = new URL(req.url).searchParams.get("task")?.trim();
  if (!task) return badRequest("Pass ?task=");
  const matches = matchFactories(user, task);
  const best = matches[0];
  return NextResponse.json({
    task,
    threshold: AUTO_ROUTE_THRESHOLD,
    route_to: best?.autoRoute ? { id: best.factory.id, slug: best.factory.slug, name: best.factory.name } : null,
    suggest_factory: !best?.autoRoute,
    matches: matches.map((m) => ({ id: m.factory.id, slug: m.factory.slug, name: m.factory.name, score: m.score })),
  });
}
