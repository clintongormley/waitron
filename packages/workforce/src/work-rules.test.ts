import { getCountryPack } from "@waitron/country-packs";
import { describe, expect, it } from "vitest";
import { rulesOn } from "./work-rules.js";
import type { RuleDifferences, WorkRulesData } from "./work-rules.js";

const country = getCountryPack("ES")!.work!;
const figures = country.profileStart;
type Contract = WorkRulesData["contracts"][number];
type Terms = Contract["terms"][number];

const terms = (id: string, startsOn: string, more: Partial<Terms> = {}): Terms => ({
  id,
  startsOn,
  fullTime: true,
  minutesPerWeek: 2400,
  profileId: "bar",
  differences: {},
  ...more,
});
const contract = (employmentId: string, startDate: string, more: Partial<Contract> = {}) => ({
  personId: "ana",
  employmentId,
  startDate,
  endDate: null,
  terms: [terms(`${employmentId}-1`, startDate)],
  ...more,
});
/** The profile "Bar" starts on 1 March with 9 hours a day and has 8 from 1 June. */
const data = (...contracts: Contract[]): WorkRulesData => ({
  profiles: [
    { id: "other", name: "Other", versions: [{ startsOn: "2026-01-01", figures }] },
    {
      id: "bar",
      name: "Bar",
      versions: [
        { startsOn: "2026-06-01", figures: { ...figures, maxDayMinutes: 480, noticeDays: 7 } },
        { startsOn: "2026-03-01", figures },
      ],
    },
  ],
  contracts,
  limits: [],
  breakRule: country.breakRule,
});
const withDifferences = (differences: RuleDifferences) =>
  data(
    contract("first", "2026-01-01", { terms: [terms("first-1", "2026-01-01", { differences })] }),
  );

describe("rulesOn", () => {
  it("has nothing for somebody without a contract", () => {
    expect(rulesOn(data(contract("first", "2026-01-01")), "hugo", "2026-02-01")).toBeNull();
  });

  it("has nothing before the first day or after the last", () => {
    const rules = data(contract("first", "2026-02-10", { endDate: "2026-02-20" }));
    const found = ["2026-02-09", "2026-02-10", "2026-02-20", "2026-02-21"].map(
      (day) => rulesOn(rules, "ana", day)?.termsId ?? null,
    );
    expect(found).toEqual([null, "first-1", "first-1", null]);
  });

  it("takes a change from its own day", () => {
    const later = terms("later", "2026-04-15", { fullTime: false, minutesPerWeek: 1200 });
    const rules = data(
      contract("first", "2026-01-01", { terms: [later, terms("early", "2026-01-01")] }),
    );
    const on = (day: string) => {
      const { employmentId, termsId, fullTime, minutesPerWeek } = rulesOn(rules, "ana", day)!;
      return { employmentId, termsId, fullTime, minutesPerWeek };
    };
    const before = {
      employmentId: "first",
      termsId: "early",
      fullTime: true,
      minutesPerWeek: 2400,
    };
    const after = {
      employmentId: "first",
      termsId: "later",
      fullTime: false,
      minutesPerWeek: 1200,
    };
    expect(["2026-04-14", "2026-04-15", "2026-04-16"].map(on)).toEqual([before, after, after]);
  });

  it("keeps two contracts, one after the other, apart", () => {
    const rules = data(
      contract("second", "2026-05-01"),
      contract("first", "2026-01-01", { endDate: "2026-04-30" }),
    );
    expect(rulesOn(rules, "ana", "2026-04-30")?.employmentId).toBe("first");
    expect(rulesOn(rules, "ana", "2026-05-01")?.employmentId).toBe("second");
  });

  it("uses the profile's first version for a contract older than the profile", () => {
    const rules = data(contract("first", "2025-01-01"));
    expect(rulesOn(rules, "ana", "2025-01-01")?.figures).toEqual(figures);
  });

  it("lets a changed profile reach a rule the person did not change, and only that", () => {
    const rules = withDifferences({ maxDayMinutes: 600 });
    const on = (day: string) => {
      const { figures, source } = rulesOn(rules, "ana", day)!;
      return [figures?.maxDayMinutes, figures?.noticeDays, source("maxDayMinutes")];
    };
    const person = { kind: "person", profileName: "Bar" };
    expect(on("2026-05-31")).toEqual([600, null, { ...person, profileFigure: 540 }]);
    expect(on("2026-06-01")).toEqual([600, 7, { ...person, profileFigure: 480 }]);
  });

  it("switches a rule off for one person, or on where the profile has it off", () => {
    const { figures, source } = rulesOn(
      withDifferences({ maxDayMinutes: null, noticeDays: 3 }),
      "ana",
      "2026-05-01",
    )!;
    expect(figures).toMatchObject({ maxDayMinutes: null, noticeDays: 3, minRestMinutes: 720 });
    const person = { kind: "person", profileName: "Bar" };
    expect(source("maxDayMinutes")).toEqual({ ...person, profileFigure: 540 });
    expect(source("noticeDays")).toEqual({ ...person, profileFigure: null });
    expect(source("minRestMinutes")).toEqual({ kind: "profile", name: "Bar" });
  });

  it("has no figures without a profile", () => {
    const own = terms("own", "2026-01-01", { profileId: null, differences: { noticeDays: 3 } });
    const { figures, minutesPerWeek, source } = rulesOn(
      data(contract("first", "2026-01-01", { terms: [own] })),
      "ana",
      "2026-05-01",
    )!;
    expect({ figures, minutesPerWeek }).toEqual({ figures: null, minutesPerWeek: 2400 });
    expect(source("maxWeekMinutes")).toEqual({ kind: "contract" });
    expect(source("noticeDays")).toEqual({
      kind: "person",
      profileFigure: null,
      profileName: null,
    });
  });
});
