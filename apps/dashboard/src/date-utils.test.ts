import { expect, it } from "vitest";
import { formatRecentMinute, instantAt, lastEndedQuarter, wallClock } from "./date-utils.js";
import { currentLocale, setLocale } from "./i18n/t.js";

// Runs in the Node project (vitest.config.ts), whose worker has TZ=America/New_York.
it("runs with the timezone pinned to America/New_York (guards against a vacuous pass)", () => {
  expect(new Date("2026-01-15T05:30:00.000Z").getTimezoneOffset()).toBe(300);
});

it("renders the local wall-clock minute, not the UTC one the ISO carries", () => {
  // 05:30 UTC is 00:30 the same morning in New York (EST, UTC-5).
  expect(formatRecentMinute("2026-01-15T05:30:00.000Z", new Date("2026-01-15T18:00:00Z"))).toMatch(
    /00:30$/,
  );
});

it("rolls the date back when the local zone is behind midnight UTC", () => {
  const previous = currentLocale();
  setLocale("en-GB");
  try {
    expect(formatRecentMinute("2026-01-15T02:00:00.000Z", new Date("2026-01-15T18:00:00Z"))).toBe(
      "Yesterday 21:00",
    );
  } finally {
    setLocale(previous);
  }
});

it("does not merely echo the UTC slice of the ISO string", () => {
  const iso = "2026-01-15T05:30:00.000Z";
  const utcSlice = `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
  expect(formatRecentMinute(iso)).not.toBe(utcSlice);
});

it("names the quarter that ended most recently on the local calendar", () => {
  expect(lastEndedQuarter(new Date("2026-10-03T10:00:00Z"))).toEqual({ year: 2026, quarter: 3 });
  expect(lastEndedQuarter(new Date("2026-02-10T10:00:00Z"))).toEqual({ year: 2025, quarter: 4 });
});

// Each instant is already the next quarter in UTC and still the previous day in New York.
it.each([
  ["2026-10-01T02:00:00Z", { year: 2026, quarter: 2 }],
  ["2026-01-01T02:00:00Z", { year: 2025, quarter: 3 }],
])("reads the local month and year, not the UTC ones, at %s", (instant, expected) => {
  expect(lastEndedQuarter(new Date(instant))).toEqual(expected);
});

// Each offset differs from New York's, so a version reading local time gives another answer.
it.each([
  ["2027-01-04T07:00:00Z", 120, { date: "2027-01-04", time: "09:00" }],
  ["2027-01-04T23:30:00Z", 120, { date: "2027-01-05", time: "01:30" }],
  ["2026-10-22T23:30:00.000Z", 120, { date: "2026-10-23", time: "01:30" }],
  ["2027-01-04T02:00:00Z", -300, { date: "2027-01-03", time: "21:00" }],
])("reads the wall clock of %s at offset %i, not the local one", (instant, offset, expected) => {
  expect(wallClock(instant, offset)).toEqual(expected);
});

it.each([
  ["2027-01-04", "00:30", 120, "2027-01-03T22:30:00Z"],
  ["2027-01-03", "21:00", -300, "2027-01-04T02:00:00Z"],
  ["2027-01-04", "09:00", 0, "2027-01-04T09:00:00Z"],
])(
  "finds the instant when the wall clock reads %s %s at offset %i",
  (day, time, offset, expected) => {
    expect(instantAt(day, time, offset)).toBe(expected);
  },
);

it.each([
  ["en-GB", "Today 13:09"],
  ["es-ES", "Hoy 13:09"],
])("uses the session locale %s and browser time for the dashboard label", (locale, expected) => {
  const previous = currentLocale();
  setLocale(locale);
  try {
    expect(formatRecentMinute("2026-11-03T18:09:00Z", new Date("2026-11-03T20:00:00Z"))).toBe(
      expected,
    );
  } finally {
    setLocale(previous);
  }
});
