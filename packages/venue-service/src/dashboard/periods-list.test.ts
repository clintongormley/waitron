import { TABLE_CUSTOMISATION_STRINGS } from "@waitron/dashboard-kit/src/strings.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { clickRowBlank } from "@waitron/ui/src/test-helpers.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { LiveData, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { applyTokens, type WtDataTable } from "@waitron/ui";
import { CALENDAR_COLOURS } from "../hours-types.js";
import type { PeriodFloorPlans } from "../floor-plan-set-types.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { OpeningHoursApi, type PaintedInRow } from "./opening-hours-client.js";
import type { PeriodDialog } from "./period-dialog.js";
import type { PeriodRow, PeriodsList } from "./periods-list.js";
import { seasonTints } from "./season-tint.js";

import "./periods-list.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

const hosts: HTMLElement[] = [];
beforeEach(async () => {
  setLocale("en");
  history.replaceState({}, "", "/periods");
  await page.viewport(1280, 900);
});
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en");
});

type Period = OpeningHoursModel["departments"][number]["periods"][number];
const period = (id: string, name: string, overrides: Partial<Period> = {}): Period => ({
  id,
  name,
  colour: "green",
  menuId: "lunch",
  staffMenuIds: [],
  floorPlanSetId: null,
  ...overrides,
});

function model(withTerrace = false): OpeningHoursModel {
  return {
    businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
    clockRevision: 0,
    currentBusinessDay: "2026-10-12",
    pending: null,
    timeZone: "Europe/Madrid",
    clockReadable: true,
    dayCutover: "06:00",
    menus: [
      { id: "lunch", name: "Lunch menu", active: true, includes: ["Desserts"] },
      { id: "desserts", name: "Desserts", active: true, includes: [] },
      { id: "staff", name: "Staff snacks", active: true, includes: [] },
      { id: "wine", name: "Wine list", active: true, includes: [] },
      { id: "bar", name: "Bar menu", active: true, includes: [] },
    ],
    seasons: [
      { id: "winter", name: "Winter", startsOn: "12-01", colour: "blue" },
      { id: "summer", name: "Summer", startsOn: "06-01", colour: "amber" },
    ],
    currentSeasonId: "winter",
    departments: [
      {
        id: "restaurant",
        name: "Restaurant",
        active: true,
        runningPeriodId: null,
        zones: [{ id: "outside", name: "Terrace", seasonWeeks: [] }],
        periods: [
          period("p1", "Lunch", {
            ...(withTerrace ? { zoneMenus: [{ zoneId: "outside", menuId: "bar" }] } : {}),
            staffMenuIds: ["staff", "wine"],
          }),
          period("p2", "Christmas set menu", { colour: "red" }),
        ],
        seasonWeeks: [],
      },
      {
        id: "deli",
        name: "Deli",
        active: false,
        runningPeriodId: null,
        zones: [],
        periods: [period("p4", "Deli lunch")],
        seasonWeeks: [],
      },
      {
        id: "bar",
        name: "Bar",
        active: true,
        runningPeriodId: null,
        zones: [],
        periods: [period("p3", "All day", { colour: "purple", menuId: "bar" })],
        seasonWeeks: [],
      },
    ],
  };
}
function paintedIn(): PaintedInRow[] {
  return [
    {
      periodId: "p1",
      seasons: [
        { id: "summer", name: "Summer" },
        { id: "winter", name: "Winter" },
      ],
      specialDays: [{ id: "sd1", name: "Company dinners" }],
    },
    { periodId: "p2", seasons: [], specialDays: [] },
  ];
}

/** No department has a zone with tables, so neither the column nor the field shows. */
function noTables(): PeriodFloorPlans {
  return { departments: [] };
}

function answering(
  read: () => OpeningHoursModel | Promise<OpeningHoursModel> = model,
  painted: () => PaintedInRow[] | Promise<PaintedInRow[]> = paintedIn,
  floorPlans: () => PeriodFloorPlans | Promise<PeriodFloorPlans> = noTables,
): DashboardRequest {
  return (async (path: string) =>
    path.endsWith("/menu-periods/painted-in")
      ? structuredClone(await painted())
      : path.endsWith("/floor-plan-sets/period-choices")
        ? structuredClone(await floorPlans())
        : structuredClone(await read())) as DashboardRequest;
}

async function mount(
  request: DashboardRequest = answering(),
  readOnly = false,
  liveData?: LiveData,
) {
  const el = document.createElement("periods-list") as PeriodsList;
  el.api = new OpeningHoursApi(request, liveData);
  el.readOnly = readOnly;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  return el;
}
function table(el: PeriodsList) {
  return el.shadowRoot!.querySelector<WtDataTable<PeriodRow>>("wt-data-table");
}
/** Every failed-load panel a person can see, on the page or in its table. */
function failedPanels(el: PeriodsList) {
  return [el.shadowRoot!, table(el)?.shadowRoot]
    .flatMap((root) => [...(root?.querySelectorAll("[data-first-read-failed]") ?? [])])
    .filter((panel) => panel.checkVisibility());
}
const failedWords = (el: PeriodsList) =>
  failedPanels(el).map((panel) => panel.querySelector("[role=alert]")!.textContent!.trim());
const tryAgain = (el: PeriodsList) =>
  failedPanels(el)[0]!.querySelector<HTMLElement>("[data-first-read-retry]")!;
async function loaded(el: PeriodsList) {
  await expect.poll(() => table(el)).not.toBeNull();
  const grid = table(el)!;
  await expect.poll(() => grid.rows.length).toBeGreaterThan(0);
  await grid.updateComplete;
  return grid;
}
function cell(grid: WtDataTable<PeriodRow>, rowId: string, column: string) {
  const row = grid.shadowRoot!.querySelector(`tr[data-row-key="${rowId}"]`);
  const index = grid.columns.findIndex((c) => c.key === column);
  return row?.querySelectorAll("td")[index] ?? null;
}
const keys = (grid: WtDataTable<PeriodRow>) => grid.rows.map((row) => `${row.kind}:${row.id}`);

it("groups each active department's periods under it in one table, and leaves out inactive ones", async () => {
  const el = await mount();
  const grid = await loaded(el);
  expect(el.shadowRoot!.querySelector(".intro")?.textContent?.trim()).toBe(
    "You set when each period runs on the Calendar.",
  );
  expect(keys(grid)).toEqual([
    "department:restaurant",
    "period:p1",
    "period:p2",
    "department:bar",
    "period:p3",
  ]);
  expect(grid.rowParent!(grid.rows[1]!)).toBe("department:restaurant");
  expect(grid.rowParent!(grid.rows[0]!)).toBeNull();
  expect(grid.rowCollapsible!(grid.rows[0]!)).toBe(false);
  expect(grid.shadowRoot!.querySelector(".tree-spacer")).toBeNull();
});

it("shows the running period and an empty department in shared phone rows", async () => {
  await page.viewport(390, 844);
  const data = model(true);
  data.departments[0]!.runningPeriodId = "p1";
  data.departments[2]!.periods = [];
  const grid = await loaded(
    await mount(
      answering(() => data),
      true,
    ),
  );
  const summary = (key: string) =>
    grid.shadowRoot!.querySelector(`tr[data-row-key="${key}"] [part="phone-row"]`);
  await expect
    .poll(() =>
      summary("period:p1")?.querySelector('[part="phone-row-title"]')?.textContent?.trim(),
    )
    .toBe("Lunch");
  const lunch = summary("period:p1")!;
  expect(lunch.textContent!.replace(/\s+/g, " ")).toContain(
    "Lunch menu · Terrace: Bar menu · Staff-only menus: Staff snacks, Wine list",
  );
  expect(lunch.querySelector('[part="phone-row-end"]')?.textContent?.trim()).toBe("Now");
  expect(lunch.closest("tr")!.querySelector("a.row-activate, wt-row-actions")).toBeNull();
  const empty = summary("department:bar")!;
  expect(empty.querySelector('[part="phone-row-title"]')?.textContent).toContain("Closed now");
  expect(empty.querySelector('[part="phone-row-detail"]')?.textContent?.trim()).toBe("No periods");
});

it.each([390, 732])("aligns the department band and period rows at %ipx", async (width) => {
  await page.viewport(width, 844);
  const el = await mount(answering(withWinterHours));
  const tableWidth = width - 32;
  el.style.inlineSize = `${tableWidth}px`;
  const grid = await loaded(el);
  await expect.poll(() => grid.hasAttribute("phone-rows")).toBe(true);
  expect(grid.getBoundingClientRect().width).toBe(tableWidth);

  const introLink = el.shadowRoot!.querySelector(".intro a")!;
  const department = cell(grid, "department:restaurant", "period")!;
  const title = department.querySelector('[part="phone-row-title"]')!;
  const lunch = cell(grid, "period:p1", "period")!;
  const swatch = lunch.querySelector("[part~=swatch]")!;
  const hours = lunch.querySelector("[part~=phone-hours]")!;
  const left = title.getBoundingClientRect().left;

  expect.soft(introLink.getBoundingClientRect().height).toBeGreaterThan(0);
  expect.soft(swatch.getBoundingClientRect().left).toBeCloseTo(left, 1);
  expect.soft(hours.getBoundingClientRect().left).toBeCloseTo(left, 1);
  expect.soft(getComputedStyle(title)).toMatchObject({
    fontSize: "15px",
    fontWeight: "600",
    lineHeight: "21px",
  });
  expect.soft(getComputedStyle(cell(grid, "department:bar", "period")!)).toMatchObject({
    paddingBlockStart: "8px",
    paddingBlockEnd: "8px",
  });
});

