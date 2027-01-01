import { describe, expect, it } from "vitest";
import {
  arrivalTimes,
  keptFrom,
  keptUntil,
  profileAt,
  sittingAt,
  type Kept,
  type PaintedDay,
} from "./arrival-times.js";
import type { BookingBlock } from "./paint.js";
import { STANDARD_PROFILE, type BookingProfile } from "./profile.js";

function profile(id: string, arrivals: BookingProfile["arrivals"]): BookingProfile {
  return { ...STANDARD_PROFILE, id, departmentId: "restaurant", colour: "blue", arrivals };
}
const any = (id: string, everyMinutes: 15 | 30 | 60, keptMinutes: number) =>
  profile(id, { kind: "any", everyMinutes, keptMinutes, guestsPerTime: null });
const profiles = new Map(
  [
    any("quiet", 30, 120),
    any("hourly", 60, 90),
    // Stored by the clock, so the sitting after midnight comes first.
    profile("busy", { kind: "sittings", times: ["00:30", "13:00", "15:00", "20:30", "22:30"] }),
  ].map((entry) => [entry.id, entry]),
);

/** Blocks written "quiet 13:00-15:00", on a day that starts at 05:00 unless `over` says so. */
function painted(blocks: string[], over: Partial<PaintedDay> = {}): PaintedDay {
  return {
    blocks: blocks.map((block): BookingBlock => {
      const [profileId, hours] = block.split(" ") as [string, string];
      const [startsAt, endsAt] = hours.split("-") as [string, string];
      return { profileId, startsAt, endsAt };
    }),
    profiles,
    dayCutover: "05:00",
    endMinute: 1440,
    ...over,
  };
}
const open = (...hours: string[]) =>
  hours.map((range) => {
    const [startsAt, endsAt] = range.split("-") as [string, string];
    return { periodId: range, startsAt, endsAt };
  });
const allDay = open("05:00-05:00");
const times = (day: PaintedDay, ranges = allDay) =>
  arrivalTimes(day, ranges).map(({ time }) => time);

describe("profileAt", () => {
  const day = painted(["quiet 13:00-15:00", "hourly 15:00-16:00"]);

  it.each([
    ["12:59", undefined],
    ["13:00", "quiet"],
    ["14:07", "quiet"],
    ["15:00", "hourly"],
    ["16:00", "hourly"],
    ["16:01", undefined],
  ])("rules %s by %s", (time, id) => {
    expect(profileAt(day, time)?.id).toBe(id);
  });
});

describe("arrivalTimes", () => {
  it("repeats from the block's own start until its end, each time with its profile", () => {
    expect(arrivalTimes(painted(["quiet 13:15-14:30"]), allDay)).toEqual(
      ["13:15", "13:45", "14:15"].map((time) => ({ time, profile: profiles.get("quiet") })),
    );
  });

  it("gives the minute where two blocks touch once, to the later one", () => {
    const day = painted(["quiet 13:00-14:00", "hourly 14:00-15:00"]);
    expect(arrivalTimes(day, allDay).map((at) => `${at.time} ${at.profile.id}`)).toEqual([
      "13:00 quiet",
      "13:30 quiet",
      "14:00 hourly",
      "15:00 hourly",
    ]);
  });

  it("offers only the sittings inside the block, those after midnight last", () => {
    expect(times(painted(["busy 15:00-20:30"]))).toEqual(["15:00", "20:30"]);
    expect(times(painted(["busy 22:00-01:00"]))).toEqual(["22:30", "00:30"]);
  });

  it("offers a time from the moment the department opens, and not the moment it closes", () => {
    const day = painted(["quiet 12:30-14:00"]);
    expect(times(day, open("13:00-14:00"))).toEqual(["13:00", "13:30"]);
    expect(times(day, open("13:00-14:00", "14:00-16:00"))).toEqual(["13:00", "13:30", "14:00"]);
  });

  it("leaves the start of the next business day to that day", () => {
    expect(times(painted(["hourly 03:00-05:00"]))).toEqual(["03:00", "04:00"]);
  });
});

describe("keptFrom", () => {
  it("is null where nothing is painted", () => {
    expect(keptFrom(painted(["quiet 13:00-15:00"]), "18:00")).toBeNull();
  });

  it("is the profile's length at any minute of a day without sittings", () => {
    expect(keptFrom(painted(["hourly 13:00-15:00"]), "14:07")).toEqual({
      kind: "minutes",
      minutes: 90,
    });
  });

  it.each([
    ["of the same hours", ["busy 13:00-15:30"], "13:00", "15:00"],
    ["from between two", ["busy 20:00-23:00"], "20:40", "22:30"],
    [
      "of later hours, past hours without sittings",
      ["busy 13:00-14:00", "quiet 17:00-18:00", "busy 20:00-21:00"],
      "13:00",
      "20:30",
    ],
  ])("is until the next sitting, %s", (_, blocks, from, time) => {
    expect(keptFrom(painted(blocks), from)).toEqual({ kind: "nextSitting", time });
  });

  it.each([
    [
      "that do not touch these",
      ["busy 13:00-14:00", "quiet 14:00-16:00", "hourly 16:00-17:00", "quiet 19:00-21:00"],
    ],
    [
      "past a sitting on the minute that other hours rule",
      ["busy 13:00-15:00", "quiet 15:00-16:00", "quiet 19:00-21:00"],
    ],
  ])("is open ended until the next hours when no sitting follows, %s", (_, blocks) => {
    expect(keptFrom(painted(blocks), "13:00")).toEqual({ kind: "nextHours", time: "19:00" });
  });

  it("is the end of the business day after the last sitting and the last hours", () => {
    const day = painted(["quiet 13:00-15:00", "busy 20:00-23:00", "quiet 23:00-23:30"]);
    expect(keptFrom(day, "22:30")).toEqual({ kind: "dayEnd" });
  });
});

