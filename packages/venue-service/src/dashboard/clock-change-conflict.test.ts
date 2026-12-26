import type { BusinessDayClockConflict } from "@waitron/module";
import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { clockChangeConflictText } from "./clock-change-conflict.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

beforeEach(() => setLocale("en-GB"));
afterEach(() => setLocale("en-GB"));

const conflict = (
  reason: string,
  range: Partial<BusinessDayClockConflict> = { periodName: "Dinner" },
  timeZone = "Europe/Madrid",
) => ({
  code: "hours.clock_change_conflict",
  params: {
    dayCutover: "03:00",
    startsAt: "2026-10-21T01:00:00.000Z",
    timeZone,
    conflicts: [
      {
        departmentId: "d1",
        departmentName: "Restaurant",
        weekday: 5,
        startsAt: "21:00",
        endsAt: "02:45",
        ...range,
        rangeIndex: 0,
        reason,
      },
    ],
    conflictCount: 1,
    unlistedCount: 0,
  },
});

it("names the clashing range, the new start, when it takes effect and why", () => {
  expect(clockChangeConflictText(conflict("transition_strip"))).toBe(
    "Restaurant · Friday · Dinner · 21:00–02:45 clashes with the new business-day start from Wed 21 Oct, 03:00: Hours overlap the changed start.",
  );
});

it("names the conflict without a range when the end time is missing", () => {
  expect(
    clockChangeConflictText(conflict("range", { periodName: "Dinner", endsAt: undefined })),
  ).toBe(
    "Restaurant · Friday · Dinner clashes with the new business-day start from Wed 21 Oct, 03:00: Crosses the new start.",
  );
});

it.each(["gl-ES", "eu-ES"] as const)("uses a lowercase weekday inside a %s conflict", (locale) => {
  setLocale(locale);
  const friday = VENUE_SERVICE_STRINGS[locale]["hours.day.5"]?.toLowerCase();
  expect(clockChangeConflictText(conflict("range"))).toContain(`Restaurant · ${friday} · Dinner`);
});

it("says it in Spanish", () => {
  setLocale("es-ES");
  expect(clockChangeConflictText(conflict("transition_strip"))).toBe(
    "Restaurant · viernes · Dinner · 21:00–02:45 choca con el nuevo inicio del día de trabajo desde mié 21 oct, 03:00: El horario coincide con el cambio de inicio.",
  );
});

it.each([
  ["range", "Crosses the new start"],
  ["overlap", "Invalid or overlapping range"],
  ["endpoint_day", "Moves to another day"],
  ["all_day", "All-day range needs new hours"],
])("words the %s reason", (reason, label) => {
  expect(clockChangeConflictText(conflict(reason))).toBe(
    `Restaurant · Friday · Dinner · 21:00–02:45 clashes with the new business-day start from Wed 21 Oct, 03:00: ${label}.`,
  );
});

it("has no last-orders reason to word", () => {
  expect(Object.keys(VENUE_SERVICE_STRINGS.en)).not.toContain("hours.conflict.sending_cutoff");
  expect(Object.keys(VENUE_SERVICE_STRINGS.es)).not.toContain("hours.conflict.sending_cutoff");
});

it("identifies zone and department hours without a period", () => {
  expect(
    clockChangeConflictText(
      conflict("range", { zoneName: "Terrace", departmentName: "Bar", weekday: 0 }),
    ),
  ).toContain("Bar · Terrace · Sunday · 21:00–02:45 clashes");
  expect(clockChangeConflictText(conflict("range", { departmentName: "Bar" }))).toMatch(
    /^Bar · Friday · 21:00–02:45 clashes/,
  );
});

it("names the special day and date instead of the weekly hours", () => {
  expect(
    clockChangeConflictText(
      conflict("range", { specialDayName: "Festival", date: "2026-10-24", periodName: "Dinner" }),
    ),
  ).toContain("Festival · Restaurant · 24 Oct · Dinner · 21:00–02:45 clashes");
});

it("names the season when the weekday's hours belong to one", () => {
  expect(
    clockChangeConflictText(conflict("range", { seasonName: "Winter", periodName: "Dinner" })),
  ).toContain("Winter · Restaurant · Friday · Dinner · 21:00–02:45 clashes");
});

it("reads the moment in the time zone the refusal carries", () => {
  expect(
    clockChangeConflictText(conflict("range", { periodName: "Dinner" }, "Europe/London")),
  ).toContain("from Wed 21 Oct, 02:00:");
});

it("words no other refusal", () => {
  expect(clockChangeConflictText({ code: "hours.clock_changed" })).toBeUndefined();
});