it("moves the desktop and phone Now marks when the passive minute read returns", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const data = model();
    data.departments[0]!.runningPeriodId = "p1";
    data.departments[2]!.runningPeriodId = "p3";
    const el = await mount(
      answering(() => data),
      true,
    );
    const grid = await loaded(el);
    const marks = () => [...grid.shadowRoot!.querySelectorAll('[part="now"]')];
    const runningRows = () => marks().map((mark) => mark.closest("tr")?.dataset.rowKey);
    expect(runningRows()).toEqual(["period:p1", "period:p3"]);
    expect(getComputedStyle(marks()[0]!, "::before").width).toBe("4px");
    await page.viewport(390, 844);
    await expect.poll(() => marks()[0]?.parentElement?.part.contains("phone-row-end")).toBe(true);
    expect(runningRows()).toEqual(["period:p1", "period:p3"]);
    expect(getComputedStyle(marks()[0]!, "::before").width).toBe("4px");
    data.departments[0]!.runningPeriodId = "p2";
    data.departments[2]!.runningPeriodId = null;
    await vi.advanceTimersByTimeAsync(60_000);
    await expect.poll(runningRows).toEqual(["period:p2"]);
    expect(cell(grid, "department:bar", "period")?.textContent).toContain("Closed now");
    data.clockReadable = false;
    await vi.advanceTimersByTimeAsync(60_000);
    await expect.poll(runningRows).toEqual([]);
    expect(cell(grid, "department:bar", "period")?.textContent).not.toContain("Closed now");
    await page.viewport(1280, 900);
    await expect.poll(() => grid.hasAttribute("phone-rows")).toBe(false);
    expect(runningRows()).toEqual([]);
    expect(cell(grid, "department:bar", "period")?.textContent).not.toContain("Closed now");
  } finally {
    vi.useRealTimers();
  }
});

it("M3: department rows are group headings, bold on a shaded band across every cell, and an empty department says No periods", async () => {
  const data = model();
  data.departments = [
    ...data.departments,
    {
      id: "kiosk",
      name: "Terrace kiosk",
      active: true,
      runningPeriodId: null,
      zones: [],
      periods: [],
      seasonWeeks: [],
    },
  ];
  const el = await mount(answering(() => data));
  const grid = await loaded(el);
  const cells = (key: string) => [
    ...grid.shadowRoot!.querySelectorAll<HTMLElement>(`tr[data-row-key="${key}"] td`),
  ];
  for (const key of ["department:restaurant", "department:bar", "department:kiosk"])
    for (const td of cells(key)) expect(td.part.contains("department-cell"), key).toBe(true);
  for (const td of cells("period:p1")) expect(td.getAttribute("part")).toBeNull();
  expect(cells("department:restaurant")[0]!.getAttribute("colspan")).toBe("5");
  const band = getComputedStyle(cells("department:bar")[0]!).backgroundColor;
  expect(band).not.toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(cells("department:bar").at(-1)!).backgroundColor).toBe(band);
  expect(getComputedStyle(cells("period:p3")[0]!).backgroundColor).not.toBe(band);
  expect(Number(getComputedStyle(cells("department:bar")[0]!).fontWeight)).toBeGreaterThanOrEqual(
    600,
  );
  expect(cell(grid, "department:kiosk", "period")!.textContent).toContain("No periods");
  expect(cell(grid, "department:kiosk", "period")!.textContent).toContain("Closed now");
  expect(
    grid.shadowRoot!.querySelector('tr[data-row-key="department:kiosk"]')?.nextElementSibling,
  ).toBeNull();
  expect(cell(grid, "department:bar", "period")!.textContent).not.toContain("No periods");
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  await grid.updateComplete;
  expect(cell(grid, "department:kiosk", "period")!.textContent).toContain(
    VENUE_SERVICE_STRINGS.es["period.no_periods"],
  );
});

function withWinterHours(): OpeningHoursModel {
  const read = model();
  const slot = (startsAt: string, endsAt: string) => ({ periodId: "p1", startsAt, endsAt });
  const split = [slot("09:00", "13:00"), slot("16:00", "20:00")];
  read.departments = [
    {
      ...read.departments[0]!,
      seasonWeeks: [
        { seasonId: "summer", week: [{ weekday: 1, slots: [slot("12:00", "13:00")] }] },
        {
          seasonId: "winter",
          week: [
            { weekday: 0, slots: split },
            { weekday: 3, slots: [slot("20:00", "00:30")] },
            { weekday: 6, slots: split },
          ],
        },
      ],
    },
    ...read.departments.slice(1),
  ];
  return read;
}

it("shows the current season's grouped hours and distinguishes periods open only elsewhere", async () => {
  const grid = await loaded(
    await mount(
      answering(withWinterHours, () => [
        ...paintedIn(),
        { periodId: "p3", seasons: [{ id: "summer", name: "Summer" }], specialDays: [] },
      ]),
    ),
  );
  expect(grid.columns.find(({ key }) => key === "hours")?.label).toBe("Hours in Winter (now)");
  expect(
    [...cell(grid, "period:p1", "hours")!.querySelectorAll("[part~=hours-line]")].map((line) =>
      line.textContent!.replace(/\s+/g, " ").trim(),
    ),
  ).toEqual(["Wed 20:00–00:30", "Sat–Sun 09:00–13:00, 16:00–20:00"]);
  expect(
    [...cell(grid, "period:p1", "hours")!.querySelectorAll("[part=hours-span]")].map((span) => [
      span.textContent,
      getComputedStyle(span).whiteSpace,
    ]),
  ).toEqual([
    ["20:00–00:30", "nowrap"],
    ["09:00–13:00,", "nowrap"],
    ["16:00–20:00", "nowrap"],
  ]);
  await expect
    .poll(() => cell(grid, "period:p2", "hours")?.textContent?.trim())
    .toContain("No hours yet.");
  expect(cell(grid, "period:p3", "hours")?.textContent?.trim()).toBe("—");
  expect(cell(grid, "period:p2", "hours")?.querySelector("a")?.getAttribute("href")).toBe(
    "/opening-hours/view/season/season/winter/department/restaurant/paint/p2?back=/periods",
  );
  const viewer = await loaded(await mount(answering(withWinterHours), true));
  await expect
    .poll(() => cell(viewer, "period:p2", "hours")?.textContent?.trim())
    .toBe("No hours yet.");
  expect(cell(viewer, "period:p2", "hours")?.querySelector("a")).toBeNull();
});

it("shows stored season hours without calling the season current when none is known", async () => {
  const read = {
    ...withWinterHours(),
    clockReadable: false,
    currentBusinessDay: null,
    currentSeasonId: null,
  };
  const grid = await loaded(await mount(answering(() => read)));
  expect(grid.columns.find(({ key }) => key === "hours")?.label).toBe("Hours in Winter");
  expect(cell(grid, "period:p1", "hours")?.textContent).toContain("20:00–00:30");
});

it("shows Varies by day when the period has more than three runs", async () => {
  const read = withWinterHours();
  read.departments[0]!.seasonWeeks = [
    {
      seasonId: "winter",
      week: [1, 2, 3, 4].map((weekday) => ({
        weekday,
        slots: [{ periodId: "p1", startsAt: `1${weekday}:00`, endsAt: "16:00" }],
      })),
    },
  ];
  const grid = await loaded(await mount(answering(() => read)));
  expect(cell(grid, "period:p1", "hours")?.textContent?.trim()).toBe("Varies by day");
});

it.each(["es", "gl-ES", "ca-ES", "ca-ES-valencia", "eu-ES"] as const)(
  "keeps day labels whole and lines up times across periods (%s)",
  async (locale) => {
    setLocale(locale);
    const read = withWinterHours();
    read.departments[0]!.seasonWeeks = [
      {
        seasonId: "winter",
        week: Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          slots: [
            { periodId: "p1", startsAt: "09:00", endsAt: "13:00" },
            ...(weekday === 1 ? [{ periodId: "p2", startsAt: "17:00", endsAt: "20:00" }] : []),
          ],
        })),
      },
    ];
    const grid = await loaded(await mount(answering(() => read)));
    const label = cell(grid, "period:p1", "hours")!.querySelector("[part~=hours-label]");
    expect(label?.textContent).toBe(
      VENUE_SERVICE_STRINGS[locale === "ca-ES-valencia" ? "ca-ES" : locale]["period.every_day"],
    );
    const range = document.createRange();
    range.selectNodeContents(label!);
    expect(range.getClientRects()).toHaveLength(1);
    const timeLeft = (id: string) =>
      cell(grid, id, "hours")!.querySelector("[part=hours-span]")!.getBoundingClientRect().left;
    expect(timeLeft("period:p1")).toBeCloseTo(timeLeft("period:p2"), 1);
    expect(range.getBoundingClientRect().right).toBeLessThanOrEqual(timeLeft("period:p1"));
  },
);

