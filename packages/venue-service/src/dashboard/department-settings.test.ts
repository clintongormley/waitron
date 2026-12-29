import { phoneDefaults } from "../testing/department-zones-fixture.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { afterEach, beforeEach, expect, it } from "vitest";
import { html } from "lit";
import { page, userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, applyTokens } from "@waitron/ui";

import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { VenueServiceApi, type VenueServiceView, type DepartmentSettingsInput } from "./client.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
import type { DepartmentSettings } from "./department-settings.js";
import "./department-settings.js";
import {
  selectDepartmentTab,
  departmentSettingsAnswer,
} from "../testing/department-edit-fixture.js";
const model: VenueServiceView = {
  departments: [
    {
      id: "d1",
      name: "Restaurant",
      tradingName: "Casa",
      active: true,
    },
    { id: "d2", name: "Deli", tradingName: "Shop", active: true },
    {
      id: "d3",
      name: "Closed",
      tradingName: "Closed",
      active: false,
    },
  ],
  zones: [
    {
      id: "z1",
      name: "Terrace",
      departmentId: "d1",
      departmentName: "Restaurant",
      serviceMode: "prepay",
      active: true,
    },
    {
      id: "z2",
      name: "Bar",
      departmentId: "d1",
      departmentName: "Restaurant",
      serviceMode: "table_tab",
      active: true,
    },
    {
      id: "z3",
      name: "Same",
      departmentId: "d1",
      departmentName: "Restaurant",
      serviceMode: "table_tab",
      active: true,
    },
    {
      id: "z4",
      name: "Other",
      departmentId: "d2",
      departmentName: "Deli",
      serviceMode: "prepay",
      active: true,
    },
  ],
  floorZones: [],
  readiness: [],
  salePolicies: {
    departments: [
      {
        departmentId: "d1",
        paidWhen: "prepay",
        collectionNumber: "none",
        printTradingName: false,
      },
    ],
    zones: [
      {
        zoneId: "z1",
        orderStart: "counter",
        paidWhen: null,
        collectionNumber: null,
        effective: {
          orderStart: "counter",
          paidWhen: "prepay",
          collectionNumber: "none",
          printTradingName: false,
        },
      },
      {
        zoneId: "z2",
        orderStart: null,
        paidWhen: null,
        collectionNumber: null,
        effective: {
          orderStart: "table",
          paidWhen: "prepay",
          collectionNumber: "none",
          printTradingName: false,
        },
      },
      {
        zoneId: "z3",
        orderStart: "table",
        paidWhen: "prepay",
        collectionNumber: "none",
        effective: {
          orderStart: "table",
          paidWhen: "prepay",
          collectionNumber: "none",
          printTradingName: false,
        },
      },
    ],
  },

  needsClearingDepartmentIds: [],
  lateSendManagerDepartmentIds: [],
  warningMinutesByDepartment: {},
  estimatedMarginByDepartment: {},
};

