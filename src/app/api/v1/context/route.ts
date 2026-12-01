import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { queryEntries, recordEvent, teamOf } from "@/lib/repo";
import { saveToMemory } from "@/lib/memory";
import { parseLocation } from "@/lib/routing";
import { randomUUID } from "node:crypto";

export const dynamic = "force-dynamic";

/**
 * GET  /api/v1/context?prefix=teams/platform&q=standup&kind=message&limit=50
 *      Everything the caller may read (their own, their team's, the org's), newest first.
 * POST /api/v1/context  { location, title, body?, kind?, url?, external_id? }
 *      Agents write memory/knowledge into the shared store. The location decides who can read it.
 */
export async function GET(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const p = new URL(req.url).searchParams;
  const entries = queryEntries(user, {
    prefix: p.get("prefix") ?? undefined,
    q: p.get("q") ?? undefined,
    kind: p.get("kind") ?? undefined,
    limit: Number(p.get("limit") ?? 50),
  });
  return NextResponse.json({ entries });
}

const writeSchema = z.object({
  location: z.string().min(3).max(300),
  title: z.string().min(1).max(300),
  body: z.string().max(50_000).optional(),
  kind: z.enum(["memory", "document", "message", "event", "issue", "task"]).default("memory"),
  url: z.url().optional(),
  external_id: z.string().max(200).optional(),
  via: z.string().max(80).optional(),
  /** Optional hints for the ontology: { project, status, assignee, due, people, emails, customer, team }. */
  refs: z
    .object({
      project: z.string().max(200).optional(),
      status: z.string().max(60).optional(),
      assignee: z.string().max(120).optional(),
      due: z.string().max(40).optional(),
      people: z.array(z.string().max(120)).max(50).optional(),
      emails: z.array(z.email()).max(50).optional(),
      customer: z.string().max(200).optional(),
      team: z.string().max(120).optional(),
    })
    .optional(),
});

export async function POST(req: Request) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const parsed = writeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const route = parseLocation(parsed.data.location, { handle: user.handle, team: teamOf(user) });
  if ("error" in route) return badRequest(route.error, 403);
  const isAgent = req.headers.get("authorization")?.startsWith("Bearer ");
  const { id } = saveToMemory(user, {
    visibility: route.visibility,
    location: route.location,
    source: isAgent ? "agent" : "person",
    // Agent writes are keyed under a pseudo-connector so `external_id` makes them idempotent.
    connectorId: isAgent ? "agent" : "person",
    externalId: parsed.data.external_id ?? randomUUID(),
    kind: parsed.data.kind,
    title: parsed.data.title,
    body: parsed.data.body,
    url: parsed.data.url,
    author: parsed.data.via ?? user.name,
    occurredAt: new Date().toISOString(),
    refs: parsed.data.refs,
  });
  recordEvent(
    user,
    "context.written",
    { title: parsed.data.title, location: route.location, via: parsed.data.via },
    route.visibility === "org" ? "org" : "team"
  );
  return NextResponse.json({ id, location: route.location, visibility: route.visibility }, { status: 201 });
}
