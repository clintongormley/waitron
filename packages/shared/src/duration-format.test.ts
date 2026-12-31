import { describe, expect, it } from "vitest";
import { formatDayLength, formatDuration, formatElapsedAgo } from "./index.js";

const S = 1_000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;

describe("formatDuration", () => {
  it("writes the two largest non-zero whole units, whichever way the number points", () => {
    expect(formatDuration(2 * D + 3 * H + 4 * M, "en")).toBe("2 days and 3 hours");
    expect(formatDuration(-(2 * D + 3 * H), "en")).toBe("2 days and 3 hours");
    expect(formatDuration(D + 5 * M, "en")).toBe("1 day and 5 minutes");
    expect(formatDuration(D + 59 * S, "en")).toBe("1 day and 59 seconds");
    expect(formatDuration(H, "en")).toBe("1 hour");
    expect(formatDuration(2 * M + 30 * S + 400, "en")).toBe("2 minutes and 30 seconds");
    expect(formatDuration(400 * D, "en")).toBe("400 days");
  });

  it("writes one second and over in whole seconds, and less as tenths", () => {
    expect(formatDuration(1_000, "en")).toBe("1 second");
    expect(formatDuration(1_999, "en")).toBe("1 second");
    expect(formatDuration(999, "en")).toBe("0.9 seconds");
    expect(formatDuration(-400, "en")).toBe("0.4 seconds");
    expect(formatDuration(0, "en")).toBe("0 seconds");
  });

  it("writes the units in the reader's language, from the runtime's own locale data", () => {
    const spanish = formatDuration(2 * D + 3 * H, "es");
    expect(spanish).toMatch(/^2 \S+ \S+ 3 \S+$/);
    expect(spanish).not.toMatch(/day|hour|and/);
    expect(formatDuration(400, "es")).toMatch(/^0,4 \S+$/);
  });

  it("can write an exact zero in minutes while keeping elapsed seconds", () => {
    expect(formatDuration(0, "en", "minute")).toBe("0 minutes");
    expect(formatDuration(S, "en", "minute")).toBe("1 second");
  });

  it("writes a dash for anything that is not a number of milliseconds", () => {
    for (const value of ["1000", null, undefined, NaN, Infinity, -Infinity, {}]) {
      expect(formatDuration(value, "en")).toBe("—");
    }
  });
});

it.each([
  ["en-GB", 59_999, "0 min ago"],
  ["en-GB", 330_000, "5 min ago"],
  ["en-GB", 7_200_000, "2 h ago"],
  ["en-GB", 3 * D + 5 * H, "3 days ago"],
  ["es-ES", D, new Intl.RelativeTimeFormat("es-ES").format(-1, "day")],
  ["en-GB", 3_599_999, "59 min ago"],
  ["en-GB", 3_600_000, "1 h ago"],
  ["en-GB", 4_500_000, "1 h 15 min ago"],
  ["es-ES", 4_500_000, "hace 1 h 15 min"],
  ["es", 60_000, "hace 1 min"],
  ["ca-ES-valencia", 4_500_000, "fa 1 h 15 min"],
  ["en-GB", 86_399_999, "23 h 59 min ago"],
  ["en-GB", 86_400_000, "1 day ago"],
  ["es-ES", 3 * 86_400_000 + 3_600_000, new Intl.RelativeTimeFormat("es-ES").format(-3, "day")],
  ["en-GB", -1, "0 min ago"],
])("formats an age of %s %d ms as %s", (locale, ms, label) => {
  expect(formatElapsedAgo(100_000, 100_000 + ms, locale)).toBe(label);
});

describe("formatDayLength", () => {
  it("writes no time as 0 min", () => {
    expect(formatDayLength(0)).toBe("0 min");
  });

  it("puts a minus sign before a negative length", () => {
    expect(formatDayLength(-65)).toBe("−1 h 5 min");
    expect(formatDayLength(-45)).toBe("−45 min");
    expect(formatDayLength(-120)).toBe("−2 h");
  });
});

it("groups annual hours in the reader's locale only when supplied", () => {
  expect(formatDayLength(109_577)).toBe("1826 h 17 min");
  expect(formatDayLength(109_577, "en")).toBe("1,826 h 17 min");
  expect(formatDayLength(109_577, "es")).toBe("1826 h 17 min");
  expect(formatDayLength(109_577, "ca")).toBe("1.826 h 17 min");
  expect(formatDayLength(-109_577, "en")).toBe("−1,826 h 17 min");
});
