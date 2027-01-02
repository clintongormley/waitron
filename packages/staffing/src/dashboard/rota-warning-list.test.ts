import { validateRoster } from "@waitron/workforce/roster-validation";
import { warningList } from "./rota-warning-list.js";
import { chosenShow } from "./rota-model.js";
import { setLocale } from "@waitron/dashboard-kit";
import { render } from "lit";
import { expect, it } from "vitest";
import { booked, barProfile, rotaWeek, workRules } from "../testing/rota-fixture.js";
import { publishIssues } from "./publish-dialog.js";

it("lists each name once in alphabetical order with rule warnings before a single entry for a double booking", () => {
  const week = rotaWeek();
  week.shifts[1]!.personId = "ana";
  const daily = {
    kind: "exceeds_daily_max" as const,
    businessDay: "2026-12-01",
    plannedMinutes: 600,
    maxMinutes: 540,
    source: barProfile,
  };
  const host = document.createElement("div");
  render(
    publishIssues(week, [
      { ...daily, personId: "marc", businessDay: "2026-12-02" },
      { ...daily, personId: "ana", businessDay: "2026-12-02" },
      { ...daily, personId: "ana" },
      {
        kind: "exceeds_weekly_max",
        personId: "ana",
        weekStart: week.week,
        plannedMinutes: 2460,
        maxMinutes: 2400,
        source: { kind: "contract" },
      },
      {
        kind: "rest_too_short",
        personId: "ana",
        businessDay: "2026-12-07",
        shiftId: "next",
        previousShiftId: "late",
        startsAt: "2026-12-07T08:00:00Z",
        startsOffsetMinutes: 60,
        restMinutes: 600,
        requiredMinutes: 720,
        source: barProfile,
      },
    ]),
    host,
  );
  const names = [...host.querySelectorAll("strong")];
  expect(names.map((n) => n.textContent)).toEqual(["Ana", "Marc"]);
  const lines = names[0]!.nextElementSibling!.querySelectorAll("li");
  expect([...lines].map((line) => line.textContent)).toEqual([
    "1 h over. Contract: 40 h.",
    "10 h planned on Tue. Bar: at most 9 h.",
    "10 h planned on Wed. Bar: at most 9 h.",
    "10 h rest before Mon 7 Dec 09:00. Bar: at least 12 h.",
    expect.stringContaining("also working"),
  ]);
});

it("lists Nuria before \u00d1aki in Spanish", ({ onTestFinished }) => {
  onTestFinished(() => setLocale("en"));
  setLocale("es");
  const week = rotaWeek();
  week.people.find(({ personId }) => personId === "ana")!.name = "\u00d1aki";
  week.people.find(({ personId }) => personId === "marc")!.name = "Nuria";
  const long = {
    kind: "exceeds_daily_max" as const,
    businessDay: "2026-12-01",
    plannedMinutes: 600,
    maxMinutes: 540,
    source: barProfile,
  };
  const host = document.createElement("div");
  render(
    publishIssues(week, [
      { ...long, personId: "ana" },
      { ...long, personId: "marc" },
    ]),
    host,
  );
  const names = [...host.querySelectorAll("strong")].map((name) => name.textContent);
  expect(names).toEqual(["Nuria", "\u00d1aki"]);
});

it("counts the whole week for people shown in the selected area, including clashes elsewhere", () => {
  const week = rotaWeek();
  const restaurant = week.areas[1]!.area;
  const shift = { ...week.shifts[0]!, area: restaurant };
  week.shifts.push(
    { ...shift, shiftId: "second" },
    { ...shift, shiftId: "third", personId: "ibra" },
  );
  week.absences.push(booked("ibra", shift.businessDay));
  const host = document.createElement("div");
  const kitchen = warningList(week, [], chosenShow(week, undefined));
  expect(kitchen.count).toBe(1);
  render(kitchen.list, host);
  expect(host.textContent).toContain("Restaurant");
  expect(host.textContent).not.toContain("Ibra");
  expect(host.querySelectorAll("li")).toHaveLength(1);
  const everyone = warningList(week, [], undefined, {
    around: [],
    by: "role",
    shift: () => {},
    hours: () => {},
  });
  expect(everyone.count).toBe(2);
  render(everyone.list, host);
  expect(host.textContent).toContain("Ibra");
  expect(host.querySelectorAll("li")).toHaveLength(2);
  expect([...host.querySelectorAll("a")].map((a) => a.pathname.split("/").at(-1))).toEqual([
    "filled",
    "third",
  ]);
});

