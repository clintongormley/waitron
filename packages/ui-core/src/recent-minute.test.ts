import { expect, test } from "vitest";
import { formatRecentMinute } from "./recent-minute.js";

test("the restaurant time zone determines the day and time across midnight", () => {
  expect(
    formatRecentMinute("2026-01-01T04:59:00Z", "en-GB", {
      now: new Date("2026-01-01T05:01:00Z"),
      timeZone: "America/New_York",
    }),
  ).toBe("Yesterday 23:59");
});
