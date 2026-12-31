import { html } from "lit";
import { collection } from "./collection.js";
import { zonesModel } from "../testing/department-zones-fixture.js";
import {
  departmentSave,
  departmentCancel,
  departmentActions,
} from "../testing/department-edit-fixture.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyTokens } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { VenueServiceApi, type VenueServiceView } from "./client.js";
import { departmentHoursModel } from "../testing/department-hours-fixture.js";
import "./venue-departments-shell.js";

const initialUrl = location.href;
const hosts: HTMLElement[] = [];
function view(): VenueServiceView {
  return {
    departments: [
      {
        id: "d1",
        name: "Restaurant",
        tradingName: "Casa",
        active: true,
      },
      { id: "d2", name: "Deli", tradingName: "Shop", active: false },
    ],
    zones: ["z1", "z2"].map((id) => ({
      id,
      name: id,
      active: true,
      departmentId: "d1",
      departmentName: "Restaurant",
      serviceMode: "prepay",
    })),
    floorZones: ["z1", "z2"].map((id) => ({ id, name: id, active: true })),
    salePolicies: { departments: [], zones: [] },
    readiness: [],

    needsClearingDepartmentIds: [],
    lateSendManagerDepartmentIds: [],
    warningMinutesByDepartment: {},
    estimatedMarginByDepartment: {},
  };
}
beforeEach(() => setLocale("en"));
afterEach(() => {
  hosts.splice(0).forEach((host) => host.remove());
  vi.restoreAllMocks();
  history.replaceState(null, "", initialUrl);
  setLocale("en");
});
async function mount(
  path = "/venue-operations",
  model = view(),
  write?: Promise<unknown>,
  read?: Promise<unknown>,
  renderPanel?: import("@waitron/dashboard-kit").DashboardPanelRenderer,
) {
  history.replaceState(null, "", path);
  const shell = document.createElement("venue-departments-shell");
  applyTokens(shell);
  let loaded = structuredClone(model);
  let readFailure: unknown;
  const request = vi.fn(async (url: string, method = "GET") => {
    if (method !== "GET") {
      await write;
      return url.endsWith("/settings") ? structuredClone(loaded) : { id: "new" };
    }
    if (url === "/management-api/venue-service") {
      await read;
      if (readFailure) throw readFailure;
      return loaded;
    }
    if (url === "/management-api/zones") return loaded.floorZones;
    if (url.endsWith("/profiles")) return [];
    if (url.endsWith("/delete-impact")) {
      const id = url.split("/").at(-2)!;
      return { target: { id, name: id }, refusals: [], ends: [], removes: [] };
    }
    return { departmentId: "d1", receivingProfileId: null, destinationDepartmentIds: [] };
  });
  shell.api = new VenueServiceApi(((...args: Parameters<DashboardRequest>) => {
    const [url, method] = args;
    if (url === "/management-api/venue-service/opening-hours" && method === "GET")
      return Promise.resolve(departmentHoursModel());
    return (request as DashboardRequest)(...args);
  }) as DashboardRequest);
  shell.renderPanel = renderPanel;
  shell.model = model;
  hosts.push(shell);
  document.body.append(shell);
  await shell.updateComplete;
  return {
    shell,
    request,
    loaded: (next: VenueServiceView) => {
      loaded = next;
    },
    failRead: (error: unknown) => {
      readFailure = error;
    },
  };
}
function emit(el: HTMLElement, name: string, detail: object = {}) {
  el.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
}
async function dialogs(shell: HTMLElementTagNameMap["venue-departments-shell"]) {
  await expect
    .poll(() => shell.shadowRoot!.querySelector("department-dialogs")?.dialog)
    .toBeDefined();
  const el = shell.shadowRoot!.querySelector("department-dialogs")!;
  await el.updateComplete;
  return el;
}
async function saveName(el: HTMLElementTagNameMap["department-dialogs"], name: string) {
  emit(el.shadowRoot!.querySelector("[name=name]")!, "wt-change", { value: name });
  await el.updateComplete;
  departmentSave(el).click();
}
async function listTable(shell: HTMLElement) {
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await list.updateComplete;
  const table = list.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  return { list, table };
}
async function departmentForm(shell: HTMLElementTagNameMap["venue-departments-shell"]) {
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).not.toBeNull();
  const editor = shell.shadowRoot!.querySelector("department-page")!;
  await editor.updateComplete;
  const form = editor.shadowRoot!.querySelector("department-settings")!;
  await form.updateComplete;
  return form;
}
async function saveDepartmentName(
  form: HTMLElementTagNameMap["department-settings"],
  name: string,
) {
  emit(form.shadowRoot!.querySelector("[name=name]")!, "wt-change", { value: name });
  await form.updateComplete;
  departmentSave(form).click();
}
function alert(shell: HTMLElementTagNameMap["venue-departments-shell"]) {
  return shell.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim() ?? "";
}
it.each([
  ["delete-department", { departmentId: "d1" }, "delete-department", "d1"],
  ["add-to-department", { zoneId: "z1" }, "add-to-department", "z1"],
  ["delete-zone", { zoneId: "z1" }, "delete-zone", "z1"],
] as const)("%s opens the dialog for its recorded row", async (event, detail, kind, id) => {
  const { shell } = await mount();
  emit(shell.shadowRoot!.querySelector("departments-list")!, event, detail);
  const el = await dialogs(shell);
  expect(el.dialog!.kind).toBe(kind);
  expect("row" in el.dialog! && el.dialog!.row.id).toBe(id);
});
async function zoneRows(shell: HTMLElementTagNameMap["venue-departments-shell"]) {
  const form = await departmentForm(shell);
  const list = form.shadowRoot!.querySelector("department-zone-rows")!;
  await list.updateComplete;
  return { form, list, root: list.shadowRoot! };
}
it("unknown action ids do not open a dialog or write", async () => {
  const { shell, request } = await mount();
  const push = vi.spyOn(history, "pushState");
  emit(shell.shadowRoot!.querySelector("departments-list")!, "open-department", {
    departmentId: "gone",
  });
  await shell.updateComplete;
  expect(shell.shadowRoot!.querySelector("department-dialogs")?.dialog).toBeUndefined();
  expect(request).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
});
it("Add saves once, closes, refreshes passively and opens the created department", async () => {
  const { shell, request, loaded } = await mount();
  const next = view();
  next.departments.push({
    id: "new",
    name: "Brunch",
    tradingName: "",
    active: true,
  });
  loaded(next);
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await list.updateComplete;
  list.shadowRoot!.querySelector<HTMLElement>("[data-test=add-department]")!.click();
  const el = await dialogs(shell);
  await saveName(el, " Brunch ");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/new");
  await expect
    .poll(
      () => shell.shadowRoot!.querySelector("department-page")?.shadowRoot?.activeElement?.tagName,
    )
    .toBe("H1");
  expect(el.dialog).toBeUndefined();
  expect(shell.model.departments.find((row) => row.id === "new")!.name).toBe("Brunch");
  expect(request.mock.calls.filter((call) => call[1] === "POST")).toHaveLength(1);
  expect(request).toHaveBeenCalledWith("/management-api/venue-service/departments", "POST", {
    name: "Brunch",
  });
  expect(request).toHaveBeenCalledWith("/management-api/venue-service", "GET", undefined, {
    passive: true,
  });
});
it("Cancel returns focus to the real Add button", async () => {
  const { shell } = await mount();
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await list.updateComplete;
  const opener = list.shadowRoot!.querySelector<HTMLElement>("[data-test=add-department]")!;
  opener.click();
  const el = await dialogs(shell);
  departmentCancel(el).click();
  await expect.poll(() => el.dialog).toBeUndefined();
  await expect.poll(() => list.shadowRoot!.activeElement).toBe(opener);
});
it("a successful write with failed refresh closes the dialog and reports a load failure", async () => {
  const { shell, failRead, request } = await mount();
  failRead(new Error("offline"));
  emit(shell.shadowRoot!.querySelector("departments-list")!, "add-department");
  const el = await dialogs(shell);
  await saveName(el, "Brunch");
  await expect.poll(() => alert(shell)).toBe("The venue configuration could not be loaded.");
  expect(el.dialog).toBeUndefined();
  expect(alert(shell)).not.toContain("saved");
  expect(shell.shadowRoot!.querySelector("[data-first-read-failed]")).not.toBeNull();
  expect(request.mock.calls.filter((call) => call[1] === "POST")).toHaveLength(1);
});

