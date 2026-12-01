import { describe, expect, it } from "vitest";
import { scoreSkill } from "./matching";
import { AUTO_ROUTE_THRESHOLD } from "./matching-threshold";

const decks = {
  name: "Slide decks",
  description: "Turns an outline into an on-brand deck",
  triggers: ["make a slide deck", "create a presentation"],
};

describe("skill matching", () => {
  it("routes clear requests to the skill", () => {
    expect(scoreSkill("can you make a slide deck for the Q1 review", decks)).toBeGreaterThanOrEqual(AUTO_ROUTE_THRESHOLD);
    expect(scoreSkill("create a presentation about hiring", decks)).toBeGreaterThanOrEqual(AUTO_ROUTE_THRESHOLD);
  });

  it("doesn't route unrelated work", () => {
    expect(scoreSkill("fix the flaky login test", decks)).toBeLessThan(AUTO_ROUTE_THRESHOLD);
    expect(scoreSkill("", decks)).toBe(0);
  });
});