it("dates split shifts in the list even when the person can no longer be assigned", () => {
  const week = rotaWeek();
  week.people = week.people.filter((p) => p.personId !== "ana");
  Object.assign(week.shifts[0]!, { inactiveName: "Ana" });
  const host = document.createElement("div");
  render(
    publishIssues(week, [
      {
        kind: "split_not_allowed",
        personId: "ana",
        businessDay: "2026-12-01",
        shiftId: "filled",
        source: barProfile,
      },
    ]),
    host,
  );
  week.absences.push(booked("ana", "2026-12-01"));
  expect(warningList(week, [], chosenShow(week, undefined)).count).toBe(0);
  const group = host.querySelector(".person-warnings")!;
  expect.soft(group.querySelector("strong")!.textContent).toBe("Ana");
  expect(group.querySelector("li")!.textContent).toContain(
    "Tue 1 Dec · 09:00–\u206017:00 · Kitchen · Split shift.",
  );
});

it("identifies the shift for a stretch, night work and a contract date at publication", () => {
  const week = rotaWeek();
  week.people[0]!.contractOutsideWeek = true;
  week.people[0]!.contractedMinutes = null;
  const shift = {
    personId: "ana",
    businessDay: "2026-12-01",
    shiftId: "filled",
    source: barProfile,
  };
  const host = document.createElement("div");
  render(
    publishIssues(week, [
      { ...shift, kind: "stretch_too_long", minutes: 480, mostMinutes: 300 },
      { ...shift, kind: "night", minutes: 75, startMinute: 1320, endMinute: 615 },
      { ...shift, kind: "outside_contract", source: { kind: "contract" }, startsOn: "2099-02-01" },
    ]),
    host,
  );
  expect(host.querySelector(".missing")).toBeNull();
  const prefix = "Tue 1 Dec · 09:00–\u206017:00 · Kitchen · ";
  expect([...host.querySelectorAll(".person-warnings li")].map((li) => li.textContent)).toEqual([
    prefix + "8 h without a gap. Bar: at most 5 h.",
    prefix + "1 h 15 min at night, 22:00–\u206010:15. Bar.",
    prefix + "Contract starts on 1\u00a0Feb 2099.",
  ]);
});

