import {
  departmentCancel,
  selectDepartmentTab,
  type ReceiptEditorStub,
} from "../testing/department-edit-fixture.js";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { html } from "lit";
import { applyTokens, NavigationGuard } from "@waitron/ui";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { VenueServiceApi } from "./client.js";
import { zonesModel } from "../testing/department-zones-fixture.js";
import "./venue-departments-shell.js";
const initial = location.href;
const shells: HTMLElementTagNameMap["venue-departments-shell"][] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const shell of shells.splice(0)) shell.remove();
  history.replaceState(null, "", initial);
  setLocale("en");
});
async function mount(
  path = "/venue-operations",
  request?: DashboardRequest,
  model = structuredClone(zonesModel),
) {
  setLocale("en");
  history.replaceState(null, "", `${path}?source=saved`);
  const shell = document.createElement("venue-departments-shell");
  applyTokens(shell);
  shell.model = model;
  shell.api = new VenueServiceApi(
    request ??
      ((async (path) =>
        path.includes("profiles")
          ? []
          : path.includes("transfers")
            ? { receivingProfileId: null, destinationDepartmentIds: [], profiles: [] }
            : { tables: [] }) as DashboardRequest),
  );
  shell.renderPanel = (_panel, subject) => html`<p data-test="receipt-panel">${subject?.id}</p>`;
  shells.push(shell);
  document.body.append(shell);
  await shell.updateComplete;
  return shell;
}
function emit(shell: HTMLElement, type: string, detail: object) {
  shell
    .shadowRoot!.querySelector("departments-list")!
    .dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}
