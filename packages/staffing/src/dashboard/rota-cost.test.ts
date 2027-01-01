import { applyTokens } from "@waitron/ui";
import { STAFFING_STRINGS } from "./strings.js";
import { beforeEach, afterEach, expect, it, onTestFinished } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import type { Cost } from "@waitron/workforce";
import "./rota-cost.js";
import { UNCHECKED } from "./rota-cards.js";
import { RotaByPerson } from "./rota-by-person.js";
import { RotaFigure } from "./rota-figure.js";
import { rotaWeek, workRules } from "../testing/rota-fixture.js";
import { userEvent } from "vitest/browser";

const ana: Cost = {
  totalCents: 71185,
  lines: [
    { kind: "normal", minutes: 1800, hourCents: 1200, cents: 36000 },
    { kind: "holidays", cents: 5234 },
    { kind: "extra_paid", minutes: 240, hourCents: 1500, cents: 6000 },
    { kind: "night", minutes: 240, basisPoints: 2500, cents: 1200 },
    { kind: "public_holiday", minutes: 360, basisPoints: 7500, cents: 5400 },
    { kind: "social_security", basisPoints: 3223, cents: 17351 },
  ],
  leftOut: [],
};

let panel: HTMLElementTagNameMap["rota-cost"];
beforeEach(() => {
  panel = document.createElement("rota-cost");
});
afterEach(() => {
  panel.remove();
  setLocale("en");
});

it.each([null, 0])(
  "shows only planned hours without fixed hours (%s minutes)",
  async (contractedMinutes) => {
    setLocale("en");
    panel.person = { plannedMinutes: 375, contractedMinutes };
    document.body.append(panel);
    await panel.updateComplete;
    const lists = panel.shadowRoot!.querySelectorAll("wt-sum-lines");
    expect(lists).toHaveLength(1);
    expect(lists[0]!.label).toBe("This week");
    expect(lists[0]!.lines).toEqual([{ label: "Planned", value: "6 h 15 min" }]);
    expect(lists[0]!.total).toBe("");
  },
);

it("shows Ana's contracted hours and all six amounts from her weekly cost", async () => {
  setLocale("en");
  panel.person = { plannedMinutes: 2040, contractedMinutes: 1800 };
  panel.extra = { over: false, time: "4 h" };
  panel.cost = ana;
  document.body.append(panel);
  await panel.updateComplete;
  const hours = panel.shadowRoot!.querySelector("wt-sum-lines")!;
  expect(hours.label).toBe("This week");
  expect(hours.lines).toEqual([
    { label: "Planned", value: "34 h" },
    { label: "Contract", value: "30 h" },
    { label: "Extra", value: "4 h" },
  ]);
  expect(Array.from(panel.shadowRoot!.querySelectorAll("h3"), (h) => h.textContent)).toEqual([
    "This week",
    "Cost this week",
  ]);
  const sum = panel.shadowRoot!.querySelectorAll("wt-sum-lines")[1]!;
  await sum.updateComplete;
  expect(sum.shadowRoot!.querySelector("dl")!.getAttribute("aria-label")).toBe("Staff cost");
  expect(
    Array.from(sum.shadowRoot!.querySelectorAll("dt,dd"), (node) => node.textContent!.trim()),
  ).toEqual([
    "30 h at €12.00",
    "€360.00",
    "Paid holidays",
    "€52.34",
    "4 h extra at €15.00",
    "€60.00",
    "4 h at night, 25% more",
    "€12.00",
    "6 h on public holidays, 75% more",
    "€54.00",
    "Social security, 32.23%",
    "€173.51",
    "Staff cost",
    "€711.85",
  ]);
});

