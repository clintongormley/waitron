import { beforeEach, afterEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { mountThemed, expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import {
  OpeningHoursApi,
  type PaintedInRow,
  type PeriodDeleteImpact,
} from "./opening-hours-client.js";
import type { PeriodsList } from "./periods-list.js";
import "@waitron/ui/src/components/wt-modal.js";
import "./periods-list.js";
const restaurantTab = "/venue-operations/department/restaurant/view/periods";

afterEach(() => {
  cleanup();
  setLocale("en");
});

type Period = OpeningHoursModel["departments"][number]["periods"][number];
const period = (id: string, name: string, colour: Period["colour"], menuId: string): Period => ({
  id,
  name,
  colour,
  menuId,
  staffMenuIds: id === "p2" ? ["staff", "wine"] : [],
  floorPlanSetId: null,
});
function model(empty: boolean): OpeningHoursModel {
  return {
    businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
    clockRevision: 0,
    currentBusinessDay: "2026-10-12",
    pending: null,
    timeZone: "Europe/Madrid",
    clockReadable: true,
    dayCutover: "06:00",
    menus: [
      { id: "breakfast", name: "Breakfast menu", active: true, includes: [] },
      { id: "lunch", name: "Set lunch menu", active: true, includes: [] },
      { id: "christmas", name: "Christmas menu", active: true, includes: [] },
      { id: "bar", name: "Bar menu", active: true, includes: [] },
      { id: "staff", name: "Staff meal", active: true, includes: [] },
      { id: "wine", name: "Wine list", active: true, includes: [] },
    ],
    seasons: [
      { id: "spring", name: "Spring", startsOn: "03-01", colour: "green" },
      { id: "summer", name: "Summer", startsOn: "06-01", colour: "amber" },
      { id: "autumn", name: "Autumn", startsOn: "09-01", colour: "orange" },
      { id: "winter", name: "Winter", startsOn: "12-01", colour: "blue" },
    ],
    currentSeasonId: "autumn",
    departments: empty
      ? []
      : [
          {
            id: "restaurant",
            name: "Restaurant",
            active: true,
            runningPeriodId: "p1",
            zones: [],
            periods: [
              period("p1", "Breakfast", "amber", "breakfast"),
              period("p2", "Lunch", "green", "lunch"),
              period("p5", "Christmas set menu", "grey", "christmas"),
            ],
            seasonWeeks: [],
          },
          {
            id: "bar",
            name: "Bar",
            active: true,
            runningPeriodId: null,
            zones: [],
            periods: [period("p3", "All day", "purple", "bar")],
            seasonWeeks: [],
          },
        ],
  };
}
const seasons = [
  { id: "spring", name: "Spring" },
  { id: "summer", name: "Summer" },
  { id: "autumn", name: "Autumn" },
  { id: "winter", name: "Winter" },
];
function paintedIn(nowhere: boolean): PaintedInRow[] {
  return [
    { periodId: "p1", seasons, specialDays: [] },
    {
      periodId: "p2",
      seasons,
      specialDays: [
        { id: "sd1", name: "Company dinners" },
        { id: "sd2", name: "New Year's Eve" },
      ],
    },
    { periodId: "p5", seasons: nowhere ? [] : seasons.slice(3), specialDays: [] },
    { periodId: "p3", seasons, specialDays: [] },
  ];
}

async function mount(state: string, theme: "light" | "dark", inWindow = false) {
  const wrapper = await mountThemed("<div></div>", theme);
  const screen = document.createElement("periods-list") as PeriodsList;
  screen.departmentId = "restaurant";
  screen.api = new OpeningHoursApi((async (path: string, method: string) => {
    if (path.endsWith("/delete-impact"))
      return {
        seasons: ["Spring", "Summer", "Autumn", "Winter"],
        specialDays: 1,
        routing: {
          stations: state === "delete" ? [] : ["Kitchen", "Bar"],
          noPreparation: false,
        },
        replacements: [
          { id: "p1", name: "Breakfast" },
          { id: "p5", name: "Christmas set menu" },
        ],
        clockRevision: 0,
      } satisfies PeriodDeleteImpact;
    if (method === "POST") throw { code: "hours.clock_changed" };
    if (path.endsWith("/menu-periods/painted-in")) {
      if (state === "painted-in-failed") throw new Error("offline");
      return paintedIn(state === "not-painted");
    }
    if (state === "load-failed") throw new Error("offline");
    if (path.endsWith("/floor-plan-sets/period-choices"))
      return {
        departments:
          state === "floor-plan"
            ? [{ id: "restaurant", sets: [{ id: "house", name: "House", isDefault: true }] }]
            : [],
      };
    return model(state === "empty");
  }) as DashboardRequest);
  screen.readOnly = state === "viewer";
  if (inWindow) {
    const frame = document.createElement("wt-modal");
    frame.size = "wide";
    frame.height = "medium";
    frame.open = true;
    wrapper.append(frame);
    frame.append(screen);
    frame.insertAdjacentHTML(
      "beforeend",
      '<wt-form-actions slot="footer"><wt-button>Close</wt-button></wt-form-actions>',
    );
  } else wrapper.append(screen);
  const failed = () =>
    [screen.shadowRoot!, screen.shadowRoot!.querySelector("wt-data-table")?.shadowRoot]
      .map((root) => root?.querySelector("[data-first-read-failed]"))
      .find((panel) => panel) ?? null;
  const done = {
    "load-failed": failed,
    "painted-in-failed": failed,
    empty: () =>
      screen
        .shadowRoot!.querySelector("wt-data-table")
        ?.shadowRoot?.querySelector(".empty-read-message") ?? null,
  }[state];
  if (done) await expect.poll(done).not.toBeNull();
  else {
    await expect.poll(() => screen.shadowRoot!.querySelector("wt-data-table")).not.toBeNull();
    const table = screen.shadowRoot!.querySelector("wt-data-table")!;
    await expect.poll(() => table.loading).toBe(false);
    await expect.poll(() => table.shadowRoot!.querySelector("[part~=chip]")).not.toBeNull();
    if (state === "floor-plan")
      await expect.poll(() => table.columns.map(({ key }) => key)).toContain("floorPlan");
  }
  await screen.updateComplete;
  if (state.startsWith("delete")) {
    const table = screen.shadowRoot!.querySelector("wt-data-table")!;
    table
      .shadowRoot!.querySelector<HTMLElement>(
        'tr[data-row-key="period:p2"] [data-test=delete-period]',
      )!
      .click();
    await screen.updateComplete;
    const dialog = screen.shadowRoot!.querySelector("period-delete-dialog")!;
    const shared = dialog.shadowRoot!.querySelector("wt-delete-dialog")!;
    const confirm = () =>
      shared.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-test=delete-confirm]",
      )!;
    await expect.poll(() => dialog.impact).toBeDefined();
    await dialog.updateComplete;
    expect(confirm().disabled).toBe(true);
    const body = dialog.shadowRoot!.querySelector("[data-test=body]")!.textContent!;
    if (state === "delete-routing")
      expect(body).toContain("Its prep-station routing (Bar and Kitchen) is removed either way.");
    if (state === "delete") expect(body).not.toContain("prep-station routing");
    if (state === "delete-refused") {
      dialog.shadowRoot!.querySelector<HTMLInputElement>("#close-hours")!.click();
      await dialog.updateComplete;
      expect(confirm().disabled).toBe(false);
      confirm().click();
      await expect
        .poll(() => shared.shadowRoot!.querySelector("wt-form-actions")!.error)
        .toBe(
          "The business-day start changed. Check what deleting it changes, then delete it again.",
        );
      await expect.poll(() => confirm().disabled).toBe(false);
    }
    await dialog.updateComplete;
  }
  return screen;
}