describe("sittingAt", () => {
  it.each([
    ["the sitting itself", ["busy 20:00-23:00"], "20:30", "20:30"],
    ["the one before it, between two", ["busy 20:00-23:00"], "22:29", "20:30"],
    ["the last one, from then on", ["busy 20:00-23:00"], "23:45", "22:30"],
    ["the one after midnight", ["busy 20:00-01:00"], "00:45", "00:30"],
    [
      "the one of the earlier hours, in the gap",
      ["busy 13:00-14:00", "busy 20:00-21:00"],
      "18:00",
      "13:00",
    ],
    ["none before the first", ["busy 20:00-23:00"], "20:29", null],
    ["none where no hours have sittings", ["quiet 20:00-23:00"], "20:30", null],
    ["none in hours without sittings", ["busy 13:00-14:00", "quiet 20:00-23:00"], "21:00", null],
    ["none where a sitting is not in the hours", ["busy 21:00-22:00"], "21:30", null],
  ])("is %s", (_, blocks, time, sitting) => {
    expect(sittingAt(painted(blocks), time, "05:00")).toBe(sitting);
  });

  it.each([
    ["20:30", "20:30"],
    ["20:31", null],
    ["18:00", null],
  ])("outside every service, at %s, is only a sitting at that very time", (time, sitting) => {
    const day = painted(["busy 13:00-14:00", "busy 20:00-21:00"]);
    expect(sittingAt(day, time, null)).toBe(sitting);
  });
});

describe("keptUntil", () => {
  const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
  const twoHours: Kept = { kind: "minutes", minutes: 120 };
  const sitting = (time: string): Kept => ({ kind: "nextSitting", time });

  it.each<[string, Kept, string, string, string, boolean]>([
    // Clocks go forward at 01:00Z on 28 March and back at 01:00Z on 31 October.
    ["real minutes in spring", twoHours, "2027-03-27", "03-28T00:30Z", "03-28T02:30Z", false],
    ["real minutes in autumn", twoHours, "2027-10-30", "10-30T23:30Z", "10-31T01:30Z", false],
    [
      "a sitting after midnight",
      sitting("00:30"),
      "2027-03-27",
      "03-27T21:30Z",
      "03-27T23:30Z",
      false,
    ],
    [
      "a sitting after the spring change",
      sitting("03:30"),
      "2027-03-27",
      "03-27T21:30Z",
      "03-28T01:30Z",
      false,
    ],
    [
      "the first of a repeated sitting",
      sitting("02:30"),
      "2027-10-30",
      "10-30T20:30Z",
      "10-31T00:30Z",
      false,
    ],
    [
      "the next hours",
      { kind: "nextHours", time: "19:00" },
      "2027-10-30",
      "10-30T11:00Z",
      "10-30T17:00Z",
      true,
    ],
    ["the end of the day", { kind: "dayEnd" }, "2027-10-30", "10-30T20:30Z", "10-31T04:00Z", true],
  ])("is %s", (_, kept, businessDay, arrival, until, openEnded) => {
    expect(keptUntil(kept, new Date(`2027-${arrival}`), businessDay, clock)).toEqual({
      until: new Date(`2027-${until}`),
      openEnded,
    });
  });
});

describe("hours painted under another start of the day", () => {
  it("stop at the day's end when they would wrap past it", () => {
    const day = painted(["hourly 05:00-07:00"], { dayCutover: "06:00" });
    expect(times(day, open("06:00-06:00"))).toEqual(["05:00"]);
    expect(profileAt(day, "06:30")).toBeNull();
  });

  it("stop where a shorter day ends", () => {
    const day = painted(["busy 20:00-22:00", "hourly 23:00-01:00", "quiet 01:30-02:00"], {
      endMinute: 1140,
    });
    expect(times(day)).toEqual(["20:30", "23:00"]);
    expect(profileAt(day, "01:30")).toBeNull();
    const last = painted(["busy 20:00-22:00", "quiet 01:30-02:00"], { endMinute: 1140 });
    expect(keptFrom(last, "20:30")).toEqual({ kind: "dayEnd" });
  });
});
