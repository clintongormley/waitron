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
  await expect.poll(() => shell.shadowRoot!.querySelector("department-edit-dialog")).not.toBeNull();
  const page = shell.shadowRoot!.querySelector("department-edit-dialog");
  expect(page).not.toBeNull();
  expect(page!.departmentId).toBe("d2");
  await page!.updateComplete;
  expect(page!.shadowRoot!.querySelector("wt-modal")!.heading).toBe(
    "Edit department: Department d2",
  );
  expect(shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
  expect(location.pathname).toBe("/venue-operations/department/d2");
  expect(location.search).toBe("?dev=1&source=saved");
  expect(push).toHaveBeenCalledTimes(1);
});
it("a direct department address selects Settings without replacing history", async () => {
  const replace = vi.spyOn(history, "replaceState");
  const shell = await mount("/venue-operations/department/d1");
  expect(shell.shadowRoot!.querySelector("department-edit-dialog")!.departmentId).toBe("d1");
  expect(replace).toHaveBeenCalledTimes(1);
});
it("a zone row opens its exact editor and a department row removes the zone path", async () => {
  const shell = await mount("/venue-operations/department/d1");
  const push = vi.spyOn(history, "pushState");
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  emit(list, "edit-zone", { zoneId: "z2" });
  await expect.poll(() => shell.shadowRoot!.querySelector("zone-edit-dialog")?.zoneId).toBe("z2");
  expect(location.pathname).toBe("/venue-operations/department/d1/view/zones/zone/z2");
  expect(push).toHaveBeenCalledTimes(1);
  emit(list, "open-department", { departmentId: "d1" });
  await expect
    .poll(() => shell.shadowRoot!.querySelector("department-edit-dialog")?.departmentId)
    .toBe("d1");
  expect(location.pathname).toBe("/venue-operations/department/d1");
  expect(push).toHaveBeenCalledTimes(2);
});
it("Settings' differing-zone link opens the exact protected zone editor", async () => {
  const shell = await mount("/venue-operations/department/d1");
  const editor = shell.shadowRoot!.querySelector("department-edit-dialog")!;
  await editor.updateComplete;
  const settings = editor.shadowRoot!.querySelector("department-settings")!;
  emit(settings, "zone-change", { zoneId: "z2" });
  await expect.poll(() => shell.shadowRoot!.querySelector("zone-edit-dialog")?.zoneId).toBe("z2");
  expect(location.pathname).toBe("/venue-operations/department/d1/view/zones/zone/z2");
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
  const shell = await mount("/venue-operations/department/d1/view/zones/zone/z2");
  expect(shell.shadowRoot!.querySelector("zone-edit-dialog")!.zoneId).toBe("z2");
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
it("a zone outside this department keeps the list visible without opening an unrelated zone", async () => {
  const shell = await mount("/venue-operations/department/d1/view/zones/zone/elsewhere");
  expect(shell.shadowRoot!.querySelector("zone-edit-dialog")).toBeNull();
  expect(shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
  expect(location.pathname).toBe("/venue-operations");
  expect(
    shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '[slot="row-refusal"] wt-banner',
    )?.message,
  ).toBe("This zone is no longer in this department.");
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
  await expect.poll(() => shell.shadowRoot!.querySelector("department-edit-dialog")).not.toBeNull();
  expect(location.pathname).toBe("/venue-operations/department/d1");
  if (action === "Back") history.back();
  else
    emit(shell.shadowRoot!.querySelector("department-edit-dialog")!, "closed", {
      departmentId: "d1",
    });
  await expect.poll(() => table.shadowRoot!.activeElement).toBe(row);
  expect(location.pathname).toBe("/venue-operations");
});

it("Close from a zone reached through a department tab returns to the list entry", async () => {
  const shell = await mount(undefined, undefined, true);
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  emit(list, "open-department", { departmentId: "d1" });
  await expect.poll(() => shell.shadowRoot!.querySelector("department-edit-dialog")).not.toBeNull();
  const editor = shell.shadowRoot!.querySelector("department-edit-dialog")!;
  await editor.updateComplete;
  const settings = editor.shadowRoot!.querySelector("department-settings")!;
  emit(settings, "department-tab-change", { tab: "service", replace: false });
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1/view/service");
  emit(settings, "zone-change", { zoneId: "z2" });
  await expect.poll(() => shell.shadowRoot!.querySelector("zone-edit-dialog")?.zoneId).toBe("z2");
  const accepted = new Promise<void>((resolve) =>
    window.addEventListener("wt-route-accepted", () => resolve(), { once: true }),
  );
  emit(shell.shadowRoot!.querySelector("zone-edit-dialog")!, "closed", { zoneId: "z2" });
  await accepted;
  expect(location.pathname).toBe("/venue-operations");
  expect(navigationGuardFor(window)!.position.index).toBe(0);
});

it("a zone address without a zone returns to the list quietly", async () => {
  const shell = await mount("/venue-operations/department/d1/view/zones");
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(
    shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '[slot="row-refusal"] wt-banner',
    ),
  ).toBeNull();
});

it("Close and a live removal of the same editor return to the list once", async () => {
  history.replaceState(null, "", "/before-venue-operations");
  history.pushState(null, "", "/venue-operations");
  const shell = await mount(undefined, undefined, true);
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  emit(list, "open-department", { departmentId: "d1" });
  await expect.poll(() => shell.shadowRoot!.querySelector("department-edit-dialog")).not.toBeNull();
  const back = vi.spyOn(history, "back");
  emit(shell.shadowRoot!.querySelector("department-edit-dialog")!, "closed", {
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

const zoneWindow = "/ways-to-order/way/tables/zone/z1";
const linkedZone = `/venue-operations/department/d1/view/zones/zone/z1?back=${encodeURIComponent(zoneWindow)}`;
const zoneEditor = (shell: HTMLElement) => shell.shadowRoot!.querySelector("zone-edit-dialog");

/** Opens the zone's editor as its link does, one step after the page that holds the link. */
async function openLinkedZone() {
  history.replaceState(null, "", "/before-the-window");
  history.pushState(null, "", zoneWindow);
  const shell = await mount(zoneWindow, undefined, true);
  await navigationGuardFor(window)!.write(linkedZone);
  await expect.poll(() => zoneEditor(shell)?.zoneId).toBe("z1");
  return shell;
}

it.each([
  ["Save returns to the page that opened the zone", "saved"],
  ["Cancel returns too", "closed"],
])("%s", async (_name, event) => {
  const shell = await openLinkedZone();
  emit(zoneEditor(shell)!, event, { zoneId: "z1" });
  await expect.poll(() => location.pathname).toBe(zoneWindow);
  expect(navigationGuardFor(window)!.position.index).toBe(0);
});

it("closing twice goes back once", async () => {
  const shell = await openLinkedZone();
  const back = vi.spyOn(history, "back");
  const editor = zoneEditor(shell)!;
  emit(editor, "saved", { zoneId: "z1" });
  emit(editor, "closed", { zoneId: "z1" });
  await expect.poll(() => location.pathname).toBe(zoneWindow);
  expect(back).toHaveBeenCalledTimes(1);
});

it.each([true, false])(
  "the zone's window takes the editor's place when there is no page to go back to (guarded: %s)",
  async (guarded) => {
    const shell = await mount(linkedZone.split("?")[0], undefined, guarded);
    const address = `${linkedZone}&dev=1`;
    if (guarded) navigationGuardFor(window)!.rewrite(address);
    else history.replaceState(null, "", address);
    const push = vi.spyOn(history, "pushState");
    emit(zoneEditor(shell)!, "closed", { zoneId: "z1" });
    await expect.poll(() => location.pathname).toBe(zoneWindow);
    expect(location.search).toBe("");
    expect(push).not.toHaveBeenCalled();
  },
);

it("after the linked zone is deleted, another editor closes to the list", async () => {
  const shell = await openLinkedZone();
  const next = model();
  next.zones = next.zones.filter(({ id }) => id !== "z1");
  shell.model = next;
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(new URLSearchParams(location.search).has("back")).toBe(false);
  expect(
    shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '[slot="row-refusal"] wt-banner',
    )?.message,
  ).toBe("This zone is no longer in this department.");
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  emit(list, "open-department", { departmentId: "d1" });
  const editor = () => shell.shadowRoot!.querySelector("department-edit-dialog");
  await expect.poll(editor).not.toBeNull();
  emit(editor()!.shadowRoot!.querySelector("department-settings")!, "department-tab-change", {
    tab: "service",
    replace: false,
  });
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1/view/service");
  emit(editor()!, "closed", { departmentId: "d1" });
  await expect.poll(editor).toBeNull();
  expect(location.pathname).toBe("/venue-operations");
});

it("a link with no way back still ends on Departments and zones", async () => {
  const shell = await mount(linkedZone.split("?")[0], undefined, true);
  emit(zoneEditor(shell)!, "closed", { zoneId: "z1" });
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(location.search).toBe("?dev=1&source=saved");
});

it("a linked zone found deleted on Save ends on the list with the reason", async () => {
  const shell = await openLinkedZone();
  emit(zoneEditor(shell)!, "gone", { zoneId: "z1" });
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(location.search).toBe("");
  await shell.updateComplete;
  expect(
    shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '[slot="row-refusal"] wt-banner',
    )?.message,
  ).toBe("This zone is no longer in this department.");
});
