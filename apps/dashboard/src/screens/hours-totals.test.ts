import { deferred } from "../../test/manager-hours-fixtures.js";
import { applyTokens } from "@waitron/ui";
import { tableSearchInput, PHONE_FONT, loadPhoneFont } from "@waitron/ui/src/test-helpers.js";
import { userEvent } from "vitest/browser";
import { render } from "lit";
import { beforeEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "../i18n/t.js";
import {
  balanceFigures,
  holidayFigures,
  totalsTable,
  totalsColumns,
  totalsPhoneRow,
} from "./hours-totals.js";

beforeEach(() => {
  const locale = currentLocale();
  setLocale("en-GB");
  return () => setLocale(locale);
});

const december = { year: 2026, left: 5, earlier: [], by: "2026-12-31", unknown: null };

function figures(today: string, holidays: Parameters<typeof holidayFigures>[1] = december) {
  const { cell, phone } = holidayFigures(today, holidays);
  const host = document.createElement("div");
  host.style.setProperty("--wt-color-warning", "rgb(170, 95, 0)");
  document.body.append(host);
  render(cell, host);
  const amber = Array.from(host.children)
    .filter((line) => getComputedStyle(line).color === "rgb(170, 95, 0)")
    .map((line) => line.textContent.replaceAll("\u00a0", " "));
  host.remove();
  return {
    lines: Array.from(host.children, (line) => line.textContent.replaceAll("\u00a0", " ")),
    amber,
    phone: phone.replaceAll("\u00a0", " "),
  };
}

it("warns exactly four weeks before the holiday deadline", () => {
  expect(figures("2026-12-02")).toEqual({ lines: ["5 days"], amber: [], phone: "" });
  expect(figures("2026-12-03")).toEqual({
    lines: ["5 days", "by 31 Dec 2026"],
    amber: ["5 days", "by 31 Dec 2026"],
    phone: "5 days of holiday left",
  });
});

it("shows each earlier year separately without counting its days twice", () => {
  const earlier = [
    { year: 2024, days: 1 },
    { year: 2025, days: 3 },
  ];
  const days = { ...december, earlier, left: 34 };
  expect(figures("2026-01-04", days)).toEqual({
    lines: ["30 days", "and 3 from 2025, 1 from 2024"],
    amber: ["and 3 from 2025, 1 from 2024"],
    phone: "3 days of holiday from 2025, 1 from 2024",
  });
  expect(figures("2026-12-03", days).phone).toBe(
    "30 days of holiday left, and 3 from 2025, 1 from 2024",
  );
});

it("withholds the year's figure and deadline until its starting balance is known", () => {
  expect(figures("2026-12-03", { ...december, unknown: 2026 })).toEqual({
    lines: ["Days left of 2026 not known"],
    amber: [],
    phone: "",
  });
});

const balance = {
  totalMinutes: 0,
  owed: [],
  makeUp: [],
  yearMinutes: 540,
  pastLimit: false,
  holidays: december,
  payrollHolidayDays: 0,
  payrollExtraMinutes: 0,
};

function text(content: unknown) {
  const host = document.createElement("div");
  render(content, host);
  return host.textContent.replace(/\s+/g, " ").trim();
}

it("keeps the annual difference and its units together", () => {
  const row = balanceFigures("2026-12-28", "2026-12", { ...balance, yearMinutes: 1280 });
  expect(row.year).toBe("+21\u00a0h\u00a020\u00a0min");
});

it("keeps the whole balance but warns only about the hours due, before holidays and the year", () => {
  const row = balanceFigures("2026-12-03", "2026-11", {
    ...balance,
    totalMinutes: 330,
    owed: [
      { minutes: 240, by: "2026-12-31" },
      { minutes: 90, by: "2027-01-31" },
    ],
    yearMinutes: -11400,
    pastLimit: true,
  });
  expect(text(row.phone)).toBe(
    "4 h off owed by 31 Dec · 5 days of holiday left · 190 h under in 2026",
  );
  expect(text(row.timeOff)).toBe("5 h 30 min 4 h by 31 Dec 2026");
  expect(text(row.year)).toBe("−190 h");
  expect(text(row.holidays)).toBe("5 days by 31 Dec 2026");
});

it("distinguishes hours to make up and uses the selected year even in January", () => {
  const row = balanceFigures("2027-01-04", "2026-12", {
    ...balance,
    holidays: { ...december, year: 2027, by: "2027-12-31" },
    totalMinutes: -360,
    makeUp: [{ month: "2026-01", minutes: 360, by: "2027-01-31" }],
    yearMinutes: 11400,
    pastLimit: true,
  });
  expect(text(row.timeOff)).toBe("6 h to make up by 31 Jan 2027");
  expect(text(row.phone)).toBe("6 h to make up by 31 Jan · 190 h over in 2026");
});

it("puts the payroll choice before the deadlines, unless a previous contract needs settling", () => {
  const active = { ...balance, totalMinutes: 210, payChoice: true };
  const row = balanceFigures("2026-12-28", "2026-12", active);
  const host = document.createElement("div");
  render(row.phone, host);
  expect(host.textContent).toContain("5\u00a0days");
  expect(text(row.phone)).toBe("Pay or time off? · 5 days of holiday left");
  expect(text(row.timeOff)).toBe("3 h 30 min Pay or time off?");
  const both = balanceFigures("2026-12-28", "2026-12", { ...active, endedDue: ["2026-12-10"] });
  expect(text(both.phone)).toBe("Contract ended");
  expect(text(both.timeOff)).toContain("Contract ended 10 Dec 2026");
  expect(text(both.holidays)).toBe("5 days by 31 Dec 2026");
});

it("replaces deadlines with the end date even when only holidays are left", () => {
  const row = balanceFigures("2026-12-28", "2026-12", {
    ...balance,
    ended: true,
    endedDue: ["2026-12-20"],
  });
  expect(text(row.timeOff)).toBe("— Contract ended 20 Dec 2026");
  expect(text(row.holidays)).toBe("5 days");
  expect(text(row.phone)).toBe("Contract ended");
});

it("leaves a quiet phone row when there is nothing to settle", () => {
  const row = balanceFigures("2026-12-02", "2026-12", balance);
  expect(text(row.phone)).toBe("");
  expect(text(row.timeOff)).toBe("—");
  expect(text(row.year)).toBe("+9 h");
});

const person = {
  personId: "p",
  name: "Diego Molina",
  workedMinutes: 8180,
  rotaMinutes: 960,
  nightWorkedMinutes: 0,
  publicHolidayWorkedMinutes: 0,
  hasContract: true,
  contractMinutes: 8400,
  differenceMinutes: 740,
  balance: { ...balance, holidays: { ...december, left: 0 } },
};

it("shows remaining rota time beside work and puts the signed difference opposite the name", () => {
  const row = totalsPhoneRow("2026-12-20", "2026-12", person);
  expect(text(row.title)).toBe("Diego Molina");
  expect(text(row.end)).toBe("+12 h 20 min");
  expect(text(row.detail)).toBe("136 h 20 min worked, 16 h on the rota");
});

it("shows today's warning under last month's work without a rota forecast", () => {
  const row = totalsPhoneRow("2026-12-20", "2026-11", {
    ...person,
    workedMinutes: 9126,
    rotaMinutes: 0,
    differenceMinutes: -360,
    balance,
  });
  expect(text(row.end)).toBe("−6 h");
  expect(text(row.detail)).toBe("152 h 6 min worked 5 days of holiday left");
});

it("keeps the worked time for someone without a contract", () => {
  const row = totalsPhoneRow("2026-12-20", "2026-12", {
    ...person,
    hasContract: false,
    workedMinutes: 9240,
    rotaMinutes: 0,
    differenceMinutes: null,
    balance: null,
  });
  expect(text(row.end)).toBe("No contract");
  expect(text(row.detail)).toBe("154 h worked");
});

it("distinguishes the rota forecast from worked time and keeps payroll details optional", () => {
  const row = {
    ...person,
    tips: 10120,
    nightWorkedMinutes: 65,
    publicHolidayWorkedMinutes: 155,
    balance: { ...balance, payrollExtraMinutes: 91, payrollHolidayDays: 2 },
  };
  const columns = totalsColumns("2026-12-20", "2026-12", true);
  const values = (hidden: boolean) =>
    columns
      .filter((c) => (c.choosable === "hidden") === hidden)
      .map((c) => [c.label, text(c.cell(row, { ancestorOnly: false }))]);
  expect(values(false)).toEqual([
    ["Name", "Diego Molina"],
    ["Worked", "136 h 20 min"],
    ["Contract", "140 h"],
    ["Difference at month end, with the rota", "+12 h 20 min"],
    ["Difference in 2026", "+9 h"],
    ["Time off owed today", "—"],
    ["Holidays left today", "5 days by 31 Dec 2026"],
    ["Tips", "€101.20"],
  ]);
  expect(values(true)).toEqual([
    ["Extra hours on payroll", "1 h 31 min"],
    ["Holiday days on payroll", "2"],
    ["Night hours", "1 h 5 min"],
    ["Hours on public holidays", "2 h 35 min"],
  ]);
});

it("shows work without inventing a contract, a difference or tips for a past month", () => {
  const row = {
    ...person,
    hasContract: false,
    contractMinutes: 0,
    differenceMinutes: null,
    balance: null,
  };
  const columns = totalsColumns("2026-12-20", "2026-11", false).filter(
    (c) => c.choosable !== "hidden",
  );
  expect(columns.map((c) => c.label)).toContain("Difference");
  expect(columns.map((c) => text(c.cell(row, { ancestorOnly: false })))).toEqual([
    "Diego Molina",
    "136 h 20 min",
    "No contract",
    "—",
    "—",
    "—",
    "—",
  ]);
});

it("shows dashes for contract and difference before hours count", () => {
  const row = { ...person, contractMinutes: 0, differenceMinutes: null };
  const columns = totalsColumns("2026-12-20", "2026-12", false);
  expect(columns.slice(2, 4).map((c) => text(c.cell(row, { ancestorOnly: false })))).toEqual([
    "—",
    "—",
  ]);
  expect(text(totalsPhoneRow("2026-12-20", "2026-12", row).end)).toBe("—");
});

it("lists people by name, filters by name and hides withheld tips", async ({ onTestFinished }) => {
  const host = document.createElement("div");
  applyTokens(host);
  host.style.width = "948px";
  document.body.append(host);
  onTestFinished(() => host.remove());

  const other = { ...person, name: "Alex Green", personId: "q" };
  const show = async (people: (typeof person & { tips?: number })[]) => {
    render(
      totalsTable({ today: "2026-12-20", people }, "2026-12", () => undefined),
      host,
    );
    const table = host.querySelector("wt-data-table")!;
    expect(table).not.toBeNull();
    await table.updateComplete;
    return table;
  };
  const table = await show([person, other]);
  const root = table.shadowRoot!;
  expect(root.querySelector("thead")!.textContent).not.toContain("Tips");
  expect(root.querySelectorAll("tbody tr[data-row-key]")).toHaveLength(2);
  expect(root.querySelector("tbody tr[data-row-key]")?.textContent).toContain("Alex Green");
  const search = tableSearchInput(root);
  search.value = "green";
  search.dispatchEvent(new Event("input"));
  await table.updateComplete;
  const rows = root.querySelectorAll("tbody tr[data-row-key]");
  expect(rows).toHaveLength(1);
  expect(rows[0]!.textContent).toContain("Alex Green");
  await show([{ ...other, tips: 0 }]);
  expect(root.querySelector("thead")!.textContent).toContain("Tips");
  expect(root.querySelector("tbody")!.textContent).toContain("€0.00");
  const cells = root.querySelector("tbody")!.textContent;
  expect(cells).toContain("136\u00a0h\u00a020\u00a0min");
  expect(cells).toContain("+12\u00a0h\u00a020\u00a0min");
  const scroll = root.querySelector(".scroll")!;
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
  host.style.width = "360px";
  await expect
    .poll(() => root.querySelector("tbody")!.textContent)
    .toContain("136 h 20 min worked, 16 h on the rota");
  expect(root.querySelector("tbody")!.textContent).not.toContain("€0.00");
});

it("lists Runner 6 before Runner 12 in the totals", async ({ onTestFinished }) => {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => host.remove());
  const people = ["Runner 12", "Runner 6"].map((name) => ({ ...person, name, personId: name }));
  render(
    totalsTable({ today: "2026-12-20", people }, "2026-12", () => undefined),
    host,
  );
  const table = host.querySelector("wt-data-table")!;
  await table.updateComplete;
  const rows = table.shadowRoot!.querySelectorAll("tbody tr[data-row-key]");
  expect(Array.from(rows, (row) => row.getAttribute("data-row-key"))).toEqual([
    "Runner 6",
    "Runner 12",
  ]);
});