it("shows each period's colour, customer menu and staff-only menus, and no Floor plan column", async () => {
  const el = await mount(answering(() => model(true)));
  const grid = await loaded(el);
  const text = grid.shadowRoot!.textContent!;
  expect(text).toContain("Lunch menu");
  expect(text).toContain("Terrace: Bar menu");
  expect(text).not.toContain("includes");
  expect(text).toContain("Staff snacks, Wine list");
  const swatch = grid.shadowRoot!.querySelector<HTMLElement>("[part~=swatch][data-colour=green]");
  expect(swatch).not.toBeNull();
  expect(getComputedStyle(swatch!).width).not.toBe("0px");
  expect(getComputedStyle(swatch!).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(grid.columns.map((c) => c.key)).toEqual([
    "period",
    "hours",
    "customerMenu",
    "staffMenus",
    "paintedIn",
    "actions",
  ]);
  expect(grid.shadowRoot!.querySelector("[part=unavailable]")).toBeNull();
});

it("paints every period colour's swatch and every season tint's chip", async () => {
  const data = model();
  data.seasons = Array.from({ length: 8 }, (_, index) => ({
    id: `s${index}`,
    name: `Season ${index}`,
    startsOn: `${String(index + 1).padStart(2, "0")}-01`,
    colour: CALENDAR_COLOURS[index]!,
  }));
  data.departments = [
    {
      ...data.departments[0]!,
      periods: CALENDAR_COLOURS.map((colour) => period(`p-${colour}`, colour, { colour })),
    },
  ];
  const painted = [
    {
      periodId: "p-red",
      seasons: data.seasons.map(({ id, name }) => ({ id, name })),
      specialDays: [],
    },
  ];
  const el = await mount(
    answering(
      () => data,
      () => painted,
    ),
  );
  const grid = await loaded(el);
  const transparent = "rgba(0, 0, 0, 0)";
  for (const colour of CALENDAR_COLOURS) {
    const swatch = grid.shadowRoot!.querySelector(`[part~=swatch][data-colour=${colour}]`)!;
    expect(getComputedStyle(swatch).backgroundColor, colour).not.toBe(transparent);
  }
  await expect.poll(() => grid.shadowRoot!.querySelectorAll("a[part~=chip]").length).toBe(8);
  const tints = new Set(seasonTints(data.seasons).values());
  expect(tints.size).toBeGreaterThan(1);
  for (const tint of tints) {
    const chip = grid.shadowRoot!.querySelector(`a[part~=tint-${tint}]`);
    expect(chip, `tint ${tint}`).not.toBeNull();
    expect(getComputedStyle(chip!).backgroundColor, `tint ${tint}`).not.toBe(transparent);
  }
});

it("Open in lists the seasons in order, then the special days, each linking to its editor", async () => {
  const el = await mount();
  const grid = await loaded(el);
  await expect.poll(() => grid.shadowRoot!.querySelectorAll("a[part~=chip]").length).toBe(3);
  const chips = [...grid.shadowRoot!.querySelectorAll<HTMLAnchorElement>("a[part~=chip]")];
  expect(chips.map((chip) => chip.textContent!.trim())).toEqual([
    "Summer",
    "Winter",
    "Company dinners",
  ]);
  expect(chips.map((chip) => chip.getAttribute("href"))).toEqual([
    "/opening-hours/view/season/season/summer/department/restaurant?back=/periods",
    "/opening-hours/view/season/season/winter/department/restaurant?back=/periods",
    "/opening-hours/view/special-day/special-day/sd1?back=/periods",
  ]);
  expect(chips.map((chip) => chip.getAttribute("aria-label"))).toEqual([
    "Lunch in Summer",
    "Lunch in Winter",
    "Lunch on Company dinners",
  ]);
  for (const chip of chips) expect(chip.getBoundingClientRect().height).toBeGreaterThanOrEqual(28);
  const winter = chips[1]!;
  expect(getComputedStyle(winter).backgroundColor).not.toBe(
    getComputedStyle(chips[0]!).backgroundColor,
  );
});

it("an unused period shows its colour and a plain name, and says Nowhere yet; a period the painted-in read does not list yet shows nothing in Open in", async () => {
  const el = await mount(
    answering(() => {
      const m = model();
      m.departments[0]!.periods[1]!.colour = "green";
      return m;
    }),
  );
  const grid = await loaded(el);
  await expect
    .poll(() => cell(grid, "period:p2", "paintedIn")?.textContent)
    .toContain("Nowhere yet");
  expect(cell(grid, "period:p2", "paintedIn")!.querySelector("[part~=not-painted]")).not.toBeNull();
  const swatch = (id: string) =>
    cell(grid, id, "period")!.querySelector<HTMLElement>("[part~=swatch]")!;
  const name = (id: string) =>
    cell(grid, id, "period")!.querySelector<HTMLElement>("[part~=name]")!;
  expect(getComputedStyle(swatch("period:p2")).backgroundColor).toBe(
    getComputedStyle(swatch("period:p1")).backgroundColor,
  );
  expect(getComputedStyle(swatch("period:p1")).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(name("period:p2")).color).toBe(getComputedStyle(name("period:p1")).color);
  expect(cell(grid, "period:p3", "paintedIn")!.textContent!.trim()).toBe("");
  expect(getComputedStyle(name("period:p3")).color).toBe(getComputedStyle(name("period:p1")).color);
});

it("shows nothing in Open in while the painted-in read has not answered", async () => {
  let answer!: (rows: PaintedInRow[]) => void;
  const pending = new Promise<PaintedInRow[]>((done) => {
    answer = done;
  });
  const el = await mount(answering(model, () => pending));
  const grid = await loaded(el);
  expect(cell(grid, "period:p2", "paintedIn")!.textContent!.trim()).toBe("");
  expect(cell(grid, "period:p2", "hours")!.textContent!.trim()).toBe("");
  const swatch = (id: string) =>
    cell(grid, id, "period")!.querySelector<HTMLElement>("[part~=swatch]")!;
  const name = (id: string) =>
    cell(grid, id, "period")!.querySelector<HTMLElement>("[part~=name]")!;
  expect(getComputedStyle(swatch("period:p2")).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  const unanswered = getComputedStyle(name("period:p2")).color;
  expect(unanswered).toBe(getComputedStyle(name("period:p1")).color);
  answer(paintedIn());
  await expect
    .poll(() => cell(grid, "period:p2", "paintedIn")?.textContent)
    .toContain("Nowhere yet");
  expect(getComputedStyle(name("period:p2")).color).toBe(unanswered);
  expect(getComputedStyle(name("period:p1")).color).toBe(unanswered);
});

it.each(["en", "es"])("heading and Add period share the top row (%s)", async (locale) => {
  setLocale(locale);
  const el = await mount();
  await loaded(el);
  const heading = el.shadowRoot!.querySelector("h1")!;
  expect(heading, "Periods has a page heading").not.toBeNull();
  expect(heading.textContent!.trim()).toBe(
    locale === "en" ? "Periods" : VENUE_SERVICE_STRINGS.es["period.title"],
  );
  expect(table(el)?.hasAttribute("phone-rows")).toBe(false);
  const h = heading.getBoundingClientRect();
  const add = el.shadowRoot!.querySelector("[data-test=add-period]")!.getBoundingClientRect();
  const middle = (h.top + h.bottom) / 2;
  expect(add.top).toBeLessThanOrEqual(middle);
  expect(add.bottom).toBeGreaterThanOrEqual(middle);
  expect(add.left).toBeGreaterThan(h.right);
});

const dialogOf = (el: PeriodsList) => el.shadowRoot!.querySelector<PeriodDialog>("period-dialog");

it("a period row opens its page; a department row opens nothing; the pinned actions column holds an Edit/Delete menu per period", async () => {
  const read = answering();
  const el = await mount((async (path: string, ...rest: unknown[]) =>
    path.split("?")[0]!.endsWith("/delete-impact")
      ? new Promise(() => {})
      : (read as (...args: unknown[]) => unknown)(path, ...rest)) as DashboardRequest);
  const grid = await loaded(el);
  for (const row of grid.rows)
    expect(grid.rowActivation!(row), `${row.kind}:${row.id}`).toBe(
      row.kind === "period" ? "click" : "none",
    );
  const activator = (key: string) =>
    grid.shadowRoot!.querySelector(`tr[data-row-key="${key}"] .row-activate`);
  expect(activator("period:p1")?.tagName).toBe("A");
  expect(activator("period:p1")?.getAttribute("href")).toBe("/periods/period/p1");
  expect(activator("period:p1")!.getAttribute("aria-label")).toBe("Edit Lunch");
  expect(grid.shadowRoot!.querySelectorAll("a.row-activate")).toHaveLength(3);
  expect(activator("department:restaurant")).toBeNull();
  expect(activator("department:bar")).toBeNull();
  await userEvent.click(cell(grid, "period:p1", "customerMenu")!, { force: true });
  await expect.poll(() => dialogOf(el)?.period?.id).toBe("p1");
  dialogOf(el)!.dispatchEvent(new CustomEvent("period-close", { bubbles: true, composed: true }));
  await expect.poll(() => dialogOf(el)).toBeNull();

  expect(grid.columns.find((c) => c.key === "actions")?.pinned).toBe("end");
  for (const key of ["department:restaurant", "department:bar"])
    expect(
      grid.shadowRoot!.querySelector(`tr[data-row-key="${key}"] [data-test=delete-period]`),
      key,
    ).toBeNull();
  expect(grid.shadowRoot!.querySelectorAll("[data-test=delete-period]")).toHaveLength(3);
  for (const [key, name] of [
    ["period:p1", "Lunch"],
    ["period:p2", "Christmas set menu"],
    ["period:p3", "All day"],
  ]) {
    const bins = cell(grid, key!, "actions")!.querySelectorAll("[data-test=delete-period]");
    const action = cell(grid, key!, "actions")!.querySelector("[data-test=edit-period]")!;
    expect(action.getAttribute("href")).toBe(`/periods/period/${key!.slice(7)}`);
    expect(action.getAttribute("href")).toBe(
      action.closest("tr")!.querySelector("a.row-activate")!.getAttribute("href"),
    );
    expect(bins, key).toHaveLength(1);
    expect(bins[0]!.getAttribute("aria-label")).toBe(`Delete ${name}`);
    expect(
      cell(grid, key!, "actions")!.querySelector("[data-test=edit-period]")!.textContent!.trim(),
    ).toBe("Edit");
  }
  expect(grid.shadowRoot!.querySelectorAll("wt-row-actions")).toHaveLength(3);
  expect(el.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
  const bin = cell(grid, "period:p1", "actions")!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=delete-period]",
  )!;
  const menu = cell(grid, "period:p1", "actions")!.querySelector("wt-row-actions")!;
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  await userEvent.click(bin.shadowRoot!.querySelector("button")!);
  await expect
    .poll(() => el.shadowRoot!.querySelector("period-delete-dialog")?.period?.id)
    .toBe("p1");
  expect(dialogOf(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("h1")!.textContent!.trim()).toBe("Periods");
  expect(el.shadowRoot!.querySelector("[data-test=add-period]")!.textContent!.trim()).toBe(
    "Add period",
  );
});

it("an Open in chip in a clickable row follows its link and opens no period dialog", async () => {
  const el = await mount();
  const grid = await loaded(el);
  await expect.poll(() => grid.shadowRoot!.querySelectorAll("a[part~=chip]").length).toBe(3);
  const chip = cell(grid, "period:p1", "paintedIn")!.querySelector<HTMLAnchorElement>(
    "a[part~=chip]",
  )!;
  const clicks: { target: EventTarget | undefined; defaultPrevented: boolean }[] = [];
  const record = (event: Event) => {
    clicks.push({ target: event.composedPath()[0], defaultPrevented: event.defaultPrevented });
    event.preventDefault();
  };
  window.addEventListener("click", record);
  try {
    await userEvent.click(chip);
    expect(clicks).toEqual([{ target: chip, defaultPrevented: false }]);
    await el.updateComplete;
    expect(dialogOf(el)).toBeNull();
    await userEvent.click(cell(grid, "period:p1", "customerMenu")!, { force: true });
    await expect.poll(() => dialogOf(el)?.period?.id).toBe("p1");
  } finally {
    window.removeEventListener("click", record);
  }
});

it("at 390px period rows keep their swatches and menus inside the available width", async () => {
  const previous = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(390, 844);
  try {
    const el = await mount(
      answering(
        () => {
          const read = withWinterHours();
          read.departments[0]!.periods[1]!.name = "ChristmasSetMenuForTheRestaurantAndItsTerrace";
          read.departments[0]!.runningPeriodId = "p2";
          return read;
        },
        () => {
          const rows = paintedIn();
          rows[0]!.seasons[0]!.name =
            "Summer on the restaurant terrace and in the upstairs dining room";
          return rows;
        },
      ),
    );
    const grid = await loaded(el);
    const root = grid.shadowRoot!;
    await expect.poll(() => grid.hasAttribute("phone-rows")).toBe(true);
    const rows = [...root.querySelectorAll<HTMLElement>('tr[data-row-key^="period:"]')];
    const long = rows[1]!;
    const swatches = rows.map((row) =>
      row.querySelector("[part~=swatch]")!.getBoundingClientRect(),
    );
    expect(
      long.querySelector('[part="phone-row-title"]')!.getBoundingClientRect().height,
    ).toBeGreaterThan(
      rows[0]!.querySelector('[part="phone-row-title"]')!.getBoundingClientRect().height,
    );
    const name = document.createRange();
    name.selectNodeContents(long.querySelector('[part="name"]')!);
    expect(swatches[1]!.right).toBeLessThan(name.getClientRects()[0]!.left);
    expect(swatches.map(({ width, height }) => [width, height])).toEqual([
      [14, 14],
      [14, 14],
      [14, 14],
    ]);
    expect(el.scrollWidth).toBe(el.clientWidth);
    expect(rows[0]!.textContent!.replace(/\s+/g, " ")).toContain(
      "Wed 20:00–00:30 · Sat–Sun 09:00–13:00, 16:00–20:00",
    );
    expect(rows[0]!.textContent!.replace(/\s+/g, " ")).toContain(
      "Lunch menu · Staff-only menus: Staff snacks, Wine list",
    );
    expect(
      [...rows[0]!.querySelectorAll("[part=hours-span]")].map((span) => [
        span.textContent,
        getComputedStyle(span).whiteSpace,
      ]),
    ).toEqual([
      ["Wed 20:00–00:30", "nowrap"],
      ["· Sat–Sun 09:00–13:00,", "nowrap"],
      ["16:00–20:00", "nowrap"],
    ]);
    expect(long.querySelector("[part=chips]")).toBeNull();
    const season = rows[0]!.querySelector<HTMLAnchorElement>("a[data-painted-in]")!;
    const seasonBox = season.getBoundingClientRect();
    expect(seasonBox.right).toBeLessThanOrEqual(grid.getBoundingClientRect().right);
    expect(seasonBox.height).toBeGreaterThan(
      rows[0]!.querySelectorAll("a[data-painted-in]")[1]!.getBoundingClientRect().height,
    );
    const setHours = long.querySelector<HTMLAnchorElement>('a[href*="/paint/"]')!;
    const clicked: { path: string; prevented: boolean }[] = [];
    const follow = (event: MouseEvent) => {
      const link = event.composedPath()[0];
      if (link !== season && link !== setHours) return;
      clicked.push({
        path: (link as HTMLAnchorElement).pathname,
        prevented: event.defaultPrevented,
      });
      event.preventDefault();
    };
    window.addEventListener("click", follow);
    try {
      await userEvent.click(season);
      await userEvent.click(setHours);
      expect(clicked).toEqual([
        {
          path: "/opening-hours/view/season/season/summer/department/restaurant",
          prevented: false,
        },
        {
          path: "/opening-hours/view/season/season/winter/department/restaurant/paint/p2",
          prevented: false,
        },
      ]);
      expect(dialogOf(el)).toBeNull();
    } finally {
      window.removeEventListener("click", follow);
    }
    await clickRowBlank(rows[0]!.querySelector('[part="phone-menus"]')!, (box) => ({
      x: box.width / 2,
      y: box.height / 2,
    }));
    await expect.poll(() => dialogOf(el)?.period?.id).toBe("p1");
  } finally {
    await page.viewport(...previous);
  }
});

it("opens a period from its draggable link", async () => {
  const el = await mount(answering());
  const grid = await loaded(el);
  const link = grid.shadowRoot!.querySelector<HTMLAnchorElement>(
    'tr[data-row-key="period:p1"] a.row-activate',
  )!;
  expect(link.draggable).toBe(true);
  await userEvent.click(link);
  await expect.poll(() => dialogOf(el)?.period?.id).toBe("p1");
});

it("a venue viewer sees the list and its links but no Add and no actions column", async () => {
  const el = await mount(answering(), true);
  const grid = await loaded(el);
  expect(grid.columns.some((c) => c.key === "actions")).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-test=add-period]")).toBeNull();
  expect(keys(grid)).toHaveLength(5);
  await expect.poll(() => grid.shadowRoot!.querySelectorAll("a[part~=chip]").length).toBe(3);
  expect(grid.shadowRoot!.querySelectorAll(".row-activate")).toHaveLength(0);
});

it("names a missing menu by its recorded id", async () => {
  const data = model();
  data.menus = [{ id: "lunch", name: "Lunch menu", active: true, includes: [] }];
  const el = await mount(answering(() => data));
  const grid = await loaded(el);
  expect(cell(grid, "period:p3", "customerMenu")!.textContent!.trim()).toBe("bar");
  expect(cell(grid, "period:p1", "staffMenus")!.textContent!.trim()).toBe("staff, wine");
  expect(cell(grid, "period:p2", "staffMenus")!.textContent!.trim()).toBe("—");
});

it("recovers a failed first read and ignores reads that answer after removal", async () => {
  let reads = 0;
  let resolve!: (data: OpeningHoursModel) => void;
  const el = await mount(
    answering(() => {
      if (++reads === 1) throw new Error("offline");
      if (reads === 2) return model();
      return new Promise<OpeningHoursModel>((done) => {
        resolve = done;
      });
    }),
  );
  await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
  expect(table(el)!.readError!.message).toBe("Periods could not be loaded.");
  expect(failedPanels(el)[0]!.getRootNode()).toBe(table(el)!.shadowRoot);
  el.api.rereadWatches();
  const grid = await loaded(el);
  expect(grid.readError).toBeUndefined();
  expect(failedWords(el)).toEqual([]);
  el.api.rereadWatches();
  el.remove();
  const data = model();
  data.departments = [];
  resolve(data);
  await new Promise((done) => setTimeout(done, 0));
  await el.updateComplete;
  expect(table(el)).toBe(grid);
  expect(keys(grid)).toHaveLength(5);
});

it("shows one panel when seasons and special days cannot be read, and Try again reads it again", async () => {
  let reads = 0;
  const el = await mount(
    answering(model, () => {
      if (++reads === 1) throw new Error("offline");
      return paintedIn();
    }),
  );
  const grid = await loaded(el);
  await expect
    .poll(() => failedWords(el))
    .toEqual(["The seasons and special days of each period could not be loaded."]);
  expect(failedPanels(el)[0]!.getRootNode()).toBe(el.shadowRoot);
  expect(failedPanels(el)[0]!.closest("[data-test=read-error]")).not.toBeNull();
  expect(grid.readError).toBeUndefined();
  tryAgain(el).click();
  await expect.poll(() => failedWords(el)).toEqual([]);
  expect(reads).toBe(2);
  await expect.poll(() => grid.shadowRoot!.querySelectorAll("a[part~=chip]").length).toBe(3);
});

it("draws the table's grey shapes until the periods are first read", async () => {
  let answer!: (data: OpeningHoursModel) => void;
  const el = await mount(
    answering(
      () =>
        new Promise((done) => {
          answer = done;
        }),
    ),
  );
  expect(table(el)?.loading).toBe(true);
  await expect
    .poll(() => table(el)!.shadowRoot!.querySelectorAll("wt-placeholder").length)
    .toBeGreaterThan(0);
  answer(model());
  const grid = await loaded(el);
  expect(grid.loading).toBe(false);
  expect(grid.shadowRoot!.querySelector("wt-placeholder")).toBeNull();
});

it.each([false, true])(
  "Try again reads the periods, where they are painted and the floor plans again (live data: %s)",
  async (live) => {
    const reads = { periods: 0, painted: 0, floorPlans: 0 };
    let down = true;
    const read = <T>(name: keyof typeof reads, value: () => T) => {
      reads[name]++;
      if (down) throw new Error("offline");
      return value();
    };
    const el = await mount(
      answering(
        () => read("periods", model),
        () => read("painted", paintedIn),
        () => read("floorPlans", noTables),
      ),
      false,
      live ? new LiveData() : undefined,
    );
    await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
    await expect.poll(() => reads).toEqual({ periods: 1, painted: 1, floorPlans: 1 });
    down = false;
    tryAgain(el).click();
    await expect.poll(() => reads).toEqual({ periods: 2, painted: 2, floorPlans: 2 });
    await loaded(el);
    await expect.poll(() => failedWords(el)).toEqual([]);
  },
);

type ReadName = "periods" | "painted" | "floorPlans";
/** A screen whose reads each wait until `settle` answers or fails every one of that name sent. */
async function mountHeld(live: boolean, periods: () => OpeningHoursModel = model) {
  const waiting: Record<ReadName, ((ok: boolean) => void)[]> = {
    periods: [],
    painted: [],
    floorPlans: [],
  };
  const held = <T>(name: ReadName, value: () => T) =>
    new Promise<T>((done, fail) => {
      waiting[name].push((ok) => (ok ? done(value()) : fail(new Error("offline"))));
    });
  const el = await mount(
    answering(
      () => held("periods", periods),
      () => held("painted", paintedIn),
      () => held("floorPlans", noTables),
    ),
    false,
    live ? new LiveData() : undefined,
  );
  const settle = async (name: ReadName, ok: boolean) => {
    await expect.poll(() => waiting[name].length).toBeGreaterThan(0);
    for (const answer of waiting[name].splice(0)) answer(ok);
  };
  return { el, settle };
}
/** Where the keyboard is, by the panel it can be on. */
function keyboardAt(el: PeriodsList) {
  const focused = deepActiveElement();
  const panel = failedPanels(el).find((drawn) =>
    composedContains(drawn.querySelector("[data-first-read-retry]")!, focused),
  );
  if (!panel) return focused?.localName;
  const words = panel.querySelector("[role=alert]")!.textContent!.trim();
  return `${panel.getRootNode() === el.shadowRoot ? "page" : "table"}: ${words}`;
}
async function pressTryAgain(el: PeriodsList) {
  tryAgain(el).focus();
  expect(composedContains(tryAgain(el), deepActiveElement())).toBe(true);
  await userEvent.keyboard("{Enter}");
}
const IN_TABLE = "table: Periods could not be loaded.";
const PAINTED_IN_PAGE = "page: The seasons and special days of each period could not be loaded.";
const PLANS_IN_PAGE = "page: Floor plans could not be loaded.";

it.each([false, true])(
  "the keyboard follows Try again from the table to the page, and goes to the heading once every read is back (live data: %s)",
  async (live) => {
    const { el, settle } = await mountHeld(live);
    for (const name of ["periods", "painted", "floorPlans"] as const) await settle(name, false);
    await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
    await pressTryAgain(el);
    expect(keyboardAt(el)).toBe(IN_TABLE);
    await settle("periods", true);
    await expect.poll(() => keyboardAt(el)).toBe(PAINTED_IN_PAGE);
    await settle("painted", true);
    await expect.poll(() => keyboardAt(el)).toBe(PLANS_IN_PAGE);
    await settle("floorPlans", true);
    await expect.poll(() => keyboardAt(el)).toBe("h1");
    expect(failedWords(el)).toEqual([]);
    expect(getComputedStyle(el.shadowRoot!.querySelector("h1")!).outlineStyle).toBe("none");
  },
);

it.each([false, true])(
  "the keyboard follows Try again from the page into the table (live data: %s)",
  async (live) => {
    const { el, settle } = await mountHeld(live);
    await settle("painted", false);
    await expect
      .poll(() => failedWords(el))
      .toEqual(["The seasons and special days of each period could not be loaded."]);
    await pressTryAgain(el);
    expect(keyboardAt(el)).toBe(PAINTED_IN_PAGE);
    await settle("periods", false);
    await expect.poll(() => keyboardAt(el)).toBe(IN_TABLE);
  },
);

it.each([false, true])(
  "the keyboard goes from the table's Try again straight to the heading when the only failed read is back (live data: %s)",
  async (live) => {
    const { el, settle } = await mountHeld(live);
    await settle("painted", true);
    await settle("floorPlans", true);
    await settle("periods", false);
    await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
    await pressTryAgain(el);
    await settle("periods", true);
    await expect.poll(() => keyboardAt(el)).toBe("h1");
  },
);

it("the keyboard follows Try again from the table to the page when there are no departments", async () => {
  const { el, settle } = await mountHeld(false, () => ({ ...model(), departments: [] }));
  await settle("painted", false);
  await settle("periods", false);
  await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
  await pressTryAgain(el);
  await settle("periods", true);
  await expect.poll(() => table(el)?.rows).toHaveLength(0);
  await expect.poll(() => keyboardAt(el)).toBe(PAINTED_IN_PAGE);
});

/** Holds the table's own draws, which follow the screen's, until the returned function is called. */
function holdDraws(grid: WtDataTable<PeriodRow>) {
  const drawn = grid as unknown as { scheduleUpdate?: () => Promise<void> };
  const prototype = Object.getPrototypeOf(grid) as { scheduleUpdate: () => void };
  let release!: () => void;
  const released = new Promise<void>((done) => (release = done));
  drawn.scheduleUpdate = async () => {
    await released;
    prototype.scheduleUpdate.call(grid);
  };
  return () => {
    delete drawn.scheduleUpdate;
    release();
  };
}

/** The keyboard has left the page's Try again for one the table has not drawn yet. */
async function moveHeldByTable() {
  const { el, settle } = await mountHeld(false);
  await settle("painted", false);
  await expect.poll(() => failedWords(el)).toHaveLength(1);
  await pressTryAgain(el);
  const release = holdDraws(table(el)!);
  await settle("periods", false);
  await expect.poll(() => failedWords(el)).toEqual([]);
  expect(keyboardAt(el)).toBe("body");
  return { el, settle, release };
}
const settled = () => new Promise((done) => setTimeout(done, 0));

it("a read that comes back while the keyboard's move waits for the table does not lose the keyboard", async () => {
  const { el, settle, release } = await moveHeldByTable();
  el.api.rereadWatches();
  await settle("periods", true);
  await expect
    .poll(() => failedWords(el))
    .toEqual(["The seasons and special days of each period could not be loaded."]);
  expect(keyboardAt(el)).toBe("body");
  release();
  await expect.poll(() => keyboardAt(el)).toBe(PAINTED_IN_PAGE);
});

it("the keyboard is not put on a Try again the table is about to take away", async () => {
  const { el, settle } = await mountHeld(false);
  await settle("painted", false);
  await expect.poll(() => failedWords(el)).toHaveLength(1);
  await pressTryAgain(el);
  const grid = table(el)!;
  let finishFirstMove!: () => void;
  const firstMove = new Promise<boolean>((done) => (finishFirstMove = () => done(true)));
  Object.defineProperty(grid, "updateComplete", { configurable: true, get: () => firstMove });
  await settle("periods", false);
  await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
  expect(keyboardAt(el)).toBe("body");
  Reflect.deleteProperty(grid, "updateComplete");
  const release = holdDraws(grid);
  el.api.rereadWatches();
  await settle("painted", true);
  await settle("periods", true);
  await expect.poll(() => grid.readError).toBeUndefined();
  finishFirstMove();
  await settled();
  release();
  await expect.poll(() => failedWords(el)).toEqual([]);
  await expect.poll(() => keyboardAt(el)).toBe("h1");
});

it("leaves the keyboard on a control the person goes to while its move waits for the table", async () => {
  const { el, release } = await moveHeldByTable();
  const other = document.createElement("button");
  hosts.push(other);
  document.body.append(other);
  other.focus();
  release();
  await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
  await settled();
  expect(deepActiveElement()).toBe(other);
});

it("a screen taken off the page does not take the keyboard when it is put back", async () => {
  const { el, release } = await moveHeldByTable();
  el.remove();
  document.body.append(el);
  release();
  await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
  await settled();
  expect(keyboardAt(el)).toBe("body");
});

it.each([false, true])(
  "leaves a person who has left Try again for the page where they are (live data: %s)",
  async (live) => {
    const { el, settle } = await mountHeld(live);
    await settle("painted", false);
    await settle("floorPlans", true);
    await settle("periods", false);
    await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
    await userEvent.click(tryAgain(el));
    await userEvent.click(el.shadowRoot!.querySelector(".intro")!, { position: { x: 2, y: 2 } });
    expect(keyboardAt(el)).toBe("body");
    await settle("periods", true);
    await expect
      .poll(() => failedWords(el))
      .toEqual(["The seasons and special days of each period could not be loaded."]);
    await settled();
    expect(keyboardAt(el)).toBe("body");
    await settle("painted", true);
    await expect.poll(() => failedWords(el)).toEqual([]);
    await settled();
    expect(keyboardAt(el)).toBe("body");
  },
);

it("on a period's page, the keyboard goes from Try again to that page's heading, and stays in the form when it is there", async () => {
  history.replaceState({}, "", "/periods/period/p1");
  const { el, settle } = await mountHeld(false);
  await settle("periods", true);
  await settle("floorPlans", true);
  await settle("painted", false);
  await expect.poll(() => dialogOf(el)?.period?.id).toBe("p1");
  await expect
    .poll(() => failedWords(el))
    .toEqual(["The seasons and special days of each period could not be loaded."]);
  await pressTryAgain(el);
  await settle("painted", true);
  await expect.poll(() => keyboardAt(el)).toBe("h1");
  expect(deepActiveElement()!.textContent!.trim()).toBe("Lunch");

  el.api.rereadWatches();
  await settle("painted", false);
  await expect.poll(() => failedWords(el)).toHaveLength(1);
  await pressTryAgain(el);
  const name = dialogOf(el)!.shadowRoot!.querySelector<HTMLElement>("wt-input")!;
  name.focus();
  await settle("painted", true);
  await expect.poll(() => failedWords(el)).toEqual([]);
  await settled();
  expect(composedContains(name, deepActiveElement())).toBe(true);
});

it("says the box cannot be reached when any of the three reads could not reach it", async () => {
  const el = await mount(
    answering(
      () => Promise.reject(new Error("down")),
      paintedIn,
      () => Promise.reject({ code: "connection.failed" }),
    ),
  );
  await expect.poll(() => failedWords(el)).toEqual(["Can't reach the box."]);
});

it("with no departments, a failed periods read replaces the empty sentence with the panel", async () => {
  const data = model();
  data.departments = [];
  let down = false;
  const el = await mount(
    answering(() => {
      if (down) throw new Error("down");
      return data;
    }),
  );
  const sentence = () => table(el)?.shadowRoot?.querySelector(".empty-read-message") ?? null;
  await expect
    .poll(() => sentence()?.textContent)
    .toBe("No departments yet. Add one in Departments.");
  expect(failedWords(el)).toEqual([]);
  const grid = table(el)!;
  const toolbar = grid.shadowRoot!.querySelector("[part=toolbar]")!;
  expect(toolbar.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(getComputedStyle(sentence()!.closest(".empty")!).borderTopStyle).toBe("solid");
  down = true;
  el.api.rereadWatches();
  await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
  expect(failedPanels(el)[0]!.getRootNode()).toBe(grid.shadowRoot);
  expect(toolbar.isConnected).toBe(true);
  expect(sentence()).toBeNull();
  down = false;
  tryAgain(el).click();
  await expect.poll(sentence).not.toBeNull();
  expect(failedWords(el)).toEqual([]);
});

it.each([1280, 390])(
  "at %i px, says nothing is there only while the read that would show it is working",
  async (width) => {
    await page.viewport(width, 900);
    const down = { periods: false, painted: false };
    const el = await mount(
      answering(
        () => {
          if (down.periods) throw new Error("down");
          const read = withWinterHours();
          read.departments[2]!.periods = [];
          return read;
        },
        () => {
          if (down.painted) throw new Error("down");
          return paintedIn();
        },
      ),
    );
    const grid = await loaded(el);
    const phone = width === 390;
    await expect.poll(() => grid.hasAttribute("phone-rows")).toBe(phone);
    const shown = () =>
      grid.shadowRoot!.querySelector<HTMLElement>("tbody")!.innerText.replace(/\s+/g, " ");
    const absences = () =>
      ["No periods", "No hours yet.", "Set hours", "Nowhere yet"].filter((words) =>
        shown().includes(words),
      );
    const forPeriods = ["No periods"];
    const link = ["Set hours"];
    const forPainted = ["No hours yet.", ...link, ...(phone ? [] : ["Nowhere yet"])];
    const readThings = () => {
      for (const words of ["Restaurant", "Lunch", "Christmas set menu", "Bar", "Lunch menu"])
        expect(shown()).toContain(words);
      for (const words of ["20:00–00:30", "Summer", "Winter", "Company dinners"])
        expect(shown()).toContain(words);
      expect(grid.shadowRoot!.querySelectorAll("wt-row-actions")).toHaveLength(2);
    };
    await expect.poll(absences).toEqual([...forPeriods, ...forPainted]);
    readThings();

    down.periods = true;
    el.api.rereadWatches();
    await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
    await expect.poll(absences).toEqual(forPainted);
    readThings();

    down.periods = false;
    down.painted = true;
    el.api.rereadWatches();
    await expect
      .poll(() => failedWords(el))
      .toEqual(["The seasons and special days of each period could not be loaded."]);
    await expect.poll(absences).toEqual([...forPeriods, ...link]);
    readThings();

    down.painted = false;
    el.api.rereadWatches();
    await expect.poll(() => failedWords(el)).toEqual([]);
    await expect.poll(absences).toEqual([...forPeriods, ...forPainted]);
    readThings();
  },
);

it.each([1280, 390])(
  "at %i px, keeps the keyboard on Set hours while where periods are painted cannot be read",
  async (width) => {
    await page.viewport(width, 900);
    let down = false;
    const el = await mount(
      answering(withWinterHours, () => {
        if (down) throw new Error("down");
        return paintedIn();
      }),
    );
    const grid = await loaded(el);
    const phone = width === 390;
    await expect.poll(() => grid.hasAttribute("phone-rows")).toBe(phone);
    const box = () => cell(grid, "period:p2", phone ? "period" : "hours")!;
    const setHours = () => box().querySelector<HTMLAnchorElement>("[part=set-hours]");
    await expect.poll(setHours).not.toBeNull();
    const link = setHours()!;
    const href = link.getAttribute("href");
    const words = () =>
      (phone ? box().querySelector<HTMLElement>("[part=phone-hours]") : box())?.innerText.trim();
    expect(words()).toBe("No hours yet. Set hours");
    const start = box().querySelector("[part~=muted]")!.getBoundingClientRect().left;
    expect(link.getBoundingClientRect().left).toBeGreaterThan(start);
    link.focus();

    down = true;
    el.api.rereadWatches();
    await expect
      .poll(() => failedWords(el))
      .toEqual(["The seasons and special days of each period could not be loaded."]);
    await expect.poll(() => words() ?? "").not.toContain("No hours yet.");
    expect(deepActiveElement()).toBe(link);
    expect(setHours()).toBe(link);
    expect(words()).toBe("Set hours");
    expect(link.getAttribute("href")).toBe(href);
    expect(link.getBoundingClientRect().left).toBeCloseTo(start, 1);

    down = false;
    el.api.rereadWatches();
    await expect.poll(() => failedWords(el)).toEqual([]);
    await expect.poll(words).toBe("No hours yet. Set hours");
    expect(setHours()).toBe(link);
    expect(deepActiveElement()).toBe(link);
  },
);

it.each([
  { width: 1280, without: "permission to edit" },
  { width: 390, without: "permission to edit" },
  { width: 1280, without: "a season" },
  { width: 390, without: "a season" },
])(
  "at $width px without $without, a period's missing hours leave nothing while painting cannot be read",
  async ({ width, without }) => {
    await page.viewport(width, 900);
    let down = false;
    const el = await mount(
      answering(
        () =>
          without === "a season" ? { ...model(), seasons: [], currentSeasonId: null } : model(),
        () => {
          if (down) throw new Error("down");
          return [{ periodId: "p2", seasons: [], specialDays: [] }];
        },
      ),
      without === "permission to edit",
    );
    const grid = await loaded(el);
    const phone = width === 390;
    await expect.poll(() => grid.hasAttribute("phone-rows")).toBe(phone);
    const box = () => cell(grid, "period:p2", phone ? "period" : "hours")!;
    await expect.poll(() => box().innerText).toContain("No hours yet.");
    expect(box().innerText).not.toContain("Set hours");

    down = true;
    el.api.rereadWatches();
    await expect
      .poll(() => failedWords(el))
      .toEqual(["The seasons and special days of each period could not be loaded."]);
    await expect.poll(() => box().innerText).not.toContain("No hours yet.");
    if (phone) expect(box().querySelector("[part=phone-hours]")).toBeNull();
    else expect(box().innerText.trim()).toBe("");
  },
);

it("with no departments, another failed read shows its panel above the empty sentence", async () => {
  const data = model();
  data.departments = [];
  const el = await mount(
    answering(
      () => data,
      () => Promise.reject(new Error("down")),
    ),
  );
  const sentence = () => table(el)?.shadowRoot?.querySelector(".empty-read-message") ?? null;
  await expect.poll(sentence).not.toBeNull();
  await expect
    .poll(() => failedWords(el))
    .toEqual(["The seasons and special days of each period could not be loaded."]);
  const panel = failedPanels(el)[0]!.getBoundingClientRect();
  expect(panel.bottom).toBeLessThanOrEqual(sentence()!.getBoundingClientRect().top);
});

it.each(["gl-ES", "eu-ES"] as const)(
  "offers the %s add action and staff menus column",
  async (locale) => {
    setLocale(locale);
    const el = await mount();
    const grid = await loaded(el);
    expect(grid.lang).toBe(locale);
    const words = VENUE_SERVICE_STRINGS[locale];
    expect(el.shadowRoot!.querySelector("[data-test=add-period]")!.textContent!.trim()).toBe(
      words["period.add_button"],
    );
    expect(grid.shadowRoot!.textContent).toContain(words["opening.staff_menus"]);
  },
);

it("Spanish: the heading, the add button, the column headings and the not-painted note", async () => {
  setLocale("es");
  const el = await mount();
  const grid = await loaded(el);
  expect(el.shadowRoot!.querySelector("h1")!.textContent!.trim()).toBe(
    VENUE_SERVICE_STRINGS.es["period.title"],
  );
  expect(el.shadowRoot!.querySelector("[data-test=add-period]")!.textContent!.trim()).toBe(
    VENUE_SERVICE_STRINGS.es["period.add_button"],
  );
  const headers = [...grid.shadowRoot!.querySelectorAll("tbody th")].map((th) =>
    th.textContent!.trim(),
  );
  expect(headers).toEqual(
    expect.arrayContaining([
      expect.stringContaining(VENUE_SERVICE_STRINGS.es["period.column.period"]),
      expect.stringContaining(VENUE_SERVICE_STRINGS.es["period.customer_menu"]),
      expect.stringContaining(VENUE_SERVICE_STRINGS.es["opening.staff_menus"]),
      expect.stringContaining(VENUE_SERVICE_STRINGS.es["period.painted_in"]),
    ]),
  );
  expect(headers).not.toEqual(
    expect.arrayContaining([
      expect.stringContaining(VENUE_SERVICE_STRINGS.es["period.floor_plan"]),
    ]),
  );
  await expect.poll(() => grid.shadowRoot!.textContent).toContain("En ningún sitio todavía");
  expect(
    cell(grid, "period:p1", "actions")!
      .querySelector("[data-test=delete-period]")!
      .getAttribute("aria-label"),
  ).toBe("Eliminar Lunch");
});

// Verdana is about as wide as CI's Linux system font.
it.each(
  ["en", "es"].flatMap((locale) => ["", 'Verdana, "DejaVu Sans"'].map((font) => [locale, font])),
)(
  "M1: at 1280 the table fits its frame with five long Open in chips (%s, font %j)",
  async (locale, font) => {
    const previous = [window.innerWidth, window.innerHeight];
    await page.viewport(1280, 900);
    setLocale(locale);
    try {
      // The LOOK's demo venue: its names, menus and four seasons, plus a special day.
      const data = model();
      data.menus = [
        { id: "casa", name: "Casa Delgado", active: true, includes: [] },
        { id: "deli", name: "Deli takeaway", active: true, includes: [] },
      ];
      data.seasons = [
        { id: "spring", name: "Spring", startsOn: "03-01", colour: "green" },
        { id: "summer", name: "Summer", startsOn: "06-01", colour: "amber" },
        { id: "autumn", name: "Autumn", startsOn: "09-01", colour: "orange" },
        { id: "winter", name: "Winter", startsOn: "12-01", colour: "blue" },
      ];
      data.departments = [
        {
          ...data.departments[0]!,
          name: "Restaurant and bar",
          periods: [
            period("p1", "Open", { menuId: "casa", staffMenuIds: ["deli"] }),
            period("p2", "Breakfast", { menuId: "casa", staffMenuIds: ["deli"] }),
          ],
        },
      ];
      const painted = [
        {
          periodId: "p1",
          seasons: data.seasons.map(({ id, name }) => ({ id, name })),
          specialDays: [{ id: "sd1", name: "New Year's Eve" }],
        },
        { periodId: "p2", seasons: [], specialDays: [] },
      ];
      const frame = document.createElement("div");
      applyTokens(frame);
      document.body.append(frame);
      hosts.push(frame);
      const el = await mount(
        answering(
          () => data,
          () => painted,
        ),
      );
      if (font) {
        const family = getComputedStyle(el).getPropertyValue("--wt-font-family");
        expect(family).not.toBe("");
        el.style.setProperty("--wt-font-family", `${font}, ${family}`);
      }
      frame.append(el);
      const grid = await loaded(el);
      await expect.poll(() => grid.shadowRoot!.querySelectorAll("a[part~=chip]").length).toBe(5);
      await grid.updateComplete;
      const scroll = grid.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
      expect(scroll.clientWidth).toBeGreaterThan(800);
      expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth + 1);
      for (const cell of grid.shadowRoot!.querySelectorAll<HTMLElement>("th, td"))
        expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth + 1);
      for (const chip of grid.shadowRoot!.querySelectorAll<HTMLElement>("a[part~=chip]"))
        expect(getComputedStyle(chip).whiteSpace).toBe("nowrap");
    } finally {
      await page.viewport(previous[0]!, previous[1]!);
    }
  },
);

