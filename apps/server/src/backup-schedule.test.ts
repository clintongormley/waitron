import { weeklyCloudDueMs } from "./backup-schedule-weekly.js";
import { describe, expect, it } from "vitest";
import {
  AUTO_MARGIN_MINUTES,
  MAX_SLEEP_MS,
  longestFireAheadMs,
  nextFireMs,
} from "./backup-schedule.js";
import type { BackupSchedule } from "./backup-config.js";

const MADRID = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };

// Mirrors the scheduler's `Intl` view so an assertion does not trust the implementation.
function localHour(ms: number, timeZone: string): { hour: number; minute: number; day: number } {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { hour: Number(p.hour), minute: Number(p.minute), day: Number(p.day) };
}

describe("nextFireMs", () => {
  it("interval mode fires now+ms", () => {
    const now = new Date("2026-09-09T10:00:00Z");
    expect(nextFireMs({ kind: "interval", ms: 3600000 }, MADRID, now, "n1")).toBe(
      now.getTime() + 3600000,
    );
  });

  it("daily fixed time picks the next local occurrence", () => {
    const now = new Date("2026-09-09T02:00:00Z"); // 04:00 Madrid (CEST, +2)
    const fire = new Date(
      nextFireMs(
        { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 0 } },
        MADRID,
        now,
        "n1",
      ),
    );
    expect(fire.toISOString()).toBe("2026-09-10T01:00:00.000Z"); // 03:00 Madrid next day
  });

  it("weekday subset skips to the next allowed local day", () => {
    const now = new Date("2026-09-09T00:00:00Z"); // Wed 02:00 Madrid
    const fireMs = nextFireMs(
      { kind: "wall-clock", days: [1, 5], at: { hour: 2, minute: 0 } },
      MADRID,
      now,
      "n1",
    );
    const local = localHour(fireMs, MADRID.timeZone);
    expect(local).toMatchObject({ hour: 2, minute: 0, day: 11 });
    expect(new Date(fireMs).toISOString()).toBe("2026-09-11T00:00:00.000Z");
  });

  it("auto resolves to dayCutover + margin, jittered and node-stable", () => {
    const now = new Date("2026-09-09T00:00:00Z");
    const a = nextFireMs({ kind: "wall-clock", days: "daily", at: "auto" }, MADRID, now, "node-A");
    const b = nextFireMs({ kind: "wall-clock", days: "daily", at: "auto" }, MADRID, now, "node-A");
    expect(a).toBe(b); // stable for the same seed
    const local = localHour(a, MADRID.timeZone);
    expect(local.hour).toBe(5);
    expect(local.minute).toBeGreaterThanOrEqual(30);
    expect(local.minute).toBeLessThanOrEqual(40);
    expect(AUTO_MARGIN_MINUTES).toBe(30);
  });

  it("a different node's auto jitter can differ but is itself stable", () => {
    const now = new Date("2026-09-09T00:00:00Z");
    const a = nextFireMs({ kind: "wall-clock", days: "daily", at: "auto" }, MADRID, now, "node-A");
    const c = nextFireMs({ kind: "wall-clock", days: "daily", at: "auto" }, MADRID, now, "node-C");
    const cAgain = nextFireMs(
      { kind: "wall-clock", days: "daily", at: "auto" },
      MADRID,
      now,
      "node-C",
    );
    expect(c).toBe(cAgain);
    expect(localHour(a, MADRID.timeZone).hour).toBe(5);
    expect(localHour(c, MADRID.timeZone).hour).toBe(5);
  });

  it("a fixed time > MAX_SLEEP away is still returned as one absolute future instant", () => {
    const now = new Date("2026-09-09T02:00:00Z");
    const fire = nextFireMs(
      { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 0 } },
      MADRID,
      now,
      "n1",
    );
    expect(fire).toBeGreaterThan(now.getTime());
    expect(fire - now.getTime()).toBeGreaterThan(MAX_SLEEP_MS); // ~23h away, one instant
  });

  it("never fires in the skipped hour of the Madrid spring-forward night", () => {
    // Europe/Madrid springs forward on 2026-03-29, so 02:00–02:59 local does not exist that night.
    const now = new Date("2026-03-28T23:00:00Z"); // before the transition
    const fire = nextFireMs(
      { kind: "wall-clock", days: "daily", at: { hour: 2, minute: 30 } },
      MADRID,
      now,
      "n1",
    );
    expect(new Date(fire).toISOString()).toBe("2026-03-29T01:30:00.000Z");
    const local = localHour(fire, MADRID.timeZone);
    expect(local).toMatchObject({ day: 29, hour: 3, minute: 30 });
  });

  it("a weekday schedule does not skip a week across the spring-forward night", () => {
    // Stepping by elapsed 24h from Saturday 23:30 lands on Monday 00:30 local, skipping the
    // spring-forward Sunday, and fires a week late.
    const now = new Date("2026-03-28T22:30:00Z"); // Sat 23:30 Madrid (CET, +1)
    const fire = nextFireMs(
      { kind: "wall-clock", days: [0], at: { hour: 3, minute: 30 } },
      MADRID,
      now,
      "n1",
    );
    expect(new Date(fire).toISOString()).toBe("2026-03-29T01:30:00.000Z");
    expect(localHour(fire, MADRID.timeZone)).toMatchObject({ day: 29, hour: 3, minute: 30 });
  });

  it("a non-DST night resolves 02:30 to exactly 02:30 local (the control direction)", () => {
    // The control for the spring-forward case: on an ordinary night 02:30 stays 02:30.
    const now = new Date("2026-06-01T00:00:00Z");
    const fire = nextFireMs(
      { kind: "wall-clock", days: "daily", at: { hour: 2, minute: 30 } },
      MADRID,
      now,
      "n1",
    );
    expect(new Date(fire).toISOString()).toBe("2026-06-01T00:30:00.000Z");
    expect(localHour(fire, MADRID.timeZone)).toMatchObject({ hour: 2, minute: 30 });
  });

  it("falls back to a day from now when no weekday is allowed", () => {
    const now = new Date("2026-09-09T10:00:00Z");
    expect(
      nextFireMs({ kind: "wall-clock", days: [], at: { hour: 3, minute: 0 } }, MADRID, now, "n1"),
    ).toBe(now.getTime() + 24 * 60 * 60 * 1000);
  });
});