it("refresh completion retains a newer externally delivered model", async () => {
  const { shell } = await mount();
  let release!: (model: VenueServiceView) => void;
  const pending = new Promise<VenueServiceView>((resolve) => {
    release = resolve;
  });
  const read = vi.fn(() => pending);
  vi.spyOn(shell.api, "background", "get").mockReturnValue({
    load: read,
  } as unknown as VenueServiceApi);
  emit(shell.shadowRoot!.querySelector("department-dialogs")!, "written", { departmentId: "d1" });
  await expect.poll(() => read.mock.calls.length).toBe(1);
  const newer = view();
  newer.departments[0]!.name = "New live name";
  shell.model = newer;
  await shell.updateComplete;
  release(view());
  await shell.updateComplete;
  await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
  expect(shell.model.departments[0]!.name).toBe("New live name");
});

it.each([0, 2])("saves a new zone with the department with %i prior zones", async (count) => {
  const model = view();
  model.zones = model.zones.slice(0, count);
  model.floorZones = model.floorZones.slice(0, count);
  const { shell, loaded, request } = await mount("/venue-operations/department/d1", model);
  const next = structuredClone(model);
  next.zones.push({ ...view().zones[0]!, id: "new", name: "Garden", serviceMode: "table_tab" });
  next.floorZones.push({ id: "new", name: "Garden", active: true });
  loaded(next);
  const { form, root } = await zoneRows(shell);
  await userEvent.click(root.querySelector("[data-test=add-zone]")!);
  await userEvent.fill(
    [...root.querySelectorAll("wt-input")].at(-1)!.shadowRoot!.querySelector("input")!,
    "Garden",
  );
  await userEvent.click(
    [...root.querySelectorAll("wt-segmented-control")]
      .at(-1)!
      .shadowRoot!.querySelector("[role=radio]")!,
  );
  expect(location.pathname).toBe("/venue-operations/department/d1");
  const counter = count ? ["service"] : [];
  expect(form.offeredTabs).toEqual(["details", ...counter, "periods"]);
  departmentSave(form).click();
  await expect.poll(() => shell.model.zones.find((row) => row.id === "new")?.name).toBe("Garden");
  await expect
    .poll(() => form.offeredTabs)
    .toEqual(["details", "tables", ...counter, "periods", "floor-plans"]);
  expect(request.mock.calls.filter((call) => call[1] !== "GET")).toEqual([
    [
      "/management-api/venue-service/departments/d1/settings",
      "PUT",
      expect.objectContaining({
        zones: [{ name: "Garden", orderStart: "table", paidWhen: null, collectionNumber: null }],
      }),
    ],
  ]);
});
it.each(["cancel", "save"] as const)(
  "department Edit %s restores the originating row-menu trigger",
  async (ending) => {
    const { shell } = await mount();
    const { table } = await listTable(shell);
    const action = table.shadowRoot!.querySelector<HTMLElement>("[data-test=open-department-d1]")!;
    const menu = action.closest("wt-row-actions")!;
    await menu.updateComplete;
    const trigger = menu.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    await userEvent.click(page.elementLocator(trigger));
    const push = vi.spyOn(history, "pushState");
    await userEvent.click(page.elementLocator(action));
    const form = await departmentForm(shell);
    expect(location.pathname).toBe("/venue-operations/department/d1");
    expect(push).toHaveBeenCalledTimes(1);
    if (ending === "save") await saveDepartmentName(form, "New name");
    else departmentCancel(form).click();
    await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).toBeNull();
    await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
    await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
  },
);
it("cancelling a zone deletion restores focus to its bin without navigating", async () => {
  const { shell } = await mount("/venue-operations/department/d1");
  const { root } = await zoneRows(shell);
  const bin = root.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!;
  await userEvent.click(bin);
  const dialog = await dialogs(shell);
  expect(dialog.dialog?.kind).toBe("delete-zone");
  emit(dialog, "closed", {});
  await expect
    .poll(
      () =>
        bin.getRootNode() instanceof ShadowRoot && (bin.getRootNode() as ShadowRoot).activeElement,
    )
    .toBe(bin);
  expect(location.pathname).toBe("/venue-operations/department/d1");
});
it("a late refresh refusal does not hide a newer successfully delivered snapshot", async () => {
  const { shell } = await mount();
  let reject!: (error: Error) => void;
  const read = vi.fn(
    () =>
      new Promise<VenueServiceView>((_, no) => {
        reject = no;
      }),
  );
  vi.spyOn(shell.api, "background", "get").mockReturnValue({
    load: read,
  } as unknown as VenueServiceApi);
  emit(shell.shadowRoot!.querySelector("department-dialogs")!, "written", { departmentId: "d1" });
  await expect.poll(() => read.mock.calls.length).toBe(1);
  const newer = view();
  newer.departments[0]!.name = "New live name";
  shell.model = newer;
  await shell.updateComplete;
  reject(new Error("old load failed"));
  await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
  expect(alert(shell)).toBe("");
  expect(shell.model.departments[0]!.name).toBe("New live name");
});
it("a refresh finishing after browser navigation does not reopen the created department", async () => {
  const { shell } = await mount();
  let release!: (model: VenueServiceView) => void;
  const read = vi.fn(
    () =>
      new Promise<VenueServiceView>((yes) => {
        release = yes;
      }),
  );
  vi.spyOn(shell.api, "background", "get").mockReturnValue({
    load: read,
  } as unknown as VenueServiceApi);
  emit(shell.shadowRoot!.querySelector("departments-list")!, "add-department");
  await saveName(await dialogs(shell), "Brunch");
  await expect.poll(() => read.mock.calls.length).toBe(1);
  history.pushState(null, "", "/venue-operations/department/d1");
  dispatchEvent(new PopStateEvent("popstate"));
  await shell.updateComplete;
  const next = view();
  next.departments.push({
    id: "new",
    name: "Brunch",
    tradingName: "",
    active: true,
  });
  release(next);
  await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
  expect(location.pathname).toBe("/venue-operations/department/d1");
});