it.each([
  "",
  "/department/d1",
  "/department/d1/view/zones/zone/z1",
  "/department/d1/view/receipt",
  "/department/gone",
])("the deep link %s shows the list only outside a department page", async (suffix) => {
  const shell = await mount(`/venue-operations${suffix}`);
  const list = shell.shadowRoot!.querySelector("departments-list");
  if (suffix === "/department/d1" || suffix.endsWith("receipt")) expect(list).toBeNull();
  else expect(list).not.toBeNull();
  expect(shell.shadowRoot!.querySelector("department-zones")).toBeNull();
  if (suffix.endsWith("receipt"))
    expect(
      (await departmentSettings(shell)).shadowRoot!.querySelector("[data-test=receipt-panel]")!
        .textContent,
    ).toBe("d1");
  else if (suffix.includes("/zone/"))
    expect(shell.shadowRoot!.querySelector("zone-edit-dialog")!.zoneId).toBe("z1");
  else if (suffix === "/department/d1")
    expect(shell.shadowRoot!.querySelector("department-edit-dialog")!.departmentId).toBe("d1");
  expect(location.search).toBe("?source=saved");
});
it("row actions open protected editors and receipt content while preserving the list", async () => {
  const shell = await mount();
  emit(shell, "open-department", { departmentId: "d2" });
  await expect
    .poll(() => shell.shadowRoot!.querySelector("department-edit-dialog")?.departmentId)
    .toBe("d2");
  history.replaceState(null, "", "/venue-operations?source=saved");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await shell.updateComplete;
  emit(shell, "edit-zone", { zoneId: "z1" });
  await expect.poll(() => shell.shadowRoot!.querySelector("zone-edit-dialog")?.zoneId).toBe("z1");
  expect(location.pathname).toBe("/venue-operations/department/d1/view/zones/zone/z1");
});
it("Add zone takes the row's department rather than the address", async () => {
  const shell = await mount();
  emit(shell, "add-zone", { departmentId: "d2" });
  await shell.updateComplete;
  expect(shell.shadowRoot!.querySelector("department-dialogs")!.dialog).toEqual({
    kind: "add-zone",
    departmentId: "d2",
  });
});
it("a deleted editor identity closes while its list remains visible", async () => {
  const shell = await mount("/venue-operations/department/d1/view/zones/zone/z1");
  shell.model = { ...shell.model, zones: shell.model.zones.filter((row) => row.id !== "z1") };
  await shell.updateComplete;
  await expect.poll(() => shell.shadowRoot!.querySelector("zone-edit-dialog")).toBeNull();
  expect(shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
});
it("a successful editor write followed by a failed refresh closes and reports only a load failure", async () => {
  const shell = await mount("/venue-operations/department/d1", (async (path) => {
    if (path === "/management-api/venue-service") throw { code: "server.internal" };
    return path.includes("profiles")
      ? []
      : { receivingProfileId: null, destinationDepartmentIds: [], profiles: [] };
  }) as DashboardRequest);
  const editor = shell.shadowRoot!.querySelector("department-edit-dialog")!;
  expect(editor, "the row editor is open").not.toBeNull();
  editor.dispatchEvent(
    new CustomEvent("saved", { detail: { departmentId: "d1" }, bubbles: true, composed: true }),
  );
  await expect.poll(() => shell.shadowRoot!.querySelector("department-edit-dialog")).toBeNull();
  await expect
    .poll(() => shell.shadowRoot!.querySelector('[role="alert"]')?.textContent?.trim())
    .toBe("The venue configuration could not be loaded.");
  expect(shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
});
it("a second completed write queues another refresh while the first read is pending", async () => {
  let reads = 0;
  let finish!: () => void;
  const shell = await mount(undefined, (async (path) => {
    if (path === "/management-api/zones") return [];
    if (path !== "/management-api/venue-service") return { tables: [] };
    reads++;
    if (reads === 1)
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    return structuredClone(zonesModel);
  }) as DashboardRequest);
  const dialogs = shell.shadowRoot!.querySelector("department-dialogs")!;
  dialogs.dispatchEvent(new Event("written"));
  await expect.poll(() => reads).toBe(1);
  dialogs.dispatchEvent(new Event("written"));
  finish();
  await expect.poll(() => reads).toBe(2);
  await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
});

function oneDepartment() {
  const model = structuredClone(zonesModel);
  model.departments = model.departments.map((row) =>
    row.id === "d1" ? row : { ...row, active: false },
  );
  return model;
}
async function departmentSettings(shell: HTMLElementTagNameMap["venue-departments-shell"]) {
  await expect.poll(() => shell.shadowRoot!.querySelector("department-edit-dialog")).not.toBeNull();
  const editor = shell.shadowRoot!.querySelector("department-edit-dialog")!;
  await editor.updateComplete;
  const form = editor.shadowRoot!.querySelector("department-settings")!;
  await form.updateComplete;
  return form;
}
function written(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname);
}
it("choosing the Service tab records /view/service and Back returns to Details", async () => {
  const shell = await mount("/venue-operations/department/d1");
  const form = await departmentSettings(shell);
  await selectDepartmentTab(form, "service");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1/view/service");
  expect(location.search).toBe("?source=saved");
  history.back();
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
  await expect.poll(() => form.tab).toBe("details");
  expect(form.isConnected).toBe(true);
});
it("choosing Details writes the canonical department address once", async () => {
  const shell = await mount("/venue-operations/department/d1/view/service");
  const form = await departmentSettings(shell);
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  await selectDepartmentTab(form, "details");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
  expect(written(push)).toEqual(["/venue-operations/department/d1"]);
  expect(replace).not.toHaveBeenCalled();
  expect(form.tab).toBe("details");
  expect(await departmentSettings(shell)).toBe(form);
});
it("a tab change whose address write does not land puts the form back on the address's tab", async () => {
  const shell = await mount("/venue-operations/department/d1");
  const form = await departmentSettings(shell);
  let answer!: (outcome: "kept") => void;
  const guard = new NavigationGuard(window, {
    isDirty: () => true,
    request: () => new Promise((resolve) => (answer = resolve)),
  });
  const elsewhere = guard.write("/products?source=saved");
  try {
    await selectDepartmentTab(form, "service");
    await expect.poll(() => form.tab).toBe("details");
    expect(location.pathname).toBe("/venue-operations/department/d1");
  } finally {
    answer("kept");
    await elsewhere;
    guard.dispose();
  }
});
it.each(["service", "tables"] as const)(
  "the department's %s address opens the matching tab",
  async (tab) => {
    const path = `/venue-operations/department/d1/view/${tab}`;
    const shell = await mount(path);
    const form = await departmentSettings(shell);
    expect(form.tab).toBe(tab);
    expect(location.pathname).toBe(path);
  },
);
it("choosing Tables records its address and keeps the tab open", async () => {
  const shell = await mount("/venue-operations/department/d1");
  const form = await departmentSettings(shell);
  await selectDepartmentTab(form, "tables");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1/view/tables");
  expect(form.tab).toBe("tables");
});

it("an address naming Transfers with one department opens Details and replaces the address", async () => {
  const replace = vi.spyOn(history, "replaceState");
  const push = vi.spyOn(history, "pushState");
  const shell = await mount(
    "/venue-operations/department/d1/view/transfers",
    undefined,
    oneDepartment(),
  );
  const form = await departmentSettings(shell);
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
  expect(form.tab).toBe("details");
  expect(written(replace)).toContain("/venue-operations/department/d1");
  expect(push).not.toHaveBeenCalled();
});
it.each(["unknown", "details"])(
  "an address naming the unrecognised view %s opens Details and replaces the address",
  async (view) => {
    const replace = vi.spyOn(history, "replaceState");
    const push = vi.spyOn(history, "pushState");
    const shell = await mount(`/venue-operations/department/d1/view/${view}`);
    const form = await departmentSettings(shell);
    await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
    expect(form.tab).toBe("details");
    expect(written(replace)).toContain("/venue-operations/department/d1");
    expect(push).not.toHaveBeenCalled();
  },
);
it("moving from Details to an unrecognised view replaces the address with Details", async () => {
  const shell = await mount("/venue-operations/department/d1");
  const form = await departmentSettings(shell);
  history.pushState(null, "", "/venue-operations/department/d1/view/missing?source=saved");
  const replace = vi.spyOn(history, "replaceState");
  const push = vi.spyOn(history, "pushState");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
  expect(form.tab).toBe("details");
  expect(written(replace)).toEqual(["/venue-operations/department/d1"]);
  expect(push).not.toHaveBeenCalled();
});
it("when Transfers stops being offered the address returns to Details by replacement", async () => {
  const shell = await mount("/venue-operations/department/d1/view/transfers");
  const form = await departmentSettings(shell);
  expect(form.tab).toBe("transfers");
  const replace = vi.spyOn(history, "replaceState");
  const push = vi.spyOn(history, "pushState");
  shell.model = oneDepartment();
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
  await shell.updateComplete;
  expect(form.tab).toBe("details");
  expect(written(replace)).toEqual(["/venue-operations/department/d1"]);
  expect(push).not.toHaveBeenCalled();
});
it("while the replacement for an unoffered tab is in flight, further updates write nothing more", async () => {
  const shell = await mount("/venue-operations/department/d1/view/transfers");
  const form = await departmentSettings(shell);
  expect(form.tab).toBe("transfers");
  let answer!: (outcome: "proceeded") => void;
  const guard = new NavigationGuard(window, {
    isDirty: () => true,
    request: (proceed) =>
      new Promise(
        (resolve) =>
          (answer = (outcome) => void Promise.resolve(proceed()).then(() => resolve(outcome))),
      ),
  });
  const write = vi.spyOn(guard, "write");
  try {
    shell.model = oneDepartment();
    await shell.updateComplete;
    await expect.poll(() => write.mock.calls.length).toBe(1);
    for (let i = 0; i < 3; i++) {
      shell.requestUpdate();
      await shell.updateComplete;
    }
    expect(write).toHaveBeenCalledTimes(1);
    answer("proceeded");
    await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
    await shell.updateComplete;
    expect(write).toHaveBeenCalledTimes(1);
  } finally {
    guard.dispose();
  }
});
it("closing from the Service tab returns focus to that row's menu", async () => {
  const shell = await mount();
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await list.updateComplete;
  const table = list.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  table.shadowRoot!.querySelector<HTMLElement>("[data-test=open-department-d1]")!.click();
  const form = await departmentSettings(shell);
  await selectDepartmentTab(form, "service");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1/view/service");
  departmentCancel(form).click();
  await expect.poll(() => shell.shadowRoot!.querySelector("department-edit-dialog")).toBeNull();
  const menu = table
    .shadowRoot!.querySelector("[data-test=open-department-d1]")!
    .closest("wt-row-actions")!;
  await expect
    .poll(() => menu.shadowRoot!.activeElement)
    .toBe(menu.shadowRoot!.querySelector("button"));
});
it("the list's tax-agency description button opens Details and focuses the description once it appears", async () => {
  const model = structuredClone(zonesModel);
  model.readiness.push({
    code: "department.operation_description_required",
    departmentId: "d2",
    departmentName: "Deli",
  } as (typeof model.readiness)[number]);
  const shell = await mount("/venue-operations", undefined, model);
  const editors = new Map<string, ReceiptEditorStub>();
  shell.renderPanel = (_panel, subject) => {
    let editor = editors.get(subject!.id);
    if (!editor) {
      editor = document.createElement("dashboard-department-receipt-editor") as ReceiptEditorStub;
      editor.departmentId = subject!.id;
      editors.set(subject!.id, editor);
    }
    return html`${editor}`;
  };
  shell.requestUpdate();
  await shell.updateComplete;
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await list.updateComplete;
  const table = list.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  await userEvent.click(
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=description-setup-d2]")!,
  );
  const form = await departmentSettings(shell);
  expect(shell.shadowRoot!.querySelector("department-edit-dialog")!.departmentId).toBe("d2");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d2");
  expect(form.tab).toBe("details");
  const field = () =>
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[slot=details] [name=operationDescription]",
    );
  expect(field()).toBeNull();
  editors.get("d2")!.offerDescription("");
  await expect.poll(() => field()?.shadowRoot?.querySelector("input")).toBeTruthy();
  const input = field()!.shadowRoot!.querySelector("input");
  await expect.poll(() => field()!.shadowRoot!.activeElement).toBe(input);
  expect(form.tab).toBe("details");
});
it("closing a dialog opened from the description link returns focus to that row's menu", async () => {
  const model = structuredClone(zonesModel);
  model.readiness.push({
    code: "department.operation_description_required",
    departmentId: "d2",
    departmentName: "Deli",
  } as (typeof model.readiness)[number]);
  const shell = await mount("/venue-operations", undefined, model);
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await list.updateComplete;
  const table = list.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  await userEvent.click(
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=description-setup-d2]")!,
  );
  const form = await departmentSettings(shell);
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d2");
  departmentCancel(form).click();
  await expect.poll(() => shell.shadowRoot!.querySelector("department-edit-dialog")).toBeNull();
  const menu = table
    .shadowRoot!.querySelector("[data-test=open-department-d2]")!
    .closest("wt-row-actions")!;
  await expect
    .poll(() => menu.shadowRoot!.activeElement)
    .toBe(menu.shadowRoot!.querySelector("button"));
});
it("/view/receipt opens the department dialog on its Receipts tab", async () => {
  const shell = await mount("/venue-operations/department/d1/view/receipt");
  const form = await departmentSettings(shell);
  expect(shell.shadowRoot!.querySelector("department-edit-dialog")!.departmentId).toBe("d1");
  expect(form.tab).toBe("receipt");
  expect(form.shadowRoot!.querySelector("[data-test=receipt-panel]")!.textContent).toBe("d1");
  const panels = (root: ShadowRoot): Element[] => [
    ...root.querySelectorAll("[data-test=receipt-panel]"),
    ...[...root.querySelectorAll("*")].flatMap((node) =>
      node.shadowRoot ? panels(node.shadowRoot) : [],
    ),
  ];
  expect(panels(shell.shadowRoot!)).toEqual([
    form.shadowRoot!.querySelector("[data-test=receipt-panel]"),
  ]);
  expect(location.pathname).toBe("/venue-operations/department/d1/view/receipt");
});
it("an editor losing its department returns to the list with the refusal", async () => {
  const shell = await mount("/venue-operations/department/d1/view/receipt");
  const editor = shell.shadowRoot!.querySelector("department-edit-dialog")!;
  editor.dispatchEvent(new CustomEvent("gone", { detail: { departmentId: "d1" } }));
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(shell.shadowRoot!.querySelector("department-edit-dialog")).toBeNull();
  const notice = shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    '[slot="row-refusal"] wt-banner[variant="floating-dismissible"][role="alert"]',
  );
  expect(notice?.message).toBe("This department is no longer available.");
});
it("navigationScopes is [] for another offered tab of the open department and undefined for another department, a zone or receipt", async () => {
  const at = (path: string) => new URL(path, location.origin);
  const list = await mount();
  expect(list.navigationScopes(at("/venue-operations/department/d1?source=saved"))).toBe(undefined);
  list.remove();
  const shell = await mount("/venue-operations/department/d1/view/service");
  shell.renderPanel = undefined;
  await shell.updateComplete;
  await departmentSettings(shell);
  for (const path of [
    "/department/d1",
    "/department/d1/view/service",
    "/department/d1/view/transfers",
  ])
    expect(shell.navigationScopes(at(`/venue-operations${path}?source=saved`)), path).toEqual([]);
  for (const path of [
    "/venue-operations/department/d2?source=saved",
    "/venue-operations/department/d1/view/zones/zone/z1?source=saved",
    "/venue-operations/department/d1/view/receipt?source=saved",
    "/venue-operations?source=saved",
    "/venue-operations/department/d1/view/service",
    "/venue-operations/department/d1/view/service?source=saved#x",
    "/products?source=saved",
    "/venue-operations/department/%E0%A4%A?source=saved",
    "/venue-operations/department/d1/department/d1?source=saved",
    "/venue-operations/department?source=saved",
    "/venue-operations/department/d1/view/service/zone/z1?source=saved",
    "/venue-operations/department/d1/view/zones?source=saved",
    "/other/venue-operations/department/d1?source=saved",
    "https://elsewhere.example/venue-operations/department/d1?source=saved",
  ])
    expect(shell.navigationScopes(at(path)), path).toBe(undefined);
  shell.remove();
  const single = await mount("/venue-operations/department/d1", undefined, oneDepartment());
  await departmentSettings(single);
  expect(
    single.navigationScopes(at("/venue-operations/department/d1/view/transfers?source=saved")),
  ).toBe(undefined);
});
it("navigationScopes is [] for receipt when the dialog offers it", async () => {
  const at = (path: string) => new URL(path, location.origin);
  const shell = await mount("/venue-operations/department/d1/view/service");
  shell.renderPanel = undefined;
  await shell.updateComplete;
  await departmentSettings(shell);
  const receipt = "/venue-operations/department/d1/view/receipt?source=saved";
  expect(shell.navigationScopes(at(receipt))).toBe(undefined);
  shell.renderPanel = (_panel, subject) => html`<p data-test="receipt-panel">${subject?.id}</p>`;
  await shell.updateComplete;
  expect(shell.navigationScopes(at(receipt))).toEqual([]);
  expect(
    shell.navigationScopes(at("/venue-operations/department/d2/view/receipt?source=saved")),
  ).toBe(undefined);
});

