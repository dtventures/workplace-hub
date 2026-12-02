import { describe, expect, it } from "vitest";
import { templateFor, TEMPLATES } from "./team-templates";
import { eventById } from "./events-catalog";
import { getConnector } from "./connectors/registry";

describe("team templates", () => {
  it("picks a template from the team name", () => {
    expect(templateFor("Platform").id).toBe("engineering");
    expect(templateFor("Growth Sales").id).toBe("sales");
    expect(templateFor("Customer Success").id).toBe("support");
    expect(templateFor("Product Design").id).toBe("design");
    expect(templateFor("Finance").id).toBe("operations");
    expect(templateFor("Mystery").id).toBe("general");
  });

  it("only references real tools, events and its own skills", () => {
    for (const t of TEMPLATES) {
      for (const id of t.tools) expect(getConnector(id), `${t.id}: ${id}`).toBeTruthy();
      for (const w of t.workflows) {
        if (w.trigger.type === "event") expect(eventById(w.trigger.event), w.key).toBeTruthy();
        if (w.skill) expect(t.skills.map((s) => s.name), w.key).toContain(w.skill);
      }
    }
  });
});
