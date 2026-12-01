"use client";

import { useActionState, useTransition } from "react";
import { Copy, KeyRound, Loader2, Plug, Trash2, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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

export interface ToolRow {
  name: string;
  title: string;
  description: string;
  ready: boolean;
  note: string;
}

export function AgentsPanel({ tokens, tools, baseUrl, handle, team }: { tokens: TokenRow[]; tools: ToolRow[]; baseUrl: string; handle: string; team: string }) {
  const [state, action, pending] = useActionState(createToken, undefined);
  const [revoking, start] = useTransition();
  const shown = state?.token ?? "$HUB_TOKEN";

  const snippet = `# What can my agent see?
curl -H "Authorization: Bearer ${shown}" ${baseUrl}/api/v1/context?prefix=teams/${team}

# Save something it learned where teammates' agents will find it
curl -X POST -H "Authorization: Bearer ${shown}" -H "Content-Type: application/json" \\
  ${baseUrl}/api/v1/context \\
  -d '{"location":"teams/${team}/knowledge/runbooks","title":"How we deploy","body":"…","via":"claude-code"}'

# Find anything: projects, tasks, docs, people, teams, customers (keyword + vector)
curl -G -H "Authorization: Bearer ${shown}" ${baseUrl}/api/v1/memory/search --data-urlencode "q=northwind migration"

# Before doing a task: is there a skill for it?
curl -G -H "Authorization: Bearer ${shown}" ${baseUrl}/api/v1/skills/match \\
  --data-urlencode "task=make a slide deck for the Q1 review"

# Use a built-in tool (web search, scrape, memory search, save to Drive…)
curl -X POST -H "Authorization: Bearer ${shown}" -H "Content-Type: application/json" \\
  ${baseUrl}/api/v1/tools/web.search -d '{"input":{"query":"competitor pricing changes"}}'

# Upload a file to Drive (shared with your team)
curl -X POST -H "Authorization: Bearer ${shown}" -F file=@notes.pdf -F visibility=team ${baseUrl}/api/v1/files`;

  const mcpUrl = `${baseUrl}/api/mcp`;
  const mcp = {
    claude: `claude mcp add --transport http hub ${mcpUrl} \\\n  --header "Authorization: Bearer ${shown}"`,
    cursor: JSON.stringify({ mcpServers: { hub: { url: mcpUrl, headers: { Authorization: `Bearer ${shown}` } } } }, null, 2),
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <Card className="lg:col-span-2" data-testid="mcp">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plug className="size-4" /> Use Memory from any agent (MCP)
          </CardTitle>
          <CardDescription>
            Claude, ChatGPT, Cursor and other MCP clients connect to <code>{mcpUrl}</code> with your token. They can search and
            open Memory, save to it, and use the toolbox. Results respect your permissions, and every call shows in the audit log.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Claude Code</span>
              <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(mcp.claude).then(() => toast.success("Copied"))}>
                <Copy /> Copy
              </Button>
            </div>
            <pre className="bg-muted overflow-x-auto rounded-md p-3 text-xs leading-relaxed">{mcp.claude}</pre>
            <p className="text-muted-foreground text-xs">
              In Claude or ChatGPT, add a custom connector with this URL and the same Authorization header.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Cursor (.cursor/mcp.json)</span>
              <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(mcp.cursor).then(() => toast.success("Copied"))}>
                <Copy /> Copy
              </Button>
            </div>
            <pre className="bg-muted overflow-x-auto rounded-md p-3 text-xs leading-relaxed">{mcp.cursor}</pre>
          </div>
        </CardContent>
      </Card>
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
      <Card className="lg:col-span-2" data-testid="toolbox">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wrench className="size-4" /> Toolbox
          </CardTitle>
          <CardDescription>
            Built-in tools every agent, skill and workflow can call through <code>/api/v1/tools</code>. Skills list which
            ones they&apos;re allowed to use.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((t) => (
              <li key={t.name} className="space-y-1 rounded-lg border p-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{t.title}</span>
                  <Badge variant={t.ready ? "secondary" : "outline"}>{t.ready ? "Ready" : "Demo"}</Badge>
                </div>
                <code className="text-muted-foreground text-xs">{t.name}</code>
                <p className="text-muted-foreground text-sm">{t.description}</p>
                {t.note && <p className="text-muted-foreground text-xs italic">{t.note}</p>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