it("keeps the box's amounts and leaves mixed rates out of the labels", async () => {
  setLocale("en");
  panel.cost = {
    totalCents: 79450,
    leftOut: [],
    lines: [
      { kind: "normal", minutes: 2400, hourCents: null, cents: 44301 },
      { kind: "holidays", cents: 6441 },
      { kind: "extra_time_off", minutes: 360, cents: 7611 },
      { kind: "night", minutes: 375, basisPoints: null, cents: 1731 },
      { kind: "social_security", basisPoints: null, cents: 19366 },
    ],
  };
  document.body.append(panel);
  await panel.updateComplete;
  const sum = panel.shadowRoot?.querySelector("wt-sum-lines");
  await sum?.updateComplete;
  expect(sum?.lines).toEqual([
    { label: "40 h of work", value: "€443.01" },
    { label: "Paid holidays", value: "€64.41" },
    { label: "6 h extra, as time off", value: "€76.11" },
    { label: "6 h 15 min at night", value: "€17.31" },
    { label: "Social security", value: "€193.66" },
  ]);
  expect(sum?.total).toBe("€794.50");
});

it("uses the Spanish catalogue and local number formatting for the same six lines", async () => {
  setLocale("es");
  panel.person = { plannedMinutes: 2040, contractedMinutes: 1800 };
  panel.cost = ana;
  document.body.append(panel);
  await panel.updateComplete;
  const sum = panel.shadowRoot!.querySelectorAll("wt-sum-lines")[1]!;
  await sum.updateComplete;
  const words = STAFFING_STRINGS.es;
  expect(
    Array.from(sum.shadowRoot!.querySelectorAll("dt,dd"), (node) =>
      node.textContent!.trim().replace(/\s/g, " "),
    ),
  ).toEqual([
    words["staffing.cost.normal"].replace("{time}", "30 h").replace("{price}", "12,00 €"),
    "360,00 €",
    words["staffing.cost.holidays"],
    "52,34 €",
    words["staffing.cost.extra"].replace("{time}", "4 h").replace("{price}", "15,00 €"),
    "60,00 €",
    words["staffing.cost.more"]
      .replace("{label}", words["staffing.cost.night"].replace("{time}", "4 h"))
      .replace("{rate}", "25 %"),
    "12,00 €",
    words["staffing.cost.more"]
      .replace("{label}", words["staffing.cost.public_holiday"].replace("{time}", "6 h"))
      .replace("{rate}", "75 %"),
    "54,00 €",
    words["staffing.cost.rate"]
      .replace("{label}", words["staffing.cost.social_security"])
      .replace("{rate}", "32,23 %"),
    "173,51 €",
    words["staffing.cost.total"],
    "711,85 €",
  ]);
});

