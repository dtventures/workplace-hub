import "server-only";
import { db } from "./db";
import { teamOf, type User } from "./repo";
import { createOfficeFile, saveFile } from "./drive";

/**
 * A starter set of files for each team's Drive, so the document, sheet, slide and PDF viewers
 * have something real to open on day one. Added once per team.
 */
export async function seedSampleFiles(user: User): Promise<number> {
  const team = teamOf(user);
  const has = (name: string) =>
    db
      .prepare(
        "SELECT 1 FROM files WHERE name = ? AND (team = ? OR visibility = 'org')",
      )
      .get(name, team);
  let n = 0;

  if (!has("Northwind proposal.docx")) {
    n++;
    await createOfficeFile(user, "doc", "Northwind proposal", "team", {
      kind: "doc",
      doc: {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: "Northwind proposal" }],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Northwind wants their data migrated to the ingest service before their Q2 launch. This proposal covers the plan, the risks and what we need from them.",
              },
            ],
          },
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "Plan" }],
          },
          {
            type: "orderedList",
            content: [
              "Dry run with a copy of last month's data",
              "Load test at 2x expected volume",
              "Cut over one region at a time",
              "Keep the old pipeline warm for two weeks",
            ].map((t) => ({
              type: "listItem",
              content: [
                { type: "paragraph", content: [{ type: "text", text: t }] },
              ],
            })),
          },
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "Risks" }],
          },
          {
            type: "bulletList",
            content: [
              [
                { type: "text", text: "Volume: ", marks: [{ type: "bold" }] },
                {
                  type: "text",
                  text: "the worker needs backpressure before 2x load.",
                },
              ],
              [
                { type: "text", text: "Timing: ", marks: [{ type: "bold" }] },
                {
                  type: "text",
                  text: "the launch date is fixed, so the dry run can't slip.",
                },
              ],
            ].map((c) => ({
              type: "listItem",
              content: [{ type: "paragraph", content: c }],
            })),
          },
          {
            type: "blockquote",
            content: [
              {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: "Dana (VP Data) is the champion. Renewal is in Q2.",
                  },
                ],
              },
            ],
          },
        ],
      },
    });
  }

  if (!has("Ingest capacity plan.xlsx")) {
    n++;
    await createOfficeFile(user, "sheet", "Ingest capacity plan", "team", {
      kind: "sheet",
      model: {
        sheets: [
          {
            name: "Capacity",
            rows: [
              ["Month", "Events (M)", "Cost per M ($)", "Cost ($)", "Headroom"],
              ["January", 120, 4.2, "=B2*C2", "=1-B2/400"],
              ["February", 150, 4.2, "=B3*C3", "=1-B3/400"],
              ["March", 210, 4, "=B4*C4", "=1-B4/400"],
              ["April (Northwind)", 380, 3.8, "=B5*C5", "=1-B5/400"],
              ["Total", "=SUM(B2:B5)", "", "=SUM(D2:D5)", ""],
            ],
          },
          {
            name: "Assumptions",
            rows: [
              ["Item", "Value"],
              ["Max events per month (M)", 400],
              ["Northwind volume multiplier", 2],
            ],
          },
        ],
      },
    });
  }

  if (!has("Q1 kickoff.pptx")) {
    n++;
    await createOfficeFile(user, "slides", "Q1 kickoff", "team", {
      kind: "slides",
      model: {
        slides: [
          {
            title: `${user.team || "Team"} Q1 kickoff`,
            body: "Goals, launches and how we'll work",
          },
          {
            title: "What we shipped last quarter",
            body: "Retry budget for the ingest worker\nOnboarding portal\nDeploys moved to make ship",
          },
          {
            title: "Q1 goals",
            body: "Land the Northwind migration before their launch\nHandle 2x event volume\nCut deploy time in half",
          },
          {
            title: "Risks",
            body: "Backpressure isn't done yet\nThe launch date is fixed",
          },
          {
            title: "Next steps",
            body: "Dry run by the 10th\nLoad test the week after",
          },
        ],
      },
    });
  }

  if (!has("Security policy 2026.pdf")) {
    n++;
    await saveFile(
      user,
      {
        name: "Security policy 2026.pdf",
        type: "application/pdf",
        bytes: await samplePdf(),
      },
      "org",
      undefined,
      { folder: "policies", note: "Uploaded" },
    );
  }
  return n;
}

async function samplePdf(): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle("Security policy 2026");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages: [string, string[]][] = [
    [
      "Security policy 2026",
      [
        "This policy applies to everyone at Acme and every system we run.",
        "",
        "1. Access",
        "Use single sign-on for every tool that supports it. Turn on two-factor",
        "authentication everywhere else. Access is reviewed every quarter.",
        "",
        "2. Devices",
        "Laptops must have disk encryption and automatic updates turned on.",
        "Report a lost device to IT within one hour.",
      ],
    ],
    [
      "Data handling",
      [
        "3. Customer data",
        "Customer data stays in approved systems. Never paste it into personal",
        "tools. Share it only with people who need it for their work.",
        "",
        "4. Secrets",
        "Store credentials in the secrets manager. Rotate staging credentials",
        "every 90 days and production credentials every 30 days.",
        "",
        "5. Incidents",
        "Report anything suspicious in #security right away.",
      ],
    ],
  ];
  for (const [title, lines] of pages) {
    const page = pdf.addPage([612, 792]);
    page.drawText(title, {
      x: 64,
      y: 700,
      size: 24,
      font: bold,
      color: rgb(0.09, 0.09, 0.11),
    });
    lines.forEach((l, i) =>
      page.drawText(l, {
        x: 64,
        y: 660 - i * 20,
        size: 12,
        font: /^\d\./.test(l) ? bold : font,
        color: rgb(0.25, 0.25, 0.28),
      }),
    );
    page.drawText("Acme · Internal", {
      x: 64,
      y: 48,
      size: 9,
      font,
      color: rgb(0.55, 0.55, 0.58),
    });
  }
  return pdf.save();
}
