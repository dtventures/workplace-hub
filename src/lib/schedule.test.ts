import { describe, expect, it } from "vitest";
import { describeSchedule, nextRun } from "./schedule";

describe("schedules", () => {
  it("describes schedules in plain words", () => {
    expect(describeSchedule({ freq: "weekdays", time: "09:00", tz: "UTC" })).toBe("Weekdays at 9:00 AM");
    expect(describeSchedule({ freq: "weekly", day: 5, time: "16:30", tz: "UTC" })).toBe("Every Friday at 4:30 PM");
    expect(describeSchedule({ freq: "monthly", day: 1, time: "08:00", tz: "UTC" })).toBe("Monthly on the 1st at 8:00 AM");
    expect(describeSchedule({ freq: "monthly", day: 22, time: "08:00", tz: "UTC" })).toBe("Monthly on the 22nd at 8:00 AM");
  });

  it("finds the next weekday run in the owner's time zone", () => {
    // Saturday 2026-12-05 12:00 UTC → Monday 2026-12-07 09:00 New York (14:00 UTC)
    const n = nextRun({ freq: "weekdays", time: "09:00", tz: "America/New_York" }, new Date("2026-12-05T12:00:00Z"));
    expect(n.toISOString()).toBe("2026-12-07T14:00:00.000Z");
  });

  it("handles weekly, monthly and later-the-same-day", () => {
    const from = new Date("2026-12-01T08:00:00Z"); // Tuesday
    expect(nextRun({ freq: "daily", time: "09:00", tz: "UTC" }, from).toISOString()).toBe("2026-12-01T09:00:00.000Z");
    expect(nextRun({ freq: "weekly", day: 5, time: "16:00", tz: "UTC" }, from).toISOString()).toBe("2026-12-04T16:00:00.000Z");
    expect(nextRun({ freq: "monthly", day: 1, time: "07:00", tz: "UTC" }, from).toISOString()).toBe("2027-01-01T07:00:00.000Z");
  });

  it("skips alternate weeks for biweekly", () => {
    const s = { freq: "biweekly" as const, day: 1, time: "10:00", tz: "UTC", anchor: "2026-12-07" };
    const first = nextRun(s, new Date("2026-12-01T00:00:00Z"));
    expect(first.toISOString()).toBe("2026-12-07T10:00:00.000Z");
    expect(nextRun(s, first).toISOString()).toBe("2026-12-21T10:00:00.000Z");
  });
});