it("dates a repeated rule and wish once each in the list and at publication", () => {
  const week = rotaWeek();
  week.shifts.push(
    ...["2026-12-03", "2026-12-02"].map((businessDay) => ({
      ...week.shifts[0]!,
      shiftId: businessDay,
      businessDay,
      startsAt: businessDay + "T08:00:00Z",
      endsAt: businessDay + "T16:00:00Z",
    })),
  );
  const data = workRules(null, {});
  const limit = {
    personId: "ana",
    weekdays: [2, 3, 4],
    startsAt: null,
    endsAt: null,
    fromDate: null,
    untilDate: null,
  };
  data.limits = [
    { ...limit, id: "days", kind: "cannot" },
    { ...limit, id: "wish", kind: "prefers_not", weekdays: [2, 3] },
  ];
  const breaches = validateRoster(week.shifts, { data, weeks: [week.week], clock: data.clock });

  const later = {
    ...week.shifts[0]!,
    shiftId: "late",
    startsAt: "2026-12-01T18:00:00Z",
    endsAt: "2026-12-01T20:00:00Z",
  };
  week.shifts.push(later);
  const sameDay = breaches.filter((b) => b.kind === "limit" && b.shiftId === "filled");
  breaches.unshift(...sameDay.map((b) => ({ ...b, shiftId: later.shiftId })));
  const opened: string[] = [];
  const actions = {
    around: [],
    by: "role" as const,
    shift: (id: string) => opened.push(id),
    hours: () => {},
  };
  const warnings = warningList(week, breaches, undefined, actions);
  expect(warnings.count).toBe(2);
  for (const list of [warnings.list, publishIssues(week, breaches)]) {
    const host = document.createElement("div");
    render(list, host);
    const links = host.querySelectorAll("a");
    expect(links).toHaveLength(list === warnings.list ? 5 : 0);
    if (list === warnings.list) {
      expect(links[0]!.pathname).toContain("/shift/filled");
      expect(links[3]!.pathname).toContain("/shift/filled");
      expect(links[1]!.pathname).toContain("/shift/2026-12-02");
      links[1]!.click();
      expect(opened).toEqual(["2026-12-02"]);
    }
    expect([...host.querySelectorAll(".person-warnings li")].map((li) => li.textContent)).toEqual([
      "Cannot work Tuesday to Thursday · Tue\u00a01, Wed\u00a02 and Thu\u00a03\u00a0Dec",
      "Prefers not to work on Tuesdays and Wednesdays · Tue\u00a01 and Wed\u00a02\u00a0Dec",
    ]);
  }
});

it("marks and names the first day over the weekly limit after unpaid breaks", () => {
  const week = rotaWeek();
  week.breakRule = { minutes: 30, overMinutes: 360, counts: false };
  week.shifts[2]!.personId = "ana";
  week.shifts.reverse();
  const { brokenDays, list } = warningList(week, [
    {
      kind: "exceeds_weekly_max",
      personId: "ana",
      weekStart: week.week,
      plannedMinutes: 900,
      maxMinutes: 450,
      source: { kind: "contract" },
    },
  ]);
  const host = document.createElement("div");
  render(list, host);
  expect(brokenDays).toEqual(new Set(["2026-12-02"]));
  expect(host.querySelector("li")!.textContent).toContain("Wed 2 Dec");
});

it("opens a displayed shift in its card’s week even when its business day is Sunday before", () => {
  const week = rotaWeek();
  week.shifts[0]!.businessDay = "2026-11-29";
  week.absences.push(booked("ana", "2026-11-29"));
  const host = document.createElement("div");
  const opened: string[] = [];
  const warnings = warningList(week, [], undefined, {
    around: [],
    by: "role",
    shift: (_, monday) => opened.push(monday),
    hours: () => {},
  });
  render(warnings.list, host);
  const link = host.querySelector("a")!;
  link.click();
  expect(opened).toEqual([week.week]);
  expect(link.pathname).toContain(`/week/${week.week}/`);
});

it("links daily hours to the first shift of the day and leaves monthly hours plain", () => {
  const week = rotaWeek();
  week.shifts.unshift({
    ...week.shifts[0]!,
    shiftId: "later",
    startsAt: "2026-12-01T18:00:00Z",
    endsAt: "2026-12-01T20:00:00Z",
  });
  const host = document.createElement("div");
  render(
    warningList(
      week,
      [
        {
          kind: "full_time_month",
          personId: "ana",
          weekStart: week.week,
          month: "2026-12",
          minutes: 9600,
          fullTimeMinutes: 9600,
        },
        {
          kind: "exceeds_daily_max",
          personId: "ana",
          businessDay: "2026-12-01",
          plannedMinutes: 600,
          maxMinutes: 540,
          source: barProfile,
        },
      ],
      undefined,
      { around: [], by: "role", shift: () => {}, hours: () => {} },
    ).list,
    host,
  );
  expect(host.querySelectorAll("li")).toHaveLength(2);
  expect.soft(host.querySelector("button")).toBeNull();
  expect(host.querySelector("a")?.pathname).toContain("/shift/filled");
});