it("a delivered recovery snapshot clears an earlier load failure", async () => {
  const { shell, failRead } = await mount();
  failRead(new Error("offline"));
  emit(shell.shadowRoot!.querySelector("department-dialogs")!, "written", { departmentId: "d1" });
  await expect.poll(() => alert(shell)).toBe("The venue configuration could not be loaded.");
  shell.model = view();
  await shell.updateComplete;
  expect(alert(shell)).toBe("");
});

it("a removed department returns to Add without writing", async () => {
  const { shell, request } = await mount();
  (await listTable(shell)).table
    .shadowRoot!.querySelector<HTMLElement>("[data-test=open-department-d1]")!
    .click();
  const selector = "department-page";
  await expect.poll(() => shell.shadowRoot!.querySelector(selector)).not.toBeNull();
  const next = view();
  next.departments = next.departments.filter((row) => row.id !== "d1");
  shell.model = next;
  await expect.poll(() => shell.shadowRoot!.querySelector(selector)).toBeNull();
  const { list } = await listTable(shell);
  await expect
    .poll(() => list.shadowRoot!.activeElement)
    .toBe(list.shadowRoot!.querySelector("[data-test=add-department]"));
  expect(location.pathname).toBe("/venue-operations");
  expect(
    shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '[slot="row-refusal"] wt-banner',
    )?.message,
  ).toContain("This department is no longer available.");
  expect(request.mock.calls.filter(([, method]) => method !== "GET")).toEqual([]);
});
it("a saved department edit returns focus to the same row menu after refresh", async () => {
  const { shell, loaded, request } = await mount();
  const { table } = await listTable(shell);
  table.shadowRoot!.querySelector<HTMLElement>("[data-test=open-department-d1]")!.click();
  const form = await departmentForm(shell);
  expect(
    shell.shadowRoot!.querySelector("department-page")!.shadowRoot!.activeElement?.tagName,
  ).toBe("H1");
  const next = view();
  next.departments[0]!.name = "Brunch";
  loaded(next);
  await saveDepartmentName(form, "Brunch");
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  await expect
    .poll(() => request.mock.calls.some(([url]) => url === "/management-api/venue-service"))
    .toBe(true);
  await expect.poll(() => shell.model.departments[0]!.name).toBe("Brunch");
  await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
  await table.updateComplete;
  const menu = table
    .shadowRoot!.querySelector("[data-test=open-department-d1]")!
    .closest("wt-row-actions")!;
  expect(menu.getAttribute("label")).toBe("Brunch: Actions");
  await expect
    .poll(() => menu.shadowRoot!.activeElement)
    .toBe(menu.shadowRoot!.querySelector("button"));
});
it("a refresh drops a removed zone without applying its edits to the next row", async () => {
  const { shell } = await mount("/venue-operations/department/d1");
  const { root, form } = await zoneRows(shell);
  await userEvent.fill(root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!, "New");
  const next = view();
  next.zones.shift();
  next.floorZones.shift();
  shell.model = next;
  await expect
    .poll(() => [...root.querySelectorAll("wt-input")].map((input) => input.value))
    .toEqual(["z2"]);
  expect(form.hasUnsavedChanges).toBe(false);
});
it.each(["success", "failure"] as const)(
  "a retained newer dialog draft survives the successful write's %s refresh",
  async (outcome) => {
    let finish!: () => void;
    const write = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { shell, request, loaded, failRead } = await mount(
      "/venue-operations/department/d1",
      view(),
      write,
    );
    const el = await departmentForm(shell);
    await saveDepartmentName(el, "Submitted");
    await expect.poll(() => request.mock.calls.filter((call) => call[1] === "PUT").length).toBe(1);
    const box = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    await box.updateComplete;
    await userEvent.fill(page.elementLocator(box.shadowRoot!.querySelector("input")!), "Newer");
    const next = view();
    next.departments[0]!.name = "Submitted";
    loaded(next);
    if (outcome === "failure") failRead(new Error("offline"));
    finish();
    await expect
      .poll(
        () =>
          request.mock.calls.filter((call) => call[0] === "/management-api/venue-service").length,
      )
      .toBe(1);
    await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
    expect(shell.shadowRoot!.querySelector("department-page")?.departmentId).toBe("d1");
    expect(box.value).toBe("Newer");
    expect(box.isConnected).toBe(true);
    expect(location.pathname).toBe("/venue-operations/department/d1");
    expect(request).toHaveBeenCalledWith("/management-api/venue-service", "GET", undefined, {
      passive: true,
    });
    if (outcome === "success") {
      expect(shell.model.departments[0]!.name).toBe("Submitted");
      expect(alert(shell)).toBe("");
    } else {
      expect(alert(shell)).toBe("The venue configuration could not be loaded.");
      expect(departmentActions(el).error).toBe("");
    }
    expect(request.mock.calls.filter((call) => call[1] === "PUT")).toEqual([
      [
        "/management-api/venue-service/departments/d1/settings",
        "PUT",
        {
          name: "Submitted",
          tradingName: "Casa",
          paidWhen: "prepay",
          collectionNumber: "none",
        },
      ],
    ]);
  },
);

