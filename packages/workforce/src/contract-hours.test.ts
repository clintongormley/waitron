import type { CountryWorkRules } from "@waitron/country";
import { getCountryPack } from "@waitron/country-packs";
import { addDay } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import {
  contractedWeekMinutes,
  contractHours,
  contractParts,
  plannedMinutes,
} from "./contract-hours.js";
import type { ContractHours, ContractPart } from "./contract-hours.js";
import type { AbsenceKind } from "./schema/absences.js";
import type { WorkRulesData } from "./work-rules.js";

const country = getCountryPack("ES")!.work!;

interface Setup {
  /** Hours a week from each day; the first day starts the contract. */
  hours: Record<string, number>;
  endDate?: string;
  /** Without it the contract has no profile. */
  publicHolidaysUseLeave?: boolean;
}
function rulesData({ hours, endDate, publicHolidaysUseLeave }: Setup): WorkRulesData {
  const figures = {
    ...country.profileStart,
    publicHolidaysUseLeave: publicHolidaysUseLeave ?? true,
  };
  return {
    profiles: [{ id: "bar", name: "Bar", versions: [{ startsOn: "2026-01-01", figures }] }],
    contracts: [
      {
        personId: "ana",
        employmentId: "first",
        startDate: Object.keys(hours)[0]!,
        endDate: endDate ?? null,
        terms: Object.entries(hours).map(([startsOn, week]) => ({
          id: startsOn,
          startsOn,
          fullTime: week === 40,
          minutesPerWeek: week * 60,
          profileId: publicHolidaysUseLeave === undefined ? null : "bar",
          differences: {},
        })),
      },
    ],
    limits: [],
    breakRule: country.breakRule,
  };
}
const month = (name: string) => ({
  start: `${name}-01`,
  end: `${addDay(`${name}-28`, 7).slice(0, 7)}-01`,
});
const partsOf = (setup: Setup, name: string) => contractParts(rulesData(setup), "ana", month(name));
const days = (kind: AbsenceKind, first: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({ date: addDay(first, i), kind }));

function asked(
  setup: Setup,
  name: string,
  leave: { date: string; kind: AbsenceKind }[] = [],
  publicHolidays: string[] = [],
  rules: CountryWorkRules = country,
) {
  return contractHours({
    parts: partsOf(setup, name),
    leave,
    publicHolidays,
    country: rules,
  });
}
const FORTY = { hours: { "2026-01-01": 40 } };

describe("contractParts", () => {
  const spans = (setup: Setup, name: string) =>
    partsOf(setup, name).map(({ from, before, minutesPerWeek }) => [from, before, minutesPerWeek]);

  it("cuts a contract at each change and keeps to the period", () => {
    const changing = { hours: { "2025-06-01": 30, "2026-01-15": 40, "2026-02-01": 20 } };
    expect(spans(changing, "2026-01")).toEqual([
      ["2026-01-01", "2026-01-15", 1800],
      ["2026-01-15", "2026-02-01", 2400],
    ]);
  });

  it("starts and ends with the contract, its last day included", () => {
    const short = { hours: { "2026-01-10": 40, "2026-01-25": 20 }, endDate: "2026-01-20" };
    expect(spans(short, "2026-01")).toEqual([["2026-01-10", "2026-01-21", 2400]]);
    expect(spans(short, "2026-02")).toEqual([]);
  });

  it("puts two contracts in order and leaves other people out", () => {
    const data = rulesData({ hours: { "2026-01-20": 20 } });
    const [second] = data.contracts;
    data.contracts.push(
      { ...second!, employmentId: "other", personId: "hugo" },
      ...rulesData({ ...FORTY, endDate: "2026-01-10" }).contracts.map((contract) => ({
        ...contract,
        employmentId: "earlier",
      })),
    );
    const parts = contractParts(data, "ana", month("2026-01"));
    expect(parts.map((part) => [part.employmentId, part.termsId])).toEqual([
      ["earlier", "2026-01-01"],
      ["first", "2026-01-20"],
    ]);
  });

  it("keeps a contract's own terms when an imported contract overlaps it", () => {
    const data = rulesData(FORTY);
    const later = rulesData({ hours: { "2026-01-20": 20 } }).contracts[0]!;
    data.contracts.push({ ...later, employmentId: "later" });
    const parts = () => contractParts(data, "ana", month("2026-01"));
    expect
      .soft(parts().at(-1))
      .toMatchObject({ employmentId: "later", termsId: "2026-01-20", minutesPerWeek: 1200 });
    data.contracts[0]!.terms = [];
    expect(parts().map((part) => part.minutesPerWeek)).toEqual([1200]);
  });

  it("gives a part the rules of its last day", () => {
    const data = rulesData({ ...FORTY, publicHolidaysUseLeave: true });
    const [profile] = data.profiles;
    const changed = { ...country.profileStart, holidayDays: 35 };
    profile!.versions.push({ startsOn: "2026-01-31", figures: changed });
    const [part] = contractParts(data, "ana", month("2026-01"));
    expect(part?.rules.figures?.holidayDays).toBe(35);
  });
});

