import { apiUser, unauthorized } from "@/lib/api-auth";
import { getSkill } from "@/lib/skills";
import { toSkillMd } from "@/lib/skill-md";

export const dynamic = "force-dynamic";

/** Download the current version as SKILL.md. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser(req);
  if (!user) return unauthorized();
  const s = getSkill(user, (await params).id);
  if (!s) return new Response("Not found", { status: 404 });
  return new Response(toSkillMd({ name: s.name, description: s.description, triggers: s.triggers, tools: s.tools, instructions: s.instructions ?? "" }), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${s.slug}.SKILL.md"`,
    },
  });
}