it("links the selected month to a person and restores focus without filtering Days", async ({
  onTestFinished,
}) => {
  const { createRequest } = await import("@waitron/dashboard-kit");
  await import("./attendance-corrections-screen.js");
  const prior = location.href;
  history.replaceState(null, "", "/hours/tab/totals/month/2026-12");
  const screen = document.createElement("dashboard-attendance-corrections-screen");
  onTestFinished(() => {
    screen.remove();
    history.replaceState(null, "", prior);
  });
  const held = deferred<void>();
  let offline = true;
  screen.request = createRequest({
    fetchImpl: async (url) => {
      if (url === "/management-api/attendance/totals?month=2026-12")
        return Response.json({ today: "2026-12-20", people: [person] });
      await held.promise;
      if (url !== "/management-api/attendance/totals/p?month=2026-12" || offline)
        throw new Error("offline");
      return Response.json({
        displayName: "Diego Molina",
        runs: [],
        canOpenContract: true,
        yearWorkedMinutes: 750,
        month: {
          month: "2026-12",
          workedMinutes: 120,
          publicHolidays: { days: 0, minutes: 0 },
          leave: [],
          differenceMinutes: null,
        },
      });
    },
  });
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => host.remove());
  applyTokens(host);
  host.append(screen);
  const row = () =>
    screen.shadowRoot
      ?.querySelector("wt-data-table")
      ?.shadowRoot?.querySelector<HTMLElement>(".row-activate");
  const list = "/hours/tab/totals/month/2026-12";
  await expect.poll(() => row()?.getAttribute("href")).toBe(list + "/totals-person/p");
  expect(location.pathname).toBe(list);
  row()!.click();
  await expect.poll(() => location.pathname).toBe(list + "/totals-person/p");
  const dialog = () => screen.shadowRoot!.querySelector("wt-modal");
  const retry = () => dialog()?.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(() => dialog()?.querySelector("wt-placeholder")).toBeTruthy();
  held.resolve();
  await expect.poll(retry).toBeTruthy();
  offline = false;
  retry()!.click();
  await expect.poll(() => dialog()?.heading).toBe("Totals for Diego Molina");
  expect(dialog()!.textContent).toContain("12 h 30 min");
  const link = dialog()!.querySelector('wt-button[href="/contracts/person/p"]');
  expect(link?.textContent.trim()).toBe("Open contract…");
  expect(dialog()!.querySelectorAll("wt-card")).toHaveLength(1);
  expect(getComputedStyle(dialog()!).getPropertyValue("--wt-dialog-surface").trim()).toBe(
    getComputedStyle(host).getPropertyValue("--wt-color-bg").trim(),
  );
  const foot = dialog()!.querySelector("wt-button")!.getBoundingClientRect();
  expect(foot.left).toBeLessThan(innerWidth / 2);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname).toBe(list);
  await expect.poll(() => row()?.matches(":focus")).toBe(true);
  row()!.click();
  await expect.poll(() => dialog()?.textContent).toContain("12 h 30 min");
  history.back();
  await expect.poll(() => dialog()?.shadowRoot?.querySelector("dialog[open]") ?? null).toBeNull();
  expect(location.pathname).toBe(list);
});