describe("contractHours", () => {
  it("asks for a seventh of the week each day", () => {
    const thirty = { hours: { "2026-01-01": 30 } };
    expect(asked(thirty, "2026-07").minutes).toBe(132 * 60 + 51);
    expect(asked(thirty, "2026-09").minutes).toBe(128 * 60 + 34);
  });

  it("adds up the parts of a month whose hours change", () => {
    const { minutes, parts } = asked({ hours: { "2026-01-01": 40, "2026-01-15": 20 } }, "2026-01");
    expect([minutes, ...parts.map((part) => part.minutes)]).toEqual([7714, 4800, 2914]);
  });

  describe("a stretch at the same hours", () => {
    const cutAt = (week: number, start: string, ...cuts: string[]) => ({
      hours: Object.fromEntries([start, ...cuts].map((day) => [day, week])),
    });
    const added = (parts: readonly ContractPart[]) =>
      contractHours({ parts, leave: [], publicHolidays: [], country }).parts.map(
        (part) => part.minutes,
      );
    const totalOf = ({ minutes, publicHolidayMinutes, leave }: ContractHours["parts"][number]) =>
      leave.reduce((total, line) => total + line.minutes, minutes + publicHolidayMinutes);

    it("is rounded once when a dated change leaves the hours as they are", () => {
      expect(asked(FORTY, "2026-01").minutes).toBe(10_629);
      const { minutes, parts } = asked(cutAt(40, "2026-01-01", "2026-01-05"), "2026-01");
      expect([minutes, ...parts.map((part) => part.minutes)]).toEqual([10_629, 1371, 9258]);
    });

    it("is rounded once over three parts", () => {
      const cut = cutAt(40, "2026-01-01", "2026-01-05", "2026-01-09");
      expect(added(partsOf(cut, "2026-01"))).toEqual([1371, 1372, 7886]);
    });

    it.each([
      [40, true],
      [40, false],
      [37.5, true],
      [37.5, false],
    ])("asks for the same wherever %s hours are cut, holidays using leave: %s", (week, uses) => {
      const leave = [
        ...days("holiday", "2026-12-14", 5),
        ...days("sick_leave", "2026-12-21", 2),
        ...days("holiday", "2026-12-28", 2),
      ];
      const wrong: unknown[] = [];
      let cases = 0;
      // On the first and last days a public holiday brings a one-day part below zero.
      for (const publicHolidays of [
        ["2026-12-08", "2026-12-16", "2026-12-25"],
        ["2026-12-01", "2026-12-08", "2026-12-31"],
      ]) {
        const month = (...cuts: string[]) =>
          asked(
            { ...cutAt(week, "2026-12-01", ...cuts), publicHolidaysUseLeave: uses },
            "2026-12",
            leave,
            publicHolidays,
          );
        const total = (hours: ContractHours) =>
          hours.parts.reduce((sum, part) => sum + totalOf(part), 0);
        const whole = month();
        expect(total(whole)).toBe(Math.round((week * 60 * 31) / 7));
        for (const { date } of days("holiday", "2026-12-02", 30)) {
          const cut = month(date);
          const lines = cut.parts.flatMap((part) => [
            part.publicHolidayMinutes,
            ...part.leave.map((line) => line.minutes),
          ]);
          const short = publicHolidays[0] === "2026-12-01" && /-(02|31)$/.test(date);
          const uneven = cut.parts.some((part) => {
            const length = (Date.parse(part.part.before) - Date.parse(part.part.from)) / 86_400_000;
            return Math.abs(totalOf(part) - (week * 60 * length) / 7) > 1.5;
          });
          if (
            cut.parts.length !== 2 ||
            cut.minutes !== whole.minutes ||
            total(cut) !== total(whole) ||
            Math.min(...lines) < 0 ||
            uneven !== short
          )
            wrong.push({ date, publicHolidays, minutes: cut.minutes, total: total(cut), uneven });
          cases++;
        }
      }
      expect(wrong).toEqual([]);
      expect(cases).toBe(60);
    });

    it("takes no line below zero when rounding leaves minutes to take off", () => {
      const { minutes, parts } = asked(
        cutAt(5 / 60, "2031-11-01", "2031-11-30"),
        "2031-11",
        [...days("holiday", "2031-11-03", 5), ...days("sick_leave", "2031-11-10", 4)],
        ["2031-11-01", "2031-11-02", "2031-11-30"],
      );
      expect(minutes).toBe(13);
      expect(parts.map((part) => part.publicHolidayMinutes)).toEqual([1, 0]);
      expect(parts.reduce((total, part) => total + totalOf(part), 0)).toBe(21);
    });

    it("counts each part's public holidays by its own profile", () => {
      const parts = partsOf(
        { ...cutAt(40, "2026-12-01", "2026-12-16"), publicHolidaysUseLeave: true },
        "2026-12",
      );
      parts[1]!.figuresOn = () => ({ ...country.profileStart, publicHolidaysUseLeave: false });
      const leave = [...days("holiday", "2026-12-08", 1), ...days("holiday", "2026-12-25", 1)];
      const result = contractHours({
        parts,
        leave,
        publicHolidays: leave.map(({ date }) => date),
        country,
      });
      expect(result.parts).toMatchObject([
        { publicHolidayDays: 0, leave: [{ kind: "holiday", days: 1 }] },
        { publicHolidayDays: 1, leave: [] },
      ]);
      // 2,400 × (30 ÷ 7 - 1 ÷ 6)
      expect(result.minutes).toBe(9886);
    });

    it("ends when the hours a week change", () => {
      const changing = { hours: { "2026-02-01": 40, "2026-02-05": 20 } };
      // Together they are 5,485.71.
      expect(added(partsOf(changing, "2026-02"))).toEqual([1371, 4114]);
    });

    it("ends with the contract, even when the next one follows at once", () => {
      const parts = partsOf(cutAt(40, "2026-01-01", "2026-01-05"), "2026-01");
      parts[1]!.employmentId = "second";
      expect(added(parts)).toEqual([1371, 9257]);
    });

    it("ends at a gap", () => {
      const parts = partsOf(cutAt(40, "2026-01-01", "2026-01-05", "2026-01-06"), "2026-01");
      // Together they are 10,285.71.
      expect(added([parts[0]!, parts[2]!])).toEqual([1371, 8914]);
    });
  });

  it("asks for nothing with no contract, or with no hours a week", () => {
    expect(asked({ hours: { "2026-03-01": 40 } }, "2026-01")).toEqual({ minutes: 0, parts: [] });
    const none = asked(
      { hours: { "2026-01-01": 0 } },
      "2026-01",
      days("holiday", "2026-01-02", 1),
      ["2026-01-06"],
    );
    expect(none.minutes).toBe(0);
    expect(none.parts[0]).toMatchObject({
      publicHolidayMinutes: 0,
      leave: [{ kind: "holiday", days: 1, minutes: 0 }],
    });
  });

  // Three days around 8 December, itself a public holiday.
  it.each<[string, AbsenceKind, boolean | undefined, number, number, number]>([
    ["a holiday that uses it up", "holiday", true, 3, 0, 9600],
    ["a holiday that does not", "holiday", false, 2, 1, 9543],
    ["a holiday without a profile", "holiday", undefined, 3, 0, 9600],
    ["sick leave, whatever holidays do", "sick_leave", false, 3, 0, 9600],
  ])(
    "counts a public holiday once, inside %s",
    (_name, kind, publicHolidaysUseLeave, leaveDays, publicDays, minutes) => {
      const result = asked(
        { ...FORTY, publicHolidaysUseLeave },
        "2026-12",
        days(kind, "2026-12-07", 3),
        ["2026-12-08"],
      );
      expect(result.minutes).toBe(minutes);
      expect(result.parts[0]).toMatchObject({
        publicHolidayDays: publicDays,
        leave: [{ kind, days: leaveDays }],
      });
    },
  );

  it("asks for nothing in a whole month of leave with three public holidays", () => {
    const publicHolidays = ["2026-12-07", "2026-12-08", "2026-12-25"];
    const { minutes, parts } = asked(
      FORTY,
      "2026-12",
      days("sick_leave", "2026-12-01", 31),
      publicHolidays,
    );
    expect(minutes).toBe(0);
    expect(parts[0]).toMatchObject({ publicHolidayDays: 0, publicHolidayMinutes: 0 });
  });

  it("counts Monday to Friday for a country that does", () => {
    const weekdays: CountryWorkRules = {
      ...country,
      leave: {
        ...country.leave,
        countedIn: "working_days",
        weekdays: [1, 2, 3, 4, 5],
        weekDivisor: 5,
      },
      publicHolidays: { perYear: 8, weekDivisor: 5 },
    };
    // 22 weekdays. Friday to Monday off is two days, and the Saturday stays a public holiday.
    const result = asked(
      FORTY,
      "2026-01",
      days("holiday", "2026-01-09", 4),
      ["2026-01-06", "2026-01-10"],
      weekdays,
    );
    expect(result).toEqual({
      minutes: 8640,
      parts: [
        {
          part: expect.objectContaining({ from: "2026-01-01" }),
          minutes: 8640,
          publicHolidayDays: 2,
          publicHolidayMinutes: 960,
          leave: [{ kind: "holiday", days: 2, minutes: 960 }],
        },
      ],
    });
  });

  // One day of 40 hours is 343 minutes and its public holiday 400, so that part is 57 short.
  it.each<[string, Setup, string, number[], number[]]>([
    [
      "the next part",
      { hours: { "2026-08-15": 40, "2026-08-16": 20 } },
      "2026-08-15",
      [0, 2686],
      [400, 0],
    ],
    [
      "the part before, when it is the last",
      { hours: { "2026-08-16": 20, "2026-08-31": 40 } },
      "2026-08-31",
      [2514, 0],
      [0, 400],
    ],
    [
      "the public holiday's line, when nothing else is there",
      { hours: { "2026-08-15": 40 }, endDate: "2026-08-15" },
      "2026-08-15",
      [0],
      [343],
    ],
    [
      "the final public holiday when the first part is too small",
      { hours: { "2026-08-15": 1, "2026-08-16": 40 }, endDate: "2026-08-16" },
      "2026-08-16",
      [0, 0],
      [0, 352],
    ],
    [
      "both, when the other part is too small",
      { hours: { "2026-08-15": 40, "2026-08-16": 1 }, endDate: "2026-08-16" },
      "2026-08-15",
      [0, 0],
      [352, 0],
    ],
  ])(
    "takes a part's shortfall off %s",
    (_name, setup, publicHoliday, minutes, publicHolidayMinutes) => {
      const result = asked(setup, "2026-08", [], [publicHoliday]);
      expect(result.parts.map((part) => part.minutes)).toEqual(minutes);
      expect(result.parts.map((part) => part.publicHolidayMinutes)).toEqual(publicHolidayMinutes);
      expect(result.minutes).toBe(minutes.reduce((total, part) => total + part, 0));
    },
  );

  it("accounts for the minute when each deduction rounds to zero", () => {
    const { minutes, parts } = asked(
      { hours: { "2026-01-01": 1 / 60 } },
      "2026-02",
      [...days("holiday", "2026-02-01", 3), ...days("sick_leave", "2026-02-10", 2)],
      ["2026-02-20", "2026-02-21"],
    );
    expect(minutes).toBe(3);
    expect(parts[0]!.publicHolidayMinutes).toBe(1);
  });

  it("shows lines that add up to the total", () => {
    let cases = 0;
    const wrong: unknown[] = [];
    for (const week of [20, 30, 37.5, 40])
      for (const [name, length] of [
        ["2026-02", 28],
        ["2028-02", 29],
        ["2026-04", 30],
        ["2026-05", 31],
      ] as const)
        for (let leaveDays = 0; leaveDays <= 5; leaveDays++)
          for (let publicDays = 0; publicDays <= 3; publicDays++) {
            const sick = Math.floor(leaveDays / 2);
            const { minutes, parts } = asked(
              { hours: { "2026-01-01": week } },
              name,
              [
                ...days("holiday", `${name}-01`, leaveDays - sick),
                ...days("sick_leave", `${name}-10`, sick),
              ],
              days("holiday", `${name}-20`, publicDays).map(({ date }) => date),
            );
            const exact = week * 60 * ((length - leaveDays) / 7 - publicDays / 6);
            const lines =
              parts[0]!.publicHolidayMinutes +
              parts[0]!.leave.reduce((total, line) => total + line.minutes, 0);
            const contract = Math.round((week * 60 * length) / 7);
            if (minutes !== Math.round(exact) || contract - lines !== minutes)
              wrong.push({ week, name, leaveDays, publicDays, minutes, lines });
            cases++;
          }
    expect(wrong).toEqual([]);
    expect(cases).toBe(384);
  });
});

