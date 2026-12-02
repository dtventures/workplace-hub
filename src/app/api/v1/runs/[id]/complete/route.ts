import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, badRequest, unauthorized } from "@/lib/api-auth";
import { completeRun, getSkill, getRun } from "@/lib/skills";
import { getUser, recordEvent } from "@/lib/repo";
import { saveFile, type DriveFile } from "@/lib/drive";
import { audit } from "@/lib/audit";
import { deliverWorkflowResult } from "@/lib/workflows";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The skill's worker reports a result. JSON { output } / { error }, or multipart with `output`
 * plus any number of `file` fields: those are the generated assets, saved to the requester's
 * Drive (people/<requester>/drive/generated) and linked to this run.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const run = getRun((await params).id);
  const skill = run && getSkill(user, run.skill_id);
  if (!run || !skill) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (skill.manager_id !== user.id) return badRequest("Only the skill's owner can complete runs", 403);

  let body: unknown;
  let files: File[] = [];
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await req.formData();
    body = { output: form.get("output") ?? undefined, error: form.get("error") ?? undefined };
    files = form.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  } else body = await req.json().catch(() => null);

  const parsed = z
    .object({ output: z.string().max(200_000).optional(), error: z.string().max(5000).optional() })
    .safeParse(body);
  if (!parsed.success || (!parsed.data.output && !parsed.data.error && !files.length)) return badRequest("Send output, error or files");

  const requester = getUser(run.requester_id)!;
  // Results that need review stay with the reviewer until approved.
  const held = skill.review_required && !parsed.data.error;
  const assets: DriveFile[] = [];
  for (const f of files.slice(0, 20))
    assets.push(
      await saveFile(held ? user : requester, { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }, "private", {
        skillRunId: run.id,
        skillName: skill.name,
      })
    );
  const output = [parsed.data.output, ...assets.map((a) => `/api/v1/files/${a.id}`)].filter(Boolean).join("\n");
  const deliverNow = completeRun(run.id, { output: output || undefined, error: parsed.data.error });
  recordEvent(user, parsed.data.error ? "skill.run_failed" : deliverNow ? "skill.run_succeeded" : "skill.run_needs_review", {
    name: skill.name,
    slug: skill.slug,
    run: run.id,
  });
  audit(user, "api", "skill.run_completed", run.id, { skill: skill.name, held, files: assets.length });
  if (deliverNow) deliverWorkflowResult(run.id);
  return NextResponse.json({ run: getRun(run.id), assets });
}