it.each([true, false])(
  "opens weekly hours from the first menu entry with pay access %s",
  async (pay) => {
    setLocale("en");
    const grid = new RotaByPerson();
    applyTokens(grid);
    grid.week = rotaWeek();
    grid.canManage = true;
    grid.canSeePay = pay;
    grid.peopleCosts = { ana };
    Object.assign(
      grid.week.people.find((p) => p.personId === "ana")!,
      { plannedMinutes: 2400, contractedMinutes: 1800 },
    );
    grid.breaches = [
      {
        kind: "exceeds_weekly_max",
        personId: "ana",
        weekStart: grid.week.week,
        plannedMinutes: 2400,
        maxMinutes: 2160,
        extraMinutes: 360,
        source: { kind: "contract" },
      },
    ];
    grid.rules = {
      ...workRules({}, { ana: 1800 }),
      yearExtra: {
        ana: {
          weekStart: grid.week.week,
          months: [],
          usedMinutes: 188 * 60,
          limitMinutes: 182 * 60,
          paid: { minutes: 74 * 60, limitMinutes: 80 * 60 },
        },
      },
    };
    grid.today = "2026-12-29";
    grid.timeOff = new Map([
      [
        "ana",
        {
          totalMinutes: 206 * 60,
          owed: [
            { minutes: 197 * 60, by: "2027-01-26" },
            { minutes: 240, by: "2026-12-28" },
            { minutes: 300, by: "2027-01-31" },
          ],
        },
      ],
    ]);
    document.body.append(grid);
    onTestFinished(() => grid.remove());
    await grid.updateComplete;
    const menu = grid.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      '[data-person="ana"] wt-row-actions',
    )!;
    const trigger = menu.shadowRoot!.querySelector<HTMLButtonElement>('[part="trigger"]')!;
    await userEvent.click(trigger);
    const action = menu.firstElementChild!;
    expect(action.querySelector('wt-icon[name="menu-hours"]')).toBeTruthy();
    expect(action.textContent?.trim()).toBe(pay ? "Hours and cost this week…" : "Hours this week…");
    await userEvent.click(action);
    const popup = grid.shadowRoot!.querySelector("rota-popup")!;
    await expect.poll(() => popup.shown).toBe(true);
    const content = popup.querySelector("rota-cost")!;
    expect(content.person?.plannedMinutes).toBe(
      grid.week.people.find((p) => p.personId === "ana")!.plannedMinutes,
    );
    const [, year, owed, cost] = content.shadowRoot!.querySelectorAll("wt-sum-lines");
    expect(year?.label).toBe("Extra hours this year");
    expect(year?.lines).toEqual([
      { label: "Worked and planned", value: "188 / 182 h", tone: "danger" },
      { label: "Paid", value: "74 / 80 h", tone: "warning" },
    ]);
    expect(owed?.total).toBe("206\u00a0h");
    expect(cost?.total).toBe(pay ? "€711.85" : undefined);
    expect(content.shadowRoot!.querySelector("wt-sum-lines")!.lines.at(-1)).toEqual({
      label: "Extra, over the limit",
      value: "4 h",
      tone: "danger",
    });
    expect(content.shadowRoot!.textContent).toContain("Time off owed");
    expect(owed!.totalLabel).toBe("Total");
    expect(owed!.lines).toEqual([
      { label: "Was due by 28\u00a0Dec", value: "4\u00a0h", tone: "danger" },
      { label: "By 26\u00a0Jan\u00a02027", value: "197\u00a0h" },
      { label: "By 31\u00a0Jan\u00a02027", value: "5\u00a0h" },
    ]);
    const deadlines = owed!.shadowRoot!.querySelectorAll("dd");
    expect(getComputedStyle(deadlines[0]!).color).not.toBe(getComputedStyle(deadlines[2]!).color);
    grid.rules = {
      ...grid.rules,
      draftTimeOff: {
        ana: {
          totalMinutes: 212 * 60,
          owed: [...grid.timeOff!.get("ana")!.owed, { minutes: 360, by: "2027-03-31" }],
        },
      },
      yearExtra: {
        ana: { weekStart: grid.week.week, months: [], usedMinutes: 16 * 60, limitMinutes: 18 * 60 },
      },
    };
    await grid.updateComplete;
    await content.updateComplete;
    expect(year!.lines).toEqual([{ label: "Worked and planned", value: "16 / 18 h" }]);
    expect(owed!.total).toBe("212\u00a0h");
    expect(owed!.lines.at(-1)?.label).toBe("By 31\u00a0Mar\u00a02027");
    const balance = grid.rules.draftTimeOff!.ana!;
    grid.rules = {
      ...grid.rules,
      draftTimeOff: {
        ana: { totalMinutes: 213 * 60, owed: [...balance.owed, { minutes: 60, by: "2027-02-28" }] },
      },
    };
    await grid.updateComplete;
    await content.updateComplete;
    expect(owed!.lines.at(-1)).toMatchObject({
      label: "By 31\u00a0Mar\u00a02027, month by month",
      value: "12\u00a0h",
    });
    grid.rules = workRules({ maxExtraWeekMinutes: 360 }, { ana: 1800 });
    await grid.updateComplete;
    await content.updateComplete;
    const weekLines = content.shadowRoot!.querySelector("wt-sum-lines")!;
    expect(weekLines.lines).toContainEqual({
      label: "Extra hours in the contract",
      value: "Up to 6 h",
    });
    grid.rules = workRules({ maxExtraWeekMinutes: null }, { ana: 1800 });
    grid.breaches = [
      {
        kind: "part_time_year",
        personId: "ana",
        weekStart: grid.week.week,
        extraMinutes: 212 * 60,
        maxMinutes: 205 * 60,
        source: { kind: "profile", name: "Bar" },
      },
    ];
    await grid.updateComplete;
    await content.updateComplete;
    expect(weekLines.lines.at(-1)).toEqual({
      label: "Extra, over the limit",
      value: "7 h",
      tone: "danger",
    });
    grid.rules = workRules({ maxExtraWeekMinutes: 0 }, { ana: 1800 });
    await grid.updateComplete;
    await content.updateComplete;
    expect(weekLines.lines).toContainEqual({ label: "Extra hours in the contract", value: "None" });
    grid.rules = undefined;
    grid.canSeePay = false;
    grid.breaches = UNCHECKED as typeof grid.breaches;
    await grid.updateComplete;
    await content.updateComplete;
    expect(content.shadowRoot!.querySelector("wt-sum-lines")!.lines).toEqual([
      { label: "Planned", value: "40 h" },
      { label: "Contract", value: "30 h" },
    ]);

    expect(
      [...content.shadowRoot!.querySelectorAll("wt-sum-lines")].map((list) => list.label),
    ).toEqual(["This week", "Time off owed"]);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
  },
);

