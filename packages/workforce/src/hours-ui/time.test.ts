import { describe, expect, it } from "vitest";
import { formatScheduledShift } from "./time.js";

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
