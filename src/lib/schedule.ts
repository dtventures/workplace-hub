/**
 * Human schedules ("weekdays at 9:00", "every other Monday") and the next time they fire,
 * computed in the owner's time zone. Pure so it can be unit-tested.
 */
export type Frequency = "daily" | "weekdays" | "weekly" | "biweekly" | "monthly";

export interface Schedule {
  freq: Frequency;
  /** "HH:MM", 24h, in `tz`. */
  time: string;
  /** 0 (Sun) to 6 for weekly/biweekly; 1 to 28 for monthly. */
  day?: number;
  tz: string;
  /** Biweekly anchor: ISO date of a week it runs. */
  anchor?: string;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function fmtTime(t: string) {
  const [h, m] = t.split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${ap}`;
}

const ordinal = (n: number) => `${n}${[, "st", "nd", "rd"][(n % 100 >> 3) ^ 1 && n % 10] || "th"}`;

export function describeSchedule(s: Schedule): string {
  const at = fmtTime(s.time);
  switch (s.freq) {
    case "daily":
      return `Every day at ${at}`;
    case "weekdays":
      return `Weekdays at ${at}`;
    case "weekly":
      return `Every ${DAYS[s.day ?? 1]} at ${at}`;
    case "biweekly":
      return `Every other ${DAYS[s.day ?? 1]} at ${at}`;
    case "monthly":
      return `Monthly on the ${ordinal(s.day ?? 1)} at ${at}`;
  }
}

/** Offset of `tz` from UTC at a given instant, in minutes. */
function tzOffset(at: Date, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}

/** The UTC instant for a wall-clock time in `tz`. */
function zoned(y: number, mo: number, d: number, h: number, mi: number, tz: string): Date {
  const guess = new Date(Date.UTC(y, mo, d, h, mi));
  const first = new Date(guess.getTime() - tzOffset(guess, tz) * 60000);
  return new Date(guess.getTime() - tzOffset(first, tz) * 60000);
}

/** Wall-clock date parts of an instant in `tz`. */
function localParts(at: Date, tz: string) {
  const local = new Date(at.getTime() + tzOffset(at, tz) * 60000);
  return { y: local.getUTCFullYear(), mo: local.getUTCMonth(), d: local.getUTCDate() };
}

export function nextRun(s: Schedule, after: Date = new Date()): Date {
  const [h, mi] = s.time.split(":").map(Number);
  const { y, mo, d } = localParts(after, s.tz);
  for (let i = 0; i < 70; i++) {
    const dayUtc = new Date(Date.UTC(y, mo, d + i));
    const dow = dayUtc.getUTCDay();
    const dom = dayUtc.getUTCDate();
    let ok = false;
    if (s.freq === "daily") ok = true;
    else if (s.freq === "weekdays") ok = dow >= 1 && dow <= 5;
    else if (s.freq === "weekly") ok = dow === (s.day ?? 1);
    else if (s.freq === "biweekly") {
      const anchor = s.anchor ? new Date(s.anchor + "T00:00:00Z") : new Date(Date.UTC(2026, 0, 5));
      const weeks = Math.floor((dayUtc.getTime() - anchor.getTime()) / (7 * 86400000));
      ok = dow === (s.day ?? 1) && ((weeks % 2) + 2) % 2 === 0;
    } else if (s.freq === "monthly") ok = dom === Math.min(s.day ?? 1, 28);
    if (!ok) continue;
    const at = zoned(dayUtc.getUTCFullYear(), dayUtc.getUTCMonth(), dayUtc.getUTCDate(), h, mi, s.tz);
    if (at.getTime() > after.getTime()) return at;
  }
  throw new Error("No upcoming run found for schedule");
}
