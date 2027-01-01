import { getCountryPack } from "@waitron/country-packs";
import { afterEach, expect, it } from "vitest";
import { render } from "lit";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { frames } from "@waitron/ui/src/test-helpers.js";
import * as fields from "./rule-fields.js";

const original = currentLocale();
afterEach(() => {
  document.body.replaceChildren();
  setLocale(original);
});

const start = {
  ...NEUTRAL_WORK_RULES.profileStart,
  maxDayMinutes: 540,
  maxWeekMinutes: 2400,
  maxExtraWeekMinutes: 0,
  minRestMinutes: 720,
};

it("keeps a zero limit distinct from off and sends only the rules on the form", () => {
  const draft = fields.ruleDraft({ ...start, maxDayMinutes: null }, start);
  expect(fields.ruleFigures(draft)).toEqual({
    ...NEUTRAL_WORK_RULES.profileStart,
    maxDayMinutes: null,
    maxWeekMinutes: 2400,
    maxExtraWeekMinutes: 0,
    minRestMinutes: 720,
    daysOff: null,
    maxDaysInRow: null,
    maxStretchMinutes: null,
    night: NEUTRAL_WORK_RULES.profileStart.night,
    split: start.split,
    noticeDays: null,
    fullTimeYearMinutes: null,
    holidayDays: 0,
    publicHolidaysUseLeave: false,
    extraHours: start.extraHours,
    holidayExtraBasisPoints: null,
  });
});

it("starts a disabled rule at the venue default, then remembers the last hours typed", async () => {
  setLocale("en");
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  let draft = fields.ruleDraft({ ...start, maxWeekMinutes: null }, start);
  const draw = () => {
    render(
      fields.ruleField("maxWeekMinutes", draft, (next) => {
        draft = next;
        draw();
      }),
      host,
    );
  };
  draw();
  await frames(2);
  const toggle = host.querySelector("wt-switch")?.shadowRoot?.querySelector("input");
  expect(toggle).toBeTruthy();
  const number = () => host.querySelector("wt-number-stepper");
  expect(number()).toBeNull();
  toggle!.click();
  await frames(2);
  expect(number()?.value).toBe("40");
  const input = number()!.shadowRoot!.querySelector("input")!;
  input.value = "37,5";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await frames(2);
  toggle!.click();
  await frames(2);
  expect(number()).toBeNull();
  expect(fields.ruleFigures(draft)?.maxWeekMinutes).toBeNull();
  toggle!.click();
  await frames(2);
  expect(fields.ruleFigures(draft)?.maxWeekMinutes).toBe(2250);
});

it("requires a figure when a split limit has no default, but ignores an off limit", () => {
  const draft = fields.ruleDraft(start, start);
  expect(draft.minGapMinutes).toEqual({ on: false, value: "" });
  const gap = (value: string) =>
    fields.ruleFigures({ ...draft, minGapMinutes: { on: true, value } });
  expect(gap("")).toBeUndefined();
  expect(gap("-1")).toBeUndefined();
  expect(gap("1.5")?.split).toEqual({ ...start.split, minGapMinutes: 90 });
});

it("summarises both ranges and keeps the limits when split shifts are allowed again", async () => {
  setLocale("en");
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  const split = {
    allowed: true,
    minPartMinutes: 180,
    maxPartMinutes: 300,
    minGapMinutes: 60,
    maxGapMinutes: 240,
  };
  let draft = fields.ruleDraft({ ...start, split }, start);
  const draw = () => {
    render(
      fields.splitCard(draft, (next) => {
        draft = next;
        draw();
      }),
      host,
    );
  };
  draw();
  await frames(2);
  const card = host.querySelector("wt-disclosure")!;
  expect(card.open).toBe(false);
  expect(card.summary).toBe("Allowed, 3 h to 5 h, gap 1 h to 4 h");
  card.open = true;
  await card.updateComplete;
  const toggle = card.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!;
  toggle.click();
  await frames(2);
  expect(card.summary).toBe("Not allowed");
  expect(card.querySelectorAll("wt-switch")).toHaveLength(1);
  expect(fields.ruleFigures(draft)?.split).toEqual({ ...start.split, allowed: false });
  toggle.click();
  await frames(2);
  expect(fields.ruleFigures(draft)?.split).toEqual(split);
});

