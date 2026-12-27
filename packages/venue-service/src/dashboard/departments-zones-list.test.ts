import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { captureAppLinks } from "@waitron/ui";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import { VenueServiceApi, type FloorZone, type VenueServiceView } from "./client.js";
import { zonesModel } from "../testing/department-zones-fixture.js";
import "./departments-list.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  setLocale("en");
  localStorage.clear();
  sessionStorage.clear();
});
/** Wide enough for the table's columns, which a phone row replaces. */
async function wideSetup() {
  const previous = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(1280, 900);
  onTestFinished(() => page.viewport(...previous));
  return setup();
}
async function setup(request?: DashboardRequest, zonesFor?: string) {
  const el = (await mount(
    "<departments-list></departments-list>",
  )) as HTMLElementTagNameMap["departments-list"];
  el.zonesFor = zonesFor;
  el.model = structuredClone(zonesModel);
  Object.assign(el, {
    api: new VenueServiceApi(request ?? ((async () => ({ tables: [] })) as DashboardRequest)),
  });
  await el.updateComplete;
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  return { el, table };
}
it("lists only departments and shows active zones in name order on Details", async () => {
  const { table } = await setup();
  expect(table.columns.map(({ key }) => key)).toEqual(["name", "zones", "now", "actions"]);
  expect(table.columns.at(-1)).toMatchObject({ key: "actions", pinned: "end" });
  const keys = (list: typeof table) =>
    [...list.shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
      row.getAttribute("data-row-key"),
    );
  expect(keys(table)).toEqual(["department:d1", "department:d2"]);
  expect(keys((await setup(undefined, "d1")).table)).toEqual(["zone:z2", "zone:z3", "zone:z1"]);
  expect(keys((await setup(undefined, "d2")).table)).toEqual(["zone:z4"]);
  expect(table.shadowRoot!.querySelectorAll(".tree-toggle")).toHaveLength(0);
  expect(table.shadowRoot!.querySelectorAll("[data-test^=zone-grip-]")).toHaveLength(0);
});
it("shows only the active zones of each department in its Zones cell", async () => {
  const { el, table } = await wideSetup();
  const names = () =>
    [...table.shadowRoot!.querySelectorAll('[data-row-key^="department:"]')].map((row) =>
      row.querySelectorAll("td")[1]!.textContent!.trim(),
    );
  expect(names()).toEqual(["Bar, Same, Terrace", "Other"]);
  el.model = { ...zonesModel, floorZones: [{ id: "z3", name: "Same", active: false }] };
  await el.updateComplete;
  await table.updateComplete;
  expect(names()).toEqual(["Bar, Terrace", "Other"]);
});
it("each row opens its own editor and department menus offer Edit and Delete", async () => {
  const { el, table } = await setup();
  const { el: details, table: zones } = await setup(undefined, "d1");
  const opened = vi.fn(),
    zone = vi.fn();
  el.addEventListener("open-department", opened);
  details.addEventListener("edit-zone", zone);
  expect(
    zones.shadowRoot!.querySelector('[data-row-key="zone:z1"]'),
    "the editable zone row is shown",
  ).not.toBeNull();
  const departmentLink = table.shadowRoot!.querySelector(
    'tr[data-row-key="department:d1"] a.row-activate',
  )!;
  const zoneLink = zones.shadowRoot!.querySelector<HTMLAnchorElement>(
    'tr[data-row-key="zone:z1"] a.row-activate',
  )!;
  await userEvent.click(departmentLink);
  expect(zoneLink.draggable).toBe(false);
  await userEvent.click(zoneLink);
  expect(opened.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
    { departmentId: "d1", opener: departmentLink },
  ]);
  expect(zone.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
    { zoneId: "z1", opener: zoneLink },
  ]);
  const menu = table.shadowRoot!.querySelector('[data-row-key="department:d1"] wt-row-actions')!;
  expect(
    [...menu.querySelectorAll("a[href], wt-button")].map((button) => button.textContent!.trim()),
  ).toEqual(["Edit", "Delete…"]);
  expect(menu.querySelector('[data-test="receipt-department-d1"]')).toBeNull();
  expect(
    [...menu.querySelectorAll("a")].map((link) => [link.textContent!.trim(), link.pathname]),
  ).toEqual([["Edit", "/venue-operations/department/d1"]]);
});

it("names a missing department description and asks for it without activating the row", async () => {
  const { el, table } = await setup();
  el.model!.readiness.push(
    Object.assign(
      {},
      {
        code: "department.operation_description_required" as const,
        departmentId: "d1",
        departmentName: "Restaurant",
      },
    ),
  );
  el.requestUpdate();
  await el.updateComplete;
  await table.updateComplete;
  const row = table.shadowRoot!.querySelector('[data-row-key="department:d1"]')!;
  expect(row.textContent).toContain("Set up the tax-agency description");
  const description = vi.fn(),
    edit = vi.fn();
  el.addEventListener("edit-description", description);
  el.addEventListener("open-department", edit);
  const action = row.querySelector<HTMLElement>("[data-test=description-setup-d1]");
  expect(action, "missing-description setup offers its description field").not.toBeNull();
  expect(action!.shadowRoot!.querySelector("a")?.pathname).toBe("/venue-operations/department/d1");
  expect(
    action!.dispatchEvent(
      new MouseEvent("click", { ctrlKey: true, cancelable: true, bubbles: true, composed: true }),
    ),
  ).toBe(true);
  expect(description).not.toHaveBeenCalled();
  onTestFinished(captureAppLinks(el, () => true));
  await userEvent.click(action!.shadowRoot!.querySelector("a")!);
  expect(description.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
    { departmentId: "d1" },
  ]);
  expect(edit).not.toHaveBeenCalled();
  el.receiptAvailable = () => false;
  await el.updateComplete;
  await table.updateComplete;
  expect(row.textContent).toContain("Set up the tax-agency description");
  expect(row.querySelector("[data-test=description-setup-d1]")).toBeNull();
});

