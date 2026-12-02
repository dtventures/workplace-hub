import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Sparkles } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getSkill } from "@/lib/skills";
import { TOOLS } from "@/lib/toolbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SkillEditor } from "@/components/hub/skill-editor";

export const dynamic = "force-dynamic";

export default async function EditSkillPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser();
  const skill = getSkill(user, (await params).slug);
  if (!skill) notFound();
  if (skill.manager_id !== user.id) redirect(`/hub/skills/${skill.slug}`);

  return (
    <div className="bg-background min-h-svh">
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
        <Button variant="ghost" size="sm" asChild>
          <Link href={`/hub/skills/${skill.slug}`}>
            <ArrowLeft /> {skill.name}
          </Link>
        </Button>
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Sparkles className="size-5" /> Edit skill <Badge variant="outline">v{skill.current_version}</Badge>
          </h1>
          <p className="text-muted-foreground text-sm">Runs already in flight keep the version they started with. New runs use what you ship, for everyone.</p>
        </div>
        <SkillEditor
          skill={{
            id: skill.id,
            slug: skill.slug,
            name: skill.name,
            description: skill.description,
            visibility: skill.visibility,
            status: skill.status,
            instructions: skill.instructions ?? "",
            triggers: skill.triggers,
            tools: skill.tools,
            version: skill.current_version,
            team: skill.team,
          }}
          tools={TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description }))}
        />
      </main>
    </div>
  );
}
