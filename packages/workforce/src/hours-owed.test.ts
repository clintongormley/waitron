import { describe, expect, it } from "vitest";
import { hoursOwed, payrollPreview } from "./hours-owed.js";
import type { HoursOwedInput, MonthPart, OwedMonth, OwedRules } from "./hours-owed.js";

/** "3:30", "-1:24" or "12" as minutes. */
function mins(time: string): number {
  const [hours, minutes = "0"] = time.replace(/^[+-]/, "").split(":");
  return (time.startsWith("-") ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
}
/** Minutes as "3:30". */
function hm(minutes: number): string {
  const size = Math.abs(minutes);
  const sign = minutes < 0 ? "-" : "";
  return `${sign}${Math.floor(size / 60)}:${String(size % 60).padStart(2, "0")}`;
}

function rules(
  kind: OwedRules["extraHours"]["kind"],
  backMinutesPerHour = 60,
  makeUpMonths: number | null = 12,
): OwedRules {
  return {
    extraHours: { kind, backMinutesPerHour, months: 4 },
    makeUpMonths,
    allowanceEnabled: null,
    maxPaidYearMinutes: null,
    maxAdditionalYearBasisPoints: null,
    yearToleranceBasisPoints: 1000,
    holidayDays: 30,
    publicHolidaysUseLeave: false,
  };
}
const TIME_OFF = rules("time_off");
const EITHER = rules("either");
const PAID = rules("paid");

/** A part that is `difference` over or under a contract of 100 hours. */
function part(difference: string, partRules = TIME_OFF, more: Partial<MonthPart> = {}): MonthPart {
  return {
    employmentId: "first",
    from: "2026-01-01",
    before: "2028-01-01",
    fullTime: true,
    minutesPerWeek: mins("40"),
    rules: partRules,
    workedMinutes: mins("100") + mins(difference),
    rotaMinutes: 0,
    contractMinutes: mins("100"),
    ...more,
  };
}
const hours = (workedMinutes: string, contractMinutes: string, rotaMinutes = "0") => ({
  workedMinutes: mins(workedMinutes),
  contractMinutes: mins(contractMinutes),
  rotaMinutes: mins(rotaMinutes),
});
/** Closed at 9:00 on the 4th of the month after. */
function closed(month: string, ...parts: MonthPart[]): OwedMonth {
  const next = new Date(`${month}-01T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { month, closedAt: `${next.toISOString().slice(0, 7)}-04T09:00:00.000Z`, parts };
}
const open = (month: string, ...parts: MonthPart[]): OwedMonth => ({
  month,
  closedAt: null,
  parts,
});

const at = (day: string) => `${day}T12:00:00.000Z`;
type Payroll = HoursOwedInput["payroll"][number];
type Correction = HoursOwedInput["corrections"][number];
const toPayroll = (day: string, worked: string, more: Partial<Payroll> = {}): Payroll => ({
  id: "pay",
  employmentId: "first",
  at: at(day),
  month: "2026-12",
  workedMinutes: mins(worked),
  fullTime: true,
  answersQuestion: false,
  makeUpMonths: 12,
  ...more,
});
const correct = (
  day: string,
  side: Correction["side"],
  change: string,
  by: string | null = null,
): Correction => ({
  id: "fix",
  employmentId: "first",
  at: at(day),
  side,
  changeMinutes: mins(change),
  by,
  month: day.slice(0, 7),
  backMinutesPerHour: 60,
  fullTime: true,
  makeUpMonths: 12,
});

const BROUGHT = { employmentId: "first", by: "2027-06-30", backMinutesPerHour: 60, fullTime: true };
const brought = (minutes: number, more: Partial<typeof BROUGHT> = {}) => ({
  ...BROUGHT,
  minutes,
  ...more,
});

/** Runs the sum, checks what is true of every answer, and writes the answer as text. */
function owed(input: Partial<HoursOwedInput>) {
  const result = hoursOwed({
    today: "2026-12-28",
    ending: null,
    rotaUntil: "2026-12-31",
    before: null,
    months: [],
    payroll: [],
    kept: [],
    corrections: [],
    ...input,
  });
  const { totalMinutes, question, monthEnd, forPayroll } = result;
  const sum = (entries: readonly { minutes: number }[]) =>
    entries.reduce((total, entry) => total + entry.minutes, 0);
  expect(sum(result.lines)).toBe(totalMinutes);
  expect(sum(result.owed) - sum(result.makeUp)).toBe(totalMinutes);
  expect(Math.min(result.owed.length, result.makeUp.length)).toBe(0);
  expect(question?.minutes ?? 0).toBeLessThanOrEqual(forPayroll.startMinutes);
  expect(forPayroll.startMinutes).toBeLessThanOrEqual(forPayroll.mostMinutes);
  return {
    total: hm(totalMinutes),
    owed: result.owed.map((entry) => `${hm(entry.minutes)} by ${entry.by}`),
    makeUp: result.makeUp.map((e) => `${hm(e.minutes)} from ${e.month} by ${e.by}`),
    lines: result.lines.map((line) => {
      if (line.kind === "payroll")
        return ["payroll", line.id, line.month, hm(line.minutes)].join(" ");
      const { minutes, kind, ...rest } = line;
      return [kind, ...Object.values(rest), hm(minutes)].join(" ");
    }),
    monthEnd:
      monthEnd &&
      `${monthEnd.month} ${hm(monthEnd.differenceMinutes)} leaves ${hm(monthEnd.totalMinutes)}`,
    reduced: question?.reduced,
    question: question && `${hm(question.minutes)} from ${question.months.join(", ")}`,
    entries: forPayroll.entries,
    start: hm(forPayroll.startMinutes),
    most: hm(forPayroll.mostMinutes),
    canAddSeparately: forPayroll.canAddSeparately,
    given: [...result.givenByPayroll].map(([id, minutes]) => `${id} ${hm(minutes)}`),
    paid: [...result.extraByMonth].map(
      ([month, p]) => `${month} part ${hm(p.partTimeMinutes)} full ${hm(p.fullTimeMinutes)}`,
    ),
    by: result.paid.map(
      ({ employmentId, month, fullTime, minutes }) =>
        `${employmentId} ${month} ${fullTime ? "full" : "part"} ${hm(minutes)}`,
    ),
  };
}

it("counts overdue full-time excess in the year worked until payroll takes it", () => {
  const august = closed("2026-08", part("5", rules("time_off", 90), { allowanceMinutes: 60 }));
  const read = (changes: Partial<HoursOwedInput> = {}) =>
    hoursOwed({
      today: "2027-02-05",
      ending: null,
      rotaUntil: null,
      before: null,
      months: [august],
      payroll: [],
      kept: [],
      corrections: [],
      ...changes,
    });
  expect(read({ today: "2026-12-31" }).overdueByYear.size).toBe(0);
  expect([...read().overdueByYear]).toEqual([[2026, 240]]);
  expect(read({ months: [august, closed("2026-12", part("-1:30"))] }).overdueByYear.get(2026)).toBe(
    180,
  );
  expect(read({ months: [august, closed("2027-01", part("-1:30"))] }).overdueByYear.get(2026)).toBe(
    240,
  );
  expect(
    read({ months: [closed("2026-08", part("4", TIME_OFF, { fullTime: false }))] }).overdueByYear
      .size,
  ).toBe(0);
  const partial = read({ payroll: [toPayroll("2027-01-05", "1", { month: "2027-01" })] });
  expect([...partial.overdueByYear]).toEqual([[2026, 180]]);
  expect(partial.extraByMonth.get("2027-01")?.fullTimeMinutes).toBe(60);
});

it("keeps hours earned part time out of the full-time preview after a change of contract", () => {
  const months = [
    closed("2026-11", part("+4", TIME_OFF, { before: "2026-12-01", fullTime: false })),
    open("2026-12", part("0", TIME_OFF, { from: "2026-12-01" })),
  ];
  expect(payrollPreview(owed({ months }).entries, 240, false, 2026)).toEqual({
    removed: 240,
    added: 0,
    fullTimeMinutes: 0,
  });
  expect(owed({ months, payroll: [toPayroll("2026-12-10", "4")] }).paid).toEqual([
    "2026-12 part 4:00 full 0:00",
  ]);
});

it("leaves a rounded minute alone when adding only holiday days", () => {
  const entry = {
    minutes: 1,
    workedMinutes: 0,
    backMinutesPerHour: 200,
    fullTime: true,
    waiting: false,
  };
  expect(payrollPreview([entry], 0, false, 2026)).toEqual({
    removed: 0,
    added: 0,
    fullTimeMinutes: 0,
  });
});

it("previews only newly counted hours, following the same choice and rate as payroll", () => {
  const { forPayroll } = hoursOwed({
    today: "2026-12-01",
    ending: null,
    rotaUntil: null,
    before: null,
    months: [closed("2026-06", part("5", rules("either", 90), { allowanceMinutes: 60 }))],
    payroll: [],
    kept: [],
    corrections: [],
  });
  const preview = (answer: boolean, year: number) =>
    payrollPreview(forPayroll.entries!, 120, answer, year);
  expect(preview(true, 2026)).toEqual({ removed: 180, added: 0, fullTimeMinutes: 120 });
  expect(preview(false, 2026)).toEqual({ removed: 150, added: 60, fullTimeMinutes: 120 });
  expect(preview(true, 2027)).toEqual({ removed: 180, added: 120, fullTimeMinutes: 120 });
});

describe("The yearly allowance", () => {
  const may = closed("2027-05", part("-10"));
  const june = (terms: OwedRules) =>
    closed("2027-06", part("20", terms, { allowanceMinutes: mins("5") }));

  it("counts busy months once even after time off, starting afresh in January", () => {
    const busy = (month: string) =>
      closed(month, part("4", TIME_OFF, { allowanceMinutes: mins("5") }));
    expect(
      owed({
        today: "2027-02-10",
        months: [busy("2026-10"), closed("2026-11", part("-4")), busy("2026-12"), busy("2027-01")],
      }),
    ).toMatchObject({
      owed: ["3:00 by 2027-04-30", "1:00 by 2027-12-31", "4:00 by 2028-01-31"],
    });
  });

  it("paying 80 of 182 leaves 102 and releases 80 for later months", () => {
    const busy = (month: string, amount: string) =>
      closed(month, part(amount, PAID, { allowanceMinutes: mins("182") }));
    const first = busy("2027-01", "182");
    const payroll = [toPayroll("2027-02-10", "80", { month: "2027-02" })];
    expect(owed({ today: "2027-02-11", months: [first], payroll })).toMatchObject({
      owed: ["102:00 by 2028-01-31"],
    });
    expect(
      owed({ today: "2027-03-10", months: [first, busy("2027-02", "81")], payroll }),
    ).toMatchObject({
      owed: ["102:00 by 2028-01-31", "80:00 by 2028-02-29"],
      paid: ["2027-02 part 0:00 full 81:00"],
    });
  });

  it("clears the shortfall before offering only the excess, at its own rate and date", () => {
    const months = [may, june(rules("either", 90))];
    expect(owed({ today: "2027-07-10", months })).toMatchObject({
      owed: ["7:30 by 2027-10-31", "5:00 by 2028-06-30"],
      question: "5:00 from 2027-06",
      most: "10:00",
    });
    expect(
      owed({ today: "2027-08-10", months: [...months, closed("2027-07", part("-3"))] }),
    ).toMatchObject({ owed: ["4:30 by 2027-10-31", "5:00 by 2028-06-30"] });
  });

  it("pays only the excess when a Paid contract has an explicit allowance", () => {
    expect(owed({ today: "2027-07-10", months: [may, june(PAID)] })).toMatchObject({
      owed: ["5:00 by 2028-06-30"],
      paid: ["2027-06 part 0:00 full 5:00"],
    });
  });
});

describe("Ana, 30 hours, time off", () => {
  const july = closed("2026-07", part("0", TIME_OFF, hours("144:51", "132:51")));
  it("is owed July's 12 hours by 30 November", () => {
    expect(
      owed({ today: "2026-08-10", rotaUntil: null, months: [july, open("2026-08", part("-60"))] }),
    ).toMatchObject({ total: "12:00", owed: ["12:00 by 2026-11-30"], question: null });
  });
  it("has 4 of them left after a September 8 hours short", () => {
    const september = closed("2026-09", part("0", TIME_OFF, hours("120:34", "128:34")));
    expect(
      owed({ today: "2026-10-10", months: [july, closed("2026-08", part("0")), september] }),
    ).toMatchObject({
      total: "4:00",
      owed: ["4:00 by 2026-11-30"],
      lines: ["month 2026-07 12:00", "month 2026-09 -8:00"],
    });
  });
});

describe("Javier, Either", () => {
  const before = [
    closed("2026-09", part("+2", EITHER)),
    closed("2026-10", part("-2", EITHER)),
    closed("2026-11", part("+3:30", EITHER)),
  ];
  const december = part("0", EITHER, hours("155:45", "157:09"));
  it("is asked only about what December will not use up", () => {
    const rota = open("2026-12", part("0", EITHER, hours("139:45", "157:09", "16")));
    expect(owed({ months: [...before, rota] })).toMatchObject({
      owed: ["3:30 by 2027-03-31"],
      monthEnd: "2026-12 -1:24 leaves 2:06",
      reduced: true,
      question: "2:06 from 2026-11",
      start: "2:06",
      most: "3:30",
      paid: [],
    });
  });
  it("sees no month end while the rota is not published to the end of the month", () => {
    const rota = open("2026-12", part("0", EITHER, hours("32", "157:09", "48")));
    const figures = {
      reduced: false,
      monthEnd: null,
      question: "3:30 from 2026-11",
      start: "3:30",
      most: "3:30",
    };
    const input = { today: "2026-12-05", months: [...before, rota] };
    expect(owed({ ...input, rotaUntil: "2026-12-13" })).toMatchObject(figures);
    expect(owed({ ...input, rotaUntil: "2026-12-30" })).toMatchObject(figures);
    expect(owed({ ...input, rotaUntil: null })).toMatchObject(figures);
  });
  it("has nothing left at month end with 2 h 6 min added on 4 January", () => {
    const january = open("2027-01", part("-90", EITHER));
    const payroll = [toPayroll("2027-01-04", "2:06")];
    expect(
      owed({
        today: "2027-01-04",
        rotaUntil: null,
        payroll,
        months: [...before, open("2026-12", december), january],
      }),
    ).toMatchObject({
      owed: ["1:24 by 2027-03-31"],
      question: null,
      monthEnd: "2026-12 -1:24 leaves 0:00",
      start: "0:00",
      most: "1:24",
    });
    // December closed on 8 January, after the hours were added.
    const late = { ...open("2026-12", december), closedAt: at("2027-01-08") };
    expect(
      owed({ today: "2027-01-08", rotaUntil: null, payroll, months: [...before, late, january] }),
    ).toMatchObject({
      total: "0:00",
      monthEnd: null,
      paid: ["2026-12 part 0:00 full 2:06"],
      lines: [
        "month 2026-09 2:00",
        "month 2026-10 -2:00",
        "month 2026-11 3:30",
        "payroll pay 2026-12 -2:06",
        "month 2026-12 -1:24",
      ],
    });
  });
  it("is not asked again after an answer for only 1 hour", () => {
    const payroll = [toPayroll("2026-12-20", "1", { answersQuestion: true })];
    expect(
      owed({ payroll, months: [...before, open("2026-12", part("0", EITHER))] }),
    ).toMatchObject({ total: "2:30", question: null, start: "2:30" });
  });
  it("is asked about November alone when December heads for more", () => {
    expect(owed({ months: [before[2]!, open("2026-12", part("+5", EITHER))] })).toMatchObject({
      question: "3:30 from 2026-11",
      start: "3:30",
      most: "3:30",
      monthEnd: null,
    });
  });
  it("would have hours to make up after a December shorter than what is owed", () => {
    expect(owed({ months: [before[2]!, open("2026-12", part("-5", EITHER))] })).toMatchObject({
      monthEnd: "2026-12 -5:00 leaves -1:30",
      question: null,
      start: "0:00",
      most: "3:30",
    });
  });
});

describe("the question of Either", () => {
  const months = [
    closed("2026-10", part("+3", EITHER)),
    closed("2026-11", part("+2", EITHER)),
    open("2026-12", part("0", EITHER)),
  ];
  const before = brought(120);
  it("offers a separate payroll action only with hours outside the pending choice", () => {
    expect(owed({ months }).canAddSeparately).toBe(false);
    expect(owed({ months, before }).canAddSeparately).toBe(true);
    expect(
      owed({ months, before, today: "2026-12-22", ending: "2026-12-20" }).canAddSeparately,
    ).toBe(false);
    expect(owed({}).canAddSeparately).toBe(false);
  });
  it("compares the waiting months together in hours worked, leaving paid hours out", () => {
    const october = closed("2026-10", part("+6", rules("either", 90)));
    const november = closed(
      "2026-11",
      part("+3", EITHER),
      part("+2", PAID, { minutesPerWeek: mins("30") }),
    );
    expect(owed({ months: [october, november] })).toMatchObject({
      question: "9:00 from 2026-10, 2026-11",
      reduced: false,
    });
    expect(owed({ months: [october, november, open("2026-12", part("-1"))] })).toMatchObject({
      question: "8:20 from 2026-10, 2026-11",
      reduced: true,
    });
  });
  it("uses each contract's rate when they touch in one month", () => {
    const november = closed(
      "2026-11",
      part("+2", rules("either", 90), { before: "2026-11-15" }),
      part("+3", EITHER, { employmentId: "second", from: "2026-11-15" }),
    );
    expect(owed({ months: [november] })).toMatchObject({
      question: "5:00 from 2026-11",
      reduced: false,
    });
  });
  it("allows a minute of rounding only below an hour back per hour", () => {
    const november = closed("2026-11", part("+1:01", rules("either", 30)));
    expect(owed({ months: [november] })).toMatchObject({
      question: "1:01 from 2026-11",
      reduced: false,
    });
    expect(owed({ months: [...months.slice(0, 2), open("2026-12", part("-0:01"))] })).toMatchObject(
      { question: "4:59 from 2026-10, 2026-11", reduced: true },
    );
  });
  it("covers every month that waits, and Keep as time off ends it for one", () => {
    expect(owed({ months })).toMatchObject({ question: "5:00 from 2026-10, 2026-11" });
    expect(owed({ months, kept: [{ at: at("2026-12-10"), month: "2026-10" }] })).toMatchObject({
      total: "5:00",
      question: "2:00 from 2026-11",
      start: "5:00",
    });
  });
  it("puts the month first when it is kept at the instant it closes", () => {
    const kept = [{ at: "2026-12-04T09:00:00.000Z", month: "2026-11" }];
    expect(owed({ months, kept })).toMatchObject({ question: "3:00 from 2026-10" });
  });
  it("ends for every month with one answer, which takes the waiting hours first", () => {
    const payroll = [toPayroll("2026-12-10", "4", { answersQuestion: true })];
    expect(owed({ months, before, payroll })).toMatchObject({
      owed: ["1:00 by 2027-03-31", "2:00 by 2027-06-30"],
      question: null,
      lines: [
        "before 2:00",
        "month 2026-10 3:00",
        "month 2026-11 2:00",
        "payroll pay 2026-12 -4:00",
      ],
    });
    const less = [toPayroll("2026-12-10", "1", { answersQuestion: true })];
    expect(owed({ months, payroll: less })).toMatchObject({ total: "4:00", question: null });
  });
  it("goes on for hours that another addition left alone", () => {
    expect(owed({ months, before, payroll: [toPayroll("2026-12-10", "3")] })).toMatchObject({
      owed: ["2:00 by 2027-02-28", "2:00 by 2027-03-31"],
      question: "2:00 from 2026-11",
    });
  });
});

describe("an hour that gives 1½ hours back", () => {
  it("gives the payroll window the worked minutes and rate of each balance in order", () => {
    const months = [
      closed("2026-10", part("+1", TIME_OFF)),
      closed("2026-11", part("+4", rules("either", 90))),
    ];
    expect(owed({ months }).entries).toEqual([
      { minutes: 60, workedMinutes: 60, backMinutesPerHour: 60, waiting: false, fullTime: true },
      { minutes: 360, workedMinutes: 240, backMinutesPerHour: 90, waiting: true, fullTime: true },
    ]);
  });
  it("owes 9 hours for 6, and 4 on payroll take 6 of them", () => {
    const months = [closed("2026-11", part("+6", rules("time_off", 90)))];
    expect(owed({ months })).toMatchObject({ total: "9:00", start: "6:00", most: "6:00" });
    expect(owed({ months, payroll: [toPayroll("2026-12-10", "4")] })).toMatchObject({
      total: "3:00",
      most: "2:00",
      paid: ["2026-12 part 0:00 full 4:00"],
    });
  });
  it("asks in hours worked", () => {
    const either = rules("either", 90);
    expect(
      owed({
        months: [closed("2026-11", part("+6", either)), open("2026-12", part("-1", either))],
      }),
    ).toMatchObject({
      question: "5:20 from 2026-11",
      start: "5:20",
      most: "6:00",
      monthEnd: "2026-12 -1:00 leaves 8:00",
    });
  });
});

describe("hours worked, whatever an hour gives back", () => {
  const added = (day: string, minutes: number) => toPayroll(day, hm(minutes), { id: day });
  it.each<[number, number, number[]]>([
    [45, 144, [90]],
    [60, 30, [1, 7]],
    [61, 30, [1]],
    [75, 2, [1]],
    [90, 5, [1, 1, 1]],
    [120, 31, [10, 20]],
  ])("at %i minutes back, %i worked are all paid or still owed after %j", (back, extra, rows) => {
    const months = [closed("2026-11", part(hm(extra), rules("time_off", back)))];
    const payroll = rows.map((minutes, i) => added(`2026-12-${10 + i}`, minutes));
    const paid = rows.reduce((total, minutes) => total + minutes, 0);
    const figures = { most: hm(extra - paid), paid: [`2026-12 part 0:00 full ${hm(paid)}`] };
    expect(owed({ months, payroll })).toMatchObject(figures);
    expect(owed({ months, payroll, ending: "2026-12-09" })).toMatchObject(figures);
  });
  it("counts again what is left when a short month takes part of the time off", () => {
    // 30 worked, 1 of them paid, give 29 back; the short month leaves 19, for 19 worked.
    const months = [
      closed("2026-10", part("0:30", rules("time_off", 61))),
      closed("2026-11", part("-0:10")),
    ];
    const first = added("2026-11-10", 1);
    expect(owed({ months, payroll: [first] })).toMatchObject({ total: "0:19", most: "0:19" });
    expect(owed({ months, payroll: [first, added("2026-12-10", 1)] })).toMatchObject({
      total: "0:18",
      most: "0:18",
    });
  });
  it("keeps the hours worked of a month that a later short one did not reach", () => {
    const months = [
      closed("2026-09", part("1", rules("time_off", 45))),
      closed("2026-10", part("0:02", rules("time_off", 45))),
      closed("2026-11", part("-0:10")),
    ];
    // September has 35 minutes off left, for 47 worked, and October still has its 2.
    expect(owed({ months })).toMatchObject({ total: "0:37", most: "0:49" });
  });
  it("turns corrected time off into hours worked at its own rate", () => {
    const three = correct("2026-12-10", "time_off", "+3", "2027-04-30");
    const corrections = [{ ...three, backMinutesPerHour: 90 }];
    expect(owed({ corrections })).toMatchObject({ total: "3:00", most: "2:00" });
  });
  it("uses up time off that rounds to no minute worked, which no row could pay", () => {
    const before = brought(1, { backMinutesPerHour: 180 });
    const months = [closed("2026-11", part("0:05"))];
    const paying = (minutes: number, ending: string | null = null) =>
      owed({ before, months, ending, payroll: [added("2026-12-10", minutes)] });
    expect(paying(5)).toMatchObject({ owed: [], makeUp: [], total: "0:00" });
    expect(paying(5, "2026-12-09")).toMatchObject({ owed: [], given: ["2026-12-10 0:05"] });
    expect(paying(9)).toMatchObject({ owed: [], makeUp: ["0:04 from 2026-12 by 2027-12-31"] });
  });
});

describe("hours to make up", () => {
  const november = closed("2026-11", part("-6"));
  it("fill from what Marta works over in December", () => {
    const thirty = part("0", TIME_OFF, { fullTime: false, ...hours("108:20", "117:51", "10") });
    expect(owed({ months: [november, open("2026-12", thirty)] })).toMatchObject({
      total: "-6:00",
      makeUp: ["6:00 from 2026-11 by 2027-11-30"],
      monthEnd: "2026-12 0:29 leaves -5:31",
      question: null,
      start: "0:00",
      most: "0:00",
    });
  });
  it("fill from the oldest", () => {
    const months = [
      closed("2026-09", part("-2")),
      closed("2026-10", part("-3")),
      closed("2026-11", part("+3:20")),
    ];
    expect(owed({ months })).toMatchObject({ makeUp: ["1:40 from 2026-10 by 2027-10-31"] });
  });
  it("fill before extra hours are paid", () => {
    expect(owed({ months: [november, closed("2026-12", part("+8", PAID))] })).toMatchObject({
      total: "0:00",
      owed: [],
      paid: ["2026-12 part 0:00 full 2:00"],
      lines: ["month 2026-11 -6:00", "month 2026-12 6:00"],
    });
  });
  it("lapse after their date, but the month of that date can still fill them", () => {
    const until = (today: string, last: OwedMonth) =>
      owed({ today, rotaUntil: null, months: [november, last] });
    const running = open("2027-11", part("+8"));
    expect(until("2027-11-30", running)).toMatchObject({ total: "-6:00" });
    expect(until("2027-12-01", running)).toMatchObject({
      total: "0:00",
      makeUp: [],
      lines: ["month 2026-11 -6:00", "lapsed 2027-11-30 6:00"],
      monthEnd: null,
      start: "0:00",
    });
    expect(until("2027-12-04", closed("2027-11", part("+8")))).toMatchObject({
      owed: ["2:00 by 2028-03-31"],
      lines: ["month 2026-11 -6:00", "month 2027-11 8:00"],
    });
    expect(until("2027-12-04", closed("2027-11", part("+1")))).toMatchObject({
      lines: ["month 2026-11 -6:00", "month 2027-11 1:00", "lapsed 2027-11-30 5:00"],
    });
  });
  it("are not filled by the month after their date", () => {
    const months = [november, closed("2027-11", part("+1")), closed("2027-12", part("+4"))];
    expect(owed({ today: "2028-01-10", months })).toMatchObject({
      owed: ["4:00 by 2028-04-30"],
      lines: [
        "month 2026-11 -6:00",
        "month 2027-11 1:00",
        "lapsed 2027-11-30 5:00",
        "month 2027-12 4:00",
      ],
    });
  });
  it("count what lapses with the month in the month end", () => {
    expect(
      owed({
        today: "2027-11-20",
        rotaUntil: "2027-11-30",
        months: [november, open("2027-11", part("+1"))],
      }),
    ).toMatchObject({ total: "-6:00", monthEnd: "2027-11 1:00 leaves 0:00" });
  });
  it("have no date and never lapse with the rule off", () => {
    const off = rules("time_off", 60, null);
    const months = [closed("2026-11", part("-6", off)), closed("2029-11", part("0", off))];
    expect(owed({ today: "2030-01-01", months })).toMatchObject({
      makeUp: ["6:00 from 2026-11 by null"],
    });
  });
  it("lapse together, on one line, when the contract ends", () => {
    const off = rules("time_off", 60, null);
    const months = [closed("2026-10", part("-1", off)), november, open("2026-12", part("0"))];
    const input = { ending: "2026-12-20", months };
    expect(owed({ ...input, today: "2026-12-20" })).toMatchObject({ total: "-7:00" });
    expect(owed({ ...input, today: "2026-12-21" })).toMatchObject({
      total: "0:00",
      makeUp: [],
      lines: ["month 2026-10 -1:00", "month 2026-11 -6:00", "lapsed 2026-12-20 7:00"],
    });
    expect(
      owed({
        today: "2027-01-05",
        ending: "2026-12-20",
        months: [november, closed("2026-12", part("+2"))],
      }),
    ).toMatchObject({
      total: "0:00",
      lines: ["month 2026-11 -6:00", "month 2026-12 2:00", "lapsed 2026-12-20 4:00"],
    });
  });
});

describe("a month in two parts with different hours a week", () => {
  const january = (first: OwedRules) => ({
    today: "2026-02-10",
    months: [
      closed(
        "2026-01",
        part("+5", first, {
          before: "2026-01-16",
          fullTime: false,
          minutesPerWeek: mins("20"),
        }),
        part("-1:54", first, { from: "2026-01-16" }),
      ),
    ],
  });
  it("takes the later part's short hours from the earlier part's time off", () => {
    expect(owed(january(TIME_OFF))).toMatchObject({
      total: "3:06",
      owed: ["3:06 by 2026-05-31"],
      lines: ["month 2026-01 3:06"],
    });
  });
  it("pays the earlier part and leaves the later one to make up", () => {
    expect(owed(january(PAID))).toMatchObject({
      makeUp: ["1:54 from 2026-01 by 2027-01-31"],
      paid: ["2026-01 part 5:00 full 0:00"],
    });
  });
  it("owes nothing for a part with 0 hours a week", () => {
    const months = [closed("2026-11", part("+9", TIME_OFF, { minutesPerWeek: 0 }))];
    expect(owed({ months })).toMatchObject({ total: "0:00", lines: [] });
  });
});

describe("a profile that changes inside a month, at the same hours a week", () => {
  const to14 = { before: "2026-01-15" };
  const from15 = { from: "2026-01-15" };
  const january = (...parts: MonthPart[]) =>
    owed({ today: "2026-02-10", months: [closed("2026-01", ...parts)] });
  const longer: OwedRules = {
    ...TIME_OFF,
    extraHours: { kind: "time_off", backMinutesPerHour: 60, months: 6 },
  };

  it.each([
    ["paid", PAID],
    ["time off", TIME_OFF],
  ])("counts nothing when the halves cancel out, with %s", (_name, profile) => {
    const nothing = { total: "0:00", owed: [], makeUp: [], lines: [], paid: [] };
    const over = "+6:51";
    const short = "-6:51";
    expect(january(part(over, PAID, to14), part(short, profile, from15))).toMatchObject(nothing);
    expect(january(part(short, PAID, to14), part(over, profile, from15))).toMatchObject(nothing);
  });
  it("gives the whole of it as the profile of the last day says", () => {
    expect(january(part("+4", PAID, to14), part("-1", longer, from15))).toMatchObject({
      owed: ["3:00 by 2026-07-31"],
      paid: [],
    });
    expect(january(part("+4", longer, to14), part("-1", PAID, from15))).toMatchObject({
      owed: [],
      makeUp: [],
      paid: ["2026-01 part 0:00 full 3:00"],
    });
  });
  it("pays it as full or part time by the last day", () => {
    const partTime = { ...to14, fullTime: false };
    expect(january(part("+1", PAID, partTime), part("+2", PAID, from15))).toMatchObject({
      paid: ["2026-01 part 0:00 full 3:00"],
    });
  });
  it.each<[string, Partial<MonthPart>, Partial<MonthPart>]>([
    ["two contracts that touch", to14, { ...from15, employmentId: "second" }],
    ["a change from 40 to 20 hours", to14, { ...from15, minutesPerWeek: mins("20") }],
    ["parts with days between them", to14, { from: "2026-01-20" }],
  ])("compares %s apart", (_name, first, second) => {
    expect(january(part("+5", PAID, first), part("-5", PAID, second))).toMatchObject({
      makeUp: ["5:00 from 2026-01 by 2027-01-31"],
      paid: ["2026-01 part 0:00 full 5:00"],
    });
  });
  it("compares 40, 20 and 40 hours a week as three", () => {
    const twenty = { from: "2026-01-11", before: "2026-01-21", minutesPerWeek: mins("20") };
    expect(
      january(
        part("+5", PAID, { before: "2026-01-11" }),
        part("0", PAID, twenty),
        part("-5", PAID, { from: "2026-01-21" }),
      ),
    ).toMatchObject({
      makeUp: ["5:00 from 2026-01 by 2027-01-31"],
      paid: ["2026-01 part 0:00 full 5:00"],
    });
  });
  it("asks and heads for the month's end by the whole of an open month", () => {
    const november = closed("2026-11", part("+3:30", EITHER));
    const december = (first: MonthPart, second: MonthPart) =>
      owed({
        months: [
          november,
          open("2026-12", { ...first, before: "2026-12-15" }, { ...second, from: "2026-12-15" }),
        ],
      });
    // 5 h short, then 3 h 36 min over with the rota.
    expect(
      december(
        part("0", PAID, hours("65", "71", "1")),
        part("0", EITHER, hours("73:45", "86:09", "16")),
      ),
    ).toMatchObject({
      monthEnd: "2026-12 -1:24 leaves 2:06",
      question: "2:06 from 2026-11",
      start: "2:06",
      most: "3:30",
    });
    expect(december(part("+5", EITHER), part("-5", TIME_OFF))).toMatchObject({
      monthEnd: null,
      question: "3:30 from 2026-11",
      start: "3:30",
    });
  });
});

describe("a contract that has ended", () => {
  const hugo = (december: string) =>
    owed({
      today: "2026-12-22",
      ending: "2026-12-20",
      rotaUntil: null,
      months: [closed("2026-11", part("+2:30", EITHER)), open("2026-12", part(december, EITHER))],
    });
  it("owes Hugo's hours at once, with no question", () => {
    expect(hugo("0")).toMatchObject({
      owed: ["2:30 by null"],
      question: null,
      start: "2:30",
      most: "2:30",
      monthEnd: null,
    });
    expect(hugo("-1")).toMatchObject({
      owed: ["1:30 by null"],
      question: null,
      start: "1:30",
      most: "1:30",
      monthEnd: null,
    });
    expect(hugo("+3")).toMatchObject({
      total: "5:30",
      owed: ["2:30 by null", "3:00 by null"],
      question: null,
      start: "5:30",
      most: "5:30",
      monthEnd: null,
    });
  });
  it("needs the rota only up to its last day", () => {
    expect(
      owed({
        today: "2026-12-14",
        ending: "2026-12-20",
        rotaUntil: "2026-12-20",
        months: [closed("2026-11", part("+2:30", EITHER)), open("2026-12", part("-1", EITHER))],
      }),
    ).toMatchObject({ owed: ["2:30 by 2027-03-31"], question: "1:30 from 2026-11" });
  });
  it("owes its last month's extra hours from the day after its last day, and only once", () => {
    const on = (today: string, december: OwedMonth) =>
      owed({ today, ending: "2026-12-20", months: [december] });
    const running = open("2026-12", part("+2"));
    expect(on("2026-12-20", running)).toMatchObject({ total: "0:00", lines: [] });
    const settled = { owed: ["2:00 by null"], lines: ["month 2026-12 2:00"] };
    expect(on("2026-12-21", running)).toMatchObject(settled);
    expect(on("2027-01-05", running)).toMatchObject(settled);
    expect(on("2027-01-05", closed("2026-12", part("+2")))).toMatchObject(settled);
  });
  it("has not ended on its last day: the date and the question stay", () => {
    expect(
      owed({
        today: "2026-12-20",
        ending: "2026-12-20",
        rotaUntil: "2026-12-20",
        months: [closed("2026-11", part("+2:30", EITHER)), open("2026-12", part("+3", EITHER))],
      }),
    ).toMatchObject({
      total: "2:30",
      owed: ["2:30 by 2027-03-31"],
      question: "2:30 from 2026-11",
      lines: ["month 2026-11 2:30"],
    });
  });
  it("settles its last month before a payroll row made as the day after starts", () => {
    expect(
      owed({
        today: "2026-12-22",
        ending: "2026-12-20",
        months: [open("2026-12", part("+2"))],
        payroll: [toPayroll("2026-12-21", "2", { at: "2026-12-21T00:00:00.000Z" })],
      }),
    ).toMatchObject({
      total: "0:00",
      paid: ["2026-12 part 0:00 full 2:00"],
      lines: ["month 2026-12 2:00", "payroll pay 2026-12 -2:00"],
    });
  });
  it("settles a month that is still open before the last one", () => {
    const months = [
      open("2026-12", part("+2")),
      open("2027-01", part("-1", TIME_OFF, { before: "2027-01-04" })),
    ];
    const on = (today: string) => owed({ today, ending: "2027-01-03", months });
    expect(on("2027-01-03")).toMatchObject({ total: "0:00", lines: [] });
    expect(on("2027-01-05")).toMatchObject({
      owed: ["1:00 by null"],
      lines: ["month 2026-12 2:00", "month 2027-01 -1:00"],
      monthEnd: null,
    });
  });
  it("keeps the day an earlier month closed", () => {
    // The hour on payroll on the 10th comes off November, which had closed by then.
    const input = {
      today: "2026-12-22",
      ending: "2026-12-20",
      months: [closed("2026-11", part("+1")), open("2026-12", part("0"))],
    };
    expect(owed({ ...input, payroll: [toPayroll("2026-12-10", "1")] })).toMatchObject({
      total: "0:00",
      lines: ["month 2026-11 1:00", "payroll pay 2026-12 -1:00"],
    });
  });
  describe("with 5 h 30 min put on December's payroll on the 22nd", () => {
    const leaver = (december: string, isClosed: boolean) =>
      owed({
        today: isClosed ? "2027-01-05" : "2026-12-28",
        ending: "2026-12-20",
        months: [
          closed("2026-11", part("+2:30", EITHER)),
          (isClosed ? closed : open)("2026-12", part(december, EITHER)),
        ],
        payroll: [toPayroll("2026-12-22", "5:30")],
      });
    it.each([
      ["28 December", false],
      ["5 January, with December closed", true],
    ])("follows a clock-in corrected later, on %s", (_name, isClosed) => {
      expect(leaver("+3", isClosed)).toMatchObject({
        total: "0:00",
        owed: [],
        makeUp: [],
        paid: ["2026-12 part 0:00 full 5:30"],
        lines: ["month 2026-11 2:30", "month 2026-12 3:00", "payroll pay 2026-12 -5:30"],
      });
      expect(leaver("+3:30", isClosed)).toMatchObject({
        owed: ["0:30 by null"],
        paid: ["2026-12 part 0:00 full 5:30"],
      });
      expect(leaver("+2:30", isClosed)).toMatchObject({
        total: "0:00",
        owed: [],
        makeUp: [],
        paid: ["2026-12 part 0:00 full 5:00"],
        lines: ["month 2026-11 2:30", "month 2026-12 2:30", "payroll pay 2026-12 -5:00"],
      });
    });
  });
  it("lowers a row of its last day to what there was", () => {
    const input = { ending: "2026-12-20", payroll: [toPayroll("2026-12-20", "4")] };
    const months = [closed("2026-11", part("+1")), open("2026-12", part("0"))];
    expect(owed({ ...input, today: "2026-12-22", months })).toMatchObject({
      total: "0:00",
      owed: [],
      makeUp: [],
      paid: ["2026-12 part 0:00 full 1:00"],
      lines: ["month 2026-11 1:00", "payroll pay 2026-12 -1:00"],
    });
  });
  describe("with 4 h put on payroll and November then corrected to 3 h over", () => {
    const seen = (today: string, day: string, december = open("2026-12", part("0"))) =>
      owed({
        today,
        ending: "2026-12-20",
        months: [closed("2026-11", part("+3")), december],
        payroll: [toPayroll(day, "4")],
      });
    it.each(["2026-12-19", "2026-12-20", "2026-12-21"])("pays 3 h for a row of %s", (day) => {
      const lowered = {
        total: "0:00",
        owed: [],
        makeUp: [],
        paid: ["2026-12 part 0:00 full 3:00"],
        lines: ["month 2026-11 3:00", "payroll pay 2026-12 -3:00"],
      };
      expect(seen("2026-12-28", day)).toMatchObject(lowered);
      expect(seen("2027-01-05", day, closed("2026-12", part("0")))).toMatchObject(lowered);
    });
    it.each(["2026-12-19", "2026-12-20"])(
      "leaves 1 h to make up on the last day itself for a row of %s",
      (day) => {
        expect(seen("2026-12-20", day)).toMatchObject({
          total: "-1:00",
          makeUp: ["1:00 from 2026-12 by 2027-12-31"],
          paid: ["2026-12 part 0:00 full 4:00"],
          lines: ["month 2026-11 3:00", "payroll pay 2026-12 -4:00"],
        });
      },
    );
    it("still forgives the hours its last month is short", () => {
      expect(seen("2026-12-28", "2026-12-19", open("2026-12", part("-2")))).toMatchObject({
        total: "0:00",
        owed: [],
        makeUp: [],
        paid: ["2026-12 part 0:00 full 3:00"],
        lines: [
          "month 2026-11 3:00",
          "payroll pay 2026-12 -3:00",
          "month 2026-12 -2:00",
          "lapsed 2026-12-20 2:00",
        ],
      });
    });
  });
  it("keeps the payroll line when a leaver's corrected hours give payroll nothing", () => {
    expect(
      owed({
        ending: "2026-12-20",
        months: [closed("2026-11", part("0"))],
        payroll: [toPayroll("2026-12-22", "2")],
      }),
    ).toMatchObject({ total: "0:00", lines: ["payroll pay 2026-12 0:00"] });
  });
  it("lowers the newest of several rows first", () => {
    expect(
      owed({
        ending: "2026-12-20",
        months: [closed("2026-10", part("+3")), open("2026-12", part("0"))],
        payroll: [
          toPayroll("2026-12-19", "2", { id: "newer" }),
          toPayroll("2026-11-19", "2", { id: "older", month: "2026-11" }),
        ],
      }),
    ).toMatchObject({
      total: "0:00",
      paid: ["2026-11 part 0:00 full 2:00", "2026-12 part 0:00 full 1:00"],
      lines: ["month 2026-10 3:00", "payroll older 2026-11 -2:00", "payroll newer 2026-12 -1:00"],
    });
  });
  describe("with 1 h put on payroll on 2 December and again on the 19th", () => {
    // Either month gives 1 h back, and November closes between the two.
    const rows = (october: number, november: number, more: Partial<HoursOwedInput> = {}) => {
      const over = (back: number) => part(hm(3600 / back), rules("time_off", back));
      return owed({
        months: [closed("2026-10", over(october)), closed("2026-11", over(november))],
        payroll: [
          toPayroll("2026-12-02", "1", { id: "first" }),
          toPayroll("2026-12-19", "1", { id: "second" }),
        ],
        ...more,
      });
    };
    it("says which one gives less", () => {
      const ending = "2026-12-20";
      expect(rows(60, 120, { ending })).toMatchObject({ given: ["first 1:00", "second 0:30"] });
      expect(rows(120, 60, { ending })).toMatchObject({ given: ["first 0:30", "second 1:00"] });
    });
    it("gives all of both while the contract goes on", () => {
      expect(rows(60, 120)).toMatchObject({
        given: ["first 1:00", "second 1:00"],
        makeUp: ["0:30 from 2026-12 by 2027-12-31"],
      });
    });
  });
  it("shares nothing with a contract after a gap", () => {
    const today = "2027-01-05";
    const first = [closed("2026-11", part("+5")), closed("2026-12", part("0"))];
    expect(owed({ today, ending: "2026-12-10", months: first })).toMatchObject({
      owed: ["5:00 by null"],
    });
    const second = [closed("2026-12", part("-3", TIME_OFF, { from: "2026-12-20" }))];
    expect(owed({ today, months: second })).toMatchObject({
      makeUp: ["3:00 from 2026-12 by 2027-12-31"],
    });
  });
});

describe("hours added to payroll", () => {
  it("leaves Diego 8 hours after 4 on payroll and a correction", () => {
    const months = [
      closed("2026-08", part("+8")),
      closed("2026-09", part("+6")),
      closed("2026-10", part("-10")),
      closed("2026-11", part("+5")),
      open("2026-12", part("+12:20")),
    ];
    expect(owed({ months })).toMatchObject({
      total: "9:00",
      owed: ["4:00 by 2027-01-31", "5:00 by 2027-03-31"],
      monthEnd: null,
      start: "9:00",
      most: "9:00",
    });
    expect(
      owed({
        months,
        payroll: [toPayroll("2026-12-10", "4")],
        corrections: [correct("2026-12-11", "time_off", "+3", "2027-04-30")],
      }),
    ).toMatchObject({
      total: "8:00",
      owed: ["5:00 by 2027-03-31", "3:00 by 2027-04-30"],
      lines: [
        "month 2026-08 8:00",
        "month 2026-09 6:00",
        "month 2026-10 -10:00",
        "month 2026-11 5:00",
        "payroll pay 2026-12 -4:00",
        "correction fix 3:00",
      ],
    });
  });
  it("become hours to make up when the month is corrected down afterwards", () => {
    const months = [
      closed("2026-11", part("+1", TIME_OFF, { before: "2026-12-01", fullTime: false })),
      open("2026-12", part("0", TIME_OFF, { from: "2026-12-01" })),
    ];
    expect(owed({ months, payroll: [toPayroll("2026-12-10", "4")] })).toMatchObject({
      total: "-3:00",
      makeUp: ["3:00 from 2026-12 by 2027-12-31"],
      paid: ["2026-12 part 1:00 full 3:00"],
    });
  });
  it("count as the part time of their row when no month of its contract counts", () => {
    const payroll = [toPayroll("2026-12-10", "1", { fullTime: false })];
    expect(owed({ payroll })).toMatchObject({
      paid: ["2026-12 part 1:00 full 0:00"],
    });
  });
  it("leave 0 when they are all that was owed, as a correction of the same does", () => {
    const months = [closed("2026-11", part("+12:20"))];
    expect(owed({ months, payroll: [toPayroll("2026-12-10", "12:20")] })).toMatchObject({
      total: "0:00",
      owed: [],
      makeUp: [],
    });
    const corrections = [correct("2026-12-10", "time_off", "-12:20")];
    expect(owed({ months, corrections })).toMatchObject({ total: "0:00", owed: [], paid: [] });
  });
  it("take first the hours to be taken soonest, and those without a date last", () => {
    const undated = correct("2026-12-01", "time_off", "+1");
    const dated = correct("2026-12-10", "time_off", "+3", "2027-02-28");
    const input = { months: [closed("2026-11", part("+5"))], corrections: [undated, dated] };
    expect(owed({ ...input, payroll: [toPayroll("2026-12-11", "3")] })).toMatchObject({
      owed: ["5:00 by 2027-03-31", "1:00 by null"],
    });
  });
});

describe("the contract that paid hours were worked under", () => {
  const second = { employmentId: "second", from: "2026-12-01" };
  const december = closed("2026-12", part("0", TIME_OFF, second));
  const added = (worked: string) => [
    toPayroll("2027-01-05", worked, { employmentId: "second", month: "2027-01" }),
  ];
  const today = "2027-01-08";
  it("is each one's own when two that touch share a month", () => {
    const months = [
      closed(
        "2026-12",
        part("+2", PAID, { before: "2026-12-16", fullTime: false }),
        part("+3", PAID, { ...second, from: "2026-12-16" }),
      ),
    ];
    expect(owed({ today, months })).toMatchObject({
      by: ["first 2026-12 part 2:00", "second 2026-12 full 3:00"],
    });
  });
  it("is the earlier one for its time off that the next one pays out", () => {
    const months = [closed("2026-11", part("+5", TIME_OFF, { before: "2026-12-01" })), december];
    expect(owed({ today, months, payroll: added("2") })).toMatchObject({
      total: "3:00",
      by: ["first 2027-01 full 2:00"],
    });
  });
  it("is the one the row was made for when nobody worked them yet", () => {
    const months = [
      closed("2026-11", part("+1", TIME_OFF, { before: "2026-12-01", fullTime: false })),
      december,
    ];
    expect(owed({ today, months, payroll: added("4") })).toMatchObject({
      total: "-3:00",
      by: ["first 2027-01 part 1:00", "second 2027-01 full 3:00"],
    });
  });
  it("says full or part time too when hours put on its payroll come to be corrected", () => {
    const partTime = { employmentId: "second", from: "2026-12-01", fullTime: false };
    const months = [
      closed("2026-11", part("+4", TIME_OFF, { before: "2026-12-01" })),
      closed("2026-12", part("0", TIME_OFF, partTime)),
    ];
    const payroll = [toPayroll("2027-01-05", "5", { month: "2027-01" })];
    expect(owed({ today, months, payroll })).toMatchObject({
      total: "-1:00",
      paid: ["2027-01 part 0:00 full 5:00"],
      by: ["first 2027-01 full 4:00", "first 2027-01 full 1:00"],
    });
  });
  it("is the one that hours from before Waitron, or a correction, were typed under", () => {
    const before = brought(60, { by: "2027-02-28", fullTime: false });
    const fix = correct("2027-01-04", "time_off", "+2", "2027-06-30");
    const corrections = [{ ...fix, employmentId: "third" }];
    const input = { today, months: [december], before, corrections };
    expect(owed({ ...input, payroll: added("2") })).toMatchObject({
      total: "1:00",
      by: ["first 2027-01 part 1:00", "third 2027-01 full 1:00"],
    });
  });
});

describe("Correct…", () => {
  const short = [closed("2026-11", part("-6"))];
  it("changes Marta's hours to make up to 4, and to 0", () => {
    const to = (change: string) =>
      owed({ months: short, corrections: [correct("2026-12-10", "make_up", change)] });
    expect(to("-2")).toMatchObject({ makeUp: ["4:00 from 2026-11 by 2027-11-30"] });
    expect(to("-6")).toMatchObject({ total: "0:00", makeUp: [] });
    expect(to("-7")).toMatchObject({ total: "0:00", owed: [] });
  });
  it("takes time off away down to 0 and no further", () => {
    expect(
      owed({
        months: [closed("2026-11", part("+1"))],
        corrections: [correct("2026-12-10", "time_off", "-3")],
      }),
    ).toMatchObject({ total: "0:00", lines: ["month 2026-11 1:00", "correction fix -1:00"] });
  });
  it("fills the other side first", () => {
    const corrections = [correct("2026-12-10", "time_off", "+3", "2027-02-28")];
    expect(owed({ months: [closed("2026-11", part("-4"))], corrections })).toMatchObject({
      makeUp: ["1:00 from 2026-11 by 2027-11-30"],
      owed: [],
      most: "0:00",
      paid: [],
    });
    expect(
      owed({
        months: [closed("2026-11", part("+1"))],
        corrections: [correct("2026-12-10", "make_up", "+3")],
      }),
    ).toMatchObject({ owed: [], makeUp: ["2:00 from 2026-12 by 2027-12-31"] });
  });
  it("is not swallowed by hours that lapsed when the contract ended", () => {
    const corrections = [correct("2026-12-22", "time_off", "+3")];
    const input = { ending: "2026-12-20", corrections };
    const lines = ["month 2026-11 -6:00", "lapsed 2026-12-20 6:00", "correction fix 3:00"];
    expect(
      owed({ ...input, today: "2026-12-22", months: [...short, open("2026-12", part("0"))] }),
    ).toMatchObject({ owed: ["3:00 by null"], lines });
    expect(
      owed({ ...input, today: "2027-01-05", months: [...short, closed("2026-12", part("0"))] }),
    ).toMatchObject({ owed: ["3:00 by null"], lines });
  });
  it("is not swallowed by hours past their date", () => {
    const on = (day: string, last: OwedMonth) =>
      owed({
        today: "2027-12-05",
        months: [...short, last],
        corrections: [correct(day, "time_off", "+3", "2028-04-30")],
      });
    const lapsed = {
      owed: ["3:00 by 2028-04-30"],
      lines: ["month 2026-11 -6:00", "lapsed 2027-11-30 6:00", "correction fix 3:00"],
    };
    expect(on("2027-12-02", open("2027-11", part("0")))).toMatchObject(lapsed);
    expect(on("2027-12-02", closed("2027-11", part("0")))).toMatchObject(lapsed);
    expect(on("2027-11-30", open("2027-11", part("0")))).toMatchObject({
      owed: [],
      lines: ["month 2026-11 -6:00", "correction fix 3:00", "lapsed 2027-11-30 3:00"],
    });
  });
});

it("takes off the time owed for the hours paid, the asked-about ones first only when answering", () => {
  // 2 h worked that give back 3 h, and 1 h asked about that gives back 1 h.
  const entries = [
    { minutes: 180, workedMinutes: 120, backMinutesPerHour: 90, fullTime: true, waiting: false },
    { minutes: 60, workedMinutes: 60, backMinutesPerHour: 60, fullTime: true, waiting: true },
  ];
  expect(payrollPreview(entries, 60, true, 2026).removed).toBe(60);
  expect(payrollPreview(entries, 60, false, 2026).removed).toBe(90);
  expect(payrollPreview(entries, 150, true, 2026).removed).toBe(195);
  expect(payrollPreview(entries, 180, false, 2026).removed).toBe(240);
});