describe("automatic backups use each candidate business-day boundary", () => {
  it.each([
    ["03:00", "2026-11-04T02:36:00.000Z"],
    ["07:00", "2026-11-04T06:36:00.000Z"],
  ])("uses tomorrow's %s start while today's start is unchanged", (dayCutover, expected) => {
    const clock = {
      ...MADRID,
      cutoverChanges: [{ effectiveBusinessDay: "2026-11-04", dayCutover }],
    };
    expect(
      new Date(
        nextFireMs(
          { kind: "wall-clock", days: "daily", at: "auto" },
          clock,
          new Date("2026-11-03T23:00:00Z"),
          "node-A",
        ),
      ).toISOString(),
    ).toBe(expected);
  });

  it.each([
    ["2026-03-29T00:00:00Z", "2026-03-29T02:06:00.000Z"],
    ["2026-10-25T00:00:00Z", "2026-10-25T02:06:00.000Z"],
  ])("adds elapsed margin after the DST boundary at %s", (now, expected) => {
    const clock = { timeZone: "Europe/Madrid", dayCutover: "02:30", cutoverChanges: [] };
    expect(
      new Date(
        nextFireMs(
          { kind: "wall-clock", days: "daily", at: "auto" },
          clock,
          new Date(now),
          "node-A",
        ),
      ).toISOString(),
    ).toBe(expected);
  });

  it("includes yesterday's late boundary and filters by its weekday", () => {
    const clock = { timeZone: "UTC", dayCutover: "23:50", cutoverChanges: [] };
    expect(
      new Date(
        nextFireMs(
          { kind: "wall-clock", days: [3], at: "auto" },
          clock,
          new Date("2026-11-05T00:05:00Z"),
          "node-A",
        ),
      ).toISOString(),
    ).toBe("2026-11-05T00:26:00.000Z");
    expect(
      new Date(
        nextFireMs(
          { kind: "wall-clock", days: [4], at: "auto" },
          clock,
          new Date("2026-11-05T00:05:00Z"),
          "node-A",
        ),
      ).toISOString(),
    ).toBe("2026-11-06T00:26:00.000Z");
  });

  it.each([
    ["the unchanged clock", null, "2026-10-20T05:45", "2026-10-21T03:33:00.000Z"],
    ["03:00 from Wed 21", "03:00", "2026-10-21T05:45", "2026-10-22T01:33:00.000Z"],
    ["21:00 from Wed 21", "21:00", "2026-10-21T05:45", "2026-10-21T19:33:00.000Z"],
  ])("follows %s when computed after the morning backup", (_, dayCutover, local, expected) => {
    const clock = {
      ...MADRID,
      cutoverChanges:
        dayCutover === null ? [] : [{ effectiveBusinessDay: "2026-10-21", dayCutover }],
    };
    expect(
      nextFireMs(
        { kind: "wall-clock", days: "daily", at: "auto" },
        clock,
        new Date(`${local}:00+02:00`),
        "seed",
      ),
    ).toBe(Date.parse(expected));
  });

  it("keeps explicit wall time and intervals independent of cutover changes", () => {
    const clock = {
      ...MADRID,
      cutoverChanges: [{ effectiveBusinessDay: "2026-11-04", dayCutover: "07:00" }],
    };
    const now = new Date("2026-11-03T23:00:00Z");
    expect(
      new Date(
        nextFireMs(
          { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 15 } },
          clock,
          now,
          "node-A",
        ),
      ).toISOString(),
    ).toBe("2026-11-04T02:15:00.000Z");
    expect(nextFireMs({ kind: "interval", ms: 1234 }, clock, now, "node-A")).toBe(
      now.getTime() + 1234,
    );
  });
});