it("fits tips and holidays beside a closed month's full figures at desktop width", async ({
  onTestFinished,
}) => {
  const host = document.createElement("div");
  applyTokens(host);
  host.style.width = "900px";
  document.body.append(host);
  onTestFinished(() => host.remove());
  const font = await loadPhoneFont();
  onTestFinished(() => {
    document.fonts.delete(font);
  });
  host.style.setProperty("--wt-font-family", PHONE_FONT);
  const people = [
    {
      ...person,
      name: "Alice Henderson",
      differenceMinutes: -9829,
      contractMinutes: 9829,
      tips: 123456,
      balance: {
        ...balance,
        totalMinutes: -9589,
        yearMinutes: -6234,
        holidays: {
          year: 2027,
          left: 35,
          by: "2027-12-31",
          earlier: [{ year: 2026, days: 5 }],
          unknown: null,
        },
      },
    },
  ];
  render(
    totalsTable({ today: "2027-02-04", people }, "2027-01", () => undefined),
    host,
  );
  const table = host.querySelector("wt-data-table")!;
  await table.updateComplete;
  const scroll = table.shadowRoot!.querySelector(".scroll")!;
  expect(scroll.textContent).toContain("€1,234.56");
  const cell = scroll.querySelector("tbody td")!;
  expect(parseFloat(getComputedStyle(cell).paddingInlineStart)).toBeGreaterThanOrEqual(8);
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
});

