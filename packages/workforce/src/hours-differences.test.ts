import { expect, it } from "vitest";
import { hoursDifferences } from "./hours-differences.js";

const date = "2026-12-29";
const at = (time: string) => date + "T" + time + ":00Z";
const planned = (start: string, end: string) => ({
  startsAt: at(start),
  endsAt: at(end),
  startsOffsetMinutes: 0,
  endsOffsetMinutes: 0,
});
const session = (start: string, end: string) => ({
  workDate: date,
  startedAt: at(start),
  endedAt: at(end),
});
const lunch = planned("12:00", "16:30");
const dinner = planned("19:00", "22:00");
const now = Date.parse(at("23:00"));

it("counts breaks inside each shift but leaves out the gap between lunch and dinner", () => {
  const first = { ...session("12:00", "13:00"), workedMinutes: 45, breakMinutes: 15 };
  const days = hoursDifferences({
    rota: [lunch, dinner],
    sessions: [first, session("14:00", "17:10"), session("19:00", "22:40")],
    now,
  });
  expect(days[date]).toMatchObject({
    plannedMinutes: 450,
    clockedMinutes: 530,
    shifts: [
      { plannedMinutes: 270, clockedMinutes: 310, differences: [{ kind: "longer", minutes: 40 }] },
      { plannedMinutes: 180, clockedMinutes: 220, differences: [{ kind: "longer", minutes: 40 }] },
    ],
  });
});

it.each([
  ["12:09", "16:21", []],
  [
    "12:10",
    "16:20",
    [
      { kind: "late", minutes: 10 },
      { kind: "early", minutes: 10 },
    ],
  ],
  [
    "12:10",
    "16:50",
    [
      { kind: "late", minutes: 10 },
      { kind: "longer", minutes: 10 },
    ],
  ],
  ["11:51", "16:30", []],
  ["12:01", "12:01", [{ kind: "shorter", minutes: 270 }]],
] as const)("compares %s to %s with lunch", (start, end, differences) => {
  expect(
    hoursDifferences({ rota: [lunch], sessions: [session(start, end)], now })[date]?.shifts[0]
      ?.differences,
  ).toEqual(differences);
});

it("chooses the greater overlap even when clock-in is during lunch", () => {
  expect(
    hoursDifferences({ rota: [lunch, dinner], sessions: [session("16:00", "21:00")], now })[date]
      ?.shifts,
  ).toMatchObject([
    { rota: lunch, clockedMinutes: 0, differences: [] },
    { rota: dinner, clockedMinutes: 300 },
  ]);
});

it.each([
  ["11:50", "12:00", []],
  ["12:20", "13:00", [{ kind: "late", minutes: 20 }]],
  ["12:20", "17:00", []],
] as const)("matches an open shift from %s at %s", (start, current, differences) => {
  expect(
    hoursDifferences({
      rota: [lunch],
      sessions: [],
      open: [{ eventAt: at(start), offsetMinutes: 0 }],
      now: Date.parse(at(current)),
    })[date]?.shifts,
  ).toMatchObject([{ rota: lunch, differences }]);
});

it("keeps an overnight match on the date clocked in", () => {
  const night = { ...planned("22:00", "02:00"), startsAt: "2026-12-28T22:00:00Z" };
  const days = hoursDifferences({ rota: [night], sessions: [session("00:10", "02:00")], now });
  expect(Object.keys(days)).toEqual([date]);
  expect(days[date]?.shifts[0]?.differences).toEqual([{ kind: "late", minutes: 130 }]);
});

it("reserves unplanned warnings for a person with a published rota that month", () => {
  const sessions = [session("09:00", "10:00")];
  expect(hoursDifferences({ rota: [], sessions, now })[date]?.shifts[0]?.differences).toEqual([]);
  expect(hoursDifferences({ rota: [lunch], sessions, now })[date]?.shifts[0]?.differences).toEqual([
    { kind: "unplanned" },
  ]);
});

it("waits for the end of the shift and respects leave and outstanding questions", () => {
  const base = { rota: [lunch], sessions: [], now };
  for (const options of [
    { now: Date.parse(at("16:29")) },
    { leave: new Set([date]) },
    { waiting: new Set([date]) },
  ])
    expect(hoursDifferences({ ...base, ...options })[date]?.shifts[0]?.differences).toEqual([]);
});

it("shares the shift wording with Approvals", async () => {
  const { hoursDifferenceText } = await import("./hours-ui/strings.js");
  expect(hoursDifferenceText("en-GB", { kind: "late", minutes: 25 })).toBe("25 min late");
  expect(hoursDifferenceText("en-GB", { kind: "no-show" })).toBe("No-show");
});

it("does not round a difference below ten minutes up to the warning threshold", () => {
  const justUnder = {
    workDate: date,
    startedAt: date + "T12:09:59Z",
    endedAt: date + "T16:20:01Z",
  };
  const slightlyLonger = { ...session("19:00", "22:00"), endedAt: date + "T22:09:59Z" };
  const day = hoursDifferences({
    rota: [lunch, dinner],
    sessions: [justUnder, slightlyLonger],
    now,
  })[date]!;
  expect(day.shifts.map((s) => s.differences)).toEqual([[], []]);
});

