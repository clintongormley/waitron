import { expect, it } from "vitest";
import { monthlyTips } from "./accountant-tips.js";

it("splits a refund from sales across a change of rule, on the day money went back", () => {
  const first = "2026-02-01";
  const change = "2026-02-15";
  const history = {
    rules: [
      { from: first, method: "hours" },
      { from: change, method: "equal" },
    ],
    members: [
      { personId: "ana", from: first, until: null },
      { personId: "marc", from: "2026-02-08", until: null },
    ],
  } as const;
  const sale = {
    departmentId: "deli",
    businessDay: "2026-02-03",
    day: "2026-02-03",
    history,
    choice: { ...history.rules[0], personIds: ["ana"] },
    minutes: new Map([["ana", 90]]),
    shares: new Map([["ana", 350]]),
  };
  const refund = { ...sale, businessDay: "2026-02-18", shares: new Map([["ana", -100]]) };
  const march = {
    ...sale,
    choice: { ...history.rules[1], personIds: ["ana"] },
    day: "2026-03-02",
    businessDay: "2026-03-02",
  };
  const february = { ...march, day: "2026-02-22", businessDay: "2026-02-22" };
  expect(monthlyTips([sale, refund, february, march], first, "2026-03-09")).toMatchObject([
    { first, last: "2026-02-14", method: "hours", cents: 350, minutes: 90 },
    { first: change, last: "2026-02-28", method: "hours", cents: -100, minutes: 0 },
    { first: change, last: "2026-02-28", method: "equal", cents: 350, minutes: 90 },
    { first: "2026-03-01", last: "2026-03-09", method: "equal", cents: 350, minutes: 90 },
  ]);
});
