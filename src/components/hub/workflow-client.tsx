"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { CalendarClock, Check, Copy, Loader2, Pause, Play, Plus, Trash2, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { acceptSuggestion, createWorkflowAction, dismissSuggestion, removeWorkflow, runWorkflowNow, toggleWorkflow } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const selectCls =
  "border-input dark:bg-input/30 h-9 w-full rounded-md border bg-transparent px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] md:text-sm";

export function SuggestionActions({ suggestionKey }: { suggestionKey: string }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex gap-2">
      <Button
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await acceptSuggestion(suggestionKey);
            if (r?.error) toast.error(r.error);
            else toast.success(r?.ok);
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" /> : <Play />} Turn on
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(() => dismissSuggestion(suggestionKey))}>
        <X /> Not now
      </Button>
    </div>
  );
}

export function WorkflowActions({ id, status }: { id: string; status: "active" | "paused" }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await runWorkflowNow(id);
            if (r?.error) toast.error(r.error);
            else toast.success(r?.ok);
          })
        }
      >
        <Play /> Run now
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(() => toggleWorkflow(id, status === "active" ? "paused" : "active"))}>
        {status === "active" ? (
          <>
            <Pause /> Pause
          </>
        ) : (
          <>
            <Play /> Resume
          </>
        )}
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(() => removeWorkflow(id))} aria-label="Delete workflow">
        <Trash2 />
      </Button>
    </div>
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function NewWorkflow({ skills, events }: { skills: { id: string; name: string }[]; events: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState(createWorkflowAction, undefined);
  const [type, setType] = useState("schedule");
  const [freq, setFreq] = useState("weekdays");
  const [visibility, setVisibility] = useState("private");
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      toast.success(state.ok);
      formRef.current?.reset();
    }
  }, [state]);

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Plus className="size-4" /> New workflow
        </CardTitle>
        <CardDescription>When this happens, do that.</CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={formRef} action={action} className="grid grid-cols-1 gap-4">
          <input type="hidden" name="trigger_type" value={type} />
          <input type="hidden" name="freq" value={freq} />
          <input type="hidden" name="visibility" value={visibility} />
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor="w-name">Name</Label>
            <Input id="w-name" name="name" placeholder="Weekly metrics report" required />
          </div>
          <div className="grid grid-cols-1 gap-2">
            <Label>When</Label>
            <ToggleGroup type="single" variant="outline" size="sm" value={type} onValueChange={(v) => v && setType(v)} className="w-full">
              <ToggleGroupItem value="schedule" className="min-w-0 shrink overflow-hidden px-2">
                <CalendarClock /> <span className="truncate">On a schedule</span>
              </ToggleGroupItem>
              <ToggleGroupItem value="event" className="min-w-0 shrink overflow-hidden px-2">
                <Zap /> <span className="truncate">When something happens</span>
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
          {type === "schedule" ? (
            <>
              <ToggleGroup type="single" variant="outline" size="sm" value={freq} onValueChange={(v) => v && setFreq(v)} className="w-full flex-wrap">
                {[
                  ["daily", "Daily"],
                  ["weekdays", "Weekdays"],
                  ["weekly", "Weekly"],
                  ["biweekly", "2 weeks"],
                  ["monthly", "Monthly"],
                ].map(([v, l]) => (
                  <ToggleGroupItem key={v} value={v} className="px-1 text-xs sm:px-1.5 sm:text-sm">
                    {l}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <div className="grid grid-cols-2 gap-3">
                {(freq === "weekly" || freq === "biweekly") && (
                  <div className="grid grid-cols-1 gap-2">
                    <Label htmlFor="w-day">Day</Label>
                    <select id="w-day" name="day" className={selectCls} defaultValue="1">
                      {DAYS.map((d, i) => (
                        <option key={d} value={i}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {freq === "monthly" && (
                  <div className="grid grid-cols-1 gap-2">
                    <Label htmlFor="w-dom">Day of month</Label>
                    <Input id="w-dom" name="day" type="number" min={1} max={28} defaultValue={1} />
                  </div>
                )}
                <div className="grid grid-cols-1 gap-2">
                  <Label htmlFor="w-time">Time</Label>
                  <Input id="w-time" name="time" type="time" defaultValue="09:00" required />
                </div>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-1 gap-2">
              <Label htmlFor="w-event">Event</Label>
              <select id="w-event" name="event" className={selectCls} required>
                {events.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor="w-skill">Do</Label>
            <select id="w-skill" name="skill" className={selectCls} defaultValue="">
              <option value="">Send the task to my agent</option>
              {skills.map((s) => (
                <option key={s.id} value={s.id}>
                  Run the {s.name} skill
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor="w-prompt">Instructions</Label>
            <Textarea
              id="w-prompt"
              name="prompt"
              rows={3}
              placeholder={type === "event" ? "Summarise {{title}} and suggest a reply" : "Pull this week's numbers and draft the report"}
              required
            />
            {type === "event" && (
              <p className="text-muted-foreground text-xs">Use {"{{title}}"}, {"{{body}}"} and {"{{url}}"} for the item that triggered it.</p>
            )}
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label>Visible to</Label>
            <ToggleGroup type="single" variant="outline" size="sm" value={visibility} onValueChange={(v) => v && setVisibility(v)}>
              <ToggleGroupItem value="private">Just me</ToggleGroupItem>
              <ToggleGroupItem value="team">My team</ToggleGroupItem>
            </ToggleGroup>
          </div>
          {state?.error && <p className="text-destructive text-sm">{state.error}</p>}
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            Create workflow
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

/** Copies a result to the clipboard so it can be pasted into a doc, email or chat. */
export function CopyResult({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      data-testid="copy-result"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast.error("Couldn't copy. Select the text instead.");
        }
      }}
    >
      {done ? <Check /> : <Copy />} {done ? "Copied" : "Copy"}
    </Button>
  );
}