async function withFloorZones(floorZones: FloorZone[]) {
  const { el, table } = await setup(undefined, "d1");
  el.model = { ...el.model!, floorZones };
  await el.updateComplete;
  await table.updateComplete;
  return { el, table };
}

it("a department row has no Receipt link and the description button asks for the description", async () => {
  const { el, table } = await setup();
  expect(table.shadowRoot!.querySelector('[data-test^="receipt-department-"]')).toBeNull();
  el.model!.readiness.push({
    code: "department.operation_description_required",
    departmentId: "d2",
    departmentName: "Deli",
  } as VenueServiceView["readiness"][number]);
  el.requestUpdate();
  await el.updateComplete;
  await table.updateComplete;
  const description = vi.fn(),
    opened = vi.fn();
  el.addEventListener("edit-description", description);
  el.addEventListener("open-department", opened);
  await userEvent.click(
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=description-setup-d2]")!,
  );
  expect(description.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
    { departmentId: "d2" },
  ]);
  expect(opened).not.toHaveBeenCalled();
});

it("draws no floor-plan link on a zone row; the Floor plans page holds them", async () => {
  const { table } = await withFloorZones([
    { id: "z1", name: "Terrace" },
    { id: "z2", name: "Bar" },
  ]);
  expect(table.shadowRoot!.querySelectorAll('[data-test^="floor-plan-zone-"]')).toHaveLength(0);
  expect(table.shadowRoot!.querySelectorAll('a[href*="/floor-plan"]')).toHaveLength(0);
});

it("makes no floor-plan read, on mount or when a zone's menu opens", async () => {
  const reads: unknown[][] = [];
  const { table } = await setup(
    (async (...args) => {
      reads.push(args);
      return { tables: [] };
    }) as DashboardRequest,
    "d1",
  );
  const menu = table.shadowRoot!.querySelector('[data-row-key="zone:z1"] wt-row-actions')!;
  expect(menu, "the zone has its own row menu").not.toBeNull();
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(reads.filter(([path]) => String(path).includes("/floor-plan"))).toEqual([]);
  expect(reads).toEqual([
    ["/management-api/venue-service/opening-hours", "GET", undefined, { passive: true }],
  ]);
});

it("offers only Edit and Delete for an assigned zone even with another department", async () => {
  const { table } = await setup(undefined, "d1");
  const menu = table.shadowRoot!.querySelector('[data-row-key="zone:z1"] wt-row-actions')!;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  expect(
    [...menu.querySelectorAll("a[href], wt-button")].map((button) => button.textContent!.trim()),
  ).toEqual(["Edit", "Delete…"]);
  expect(
    [...menu.querySelectorAll("a")].map((link) => [link.textContent!.trim(), link.pathname]),
  ).toEqual([["Edit", "/venue-operations/department/d1/view/zones/zone/z1"]]);
  expect(
    table.shadowRoot!.querySelectorAll("wt-row-actions [data-test^=floor-plan-zone-]"),
  ).toHaveLength(0);
});

it("orders the columns as drawn, ignoring an older table's stored order and a stored order naming the removed Also edit column", async () => {
  localStorage.setItem(
    "waitron.venue.departments:column-order",
    JSON.stringify(["receiptPrintMode", "paidWhen", "orderStart"]),
  );
  localStorage.setItem("waitron.venue.departments:columns", JSON.stringify({ orderStart: false }));
  localStorage.setItem(
    "waitron.venue.departments-zones:column-order",
    JSON.stringify(["also", "orderStart", "paidWhen"]),
  );
  localStorage.setItem("waitron.venue.departments-zones:columns", JSON.stringify({ also: true }));
  const { table } = await wideSetup();
  expect(
    [...table.shadowRoot!.querySelectorAll<HTMLTableCellElement>("thead th")].map((th) =>
      th.innerText.trim(),
    ),
  ).toEqual(["Name", "Zones", "Now", "Actions"]);
  expect(table.shadowRoot!.querySelectorAll('[data-row-key="department:d1"] td')).toHaveLength(4);
});

it("has no Also edit column in Spanish either", async () => {
  setLocale("es");
  const { table } = await wideSetup();
  expect(table.columns.map(({ label }) => label)).toEqual([
    VENUE_SERVICE_STRINGS.es["venue.list_name"],
    VENUE_SERVICE_STRINGS.es["venue.list_zones"],
    VENUE_SERVICE_STRINGS.es["period.now"],
    VENUE_SERVICE_STRINGS.es["venue.actions"],
  ]);
  expect(table.shadowRoot!.querySelector('thead th[part="column-also"]')).toBeNull();
});

it("names an empty zone list when the last floor zone is disabled", async () => {
  const { el, table } = await wideSetup();
  el.model = { ...zonesModel, floorZones: [{ id: "z4", name: "Other", active: false }] };
  await el.updateComplete;
  await table.updateComplete;
  const row = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
  expect(row.querySelectorAll("td")[1]!.textContent!.trim()).toBe("No zones yet.");
});