it("a department saving a zone cannot write again while its successful write is refreshing", async () => {
  let finishWrite!: () => void, finishRead!: () => void;
  const write = new Promise<void>((resolve) => {
    finishWrite = resolve;
  });
  const read = new Promise<void>((resolve) => {
    finishRead = resolve;
  });
  const model = view();
  model.salePolicies.zones = [zonesModel.salePolicies.zones[0]!];
  const { shell, request, loaded } = await mount(
    "/venue-operations/department/d1",
    model,
    write,
    read,
  );
  const { form: el, root } = await zoneRows(shell);
  const zone = root.querySelector("wt-input")!;
  await userEvent.fill(zone.shadowRoot!.querySelector("input")!, "Garden");
  await saveDepartmentName(el, "Submitted");
  await expect.poll(() => request.mock.calls.filter((call) => call[1] === "PUT").length).toBe(1);
  expect(zone.disabled).toBe(true);
  const next = structuredClone(model);
  next.departments[0]!.name = "Submitted";
  next.zones[0]!.name = "Garden";
  loaded(next);
  const box = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
  await box.updateComplete;
  await userEvent.fill(page.elementLocator(box.shadowRoot!.querySelector("input")!), "Newer");
  finishWrite();
  await expect.poll(() => shell.getAttribute("aria-busy")).toBe("true");
  const save = departmentSave(el);
  await expect.poll(() => save.disabled).toBe(true);
  expect(save.variant).toBe("secondary");
  await save.updateComplete;
  expect(save.shadowRoot!.querySelector("button")!.disabled).toBe(true);
  save.click();
  await el.updateComplete;
  expect(request.mock.calls.filter((call) => call[1] === "PUT")).toHaveLength(1);
  expect(zone.disabled).toBe(true);
  expect(zone.value).toBe("Garden");
  expect(request).toHaveBeenCalledWith(
    "/management-api/venue-service/departments/d1/settings",
    "PUT",
    {
      name: "Submitted",
      tradingName: "Casa",
      paidWhen: "prepay",
      collectionNumber: "none",
      zones: [
        { id: "z1", name: "Garden", orderStart: "counter", paidWhen: null, collectionNumber: null },
      ],
    },
  );
  finishRead();
  await expect.poll(() => save.disabled).toBe(false);
  expect(save.variant).toBe("primary");
  expect(zone.disabled).toBe(false);
  expect(zone.isConnected).toBe(true);
  expect(box.value).toBe("Newer");
  next.departments[0]!.name = "Newer";
  loaded(next);
  save.click();
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).toBeNull();
  await expect.poll(() => shell.model.departments[0]!.name).toBe("Newer");
  expect(request.mock.calls.filter((call) => call[1] === "PUT")).toHaveLength(2);
});

