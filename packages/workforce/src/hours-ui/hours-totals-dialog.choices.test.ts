import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import "@waitron/ui/src/components/wt-button.js";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import { totalsContent } from "./hours-totals-dialog.js";

type Data = Parameters<typeof totalsContent>[0];
type Run = Data["runs"][number];

afterEach(cleanup);

const year: Run["year"] = {
  since: null,
  workedMinutes: 6000,
  rotaMinutes: 0,
  withoutHoursMinutes: 0,
  withoutHoursRotaMinutes: 0,
  rotaUntil: null,
  contractMinutes: 6000,
  differenceMinutes: 0,
  beforeMinutes: null,
  closedMinutes: 0,
  openMonths: [],
  yearClosed: null,
  yearOpenMonths: [],
  toleranceBasisPoints: null,
  holidayBalanceKnown: true,
  contractHolidayDays: 0,
  holidayDays: 0,
  holidayLeftMinutes: 0,
  mostMinutes: null,
  past: false,
};
const holidays: Run["holidays"] = {
  year: 2026,
  forYear: 5,
  taken: 0,
  booked: 0,
  payroll: 0,
  corrected: 0,
  cameIn: [],
  correctedSince: [],
  left: 5,
  earlier: [],
  unknown: null,
  by: "2026-12-31",
};
const owed: Run["owed"] = {
  totalMinutes: 0,
  owed: [],
  makeUp: [],
  lines: [],
  monthEnd: null,
  question: null,
  forPayroll: { startMinutes: 0, mostMinutes: 0, canAddSeparately: false },
};
const contract = (employmentIds: string[], change: Partial<Run>): Run => ({
  employmentIds,
  startsOn: "2026-09-01",
  ending: null,
  countFrom: "2026-09-01",
  payrollHolidayDays: 0,
  correctionDays: { 2026: 5 },
  year,
  holidays,
  owed,
  ...change,
});
const payrollLine = (id: string, minutes: number) =>
  ({ kind: "payroll", id, month: "2026-11", minutes }) as Run["owed"]["lines"][number];

/** Left the kitchen on 20 November with 2 hours owed; works in the bar since 1 December. */
const kitchen = contract(["kitchen", "kitchen-renewed"], {
  ending: "2026-11-20",
  owed: { ...owed, totalMinutes: 120, lines: [payrollLine("kitchen-hours", -60)] },
  removable: [
    { id: "kitchen-hours", month: "2026-11", minutes: 60, days: null, holidayYear: null },
  ],
});
const bar = contract(["bar"], {
  startsOn: "2026-12-01",
  countFrom: "2026-12-01",
  owed: {
    ...owed,
    totalMinutes: -90,
    question: { minutes: 210, months: ["2026-10", "2026-11"], reduced: false },
    forPayroll: { startMinutes: 210, mostMinutes: 210, canAddSeparately: true },
  },
});
const month: Data["month"] = {
  month: "2026-12",
  workedMinutes: 600,
  nightWorkedMinutes: 0,
  publicHolidayWorkedMinutes: 0,
  rotaUntil: null,
  rotaMinutes: 0,
  contractMinutes: 540,
  publicHolidays: { days: 0, minutes: 0 },
  leave: [],
  differenceMinutes: 60,
  beforeCountFromMinutes: 0,
  withoutHoursMinutes: 0,
  withoutHoursRotaMinutes: 0,
  payrollMinutes: 0,
  payrollDays: 0,
};

async function totals(change: Partial<Data> = {}, { own = false, busy = false } = {}) {
  const calls: unknown[][] = [];
  const log =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push([name, ...args.filter((arg) => !(arg instanceof HTMLElement))]);
  const root = await mount("<div></div>");
  render(
    totalsContent(
      {
        personId: "ana",
        displayName: "Ana",
        today: "2026-12-10",
        canOpenContract: true,
        hasContract: true,
        yearWorkedMinutes: 6000,
        payroll: { month: "2026-12", payableDuringContract: false },
        month,
        runs: [bar, kitchen],
        ...change,
      },
      "en-GB",
      "Total difference",
      own,
      {
        correct: (run, _opener, days) => calls.push(["correct", run.employmentIds, days]),
        add: (run, _opener, answers) => calls.push(["add", run.employmentIds, answers]),
        remove: log("remove"),
        keep: log("keep"),
        busy,
      },
    ),
    root,
  );
  const sums = [...root.querySelectorAll("wt-sum-lines")];
  await Promise.all(sums.map((sum) => sum.updateComplete));
  const cards = [...root.querySelectorAll("wt-card")].map((card) => ({
    title: card.querySelector('[slot="header"]')!.textContent.trim(),
    text: card.textContent.replace(/\s+/g, " ").trim(),
    sum: card.querySelector("wt-sum-lines"),
    buttons: [card, ...[...card.querySelectorAll("wt-sum-lines")].map((sum) => sum.shadowRoot!)]
      .flatMap((within) => [...within.querySelectorAll("wt-button")])
      .map((button) => ({ button, label: button.textContent.trim() })),
  }));
  const buttons = cards.flatMap((card) => card.buttons);
  return { calls, cards, buttons, labels: buttons.map(({ label }) => label) };
}