it("names people missing from the total and explains each exclusion", async () => {
  setLocale("en");
  panel.people = rotaWeek().people;
  panel.cost = {
    ...ana,
    leftOut: [
      { personId: "marc", reason: "no_contract" },
      { personId: "joan", reason: "contract_ended" },
      { personId: "laia", reason: "no_pay" },
      { personId: "ibra", reason: "no_hours" },
    ],
  };
  document.body.append(panel);
  await panel.updateComplete;
  expect(
    Array.from(panel.shadowRoot!.querySelectorAll("li"), (row) => row.textContent?.trim()),
  ).toEqual([
    "Without Marc: no contract",
    "Without Joan: contract ended",
    "Without Laia: no pay",
    "Without Ibra: cannot be worked out with 0 contract hours",
  ]);
});

it("opens the whole week's breakdown from the person's figure and returns focus on Escape", async () => {
  setLocale("en");
  const grid = new RotaByPerson();
  grid.week = rotaWeek();
  grid.canManage = true;
  grid.canSeePay = true;
  applyTokens(grid);
  grid.peopleCosts = { ana: { ...ana, leftOut: [{ personId: "ana", reason: "no_pay" }] } };
  document.body.append(grid);
  onTestFinished(() => grid.remove());
  await grid.updateComplete;
  const figure = grid.shadowRoot!.querySelector<HTMLButtonElement>(
    'button[aria-label="Staff cost, Ana, whole week, €711.85"]',
  );
  expect(figure?.textContent?.trim()).toBe("€711.85");
  await userEvent.click(figure!);
  const popup = grid.shadowRoot!.querySelector("rota-popup")!;
  await expect.poll(() => popup.shown).toBe(true);
  const detail = popup.querySelector("rota-cost")!.shadowRoot!;
  expect(detail.querySelectorAll("wt-sum-lines")[1]?.total).toBe("€711.85");
  expect(getComputedStyle(detail.querySelector("li")!).fontSize).toBe("12px");
  expect(detail.querySelector("li")?.textContent?.trim()).toBe("No pay");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => grid.shadowRoot!.activeElement).toBe(figure);
  grid.canSeePay = false;
  await grid.updateComplete;
  expect(grid.shadowRoot!.textContent).not.toContain("€711.85");
});

it("names both exclusions on the phone even when part of Ana's week counts", async () => {
  setLocale("en");
  const figure = new RotaFigure();
  figure.week = rotaWeek();
  figure.show = { kind: "everyone" };
  figure.phone = true;
  figure.cost = {
    ...ana,
    leftOut: [
      { personId: "ana", reason: "no_contract" },
      { personId: "marc", reason: "no_pay" },
    ],
  };
  document.body.append(figure);
  onTestFinished(() => figure.remove());
  await figure.updateComplete;
  const root = figure.shadowRoot!;
  expect(root.querySelector("button")?.textContent?.trim()).toBe("€711.85");
  expect(Array.from(root.querySelectorAll("small"), (row) => row.textContent)).toEqual([
    "Without Ana: no contract",
    "Without Marc: no pay",
  ]);
  figure.cost = ana;
  await figure.updateComplete;
  expect(root.querySelector("small")).toBeNull();
});

