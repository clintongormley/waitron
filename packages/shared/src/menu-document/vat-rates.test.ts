import { afterEach, describe, expect, it, vi } from "vitest";
import { decimal } from "../money.js";
import { isAppError } from "../errors.js";
import {
  highestRates,
  isCalendarDate,
  localCalendarDate,
  localToday,
  rateOn,
  type DatedRate,
} from "./vat-rates.js";

/** The code and params of the AppError `fn` throws; anything else it throws, as thrown. */
function refusal(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return isAppError(error) ? { code: error.code, params: error.params } : error;
  }
  return "no refusal";
}

describe("rateOn", () => {
  const TWO: readonly DatedRate[] = [
    { from: null, rate: "10.00" },
    { from: "2027-01-01", rate: "4.00" },
  ];
  const scheduleInvalid = (reason: "first_entry_missing_or_dated" | "not_oldest_first") => ({
    code: "vat_rate.schedule_invalid",
    params: { caller: "rateOn", reason },
  });

  it("gives the last entry in force on the date, the dated one from its own day", () => {
    expect(rateOn(TWO, "2026-12-31")).toBe(decimal("10.00"));
    expect(rateOn(TWO, "2027-01-01")).toBe(decimal("4.00"));
    expect(rateOn(TWO, "1990-01-01")).toBe(decimal("10.00"));
  });

  it("writes the rate at two places whatever spelling the list uses", () => {
    expect(rateOn([{ from: null, rate: "7.5" }], "2026-12-31")).toBe(decimal("7.50"));
  });

  it("refuses a date that is not a real YYYY-MM-DD calendar day", () => {
    for (const bad of ["2026-02-30", "2027-1-01", ""]) {
      expect(refusal(() => rateOn(TWO, bad))).toEqual({
        code: "vat_rate.date_invalid",
        params: { caller: "rateOn", value: bad },
      });
    }
  });

  it("refuses an empty list", () => {
    expect(refusal(() => rateOn([], "2026-12-31"))).toEqual(
      scheduleInvalid("first_entry_missing_or_dated"),
    );
  });

  it("refuses a list whose first entry is dated", () => {
    expect(refusal(() => rateOn([{ from: "2020-01-01", rate: "10.00" }], "2026-12-31"))).toEqual(
      scheduleInvalid("first_entry_missing_or_dated"),
    );
  });

  it("refuses a list out of order, repeating a date or with a second undated entry", () => {
    for (const schedule of [
      [
        { from: null, rate: "10.00" },
        { from: "2028-01-01", rate: "4.00" },
        { from: "2027-01-01", rate: "5.00" },
      ],
      [
        { from: null, rate: "10.00" },
        { from: "2027-01-01", rate: "4.00" },
        { from: "2027-01-01", rate: "5.00" },
      ],
      [
        { from: null, rate: "10.00" },
        { from: null, rate: "4.00" },
      ],
    ]) {
      expect(refusal(() => rateOn(schedule, "2026-12-31"))).toEqual(
        scheduleInvalid("not_oldest_first"),
      );
    }
  });

  it("refuses an entry dated with something other than a calendar date", () => {
    const schedule = [
      { from: null, rate: "10.00" },
      { from: "2027-13-01", rate: "4.00" },
    ];
    expect(refusal(() => rateOn(schedule, "2026-12-31"))).toEqual({
      code: "vat_rate.date_invalid",
      params: { caller: "rateOn", value: "2027-13-01" },
    });
  });
});

describe("highestRates", () => {
  const always = (rate: string): DatedRate[] => [{ from: null, rate }];
  const from = (start: string, rate: string): DatedRate => ({ from: start, rate });

  it("gives one entry where every list holds the same rate", () => {
    expect(highestRates([always("10.00"), always("10.00")])).toEqual(always("10.00"));
  });

  it("gives each day's highest rate, from every day a list changes", () => {
    expect(
      highestRates([
        [...always("10.00"), from("2026-12-01", "21.00")],
        [...always("4.00"), from("2026-11-01", "10.00")],
      ]),
    ).toEqual([...always("10.00"), from("2026-11-01", "10.00"), from("2026-12-01", "21.00")]);
  });

  it("falls when the list that held the highest rate falls", () => {
    expect(
      highestRates([[...always("21.00"), from("2026-12-01", "4.00")], always("10.00")]),
    ).toEqual([...always("21.00"), from("2026-12-01", "10.00")]);
  });

  it("gives one entry for a day on which two lists change", () => {
    expect(
      highestRates([
        [...always("4.00"), from("2026-12-01", "10.00")],
        [...always("10.00"), from("2026-12-01", "21.00")],
      ]),
    ).toEqual([...always("10.00"), from("2026-12-01", "21.00")]);
  });

  it("compares rates by value, not as text", () => {
    expect(highestRates([always("9.00"), always("10.00")])).toEqual(always("10.00"));
    expect(highestRates([always("10.00"), always("9.00")])).toEqual(always("10.00"));
  });

  it("has no rates when there are no lists", () => {
    expect(highestRates([])).toEqual([]);
  });

  it("has no rates when a list has none", () => {
    expect(highestRates([always("10.00"), []])).toEqual([]);
  });

  it("refuses a list that does not cover the beginning of time", () => {
    expect(refusal(() => highestRates([always("10.00"), [from("2026-12-01", "21.00")]]))).toEqual({
      code: "vat_rate.schedule_invalid",
      params: { caller: "rateOn", reason: "first_entry_missing_or_dated" },
    });
  });
});

describe("isCalendarDate", () => {
  it("accepts a real day written YYYY-MM-DD and nothing else", () => {
    expect(isCalendarDate("2028-02-29")).toBe(true);
    for (const bad of ["2027-02-29", "2027-13-01", "2027-1-01", "20270101", "2027-01-01T00:00"]) {
      expect(isCalendarDate(bad)).toBe(false);
    }
  });
});

describe("localCalendarDate", () => {
  it("is the calendar date at the given offset, not in UTC", () => {
    // 23:30 UTC on 31 December is 01:30 on 1 January at UTC+2.
    expect(localCalendarDate(new Date("2026-12-31T23:30:00.000Z"), 120)).toBe("2027-01-01");
    expect(localCalendarDate(new Date("2026-12-31T23:30:00.000Z"), 0)).toBe("2026-12-31");
    // 00:30 UTC on 1 January is still 31 December at UTC−3.
    expect(localCalendarDate(new Date("2027-01-01T00:30:00.000Z"), -180)).toBe("2026-12-31");
  });

  it("puts local midnight on the new day", () => {
    expect(localCalendarDate(new Date("2026-12-31T23:00:00.000Z"), 60)).toBe("2027-01-01");
    expect(localCalendarDate(new Date("2026-12-31T22:59:59.999Z"), 60)).toBe("2026-12-31");
  });
});

describe("localToday", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is this process's local calendar date", () => {
    vi.useFakeTimers();
    for (const instant of ["2026-12-31T23:30:00.000Z", "2027-01-01T00:30:00.000Z"]) {
      vi.setSystemTime(new Date(instant));
      expect(localToday()).toBe(new Date().toLocaleDateString("en-CA"));
    }
  });
});