describe("longestFireAheadMs", () => {
  const HOUR = 3600000;
  const DAY = 24 * HOUR;

  it("is one interval for an interval schedule", () => {
    expect(longestFireAheadMs({ kind: "interval", ms: 1234 })).toBe(1234);
  });

  it.each([
    ["daily", "daily", 49],
    ["Mondays", [1], 7 * 24 + 25],
    ["Mondays and Wednesdays", [3, 1], 5 * 24 + 25],
    ["no day", [], 49],
  ] as const)("allows the longest gap plus 25 hours on %s", (_, days, hours) => {
    const at = { hour: 3, minute: 0 };
    expect(
      longestFireAheadMs({ kind: "wall-clock", days: days === "daily" ? days : [...days], at }),
    ).toBe(hours * HOUR);
    expect(
      longestFireAheadMs({
        kind: "wall-clock",
        days: days === "daily" ? days : [...days],
        at: "auto",
      }),
    ).toBe(hours * HOUR);
  });

  // A later day start saved for tomorrow, across the night the clocks go back.
  const LATER_START = {
    timeZone: "Europe/Madrid",
    dayCutover: "00:00",
    cutoverChanges: [{ effectiveBusinessDay: "2026-10-25", dayCutover: "23:59" }],
  };

  it("needs more than the gap: a later day start puts a Sunday automatic fire over 8 days ahead", () => {
    const schedule: BackupSchedule = { kind: "wall-clock", days: [0], at: "auto" };
    const now = new Date("2026-10-17T22:45:00Z");
    const ahead = nextFireMs(schedule, LATER_START, now, "node-A") - now.getTime();
    expect(ahead).toBeGreaterThan(8 * DAY);
    expect(ahead).toBeLessThanOrEqual(longestFireAheadMs(schedule));
  });

  it("is never exceeded by nextFireMs across both changes of the clocks", () => {
    const schedules: BackupSchedule[] = [];
    for (const days of ["daily", [1], [6], [0], [1, 4], []] as const)
      for (const at of [
        { hour: 3, minute: 0 },
        { hour: 23, minute: 59 },
        { hour: 0, minute: 0 },
        "auto",
      ] as const)
        schedules.push({ kind: "wall-clock", days: days === "daily" ? days : [...days], at });
    const clocks = [
      { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
      LATER_START,
      {
        timeZone: "Europe/Madrid",
        dayCutover: "23:59",
        cutoverChanges: [{ effectiveBusinessDay: "2026-03-29", dayCutover: "00:00" }],
      },
      { timeZone: "Pacific/Kiritimati", dayCutover: "00:00", cutoverChanges: [] },
    ];
    // A fire is furthest ahead just after the one before it, so walk from fire to fire, and also
    // every 331 minutes.
    let worst = 0;
    for (const [from, to] of [
      ["2026-03-15T00:00:00Z", "2026-04-08T00:00:00Z"],
      ["2026-10-11T00:00:00Z", "2026-11-04T00:00:00Z"],
    ] as const)
      for (const schedule of schedules)
        for (const clock of clocks) {
          const aheadAt = (at: number) => nextFireMs(schedule, clock, new Date(at), "node-A") - at;
          for (let at = Date.parse(from); at < Date.parse(to); at += aheadAt(at) + 1)
            worst = Math.max(worst, aheadAt(at) - longestFireAheadMs(schedule));
          for (let at = Date.parse(from); at < Date.parse(to); at += 331 * 60000)
            worst = Math.max(worst, aheadAt(at) - longestFireAheadMs(schedule));
        }
    expect(worst).toBeLessThanOrEqual(0);
  });
});

describe("weekly Cloud deadline", () => {
  const daily: BackupSchedule = { kind: "wall-clock", days: "daily", at: { hour: 5, minute: 0 } };

  it("keeps the venue's Monday after restore and across both clock changes", () => {
    for (const seed of ["original", "restored"]) {
      expect(weeklyCloudDueMs(daily, MADRID, new Date("2026-03-23T04:10Z"), "venue", seed)).toBe(
        Date.parse("2026-03-30T03:00Z"),
      );
      expect(weeklyCloudDueMs(daily, MADRID, new Date("2026-10-19T03:10Z"), "venue", seed)).toBe(
        Date.parse("2026-10-26T04:00Z"),
      );
    }
  });

  it("leaves a missed Thursday due until a new success", () => {
    const due = weeklyCloudDueMs(daily, MADRID, new Date("2026-09-08T03:10Z"), "restaurant", "box");
    expect(due).toBe(Date.parse("2026-09-10T03:00Z"));
    expect(
      weeklyCloudDueMs(daily, MADRID, new Date("2026-09-12T03:10Z"), "restaurant", "box"),
    ).toBe(Date.parse("2026-09-17T03:00Z"));
  });

  it("admits the first interval pass from local midnight, only once that day", () => {
    const hourly: BackupSchedule = { kind: "interval", ms: 3600000 };
    expect(weeklyCloudDueMs(hourly, MADRID, new Date("2026-09-06T21:40Z"), "venue", "box")).toBe(
      Date.parse("2026-09-06T22:00Z"),
    );
    expect(weeklyCloudDueMs(hourly, MADRID, new Date("2026-09-06T22:40Z"), "venue", "box")).toBe(
      Date.parse("2026-09-13T22:00Z"),
    );
  });
});