it("keeps only the phone exclusion when nobody contributes to the week's cost", async () => {
  setLocale("en");
  const figure = new RotaFigure();
  figure.week = rotaWeek();
  figure.show = { kind: "everyone" };
  figure.cost = {
    totalCents: 0,
    lines: [],
    leftOut: [{ personId: "ibra", reason: "no_contract" }],
  };
  figure.phone = true;
  document.body.append(figure);
  onTestFinished(() => figure.remove());
  await figure.updateComplete;
  expect(figure.shadowRoot!.textContent?.trim()).toBe("Without Ibra: no contract");
  figure.day = "2026-12-01";
  await figure.updateComplete;
  expect(figure.shadowRoot!.textContent?.trim()).toBe("");
});

it("omits a person's zero figure and sum while explaining the missing contract", async () => {
  setLocale("en");
  const grid = new RotaByPerson();
  grid.week = rotaWeek();
  grid.canManage = grid.canSeePay = true;
  const cost: Cost = {
    totalCents: 0,
    lines: [],
    leftOut: [{ personId: "ibra", reason: "no_contract" }],
  };
  grid.peopleCosts = { ibra: cost };
  panel.people = grid.week.people;
  panel.cost = cost;
  document.body.append(grid, panel);
  onTestFinished(() => grid.remove());
  await Promise.all([grid.updateComplete, panel.updateComplete]);
  expect(grid.shadowRoot!.querySelector('[data-person="ibra"]')).toBeTruthy();
  expect.soft(grid.shadowRoot!.querySelector('[data-person="ibra"] .cost')).toBeNull();
  expect(panel.shadowRoot!.querySelector("li")?.textContent?.trim()).toBe(
    "Without Ibra: no contract",
  );
  expect(panel.shadowRoot!.querySelector("wt-sum-lines")).toBeNull();
});

it.each(["es", "gl-ES", "ca-ES", "ca-ES-valencia"] as const)(
  "uses singular labels for one extra hour in %s",
  async (locale) => {
    setLocale(locale);
    panel.cost = {
      totalCents: 3000,
      leftOut: [],
      lines: [
        { kind: "extra_paid", minutes: 60, hourCents: null, cents: 1000 },
        { kind: "extra_paid", minutes: 60, hourCents: 1000, cents: 1000 },
        { kind: "extra_time_off", minutes: 60, cents: 1000 },
      ],
    };
    document.body.append(panel);
    await panel.updateComplete;
    const words = STAFFING_STRINGS[locale === "ca-ES-valencia" ? "ca-ES" : locale];
    const lines = panel.shadowRoot!.querySelector("wt-sum-lines")!.lines;
    expect(lines.map((line) => line.label)).toEqual([
      words["staffing.cost.paid_one"].replace("{time}", "1 h"),
      words["staffing.cost.extra_one"].replace("{time}", "1 h").replace("{price}", lines[1]!.value),
      words["staffing.cost.off_one"].replace("{time}", "1 h"),
    ]);
  },
);

