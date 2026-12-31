import type { RuleFigures } from "@waitron/country";
import { describe, expect, it } from "vitest";
import { parseRuleDifferences, parseRuleFigures } from "./work-rules.js";

const figures: RuleFigures = {
  maxDayMinutes: 540,
  maxWeekMinutes: 2400,
  maxExtraWeekMinutes: 120,
  fullTimeYearMinutes: 105_600,
  minRestMinutes: 720,
  daysOff: "day_and_half",
  maxDaysInRow: 6,
  maxStretchMinutes: 300,
  split: {
    allowed: true,
    minPartMinutes: 120,
    maxPartMinutes: 360,
    minGapMinutes: 60,
    maxGapMinutes: 240,
  },
  night: { startMinute: 1320, endMinute: 360, extraBasisPoints: 2500, warn: false },
  holidayExtraBasisPoints: 7500,
  noticeDays: 5,
  extraHours: { kind: "time_off", backMinutesPerHour: 60, months: 4 },
  makeUpMonths: 12,
  yearToleranceBasisPoints: 1000,
  allowanceEnabled: null,
  maxPaidYearMinutes: 4800,
  maxAdditionalYearBasisPoints: 3000,
  holidayDays: 30,
  publicHolidaysUseLeave: true,
};

const parsers = [
  ["figures", parseRuleFigures],
  ["differences", parseRuleDifferences],
] as const;

/** `figures` with the value at a dotted path replaced, or left out when it is undefined. */
function changed(path: string, value: unknown): Record<string, unknown> {
  const copy = structuredClone(figures) as unknown as Record<string, unknown>;
  const [outer, inner] = path.split(".") as [string, string?];
  const holder = inner === undefined ? copy : (copy[outer] as Record<string, unknown>);
  if (value === undefined) delete holder[inner ?? outer];
  else holder[inner ?? outer] = value;
  return copy;
}

const refusal = (field: string) =>
  expect.objectContaining({ code: "work_rules.invalid", params: { field } });

const mayBeOff = [
  "maxDayMinutes",
  "maxWeekMinutes",
  "maxExtraWeekMinutes",
  "fullTimeYearMinutes",
  "minRestMinutes",
  "maxDaysInRow",
  "maxStretchMinutes",
  "split.minPartMinutes",
  "split.maxPartMinutes",
  "split.minGapMinutes",
  "split.maxGapMinutes",
  "night.extraBasisPoints",
  "holidayExtraBasisPoints",
  "makeUpMonths",
  "yearToleranceBasisPoints",
  "maxPaidYearMinutes",
  "maxAdditionalYearBasisPoints",
];
const neverOff = ["night.startMinute", "night.endMinute", "extraHours.months", "holidayDays"];

