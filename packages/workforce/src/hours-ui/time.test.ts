import { describe, expect, it } from "vitest";
import { formatScheduledShift, rotaRangeLabel } from "./time.js";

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
