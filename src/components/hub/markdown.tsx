import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A small Markdown renderer for skill instructions and run results: headings, lists, task
 * lists, quotes, code, tables, bold/italic/code/links. It builds React elements (never raw HTML),
 * so output written by an agent can't inject markup. Links are limited to http(s), mailto and
 * paths inside the hub.
 */

const SAFE_HREF = /^(https?:\/\/|mailto:|\/(?!\/))/i;

function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = key;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (m[1]) out.push(<code key={i++} className="bg-muted rounded px-1 py-0.5 font-mono text-[0.85em]">{t.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={i++} className="font-semibold">{inline(t.slice(2, -2), i * 100)}</strong>);
    else if (m[3]) out.push(<em key={i++}>{t.slice(1, -1)}</em>);
    else {
      const [, label, href] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t)!;
      out.push(
        SAFE_HREF.test(href) ? (
          <a key={i++} href={href} className="underline underline-offset-2" {...(/^https?:/i.test(href) ? { target: "_blank", rel: "noreferrer" } : {})}>
            {label}
          </a>
        ) : (
          label
        )
      );
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function Markdown({ text, className, compact }: { text: string; className?: string; compact?: boolean }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  const isList = (l: string) => /^\s*([-*+]|\d+[.)])\s+/.test(l);
  const special = (l: string) => /^(#{1,6}\s|```|>\s?|\s*([-*+]|\d+[.)])\s+|\|.*\|\s*$|---+\s*$)/.test(l);

  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) {
      i++;
      continue;
    }
    if (l.startsWith("```")) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) body.push(lines[i]);
      i++;
      blocks.push(
        <pre key={k++} className="bg-muted overflow-x-auto rounded-md p-3 font-mono text-xs leading-relaxed">
          {body.join("\n")}
        </pre>
      );
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    if (h) {
      const level = h[1].length;
      const cls = level === 1 ? "text-lg font-semibold" : level === 2 ? "text-base font-semibold" : "text-sm font-semibold";
      const Tag = (`h${Math.min(level + 1, 6)}`) as "h2";
      blocks.push(
        <Tag key={k++} className={cn(cls, "tracking-tight", blocks.length && "pt-2")}>
          {inline(h[2])}
        </Tag>
      );
      i++;
      continue;
    }
    if (/^---+\s*$/.test(l)) {
      blocks.push(<hr key={k++} />);
      i++;
      continue;
    }
    if (/^>\s?/.test(l)) {
      const body: string[] = [];
      for (; i < lines.length && /^>\s?/.test(lines[i]); i++) body.push(lines[i].replace(/^>\s?/, ""));
      blocks.push(
        <blockquote key={k++} className="text-muted-foreground border-l-2 pl-3">
          {inline(body.join(" "))}
        </blockquote>
      );
      continue;
    }
    if (/^\|.*\|\s*$/.test(l) && /^\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) {
      const head = cells(l);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && /^\|.*\|\s*$/.test(lines[i]); i++) rows.push(cells(lines[i]));
      blocks.push(
        <div key={k++} className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                {head.map((c, j) => (
                  <th key={j} className="py-1.5 pr-3 font-medium">
                    {inline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b last:border-0">
                  {r.map((c, j) => (
                    <td key={j} className="py-1.5 pr-3">
                      {inline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }
    if (isList(l)) {
      const ordered = /^\s*\d/.test(l);
      const items: string[] = [];
      for (; i < lines.length && (isList(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length)); i++) {
        if (isList(lines[i])) items.push(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, ""));
        else items[items.length - 1] += " " + lines[i].trim();
      }
      const List = ordered ? "ol" : "ul";
      blocks.push(
        <List key={k++} className={cn("space-y-1 pl-5", ordered ? "list-decimal" : "list-disc", "marker:text-muted-foreground")}>
          {items.map((it, j) => {
            const task = /^\[( |x)\]\s+/i.exec(it);
            return (
              <li key={j} className={cn(task && "-ml-5 flex list-none items-start gap-2")}>
                {task ? (
                  <>
                    <input type="checkbox" checked={task[1] !== " "} readOnly disabled className="mt-1" aria-label={task[1] !== " " ? "Done" : "Not done"} />
                    <span>{inline(it.slice(task[0].length))}</span>
                  </>
                ) : (
                  inline(it)
                )}
              </li>
            );
          })}
        </List>
      );
      continue;
    }
    const para: string[] = [];
    for (; i < lines.length && lines[i].trim() && !special(lines[i]); i++) para.push(lines[i]);
    if (!para.length) para.push(lines[i++]);
    blocks.push(
      <p key={k++}>
        {para.map((p, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {inline(p)}
          </Fragment>
        ))}
      </p>
    );
  }

  return <div className={cn("min-w-0 text-sm leading-relaxed break-words", compact ? "space-y-1.5" : "space-y-3", className)}>{blocks}</div>;
}