it("keeps deadlines, carried days and contract status together beside the sidebar", async ({
  onTestFinished,
}) => {
  const host = document.createElement("div");
  applyTokens(host);
  host.style.width = "948px";
  document.body.append(host);
  onTestFinished(() => host.remove());
  const holidays = { ...december, earlier: [{ year: 2025, days: 3 }] };
  const people = [
    {
      ...person,
      tips: 10120,
      balance: {
        ...balance,
        holidays,
        totalMinutes: 240,
        owed: [{ minutes: 240, by: "2027-01-15" }],
      },
    },
    {
      ...person,
      personId: "m",
      name: "Mary Grant",
      balance: { ...balance, totalMinutes: -360 },
    },
    {
      ...person,
      personId: "q",
      name: "Alex Green",
      hasContract: false,
      balance: null,
      differenceMinutes: null,
    },
  ];
  render(
    totalsTable({ today: "2026-12-20", people }, "2026-12", () => undefined),
    host,
  );
  const table = host.querySelector("wt-data-table")!;
  await table.updateComplete;
  const root = table.shadowRoot!;
  const body = root.querySelector("tbody")!;
  expect.soft(body.textContent).toContain("6\u00a0h to make up");
  expect.soft(body.textContent).toContain("by\u00a031\u00a0Dec\u00a02026");
  for (const phrase of ["No contract", "6 h", "by 31 Dec 2026", "by 15 Jan 2027", "3 from 2025"]) {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const start = node.textContent!.replaceAll("\u00a0", " ").indexOf(phrase);
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + phrase.length);
      expect.soft(range.getClientRects().length, phrase).toBe(1);
      break;
    }
    expect(node, phrase).not.toBeNull();
  }
  const scroll = root.querySelector(".scroll")!;
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
});

it("keeps adjustment details out of the name and phone summary", () => {
  const row = { ...person, payrollChanges: [{ month: "2026-11", minutes: 60 }] };
  const name = totalsColumns("2026-12-20", "2026-12", false)[0]!;
  expect(text(name.cell(row, { ancestorOnly: false }))).toBe("Diego Molina");
  expect(text(totalsPhoneRow("2026-12-20", "2026-12", row).detail)).toBe(
    "136 h 20 min worked, 16 h on the rota",
  );
});
