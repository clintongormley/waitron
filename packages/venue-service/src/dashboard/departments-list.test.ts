import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import {
  mount,
  mountInShadowRoot,
  cleanup,
  expectRowMenusOnScreen,
  host,
} from "@waitron/ui/src/test-helpers.js";
import type { WtDataTable } from "@waitron/ui/src/components/wt-data-table.js";
import { VenueServiceApi, type VenueServiceView } from "./client.js";

import { departmentHoursModel } from "../testing/department-hours-fixture.js";
import "./departments-list.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

type List = HTMLElement & {
  onMoveFailure: HTMLElementTagNameMap["departments-list"]["onMoveFailure"];
  api: VenueServiceApi;
  model: VenueServiceView;
  updateComplete: Promise<unknown>;
};
const model: VenueServiceView = {
  departments: [
    {
      id: "d1",
      name: "Restaurant and bar",
      tradingName: "Casa Delgado",

      active: true,
    },
    {
      id: "d2",
      name: "Deli",
      tradingName: "Casa Delgado Deli",

      active: true,
    },
  ],
  zones: [
    {
      id: "z1",
      name: "Dining room",
      departmentId: "d1",
      departmentName: "Restaurant and bar",
      serviceMode: "table_tab",
      active: true,
    },
    {
      id: "z2",
      name: "Bar",
      departmentId: "d1",
      departmentName: "Restaurant and bar",
      serviceMode: "table_tab",
    },
    {
      id: "z3",
      name: "Old terrace",
      departmentId: "d1",
      departmentName: "Restaurant and bar",
      serviceMode: "table_tab",
      active: false,
    },
  ],
  floorZones: [
    { id: "z1", name: "Dining room" },
    { id: "z2", name: "Bar" },
    { id: "z3", name: "Old terrace", active: false },
    { id: "z4", name: "Patio" },
  ],
  readiness: [],
  salePolicies: { departments: [], zones: [] },

  needsClearingDepartmentIds: [],
  lateSendManagerDepartmentIds: [],
  warningMinutesByDepartment: {},
  estimatedMarginByDepartment: {},
};
const departmentPolicy = (departmentId: string, orderStart: "table" | "counter") => ({
  departmentId,
  orderStart,
  paidWhen: "prepay" as const,
  collectionNumber: "none" as const,
  printTradingName: false,
});
const zonePolicy = (
  zoneId: string,
  orderStart: "table" | "counter" | null,
  paidWhen: "prepay" | "ticket_then_pay" | null,
) => ({
  zoneId,
  orderStart,
  paidWhen,
  collectionNumber: null,
  effective: {
    orderStart: orderStart ?? "counter",
    paidWhen: paidWhen ?? "prepay",
    collectionNumber: "none" as const,
    printTradingName: false,
  },
});
beforeEach(() => {
  setLocale("en");
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  setLocale("en");
  sessionStorage.clear();
  localStorage.clear();
});
async function viewport(width: number, height = 844) {
  const previous = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(width, height);
  expect(window.innerWidth).toBe(width);
  onTestFinished(() => page.viewport(...previous));
}
async function setup(view = model, shadow = false) {
  const el = (await (shadow ? mountInShadowRoot : mount)(
    "<departments-list></departments-list>",
  )) as List;
  el.model = structuredClone(view);
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  return el;
}

it.each([
  { ctrlKey: true },
  { metaKey: true },
  { shiftKey: true },
  { altKey: true },
  { button: 1 },
])("leaves a modified department row link to the browser: %j", async (options) => {
  const el = await setup();
  const link = find(el, 'tr[data-row-key="department:d1"] a.row-activate')!;
  const opened = vi.fn();
  el.addEventListener("open-department", opened);
  const event = new MouseEvent("click", {
    bubbles: true,
    composed: true,
    cancelable: true,
    ...options,
  });
  let preventedBeforeHarness: boolean | undefined;
  link.addEventListener(
    "click",
    (click) => {
      preventedBeforeHarness = click.defaultPrevented;
      click.preventDefault();
    },
    { once: true },
  );
  link.dispatchEvent(event);
  expect(preventedBeforeHarness).toBe(false);
  expect(opened).not.toHaveBeenCalled();
});
function table(el: List) {
  const list = el.shadowRoot?.querySelector<WtDataTable>("wt-data-table");
  expect(list, "the department table renders").toBeTruthy();
  return list!;
}
function rows(el: List) {
  return [...table(el).shadowRoot!.querySelectorAll('tbody tr[data-row-key^="department:"]')];
}
function find(el: List, selector: string) {
  return (
    el.shadowRoot?.querySelector<HTMLElement>(selector) ??
    table(el).shadowRoot!.querySelector<HTMLElement>(selector)
  );
}
async function action(el: List, key: string) {
  const button = find(el, `[data-test="${key}"]`)!;
  expect(button).not.toBeNull();
  const menu = button.closest("wt-row-actions");
  if (menu) await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  await userEvent.click(button);
}

