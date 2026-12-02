"use client";

import { Fragment, useState, useTransition } from "react";
import { Bot, CheckCircle2, Copy, Download, Loader2, MessageSquare, Plug, Send } from "lucide-react";
import { toast } from "sonner";
import { askBot } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/** Just enough Slack mrkdwn for the preview: <url|label>, *bold*, `code`, line breaks. */
function Mrkdwn({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line.split(/(<[^>|]+\|[^>]+>|\*[^*]+\*|`[^`]+`)/g).map((part, j) => {
            const a = /^<([^>|]+)\|([^>]+)>$/.exec(part);
            if (a)
              return (
                <a key={j} href={a[1]} className="text-sky-700 hover:underline dark:text-sky-400">
                  {a[2]}
                </a>
              );
            if (/^\*[^*]+\*$/.test(part)) return <b key={j}>{part.slice(1, -1)}</b>;
            if (/^`[^`]+`$/.test(part))
              return (
                <code key={j} className="bg-muted rounded px-1 text-[0.85em]">
                  {part.slice(1, -1)}
                </code>
              );
            return <Fragment key={j}>{part}</Fragment>;
          })}
        </Fragment>
      ))}
    </>
  );
}

const EXAMPLES = ["where is the Northwind migration plan?", "how do we deploy?", "skill write the weekly update", "save Standups are at 10:15 this week"];

export function BotPanel({ baseUrl, name, slackReady }: { baseUrl: string; name: string; slackReady: boolean }) {
  const [q, setQ] = useState("");
  const [log, setLog] = useState<{ who: "you" | "hub"; text: string }[]>([]);
  const [pending, start] = useTransition();
  const ask = (text: string) =>
    start(async () => {
      setLog((l) => [...l, { who: "you", text }]);
      setQ("");
      const r = await askBot(text);
      if (r.error) toast.error(r.error);
      else setLog((l) => [...l, { who: "hub", text: r.text }]);
    });

  const mcpUrl = `${baseUrl}/api/mcp`;
  const mcp = {
    claude: `claude mcp add --transport http hub ${mcpUrl} \\\n  --header "Authorization: Bearer $HUB_TOKEN"`,
    cursor: JSON.stringify({ mcpServers: { hub: { url: mcpUrl, headers: { Authorization: "Bearer $HUB_TOKEN" } } } }, null, 2),
  };
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success("Copied"));

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-lg font-semibold">Bot</h2>
        <p className="text-muted-foreground text-sm">
          Bring Memory to where people already work: ask it in Slack, or plug it into any AI agent. It always answers as the person
          asking, so nobody sees more than they could in the hub.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card data-testid="slack-bot">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded bg-[#4A154B] text-[10px] font-bold text-white">S</span> Slack
              {slackReady ? (
                <Badge variant="secondary">
                  <CheckCircle2 /> Installed
                </Badge>
              ) : (
                <Badge variant="outline">Preview</Badge>
              )}
            </CardTitle>
            <CardDescription>
              Mention <b>@Hub</b> in a channel, DM it, or type <code>/hub</code>. It answers from Memory with links, saves notes with{" "}
              <code>save</code>, and finds the shared skill for a task with <code>skill</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="bg-muted/40 space-y-3 rounded-lg border p-3" data-testid="bot-preview">
              {log.length === 0 && <p className="text-muted-foreground text-sm">Try it here. This is what the bot would reply in Slack.</p>}
              {log.map((m, i) => (
                <div key={i} className="flex gap-2.5 text-sm" data-testid={m.who === "hub" ? "bot-reply" : undefined}>
                  <span className={`flex size-7 shrink-0 items-center justify-center rounded ${m.who === "hub" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                    {m.who === "hub" ? <Bot className="size-4" /> : <MessageSquare className="size-3.5" />}
                  </span>
                  <div className="min-w-0 leading-relaxed">
                    <div className="text-xs font-semibold">{m.who === "hub" ? "Hub" : name}</div>
                    <div className="break-words">
                      <Mrkdwn text={m.text} />
                    </div>
                  </div>
                </div>
              ))}
              {pending && <Loader2 className="text-muted-foreground size-4 animate-spin" />}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (q.trim()) ask(q.trim());
              }}
            >
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="@Hub where is the deploy runbook?" aria-label="Message the bot" />
              <Button disabled={pending || !q.trim()} aria-label="Send">
                <Send />
              </Button>
            </form>
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((x) => (
                <button key={x} type="button" className="bg-card hover:bg-accent rounded-full border px-3 py-1 text-xs" onClick={() => ask(x)} disabled={pending}>
                  {x}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{slackReady ? "Slack is connected" : "Add the bot to Slack"}</CardTitle>
            <CardDescription>
              {slackReady
                ? "Anyone who signs in to the hub with their Slack email can ask the bot. Others get a link to sign in first."
                : "An admin does this once for the workspace. It takes about two minutes."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                Download the app manifest and create the app at <a className="underline" href="https://api.slack.com/apps">api.slack.com/apps</a> →
                Create New App → From a manifest.
              </li>
              <li>Install it to your workspace.</li>
              <li>
                Set <code>SLACK_BOT_TOKEN</code> (the bot token, <code>xoxb-…</code>) and <code>SLACK_SIGNING_SECRET</code> on the hub and
                restart.
              </li>
            </ol>
            <Button variant="outline" size="sm" asChild>
              <a href="/api/slack/manifest">
                <Download /> Download manifest
              </a>
            </Button>
            <p className="text-muted-foreground text-xs">
              It reads only messages that mention it or are sent to it directly, never whole channels. Every question is in the audit log.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card data-testid="mcp">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plug className="size-4" /> Works with any agent (MCP)
          </CardTitle>
          <CardDescription>
            Claude, ChatGPT, Cursor and other MCP clients connect to <code>{mcpUrl}</code> with a token from the Agents tab. They can search and
            open Memory, save to it, and use the toolbox. Results respect your permissions, and every call shows in the audit log.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Claude Code</span>
              <Button size="sm" variant="ghost" onClick={() => copy(mcp.claude)}>
                <Copy /> Copy
              </Button>
            </div>
            <pre className="bg-muted overflow-x-auto rounded-md p-3 text-xs leading-relaxed">{mcp.claude}</pre>
            <p className="text-muted-foreground text-xs">In Claude or ChatGPT, add a custom connector with this URL and the same Authorization header.</p>
          </div>
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Cursor (.cursor/mcp.json)</span>
              <Button size="sm" variant="ghost" onClick={() => copy(mcp.cursor)}>
                <Copy /> Copy
              </Button>
            </div>
            <pre className="bg-muted overflow-x-auto rounded-md p-3 text-xs leading-relaxed">{mcp.cursor}</pre>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
