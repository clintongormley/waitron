import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  shiftWorkLines,
  formatScheduledShift,
  hasFutureSwapShifts,
  rotaRangeLabel,
} from "./time.js";

it("counts setup across the missing hour on a spring night", () => {
  const shift = {
    startsAt: "2026-03-29T00:30:00Z",
    startsOffsetMinutes: 60,
    endsAt: "2026-03-29T03:00:00Z",
    endsOffsetMinutes: 120,
    setupMinutes: 60,
    setupNote: "Set tables",
  };
  expect(shiftWorkLines(shift, "en", "Europe/Madrid")).toEqual([
    "Setup time 01:30–03:30 · Set tables",
  ]);
});

describe("formatScheduledShift", () => {
  it.each([
    ["en-GB", "Mon 7 Dec"],
    ["es-ES", "lun 7 dic"],
  ])("formats the weekday and each saved wall-clock offset in %s", (locale, date) => {
    expect(
      formatScheduledShift(
        {
          startsAt: "2026-12-07T21:00:00Z",
          startsOffsetMinutes: 60,
          endsAt: "2026-12-08T00:00:00Z",
          endsOffsetMinutes: 120,
        },
        locale,
      ),
    ).toEqual({ date, timeRange: "22:00–02:00 (+1)" });
  });
});

describe("rotaRangeLabel", () => {
  const shift = {
    startsAt: "2026-12-07T16:00:00Z",
    startsOffsetMinutes: 60,
    endsAt: "2026-12-08T00:30:00Z",
    endsOffsetMinutes: 60,
  };

  it("shows each end at its own saved offset, marking an end on a later day", () => {
    expect(rotaRangeLabel(shift, "2026-12-07")).toBe("17:00–01:30 (+1)");
  });

  it("marks the start too when it falls on another day than the one asked about", () => {
    expect(rotaRangeLabel(shift, "2026-12-06")).toBe("17:00 (+1)–01:30 (+2)");
  });
});

it("offers a swap only while each shift it names still lies ahead", () => {
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));
  const offsets = { startsOffsetMinutes: 60, endsOffsetMinutes: 60 };
  const now = { startsAt: "2026-12-08T12:00:00Z", endsAt: "2026-12-09T00:00:00Z", ...offsets };
  const next = { ...now, startsAt: "2026-12-08T12:00:01Z" };
  const open = (fromShift: typeof now | null, toShiftId: string | null, toShift = now) =>
    hasFutureSwapShifts({ fromShift, toShiftId, toShift });
  expect([open(next, null), open(now, null), open(null, null)]).toEqual([true, false, false]);
  expect([open(next, "other", next), open(next, "other", now)]).toEqual([true, false]);
});
