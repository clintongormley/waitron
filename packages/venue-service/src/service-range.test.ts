import { describe, expect, it } from "vitest";
import {
  clockAt,
  minuteOfServiceDay,
  rangeInForce,
  rangeSpan,
  rangeSpanInDay,
} from "./service-range.js";

const P = "lunch";
const Q = "afternoon";
const lunch = { periodId: P, startsAt: "12:00", endsAt: "14:00" };
const afternoon = { periodId: Q, startsAt: "14:00", endsAt: "03:00" };

describe("service range coordinates", () => {
  it("wraps minutes on either side of midnight", () => {
    expect(clockAt(-31, "00:15")).toBe("23:44");
    expect(clockAt(1445, "23:58")).toBe("00:03");
  });

  it.each([
    ["06:00", "06:00", 0],
    ["05:45", "06:00", 1425],
    ["02:30", "06:00", 1230],
    ["00:00", "00:00", 0],
  ])("counts %s from changeover %s", (time, cutover, want) => {
    expect(minuteOfServiceDay(time, cutover)).toBe(want);
  });

  it("reads an end at the changeover as the end of the day", () => {
    expect(rangeSpan({ startsAt: "21:00", endsAt: "03:00" }, "06:00")).toEqual({
      start: 900,
      end: 1260,
    });
    expect(rangeSpan({ startsAt: "06:00", endsAt: "06:00" }, "06:00")).toEqual({
      start: 0,
      end: 1440,
    });
  });

  it.each([
    ["11:59", null],
    ["12:00", P],
    ["13:59", P],
    ["14:00", Q],
    ["02:30", Q],
    ["03:00", null],
  ])("picks the range at %s, end exclusive", (time, want) => {
    expect(
      rangeInForce([lunch, afternoon], minuteOfServiceDay(time, "06:00"), "06:00")?.periodId ??
        null,
    ).toBe(want);
  });

  it("keeps an end at the cutover in force while a skipped hour keeps today running", () => {
    const day = { dayCutover: "02:30", endMinute: 1440 };
    const range = { periodId: Q, startsAt: "23:00", endsAt: "02:30" };
    expect(rangeInForce([range], 1455, day.dayCutover, day)).toEqual(range);
  });

  it("limits an overnight range to an earlier changeover", () => {
    const day = { dayCutover: "05:00", endMinute: 1320 };
    const range = { startsAt: "23:00", endsAt: "03:30" };
    expect(rangeSpanInDay(range, day)).toEqual({ start: 1080, end: 1320 });
  });
});