it.each([900, 948])(
  "keeps the standard season chips in two lines at %ipx of content",
  async (width) => {
    const data = withWinterHours();
    data.departments[0]!.runningPeriodId = "p1";
    const seasons = ["Spring", "Summer", "Autumn", "Winter"].map((name) => ({
      id: name.toLowerCase(),
      name,
    }));
    const el = await mount(
      answering(
        () => data,
        () => [{ periodId: "p1", seasons, specialDays: [] }],
        withTables,
      ),
    );
    el.style.inlineSize = `${width}px`;
    const grid = await loaded(el);
    const chips = () => [...cell(grid, "period:p1", "paintedIn")!.querySelectorAll("a")];
    await expect.poll(() => chips().length).toBe(4);
    expect(
      new Set(chips().map((chip) => chip.getBoundingClientRect().top)).size,
    ).toBeLessThanOrEqual(2);
    const scroll = grid.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth + 1);
  },
);

/** As the server lists them: Bar has no zone with a table, so it is absent. */
function withTables(): PeriodFloorPlans {
  const set = (id: string, name: string, isDefault = false) => ({ id, name, isDefault });
  return {
    departments: [
      { id: "restaurant", sets: [set("house", "House", true), set("dinner", "Dinner")] },
    ],
  };
}
function plannedModel(): OpeningHoursModel {
  const read = model();
  return {
    ...read,
    departments: read.departments.map((department) =>
      department.id === "restaurant"
        ? {
            ...department,
            periods: department.periods.map((entry) =>
              entry.id === "p1" ? { ...entry, floorPlanSetId: "dinner" } : entry,
            ),
          }
        : department,
    ),
  };
}