it("names an inactive worker on the phone and in the breakdown, even for a small amount", async () => {
  setLocale("en");
  const figure = new RotaFigure();
  applyTokens(figure);
  figure.week = rotaWeek();
  Object.assign(figure.week.shifts[0]!, { personId: "former", inactiveName: "Jo" });
  figure.show = { kind: "everyone" };
  figure.cost = {
    totalCents: 90,
    lines: [{ kind: "normal", minutes: 15, hourCents: 360, cents: 90 }],
    leftOut: [{ personId: "former", reason: "contract_ended" }],
  };
  figure.phone = true;
  document.body.append(figure);
  onTestFinished(() => figure.remove());
  await figure.updateComplete;
  const root = figure.shadowRoot!;
  expect.soft(root.querySelector("small")!.textContent).toBe("Without Jo: contract ended");
  const button = root.querySelector("button")!;
  expect.soft(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  await userEvent.click(button);
  await expect.poll(() => root.querySelector("rota-popup")!.shown).toBe(true);
  expect(root.querySelector("rota-cost")!.shadowRoot!.querySelector("li")!.textContent).toBe(
    "Without Jo: contract ended",
  );
});

it("shows hours to make up without an invented deadline or cost", async () => {
  panel.person = { plannedMinutes: 1800, contractedMinutes: 2400 };
  panel.timeOff = { totalMinutes: -375, owed: [] };
  document.body.append(panel);
  await panel.updateComplete;
  expect(panel.shadowRoot!.textContent).toContain("6\u00a0h\u00a015\u00a0min to make up");
  expect(panel.shadowRoot!.textContent).not.toContain("To be taken by");
  const lists = panel.shadowRoot!.querySelectorAll("wt-sum-lines");
  expect(lists).toHaveLength(1);
  expect(lists[0]!.label).toBe("This week");
  expect(panel.shadowRoot!.querySelector("wt-sum-lines[total]")).toBeNull();
});

it.each([
  [248, 273, "warning", "248 / 273 extra hours this year"],
  [212, 205, "danger", "212 extra hours this year. Bar: up to 205 h."],
] as const)(
  "shows %i against %i under a part-timer at contract hours",
  async (used, limit, tone, text) => {
    setLocale("en");
    const grid = new RotaByPerson();
    grid.week = rotaWeek();
    grid.canManage = true;
    Object.assign(
      grid.week.people.find((p) => p.personId === "ana")!,
      { plannedMinutes: 1800, contractedMinutes: 1800 },
    );
    grid.rules = {
      ...workRules({ maxExtraWeekMinutes: 360 }, { ana: 1800 }),
      yearExtra: {
        ana: {
          weekStart: grid.week.week,
          months: [],
          usedMinutes: used * 60,
          limitMinutes: limit * 60,
        },
      },
      partTimeYear: {
        ana: {
          weekStart: grid.week.week,
          usedMinutes: used * 60,
          maxMinutes: limit * 60,
          source: { kind: "profile", name: "Bar" },
        },
      },
    };
    grid.breaches =
      tone === "danger"
        ? [
            {
              kind: "part_time_year",
              personId: "ana",
              weekStart: grid.week.week,
              extraMinutes: used * 60,
              maxMinutes: limit * 60,
              source: { kind: "profile", name: "Bar" },
            },
          ]
        : [];
    document.body.append(grid);
    onTestFinished(() => grid.remove());
    await grid.updateComplete;
    const row = grid.shadowRoot!.querySelector('[data-person="ana"] th')!;
    expect(row.textContent).toContain("30 / 30 h");
    expect(row.querySelector(".hours")?.textContent?.trim()).toBe("30 / 30 h");
    const sentence = row.querySelector("small." + tone)!;
    expect(sentence.textContent).toContain(text);
    expect(getComputedStyle(sentence).fontWeight).toBe("400");
    grid.breaches = [];
    await grid.updateComplete;
    expect(row.querySelector("small.danger")).toBeNull();
  },
);

it.each([
  ["es", false],
  ["es", true],
  ["gl-ES", false],
] as const)(
  "names part-time hours separately from paid cost in %s (over %s)",
  async (locale, over) => {
    setLocale(locale);
    panel.person = { plannedMinutes: 2040, contractedMinutes: 1800 };
    panel.contractExtra = over ? 180 : 240;
    panel.extra = { time: over ? "1 h" : "4 h", over };
    panel.cost = ana;
    document.body.append(panel);
    await panel.updateComplete;
    const lists = panel.shadowRoot!.querySelectorAll("wt-sum-lines");
    const words = STAFFING_STRINGS[locale];
    expect(lists[0]!.lines.at(-1)!.label).toBe(
      words[over ? "staffing.cost.part_over" : "staffing.cost.part_extra"],
    );
    expect(lists[1]!.lines[2]!.label.toLowerCase()).toContain(
      words["staffing.cost.part_extra"].toLowerCase(),
    );
  },
);
