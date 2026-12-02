import { describe, expect, it } from "vitest";
import * as office from "./office";

describe("office formats", () => {
  it("round-trips a document through .docx", async () => {
    const bytes = await office.writeDoc({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Northwind proposal" }] },
        { type: "paragraph", content: [{ type: "text", text: "Phased " }, { type: "text", text: "cut-over", marks: [{ type: "bold" }] }] },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Dry run first" }] }] }] },
        { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Step one" }] }] }] },
      ],
    });
    const { html } = await office.readDoc(bytes);
    expect(html).toContain("<h1>Northwind proposal</h1>");
    expect(html).toContain("<strong>cut-over</strong>");
    expect(html).toContain("<li>Dry run first</li>");
    expect(await office.extractText("doc", bytes, "a.docx")).toContain("Step one");
  });

  it("round-trips a workbook through .xlsx, keeping formulas", async () => {
    const bytes = await office.writeSheet({ sheets: [{ name: "Capacity", rows: [["Month", "Events"], ["Jan", 120], ["Feb", 240], ["Total", "=SUM(B2:B3)"]] }] });
    const m = await office.readSheet(bytes, "c.xlsx");
    expect(m.sheets[0].name).toBe("Capacity");
    expect(m.sheets[0].rows[2]).toEqual(["Feb", 240]);
    expect(m.sheets[0].rows[3][1]).toBe("=SUM(B2:B3)");
  });

  it("reads CSV with quotes", async () => {
    const m = await office.readSheet(Buffer.from('a,b\n"x, y",2\n'), "t.csv");
    expect(m.sheets[0].rows).toEqual([["a", "b"], ["x, y", 2]]);
  });

  it("round-trips slides through .pptx", async () => {
    const bytes = await office.writeSlides({ slides: [{ title: "Q1 kickoff", body: "Platform team" }, { title: "Goals", body: "Ship make ship\nNorthwind launch" }] });
    const m = await office.readSlides(bytes);
    expect(m.slides.map((s) => s.title)).toEqual(["Q1 kickoff", "Goals"]);
    expect(m.slides[1].body).toBe("Ship make ship\nNorthwind launch");
  });

  it("knows file kinds", () => {
    expect(office.kindOf("a.PDF", "application/octet-stream")).toBe("pdf");
    expect(office.kindOf("x.svg", "image/svg+xml")).toBe("other");
    expect(office.kindOf("n.md", "text/markdown")).toBe("text");
  });
});
