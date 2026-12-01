"use client";

import { useActionState, useTransition } from "react";
import { Copy, KeyRound, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createToken, revokeToken } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

interface TokenRow {
  id: string;
  name: string;
  prefix: string;
  last_used_at: string | null;
  created_at: string;
}

export function AgentsPanel({ tokens, baseUrl, handle, team }: { tokens: TokenRow[]; baseUrl: string; handle: string; team: string }) {
  const [state, action, pending] = useActionState(createToken, undefined);
  const [revoking, start] = useTransition();
  const shown = state?.token ?? "$HUB_TOKEN";

  const snippet = `# What can my agent see?
curl -H "Authorization: Bearer ${shown}" ${baseUrl}/api/v1/context?prefix=teams/${team}

# Save something it learned where teammates' agents will find it
curl -X POST -H "Authorization: Bearer ${shown}" -H "Content-Type: application/json" \\
  ${baseUrl}/api/v1/context \\
  -d '{"location":"teams/${team}/knowledge/runbooks","title":"How we deploy","body":"…","via":"claude-code"}'

# Before doing a task: is there a factory for it?
curl -G -H "Authorization: Bearer ${shown}" ${baseUrl}/api/v1/factories/match \\
  --data-urlencode "task=make a slide deck for the Q1 review"`;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-4" /> Agent tokens
          </CardTitle>
          <CardDescription>
            Give your personal agents (Claude Code, Cowork, scripts) a token to read and write the hub as you. They see
            exactly what you can see.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form action={action} className="flex items-end gap-2">
            <div className="grid flex-1 gap-2">
              <Label htmlFor="token-name">Agent name</Label>
              <Input id="token-name" name="name" placeholder="Claude Code on my laptop" />
            </div>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Create
            </Button>
          </form>
          {state?.token && (
            <div className="bg-muted space-y-2 rounded-md p-3">
              <p className="text-sm font-medium">Copy this now. It won&apos;t be shown again.</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate text-xs" data-testid="new-token">
                  {state.token}
                </code>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Copy token"
                  onClick={() => {
                    navigator.clipboard.writeText(state.token!);
                    toast.success("Token copied");
                  }}
                >
                  <Copy />
                </Button>
              </div>
            </div>
          )}
          <Separator />
          <ul className="space-y-2">
            {tokens.length === 0 && <li className="text-muted-foreground text-sm">No tokens yet.</li>}
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center gap-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{t.name}</div>
                  <div className="text-muted-foreground text-xs">
                    {t.prefix}… · {t.last_used_at ? `last used ${t.last_used_at}` : "never used"}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Revoke ${t.name}`}
                  disabled={revoking}
                  onClick={() => start(() => revokeToken(t.id))}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Quickstart</CardTitle>
          <CardDescription>
            You can write to <code>people/{handle}/…</code>, <code>teams/{team}/…</code> and <code>org/…</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="bg-muted overflow-x-auto rounded-md p-4 text-xs leading-relaxed">{snippet}</pre>
        </CardContent>
      </Card>
    </div>
  );
}