it("sends every choice for the contract whose card it is on", async () => {
  const { calls, cards } = await totals();
  expect(cards.map(({ title, buttons }) => [title, ...buttons.map(({ label }) => label)])).toEqual([
    ["Contract ended", "Add to payroll…"],
    ["December 2026"],
    ["Hours to make up", "Add to payroll…", "Keep as time off", "Add to payroll…", "Correct…"],
    ["Holidays in 2026", "Correct…"],
    ["Hours in 2026"],
    ["Time off owed", "Correct…", "Remove"],
    ["Holidays in 2026", "Correct…"],
    ["Hours in 2026"],
  ]);
  expect(cards[0]!.text).toContain("Still owed: 2 h and 5 days of holiday");
  expect(cards[2]!.text).toContain("Pay 3 h 30 min from October and November, or give time off?");
  for (const { buttons } of cards) for (const { button } of buttons) button.click();
  expect(calls).toEqual([
    ["add", ["kitchen", "kitchen-renewed"], false],
    ["add", ["bar"], true],
    ["keep", "bar", ["2026-10", "2026-11"]],
    ["add", ["bar"], false],
    ["correct", ["bar"], false],
    ["correct", ["bar"], true],
    ["correct", ["kitchen", "kitchen-renewed"], false],
    ["remove", "kitchen-hours", "kitchen-renewed"],
    ["correct", ["kitchen", "kitchen-renewed"], true],
  ]);
});

it("offers nothing for payroll without a payroll month, and no choice at all on my own totals", async () => {
  const manager = await totals({ payroll: undefined });
  expect(manager.labels).toEqual(["Correct…", "Correct…", "Correct…", "Remove", "Correct…"]);
  expect(manager.cards[0]!.title).toBe("December 2026");
  expect((await totals({}, { own: true })).labels).toEqual([]);
});

it("stops every other choice while one is being saved", async () => {
  const { buttons } = await totals({}, { busy: true });
  expect(buttons).toHaveLength(9);
  for (const { button, label } of buttons)
    expect([label, label === "Keep as time off" ? button.loading : button.disabled]).toEqual([
      label,
      true,
    ]);
});

it("offers no settlement to somebody who left with nothing owed", async () => {
  const settled = { ...kitchen, owed, holidays: { ...holidays, left: 0 } };
  const { cards, labels } = await totals({ runs: [settled] });
  expect(cards.map(({ title }) => title)).not.toContain("Contract ended");
  expect(labels).not.toContain("Add to payroll…");
});

it("removes last year's paid days beside this year's sum, and this year's inside it", async () => {
  const removable = [
    { id: "last", month: "2026-11", minutes: null, days: 2, holidayYear: 2025 },
    { id: "this", month: "2026-11", minutes: null, days: 1, holidayYear: 2026 },
  ];
  const { calls, cards } = await totals({
    runs: [{ ...bar, removable, holidays: { ...holidays, payroll: 4, left: 1 } }],
  });
  const card = cards.find(({ title }) => title === "Holidays in 2026")!;
  expect(card.sum!.lines.map(({ label, value }) => [label, value])).toEqual([
    ["For 2026", "5 days"],
    ["On November’s payroll", "−1 day"],
    ["On payroll", "−3 days"],
  ]);
  expect(card.text).toContain("On November’s payroll 2 days Remove");
  for (const { button, label } of card.buttons) if (label === "Remove") button.click();
  expect(calls).toEqual([
    ["remove", "last", "bar"],
    ["remove", "this", "bar"],
  ]);
});

it("names a past month's difference apart from this month's, and a past year as over", async () => {
  const now = await totals();
  const past = await totals({
    today: "2027-01-10",
    runs: [{ ...bar, year: { ...year, workedMinutes: 5400 } }],
  });
  const names = ({ cards }: typeof now) =>
    ["December 2026", "Hours in 2026"].map(
      (name) => cards.find(({ title }) => title === name)!.sum!.totalLabel,
    );
  expect(names(now)).toEqual(["Difference at month end", "Left to work"]);
  expect(names(past)).toEqual(["Total difference", "Under the contract"]);
});
