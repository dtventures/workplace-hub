import { describe, expect, it } from "vitest";
import { parseSkillMd, toSkillMd } from "./skill-md";

describe("SKILL.md parsing", () => {
  it("reads frontmatter with inline and block lists", () => {
    const md = `---\nname: Slide decks\ndescription: "Turns an outline into a deck"\ntriggers:\n  - make a slide deck\n  - create a presentation\n---\n# Steps\n1. Use the template`;
    expect(parseSkillMd(md)).toEqual({
      name: "Slide decks",
      description: "Turns an outline into a deck",
      triggers: ["make a slide deck", "create a presentation"],
      tools: [],
      instructions: "# Steps\n1. Use the template",
    });
    expect(parseSkillMd(`---\nname: X\ntriggers: [a b, c d]\n---\nbody`)).toMatchObject({ triggers: ["a b", "c d"] });
  });

  it("falls back to heading and first paragraph without frontmatter", () => {
    expect(parseSkillMd("# Weekly update\n\nDrafts the Friday update.\n\n## Steps\n- pull Linear")).toMatchObject({
      name: "Weekly update",
      description: "Drafts the Friday update.",
    });
  });

  it("uses the file name as a last resort and rejects empty files", () => {
    expect(parseSkillMd("Just do the thing.", "release-notes.md")).toMatchObject({ name: "release notes" });
    expect(parseSkillMd("---\nname: X\n---\n")).toHaveProperty("error");
  });

  it("round-trips", () => {
    const s = { name: "Decks: v2", description: "Deck maker", triggers: ["make a deck"], tools: ["web.search", "web.scrape"], instructions: "Do it" };
    expect(parseSkillMd(toSkillMd(s))).toEqual(s);
  });
});
