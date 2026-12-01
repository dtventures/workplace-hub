"use client";

import { useActionState, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { publishSkillVersion } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function PublishVersion({ id, current }: { id: string; current: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(publishSkillVersion, undefined);
  useEffect(() => {
    if (state?.ok) {
      toast.success(state.ok);
      setOpen(false);
    }
    if (state?.error) toast.error(state.error);
  }, [state]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Improve it</CardTitle>
        <CardDescription>New runs use the new version right away, for everyone.</CardDescription>
      </CardHeader>
      <CardContent>
        {!open ? (
          <Button variant="outline" className="w-full" onClick={() => setOpen(true)}>
            Edit instructions
          </Button>
        ) : (
          <form action={action} className="grid gap-3">
            <input type="hidden" name="id" value={id} />
            <div className="grid gap-2">
              <Label htmlFor="v-instr">Instructions</Label>
              <Textarea id="v-instr" name="instructions" rows={10} defaultValue={current} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="v-log">What changed</Label>
              <Input id="v-log" name="changelog" placeholder="Use the 16:9 template" required />
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending} className="flex-1">
                {pending && <Loader2 className="animate-spin" />}
                Ship new version
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
