import { describe, expect, it } from "vitest";
import { scoreFactory } from "./matching";
import { AUTO_ROUTE_THRESHOLD } from "./matching-threshold";

const decks = {
  name: "Slide decks",
  description: "Turns an outline into an on-brand deck",
  triggers: ["make a slide deck", "create a presentation"],
};

describe("factory matching", () => {
  it("routes clear requests to the factory", () => {
    expect(scoreFactory("can you make a slide deck for the Q1 review", decks)).toBeGreaterThanOrEqual(AUTO_ROUTE_THRESHOLD);
    expect(scoreFactory("create a presentation about hiring", decks)).toBeGreaterThanOrEqual(AUTO_ROUTE_THRESHOLD);
  });

  it("doesn't route unrelated work", () => {
    expect(scoreFactory("fix the flaky login test", decks)).toBeLessThan(AUTO_ROUTE_THRESHOLD);
    expect(scoreFactory("", decks)).toBe(0);
  });
});