it("returns to Add zone after deletion and preserves other edits", async () => {
  const { shell, loaded } = await mount("/venue-operations/department/d1");
  const { list, root, form } = await zoneRows(shell);
  await userEvent.fill(
    root.querySelectorAll("wt-input")[1]!.shadowRoot!.querySelector("input")!,
    "Zoo",
  );
  await userEvent.click(root.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!);
  const dialog = await dialogs(shell);
  expect(dialog.dialog?.kind).toBe("delete-zone");
  const next = view();
  next.zones.shift();
  next.floorZones.shift();
  loaded(next);
  emit(dialog, "saved", { zoneId: "z1" });
  await expect.poll(() => shell.model.zones.length).toBe(1);
  await expect
    .poll(() => list.shadowRoot!.activeElement)
    .toBe(root.querySelector("[data-test=add-zone]"));
  expect(root.querySelector("wt-input")!.value).toBe("Zoo");
  expect(form.hasUnsavedChanges).toBe(true);
});
it("places focus on the department heading after Try again succeeds", async () => {
  const { shell } = await mount("/venue-operations/department/d1");
  shell.retry = async () => {
    shell.readFailure = null;
  };
  shell.readFailure = { error: new Error("offline") };
  await shell.updateComplete;
  const button = shell.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => shell.readFailure).toBeNull();
  const root = shell.shadowRoot!.querySelector("department-page")!.shadowRoot!;
  await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
});

