import { describe, expect, it } from "vitest";
import { calendarCutAnchor } from "./calendar-cut.js";

describe("calendarCutAnchor", () => {
  const clock = {
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    cutoverChanges: [
      { effectiveBusinessDay: "2026-10-21", dayCutover: "03:00" },
      { effectiveBusinessDay: "2026-10-28", dayCutover: "05:00" },
    ],
  };
  it("is the start in force at the moment read", () => {
    expect(calendarCutAnchor(clock, new Date("2026-10-24T12:00:00Z"))).toBe("03:00");
    expect(calendarCutAnchor(clock, new Date("2026-11-02T12:00:00Z"))).toBe("05:00");
  });
  it("is the venue's first start when the current day cannot be read", () => {
    expect(
      calendarCutAnchor({ ...clock, timeZone: "Mars/Olympus" }, new Date("2026-10-24T12:00:00Z")),
    ).toBe("05:00");
  });
});
