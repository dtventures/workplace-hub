"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Eye, Loader2, PenLine, Plus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { saveSkillAction } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Markdown } from "./markdown";

export interface EditableSkill {
  id: string;
  slug: string;
  name: string;
  description: string;
  visibility: "team" | "org";
  status: "active" | "paused" | "draft";
  instructions: string;
  triggers: string[];
  tools: string[];
  version: number;
  team: string;
}

/** The full editor for a skill: what it's called, which requests it takes, its tools, who can use it, and its instructions. */
export function SkillEditor({ skill, tools }: { skill: EditableSkill; tools: { name: string; title: string; description: string }[] }) {
  const [state, action, pending] = useActionState(saveSkillAction, undefined);
  const [triggers, setTriggers] = useState(skill.triggers);
  const [draft, setDraft] = useState("");
  const [instructions, setInstructions] = useState(skill.instructions);
  const [visibility, setVisibility] = useState(skill.visibility);
  const [picked, setPicked] = useState(new Set(skill.tools));
  const [dirty, setDirty] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (state?.error) toast.error(state.error);
    if (state?.ok) {
      toast.success(state.ok);
      setDirty(false);
      router.push(`/hub/skills/${skill.slug}`);
    }
  }, [state, router, skill.slug]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const addTrigger = () => {
    const t = draft.trim();
    if (t && !triggers.includes(t)) setTriggers([...triggers, t]);
    setDraft("");
    setDirty(true);
  };
  const versionChanges =
    instructions.trim() !== skill.instructions.trim() ||
    triggers.join("\n") !== skill.triggers.join("\n") ||
    [...picked].sort().join() !== [...skill.tools].sort().join();

  return (
    <form action={action} onChange={() => setDirty(true)} className="space-y-6 pb-24" data-testid="skill-editor">
      <input type="hidden" name="id" value={skill.id} />
      <input type="hidden" name="visibility" value={visibility} />
      {triggers.map((t) => (
        <input key={t} type="hidden" name="trigger" value={t} />
      ))}
      {tools.filter((t) => picked.has(t.name)).map((t) => (
        <input key={t.name} type="hidden" name="tool" value={t.name} />
      ))}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>About</CardTitle>
              <CardDescription>How the skill shows up in the directory and to agents choosing a skill</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="s-name">Name</Label>
                <Input id="s-name" name="name" defaultValue={skill.name} required />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="s-desc">Description</Label>
                <Textarea id="s-desc" name="description" rows={2} defaultValue={skill.description} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Instructions</CardTitle>
              <CardDescription>What runs every time someone&apos;s agent uses this skill. Markdown works.</CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs defaultValue="write">
                <TabsList>
                  <TabsTrigger value="write">
                    <PenLine /> Write
                  </TabsTrigger>
                  <TabsTrigger value="preview" data-testid="preview-tab">
                    <Eye /> Preview
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="write" forceMount className="data-[state=inactive]:hidden">
                  <Textarea
                    name="instructions"
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    rows={18}
                    className="font-mono text-sm leading-relaxed"
                    aria-label="Instructions"
                    data-testid="instructions-input"
                  />
                </TabsContent>
                <TabsContent value="preview">
                  <div className="bg-muted/40 min-h-[300px] rounded-md border p-4" data-testid="instructions-preview">
                    <Markdown text={instructions || "_Nothing yet_"} />
                  </div>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Handles requests like</CardTitle>
              <CardDescription>Agents route a task here when it reads like one of these</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2" data-testid="triggers">
                {triggers.map((t) => (
                  <Badge key={t} variant="secondary" className="gap-1 pr-1">
                    {t}
                    <button
                      type="button"
                      aria-label={`Remove "${t}"`}
                      className="hover:bg-background/60 rounded-full p-0.5"
                      onClick={() => (setTriggers(triggers.filter((x) => x !== t)), setDirty(true))}
                    >
                      <X className="size-3" />
                    </button>
                  </Badge>
                ))}
                {triggers.length === 0 && <p className="text-muted-foreground text-sm">Add at least one.</p>}
              </div>
              <div className="flex gap-2">
                <Input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTrigger();
                    }
                  }}
                  placeholder="e.g. make a slide deck"
                  aria-label="Add a request"
                />
                <Button type="button" variant="outline" size="icon" onClick={addTrigger} aria-label="Add request">
                  <Plus />
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Tools it can use</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {tools.map((t) => (
                <label key={t.name} className="flex cursor-pointer items-start gap-3 text-sm">
                  <Checkbox
                    checked={picked.has(t.name)}
                    onCheckedChange={(on) => {
                      const next = new Set(picked);
                      if (on) next.add(t.name);
                      else next.delete(t.name);
                      setPicked(next);
                      setDirty(true);
                    }}
                    aria-label={t.title}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium">{t.title}</span>
                    <span className="text-muted-foreground line-clamp-2 block text-xs" title={t.description}>{t.description}</span>
                  </span>
                </label>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Who can use it</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <ToggleGroup
                type="single"
                variant="outline"
                value={visibility}
                onValueChange={(v) => v && (setVisibility(v as "team" | "org"), setDirty(true))}
                className="w-full"
              >
                <ToggleGroupItem value="team" className="flex-1">
                  <Users /> Team {skill.team}
                </ToggleGroupItem>
                <ToggleGroupItem value="org" className="flex-1">
                  <Building2 /> Everyone
                </ToggleGroupItem>
              </ToggleGroup>
              <div className="grid gap-2">
                <Label htmlFor="s-status">Status</Label>
                <NativeSelect id="s-status" name="status" defaultValue={skill.status}>
                  <NativeSelectOption value="active">Active: agents can route work here</NativeSelectOption>
                  <NativeSelectOption value="paused">Paused: no new runs</NativeSelectOption>
                  <NativeSelectOption value="draft">Draft: only you can try it</NativeSelectOption>
                </NativeSelect>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="bg-card/95 fixed inset-x-0 bottom-0 z-30 border-t backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:px-6">
          {versionChanges ? (
            <Input name="changelog" placeholder={`What changed in v${skill.version + 1}? (optional)`} className="sm:max-w-md" aria-label="What changed" />
          ) : (
            <p className="text-muted-foreground text-sm">{dirty ? "Saves in place. Changing instructions, requests or tools ships a new version." : "No changes yet."}</p>
          )}
          <div className="flex gap-2 sm:ml-auto">
            <Button type="button" variant="ghost" asChild>
              <Link href={`/hub/skills/${skill.slug}`}>Cancel</Link>
            </Button>
            <Button type="submit" disabled={pending || !dirty} data-testid="save-skill">
              {pending && <Loader2 className="animate-spin" />}
              {versionChanges ? `Ship v${skill.version + 1}` : "Save"}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}