it("Floor plan follows Staff-only menus, shows a fixed set and shows the inherited default in muted text", async () => {
  const el = await mount(answering(plannedModel, paintedIn, withTables));
  const grid = await loaded(el);
  await expect.poll(() => grid.columns.map((c) => c.key)).toContain("floorPlan");
  await grid.updateComplete;
  expect(grid.columns.map((c) => c.key)).toEqual([
    "period",
    "hours",
    "customerMenu",
    "staffMenus",
    "floorPlan",
    "paintedIn",
    "actions",
  ]);
  expect(grid.columns.find((c) => c.key === "floorPlan")!.label).toBe("Floor plan");
  expect(cell(grid, "period:p1", "floorPlan")!.textContent!.trim()).toBe("Dinner");
  const inherited = cell(grid, "period:p2", "floorPlan")!.querySelector("[part=muted]");
  expect(inherited?.textContent?.trim()).toBe("House");
  expect(getComputedStyle(inherited!).color).not.toBe(
    getComputedStyle(cell(grid, "period:p1", "floorPlan")!).color,
  );
  expect(cell(grid, "period:p3", "floorPlan")!.textContent!.trim()).toBe("—");
  expect(cell(grid, "department:restaurant", "floorPlan")).toBeNull();
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  await grid.updateComplete;
  expect(grid.columns.find((c) => c.key === "floorPlan")!.label).toBe(
    VENUE_SERVICE_STRINGS.es["period.floor_plan"],
  );
  expect(cell(grid, "period:p2", "floorPlan")!.textContent!.trim()).toBe("House");
});

