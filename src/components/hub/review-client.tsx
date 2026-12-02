"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, RotateCcw, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { decideDocUpdateAction, restoreVersion, reviewSkillRun, setMemberAccess, setSkillReview } from "@/app/actions";
import type { FormState } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

function report(r: FormState): void {
  if (r?.error) toast.error(r.error);
  else if (r?.ok) toast.success(r.ok);
}

export function ReviewToggle({ skillId, on }: { skillId: string; on: boolean }) {
  const [pending, start] = useTransition();
  const [checked, setChecked] = useState(on);
  return (
    <div className="flex items-start gap-3">
      <Switch
        id="review-required"
        checked={checked}
        disabled={pending}
        data-testid="review-toggle"
        onCheckedChange={(v) => {
          setChecked(v);
          start(async () => report(await setSkillReview(skillId, v)));
        }}
      />
      <Label htmlFor="review-required" className="block space-y-1 font-normal">
        <span className="block font-medium">Review results before they go out</span>
        <span className="text-muted-foreground block text-xs">
          You see each result first. Approve it to send it to the person who asked, or send it back with a note.
        </span>
      </Label>
    </div>
  );
}

export function RunReview({ runId }: { runId: string }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2" data-testid="run-review">
      {open && (
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What should change?"
          rows={2}
          aria-label="Note for the skill"
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending} onClick={() => start(async () => report(await reviewSkillRun(runId, "approve")))}>
          {pending ? <Loader2 className="animate-spin" /> : <Check />} Approve and send
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={pending || (open && !note.trim())}
          onClick={() => (open ? start(async () => report(await reviewSkillRun(runId, "send_back", note))) : setOpen(true))}
        >
          <Undo2 /> {open ? "Send back" : "Send back…"}
        </Button>
      </div>
    </div>
  );
}

export function DocUpdateActions({ id, canDecide }: { id: string; canDecide: boolean }) {
  const [pending, start] = useTransition();
  if (!canDecide) return null;
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={pending} data-testid="approve-update" onClick={() => start(async () => report(await decideDocUpdateAction(id, "approve")))}>
        {pending ? <Loader2 className="animate-spin" /> : <Check />} Approve
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => report(await decideDocUpdateAction(id, "dismiss")))}>
        <X /> Dismiss
      </Button>
    </div>
  );
}

export function RestoreButton({ entryId, version }: { entryId: string; version: number }) {
  const [pending, start] = useTransition();
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => report(await restoreVersion(entryId, version)))}>
      <RotateCcw /> Restore
    </Button>
  );
}

export function RoleSelect({ userId, access, disabled }: { userId: string; access: "admin" | "member"; disabled?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Role"
      defaultValue={access}
      disabled={disabled || pending}
      className="border-input dark:bg-input/30 h-8 rounded-md border bg-transparent px-2 text-sm"
      onChange={(e) => {
        const v = e.target.value as "admin" | "member";
        start(async () => {
          const r = await setMemberAccess(userId, v);
          report(r);
          if (r?.error) e.target.value = access;
        });
      }}
    >
      <option value="admin">Admin</option>
      <option value="member">Member</option>
    </select>
  );
}
