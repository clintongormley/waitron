import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import {
  formatBusinessDate,
  formatChangeoverMoment,
  formatDayAndMonth,
  formatDayLength,
} from "./date-format.js";
import { setLocale } from "./i18n.js";

// Node reads a changed TZ at once, so the zone is pinned for this file alone.
beforeAll(() => {
  vi.stubEnv("TZ", "America/New_York");
});
afterAll(() => {
  vi.unstubAllEnvs();
});
afterEach(() => {
  setLocale("es-ES");
});

it("runs with the timezone pinned to America/New_York (guards against a vacuous pass)", () => {
  expect(new Date("2026-01-15T05:30:00.000Z").getTimezoneOffset()).toBe(300);
});

it("formats a Spanish changeover in the venue's zone", () => {
  expect(formatChangeoverMoment("2026-10-21T01:00:00.000Z", "Europe/Madrid", "es-ES")).toBe(
    "mié 21 oct, 03:00",
  );
});

it("formats in the active locale when none is passed", () => {
  setLocale("en-GB");
  expect(formatChangeoverMoment("2026-10-21T01:00:00.000Z", "Europe/Madrid")).toBe(
    "Wed 21 Oct, 03:00",
  );
  expect(formatBusinessDate("2026-10-20")).toBe("Tue 20 Oct");
  expect(formatDayAndMonth("2026-10-20")).toBe("20 Oct");
});

it("formats a day's length in whole hours and minutes, leaving out a zero part", () => {
  expect(formatDayLength(1320)).toBe("22 h");
  expect(formatDayLength(1170)).toBe("19 h 30 min");
  expect(formatDayLength(2879)).toBe("47 h 59 min");
  expect(formatDayLength(1)).toBe("1 min");
  expect(formatDayLength(1380)).toBe("23 h");
  expect(formatDayLength(780)).toBe("13 h");
});
