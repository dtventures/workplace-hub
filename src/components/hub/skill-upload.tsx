"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { uploadSkill } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

/** Drop or pick a SKILL.md. Uploading one you already manage ships a new version. */
export function SkillUpload() {
  const [state, action, pending] = useActionState(uploadSkill, undefined);
  const [visibility, setVisibility] = useState("team");
  const [drag, setDrag] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (state?.error) toast.error(state.error);
    if (state?.ok) {
      toast.success(state.ok);
      if (state.slug) router.push(`/hub/skills/${state.slug}`);
    }
  }, [state, router]);

  const submit = () => formRef.current?.requestSubmit();

  return (
    <form ref={formRef} action={action} className="space-y-3">
      <input type="hidden" name="visibility" value={visibility} />
      <label
        htmlFor="skill-file"
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files.length && inputRef.current) {
            inputRef.current.files = e.dataTransfer.files;
            submit();
          }
        }}
        className={cn(
          "hover:bg-accent/50 flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm transition-colors",
          drag && "bg-accent border-primary"
        )}
      >
        {pending ? <Loader2 className="size-5 animate-spin" /> : <Upload className="text-muted-foreground size-5" />}
        <span className="font-medium">Drop a SKILL.md here or click to choose</span>
        <span className="text-muted-foreground text-xs">Frontmatter name, description and triggers are read automatically</span>
      </label>
      <input
        ref={inputRef}
        id="skill-file"
        name="file"
        type="file"
        accept=".md,.markdown,.txt,text/markdown"
        className="sr-only"
        onChange={submit}
      />
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground text-sm">Who can use it</span>
        <ToggleGroup type="single" variant="outline" size="sm" value={visibility} onValueChange={(v) => v && setVisibility(v)}>
          <ToggleGroupItem value="team">My team</ToggleGroupItem>
          <ToggleGroupItem value="org">Everyone</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <Button type="button" variant="outline" className="w-full" disabled={pending} onClick={() => inputRef.current?.click()}>
        <Upload /> Upload skill
      </Button>
    </form>
  );
}