it("Details offers the department's active zones by name, with setup links and zone actions", async () => {
  const shell = await mount("/venue-operations/department/d1", undefined, {
    ...zonesModel,
    floorZones: [{ id: "z3", name: "Same", active: false }],
    readiness: [{ code: "zone.menu_unpublished", zoneId: "z1", zoneName: "Terrace" }],
  });
  const form = await departmentSettings(shell);
  const list = form.shadowRoot!.querySelector("[slot=details] departments-list");
  expect(list).not.toBeNull();
  const table = list!.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  const rows = [...table.shadowRoot!.querySelectorAll("tbody tr")];
  expect(rows.map((row) => row.getAttribute("data-row-key"))).toEqual(["zone:z2", "zone:z1"]);
  expect(rows[1]!.querySelector('a[href="/menus"]')).not.toBeNull();
  expect(rows[1]!.querySelector("[data-test=delete-zone-z1]")).not.toBeNull();
  await userEvent.click(rows[1]!.querySelector("a.row-activate")!);
  await expect.poll(() => shell.shadowRoot!.querySelector("zone-edit-dialog")?.zoneId).toBe("z1");
});

it("adding a zone from Details refreshes the zones and returns to Add without leaving Details", async () => {
  const shell = await mount(
    "/venue-operations/department/d1",
    (async (path) => {
      if (path.includes("profiles") || path === "/management-api/zones") return [];
      if (path === "/management-api/venue-service") return structuredClone(zonesModel);
      return { receivingProfileId: null, destinationDepartmentIds: [], profiles: [] };
    }) as DashboardRequest,
    { ...zonesModel, zones: zonesModel.zones.slice(1) },
  );
  const form = await departmentSettings(shell);
  const list = form.shadowRoot!.querySelector("departments-list")!;
  const add = list.shadowRoot!.querySelector<HTMLElement>("[data-test=add-zone-d1]")!;
  await userEvent.click(add);
  const dialogs = shell.shadowRoot!.querySelector("department-dialogs")!;
  expect(dialogs.dialog).toEqual({ kind: "add-zone", departmentId: "d1" });
  dialogs.dispatchEvent(new CustomEvent("saved", { detail: { zoneId: "z1" } }));
  await expect.poll(() => shell.model.zones.some((row) => row.id === "z1")).toBe(true);
  await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
  expect(location.pathname).toBe("/venue-operations/department/d1");
  expect(list.shadowRoot!.activeElement).toBe(add);
});

it("Details keeps Add zone without an empty table for a department with no zones", async () => {
  const shell = await mount("/venue-operations/department/d1", undefined, {
    ...zonesModel,
    zones: [],
  });
  const form = await departmentSettings(shell);
  const list = form.shadowRoot!.querySelector("departments-list")!;
  expect(list.shadowRoot!.querySelector("[data-test=add-zone-d1]")).not.toBeNull();
  expect(list.shadowRoot!.querySelector("wt-data-table")).toBeNull();
});