it("shows only shorter for clock-in and clock-out in the same displayed minute", () => {
  const seconds = { ...session("12:01", "12:01"), endedAt: date + "T12:01:51Z" };
  const day = hoursDifferences({ rota: [lunch], sessions: [seconds], now })[date]!;
  expect(day.shifts[0]?.differences).toEqual([{ kind: "shorter", minutes: 270 }]);
});

it("keeps a missed dinner distinct from one covered by an open shift", () => {
  const base = { rota: [lunch, dinner], now };
  const missed = hoursDifferences({ ...base, sessions: [session("12:00", "16:30")] });
  expect(missed[date]?.shifts[1]?.differences).toEqual([{ kind: "no-show" }]);
  const open = hoursDifferences({
    ...base,
    sessions: [],
    open: [{ eventAt: at("12:00"), offsetMinutes: 0 }],
  });
  expect(open[date]?.shifts[1]?.differences).toEqual([]);
});

it("matches an open shift ten minutes before midnight to the next date", () => {
  const night = planned("00:00", "06:00");
  const days = hoursDifferences({
    rota: [night],
    now,
    sessions: [],
    open: [{ eventAt: "2026-12-28T23:50:00Z", offsetMinutes: 0 }],
  });
  expect(days["2026-12-28"]?.shifts).toMatchObject([{ rota: night, differences: [] }]);
  expect(days[date]).toBeUndefined();
});

it("leaves an open clocking unmatched when the next shift is another day away", () => {
  const future = { ...lunch, startsAt: "2026-12-30T12:00:00Z", endsAt: "2026-12-30T16:30:00Z" };
  const days = hoursDifferences({
    rota: [future, lunch],
    sessions: [],
    open: [{ eventAt: at("19:00"), offsetMinutes: 0 }],
    now,
  });
  expect(days[date]?.shifts.at(-1)).toMatchObject({ plannedMinutes: 0, differences: [] });
  expect(days["2026-12-30"]?.plannedMinutes).toBe(270);
});

const afternoon = planned("12:00", "16:00");
const evening = planned("16:00", "20:00");

it.each([
  ["20:00", 480, []],
  ["17:00", 300, [{ kind: "early", minutes: 180 }]],
] as const)(
  "compares one continuous clocking until %s against both adjoining shifts",
  (end, clockedMinutes, differences) => {
    const day = hoursDifferences({
      rota: [afternoon, evening],
      sessions: [session("12:00", end)],
      now,
    })[date];
    expect(day).toMatchObject({
      plannedMinutes: 480,
      clockedMinutes,
      shifts: [{ rota: afternoon, adjoining: [evening], differences }],
    });
  },
);

it("keeps a half-hour rota gap even when worked through", () => {
  const later = planned("16:30", "20:00");
  const day = hoursDifferences({
    rota: [afternoon, later],
    sessions: [session("12:00", "20:00")],
    now,
  })[date];
  expect(day?.shifts).toMatchObject([
    { rota: afternoon, differences: [{ kind: "longer", minutes: 240 }] },
    { rota: later, differences: [] },
  ]);
});

it("keeps separate clockings at the exact join separate", () => {
  const day = hoursDifferences({
    rota: [afternoon, evening],
    sessions: [session("12:00", "16:00"), session("16:00", "17:00")],
    now,
  })[date];
  expect(day?.shifts).toMatchObject([
    { rota: afternoon, differences: [] },
    { rota: evening, differences: [{ kind: "early", minutes: 180 }] },
  ]);
});

it("keeps a late return visible after the first clocking runs over", () => {
  const day = hoursDifferences({
    rota: [afternoon, evening],
    sessions: [session("12:00", "16:05"), session("17:30", "20:00")],
    now,
  })[date];
  expect(day).toMatchObject({
    clockedMinutes: 395,
    shifts: [{ differences: [] }, { differences: [{ kind: "late", minutes: 90 }] }],
  });
});

it("keeps an early departure visible when the next clocking starts early", () => {
  const day = hoursDifferences({
    rota: [afternoon, evening],
    sessions: [session("12:00", "14:00"), session("15:55", "20:00")],
    now,
  })[date];
  expect(day).toMatchObject({
    clockedMinutes: 365,
    shifts: [{ differences: [{ kind: "early", minutes: 120 }] }, { differences: [] }],
  });
});

it("calls a zero-minute shift before a rota shift unplanned", () => {
  const input = { rota: [lunch], sessions: [session("11:00", "11:00")], now };
  const shifts = hoursDifferences(input)[date]!.shifts;
  const visit = shifts.find(({ startedAt }) => startedAt !== null)!;
  expect(visit).toMatchObject({ clockedMinutes: 0, differences: [{ kind: "unplanned" }] });
});