describe("department list", () => {
  it.each([390, 1280])(
    "refreshes Now and clears it without a readable clock at %i",
    async (width) => {
      await viewport(width);
      const el = await setup();
      const hours = departmentHoursModel();
      const department = hours.departments[0]!;
      department.periods = [
        {
          id: "p",
          name: "Lunch",
          colour: "orange",
          menuId: "m",
          staffMenuIds: [],
          floorPlanSetId: null,
        },
      ];
      department.runningPeriodId = "p";
      department.runningPeriodEndsAt = "16:00";
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => {
        el.remove();
        vi.useRealTimers();
      });
      el.api = new VenueServiceApi(vi.fn().mockImplementation(async () => structuredClone(hours)));
      const text = () =>
        table(el).shadowRoot!.querySelector<HTMLElement>('[data-row-key="department:d1"]')!
          .innerText;
      await expect.poll(text).toContain("Lunch until 16:00");
      department.runningPeriodId = null;
      delete department.runningPeriodEndsAt;
      await vi.advanceTimersByTimeAsync(60_000);
      await expect.poll(text).toContain("Closed now");
      expect(text()).not.toContain("Lunch");
      hours.clockReadable = false;
      await vi.advanceTimersByTimeAsync(60_000);
      await expect.poll(text).not.toContain("Closed now");
      expect(text()).toContain("Restaurant and bar");
    },
  );

  it("explains why a device profile prevents the move", async () => {
    const el = await setup();
    const request = vi.fn().mockRejectedValue({ code: "zone.profile_in_use" });
    el.onMoveFailure = vi.fn();
    el.api = new VenueServiceApi(request);
    find(el, "[data-test=zone-grip-z1]")!.focus();
    await userEvent.keyboard("{Enter}{ArrowDown}{ArrowDown}{Enter}");

    await expect
      .poll(() => vi.mocked(el.onMoveFailure).mock.lastCall?.[0])
      .toBe("A device profile would have no allowed zone left in its department.");
    expect(request).toHaveBeenCalledWith("/management-api/venue-service/zones/z1", "PUT", {
      departmentId: "d2",
      beforeZoneId: null,
    });
  });

  it("shows service columns and only active department and zone rows", async () => {
    await viewport(1280);
    const el = await setup();
    const list = table(el);
    expect(list.viewKey).toBe("waitron.venue.departments-zones");
    expect(list.shadowRoot!.querySelector(".tree-spacer")).toBeNull();
    expect(list.columns.map(({ key, label }) => [key, label])).toEqual([
      ["name", "Name"],
      ["orderStart", "Service"],
      ["paidWhen", "Counter payment"],
      ["now", "Now"],
      ["actions", "Actions"],
    ]);
    expect(list.columns.at(-1)).toMatchObject({ key: "actions", pinned: "end" });
    expect(
      rows(el).map((row) =>
        [...row.querySelectorAll("td")].slice(0, 3).map((cell) => cell.textContent!.trim()),
      ),
    ).toEqual([
      ["Restaurant and bar", "Counter service", "Paid before preparation"],
      ["Deli", "Counter service", "Paid before preparation"],
    ]);
  });
  it.each([1280, 390])("aligns a zone's row controls with the name (%i px)", async (width) => {
    await viewport(width);
    const el = await setup();
    expect(table(el).hasAttribute("phone-rows")).toBe(width === 390);
    const row = find(el, '[data-row-key="zone:z1"]')!;
    const middle = (control: Element) => {
      const box = control.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    const name = middle(row.querySelector('[part~="item-name"]')!);
    for (const control of [
      row.querySelector('wt-icon[name="grip"]')!,
      ...(width === 390 ? [] : [row.querySelector('[part="inherited"]')!]),
      row.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!,
    ]) {
      expect(Math.abs(middle(control) - name)).toBeLessThanOrEqual(3);
    }
  });
  it.each([1280, 390])(
    "keeps the department band and highlights every clickable cell on hover (%i px)",
    async (width) => {
      await viewport(width);
      const el = await setup();
      const departmentCells = [...rows(el)[0]!.querySelectorAll("td")];
      const zone = find(el, '[data-row-key="zone:z1"] td')!;
      const backgrounds = () =>
        departmentCells.map((cell) => getComputedStyle(cell).backgroundColor);
      await commands.parkPointer();
      onTestFinished(() => commands.parkPointer());
      const rest = backgrounds();
      expect(new Set(rest).size).toBe(1);
      await userEvent.hover(zone);
      const active = getComputedStyle(zone).backgroundColor;
      expect(rest[0]).not.toBe(active);
      await userEvent.hover(departmentCells[0]!);
      expect(backgrounds()).toEqual(departmentCells.map(() => active));
      await commands.parkPointer();
      await userEvent.keyboard("{Tab}");
      departmentCells[0]!.querySelector<HTMLButtonElement>(".row-activate")!.focus();
      expect(backgrounds()).toEqual(departmentCells.map(() => active));
    },
  );
  it.each([1280, 390])(
    "keeps each setup note and its fix in the row it concerns (%i px)",
    async (width) => {
      await viewport(width);
      const el = await setup({
        ...model,
        readiness: [
          {
            code: "department.no_periods",
            departmentId: "d1",
            departmentName: "Restaurant and bar",
          },
          { code: "zone.menu_unpublished", zoneId: "z1", zoneName: "Dining room" },
          {
            code: "zone.menu_empty",
            zoneId: "z2",
            zoneName: "Bar",
            menuId: "m~1",
            menuName: "Lunch",
          },
          {
            code: "zone.menu_empty",
            zoneId: "z2",
            zoneName: "Bar",
            menuId: "m2",
            menuName: "Dinner",
          },
        ],
      });
      const notes = (key: string) =>
        [
          ...table(el).shadowRoot!.querySelectorAll(`[data-row-key="${key}"] [part="setup-issue"]`),
        ].map((note) => [
          note.textContent!.replace(/\s+/g, " ").trim(),
          note.querySelector("a")?.getAttribute("href"),
        ]);
      expect(notes("department:d1")).toEqual([
        ["No opening periods yet. Set up periods", "/periods"],
      ]);
      expect(notes("department:d2")).toEqual([]);
      expect(notes("zone:z1")).toEqual([["No published menu yet. Publish a menu", "/menus"]]);
      expect(notes("zone:z2")).toEqual([
        ["Lunch has no products yet. Add products", "/menus/menu/m%7E1/view/structure"],
        ["Dinner has no products yet. Add products", "/menus/menu/m2/view/structure"],
      ]);
    },
  );
  it.each(["en", "es"] as const)(
    "stacks a zone's notes under its name, above its own settings, on a phone (%s)",
    async (locale) => {
      setLocale(locale);
      await viewport(390);
      const el = await setup({
        ...model,
        readiness: [
          {
            code: "zone.menu_empty",
            zoneId: "z2",
            zoneName: "Bar",
            menuId: "m1",
            menuName: "Lunch",
          },
          {
            code: "zone.menu_empty",
            zoneId: "z2",
            zoneName: "Bar",
            menuId: "m2",
            menuName: "A long seasonal dinner menu",
          },
        ],
        salePolicies: { departments: [], zones: [zonePolicy("z2", "table", null)] },
      });
      host.style.width = "calc(100vw - 32px)";
      if (locale === "es") host.style.setProperty("--wt-font-family", 'Verdana, "DejaVu Sans"');
      await vi.waitFor(() => expect(table(el).hasAttribute("phone-rows")).toBe(true));
      const row = find(el, '[data-row-key="zone:z2"]')!;
      const name = row.querySelector('[part~="item-name"]')!.getBoundingClientRect();
      const notes = [...row.querySelectorAll('[part="setup-issue"]')];
      expect(notes).toHaveLength(2);
      expect(notes[0]!.getBoundingClientRect().top - name.bottom).toBeLessThanOrEqual(5);
      const menuLeft = row.querySelector('td[data-pinned="end"]')!.getBoundingClientRect().left;
      let previousBottom = name.bottom;
      for (const note of notes) {
        const bounds = note.getBoundingClientRect();
        expect(bounds.left).toBeCloseTo(name.left, 0);
        expect(bounds.right).toBeLessThanOrEqual(menuLeft + 1);
        expect(bounds.top).toBeGreaterThanOrEqual(previousBottom);
        const link = note.querySelector("a")!;
        expect(link.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);
        previousBottom = bounds.bottom;
      }
      const service = row.querySelector('[part="policy-line"]')!;
      expect(service.textContent).toBe(
        locale === "en" ? "Table service" : VENUE_SERVICE_STRINGS.es["venue.table_service"],
      );
      const line = service.getBoundingClientRect();
      expect(line.left).toBeCloseTo(name.left, 0);
      expect(line.right).toBeLessThanOrEqual(menuLeft + 1);
      expect(line.top).toBeGreaterThanOrEqual(previousBottom + 4);
    },
  );
  it.each([390, 732])("aligns the department band and zone rows (%i px)", async (width) => {
    await viewport(width);
    const el = await setup({
      ...model,
      departments: [
        { ...model.departments[0]!, name: "Restaurant, terrace and bar on the main ground floor" },
        model.departments[1]!,
      ],
      readiness: [
        {
          code: "zone.menu_empty",
          zoneId: "z1",
          zoneName: "Dining room",
          menuId: "m2",
          menuName: "A long seasonal dinner menu",
        },
      ],
    });
    expect(table(el).hasAttribute("phone-rows")).toBe(true);
    const band = find(el, '[data-row-key="department:d1"] td')!;
    expect(getComputedStyle(band)).toMatchObject({
      paddingBlockStart: "8px",
      paddingBlockEnd: "8px",
    });
    const name = band.querySelector('[part~="department-name"]')!;
    expect(getComputedStyle(name)).toMatchObject({ fontSize: "15px", lineHeight: "21px" });
    const zone = find(el, '[data-row-key="zone:z1"]')!;
    const grip = zone.querySelector('[part="zone-grip"]')!.getBoundingClientRect();
    expect(grip.left).toBeCloseTo(name.getBoundingClientRect().left - 12, 0);
    const cap = parseFloat(getComputedStyle(el).getPropertyValue("--wt-cell-name-max-width"));
    expect(name.getBoundingClientRect().width).toBeGreaterThan(cap);
    if (width === 732)
      expect(
        zone.querySelector('[part="setup-issue"]')!.getBoundingClientRect().width,
      ).toBeGreaterThan(2 * cap);
  });
  it("spaces a department's wrapped notes and details as a zone's, on a phone", async () => {
    setLocale("es");
    await viewport(390);
    const el = await setup({
      ...model,
      readiness: [
        { code: "department.no_periods", departmentId: "d1", departmentName: "Restaurant and bar" },
        { code: "zone.menu_unpublished", zoneId: "z1", zoneName: "Dining room" },
      ],
      salePolicies: {
        departments: [departmentPolicy("d1", "table")],
        zones: [zonePolicy("z1", "table", null)],
      },
    });
    host.style.width = "280px";
    await vi.waitFor(() => expect(table(el).hasAttribute("phone-rows")).toBe(true));
    const band = find(el, '[data-row-key="department:d1"]')!;
    const zone = find(el, '[data-row-key="zone:z1"]')!;
    const linkDrop = (row: Element) => {
      const note = row.querySelector('[part="setup-issue"]')!.getBoundingClientRect();
      const link = row.querySelector('[part~="setup-issue"] a')!.getBoundingClientRect();
      expect(link.left).toBeLessThan(note.left + 40);
      expect(link.top - note.top).toBeGreaterThan(10);
      return link.top - note.top;
    };
    expect(linkDrop(band)).toBeCloseTo(linkDrop(zone), 0);
    const lineHeight = (row: Element, part: string) =>
      getComputedStyle(row.querySelector(`[part~="${part}"]`)!).lineHeight;
    for (const part of ["setup-issue", "policy-line"])
      expect(lineHeight(band, part), part).toBe(lineHeight(zone, part));
    expect(lineHeight(band, "department-name")).toBe("21px");
  });
  it("keeps every phone menu's and handle's keyboard outline in the card and uncovered", async () => {
    await viewport(390);
    const el = await setup({
      ...model,
      zones: [
        ...model.zones,
        {
          id: "z4",
          name: "Counter",
          departmentId: "d2",
          departmentName: "Deli",
          serviceMode: "prepay",
          active: true,
        },
      ],
      salePolicies: {
        departments: [departmentPolicy("d1", "table"), departmentPolicy("d2", "counter")],
        zones: [zonePolicy("z1", "counter", null)],
      },
    });
    const list = table(el);
    expect(list.hasAttribute("phone-rows")).toBe(true);
    const card = list.shadowRoot!.querySelector(".scroll")!;
    const edge = card.getBoundingClientRect();
    const inside = {
      top: edge.top + card.clientTop,
      bottom: edge.bottom - card.clientTop,
      left: edge.left + card.clientLeft,
      right: edge.right - card.clientLeft,
    };
    const lines = [...list.shadowRoot!.querySelectorAll<HTMLElement>("tbody tr[data-row-key]")];
    expect(lines.map((row) => row.dataset.rowKey)).toEqual([
      "department:d1",
      "zone:z1",
      "zone:z2",
      "department:d2",
      "zone:z4",
    ]);
    await userEvent.keyboard("{Tab}");
    const menus: DOMRect[] = [];
    for (const [index, row] of lines.entries()) {
      const menu = row.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!;
      menus.push(menu.getBoundingClientRect());
      const grip = row.querySelector<HTMLElement>('[part~="zone-grip"]');
      const covered = lines[index + 1]?.getBoundingClientRect().top ?? Infinity;
      for (const control of grip ? [menu, grip] : [menu]) {
        const name = `${row.dataset.rowKey} ${control === menu ? "menu" : "handle"}`;
        control.focus();
        expect(control.matches(":focus-visible"), name).toBe(true);
        const style = getComputedStyle(control);
        expect(style.outlineStyle, name).toBe("solid");
        const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        const box = control.getBoundingClientRect();
        expect.soft(box.top - reach, `${name} top`).toBeGreaterThanOrEqual(inside.top);
        expect
          .soft(box.bottom + reach, `${name} bottom`)
          .toBeLessThanOrEqual(Math.min(covered, inside.bottom));
        expect.soft(box.left - reach, `${name} left`).toBeGreaterThanOrEqual(inside.left);
        expect.soft(box.right + reach, `${name} right`).toBeLessThanOrEqual(inside.right);
        for (const y of [box.top + 1, box.bottom - 1])
          expect
            .soft(
              control.contains(
                (control.getRootNode() as ShadowRoot).elementFromPoint(box.left + box.width / 2, y),
              ),
              `${name} pressable at ${y}`,
            )
            .toBe(true);
      }
    }
    for (const [index, box] of menus.entries()) {
      expect.soft(box.height).toBeGreaterThanOrEqual(44);
      expect.soft(box.width).toBeGreaterThanOrEqual(44);
      if (index) expect.soft(box.top).toBeGreaterThanOrEqual(menus[index - 1]!.bottom);
    }
  });
  it("says on a phone how each department trades and what a zone sets for itself", async () => {
    await viewport(390);
    const el = await setup({
      ...model,
      departments: [
        ...model.departments,
        { id: "d3", name: "Pizzeria", tradingName: "Pizza", active: true },
      ],
      zones: [
        ...model.zones,
        ...["z5", "z6", "z7"].map((id) => ({
          id,
          name: id,
          departmentId: "d2",
          departmentName: "Deli",
          serviceMode: "prepay" as const,
          active: true,
        })),
      ],
      salePolicies: {
        departments: [
          departmentPolicy("d1", "table"),
          departmentPolicy("d2", "counter"),
          departmentPolicy("d3", "table"),
        ],
        zones: [
          zonePolicy("z2", "counter", null),
          zonePolicy("z5", null, "ticket_then_pay"),
          zonePolicy("z6", "counter", "ticket_then_pay"),
          zonePolicy("z7", "counter", "prepay"),
        ],
      },
    });
    const lines = Object.fromEntries(
      [...table(el).shadowRoot!.querySelectorAll<HTMLElement>("tbody tr[data-row-key]")].map(
        (row) => [
          row.dataset.rowKey,
          row.querySelector('[part="phone-row-detail"]')?.textContent!.replace(/\s+/g, " ").trim(),
        ],
      ),
    );
    expect(lines).toEqual({
      "department:d1": "Table service · Counter payment: Paid before preparation",
      "zone:z1": undefined,
      "zone:z2": "Counter service",
      "department:d2": "Counter service · Paid before preparation",
      "zone:z5": "Paid at collection",
      "zone:z6": "Counter service · Paid at collection",
      "zone:z7": "Counter service · Paid before preparation",
      "department:d3": "Table service",
    });
  });
  it.each([1280, 390])(
    "draws the tax-agency note as a link level with its dot, like its neighbours (%i px)",
    async (width) => {
      await viewport(width);
      const el = await setup({
        ...model,
        readiness: [
          {
            code: "department.operation_description_required",
            departmentId: "d1",
            departmentName: "Restaurant and bar",
          },
          {
            code: "department.no_periods",
            departmentId: "d1",
            departmentName: "Restaurant and bar",
          },
        ],
      });
      const [described, periods] = [
        ...find(el, '[data-row-key="department:d1"]')!.querySelectorAll('[part="setup-issue"]'),
      ];
      const button = described!.querySelector("wt-button")!;
      const control = button.shadowRoot!.querySelector("a")!;
      const text = document.createRange();
      text.selectNodeContents(button);
      const words = text.getBoundingClientRect();
      const dot = getComputedStyle(described!, "::before");
      const dotMiddle =
        described!.getBoundingClientRect().top +
        parseFloat(dot.marginBlockStart) +
        parseFloat(dot.blockSize) / 2;
      expect(Math.abs(words.top + words.height / 2 - dotMiddle)).toBeLessThanOrEqual(1.5);
      const sibling = periods!.querySelector("a")!;
      const style = getComputedStyle(control);
      expect(style.color).toBe(getComputedStyle(sibling).color);
      expect(style.fontSize).toBe(getComputedStyle(sibling).fontSize);
      expect(style.textDecorationLine).toBe("underline");
      expect(style.textAlign).toBe("start");
      expect(words.left).toBeCloseTo(periods!.firstElementChild!.getBoundingClientRect().left, 0);
    },
  );
  it("draws no public-holiday warning for a readiness code it does not know", async () => {
    const el = await setup({
      ...model,
      readiness: [
        {
          code: "special_day.holiday_missing",
          specialDayId: "sd1",
          holidayName: "Good Friday",
          year: 2027,
        } as unknown as VenueServiceView["readiness"][number],
      ],
    });
    expect(el.shadowRoot!.querySelectorAll(".issue")).toHaveLength(0);
    expect(el.shadowRoot!.textContent).not.toContain("Good Friday");
  });
  it.each([
    ["en", "Departments and zones"],
    ["es", VENUE_SERVICE_STRINGS.es["nav.departments_zones"]],
  ])("titles the page and its table as the menu does (%s)", async (locale, title) => {
    setLocale(locale);
    const el = await setup();
    expect(el.shadowRoot!.querySelector("h2")!.textContent!.trim()).toBe(title);
    expect(table(el).getAttribute("aria-label")).toBe(title);
  });
  it("warns, above the table, of two special days that fall on one date, naming the one that applies", async () => {
    const clash = {
      ...model,
      readiness: [
        {
          code: "special_day.date_shared" as const,
          date: "2027-09-26",
          specialDayId: "sd2",
          specialDayName: "Town fair",
          otherSpecialDayId: "sd1",
          otherSpecialDayName: "Good Friday",
        },
      ],
    };
    const el = await setup(clash);
    const warning = find(el, '[data-test="date-shared"]')!;
    expect(
      [...warning.querySelectorAll("a")].map((link) => [
        link.textContent,
        link.getAttribute("href"),
      ]),
    ).toEqual([
      ["Good Friday", "/opening-hours/view/special-day/special-day/sd1"],
      ["Town fair", "/opening-hours/view/special-day/special-day/sd2"],
    ]);
    expect(warning.textContent!.trim()).toBe(
      "Good Friday and Town fair both fall on 26 Sep 2027. Town fair applies; change one to choose.",
    );
    expect(
      warning.compareDocumentPosition(table(el)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    cleanup();
    setLocale("es");
    const es = await setup(clash);
    expect(find(es, '[data-test="date-shared"]')!.textContent!.trim()).toBe(
      "Good Friday y Town fair caen el 26 sep 2027. Se aplica Town fair; cambia uno para elegir.",
    );
  });

  it("shows venue issues above and unassigned zones below, with their actions", async () => {
    const el = await setup({
      ...model,
      departments: model.departments.map((row) => ({ ...row, active: false })),
      readiness: [
        { code: "venue.default_station_missing" },
        { code: "venue.department_missing" },
        { code: "zone.department_missing", zoneId: "z4", zoneName: "Patio" },
      ],
    });
    expect(find(el, '[data-test="default-station-missing"]')!.textContent).toContain(
      "No default prep station is active. Items no rule sends anywhere cannot be sent.",
    );
    expect(
      find(el, '[data-test="default-station-missing"]')!.querySelector("a")!.getAttribute("href"),
    ).toBe("/prep-stations");
    expect(find(el, '[data-test="no-enabled-department"]')!.textContent).toContain(
      "No department is available: add one to take orders.",
    );
    expect(find(el, '[data-test="unassigned-zones"]')!.textContent).toContain(
      "Zones in no department: Patio",
    );
    expect(
      find(el, '[data-test="default-station-missing"]')!.compareDocumentPosition(table(el)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      table(el).compareDocumentPosition(find(el, '[data-test="unassigned-zones"]')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
  it("omits the move action when no other department is active", async () => {
    const el = await setup({
      ...model,
      departments: model.departments.map((department) => ({
        ...department,
        active: department.id === "d1",
      })),
    });
    const menu = find(el, 'wt-row-actions[data-zone-id="z1"]')!;
    expect(menu.querySelector('[data-test="edit-zone-z1"]')).not.toBeNull();
    expect(menu.querySelector('[data-test="move-to-department-z1"]')).toBeNull();
  });

  it("gives each unassigned zone its own assignment action", async () => {
    const el = await setup({
      ...model,
      floorZones: [...model.floorZones, { id: "z5", name: "Roof" }],
      readiness: [
        { code: "zone.department_missing", zoneId: "z4", zoneName: "Patio" },
        { code: "zone.department_missing", zoneId: "z5", zoneName: "Roof" },
      ],
    });
    const line = find(el, '[data-test="unassigned-zones"]')!;
    expect(line.textContent).toContain("Zones in no department: Patio");
    expect(line.textContent).toContain(", Roof");
    expect(line.querySelectorAll("wt-button")).toHaveLength(2);
    const listener = vi.fn();
    el.addEventListener("add-to-department", listener);
    await action(el, "add-zone-to-department-z4");
    await action(el, "add-zone-to-department-z5");
    expect(listener.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
      { zoneId: "z4" },
      { zoneId: "z5" },
    ]);
  });
  it("uses the empty state for no departments without the no-enabled warning", async () => {
    const el = await setup({
      ...model,
      departments: [],
      readiness: [{ code: "venue.department_missing" }],
    });
    expect(table(el).shadowRoot!.textContent).toContain("No departments yet.");
    expect(find(el, '[data-test="no-enabled-department"]')).toBeNull();
    const add = find(el, '[data-test="add-department"]')!;
    expect(add.textContent!.trim()).toBe("Add department");
    expect(add.getAttribute("icon")).toBe("menu-add");
    expect(add.getAttribute("variant")).toBe("primary");
  });
  it.each([
    ["add-department", "add-department", null],
    ["open-department-d1", "open-department", { departmentId: "d1" }],
    ["add-zone-d1", "add-zone", { departmentId: "d1" }],
    ["edit-zone-z1", "edit-zone", { zoneId: "z1" }],
    ["move-to-department-z1", "move-to-department", { zoneId: "z1" }],
    ["delete-zone-z1", "delete-zone", { zoneId: "z1" }],
    ["delete-department-d1", "delete-department", { departmentId: "d1" }],
    ["delete-department-d2", "delete-department", { departmentId: "d2" }],
    ["add-zone-to-department-z4", "add-to-department", { zoneId: "z4" }],
  ] as const)("%s emits %s through a parent shadow root", async (key, eventName, detail) => {
    const el = await setup(
      {
        ...model,
        readiness: [{ code: "zone.department_missing", zoneId: "z4", zoneName: "Patio" }],
      },
      true,
    );
    const listener = vi.fn();
    document.addEventListener(eventName, listener);
    try {
      await action(el, key);
      expect(listener).toHaveBeenCalledTimes(1);
      expect((listener.mock.calls[0]![0] as CustomEvent).detail).toEqual(detail);
    } finally {
      document.removeEventListener(eventName, listener);
    }
  });
  it("a row opens the addressed department through a parent shadow root", async () => {
    const el = await setup(model, true);
    const opener = find(el, 'tr[data-row-key="department:d2"] a.row-activate')!;
    expect(opener.getAttribute("href")).toBe("/venue-operations/department/d2");
    expect(opener.draggable).toBe(true);
    expect(find(el, 'tr[data-row-key="zone:z1"] a.row-activate')!.draggable).toBe(false);
    const opened = new Promise<CustomEvent>((resolve) =>
      document.addEventListener("open-department", (event) => resolve(event as CustomEvent), {
        once: true,
      }),
    );
    await userEvent.click(opener);
    expect((await opened).detail).toEqual({ departmentId: "d2", opener });
  });
  it("drags a department without opening it and opens once on a slight move", async () => {
    await viewport(1280);
    const el = await setup(model, true);
    const link = find(el, 'tr[data-row-key="department:d2"] a.row-activate')!;
    const opened = vi.fn();
    el.addEventListener("open-department", opened);
    let url: string | undefined;
    link.addEventListener("dragstart", (event) => {
      url = event.dataTransfer?.getData("text/uri-list");
    });
    const move = (distance: number) =>
      userEvent.dragAndDrop(link, link, {
        sourcePosition: { x: 8, y: 12 },
        targetPosition: { x: 8 + distance, y: 12 },
      });
    await move(24);
    expect(url).toBe(new URL("/venue-operations/department/d2", location.origin).href);
    expect(opened).not.toHaveBeenCalled();
    await move(2);
    expect(opened).toHaveBeenCalledOnce();
    expect(opened.mock.calls[0]![0].detail).toEqual({ departmentId: "d2", opener: link });
  });
  it("deleted departments have no row or Enable action", async () => {
    const el = await setup({
      ...model,
      departments: model.departments.map((d) => ({ ...d, active: d.id !== "d2" })),
    });
    const list = table(el);
    expect(list.rows.map((row) => (row as { id: string }).id)).not.toContain("d2");
    expect(list.shadowRoot!.querySelector('[data-test="enable-department-d2"]')).toBeNull();
  });
  it("localizes service columns, active zones, venue issues and menu actions in Spanish", async () => {
    setLocale("es");
    const el = await setup({
      ...model,
      readiness: [{ code: "venue.department_missing" }],
      departments: model.departments.map((row) => ({ ...row, active: true })),
    });
    expect(table(el).columns.map(({ label }) => label)).toEqual([
      VENUE_SERVICE_STRINGS.es["venue.list_name"],
      VENUE_SERVICE_STRINGS.es["venue.list_service"],
      VENUE_SERVICE_STRINGS.es["venue.list_counter_payment"],
      VENUE_SERVICE_STRINGS.es["period.now"],
      VENUE_SERVICE_STRINGS.es["venue.actions"],
    ]);
    expect(rows(el)[1]!.textContent).toContain(VENUE_SERVICE_STRINGS.es["venue.counter_service"]);
    expect(table(el).shadowRoot!.querySelectorAll('[data-row-key^="zone:"]')).toHaveLength(2);
    expect(find(el, '[data-test="delete-department-d2"]')!.textContent!.trim()).toBe(
      VENUE_SERVICE_STRINGS.es["venue.delete_dialog"],
    );
    expect(find(el, '[data-test="no-enabled-department"]')!.textContent).toContain(
      VENUE_SERVICE_STRINGS.es["venue.no_enabled_department"],
    );
  });
  it.each(["en", "es"])(
    "keeps every row's menu on screen and uncovered (390 px, %s)",
    async (locale) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      try {
        setLocale(locale);
        await page.viewport(390, 844);
        expect(window.innerWidth).toBe(390);
        const el = await setup({
          ...model,
          departments: [
            {
              ...model.departments[0]!,
              name: "Restaurant, terrace and bar on the main ground floor",
            },
            model.departments[1]!,
          ],
        });
        const list = table(el);
        list.scrollIntoView({ block: "center" });
        expectRowMenusOnScreen(list, model.departments.length + 2, undefined, false);
        const scroll = list.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      } finally {
        await page.viewport(width, height);
      }
    },
  );
});

it("a disabled parent's assigned zones never become unassigned actions", async () => {
  const el = await setup({
    ...model,
    departments: model.departments.map((d) => ({ ...d, active: false })),
    floorZones: [...model.floorZones, { id: "disabled-unassigned", name: "Unused", active: false }],
    readiness: [
      { code: "zone.department_missing", zoneId: "disabled-unassigned", zoneName: "Unused" },
    ],
  });
  const line = find(el, "[data-test=unassigned-zones]")!;
  expect(line).not.toBeNull();
  expect(line.textContent).toContain("Unused");
  expect(line.textContent).not.toContain("Dining room");
  expect(line.textContent).not.toContain("Bar");
  expect(line.querySelector("[data-test=enable-zone]")).toBeNull();
  expect(line.querySelector("[data-test=disable-zone]")).toBeNull();
  expect(el.shadowRoot!.querySelectorAll("[data-test=add-department]")).toHaveLength(1);
});
it("the Spanish empty department list says why it has no rows", async () => {
  setLocale("es");
  const el = await setup({ ...model, departments: [] });
  expect(table(el).shadowRoot!.textContent).toContain(
    VENUE_SERVICE_STRINGS.es["venue.no_departments"],
  );
});

it("retains alphabetical department sorting without changing the supplied display order", async () => {
  const el = await setup();
  const names = () =>
    rows(el).map((row) => row.querySelector("[part~=department-name]")!.textContent!.trim());
  expect(names()).toEqual(["Restaurant and bar", "Deli"]);
  const sort = table(el).shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="name"]')!;
  expect(sort).not.toBeNull();
  sort.click();
  await table(el).updateComplete;
  expect(names()).toEqual(["Deli", "Restaurant and bar"]);
  expect(
    [...table(el).shadowRoot!.querySelectorAll<HTMLElement>('tr[data-row-key^="zone:"]')].map(
      (row) => row.dataset.rowKey,
    ),
  ).toEqual(["zone:z1", "zone:z2"]);
  expect(el.model.departments.map((row) => row.name)).toEqual(["Restaurant and bar", "Deli"]);
});

it("shows a Spanish published-menu note on the zone's own row", async () => {
  setLocale("es");
  const el = await setup({
    ...model,
    readiness: [{ code: "zone.menu_unpublished", zoneId: "z1", zoneName: "Terrace" }],
  });
  const row = find(el, '[data-row-key="zone:z1"]')!;
  expect(row.textContent).toContain(
    VENUE_SERVICE_STRINGS.es["venue.readiness.zone_menu_unpublished"],
  );
  expect(row.querySelector('a[href="/menus"]')?.textContent).toBe(
    VENUE_SERVICE_STRINGS.es["venue.readiness.publish_menu"],
  );
});

it("offers no column chooser", async () => {
  const el = await setup();
  const list = table(el);
  expect(list.shadowRoot!.querySelector(".columns-trigger")).toBeNull();
  expect(list.shadowRoot!.querySelector(".table-search")).toBeNull();
  expect(list.columns.filter((column) => column.choosable !== undefined)).toEqual([]);
});