it("no Floor plan column while no department has a zone with tables", async () => {
  const empty = noTables();
  const grid = await loaded(await mount(answering(model, paintedIn, () => empty)));
  await new Promise((resolve) => setTimeout(resolve, 50));
  await grid.updateComplete;
  expect(grid.columns.map((c) => c.key)).not.toContain("floorPlan");
});

it("the period dialog opened from a row offers the department's sets and sends the chosen one", async () => {
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  const read = answering(plannedModel, paintedIn, withTables);
  const el = await mount((async (
    path: string,
    method: string,
    body: unknown,
    ...rest: unknown[]
  ) => {
    if (method === "PATCH") {
      writes.push({ path, body: body as Record<string, unknown> });
      return undefined;
    }
    return (read as (...args: unknown[]) => unknown)(path, method, body, ...rest);
  }) as DashboardRequest);
  const grid = await loaded(el);
  await expect.poll(() => grid.columns.map((c) => c.key)).toContain("floorPlan");
  await userEvent.click(cell(grid, "period:p1", "customerMenu")!, { force: true });
  await expect.poll(() => dialogOf(el)?.period?.id).toBe("p1");
  const dialog = dialogOf(el)!;
  await dialog.updateComplete;
  const plan =
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=floorPlanSetId]",
    )!;
  expect(plan.value).toBe("dinner");
  expect(plan.options.map((o) => o.label)).toEqual(["Inherit: House", "House", "Dinner"]);
  plan.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "" }, bubbles: true, composed: true }),
  );
  await dialog.updateComplete;
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=save-period]")!.click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.path).toMatch(/\/menu-periods\/p1$/);
  expect(writes[0]!.body.floorPlanSetId).toBeNull();
});