const bookingUrl = "/venue-operations/department/d1/view/online-booking";
const bookingPanel = (key: string, department: { id: string }) =>
  key === "department-online-booking"
    ? html`<section .renderFooter=${() => "Booking actions"}>${department.id}</section>`
    : null;

it("opens the linked table department’s booking panel with its own footer", async () => {
  const model = view();
  model.zones[0]!.serviceMode = "table_tab";
  const { shell } = await mount(bookingUrl, model, undefined, undefined, bookingPanel);
  const form = await departmentForm(shell);
  expect(form.tab).toBe("online-booking");
  expect(form.shadowRoot!.querySelector('[slot="online-booking"]')?.textContent?.trim()).toBe("d1");
  expect(form.renderFooter()).toBe("Booking actions");
  expect(location.pathname).toBe(bookingUrl);
});

it.each(["no panel", "no tables"])("closes a booking link with %s", async (missing) => {
  const model = view();
  if (missing === "no panel") model.zones[0]!.serviceMode = "table_tab";
  const { shell } = await mount(
    bookingUrl,
    model,
    undefined,
    undefined,
    missing === "no panel" ? undefined : bookingPanel,
  );
  const form = await departmentForm(shell);
  expect(form.offeredTabs).not.toContain("online-booking");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
});

it("opens Online collection after Counter service for the department in the link", async ({
  onTestFinished,
}) => {
  collection.available = true;
  onTestFinished(() => {
    collection.available = false;
  });
  const url = "/venue-operations/department/d1/view/collection";
  const { shell, request } = await mount(url);
  const form = await departmentForm(shell);
  expect(form.tab).toBe("collection");
  expect(form.offeredTabs).toEqual(["details", "service", "collection", "periods"]);
  expect(location.pathname).toBe(url);
  const panel = form.shadowRoot!.querySelector<
    HTMLElement & { provider: import("@waitron/dashboard-kit").CollectionProvider }
  >("dashboard-collection-dialog")!;
  expect(panel.checkVisibility()).toBe(true);
  await panel.provider.read();
  expect(request).toHaveBeenCalledWith(
    "/management-api/venue-service/collection?departmentId=d1",
    "GET",
    undefined,
    { passive: true },
  );
  expect(form.saveButton).toBeFalsy();
});