describe("contractedWeekMinutes", () => {
  const asks = (setup: Setup) =>
    contractedWeekMinutes(
      contractParts(rulesData(setup), "ana", { start: "2026-03-02", end: "2026-03-09" }),
    );

  it("shares a week between two sets of terms by days, to the minute", () => {
    expect(asks({ hours: { "2026-01-01": 40, "2026-03-05": 20 } })).toBe(1714);
  });

  it("asks for the full week when the contract starts or ends inside it", () => {
    expect(asks({ hours: { "2026-03-06": 30 } })).toBe(1800);
    expect(asks({ hours: { "2026-01-01": 30 }, endDate: "2026-03-04" })).toBe(1800);
  });

  it("asks for nothing without a contract, which is not the same as a contract of no hours", () => {
    expect(asks({ hours: { "2026-04-01": 40 } })).toBeNull();
    expect(asks({ hours: { "2026-01-01": 0 } })).toBe(0);
  });
});

describe("plannedMinutes", () => {
  const shift = (shiftId: string, from: string, to: string, personId = "ana") => ({
    shiftId,
    personId,
    businessDay: "2026-03-02",
    startsAt: `2026-03-02T${from}:00Z`,
    endsAt: `2026-03-02T${to}:00Z`,
    startsOffsetMinutes: 60,
    endsOffsetMinutes: 60,
  });
  type Shift = ReturnType<typeof shift>;

  it.each<[string, Shift[], Record<string, number>]>([
    ["leaves exactly the limit whole", [shift("a", "09:00", "15:00")], { a: 360 }],
    ["takes it off a minute later", [shift("a", "09:00", "15:01")], { a: 346 }],
    [
      "takes it off the later of two shifts that touch",
      [shift("b", "13:00", "17:00"), shift("a", "09:00", "13:00")],
      { a: 240, b: 225 },
    ],
    [
      "leaves two shifts with a gap whole",
      [shift("a", "09:00", "13:00"), shift("b", "13:01", "17:00")],
      { a: 240, b: 239 },
    ],
    [
      "never leaves a shift below nothing",
      [shift("a", "09:00", "17:00"), shift("b", "17:00", "17:10")],
      { a: 475, b: 0 },
    ],
    [
      "keeps people apart",
      [shift("a", "09:00", "13:00"), shift("b", "13:00", "17:00", "hugo")],
      { a: 240, b: 240 },
    ],
  ])("%s", (_name, shifts, expected) => {
    expect(Object.fromEntries(plannedMinutes(shifts, country.breakRule))).toEqual(expected);
  });

  it("takes nothing off when the break counts as work", () => {
    const rule = { ...country.breakRule, counts: true };
    expect(plannedMinutes([shift("a", "09:00", "17:15")], rule).get("a")).toBe(495);
  });
});