describe.each(["light", "dark"] as const)("Periods (%s)", (theme) => {
  test.each([
    "list",
    "empty",
    "viewer",
    "not-painted",
    "load-failed",
    "painted-in-failed",
    "delete",
    "delete-routing",
    "delete-refused",
    "floor-plan",
  ])("%s", async (state) => {
    setLocale("en");
    await mount(state, theme);
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)("Periods phone rows (%s)", (theme) => {
  test("keeps the rows accessible when hours need setting", async () => {
    await page.viewport(390, 900);
    try {
      const screen = await mount("not-painted", theme);
      const table = screen.shadowRoot!.querySelector("wt-data-table")!;
      await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
      await expectNoA11yViolations(host);
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

describe.each(["en", "es"] as const)("Periods row menus in the window (%s)", (locale) => {
  test.each([1280, 390])("stay on screen at %s px", async (width) => {
    setLocale(locale);
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const screen = await mount("list", "light", true);
      const table = screen.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      const root = table.shadowRoot!;
      const bins = [...root.querySelectorAll("wt-row-actions")];
      expect(bins).toHaveLength(3);
      if (width === 390) expect(screen.scrollWidth).toBeLessThanOrEqual(screen.clientWidth + 1);
      for (const bin of bins) {
        bin.scrollIntoView({ block: "nearest", inline: "nearest" });
        const at = bin.shadowRoot!.querySelector("button")!.getBoundingClientRect();
        expect(at.width).toBeGreaterThan(0);
        expect(at.right).toBeLessThanOrEqual(window.innerWidth);
        expect(at.left).toBeGreaterThanOrEqual(0);
        if (width === 390) {
          const hit = root.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2);
          expect(hit, bin.getAttribute("label") ?? "row menu").toBe(bin);
        }
      }
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

beforeEach(async () => {
  await page.viewport(1280, 900);
  history.replaceState({}, "", restaurantTab);
});
