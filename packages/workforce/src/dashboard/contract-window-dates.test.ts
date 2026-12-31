import { expect, it } from "vitest";
import { contractFor, datedContract, withTerms } from "./contract-window-dates.js";

const january = {
  id: "first",
  startsOn: "2026-01-01",
  fullTime: true,
  minutesPerWeek: 2400,
  profileId: "floor",
  differences: { minRestMinutes: 600 },
};
const february = {
  ...january,
  id: "second",
  startsOn: "2026-02-01",
  minutesPerWeek: 2160,
  differences: { minRestMinutes: 720 },
};
const march = { ...january, id: "third", startsOn: "2026-03-01", minutesPerWeek: 1440 };
const contract = {
  id: "one",
  startDate: january.startsOn,
  endDate: null,
  terms: [january, february, march],
};

it("shows the current contract, then the next in a gap, then the last after both end", () => {
  const first = { ...contract, endDate: "2026-01-31", terms: [january] };
  const last = {
    ...contract,
    id: "two",
    startDate: march.startsOn,
    endDate: "2026-03-31",
    terms: [march],
  };
  expect(contractFor([first, last], "2026-01-31")).toEqual({ index: 0, current: true });
  expect(contractFor([first, last], "2026-02-01")).toEqual({ index: 1, current: false });
  expect(contractFor([first, last], "2026-04-01")).toEqual({ index: 1, current: false });
});

it("keeps the terms covering a moved start and includes changes on the last day", () => {
  expect(datedContract(contract, "2026-02-15", "2026-03-01").terms).toEqual([
    { ...february, startsOn: "2026-02-15" },
    march,
  ]);
  expect(datedContract(contract, "2025-12-01", "2026-02-28").terms).toEqual([
    { ...january, startsOn: "2025-12-01" },
    february,
  ]);
  expect(contract.terms[0]?.startsOn).toBe("2026-01-01");
});

it("carries the differences in force on the chosen day, including same-day corrections", () => {
  const edit = { fullTime: false, minutesPerWeek: 1200, profileId: null };
  expect(withTerms(contract, "2026-02-10", edit).terms).toEqual([
    january,
    february,
    { ...february, ...edit, id: null, startsOn: "2026-02-10" },
    march,
  ]);
  expect(withTerms(contract, "2026-02-01", edit).terms).toEqual([
    january,
    { ...february, ...edit },
    march,
  ]);
});
