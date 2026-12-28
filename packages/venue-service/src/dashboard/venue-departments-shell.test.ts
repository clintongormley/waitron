import { selectDepartmentTab } from "../testing/department-edit-fixture.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { applyTokens, NavigationGuard, navigationGuardFor } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import type { VenueServiceApi, VenueServiceView } from "./client.js";
import "./venue-departments-shell.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

const initialUrl = location.href;
const hosts: HTMLElement[] = [];
const department = (id: string, active = true) => ({
  id,
  name: `Department ${id}`,
  tradingName: `Trading ${id}`,

  active,
});
function model(count = 2): VenueServiceView {
  return {
    departments: Array.from({ length: count }, (_, i) => department(`d${i + 1}`, true)),
    zones: ["z1", "z2"].map((id) => ({
      id,
      name: id,
      departmentId: "d1",
      departmentName: "Department d1",
      serviceMode: "prepay",
      active: true,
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
async function mount(path = "/venue-operations", view = model(), guarded = false) {
  history.replaceState(null, "", `${path}?dev=1&source=saved`);
  if (guarded) {
    const guard = new NavigationGuard(window, {
      isDirty: () => false,
      request: async (proceed) => {
        await proceed();
        return "proceeded";
      },
    });
    onTestFinished(() => guard.dispose());
  }
  const shell = document.createElement("venue-departments-shell");
  applyTokens(shell);
  shell.model = view;
  const reads = {
    loadDepartmentTransfers: vi.fn().mockResolvedValue({
      departmentId: "d1",
      receivingProfileId: null,
      destinationDepartmentIds: [],
      profiles: [],
    }),
    listDeviceProfiles: vi.fn().mockResolvedValue([]),
    openingHours: { watchOpeningHours: vi.fn(() => () => {}) },
  };
  shell.api = { ...reads, background: reads } as unknown as VenueServiceApi;
  hosts.push(shell);
  document.body.append(shell);
  await shell.updateComplete;
  return shell;
}
function emit(el: HTMLElement, name: string, detail: object) {
  el.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
}
it.each([0, 1, 2])("bare address always renders the list with %i departments", async (count) => {
  const shell = await mount(undefined, model(count));
  const list = shell.shadowRoot!.querySelector("departments-list");
  expect(list).not.toBeNull();
  expect(list!.model!.departments).toEqual(model(count).departments);
  expect(shell.shadowRoot!.querySelector("department-page")).toBeNull();
  expect(location.pathname).toBe("/venue-operations");
});
it("Open pushes the selected department page and keeps unrelated query values", async () => {
  const shell = await mount();
  const push = vi.spyOn(history, "pushState");
  emit(shell.shadowRoot!.querySelector("departments-list")!, "open-department", {
    departmentId: "d2",
  });
  await shell.updateComplete;
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).not.toBeNull();
  const page = shell.shadowRoot!.querySelector("department-page");
  expect(page).not.toBeNull();
  expect(page!.departmentId).toBe("d2");
  await page!.updateComplete;
  expect(page!.shadowRoot!.querySelector("wt-modal")).toBeNull();
  expect(page!.shadowRoot!.querySelector("h1")?.textContent).toBe("Department d2");
  const parent = page!.shadowRoot!.querySelector("nav a");
  expect(parent?.textContent).toBe("Departments");
  expect(parent?.getAttribute("href")).toBe("/venue-operations");
  expect(shell.shadowRoot!.querySelector("departments-list")).toBeNull();
  expect(location.pathname).toBe("/venue-operations/department/d2");
  expect(location.search).toBe("?dev=1&source=saved");
  expect(push).toHaveBeenCalledTimes(1);
});
it("a direct department address selects Settings without replacing history", async () => {
  const replace = vi.spyOn(history, "replaceState");
  const shell = await mount("/venue-operations/department/d1");
  expect(shell.shadowRoot!.querySelector("department-page")!.departmentId).toBe("d1");
  expect(replace).toHaveBeenCalledTimes(1);
});
it.each(["departments", "zones", "status", "missing", "menus", "kitchen"])(
  "old %s bookmarks replace to the list",
  async (view) => {
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const shell = await mount(`/venue-operations/view/${view}`);
    expect(shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
    expect(location.pathname).toBe("/venue-operations");
    expect(location.search).toBe("?dev=1&source=saved");
    expect(push).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledTimes(2);
  },
);
it.each(["en", "es"] as const)(
  "unknown department clears its address and explains itself in %s",
  async (locale) => {
    setLocale(locale);
    const shell = await mount("/venue-operations/department/gone");
    expect(shell.shadowRoot!.querySelector("department-page")).toBeNull();
    expect(
      shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        '[slot="row-refusal"] wt-banner',
      )?.message,
    ).toBe(
      locale === "en"
        ? "This department is no longer available."
        : VENUE_SERVICE_STRINGS.es["venue.department_link_unavailable"],
    );
    expect(shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
    expect(location.pathname).toBe("/venue-operations");
  },
);
it("accepted history changes return to the list and do not write another entry", async () => {
  const shell = await mount("/venue-operations/department/d1");
  expect(shell.shadowRoot!.querySelector("department-page")!.departmentId).toBe("d1");
  history.replaceState(null, "", "/venue-operations?dev=1&source=saved");
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await shell.updateComplete;
  expect(shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
  expect(shell.shadowRoot!.querySelector("department-page")).toBeNull();
  expect(push).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
});
it.each(["Back", "Close"] as const)("returns to the row link after %s", async (action) => {
  const shell = await mount(undefined, undefined, true);
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await list.updateComplete;
  const table = list.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  const row = table.shadowRoot!.querySelector<HTMLElement>(
    'tr[data-row-key="department:d1"] .row-activate',
  )!;
  row.click();
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).not.toBeNull();
  expect(location.pathname).toBe("/venue-operations/department/d1");
  if (action === "Back") history.back();
  else
    emit(shell.shadowRoot!.querySelector("department-page")!, "closed", {
      departmentId: "d1",
    });
  await expect.poll(() => table.shadowRoot!.activeElement).toBe(row);
  expect(location.pathname).toBe("/venue-operations");
});

it("Close from a department tab returns to the list entry", async () => {
  const shell = await mount(undefined, undefined, true);
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  emit(list, "open-department", { departmentId: "d1" });
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).not.toBeNull();
  const editor = shell.shadowRoot!.querySelector("department-page")!;
  await editor.updateComplete;
  const settings = editor.shadowRoot!.querySelector("department-settings")!;
  emit(settings, "department-tab-change", { tab: "service", replace: false });
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1/view/service");
  const accepted = new Promise<void>((resolve) =>
    window.addEventListener("wt-route-accepted", () => resolve(), { once: true }),
  );
  emit(editor, "closed", { departmentId: "d1" });
  await accepted;
  expect(location.pathname).toBe("/venue-operations");
  expect(navigationGuardFor(window)!.position.index).toBe(0);
});

it("Close and a live removal of the same editor return to the list once", async () => {
  history.replaceState(null, "", "/before-venue-operations");
  history.pushState(null, "", "/venue-operations");
  const shell = await mount(undefined, undefined, true);
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  emit(list, "open-department", { departmentId: "d1" });
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).not.toBeNull();
  const back = vi.spyOn(history, "back");
  emit(shell.shadowRoot!.querySelector("department-page")!, "closed", {
    departmentId: "d1",
  });
  const next = model();
  next.departments[0]!.active = false;
  shell.model = next;
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(
    shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '[slot="row-refusal"] wt-banner',
    )?.message,
  ).toContain("This department is no longer available.");
  expect(back).toHaveBeenCalledTimes(1);
});

function tableModel() {
  const view = model();
  view.zones[0]!.serviceMode = "table_tab";
  return view;
}
const openerPath = "/ways-to-order/way/tables/zone/z1";
const linkedDepartment = `/venue-operations/department/d1/view/tables?back=${encodeURIComponent(openerPath)}`;
const linkedPage = (shell: HTMLElement) => shell.shadowRoot!.querySelector("department-page");

async function openLinkedDepartment() {
  history.replaceState(null, "", "/before-the-window");
  history.pushState(null, "", openerPath);
  const shell = await mount(openerPath, tableModel(), true);
  await navigationGuardFor(window)!.write(linkedDepartment);
  await expect.poll(() => linkedPage(shell)?.departmentId).toBe("d1");
  return shell;
}

it("returns to the opening page after changing a linked department’s tab", async () => {
  const shell = await openLinkedDepartment();
  const editor = linkedPage(shell)!;
  await editor.updateComplete;
  const form = editor.shadowRoot!.querySelector("department-settings")!;
  await selectDepartmentTab(form, "details");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-editor]")!.click();
  await expect.poll(() => location.pathname).toBe(openerPath);
});

it.each([
  ["Save returns to the page that opened the department, once however often it is sent", "saved"],
  ["Cancel returns too", "closed"],
])("%s", async (_name, event) => {
  const shell = await openLinkedDepartment();
  const back = vi.spyOn(history, "back");
  const editor = linkedPage(shell)!;
  emit(editor, event, { departmentId: "d1" });
  emit(editor, event, { departmentId: "d1" });
  await expect.poll(() => location.pathname).toBe(openerPath);
  expect(navigationGuardFor(window)!.position.index).toBe(0);
  expect(back).toHaveBeenCalledTimes(1);
});

it.each([true, false])(
  "the opening page takes the editor's place when there is no page to go back to (guarded: %s)",
  async (guarded) => {
    const shell = await mount(linkedDepartment.split("?")[0], tableModel(), guarded);
    const address = `${linkedDepartment}&dev=1`;
    if (guarded) navigationGuardFor(window)!.rewrite(address);
    else history.replaceState(null, "", address);
    const push = vi.spyOn(history, "pushState");
    emit(linkedPage(shell)!, "closed", { departmentId: "d1" });
    await expect.poll(() => location.pathname).toBe(openerPath);
    expect(location.search).toBe("");
    expect(push).not.toHaveBeenCalled();
  },
);

it("a link with no way back still ends on Departments", async () => {
  const shell = await mount(linkedDepartment.split("?")[0], tableModel(), true);
  emit(linkedPage(shell)!, "closed", { departmentId: "d1" });
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(location.search).toBe("?dev=1&source=saved");
});

it.each<[string, (shell: Awaited<ReturnType<typeof mount>>) => void]>([
  [
    "a live update removes it",
    (shell) => {
      const next = model();
      next.departments = [];
      shell.model = next;
    },
  ],
  ["Save finds it deleted", (shell) => emit(linkedPage(shell)!, "gone", { departmentId: "d1" })],
])("a linked department ends on the list with the reason when %s", async (_, lose) => {
  const shell = await openLinkedDepartment();
  lose(shell);
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(new URLSearchParams(location.search).has("back")).toBe(false);
  await shell.updateComplete;
  expect(
    shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '[slot="row-refusal"] wt-banner',
    )?.message,
  ).toBe("This department is no longer available.");
});