const hosts: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  hosts.splice(0).forEach((h) => h.remove());
  setLocale("en");
});
async function mount(view = structuredClone(model), failure?: unknown) {
  const writes: { path: string; method: string; body: unknown }[] = [];
  const reads: string[] = [];
  const api = new VenueServiceApi((async (path, method, body) => {
    if (method === "GET") {
      reads.push(path);
      return path.endsWith("/profiles")
        ? [
            { id: "p1", name: "Restaurant desk" },
            { id: "p2", name: "Handheld desk" },
          ]
        : { departmentId: "d1", receivingProfileId: "p1", destinationDepartmentIds: [] };
    }
    writes.push({ path, method: method!, body });
    if (failure) throw failure;
    return departmentSettingsAnswer(el.model!, el.departmentId, body as DepartmentSettingsInput);
  }) as DashboardRequest);
  const host = document.createElement("div");
  applyTokens(host);
  document.body.append(host);
  hosts.push(host);
  const el = document.createElement("department-settings") as DepartmentSettings;
  el.api = api;
  el.model = view;
  el.departmentId = "d1";
  host.append(el);
  await el.updateComplete;
  expect(el.shadowRoot, "Settings component renders").not.toBeNull();
  if (view.departments.find((d) => d.id === "d1")?.active)
    await expect.poll(() => el.shadowRoot!.querySelector("[name=name]")).not.toBeNull();
  if (
    view.departments.find((d) => d.id === "d1")?.active &&
    view.departments.filter((d) => d.active).length > 1
  )
    await expect
      .poll(() => el.shadowRoot!.querySelector("[name=receivingProfileId]"))
      .not.toBeNull();
  return { el, writes, reads };
}
function field(el: DepartmentSettings, name: string) {
  const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `[name="${name}"]`,
  );
  expect(control, name).not.toBeNull();
  return control!;
}
function save(el: DepartmentSettings) {
  return el.saveButton!;
}
async function change(el: DepartmentSettings, name: string, value: string) {
  field(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
async function bottom(el: DepartmentSettings) {
  return (
    (await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!))?.textContent?.trim() ??
    ""
  );
}

it("offers Tables after Service and keeps its clearing change in the shared Save", async () => {
  const { el, writes } = await mount();
  const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
  await tabs.updateComplete;
  expect(tabs.items.map((item) => item.key)).toEqual([
    "details",
    "tables",
    "service",
    "periods",
    "floor-plans",
    "transfers",
  ]);
  const tablesTab = tabs.shadowRoot!.querySelector("[role=tab][data-key=tables]")!;
  await userEvent.click(page.elementLocator(tablesTab));
  const panel = el.shadowRoot!.querySelector("[slot=tables]")!;
  expect(panel.querySelector("[name=needsClearing]")).not.toBeNull();
  expect(panel.querySelector("[name=lateSendNeedsManager]")).toBeNull();
  const clearing = panel.querySelector<HTMLElementTagNameMap["wt-switch"]>("[name=needsClearing]")!;
  await userEvent.click(page.elementLocator(clearing.shadowRoot!.querySelector("input")!));
  await change(el, "name", "Evening restaurant");
  await selectDepartmentTab(el, "service");
  expect(save(el).disabled).toBe(false);
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({ name: "Evening restaurant", needsClearing: true });
});

it("omits Tables when the selected department has no active table zone", async () => {
  const view = structuredClone(model);
  view.zones.push({
    id: "closed-tables",
    name: "Closed tables",
    departmentId: "d2",
    departmentName: "Deli",
    serviceMode: "table_tab",
    active: false,
  });
  const { el } = await mount(view);
  await selectDepartmentTab(el, "tables");
  el.departmentId = "d2";
  await el.updateComplete;
  const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
  await tabs.updateComplete;
  expect(tabs.items.map((item) => item.key)).toEqual([
    "details",
    "service",
    "periods",
    "transfers",
  ]);
  expect(tabs.value).toBe("details");
});

it("saves the Details draft without hidden warning edits after the last table zone is removed", async () => {
  const { el, writes } = await mount();
  await change(el, "name", "Evening restaurant");
  await selectDepartmentTab(el, "tables");
  await chooseOption(field(el, "noOrderWarnMinutes"), "off");
  await chooseOption(field(el, "quietWarnMinutes"), "off");
  await toggleNeedsClearing(el, true);
  expect(field(el, "noOrderWarnMinutes").value).toBe("off");
  expect(field(el, "quietWarnMinutes").value).toBe("off");
  expect(needsClearing(el).checked).toBe(true);
  el.model = {
    ...el.model!,
    zones: el.model!.zones.filter(
      (zone) => zone.departmentId !== el.departmentId || zone.serviceMode !== "table_tab",
    ),
  };
  await expect.poll(() => el.tab).toBe("details");
  expect(save(el).disabled).toBe(false);
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({ name: "Evening restaurant" });
  for (const field of ["noOrderWarnMinutes", "quietWarnMinutes", "needsClearing"])
    expect(writes[0]!.body).not.toHaveProperty(field);
});

it("saves only the changed warning timing and reads Off back on Tables", async () => {
  const view = structuredClone(model);
  view.warningMinutesByDepartment = { d1: { noOrderWarnMinutes: 5, quietWarnMinutes: 30 } };
  const { el, writes } = await mount(view);
  await selectDepartmentTab(el, "tables");
  expect(shownPanel(el).querySelector('a[href="/courses"]')?.textContent?.trim()).toBe("Courses");
  const noOrder = field(el, "noOrderWarnMinutes");
  expect(noOrder.value).toBe("5");
  expect(field(el, "quietWarnMinutes").value).toBe("30");
  await chooseOption(noOrder, "off");
  await el.updateComplete;
  expect(save(el).disabled).toBe(false);
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({ noOrderWarnMinutes: null });
  expect(writes[0]!.body).not.toHaveProperty("quietWarnMinutes");
  await expect.poll(() => save(el).disabled).toBe(true);
  const reopened = await mount(el.model!);
  await selectDepartmentTab(reopened.el, "tables");
  expect(field(reopened.el, "noOrderWarnMinutes").value).toBe("off");
  const quiet = field(reopened.el, "quietWarnMinutes");
  expect(quiet.value).toBe("30");
  await chooseOption(quiet, "off");
  await reopened.el.updateComplete;
  save(reopened.el).click();
  await expect.poll(() => reopened.writes.length).toBe(1);
  expect(reopened.writes[0]!.body).toMatchObject({ quietWarnMinutes: null });
  expect(reopened.writes[0]!.body).not.toHaveProperty("noOrderWarnMinutes");
  await expect.poll(() => save(reopened.el).disabled).toBe(true);
  const saved = await mount(reopened.el.model!);
  await selectDepartmentTab(saved.el, "tables");
  expect(field(saved.el, "quietWarnMinutes").value).toBe("off");
});

it("shows warnings above Needs clearing", async () => {
  const { el } = await mount();
  await selectDepartmentTab(el, "tables");
  const panel = shownPanel(el);
  expect(
    panel
      .querySelector('a[href="/courses"]')
      ?.parentElement?.textContent?.replace(/\s+/g, " ")
      .trim(),
  ).toBe("Held courses warn as set in Courses; late dishes as set in Prep stations.");
  expect(panel.querySelector('a[href="/prep-stations"]')?.textContent?.trim()).toBe(
    "Prep stations",
  );
  expect([...panel.querySelectorAll("section h2")].map((heading) => heading.textContent)).toEqual([
    "Inactivity alerts",
    "After the party leaves",
    "Pay before sending",
  ]);
});

it("opens quiet with Cancel before Save and sends all settings in one request", async () => {
  const { el, writes } = await mount();
  const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
  expect([...actions.querySelectorAll("wt-button")].map((b) => b.textContent!.trim())).toEqual([
    "Cancel",
    "Save",
  ]);
  expect(save(el).disabled).toBe(true);
  expect(save(el).variant).toBe("secondary");
  save(el).dispatchEvent(new MouseEvent("click"));
  await el.updateComplete;
  expect(writes).toEqual([]);
  await change(el, "name", "Restaurant revised");
  await change(el, "tradingName", "Casa revised");
  const service = el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
  service.dispatchEvent(
    new CustomEvent("service-settings-change", {
      detail: {
        value: {
          paidWhen: "ticket_then_pay",
          collectionNumber: "numbered",
        },
      },
      bubbles: true,
      composed: true,
    }),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[name=transferDestination-d2]")!.click();
  await chooseOption(
    el.shadowRoot!.querySelector(
      "[name=receivingProfileId]",
    )! as HTMLElementTagNameMap["wt-combobox"],
    "p2",
  );
  await el.updateComplete;
  expect(save(el).disabled).toBe(false);
  expect(save(el).variant).toBe("primary");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes).toEqual([
    {
      path: "/management-api/venue-service/departments/d1/settings",
      method: "PUT",
      body: {
        name: "Restaurant revised",
        tradingName: "Casa revised",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
        transfers: { receivingProfileId: "p2", destinationDepartmentIds: ["d2"] },
      },
    },
  ]);
  await expect.poll(() => save(el).disabled).toBe(true);
});
function twoCounters() {
  const view = structuredClone(model);
  view.salePolicies.zones[2]!.orderStart = "counter";
  return view;
}
function counters(el: DepartmentSettings) {
  return [
    ...el.shadowRoot!.querySelectorAll('[slot="service"] wt-disclosure'),
  ] as HTMLElementTagNameMap["wt-disclosure"][];
}
it("folds each saved counter under By zone and omits the section for a single counter", async () => {
  const { el } = await mount();
  expect(counters(el)).toHaveLength(0);
  el.model = twoCounters();
  await el.updateComplete;
  const rows = counters(el);
  expect(rows.map((row) => row.heading)).toEqual(["Same", "Terrace"]);
  expect(rows.map((row) => row.summary)).toEqual([
    "Same as the department",
    "Same as the department",
  ]);
  expect(rows.every((row) => !row.open)).toBe(true);
});
it("a receipt refusal belongs to its department and reveals its Save control", async () => {
  const { el } = await mount();
  const editor = document.createElement("div");
  editor.attachShadow({ mode: "open" }).innerHTML =
    '<wt-button data-test="save-receipt">Save</wt-button>';
  el.receiptEditor = html`${editor}`;
  await el.updateComplete;
  const control = editor.shadowRoot!.querySelector("wt-button")!;
  Object.assign(editor, { saveButton: control });
  await control.updateComplete;
  const native = control.shadowRoot!.querySelector("button")!;
  const changed: string[] = [];
  el.addEventListener("department-tab-change", (event) =>
    changed.push((event as CustomEvent<{ tab: string }>).detail.tab),
  );
  editor.dispatchEvent(
    new CustomEvent("department-receipt-refused", {
      detail: { departmentId: "d2" },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(el.tab).toBe("details");
  expect(changed).toEqual([]);
  for (let attempt = 0; attempt < 2; attempt++) {
    native.blur();
    editor.dispatchEvent(
      new CustomEvent("department-receipt-refused", {
        detail: { departmentId: "d1" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    expect(el.tab).toBe("receipt");
    await expect.poll(() => editor.shadowRoot!.activeElement).toBe(control);
    expect(control.shadowRoot!.activeElement).toBe(native);
    expect(changed).toEqual(["receipt"]);
  }
});
it("does not link department settings to a receipt page", async () => {
  const { el } = await mount();
  expect(el.shadowRoot!.querySelector("[data-test=edit-receipt]")).toBeNull();
});
it("hides transfers with one active department and excludes them from Save", async () => {
  const view = structuredClone(model);
  view.departments[1]!.active = false;
  const { el, writes } = await mount(view);
  expect(el.shadowRoot!.querySelector("[data-test=transfers-section]")).toBeNull();
  await change(el, "name", "Revised");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body as object).not.toHaveProperty("transfers");
});
it.each([
  ["connection.failed", readStateCopy("en").unreachable],
  ["unexpected", "Tab transfers could not be loaded"],
] as const)(
  "a transfers read failure stays in that section while the rest of the form saves (%s)",
  async (code, message) => {
    const { el } = await mount();
    const writes: unknown[] = [];
    el.remove();
    el.api = new VenueServiceApi((async (_path, method, body) => {
      if (method === "GET") throw { code };
      writes.push(body);
    }) as DashboardRequest);
    el.departmentId = "d2";
    hosts[0]!.append(el);
    await el.updateComplete;
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=transfers-load-error]")?.textContent)
      .toContain(message);
    expect(await bottom(el)).toBe("");
    expect(el.shadowRoot!.querySelector("[name=receivingProfileId]")).toBeNull();
    await change(el, "name", "Deli revised");
    save(el).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).not.toHaveProperty("transfers");
  },
);
it("retries just the transfer settings without losing a department draft", async () => {
  const { el } = await mount();
  el.remove();
  const reads: string[] = [];
  el.api = new VenueServiceApi((async (path) => {
    reads.push(path);
    if (reads.length <= 2) throw { code: "department.not_found" };
    return path.endsWith("/profiles")
      ? []
      : { departmentId: "d2", receivingProfileId: null, destinationDepartmentIds: [] };
  }) as DashboardRequest);
  el.departmentId = "d2";
  hosts[0]!.append(el);
  const retry = () => el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  await change(el, "name", "Deli draft");
  retry()!.click();
  await expect.poll(() => el.shadowRoot!.querySelector("[name=receivingProfileId]")).not.toBeNull();
  expect(reads.slice(2)).toEqual(reads.slice(0, 2));
  expect(field(el, "name").value).toBe("Deli draft");
  expect(retry()).toBeNull();
});
it("a deleted department offers no editor or Enable action", async () => {
  const view = structuredClone(model);
  view.departments[0]!.active = false;
  const { el, writes } = await mount(view);
  expect(el.shadowRoot!.querySelector("[data-test=save-editor]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=enable-department]")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-input")).toBeNull();
  expect(writes).toEqual([]);
});
it("marks an empty name only after submit and clears it when corrected", async () => {
  const { el, writes } = await mount();
  await change(el, "name", "");
  expect(field(el, "name").error).toBe("");
  save(el).click();
  await el.updateComplete;
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  expect(await bottom(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
  expect(save(el).disabled).toBe(true);
  expect(writes).toEqual([]);
  await change(el, "name", "Fixed");
  expect(field(el, "name").error).toBe("");
  expect(await bottom(el)).toBe("");
  expect(save(el).disabled).toBe(false);
});
it("a name refusal retains its draft without offering Enable", async () => {
  const { el } = await mount(structuredClone(model), {
    code: "department.name_taken",
    params: { name: "Deli", departmentId: "d2" },
  });
  await change(el, "name", "Deli");
  save(el).click();
  await expect
    .poll(() => field(el, "name").error)
    .toBe("A department with this name already exists.");
  expect(field(el, "name").value).toBe("Deli");
  expect(el.shadowRoot!.querySelector("[data-test=enable-name-clash]")).toBeNull();
});
it.each([
  "name",
  "tradingName",
  "paidWhen",
  "collectionNumber",
  "receivingProfileId",
  "destinationDepartmentIds",
])("places request-invalid %s beside its field without blocking retry", async (name) => {
  const { el } = await mount(structuredClone(model), {
    code: "management.request_invalid",
    params: { field: name },
  });
  await change(el, "name", "Revised");
  save(el).click();
  await expect.poll(() => bottom(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
  const error =
    name === "destinationDepartmentIds"
      ? el.shadowRoot!.querySelector("[data-field-error=destinationDepartmentIds]")?.textContent
      : ["paidWhen", "collectionNumber"].includes(name)
        ? el.shadowRoot!.querySelector("dashboard-service-settings-fields")!.errors[
            name as "paidWhen" | "collectionNumber"
          ]
        : field(el, name).getAttribute("error");
  expect(error).toContain("This value was not accepted.");
  expect(save(el).disabled).toBe(false);
});
it("clears destination refusal on checkbox change and keeps profile choices", async () => {
  const { el } = await mount(structuredClone(model), {
    code: "department_transfer.settings_invalid",
    params: { field: "destinationDepartmentIds" },
  });
  const profile = el.shadowRoot!.querySelector(
    "[name=receivingProfileId]",
  )! as HTMLElementTagNameMap["wt-combobox"];
  expect(profile.value).toBe("p1");
  expect(profile.options.map((o) => o.value)).toEqual(["", "p1", "p2"]);
  expect(el.shadowRoot!.querySelector("[name=transferDestination-d1]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[name=transferDestination-d3]")).toBeNull();
  await change(el, "name", "Revised");
  save(el).click();
  await expect
    .poll(() => el.shadowRoot!.querySelector("fieldset")!.textContent)
    .toContain("A transfer destination must be an active department other than this one.");
  expect(save(el).disabled).toBe(false);
  el.shadowRoot!.querySelector<HTMLInputElement>("[name=transferDestination-d2]")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("fieldset")!.textContent).not.toContain(
    "A transfer destination must be an active department other than this one.",
  );
  expect(await bottom(el)).toBe("");
});
it("puts a transfer profile refusal beside that field and keeps Save available", async () => {
  const { el } = await mount(structuredClone(model), {
    code: "department_transfer.settings_invalid",
    params: { field: "receivingProfileId" },
  });
  await change(el, "name", "Revised");
  save(el).click();
  await expect
    .poll(() => field(el, "receivingProfileId").getAttribute("error"))
    .toBe("Choose a profile with an active service zone in this department, or no receiving desk.");
  expect(await bottom(el)).not.toBe("");
  expect(save(el).disabled).toBe(false);
});
it("keeps newer edits when a save finishes and ignores completions from a disconnected editor", async () => {
  const { el } = await mount();
  let finish!: () => void;
  el.api = new VenueServiceApi((() => new Promise<void>((r) => (finish = r))) as DashboardRequest);
  await change(el, "name", "Submitted");
  save(el).click();
  await el.updateComplete;
  expect(field(el, "name").disabled).toBe(false);
  field(el, "name").dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "Ignored while busy" },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(field(el, "name").value).toBe("Ignored while busy");
  el.remove();
  hosts[0]!.append(el);
  await el.updateComplete;
  await change(el, "name", "Retained");
  finish();
  await el.updateComplete;
  await new Promise((r) => setTimeout(r, 0));
  expect(field(el, "name").value).toBe("Retained");
  expect(save(el).disabled).toBe(false);
});

it("a department switch clears validation and a late transfer load preserves current drafts and settings", async () => {
  const { el } = await mount();
  await change(el, "name", " ");
  save(el).click();
  await el.updateComplete;
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  el.remove();
  const reads: { path: string; finish: (value: unknown) => void }[] = [];
  el.api = new VenueServiceApi(
    ((path: string) =>
      new Promise<unknown>((resolve) => reads.push({ path, finish: resolve }))) as DashboardRequest,
  );
  el.departmentId = "d2";
  hosts[0]!.append(el);
  await el.updateComplete;
  await change(el, "name", " ");
  expect(field(el, "name").error).toBe("");
  await change(el, "name", "Deli draft");
  el.departmentId = "d1";
  await el.updateComplete;
  const old = reads.filter((r) => r.path.includes("/d2/"));
  old.forEach((r) =>
    r.finish(
      r.path.endsWith("/profiles")
        ? [{ id: "old", name: "Departed desk" }]
        : { departmentId: "d2", receivingProfileId: "old", destinationDepartmentIds: ["d1"] },
    ),
  );
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[name=receivingProfileId]")).toBeNull();
  const placeholder = () =>
    el.shadowRoot!.querySelector("[data-test=transfers-section] wt-placeholder");
  await expect.poll(placeholder).not.toBeNull();
  await change(el, "name", "Restaurant draft");
  reads
    .filter((r) => r.path.includes("/d1/"))
    .forEach((r) =>
      r.finish(
        r.path.endsWith("/profiles")
          ? [{ id: "new", name: "New desk" }]
          : { departmentId: "d1", receivingProfileId: "new", destinationDepartmentIds: [] },
      ),
    );
  await expect.poll(() => el.shadowRoot!.querySelector("[name=receivingProfileId]")).not.toBeNull();
  expect(placeholder()).toBeNull();
  expect(field(el, "name").value).toBe("Restaurant draft");
  expect(save(el).disabled).toBe(false);
  expect(
    (
      el.shadowRoot!.querySelector(
        "[name=receivingProfileId]",
      ) as HTMLElementTagNameMap["wt-combobox"]
    ).value,
  ).toBe("new");
});
it("undoing a service or destination change returns Save to quiet without depending on selection order", async () => {
  const view = structuredClone(model);
  view.departments.push({
    id: "d4",
    name: "Cafe",
    tradingName: "Coffee",

    active: true,
  });
  const { el } = await mount(view);
  const service = el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
  const update = async (paidWhen: "prepay" | "ticket_then_pay") => {
    service.dispatchEvent(
      new CustomEvent("service-settings-change", {
        detail: {
          value: {
            paidWhen,
            collectionNumber: "none",
          },
        },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
  };
  await update("ticket_then_pay");
  expect(save(el).disabled).toBe(false);
  await update("prepay");
  expect(save(el).disabled).toBe(true);
  const toggle = async (id: string) => {
    el.shadowRoot!.querySelector<HTMLInputElement>(`[name=transferDestination-${id}]`)!.click();
    await el.updateComplete;
  };
  await toggle("d2");
  await toggle("d4");
  save(el).click();
  await expect.poll(() => save(el).disabled).toBe(true);
  await toggle("d2");
  await toggle("d2");
  expect(save(el).disabled).toBe(true);
  expect(save(el).variant).toBe("secondary");
});
it("a service-setting change updates the differing-zone readout while null overrides follow", async () => {
  const view = twoCounters();
  const { el } = await mount(view);
  const service = el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
  service.dispatchEvent(
    new CustomEvent("service-settings-change", {
      detail: {
        value: {
          paidWhen: "ticket_then_pay",
          collectionNumber: "none",
        },
      },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  const [same, terrace] = counters(el);
  expect(same!.summaryFields).toEqual([
    { label: "When customers pay", value: "Paid before preparation" },
  ]);
  expect(terrace!.summary).toBe("Same as the department");
  expect(
    terrace!
      .querySelector("dashboard-service-settings-fields")!
      .shadowRoot!.querySelector("wt-segmented-control")!.inheritedValue,
  ).toBe("ticket_then_pay");
});
it("a request failure naming no field stays at the bottom and allows retry", async () => {
  const { el } = await mount(structuredClone(model), { code: "connection.failed" });
  await change(el, "name", "Revised");
  save(el).click();
  await expect.poll(() => bottom(el)).toBe("The change could not be saved.");
  expect(field(el, "name").error).toBe("");
  expect(save(el).disabled).toBe(false);
});
it("deleted department transfer controls cannot be edited or enabled", async () => {
  const view = structuredClone(model);
  view.departments[0]!.active = false;
  const { el, writes } = await mount(view);
  expect(el.shadowRoot!.querySelector("dashboard-service-settings-fields")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=enable-department]")).toBeNull();
  expect(writes).toEqual([]);
});

it("hiding transfers during a pending save releases the action and never sends hidden transfers on the next save", async () => {
  const { el } = await mount();
  let finish!: () => void;
  const sent: unknown[] = [];
  el.api = new VenueServiceApi(((_path, method, body) => {
    if (method === "GET") return Promise.resolve([]);
    sent.push(body);
    return new Promise<unknown>(
      (r) =>
        (finish = () =>
          r(departmentSettingsAnswer(el.model!, el.departmentId, body as DepartmentSettingsInput))),
    );
  }) as DashboardRequest);
  await change(el, "name", "Submitted");
  save(el).click();
  await el.updateComplete;
  const view = structuredClone(model);
  view.departments[1]!.active = false;
  el.model = view;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=transfers-section]")).toBeNull();
  finish();
  await expect.poll(() => field(el, "name").disabled).toBe(false);
  await change(el, "name", "Next");
  save(el).click();
  await el.updateComplete;
  expect(sent).toHaveLength(2);
  expect(sent[1]).not.toHaveProperty("transfers");
  finish();
  await expect.poll(() => save(el).disabled).toBe(true);
});
it("a same-department snapshot updates pristine fields but leaves a dirty draft and its baseline intact", async () => {
  const { el } = await mount();
  await change(el, "name", " Restaurant ");
  expect(save(el).disabled).toBe(true);
  const updated = structuredClone(model);
  updated.departments[0]!.name = "Live name";
  updated.salePolicies.departments[0]!.paidWhen = "ticket_then_pay";
  el.model = updated;
  await el.updateComplete;
  expect(field(el, "name").value).toBe("Live name");
  expect(el.shadowRoot!.querySelector("dashboard-service-settings-fields")!.value.paidWhen).toBe(
    "ticket_then_pay",
  );
  expect(save(el).disabled).toBe(true);
  await change(el, "name", "Draft");
  const newer = structuredClone(updated);
  newer.departments[0]!.name = "Newer live name";
  el.model = newer;
  await el.updateComplete;
  expect(field(el, "name").value).toBe("Draft");
  expect(save(el).disabled).toBe(false);
  await change(el, "name", "Live name");
  expect(field(el, "name").value).toBe("Newer live name");
  expect(save(el).disabled).toBe(true);
});
it("a pristine form remains quiet when transfers become hidden and ignores a late read after hiding", async () => {
  const { el } = await mount();
  const view = structuredClone(model);
  view.departments[1]!.active = false;
  el.model = view;
  await el.updateComplete;
  expect(save(el).disabled).toBe(true);
  const reads: { path: string; finish: (value: unknown) => void }[] = [];
  el.api = new VenueServiceApi(
    ((path) =>
      new Promise<unknown>((resolve) => reads.push({ path, finish: resolve }))) as DashboardRequest,
  );
  el.model = structuredClone(model);
  await el.updateComplete;
  expect(save(el).disabled).toBe(true);
  await change(el, "name", "Draft");
  el.model = view;
  await el.updateComplete;
  reads.forEach((r) =>
    r.finish(
      r.path.endsWith("/profiles")
        ? []
        : { departmentId: "d1", receivingProfileId: null, destinationDepartmentIds: [] },
    ),
  );
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=transfers-section]")).toBeNull();
  expect(field(el, "name").value).toBe("Draft");
  expect(save(el).disabled).toBe(false);
});
it("Cancel without an application restores the form and emits the department", async () => {
  const { el } = await mount();
  const heard: unknown[] = [];
  el.addEventListener("cancelled", (e) => heard.push((e as CustomEvent).detail));
  await change(el, "name", "Draft");
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-editor]")!.click();
  await el.updateComplete;
  expect(field(el, "name").value).toBe("Restaurant");
  expect(save(el).disabled).toBe(true);
  expect(heard).toEqual([{ departmentId: "d1" }]);
});
it("Enter in a changed text field saves once and sends trimmed values", async () => {
  const { el, writes } = await mount();
  await change(el, "name", " Restaurant revised ");
  const control = field(el, "name");
  await control.updateComplete;
  control.shadowRoot!.querySelector("input")!.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      composed: true,
      cancelable: true,
    }),
  );
  await expect.poll(() => writes.length).toBe(1);
  expect((writes[0]!.body as { name: string }).name).toBe("Restaurant revised");
});
it("None clears the receiving desk while an unavailable stored profile stays visible until changed", async () => {
  const { el } = await mount();
  el.remove();
  el.departmentId = "d2";
  el.api = new VenueServiceApi((async (path, method) =>
    method === "GET"
      ? path.endsWith("/profiles")
        ? [{ id: "p2", name: "Handheld desk" }]
        : { departmentId: "d2", receivingProfileId: "gone", destinationDepartmentIds: [] }
      : undefined) as DashboardRequest);
  hosts[0]!.append(el);
  await el.updateComplete;
  await expect.poll(() => el.shadowRoot!.querySelector("[name=receivingProfileId]")).not.toBeNull();
  const box = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "wt-combobox[name=receivingProfileId]",
  )!;
  expect(box.value).toBe("gone");
  expect(box.options).toEqual([
    { value: "", label: "None" },
    { value: "p2", label: "Handheld desk" },
    {
      value: "gone",
      fixed: true,
      label: "Unavailable profile — choose another or no receiving desk",
    },
  ]);
  await chooseOption(box, "");
  await el.updateComplete;
  expect(box.value).toBe("");
  expect(save(el).disabled).toBe(false);
});
it("an active-name clash without transfers marks the name and offers no Enable", async () => {
  const view = structuredClone(model);
  view.departments[1]!.active = false;
  const { el } = await mount(view, { code: "department.name_taken" });
  await change(el, "name", "Deli");
  save(el).click();
  await expect
    .poll(() => field(el, "name").error)
    .toBe("A department with this name already exists.");
  expect(el.shadowRoot!.querySelector("[data-test=enable-name-clash]")).toBeNull();
  expect(save(el).disabled).toBe(false);
});
it("a null request failure stays at the bottom without marking a field", async () => {
  const { el } = await mount();
  el.api = new VenueServiceApi((async () => {
    throw null;
  }) as DashboardRequest);
  await change(el, "name", "Draft");
  save(el).click();
  await expect.poll(() => bottom(el)).toBe("The change could not be saved.");
  expect(field(el, "name").error).toBe("");
  expect(save(el).disabled).toBe(false);
});
it("differing-zone summaries name paid timing and collection choices independently", async () => {
  const view = twoCounters();
  view.salePolicies.zones[0]!.paidWhen = "ticket_then_pay";
  view.salePolicies.zones[0]!.collectionNumber = "numbered";
  const { el } = await mount(view);
  expect(counters(el)[1]!.summaryFields.map((f) => f.value)).toEqual([
    "Paid at collection",
    "Print",
  ]);
  const service = el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
  service.dispatchEvent(
    new CustomEvent("service-settings-change", {
      detail: {
        value: {
          paidWhen: "ticket_then_pay",
          collectionNumber: "numbered",
        },
      },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(counters(el)[0]!.summaryFields.map((f) => f.value)).toEqual([
    "Paid before preparation",
    "Don't print",
  ]);
  expect(counters(el)[1]!.summary).toBe("Same as the department");
});
it("a pristine refresh without transfers applies the latest trading name", async () => {
  const view = structuredClone(model);
  view.departments[1]!.active = false;
  const { el } = await mount(view);
  view.departments[0]!.tradingName = "Latest trading name";
  el.model = structuredClone(view);
  await el.updateComplete;
  expect(field(el, "tradingName").value).toBe("Latest trading name");
  expect(save(el).disabled).toBe(true);
});
it.each(["table_tab", "ticket_then_pay"] as const)(
  "a department without a policy row ignores retired %s and displays current defaults",
  async (mode) => {
    const view = structuredClone(model);
    view.salePolicies.departments = [];
    Object.assign(view.departments[0]!, { defaultServiceMode: mode });
    const { el } = await mount(view);
    expect(el.shadowRoot!.querySelector("dashboard-service-settings-fields")!.value).toMatchObject({
      paidWhen: "prepay",
      collectionNumber: "none",
    });
  },
);
it("waits for a known department before showing an editor", async () => {
  const host = document.createElement("div");
  hosts.push(host);
  document.body.append(host);
  const el = document.createElement("department-settings");
  host.append(el);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[name=name]")).toBeNull();
  el.model = structuredClone(model);
  el.departmentId = "missing";
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[name=name]")).toBeNull();
});
it("a different destination set with the same count is still an edit", async () => {
  const view = structuredClone(model);
  view.departments.push({
    id: "d4",
    name: "Cafe",
    tradingName: "Coffee",

    active: true,
  });
  const { el } = await mount(view);
  const toggle = async (id: string) => {
    el.shadowRoot!.querySelector<HTMLInputElement>(`[name=transferDestination-${id}]`)!.click();
    await el.updateComplete;
  };
  await toggle("d2");
  save(el).click();
  await expect.poll(() => save(el).disabled).toBe(true);
  await toggle("d2");
  await toggle("d4");
  expect(save(el).disabled).toBe(false);
  expect(save(el).variant).toBe("primary");
});

it("a destination deactivated while transfers remain shown can be corrected without losing a name edit", async () => {
  const view = structuredClone(model);
  view.departments.push({
    id: "d4",
    name: "Cafe",
    tradingName: "Coffee",

    active: true,
  });
  const { el, writes } = await mount(view);
  await change(el, "name", "Name draft");
  el.shadowRoot!.querySelector<HTMLInputElement>("[name=transferDestination-d2]")!.click();
  await el.updateComplete;
  const live = structuredClone(view);
  live.departments[1]!.active = false;
  el.model = live;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=transfers-section]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[name=transferDestination-d2]")).toBeNull();
  expect(field(el, "name").value).toBe("Name draft");
  expect(save(el).disabled).toBe(false);
  el.shadowRoot!.querySelector<HTMLInputElement>("[name=transferDestination-d4]")!.click();
  await el.updateComplete;
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({
    name: "Name draft",
    transfers: { receivingProfileId: "p1", destinationDepartmentIds: ["d4"] },
  });
  await expect.poll(() => save(el).disabled).toBe(true);
});
it("saves only the edited counter and reopens its refused ticket setting", async () => {
  const { el, writes } = await mount(twoCounters(), {
    code: "management.request_invalid",
    params: { zoneIndex: 0, field: "collectionNumber" },
  });
  await selectDepartmentTab(el, "service");
  const row = counters(el)[1]!;
  row.open = true;
  await row.updateComplete;
  const fields = row.querySelector("dashboard-service-settings-fields")!;
  const choices = [...fields.shadowRoot!.querySelectorAll("wt-segmented-control")];
  expect(choices.map((c) => c.getAttribute("name"))).toEqual(["paidWhen", "collectionNumber"]);
  choices[1]!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "numbered" } }));
  await el.updateComplete;
  expect(row.summaryFields.map((f) => f.value)).toEqual(["Print"]);
  row.open = false;
  await selectDepartmentTab(el, "details");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({
    zones: [{ id: "z1", paidWhen: null, collectionNumber: "numbered", orderStart: "counter" }],
  });
  expect(el.tab).toBe("service");
  expect(row.open).toBe(true);
  expect(choices[1]!.error).toBe(VENUE_SERVICE_STRINGS.en["venue.field_refused"]);
  expect(counters(el)[0]!.open).toBe(false);
});
it.each([
  ["paidWhen", "ticket_then_pay", "collectionNumber", "numbered"],
  ["collectionNumber", "numbered", "paidWhen", "ticket_then_pay"],
] as const)(
  "a refused %s survives a different service edit until its own value changes",
  async (refused, corrected, other, value) => {
    const { el } = await mount(structuredClone(model), {
      code: "management.request_invalid",
      params: { field: refused },
    });
    await change(el, "name", "Revised");
    save(el).click();
    const service = el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
    const message = "This value was not accepted.";
    await expect.poll(() => service.errors[refused]).toBe(message);
    await service.updateComplete;
    if (other === "collectionNumber")
      service.shadowRoot!.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
    else
      await chooseOption(
        service.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
          `[name=${other}]`,
        )!,
        value,
      );
    await el.updateComplete;
    expect(service.errors[refused]).toBe(message);
    expect(await bottom(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
    expect(save(el).disabled).toBe(false);
    await service.updateComplete;
    if (refused === "collectionNumber") {
      const toggle =
        service.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
          "[name=collectionNumber]",
        )!;
      await toggle.updateComplete;
      toggle.shadowRoot!.querySelector<HTMLInputElement>("input")!.click();
      await toggle.updateComplete;
      expect(toggle.shadowRoot!.querySelector<HTMLInputElement>("input")!.checked).toBe(
        corrected === "numbered",
      );
    } else {
      await chooseOption(
        service.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
          `[name=${refused}]`,
        )!,
        corrected,
      );
    }
    await el.updateComplete;
    expect(service.errors[refused]).toBeUndefined();
    expect(await bottom(el)).toBe("");
    expect(save(el).disabled).toBe(false);
  },
);

it.each(["old-first", "fresh-first"] as const)(
  "a same-department reconnect ignores the departed transfer read: %s",
  async (order) => {
    const { el } = await mount();
    el.remove();
    el.departmentId = "d2";
    const reads: { path: string; finish: (value: unknown) => void }[] = [];
    el.api = new VenueServiceApi(
      ((path) =>
        new Promise<unknown>((finish) => {
          reads.push({ path, finish });
        })) as DashboardRequest,
    );
    hosts[0]!.append(el);
    await el.updateComplete;
    await expect.poll(() => reads.length).toBe(2);
    await change(el, "name", "Deli draft");
    el.remove();
    hosts[0]!.append(el);
    await el.updateComplete;
    await expect.poll(() => reads.length).toBe(4);
    const complete = async (offset: number, profile: string, destinations: string[]) => {
      for (const read of reads.slice(offset, offset + 2))
        read.finish(
          read.path.endsWith("/profiles")
            ? [{ id: profile, name: `${profile} desk` }]
            : {
                departmentId: "d2",
                receivingProfileId: profile,
                destinationDepartmentIds: destinations,
              },
        );
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
    };
    if (order === "old-first") {
      await complete(0, "old", ["d1"]);
      expect(el.shadowRoot!.querySelector("[name=receivingProfileId]")).toBeNull();
      await complete(2, "fresh", []);
    } else {
      await complete(2, "fresh", []);
      await complete(0, "old", ["d1"]);
    }
    await expect
      .poll(() => el.shadowRoot!.querySelector("[name=receivingProfileId]"))
      .not.toBeNull();
    const profile = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=receivingProfileId]",
    )!;
    expect(profile.value).toBe("fresh");
    expect(profile.options.map((option) => option.value)).toEqual(["", "fresh"]);
    expect(
      el.shadowRoot!.querySelector<HTMLInputElement>("[name=transferDestination-d1]")!.checked,
    ).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-test=transfers-load-error]")).toBeNull();
    expect(field(el, "name").value).toBe("Deli draft");
    expect(save(el).disabled).toBe(false);
    await change(el, "name", "Deli");
    expect(save(el).disabled).toBe(true);
  },
);

it("a native trading-name refusal survives a name edit and clears on its own input", async () => {
  const { el, writes } = await mount(structuredClone(model), {
    code: "management.request_invalid",
    params: { field: "tradingName" },
  });
  const trading = field(el, "tradingName");
  await trading.updateComplete;
  const native = trading.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  await userEvent.fill(page.elementLocator(native), "Casa revised");
  await el.updateComplete;
  save(el).click();
  await expect.poll(() => trading.error).toBe("This value was not accepted.");
  await trading.updateComplete;
  expect(native.getAttribute("aria-invalid")).toBe("true");
  await expect.poll(() => trading.shadowRoot!.activeElement).toBe(native);
  expect(await bottom(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
  expect(native.value).toBe("Casa revised");
  expect(save(el).disabled).toBe(false);
  await change(el, "name", "Restaurant revised");
  expect(trading.error).toBe("This value was not accepted.");
  expect(await bottom(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
  await userEvent.fill(page.elementLocator(native), "Casa corrected");
  await el.updateComplete;
  await trading.updateComplete;
  expect(trading.error).toBe("");
  expect(native.getAttribute("aria-invalid")).toBe("false");
  expect(await bottom(el)).toBe("");
  expect(save(el).disabled).toBe(false);
  expect(writes).toHaveLength(1);
  expect(writes[0]!.body).toMatchObject({ name: "Restaurant", tradingName: "Casa revised" });
});

it("a blank native trading name is refused without writing and Cancel restores it", async () => {
  const { el, writes } = await mount();
  const box = field(el, "tradingName");
  await box.updateComplete;
  const native = box.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  await userEvent.fill(page.elementLocator(native), "   ");
  await el.updateComplete;
  save(el).click();
  await el.updateComplete;
  expect(box.error).toBe(EMPTY_REQUIRED);
  expect(await bottom(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
  expect(writes).toEqual([]);
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-editor]")!.click();
  await el.updateComplete;
  expect(box.value).toBe("Casa");
  expect(box.error).toBe("");
  expect(save(el).disabled).toBe(true);
  await userEvent.fill(page.elementLocator(native), "   ");
  await el.updateComplete;
  expect(box.error).toBe("");
});

it.each([
  ["paidWhen", "prepay", "ticket_then_pay"],
  ["collectionNumber", "none", "numbered"],
] as const)(
  "a refused department %s reverts to its baseline without another write",
  async (name, baseline, changed) => {
    const { el, writes } = await mount(undefined, new Error("offline"));
    const fields = el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
    await fields.updateComplete;
    const select = async (value: string) => {
      if (name === "collectionNumber") {
        const box = fields.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
          `wt-switch[name=${name}]`,
        )!;
        await box.updateComplete;
        box.shadowRoot!.querySelector<HTMLInputElement>("input")!.click();
      } else
        await chooseOption(
          fields.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
            `wt-segmented-control[name=${name}]`,
          )!,
          value,
        );
      await el.updateComplete;
      await fields.updateComplete;
    };
    await select(changed);
    save(el).click();
    await expect.poll(() => bottom(el)).toBe("The change could not be saved.");
    expect(fields.value[name]).toBe(changed);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.body).toMatchObject({ [name]: changed });
    await select(baseline);
    expect(fields.value[name]).toBe(baseline);
    save(el).click();
    await el.updateComplete;
    expect(writes).toHaveLength(1);
    expect(save(el).disabled).toBe(true);
    expect(save(el).variant).toBe("secondary");
    expect(await bottom(el)).toBe("");
  },
);

it("choosing the saved paid option sends no write or reload and contains raw changes", async () => {
  const { el, writes, reads } = await mount();
  const fields = el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
  await fields.updateComplete;
  const box = fields.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    "wt-segmented-control[name=paidWhen]",
  )!;
  const before = [...reads];
  const raw: Event[] = [];
  const listen = (event: Event) => raw.push(event);
  document.addEventListener("wt-change", listen);
  try {
    await chooseOption(box, "prepay");
    await el.updateComplete;
    expect(writes).toEqual([]);
    expect(reads).toEqual(before);
    expect(save(el).disabled).toBe(true);
    await chooseOption(box, "ticket_then_pay");
    await el.updateComplete;
    expect(fields.value.paidWhen).toBe("ticket_then_pay");
    expect(raw).toEqual([]);
    expect(writes).toEqual([]);
  } finally {
    document.removeEventListener("wt-change", listen);
  }
});

it("department fields put trading name immediately after name and leave receipt switches to their editor", async () => {
  const { el } = await mount();
  const names = [...el.shadowRoot!.querySelectorAll("wt-input")].map((field) =>
    field.getAttribute("name"),
  );
  expect(names.slice(0, 2)).toEqual(["name", "tradingName"]);
  const trading = field(el, "tradingName");
  const service = el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
  expect(trading.compareDocumentPosition(service) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await service.updateComplete;
  expect(service.shadowRoot!.querySelector('[name="receiptPrintMode"]')).toBeNull();
  expect(el.shadowRoot!.querySelector('[name="printTradingName"]')).toBeNull();
  expect(el.shadowRoot!.querySelector('[data-test="edit-receipt"]')).toBeNull();
});
function strip(el: DepartmentSettings) {
  return el.shadowRoot!.querySelector("wt-tabs")!;
}
function shownPanel(el: DepartmentSettings) {
  const panels = [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-tabs > [slot]")];
  const shown = panels.filter((panel) => panel.checkVisibility());
  expect(shown.length, "one panel shows").toBe(1);
  return shown[0]!;
}
function tabEvents(el: DepartmentSettings) {
  const events: unknown[] = [];
  el.addEventListener("department-tab-change", (e) => events.push((e as CustomEvent).detail));
  return events;
}
it("draws Details, Service, Tables and Transfers tabs with Details first and the name fields on it", async () => {
  const { el } = await mount();
  await strip(el).updateComplete;
  expect(strip(el).items.map((item) => item.key)).toEqual([
    "details",
    "tables",
    "service",
    "periods",
    "floor-plans",
    "transfers",
  ]);
  expect(strip(el).items.map((item) => item.label)).toEqual([
    "Details",
    "Table service",
    "Counter service",
    "Periods",
    "Floor plans",
    "Transfers",
  ]);
  expect(strip(el).label).toBe("Department");
  expect(el.tab).toBe("details");
  expect(el.offeredTabs).toEqual([
    "details",
    "tables",
    "service",
    "periods",
    "floor-plans",
    "transfers",
  ]);
  const panel = shownPanel(el);
  expect(panel.querySelector("[name=name]")).not.toBeNull();
  expect(panel.querySelector("[name=tradingName]")).not.toBeNull();
  expect(panel.querySelector("dashboard-service-settings-fields")).toBeNull();
  expect(panel.querySelector("[name=receivingProfileId]")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-tabs wt-form-actions")).toBeNull();
});
it("the Counter service tab starts with the counter controls", async () => {
  const view = structuredClone(model);
  view.salePolicies.zones[0]!.collectionNumber = "numbered";
  const { el } = await mount(view);
  const events = tabEvents(el);
  await selectDepartmentTab(el, "service");
  expect(el.tab).toBe("service");
  expect(events).toEqual([{ tab: "service", replace: false }]);
  const panel = shownPanel(el);
  const section = panel.querySelector("section")!;
  expect(section.getAttribute("aria-label")).toBe("Counter service");
  expect(section.firstElementChild?.localName).toBe("dashboard-service-settings-fields");
  expect(section.querySelector("dashboard-service-settings-fields")).not.toBeNull();
  expect(counters(el)).toHaveLength(0);
  expect(panel.querySelector("[name=name]")).toBeNull();
});
it("names the tabs and the counter settings region in Spanish", async () => {
  setLocale("es");
  const { el } = await mount();
  await strip(el).updateComplete;
  expect(strip(el).label).toBe(VENUE_SERVICE_STRINGS.es["venue.department"]);
  expect(strip(el).items.map((item) => item.label)).toEqual([
    VENUE_SERVICE_STRINGS.es["venue.department_tab.details"],
    VENUE_SERVICE_STRINGS.es["venue.department_tab.tables"],
    VENUE_SERVICE_STRINGS.es["venue.department_tab.service"],
    VENUE_SERVICE_STRINGS.es["period.title"],
    VENUE_SERVICE_STRINGS.es["floor_plans.title"],
    VENUE_SERVICE_STRINGS.es["venue.department_tab.transfers"],
  ]);
  expect(el.shadowRoot!.querySelector("[slot=service] section")!.getAttribute("aria-label")).toBe(
    VENUE_SERVICE_STRINGS.es["venue.department_tab.service"],
  );
});
it("offers no Transfers tab with one active department", async () => {
  const view = structuredClone(model);
  view.departments[1]!.active = false;
  const { el } = await mount(view);
  await strip(el).updateComplete;
  expect(strip(el).items.map((item) => item.key)).toEqual([
    "details",
    "tables",
    "service",
    "periods",
    "floor-plans",
  ]);
  expect(el.offeredTabs).toEqual(["details", "tables", "service", "periods", "floor-plans"]);
});
it("drops a hidden payment edit when the last saved counter closes", async () => {
  const { el, writes } = await mount();
  await change(el, "name", "Restaurant revised");
  await selectDepartmentTab(el, "service");
  const controls = shownPanel(el).querySelector("dashboard-service-settings-fields")!;
  const pay = controls.shadowRoot!.querySelector("wt-segmented-control")!;
  await userEvent.click(page.elementLocator(pay.shadowRoot!.querySelectorAll("[role=radio]")[1]!));
  expect(controls.value.paidWhen).toBe("ticket_then_pay");
  const next = structuredClone(model);
  next.zones[0]!.active = false;
  el.model = next;
  await el.updateComplete;
  expect(el.tab).toBe("details");
  save(el).click();
  await expect
    .poll(() => writes[0]?.body)
    .toMatchObject({ name: "Restaurant revised", paidWhen: "prepay" });
});
it("a draft typed on two tabs is sent by one Save", async () => {
  const { el, writes } = await mount();
  await change(el, "name", "Restaurant revised");
  await selectDepartmentTab(el, "service");
  el.shadowRoot!.querySelector("dashboard-service-settings-fields")!.dispatchEvent(
    new CustomEvent("service-settings-change", {
      detail: {
        value: {
          paidWhen: "ticket_then_pay",
          collectionNumber: "none",
        },
      },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.path).toBe("/management-api/venue-service/departments/d1/settings");
  expect(writes[0]!.body).toMatchObject({
    name: "Restaurant revised",
    paidWhen: "ticket_then_pay",
  });
  await el.updateComplete;
  expect(writes).toHaveLength(1);
});
it("Save with a blank name from the Counter service tab shows Details, marks it and focuses the name", async () => {
  const { el, writes } = await mount();
  await change(el, "name", "");
  await selectDepartmentTab(el, "service");
  const events = tabEvents(el);
  save(el).click();
  await expect.poll(() => el.tab).toBe("details");
  expect(events).toEqual([{ tab: "details", replace: true }]);
  await strip(el).updateComplete;
  expect(strip(el).items.map((item) => item.marked)).toEqual([
    "needs fixing",
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  expect(shownPanel(el).querySelector("[name=name]")).not.toBeNull();
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(field(el, "name"));
  expect(field(el, "name").shadowRoot!.activeElement).toBe(
    field(el, "name").shadowRoot!.querySelector("input"),
  );
  expect(writes).toEqual([]);
});
it("a refusal naming a Transfers field shows the Transfers tab and marks it", async () => {
  const { el } = await mount(structuredClone(model), {
    code: "department_transfer.settings_invalid",
    params: { field: "receivingProfileId" },
  });
  await change(el, "name", "Revised");
  const events = tabEvents(el);
  save(el).click();
  await expect.poll(() => el.tab).toBe("transfers");
  expect(events).toEqual([{ tab: "transfers", replace: true }]);
  await strip(el).updateComplete;
  expect(strip(el).items.map((item) => item.marked)).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    "needs fixing",
  ]);
  expect(shownPanel(el).querySelector("[name=receivingProfileId]")).not.toBeNull();
  await expect
    .poll(() => el.shadowRoot!.activeElement)
    .toBe(el.shadowRoot!.querySelector("[name=receivingProfileId]"));
});
it("a refusal naming a Service field shows the Counter service tab, marks it and focuses the field", async () => {
  const { el } = await mount(structuredClone(model), {
    code: "management.request_invalid",
    params: { field: "paidWhen" },
  });
  await change(el, "name", "Revised");
  const events = tabEvents(el);
  save(el).click();
  await expect.poll(() => el.tab).toBe("service");
  expect(events).toEqual([{ tab: "service", replace: true }]);
  await strip(el).updateComplete;
  expect(strip(el).items.map((item) => item.marked)).toEqual([
    undefined,
    undefined,
    "needs fixing",
    undefined,
    undefined,
    undefined,
  ]);
  const service = shownPanel(el).querySelector("dashboard-service-settings-fields")!;
  expect(service).not.toBeNull();
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(service);
  expect(service.shadowRoot!.activeElement).toBe(
    service.shadowRoot!.querySelector("[name=paidWhen]"),
  );
});
it("a refusal landing while the name is blank marks Details and Transfers and shows Details", async () => {
  const { el } = await mount();
  let refuse!: () => void;
  const refused = new Promise<void>((resolve) => (refuse = resolve));
  el.api = new VenueServiceApi((async (_path, method) => {
    if (method === "GET")
      return { departmentId: "d1", receivingProfileId: "p1", destinationDepartmentIds: [] };
    await refused;
    throw { code: "department_transfer.settings_invalid", params: { field: "receivingProfileId" } };
  }) as DashboardRequest);
  await change(el, "name", "Revised");
  save(el).click();
  await change(el, "name", "");
  await selectDepartmentTab(el, "service");
  const events = tabEvents(el);
  refuse();
  await expect.poll(() => el.tab).toBe("details");
  expect(events).toEqual([{ tab: "details", replace: true }]);
  await strip(el).updateComplete;
  expect(strip(el).items.map((item) => item.marked)).toEqual([
    "needs fixing",
    undefined,
    undefined,
    undefined,
    undefined,
    "needs fixing",
  ]);
  expect(shownPanel(el).querySelector("[name=name]")).not.toBeNull();
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(field(el, "name"));
});
it("losing the second department while Transfers shows returns to Details and keeps the draft", async () => {
  const { el } = await mount();
  await change(el, "name", "Draft");
  await selectDepartmentTab(el, "transfers");
  expect(shownPanel(el).querySelector("[name=receivingProfileId]")).not.toBeNull();
  const view = structuredClone(model);
  view.departments[1]!.active = false;
  el.model = view;
  await el.updateComplete;
  await strip(el).updateComplete;
  expect(el.tab).toBe("details");
  expect(strip(el).items.map((item) => item.key)).toEqual([
    "details",
    "tables",
    "service",
    "periods",
    "floor-plans",
  ]);
  expect(shownPanel(el).querySelector("[name=name]")).not.toBeNull();
  expect(field(el, "name").value).toBe("Draft");
  expect(el.hasUnsavedChanges).toBe(true);
});
function needsClearing(el: DepartmentSettings) {
  const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=needsClearing]",
  );
  expect(control, "Needs clearing switch").not.toBeNull();
  return control!;
}
async function toggleNeedsClearing(el: DepartmentSettings, checked: boolean) {
  needsClearing(el).dispatchEvent(
    new CustomEvent("wt-change", { detail: { checked }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
it("shows Needs clearing under After the party leaves on the Tables tab, off for a department the model does not list", async () => {
  const { el } = await mount();
  await selectDepartmentTab(el, "tables");
  const panel = shownPanel(el);
  const section = needsClearing(el).closest("section")!;
  expect(panel.contains(section)).toBe(true);
  expect(section.getAttribute("aria-label")).toBe("After the party leaves");
  expect(section.querySelector("h2")!.textContent!.trim()).toBe("After the party leaves");
  const sections = [...panel.querySelectorAll("section")];
  expect(sections.indexOf(section)).toBe(1);
  expect(needsClearing(el).label).toBe("Needs clearing");
  expect(needsClearing(el).checked).toBe(false);
  expect(needsClearing(el).getAttribute("aria-invalid")).toBeNull();
  const hint = "A table stays “Needs clearing” after the party leaves, until marked cleared.";
  expect(needsClearing(el).description).toBe(hint);
  expect(section.querySelector(".hint")!.textContent!.trim()).toBe(hint);
  expect(section.querySelector("[data-field-error=needsClearing]")).toBeNull();
});
it("shows it on for a department the model lists", async () => {
  const view = structuredClone(model);
  view.needsClearingDepartmentIds = ["d1"];
  const { el } = await mount(view);
  expect(needsClearing(el).checked).toBe(true);
});
it("switching it on enables Save and saves it with the department", async () => {
  const { el, writes } = await mount();
  await selectDepartmentTab(el, "tables");
  expect(save(el).disabled).toBe(true);
  expect(save(el).variant).toBe("secondary");
  await toggleNeedsClearing(el, true);
  expect(save(el).disabled).toBe(false);
  expect(save(el).variant).toBe("primary");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.path).toBe("/management-api/venue-service/departments/d1/settings");
  expect(writes[0]!.body).toMatchObject({ needsClearing: true });
  await expect.poll(() => save(el).disabled).toBe(true);
});
it("saving a name change leaves stored course settings out of the request", async () => {
  const view = structuredClone(model);
  const { el, writes } = await mount(view);
  await change(el, "name", "Restaurant revised");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({
    name: "Restaurant revised",
  });
  expect(writes[0]!.body).not.toHaveProperty("courseSettings");
});
it("a refusal naming the switch, sent while Details shows, brings back Tables and marks it", async () => {
  const { el } = await mount(structuredClone(model), {
    code: "management.request_invalid",
    params: { field: "needsClearing" },
  });
  await change(el, "name", "Revised");
  expect(el.tab).toBe("details");
  const events = tabEvents(el);
  save(el).click();
  await expect.poll(() => el.tab).toBe("tables");
  expect(events).toEqual([{ tab: "tables", replace: true }]);
  await strip(el).updateComplete;
  expect(strip(el).items.map((item) => item.marked)).toEqual([
    undefined,
    "needs fixing",
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  const control = needsClearing(el);
  expect(shownPanel(el).contains(control)).toBe(true);
  expect(control.getAttribute("aria-invalid")).toBe("true");
  const message = await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!);
  expect(
    message!.getBoundingClientRect().top - shownPanel(el).getBoundingClientRect().bottom,
  ).toBeCloseTo(16, 0);
  expect(control.description).toContain("This value was not accepted.");
  expect(
    shownPanel(el).querySelector("[data-field-error=needsClearing]")!.textContent!.trim(),
  ).toBe("This value was not accepted.");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(control);
  expect(control.shadowRoot!.activeElement).toBe(
    control.shadowRoot!.querySelector("input[role=switch]"),
  );
  expect(save(el).disabled).toBe(false);
});
it("follows a change another dashboard makes while the form is clean, and keeps a draft while it is not", async () => {
  const { el } = await mount();
  const listed = structuredClone(model);
  listed.needsClearingDepartmentIds = ["d1"];
  el.model = listed;
  await el.updateComplete;
  expect(needsClearing(el).checked).toBe(true);
  expect(save(el).disabled).toBe(true);
  await toggleNeedsClearing(el, false);
  expect(save(el).disabled).toBe(false);
  const relisted = structuredClone(listed);
  relisted.departments[0]!.tradingName = "Casa renamed";
  el.model = relisted;
  await el.updateComplete;
  expect(needsClearing(el).checked).toBe(false);
  expect(el.hasUnsavedChanges).toBe(true);
  expect(save(el).disabled).toBe(false);
});
it("reads in Spanish", async () => {
  setLocale("es");
  const { el } = await mount();
  const section = needsClearing(el).closest("section")!;
  expect(section.querySelector("h2")!.textContent!.trim()).toBe(
    VENUE_SERVICE_STRINGS.es["venue.after_party_leaves"],
  );
  expect(needsClearing(el).label).toBe(VENUE_SERVICE_STRINGS.es["venue.needs_clearing"]);
  expect(section.querySelector(".hint")!.textContent!.trim()).toBe(
    "Una mesa queda «Por recoger» cuando el grupo se va, hasta que se marca como recogida.",
  );
});
function lateSend(el: DepartmentSettings) {
  const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=lateSendNeedsManager]",
  );
  expect(control, "late-send switch").not.toBeNull();
  return control!;
}
it("shows the late-send switch on Details under Courses and stations, off for a department the model does not list", async () => {
  const { el } = await mount();
  expect(el.tab).toBe("details");
  const control = lateSend(el);
  const section = control.closest("section")!;
  expect(shownPanel(el).contains(section)).toBe(true);
  expect(section.getAttribute("aria-label")).toBe("Courses and stations");
  expect(section.querySelector("wt-combobox")).toBeNull();
  expect(control.label).toBe("Manager's PIN to send after last orders");
  expect(control.checked).toBe(false);
  expect(control.getAttribute("aria-invalid")).toBeNull();
  const hint = "Off: anyone who can send confirms with the station.";
  expect(control.description).toBe(hint);
  expect(control.nextElementSibling!.classList.contains("hint")).toBe(true);
  expect(control.nextElementSibling!.textContent!.trim()).toBe(hint);
  expect(section.querySelector("[data-field-error=lateSendNeedsManager]")).toBeNull();
});
it("shows the late-send switch on for a department the model lists", async () => {
  const view = structuredClone(model);
  view.lateSendManagerDepartmentIds = ["d1"];
  const { el } = await mount(view);
  expect(lateSend(el).checked).toBe(true);
  expect(needsClearing(el).checked).toBe(false);
});
it("switching the late-send switch on enables Save and saves it with the department", async () => {
  const { el, writes } = await mount();
  expect(el.tab).toBe("details");
  expect(save(el).disabled).toBe(true);
  lateSend(el).dispatchEvent(
    new CustomEvent("wt-change", { detail: { checked: true }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(save(el).disabled).toBe(false);
  expect(save(el).variant).toBe("primary");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.path).toBe("/management-api/venue-service/departments/d1/settings");
  expect(writes[0]!.body).toMatchObject({ lateSendNeedsManager: true });
  expect(writes[0]!.body).not.toHaveProperty("needsClearing");
  await expect.poll(() => save(el).disabled).toBe(true);
});
it("a refusal naming the late-send switch, sent while Service shows, brings back Details and marks it", async () => {
  const { el } = await mount(structuredClone(model), {
    code: "management.request_invalid",
    params: { field: "lateSendNeedsManager" },
  });
  await change(el, "name", "Revised");
  await selectDepartmentTab(el, "service");
  save(el).click();
  await expect.poll(() => el.tab).toBe("details");
  await strip(el).updateComplete;
  expect(strip(el).items.map((item) => item.marked)).toEqual([
    "needs fixing",
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  const control = lateSend(el);
  expect(shownPanel(el).contains(control)).toBe(true);
  expect(control.getAttribute("aria-invalid")).toBe("true");
  expect(control.description).toBe(
    `${REFUSED} Off: anyone who can send confirms with the station.`,
  );
  expect(
    shownPanel(el).querySelector("[data-field-error=lateSendNeedsManager]")!.textContent!.trim(),
  ).toBe(REFUSED);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(control);
  expect(needsClearing(el).getAttribute("aria-invalid")).toBeNull();
});
it("reads the late-send switch in Spanish", async () => {
  setLocale("es");
  const { el } = await mount();
  const es = VENUE_SERVICE_STRINGS.es;
  expect(lateSend(el).label).toBe(es["venue.late_send_needs_manager"]);
  expect(lateSend(el).nextElementSibling!.textContent!.trim()).toBe(
    es["venue.late_send_needs_manager_hint"],
  );
});
const REFUSED = "This value was not accepted.";
it("hides each switch's visible hint from screen readers, which hear it as the switch's description", async () => {
  const { el } = await mount();
  await selectDepartmentTab(el, "tables");
  for (const control of [lateSend(el), needsClearing(el)]) {
    const hint = control.nextElementSibling!;
    expect(hint.classList.contains("hint"), control.name).toBe(true);
    expect(hint.textContent!.trim(), control.name).toBe(control.description);
    expect(hint.getAttribute("aria-hidden"), control.name).toBe("true");
  }
});

function diningBox(el: DepartmentSettings, name: "dining" | "diningStartsAs") {
  return el
    .shadowRoot!.querySelector("dashboard-service-settings-fields")!
    .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      `wt-segmented-control[name=${name}]`,
    );
}
async function chooseDining(
  el: DepartmentSettings,
  name: "dining" | "diningStartsAs",
  value: string,
) {
  await chooseOption(diningBox(el, name)!, value);
  await el.updateComplete;
  await el.shadowRoot!.querySelector("dashboard-service-settings-fields")!.updateComplete;
}

it.each([
  ["table", "counter"],
  ["counter", "table"],
] as const)("changes from %s to %s before saving the department", async (from, to) => {
  const view = structuredClone(model);
  view.takeawayVat = true;
  view.zones = view.zones.filter((zone) => zone.id === "z2");
  view.zones[0]!.serviceMode = from === "counter" ? "prepay" : "table_tab";
  view.salePolicies.zones[1]!.orderStart = from;
  view.salePolicies.zones[1]!.effective.orderStart = from;
  Object.assign(view.salePolicies.departments[0]!, {
    dining: "till_choice",
    diningStartsAs: "takeaway",
  });
  const { el, writes } = await mount(view);
  const rows = el.shadowRoot!.querySelector("department-zone-rows")!;
  await rows.updateComplete;
  await chooseOption(rows.shadowRoot!.querySelector("wt-segmented-control")!, to);
  await el.updateComplete;
  expect(el.offeredTabs.includes("service")).toBe(from === "counter");
  if (from === "counter") {
    await selectDepartmentTab(el, "service");
    expect(diningBox(el, "dining")?.value).toBe("till_choice");
    expect(diningBox(el, "diningStartsAs")?.value).toBe("takeaway");
  }
  save(el).click();
  await expect.poll(() => writes[0]?.body).toMatchObject({ zones: [{ id: "z2", orderStart: to }] });
});

it("with takeaway VAT the Counter service tab asks how the department sells and saves that change alone", async () => {
  const view = structuredClone(model);
  view.takeawayVat = true;
  const { el, writes } = await mount(view);
  await selectDepartmentTab(el, "service");
  await expect.poll(() => diningBox(el, "dining")).not.toBeNull();
  const dining = diningBox(el, "dining")!;
  expect(dining.label).toBe("Orders are for");
  expect(dining.value).toBe("eat_in");
  expect(dining.options.map((option) => option.label)).toEqual(["Eat-in", "Take-away", "Ask"]);
  expect(diningBox(el, "diningStartsAs")).toBeNull();
  expect(save(el).disabled).toBe(true);
  await chooseDining(el, "dining", "till_choice");
  const startsAs = diningBox(el, "diningStartsAs")!;
  expect(startsAs).not.toBeNull();
  expect(startsAs.label).toBe("Starts as");
  expect(startsAs.value).toBe("eat_in");
  expect(startsAs.options.map((option) => option.label)).toEqual(["Eat-in", "Take-away"]);
  expect(save(el).disabled).toBe(false);
  await chooseDining(el, "diningStartsAs", "takeaway");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toEqual({
    name: "Restaurant",
    tradingName: "Casa",
    paidWhen: "prepay",
    collectionNumber: "none",
    dining: "till_choice",
    diningStartsAs: "takeaway",
  });
  await expect.poll(() => save(el).disabled).toBe(true);
  expect(diningBox(el, "dining")!.value).toBe("till_choice");
  expect(diningBox(el, "diningStartsAs")!.value).toBe("takeaway");
});

it("a Starts as change hidden by leaving Ask is neither dirty nor sent", async () => {
  const view = structuredClone(model);
  view.takeawayVat = true;
  const { el, writes } = await mount(view);
  await selectDepartmentTab(el, "service");
  await expect.poll(() => diningBox(el, "dining")).not.toBeNull();
  await chooseDining(el, "dining", "till_choice");
  await chooseDining(el, "diningStartsAs", "takeaway");
  await chooseDining(el, "dining", "takeaway");
  expect(save(el).disabled).toBe(false);
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({ dining: "takeaway" });
  expect(Object.keys(writes[0]!.body as object)).not.toContain("diningStartsAs");
});

it("draws a department's stored way of selling", async () => {
  const view = structuredClone(model);
  view.takeawayVat = true;
  Object.assign(view.salePolicies.departments[0]!, {
    dining: "till_choice",
    diningStartsAs: "takeaway",
  });
  const { el } = await mount(view);
  await selectDepartmentTab(el, "service");
  await expect.poll(() => diningBox(el, "dining")?.value).toBe("till_choice");
  expect(diningBox(el, "diningStartsAs")!.value).toBe("takeaway");
  await chooseDining(el, "dining", "takeaway");
  expect(diningBox(el, "diningStartsAs")).toBeNull();
});

it("names orders without a table when the only counter belongs to another department", async () => {
  const view = structuredClone(model);
  view.takeawayVat = true;
  view.zones = view.zones.filter((zone) => zone.id !== "z1");
  view.salePolicies.zones = view.salePolicies.zones.filter((zone) => zone.zoneId !== "z1");
  Object.assign(view.salePolicies.departments[0]!, {
    dining: "till_choice",
    diningStartsAs: "takeaway",
  });
  const { el, writes } = await mount(view);
  expect(el.offeredTabs).not.toContain("service");
  expect(
    el.shadowRoot!.querySelector("[slot=details] dashboard-service-settings-fields"),
  ).toBeTruthy();
  expect(diningBox(el, "dining")?.label).toBe("Orders without a table are for");
  expect.soft(diningBox(el, "dining")?.value).toBe("till_choice");
  expect.soft(diningBox(el, "diningStartsAs")).toBeNull();
  await change(el, "tradingName", "Casa revised");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toHaveProperty("dining", "till_choice");
  expect(writes[0]!.body).not.toHaveProperty("diningStartsAs");
});

it("keeps an edited dining choice through refresh and shows its refusal on Details without a counter", async () => {
  const view = structuredClone(model);
  view.takeawayVat = true;
  view.zones = view.zones.filter((zone) => zone.id !== "z1");
  const { el, writes } = await mount(view, {
    code: "management.request_invalid",
    params: { field: "dining" },
  });
  await chooseDining(el, "dining", "takeaway");
  el.model = structuredClone(view);
  await el.updateComplete;
  await selectDepartmentTab(el, "tables");
  save(el).click();
  await expect.poll(() => diningBox(el, "dining")?.error).toBe("This value was not accepted.");
  expect(el.tab).toBe("details");
  expect(writes[0]!.body).toHaveProperty("dining", "takeaway");
});

it("without takeaway VAT draws neither choice and a save names neither", async () => {
  const view = structuredClone(model);
  view.takeawayVat = false;
  Object.assign(view.salePolicies.departments[0]!, {
    dining: "takeaway",
    diningStartsAs: "eat_in",
  });
  const { el, writes } = await mount(view);
  await selectDepartmentTab(el, "service");
  const fields = el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
  await fields.updateComplete;
  expect(fields.shadowRoot!.querySelector("[name=orderStart]")).toBeNull();
  expect(diningBox(el, "dining")).toBeNull();
  expect(diningBox(el, "diningStartsAs")).toBeNull();
  await change(el, "tradingName", "Casa revised");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(Object.keys(writes[0]!.body as object)).not.toContain("dining");
  expect(Object.keys(writes[0]!.body as object)).not.toContain("diningStartsAs");
});

it.each(["dining", "diningStartsAs"] as const)(
  "a refused %s is shown under that field on the Counter service tab",
  async (field) => {
    const view = structuredClone(model);
    view.takeawayVat = true;
    const { el } = await mount(view, {
      code: "management.request_invalid",
      params: { field },
    });
    await selectDepartmentTab(el, "service");
    await expect.poll(() => diningBox(el, "dining")).not.toBeNull();
    await chooseDining(el, "dining", "till_choice");
    save(el).click();
    const message = "This value was not accepted.";
    await expect.poll(() => diningBox(el, field)?.error).toBe(message);
    expect(await bottom(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
  },
);

it.each(["dining", "diningStartsAs"] as const)(
  "an untouched %s follows while the department name is edited",
  async (setting) => {
    const view = structuredClone(model);
    view.takeawayVat = true;
    Object.assign(view.salePolicies.departments[0]!, {
      dining: "till_choice",
      diningStartsAs: "eat_in",
    });
    const { el, writes } = await mount(view);
    await change(el, "name", "Evening restaurant");
    const next = structuredClone(view);
    Object.assign(next.salePolicies.departments[0]!, { [setting]: "takeaway" });
    el.model = next;
    await el.updateComplete;
    await selectDepartmentTab(el, "service");
    await expect.poll(() => diningBox(el, setting)?.value).toBe("takeaway");
    expect(field(el, "name").value).toBe("Evening restaurant");
    save(el).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({ name: "Evening restaurant", [setting]: "takeaway" });
  },
);

it("the estimated margin shows the saved value in the screen's decimal mark, after the trading name", async () => {
  const view = structuredClone(model);
  view.estimatedMarginByDepartment = { d1: "30.50" };
  setLocale("es");
  const { el } = await mount(view);
  const margin = field(el, "estimatedMargin");
  await margin.updateComplete;
  expect(margin.label).toBe(VENUE_SERVICE_STRINGS.es["venue.estimated_margin"]);
  expect(margin.required).toBe(false);
  const native = margin.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  expect(native.value).toBe("30,5");
  expect(margin.value).toBe("30.50");
  expect(native.placeholder).toBe("");
  const help = margin.shadowRoot!.querySelector<HTMLElement>("[data-hint]")!;
  expect(help.textContent).toBe(VENUE_SERVICE_STRINGS.es["venue.estimated_margin_hint"]);
  expect(help.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    margin.shadowRoot!.querySelector("[part=field]")!.getBoundingClientRect().bottom,
  );
  expect(help.getBoundingClientRect().height).toBeGreaterThan(1);
  expect(native.getAttribute("aria-describedby")?.split(" ")).toContain(help.id);
  expect(margin.shadowRoot!.querySelector("[part=unit]")?.textContent).toBe("\u00a0%");
  const names = [
    ...el.shadowRoot!.querySelectorAll("[slot=details] :is(wt-input, wt-price-input)"),
  ].map((input) => input.getAttribute("name"));
  expect(names.slice(0, 3)).toEqual(["name", "tradingName", "estimatedMargin"]);
  expect(save(el).disabled).toBe(true);
  expect(save(el).variant).toBe("secondary");
});

it("shows the margin error when an out-of-range percentage loses focus", async () => {
  const { el } = await mount();
  const margin = field(el, "estimatedMargin");
  const input = margin.shadowRoot!.querySelector("input")!;
  input.focus();
  input.value = "101";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(margin.error).toBe("");
  input.blur();
  await el.updateComplete;
  expect(margin.error).toBe(VENUE_SERVICE_STRINGS.en["venue.estimated_margin_invalid"]);
});

it("a margin typed with a comma saves its dot-decimal form and clearing it saves none", async () => {
  const { el, writes } = await mount();
  const margin = field(el, "estimatedMargin");
  await margin.updateComplete;
  const native = margin.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  await userEvent.fill(page.elementLocator(native), "30,5");
  await el.updateComplete;
  expect(save(el).disabled).toBe(false);
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({ estimatedMargin: "30.5" });
  await expect.poll(() => save(el).disabled).toBe(true);
  expect(el.model!.estimatedMarginByDepartment).toEqual({ d1: "30.50" });
  await userEvent.fill(page.elementLocator(native), "");
  await el.updateComplete;
  save(el).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]!.body).toMatchObject({ estimatedMargin: null });
  await expect.poll(() => save(el).disabled).toBe(true);
  expect(el.model!.estimatedMarginByDepartment).toEqual({});
});

it("a margin with leading zeros is tidied before it is sent", async () => {
  const { el, writes } = await mount();
  await change(el, "estimatedMargin", "05");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({ estimatedMargin: "5" });
});

it("a save that leaves the margin alone does not send it", async () => {
  const view = structuredClone(model);
  view.estimatedMarginByDepartment = { d1: "30.00" };
  const { el, writes } = await mount(view);
  await change(el, "name", "Restaurant revised");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).not.toHaveProperty("estimatedMargin");
});

it.each(["101", "100.5", "30.555", "-1", "1,2,3"])(
  "a margin of %s is marked beside the field after Save, and Save waits until it is fixed",
  async (typed) => {
    const { el, writes } = await mount();
    const margin = field(el, "estimatedMargin");
    await margin.updateComplete;
    const native = margin.shadowRoot!.querySelector<HTMLInputElement>("input")!;
    await userEvent.fill(page.elementLocator(native), typed);
    await el.updateComplete;
    expect(margin.error).toBe("");
    expect(save(el).disabled).toBe(false);
    save(el).click();
    await el.updateComplete;
    await margin.updateComplete;
    expect(margin.error).toBe(VENUE_SERVICE_STRINGS.en["venue.estimated_margin_invalid"]);
    expect(native.getAttribute("aria-invalid")).toBe("true");
    expect(await bottom(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
    expect(save(el).disabled).toBe(true);
    expect(writes).toEqual([]);
    await userEvent.fill(page.elementLocator(native), "100");
    await el.updateComplete;
    await margin.updateComplete;
    expect(margin.error).toBe("");
    expect(await bottom(el)).toBe("");
    expect(save(el).disabled).toBe(false);
    save(el).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({ estimatedMargin: "100" });
  },
);

it("a margin the server refuses is marked beside the field", async () => {
  const { el } = await mount(structuredClone(model), {
    code: "management.request_invalid",
    params: { field: "estimatedMargin" },
  });
  await change(el, "estimatedMargin", "40");
  save(el).click();
  const margin = field(el, "estimatedMargin");
  await expect.poll(() => margin.error).toBe(VENUE_SERVICE_STRINGS.en["venue.field_refused"]);
  expect(await bottom(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
});

it("validates a blank zone before sending department changes and new rows together", async () => {
  const { el, writes } = await mount();
  const editor = el.shadowRoot!.querySelector("department-zone-rows");
  expect(editor).toBeTruthy();
  const root = editor!.shadowRoot!;
  root.querySelector<HTMLElement>("[data-test=add-zone]")!.click();
  await change(el, "name", "Evening");
  save(el).click();
  await el.updateComplete;
  expect(writes).toEqual([]);
  const service = [...root.querySelectorAll("wt-segmented-control")].at(-1)!;
  expect(service.invalid).toBe(true);
  await userEvent.fill(
    [...root.querySelectorAll("wt-input")].at(-1)!.shadowRoot!.querySelector("input")!,
    "Garden",
  );
  await userEvent.click(service.shadowRoot!.querySelector("[role=radio]")!);
  await el.updateComplete;
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({
    name: "Evening",
    zones: [{ name: "Garden", orderStart: "table", paidWhen: null, collectionNumber: null }],
  });
  await expect.poll(() => el.hasUnsavedChanges).toBe(false);
});

it.each([
  ["zone.name_taken", "wt-input", "A zone with this name already exists."],
  [
    "zone.counter_has_tables",
    "wt-segmented-control",
    "Same has tables, and Counter service needs a zone without tables.",
  ],
] as const)("marks Details and the changed zone for %s", async (code, tag, message) => {
  const { el, writes } = await mount(structuredClone(model), {
    code,
    params: { zoneIndex: 0, zoneName: "Same", field: "orderStart" },
  });
  const editor = el.shadowRoot!.querySelector("department-zone-rows");
  expect(editor).toBeTruthy();
  const root = editor!.shadowRoot!;
  if (tag === "wt-input")
    await userEvent.fill(
      root.querySelectorAll("wt-input")[1]!.shadowRoot!.querySelector("input")!,
      "Taken",
    );
  else
    await userEvent.click(
      root
        .querySelectorAll("wt-segmented-control")[1]!
        .shadowRoot!.querySelectorAll("[role=radio]")[1]!,
    );
  await selectDepartmentTab(el, "service");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(el.tab).toBe("details");
  expect(el.shadowRoot!.querySelector("wt-tabs")!.items[0]!.marked).toBeTruthy();
  expect(root.querySelectorAll(tag)[1]!.error).toBe(message);
  expect(root.querySelectorAll(tag)[0]!.error).toBe("");
  expect(save(el).disabled).toBe(false);
});

it("turns off Pay before sending with Counter service and shows the unpaid table on refusal", async () => {
  const view = structuredClone(model);
  Object.assign(view.salePolicies.zones[1]!, { orderStart: "table", tablePayFirst: true });
  const { el, writes } = await mount(view, {
    code: "zone.table_payment_waiting",
    params: { zoneIndex: 0, tableName: "Bar 4" },
  });
  const service = el
    .shadowRoot!.querySelector("department-zone-rows")!
    .shadowRoot!.querySelector("wt-segmented-control")!;
  await userEvent.click(service.shadowRoot!.querySelectorAll("[role=radio]")[1]!);
  await userEvent.click(service.shadowRoot!.querySelectorAll("[role=radio]")[0]!);
  expect(save(el).disabled).toBe(true);
  await userEvent.click(service.shadowRoot!.querySelectorAll("[role=radio]")[1]!);
  await selectDepartmentTab(el, "tables");
  const pay = shownPanel(el).querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=tablePayFirst]",
  )!;
  expect(pay.disabled).toBe(true);
  expect(pay.checked).toBe(false);
  await selectDepartmentTab(el, "details");
  save(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]!.body).toMatchObject({
    zones: [{ id: "z2", orderStart: "counter", tablePayFirst: false }],
  });
  expect(service.error).toBe("Bar 4 has dishes waiting for payment.");
});

it.each([
  [false, "management.request_invalid", "Guests can order from their phones in this zone."],
  [true, "zone.table_payment_waiting", "Bill 47 has dishes waiting for payment."],
] as const)(
  "marks the table zone when changing Pay before sending from %s is refused",
  async (initial, code, message) => {
    const view = structuredClone(model);
    view.salePolicies.zones[1]!.orderStart = "table";
    view.salePolicies.zones[2]!.tablePayFirst = initial;
    view.phoneByDepartment = { d1: phoneDefaults };
    const { el, writes } = await mount(view, {
      code,
      params: initial
        ? { zoneIndex: 0, tableName: null, orderNumber: 47 }
        : { zoneIndex: 0, zoneId: "z3", field: "tablePayFirst", reason: "tableOrdering" },
    });
    const editor = document.createElement("input");
    el.phoneEditor = html`${editor}`;
    await el.updateComplete;
    phoneEdit(editor, { phone: { phoneOrders: true } });
    await selectDepartmentTab(el, "tables");
    const controls = [
      ...shownPanel(el).querySelectorAll<HTMLElementTagNameMap["wt-switch"]>(
        "wt-switch[name=tablePayFirst]",
      ),
    ];
    expect(controls.map((c) => c.label)).toEqual(["Bar", "Same"]);
    const input = controls[1]!.shadowRoot!.querySelector("input")!;
    expect(input.checked).toBe(initial);
    expect(input).toHaveAccessibleDescription("Dishes go to the kitchen once the bill is paid.");
    await userEvent.click(input);
    await selectDepartmentTab(el, "details");
    save(el).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]!.body).toMatchObject({ zones: [{ id: "z3", tablePayFirst: !initial }] });
    expect(el.tab).toBe("tables");
    const marked = strip(el)
      .items.filter((item) => item.marked)
      .map((item) => item.key);
    expect.soft(marked).toEqual(initial ? ["tables"] : []);
    expect(controls[0]!.hasAttribute("aria-invalid")).toBe(false);
    expect.soft(controls[1]!.getAttribute("aria-invalid")).toBe(initial ? "true" : null);
    await expect.poll(() => input.matches(":focus")).toBe(true);
    expect(input).toHaveAccessibleDescription(
      message + " Dishes go to the kitchen once the bill is paid.",
    );
    if (!initial) {
      const line = controls[1]!.nextElementSibling!;
      const label = controls[1]!.shadowRoot!.querySelector("label")!;
      expect(line.getBoundingClientRect().left).toBe(label.getBoundingClientRect().left);
      expect(getComputedStyle(line).color).toBe(
        getComputedStyle(line.closest("section")!.querySelector("h2 + .hint")!).color,
      );
      expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBeFalsy();
    }
    expect(shownPanel(el).textContent).toContain(message);
    phoneEdit(editor, { phone: { phoneOrders: false } });
    await userEvent.click(input);
    expect(el.hasUnsavedChanges).toBe(false);
    expect(shownPanel(el).textContent).not.toContain(message);
  },
);

function phoneEdit(editor: HTMLElement, detail: object) {
  editor.dispatchEvent(new CustomEvent("department-phone-change", { detail, bubbles: true }));
}

const choices = ["phonePayment", "orderDeviceIds"];
it.each([
  ...[...choices, "phoneOrders"].map((field) => ({ field, zoneIndex: undefined })),
  ...[...choices, "tableOrdering"].map((field) => ({ field, zoneIndex: 0 })),
])("returns a refused phone choice to the right control %j", async ({ zoneIndex, field }) => {
  const conflict = field !== "orderDeviceIds";
  const params = conflict
    ? { field: "tablePayFirst", reason: "tableOrdering", zoneId: "z3", zoneIndex }
    : { field, zoneIndex };
  const phoneByDepartment = { d1: { ...phoneDefaults, phonePayment: true } };
  const { el } = await mount(
    { ...structuredClone(model), phoneByDepartment },
    { code: "management.request_invalid", params },
  );
  const editor = document.createElement("div");
  el.phoneEditor = html`${editor}`;
  await el.updateComplete;
  const choose = (value: unknown) => {
    const edit = { [field]: value };
    phoneEdit(editor, zoneIndex === undefined ? { phone: edit } : { zones: { z3: edit } });
  };
  choose(!conflict ? ["hall"] : field === "tableOrdering" ? "on" : field === "phoneOrders");
  await el.updateComplete;
  save(el).click();
  await expect.poll(() => el.tab).toBe("phone");
  expect(strip(el).items.some((item) => item.marked)).toBe(!conflict);
  if (conflict) expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBeFalsy();
  expect(editor).toHaveProperty("phoneDraft.refusal", {
    ...(conflict ? { zoneConflict: true } : {}),
    field,
    zoneId: zoneIndex === undefined ? undefined : "z3",
    message: conflict
      ? "Same takes orders from phones and is paid before sending."
      : VENUE_SERVICE_STRINGS.en["venue.field_refused"],
  });
  choose(!conflict ? ["bar"] : field === "tableOrdering" ? "off" : field === "phonePayment");
  await el.updateComplete;
  expect(editor).toHaveProperty("phoneDraft.refusal", undefined);
});

it.each([true, false])(
  "saves phone choices only while the panel remains available (%s)",
  async (available) => {
    const phone = { ...phoneDefaults, approveEveryOrder: available };
    const phoneByDepartment = { d1: phone };
    const { el, writes } = await mount({ ...structuredClone(model), phoneByDepartment });
    expect(el.offeredTabs).not.toContain("phone");
    const editor = document.createElement("input");
    el.phoneEditor = html`${editor}`;
    await el.updateComplete;
    expect(el.offeredTabs.slice(0, 4)).toEqual(["details", "tables", "phone", "service"]);
    await change(el, "name", "Garden");
    await selectDepartmentTab(el, "phone");
    const limits = (approvalDishes: number, approvalCents: number) =>
      phoneEdit(editor, { phone: { approvalDishes, approvalCents } });
    expect(editor).toHaveProperty("phoneDraft", {
      phone,
      zones: [expect.objectContaining({ id: "z3", name: "Same", tablePayFirst: false })],
    });
    phoneEdit(editor, {
      phone: { phoneOrders: true },
      zones: { z3: { orderDeviceIds: ["hall"], approveEveryOrder: false } },
    });
    await el.updateComplete;
    expect(editor).toHaveProperty("phoneDraft", {
      phone: { ...phone, phoneOrders: true },
      zones: [expect.objectContaining({ id: "z3", orderDeviceIds: ["hall"] })],
    });
    for (const [dishes, cents] of [
      [0, 4205],
      [13, 0],
      [0, 0],
    ] as const) {
      limits(dishes, cents);
      await el.updateComplete;
      save(el).click();
      await el.updateComplete;
      expect(writes).toHaveLength(0);
      expect(save(el).disabled).toBe(true);
      const count = dishes || cents ? "1 field is" : "2 fields are";
      expect(await bottom(el)).toContain(count + " not valid.");
    }
    limits(13, 4205);
    await el.updateComplete;
    if (!available) {
      el.phoneEditor = null;
      await el.updateComplete;
      expect(el.tab).toBe("details");
      expect(editor.isConnected).toBe(false);
    }
    if (available)
      editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    else save(el).click();
    await expect.poll(() => writes.length).toBe(1);
    const body = writes[0]!.body;
    expect(body).toMatchObject({ name: "Garden" });
    if (available)
      expect(body).toMatchObject({
        phoneOrders: true,
        approvalDishes: 13,
        approvalCents: 4205,
        zones: [{ id: "z3", orderDeviceIds: ["hall"] }],
      });
    else {
      expect(body).not.toHaveProperty("phoneOrders");
      expect(body).not.toHaveProperty("zones");
    }
  },
);
