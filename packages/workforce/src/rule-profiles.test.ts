import { expect, it } from "vitest";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { profileFigures } from "./rule-profiles.js";

it("takes the displayed rules and keeps the other figures by value", () => {
  const stored = structuredClone(NEUTRAL_WORK_RULES.profileStart);
  stored.holidayDays = 24;
  stored.extraHours.months = 7;
  const split = { ...stored.split, minPartMinutes: 45 };
  const saved = profileFigures(stored, {
    maxDayMinutes: 450,
    maxWeekMinutes: 1800,
    maxExtraWeekMinutes: 0,
    minRestMinutes: null,
    split,
    holidayDays: 99,
  });
  expect(saved).toEqual({
    ...stored,
    maxDayMinutes: 450,
    maxWeekMinutes: 1800,
    maxExtraWeekMinutes: 0,
    minRestMinutes: null,
    split,
  });
  stored.extraHours.months = 8;
  split.minPartMinutes = 90;
  expect(saved.extraHours.months).toBe(7);
  expect(saved.split.minPartMinutes).toBe(45);
});

it("refuses a missing figure instead of silently turning off a check", () => {
  const rest: Partial<typeof NEUTRAL_WORK_RULES.profileStart> = {
    ...NEUTRAL_WORK_RULES.profileStart,
  };
  delete rest.maxDayMinutes;
  expect(() => profileFigures(NEUTRAL_WORK_RULES.profileStart, rest)).toThrow(
    expect.objectContaining({ code: "work_rules.invalid", params: { field: "maxDayMinutes" } }),
  );
});