it("keeps the collection link closed without an active local counter", async ({
  onTestFinished,
}) => {
  collection.available = true;
  onTestFinished(() => {
    collection.available = false;
  });
  const model = view();
  model.zones[0]!.active = false;
  model.zones[1]!.departmentId = "d2";
  const { shell } = await mount("/venue-operations/department/d1/view/collection", model);
  const form = await departmentForm(shell);
  expect(form.offeredTabs).not.toContain("collection");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
});

it("warns before saving table service only for the counter taking online orders", async ({
  onTestFinished,
}) => {
  collection.available = true;
  onTestFinished(() => {
    collection.available = false;
  });
  const model = view();
  model.collectionZoneIds = ["z1"];
  model.salePolicies.zones = model.zones.map(({ id }) => ({
    ...zonesModel.salePolicies.zones[0]!,
    zoneId: id,
    orderStart: "counter",
  }));
  const { shell } = await mount("/venue-operations/department/d1", model);
  const { root, list } = await zoneRows(shell);
  const controls = root.querySelectorAll("wt-segmented-control");
  const warning = "Online collection stops while this zone uses table service.";
  emit(controls[1]!, "wt-change", { value: "table" });
  await list.updateComplete;
  expect(root.textContent).not.toContain(warning);
  emit(controls[0]!, "wt-change", { value: "table" });
  await expect.poll(() => root.querySelector("wt-banner")?.textContent ?? "").toContain(warning);
  emit(controls[0]!, "wt-change", { value: "counter" });
  await list.updateComplete;
  expect(root.textContent).not.toContain(warning);
});