describe.each(parsers)("a rule profile's %s", (whole, parse) => {
  it("keeps every figure of a full value", () => expect(parse(figures)).toEqual(figures));

  it("accepts only whole runs of one to fourteen working days", () => {
    const key = "maxDaysInRow";
    for (const days of [1, 14]) expect(parse(changed(key, days))).toEqual(changed(key, days));
    for (const bad of [0, 15, -1, 1.5, "6", true, Number.NaN])
      expect(() => parse(changed(key, bad))).toThrow(refusal(key));
  });

  it("requires a positive count for agreed annual minutes", () => {
    const key = "fullTimeYearMinutes";
    expect(parse(changed(key, 1))).toEqual(changed(key, 1));
    for (const bad of [0, -1, 1.5, "60", true, Number.NaN])
      expect(() => parse(changed(key, bad))).toThrow(refusal(key));
  });

  it("only accepts equal night times for the neutral country default", () => {
    const off = { startMinute: 0, endMinute: 0, extraBasisPoints: null, warn: false };
    const value = changed("night", off);
    expect(parse(value)).toEqual(value);
    for (const night of [
      { ...off, startMinute: 1320, endMinute: 1320 },
      { ...off, warn: true },
      { ...off, extraBasisPoints: 2500 },
    ])
      expect(() => parse(changed("night", night))).toThrow(refusal("night.endMinute"));
  });

  it("takes half-hour stretches from half an hour through a day", () => {
    const key = "maxStretchMinutes";
    for (const minutes of [30, 1440])
      expect(parse(changed(key, minutes))).toEqual(changed(key, minutes));
    for (const bad of [0, 15, 45, 1470, -30, 30.5, "60", true, Number.NaN])
      expect(() => parse(changed(key, bad))).toThrow(refusal(key));
  });

  it.each([...mayBeOff, "daysOff", "noticeDays"])("keeps %s switched off", (path) => {
    expect(parse(changed(path, null))).toEqual(changed(path, null));
  });

  it("accepts only whole notice periods from 1 to 60 days when enabled", () => {
    for (const days of [1, 60])
      expect(parse(changed("noticeDays", days))).toEqual(changed("noticeDays", days));
    for (const bad of [-1, 0, 1.5, 61, "60", true, Number.NaN])
      expect(() => parse(changed("noticeDays", bad))).toThrow(refusal("noticeDays"));
  });

  it.each([
    ...mayBeOff.filter(
      (key) =>
        key !== "maxDaysInRow" && key !== "maxStretchMinutes" && key !== "fullTimeYearMinutes",
    ),
    ...neverOff,
  ])("keeps %s at 0, and refuses what is no count", (path) => {
    expect(parse(changed(path, 0))).toEqual(changed(path, 0));
    for (const bad of [-1, 1.5, "60", true, Number.NaN])
      expect(() => parse(changed(path, bad))).toThrow(refusal(path));
  });

  it.each([
    ...neverOff,
    ...["extraHours", "split", "night", "publicHolidaysUseLeave"],
    ...["split.allowed", "night.warn", "extraHours.kind", "extraHours.backMinutesPerHour"],
  ])("refuses null for %s", (path) => {
    expect(() => parse(changed(path, null))).toThrow(refusal(path));
  });

  it.each([
    ["daysOff", "three_days"],
    ["daysOff", "toString"],
    ["extraHours.kind", "gift"],
    ["extraHours.backMinutesPerHour", 0],
    ["extraHours.backMinutesPerHour", 59],
    ["extraHours.backMinutesPerHour", 1.5],
    ["split.allowed", 1],
    ["night.warn", "false"],
    ["allowanceEnabled", 1],
    ["publicHolidaysUseLeave", 0],
    ["split", [true]],
    ["night.startMinute", 1441],
    ["night.endMinute", 1441],
    ["overtimeCap", 1],
    ["toString", 1],
    ["split.parts", 2],
  ])("refuses %s as %j", (path, value) => {
    expect(() => parse(changed(path, value))).toThrow(refusal(path));
  });

  it.each([
    ["minRestMinutes", 1440],
    ["maxDayMinutes", 1440],
    ["maxWeekMinutes", 10080],
  ])("takes %s up to %i minutes, and refuses more", (path, most) => {
    expect(parse(changed(path, most))).toEqual(changed(path, most));
    expect(() => parse(changed(path, most + 1))).toThrow(refusal(path));
  });

  it("takes the end of the day as a minute", () => {
    const value = changed("night.endMinute", 1440);
    expect(parse(value)).toEqual(value);
  });

  it.each(["split.minGapMinutes", "night.warn", "extraHours.months"])("needs %s", (path) => {
    expect(() => parse(changed(path, undefined))).toThrow(refusal(path));
  });

  it.each([null, undefined, "x", [figures]])("refuses %j as a whole", (value) => {
    expect(() => parse(value)).toThrow(refusal(whole));
  });
});

it.each(Object.keys(figures))("a profile needs %s; a person's differences do not", (key) => {
  const value = changed(key, undefined);
  expect(() => parseRuleFigures(value)).toThrow(refusal(key));
  expect(parseRuleDifferences(value)).toStrictEqual(value);
});

it("a person without differences has none", () => {
  expect(parseRuleDifferences({})).toStrictEqual({});
});
