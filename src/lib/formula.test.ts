import { describe, expect, it } from "vitest";
import { colName, evaluate, type Grid } from "./formula";

const g: Grid = [
  ["Month", "Events", "Rate", "Cost"],
  ["Jan", 120, 4.2, "=B2*C2"],
  ["Feb", 150, 4.2, "=B3*C3"],
  ["Total", "=SUM(B2:B3)", "=AVERAGE(C2:C3)", "=SUM(D2:D3)"],
  ["Mix", "=(B2+B3)/2-10^1", "=ROUND(D4/3, 1)", "=A1+1"],
  ["Loop", "=B6", "=MAX(B2:B3, 500)", "=-B2"],
];

describe("formulas", () => {
  it("evaluates references, ranges and functions", () => {
    expect(evaluate(g, 1, 3)).toBe(504);
    expect(evaluate(g, 3, 1)).toBe(270);
    expect(evaluate(g, 3, 2)).toBe(4.2);
    expect(evaluate(g, 3, 3)).toBe(1134);
    expect(evaluate(g, 4, 1)).toBe(125);
    expect(evaluate(g, 4, 2)).toBe(378);
    expect(evaluate(g, 5, 2)).toBe(500);
    expect(evaluate(g, 5, 3)).toBe(-120);
  });
  it("reports cycles and bad input instead of throwing", () => {
    expect(evaluate(g, 5, 1)).toBe("#CYCLE");
    expect(evaluate(g, 4, 3)).toBe("#ERR");
    expect(evaluate([["=SUM("]], 0, 0)).toBe("#ERR");
  });
  it("names columns", () => {
    expect([0, 25, 26, 27, 701].map(colName)).toEqual(["A", "Z", "AA", "AB", "ZZ"]);
  });
});