it("says when the floor plan sets cannot be read", async () => {
  const el = await mount(answering(model, paintedIn, () => Promise.reject(new Error("down"))));
  await loaded(el);
  await expect.poll(() => failedWords(el)).toEqual(["Floor plans could not be loaded."]);
  const grid = table(el)!;
  expect(failedPanels(el)[0]!.getRootNode()).toBe(el.shadowRoot);
  expect(keys(grid)).toHaveLength(5);
  expect(getComputedStyle(grid.shadowRoot!.querySelector("tbody")!).opacity).toBe("1");
});

it.each([
  [390, "two departments"],
  [1280, "two departments"],
  [390, "one period"],
  [1280, "one period"],
] as const)(
  "at %i px with %s, the panel sits above the table and leaves the first period usable",
  async (width, venue) => {
    await page.viewport(width, 900);
    const data = model();
    if (venue === "one period") data.departments = data.departments.slice(2);
    const first = venue === "one period" ? "p3" : "p1";
    let down = false;
    const el = await mount(
      answering(() => {
        if (down) throw new Error("down");
        return data;
      }),
    );
    const grid = await loaded(el);
    down = true;
    el.api.rereadWatches();
    await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
    await grid.updateComplete;
    const root = grid.shadowRoot!;
    expect(root.querySelector("tbody")!.checkVisibility()).toBe(true);
    expect(failedPanels(el)[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      grid.getBoundingClientRect().top,
    );
    expect(getComputedStyle(root.querySelector("tbody")!).opacity).toBe("1");
    const row = root.querySelector(`tr[data-row-key="period:${first}"]`)!;
    const atCentre = (target: Element) => {
      const box = target.getBoundingClientRect();
      return root.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    };
    const menu = row.querySelector("wt-row-actions")!;
    expect(atCentre(menu.shadowRoot!.querySelector("button")!)).toBe(menu);
    const link = row.querySelector<HTMLElement>("a.row-activate")!;
    expect(atCentre(link)?.closest("tr")).toBe(row);
    await userEvent.click(link);
    await expect.poll(() => dialogOf(el)?.period?.id).toBe(first);
  },
);

it.each(["arrive", "fail"])(
  "another failed read leaves the grey shapes until the periods %s",
  async (outcome) => {
    let answer!: (data: OpeningHoursModel) => void;
    let fail!: (error: unknown) => void;
    const el = await mount(
      answering(
        () =>
          new Promise((resolve, reject) => {
            answer = resolve;
            fail = reject;
          }),
        () => Promise.reject(new Error("down")),
      ),
    );
    await expect
      .poll(() => failedWords(el))
      .toEqual(["The seasons and special days of each period could not be loaded."]);
    const grid = table(el)!;
    expect(grid.loading).toBe(true);
    await expect
      .poll(() => grid.shadowRoot!.querySelectorAll("wt-placeholder").length)
      .toBeGreaterThan(0);
    const panelAbove = () => {
      const [panel, ...others] = failedPanels(el);
      expect(others).toEqual([]);
      expect(panel!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        grid.getBoundingClientRect().top,
      );
    };
    panelAbove();
    if (outcome === "arrive") {
      answer(model());
      await loaded(el);
      await grid.updateComplete;
      expect(failedWords(el)).toEqual([
        "The seasons and special days of each period could not be loaded.",
      ]);
      panelAbove();
    } else {
      fail(new Error("down"));
      await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
      expect(failedPanels(el)[0]!.getRootNode()).toBe(grid.shadowRoot);
      expect(grid.shadowRoot!.querySelector("wt-placeholder")).toBeNull();
    }
  },
);

it("shows a fixed default by name and a missing plan ID as a dash", async () => {
  const read = () => {
    const base = plannedModel();
    return {
      ...base,
      departments: base.departments.map((department) => ({
        ...department,
        periods: department.periods.map((entry) =>
          entry.id === "p1"
            ? { ...entry, floorPlanSetId: "house" }
            : entry.id === "p2"
              ? { ...entry, floorPlanSetId: "missing" }
              : entry,
        ),
      })),
    };
  };
  const grid = await loaded(await mount(answering(read, paintedIn, withTables)));
  await expect.poll(() => grid.columns.map((c) => c.key)).toContain("floorPlan");
  await grid.updateComplete;
  const shown = cell(grid, "period:p1", "floorPlan")!;
  expect(shown.textContent!.replace(/\s+/g, " ").trim()).toBe("House");
  expect(shown.querySelector("[part~=default-mark]")).toBeNull();
  expect(cell(grid, "period:p2", "floorPlan")!.textContent!.trim()).toBe("—");
});

beforeEach(() => history.replaceState({}, "", "/periods"));

it("offers localized remembered column choices for waitron.periods.table", async () => {
  setLocale("es-ES");
  localStorage.setItem("waitron.periods.table:columns", '{"customerMenu":false}');
  try {
    const el = await mount();
    await loaded(el);
    const root = table(el)!.shadowRoot!;
    const chooser = root.querySelector<HTMLElement>(".columns-trigger");
    expect(chooser?.getAttribute("aria-label")).toBe(
      TABLE_CUSTOMISATION_STRINGS.es["table.customise_columns"],
    );
    await userEvent.click(chooser!);
    expect(root.querySelector('input[data-column="customerMenu"]')).toHaveProperty(
      "checked",
      false,
    );
    expect(root.querySelector("wt-dialog")).toHaveProperty(
      "heading",
      TABLE_CUSTOMISATION_STRINGS.es["table.customise"],
    );
  } finally {
    localStorage.removeItem("waitron.periods.table:columns");
    setLocale("en");
  }
});
