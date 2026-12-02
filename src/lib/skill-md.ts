/**
 * SKILL.md format: optional YAML-ish frontmatter, then the instructions.
 *
 *   ---
 *   name: Slide decks
 *   description: Turns an outline into an on-brand deck
 *   triggers: [make a slide deck, create a presentation]
 *   ---
 *   # Steps ...
 *
 * Pure (no server-only imports) so it can be unit-tested and used on the client for previews.
 */
export interface ParsedSkill {
  name: string;
  description: string;
  instructions: string;
  triggers: string[];
  tools: string[];
}

function unquote(v: string) {
  const t = v.trim();
  return (t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")) ? t.slice(1, -1) : t;
}

export function parseSkillMd(text: string, fileName = "skill.md"): ParsedSkill | { error: string } {
  const src = text.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const meta: Record<string, string | string[]> = {};
  let body = src;
  const fm = src.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fm) {
    body = src.slice(fm[0].length);
    let listKey: string | null = null;
    for (const line of fm[1].split("\n")) {
      const item = line.match(/^\s*-\s+(.*)$/);
      if (item && listKey) {
        (meta[listKey] as string[]).push(unquote(item[1]));
        continue;
      }
      const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
      if (!kv) continue;
      const [, key, raw] = kv;
      listKey = null;
      if (raw.trim() === "") {
        meta[key] = [];
        listKey = key;
      } else if (raw.trim().startsWith("[") && raw.trim().endsWith("]")) {
        meta[key] = raw.trim().slice(1, -1).split(",").map(unquote).filter(Boolean);
      } else meta[key] = unquote(raw);
    }
  }
  const heading = body.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const fromFile = fileName.replace(/\.(md|markdown|txt)$/i, "").replace(/^skill$/i, "").replace(/[-_]+/g, " ").trim();
  const name = String(meta.name ?? heading ?? fromFile ?? "").trim();
  const firstPara = body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !p.startsWith("#"));
  const description = String(meta.description ?? firstPara ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  const triggers = (Array.isArray(meta.triggers) ? meta.triggers : meta.triggers ? [meta.triggers] : []).map(String).filter(Boolean);
  const tools = (Array.isArray(meta.tools) ? meta.tools : meta.tools ? [meta.tools] : []).map(String).filter(Boolean);
  const instructions = body.trim();

  if (!name) return { error: "Couldn't find a skill name. Add `name:` to the frontmatter or a `# Heading`." };
  if (!instructions) return { error: "The file has no instructions after the frontmatter." };
  return { name: name.slice(0, 80), description: description || name, instructions, triggers, tools };
}

export function toSkillMd(s: { name: string; description: string; triggers: string[]; tools?: string[]; instructions: string }): string {
  const q = (v: string) => (/[:#\[\],]/.test(v) ? JSON.stringify(v) : v);
  const list = (k: string, xs: string[]) => (xs.length ? `${k}:\n${xs.map((x) => `  - ${q(x)}`).join("\n")}\n` : "");
  return `---\nname: ${q(s.name)}\ndescription: ${q(s.description)}\n${list("triggers", s.triggers)}${list("tools", s.tools ?? [])}---\n\n${s.instructions}\n`;
}