it("ignores an unfinished limit when split shifts are forbidden", () => {
  const draft = fields.ruleDraft(start, start);
  draft.minGapMinutes.on = true;
  draft.allowed = false;
  expect(fields.ruleFigures(draft)?.split).toEqual({ ...start.split, allowed: false });
});

it("distinguishes no limits from a single minimum or maximum", () => {
  setLocale("en");
  const draft = fields.ruleDraft(start, start);
  expect(fields.splitSummary(draft)).toBe("Allowed, no limits");
  draft.maxPartMinutes = { on: true, value: "4" };
  draft.minGapMinutes = { on: true, value: "0.5" };
  expect(fields.splitSummary(draft)).toBe("Allowed, up to 4 h, gap at least 30 min");
});

it.each([true, false])(
  "keeps the planned split switch when only a limit was typed (allowed now %s)",
  (allowed) => {
    const base = { ...fields.ruleDraft(start, start), allowed };
    const planned = { ...base, allowed: !allowed };
    const edited = { ...base, minPartMinutes: { on: true, value: "3" } };
    expect(fields.ruleFigures(fields.carryEdits(base, edited, planned))!.split).toEqual(
      fields.ruleFigures(planned)!.split,
    );
  },
);

it("shows no summary while a split limit is unfinished", () => {
  const draft = fields.ruleDraft(start, start);
  draft.minGapMinutes = { on: true, value: "" };
  expect(fields.splitSummary(draft)).toBe("");
  draft.minGapMinutes = { on: false, value: "" };
  draft.maxPartMinutes = { on: true, value: "-1" };
  expect(fields.splitSummary(draft)).toBe("");
});

it("carries a changed split switch onto the planned rules", () => {
  const base = fields.ruleDraft(start, start);
  const edited = { ...base, allowed: !base.allowed };
  expect(fields.carryEdits(base, edited, base).allowed).toBe(!base.allowed);
});

it("carries changed night hours and the warning onto the selected date, keeping its pay", () => {
  const night = { startMinute: 1320, endMinute: 360, warn: false, extraBasisPoints: 2500 };
  const base = fields.ruleDraft({ ...start, night }, start);
  const planned = { ...night, startMinute: 1380, endMinute: 420, extraBasisPoints: 1500 };
  const target = fields.ruleDraft({ ...start, night: planned }, start);
  const warningOnly = { ...base, night: { ...night, warn: true } };
  expect(fields.carryEdits(base, warningOnly, target).night).toEqual({ ...planned, warn: true });
  const edited = { ...base, night: { ...night, startMinute: 1260, warn: true } };
  expect(fields.ruleFigures(edited)?.night).toEqual(edited.night);
  expect(fields.ruleFigures(fields.carryEdits(base, edited, target))?.night).toEqual({
    ...edited.night,
    endMinute: 420,
    extraBasisPoints: 1500,
  });
  expect(fields.ruleFigures({ ...edited, night: { ...night, endMinute: 1320 } })).toBeUndefined();
});

it("accepts only half-hour steps from half an hour to a day for one stretch", () => {
  const draft = fields.ruleDraft(start, start);
  for (const [value, minutes] of [
    ["0.5", 30],
    ["5.5", 330],
    ["24", 1440],
  ] as const) {
    draft.maxStretchMinutes = { on: true, value };
    expect(fields.ruleFigures(draft)?.maxStretchMinutes).toBe(minutes);
  }
  for (const value of ["", "0", "0.49", "5.25", "24.5"]) {
    draft.maxStretchMinutes = { on: true, value };
    expect(fields.invalidFields(draft)).toContain("maxStretchMinutes");
    expect(fields.ruleFigures(draft)).toBeUndefined();
  }
});

it("shows no check for a profile without night hours", () => {
  setLocale("en");
  expect(fields.nightSummary(NEUTRAL_WORK_RULES.profileStart.night)).toBe("Not checked");
});

it("carries a changed notice onto a future profile while keeping an untouched future limit", () => {
  const base = fields.ruleDraft(start, start);
  const target = fields.ruleDraft({ ...start, noticeDays: 6 }, start);
  const edited = fields.ruleDraft({ ...start, noticeDays: 5 }, start);
  expect(fields.ruleFigures(fields.carryEdits(base, base, target))?.noticeDays).toBe(6);
  expect(fields.ruleFigures(fields.carryEdits(base, edited, target))?.noticeDays).toBe(5);
  expect(fields.ruleFigures(fields.carryEdits(edited, base, target))?.noticeDays).toBeNull();
});

it("carries premium and time-off edits onto the night hours and deadline for the chosen day", () => {
  const originalRules = { ...start, night: { ...start.night, startMinute: 1320, endMinute: 360 } };
  const base = fields.ruleDraft(originalRules, start);
  const edited = fields.ruleDraft(
    {
      ...start,
      night: { ...originalRules.night, extraBasisPoints: 2500 },
      holidayExtraBasisPoints: 0,
      fullTimeYearMinutes: 107010,
      holidayDays: 23,
      publicHolidaysUseLeave: true,
      extraHours: { ...start.extraHours, kind: "either", backMinutesPerHour: 90 },
    },
    start,
  );
  const night = { startMinute: 1260, endMinute: 300, warn: true, extraBasisPoints: null };
  const target = fields.ruleDraft(
    {
      ...start,
      night,
      extraHours: { ...start.extraHours, months: 5 },
    },
    start,
  );
  const withoutHours = fields.ruleDraft(start, start);
  expect(fields.carryEdits(base, edited, withoutHours).night).toEqual(edited.night);
  expect(fields.ruleFigures(fields.carryEdits(base, edited, target))).toMatchObject({
    night: { ...night, extraBasisPoints: 2500 },
    holidayExtraBasisPoints: 0,
    fullTimeYearMinutes: 107010,
    holidayDays: 23,
    publicHolidaysUseLeave: true,
    extraHours: { kind: "either", backMinutesPerHour: 90, months: 5 },
  });
});

it("warns about public holiday pay only for paid extra hours below the pack minimum", () => {
  setLocale("en");
  const pack = getCountryPack("ES")!;
  const warning = (amount: number | null, kind: typeof start.extraHours.kind = "paid") =>
    fields.holidayWarning(pack, kind, amount);
  expect(warning(4000)).toEqual({
    note: "The law asks for 75% more, or another day off.",
    summary: "40% more on public holidays, the law asks for 75%",
  });
  expect(warning(null)?.note).toBe(warning(4000)?.note);
  expect(warning(7499)?.summary).toContain("74.99%");
  expect(warning(7500)).toBeUndefined();
  const higher = { ...pack, work: { ...pack.work!, publicHolidayMinimumBasisPoints: 8250 } };
  expect(fields.holidayWarning(higher, "paid", 7500)?.note).toContain("82.5%");
  expect(warning(4000, "time_off")).toBeUndefined();
  expect(warning(4000, "either")).toBeUndefined();
  expect(fields.holidayWarning({ ...pack, work: NEUTRAL_WORK_RULES }, "paid", 0)).toBeUndefined();
});

it("keeps typed figures with their values across corrections, including unfinished fields", () => {
  const base = fields.ruleDraft(start, start);
  const edited = {
    ...base,
    daysInput: "25",
    holidayDays: 25,
    yearInput: "",
    fullTimeYearMinutes: NaN,
    extraHours: { ...base.extraHours, kind: "either" as const },
    backHours: "0",
    holidayExtraBasisPoints: 4000,
    holidayExtraBasisPointsInput: "40",
    extraBasisPointsInput: "25",
    night: { ...base.night, extraBasisPoints: 2500, startMinute: 1320, endMinute: 360 },
  };
  const corrected = {
    ...base,
    daysInput: "23",
    holidayDays: 23,
    yearInput: "1800",
    fullTimeYearMinutes: 108000,
    holidayExtraBasisPointsInput: "30",
    extraBasisPointsInput: "10",
  };
  const result = fields.carryEdits(base, edited, corrected);
  expect(result).toMatchObject({
    daysInput: "25",
    holidayDays: 25,
    yearInput: "",
    backHours: "0",
    holidayExtraBasisPointsInput: "40",
    extraBasisPointsInput: "25",
  });
  expect(fields.invalidFields(result)).toEqual(
    expect.arrayContaining(["fullTimeYearMinutes", "backMinutesPerHour"]),
  );
});

it("keeps the planned time-off rate when the chosen date is Paid", () => {
  const base = fields.ruleDraft(
    { ...start, extraHours: { ...start.extraHours, kind: "either" } },
    start,
  );
  const planned = fields.ruleDraft(
    { ...start, extraHours: { ...start.extraHours, kind: "paid", backMinutesPerHour: 120 } },
    start,
  );
  expect(
    fields.ruleFigures(fields.carryEdits(base, { ...base, backHours: "1.5" }, planned))?.extraHours,
  ).toEqual(planned.extraHours);
});
