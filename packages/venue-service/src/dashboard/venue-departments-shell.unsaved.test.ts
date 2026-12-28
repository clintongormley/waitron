import { casaMarina } from "./floor-plans-fixture.js";
import { selectDepartmentTab } from "../testing/department-edit-fixture.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import {
  applyTokens,
  captureAppLinks,
  LeaveController,
  UrlStateController,
  navigationGuardFor,
} from "@waitron/ui";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { isDashboardPath } from "@waitron/shared";
import { VenueServiceApi, type VenueServiceView } from "./client.js";
import { departmentHoursModel } from "../testing/department-hours-fixture.js";
import "./venue-departments-shell.js";

const initialUrl = location.href;
const model: VenueServiceView = {
  departments: [
    {
      id: "d1",
      name: "Restaurant",
      tradingName: "Casa",
      active: true,
    },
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
class App extends LitElement {
  model = model;
  readonly leave = new LeaveController(this);
  readonly url = new UrlStateController(this, () => {}, {
    basePath: "",
    primary: "dashboard",
    children: {},
    leave: {
      isDirty: () => this.leave.coordinator.isDirty(),
      request: (proceed, signal, destination) =>
        this.leave.coordinator.request({
          scopes:
            this.shadowRoot
              ?.querySelector("venue-departments-shell")
              ?.navigationScopes(new URL(destination, location.href)) ?? "all",
          reason: "navigation",
          proceed,
          signal,
        }),
    },
  });
  readonly api = new VenueServiceApi(
    vi.fn(async (path: string) =>
      path.endsWith("/floor-plan-sets")
        ? casaMarina()
        : path.endsWith("/period-choices")
          ? { departments: [] }
          : path.endsWith("/profiles") || path.endsWith("/painted-in")
            ? []
            : path.endsWith("/opening-hours")
              ? {
                  ...departmentHoursModel(),
                  departments: departmentHoursModel().departments.map((d) => ({
                    ...d,
                    periods: [
                      {
                        id: "p1",
                        name: "Lunch",
                        colour: "blue",
                        menuId: "lunch",
                        staffMenuIds: [],
                      },
                    ],
                  })),
                  menus: [{ id: "lunch", name: "Lunch", active: true, includes: [] }],
                }
              : { departmentId: "d1", receivingProfileId: null, destinationDepartmentIds: [] },
    ) as DashboardRequest,
  );
  private releaseLinks?: () => void;
  override connectedCallback() {
    super.connectedCallback();
    this.releaseLinks = captureAppLinks(this, isDashboardPath);
  }
  override disconnectedCallback() {
    super.disconnectedCallback();
    this.releaseLinks?.();
    this.releaseLinks = undefined;
  }
  override render() {
    return html`<venue-departments-shell
        .model=${this.model}
        .api=${this.api}
      ></venue-departments-shell
      >${this.leave.render({ heading: "Unsaved changes", message: "Discard unsaved changes?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("a10-shell-leave-app", App);
let app: App;
afterEach(() => {
  app?.remove();
  vi.restoreAllMocks();
  history.replaceState(null, "", initialUrl);
  setLocale("en");
});
async function mount(path = "/venue-operations/department/d1", view = model) {
  setLocale("en");
  history.replaceState(null, "", path);
  app = document.createElement("a10-shell-leave-app") as App;
  app.model = view;
  applyTokens(app);
  document.body.append(app);
  await app.updateComplete;
  const shell = app.shadowRoot!.querySelector("venue-departments-shell")!;
  await shell.updateComplete;
  const page = shell.shadowRoot!.querySelector("department-page");
  await page?.updateComplete;
  const settings = page?.shadowRoot!.querySelector("department-settings");
  await settings?.updateComplete;
  return { shell, page: page!, settings: settings! };
}
async function edit(settings: HTMLElementTagNameMap["department-settings"]) {
  settings
    .shadowRoot!.querySelector("[name=name]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Draft" }, bubbles: true, composed: true }),
    );
  await settings.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(true);
}
async function choose(value: "keep" | "discard") {
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${value}]`)!.click();
  await expect.poll(() => question.open).toBe(false);
}
it("the real differing-zone link keeps the edited department until Discard accepts the zone URL", async () => {
  const { shell, page: editor, settings } = await mount();
  const next = structuredClone(model);
  next.salePolicies.zones = [
    {
      zoneId: "z1",
      orderStart: "table",
      paidWhen: "ticket_then_pay",
      collectionNumber: null,
      effective: {
        orderStart: "table",
        paidWhen: "ticket_then_pay",
        collectionNumber: "none",
        printTradingName: false,
      },
    },
  ];
  app.model = next;
  shell.model = next;
  await shell.updateComplete;
  await editor.updateComplete;
  await settings.updateComplete;
  await edit(settings);
  settings.tab = "service";
  await settings.updateComplete;
  const link = settings.shadowRoot!.querySelector<HTMLAnchorElement>(
    "[data-test=zones-that-differ] a",
  )!;
  await userEvent.click(page.elementLocator(link));
  await choose("keep");
  expect(location.pathname).toBe("/venue-operations/department/d1");
  expect(
    (settings.shadowRoot!.querySelector("[name=name]")! as HTMLElementTagNameMap["wt-input"]).value,
  ).toBe("Draft");
  expect(shell.shadowRoot!.querySelector("department-page")).toBe(editor);
  await userEvent.click(page.elementLocator(link));
  await choose("discard");
  await expect.poll(() => shell.shadowRoot!.querySelector("zone-edit-dialog")?.zoneId).toBe("z1");
  expect(location.pathname).toBe("/venue-operations/department/d1/view/zones/zone/z1");
  expect(app.leave.coordinator.isDirty()).toBe(false);
});
it("browser Back restores the edited page while Keep is chosen, then Discard returns to the list", async () => {
  const { shell, settings } = await mount("/venue-operations");
  await navigationGuardFor(window)!.write("/venue-operations/department/d1");
  await shell.updateComplete;
  const page = shell.shadowRoot!.querySelector("department-page")!;
  await page.updateComplete;
  const current = page.shadowRoot!.querySelector("department-settings")!;
  await current.updateComplete;
  await edit(current);
  const push = vi.spyOn(history, "pushState");
  history.back();
  await choose("keep");
  expect(location.pathname).toBe("/venue-operations/department/d1");
  expect(shell.shadowRoot!.querySelector("department-page")).toBe(page);
  expect(app.leave.coordinator.isDirty()).toBe(true);
  expect(push).not.toHaveBeenCalled();
  history.back();
  await choose("discard");
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(push).not.toHaveBeenCalled();
  expect(settings).toBeUndefined();
});
it("an accepted external department route recreates the form and its baseline", async () => {
  const { shell, settings } = await mount();
  await edit(settings);
  const pending = navigationGuardFor(window)!.write("/venue-operations/department/gone");
  await choose("keep");
  await pending;
  expect(shell.shadowRoot!.querySelector("department-page")).not.toBeNull();
  const accepted = navigationGuardFor(window)!.write("/venue-operations/department/gone");
  await choose("discard");
  await accepted;
  await shell.updateComplete;
  expect(shell.shadowRoot!.querySelector("department-page")).toBeNull();
  expect(
    shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '[slot="row-refusal"] wt-banner',
    )?.message,
  ).toContain("This department is no longer available.");
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("leaving a dirty zone editor for another page waits for the draft decision before navigation", async () => {
  const { shell } = await mount("/venue-operations/department/d1/view/zones/zone/z1");
  const zone = shell.shadowRoot!.querySelector("zone-edit-dialog")!;
  await zone.updateComplete;
  const fields = zone.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
  const draft = {
    orderStart: "counter" as const,
    paidWhen: null,
    collectionNumber: null,
  };
  fields.dispatchEvent(
    new CustomEvent("service-settings-change", {
      detail: { value: draft },
      bubbles: true,
      composed: true,
    }),
  );
  await zone.updateComplete;
  const away = "/opening-hours/view/season/season/autumn/department/d1/zone/z1";
  const kept = navigationGuardFor(window)!.write(away);
  await choose("keep");
  await kept;
  expect(location.pathname).toBe("/venue-operations/department/d1/view/zones/zone/z1");
  expect(fields.value).toMatchObject(draft);
  expect(app.leave.coordinator.isDirty()).toBe(true);
  void navigationGuardFor(window)!.write(away);
  await choose("discard");
  await expect.poll(() => location.pathname).toBe(away);
  expect(fields.value).toMatchObject({
    orderStart: "table",
    paidWhen: null,
    collectionNumber: null,
  });
  expect(app.leave.coordinator.isDirty()).toBe(false);
});
it.each(["department", "zone"] as const)(
  "a dirty %s editor closes without writing when its live identity disappears",
  async (kind) => {
    const { shell } = await mount(
      kind === "zone"
        ? "/venue-operations/department/d1/view/zones/zone/z1"
        : "/venue-operations/department/d1",
    );
    const request = vi.spyOn(shell.api, "saveDepartmentSettings");
    const zoneWrite = vi.spyOn(shell.api, "saveZoneSettings");
    const selector = kind === "department" ? "department-page" : "zone-edit-dialog";
    const editor = shell.shadowRoot!.querySelector(selector)!;
    await editor.updateComplete;
    const form =
      kind === "department"
        ? (editor as HTMLElementTagNameMap["department-page"]).shadowRoot!.querySelector(
            "department-settings",
          )!
        : editor;
    await form.updateComplete;
    const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    await field.updateComplete;
    await userEvent.fill(
      page.elementLocator(field.shadowRoot!.querySelector("input")!),
      "Retained name",
    );
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    const next = structuredClone(model);
    next.departments = [];
    shell.model = next;
    await expect.poll(() => shell.shadowRoot!.querySelector(selector)).toBeNull();
    expect(field.isConnected).toBe(false);
    expect(app.leave.coordinator.isDirty()).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(zoneWrite).not.toHaveBeenCalled();
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
  },
);
it("Departments link keeps the department edit, then Discard returns focus to its row menu", async () => {
  const { shell } = await mount("/venue-operations");
  const request = vi.fn<(path: string, method?: string) => Promise<unknown>>(async () => ({
    id: "unexpected-write",
  }));
  shell.api = new VenueServiceApi(request as DashboardRequest);
  await shell.updateComplete;
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await list.updateComplete;
  const table = list.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  table.shadowRoot!.querySelector<HTMLElement>("[data-test=open-department-d1]")!.click();
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).not.toBeNull();
  const editor = shell.shadowRoot!.querySelector("department-page")!;
  await editor.updateComplete;
  const form = editor.shadowRoot!.querySelector("department-settings")!;
  await form.updateComplete;
  const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  await userEvent.fill(page.elementLocator(input), "Retained rename");
  editor.shadowRoot!.querySelector("a")!.click();
  await choose("keep");
  expect(input.value).toBe("Retained rename");
  expect(app.leave.coordinator.isDirty()).toBe(true);
  await userEvent.click(page.elementLocator(input));
  editor.shadowRoot!.querySelector("a")!.click();
  await choose("discard");
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).toBeNull();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  const menu = table
    .shadowRoot!.querySelector("[data-test=open-department-d1]")!
    .closest("wt-row-actions")!;
  await expect
    .poll(() => menu.shadowRoot!.activeElement)
    .toBe(menu.shadowRoot!.querySelector("button"));
  expect(request.mock.calls.filter(([, method]) => method && method !== "GET")).toEqual([]);
});

it("keeping a requested zone switch retains the department editor's originating menu", async () => {
  const { shell } = await mount("/venue-operations");
  const next = structuredClone(model);
  next.salePolicies.zones = [
    {
      zoneId: "z1",
      orderStart: "table",
      paidWhen: "ticket_then_pay",
      collectionNumber: null,
      effective: {
        orderStart: "table",
        paidWhen: "ticket_then_pay",
        collectionNumber: "none",
        printTradingName: false,
      },
    },
  ];
  app.model = next;
  shell.model = next;
  await shell.updateComplete;
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await list.updateComplete;
  const table = list.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  const action = table.shadowRoot!.querySelector<HTMLElement>("[data-test=open-department-d1]")!;
  const menu = action.closest("wt-row-actions")!;
  await menu.updateComplete;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  action.click();
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).not.toBeNull();
  const editor = shell.shadowRoot!.querySelector("department-page")!;
  await editor.updateComplete;
  const form = editor.shadowRoot!.querySelector("department-settings")!;
  await form.updateComplete;
  await edit(form);
  form.tab = "service";
  await form.updateComplete;
  const link = form.shadowRoot!.querySelector<HTMLAnchorElement>(
    "[data-test=zones-that-differ] a",
  )!;
  await userEvent.click(page.elementLocator(link));
  await choose("keep");
  expect(location.pathname).toBe("/venue-operations/department/d1");
  editor.shadowRoot!.querySelector("a")!.click();
  await choose("discard");
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).toBeNull();
  await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
});

const opener = "/ways-to-order/way/tables/zone/z1";
/** Opens a zone's editor as a link from `opener` does, and leaves a name typed but not saved. */
async function editLinkedZone() {
  const { shell } = await mount(opener);
  await navigationGuardFor(window)!.write(
    `/venue-operations/department/d1/view/zones/zone/z1?back=${encodeURIComponent(opener)}`,
  );
  await expect.poll(() => shell.shadowRoot!.querySelector("zone-edit-dialog")).not.toBeNull();
  const editor = shell.shadowRoot!.querySelector("zone-edit-dialog")!;
  await editor.updateComplete;
  const field = editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  await userEvent.fill(page.elementLocator(input), "Draft name");
  expect(app.leave.coordinator.isDirty()).toBe(true);
  return { editor, input };
}

it("a zone opened by a link asks on Escape before losing edits, and returns once they are discarded", async () => {
  const { input } = await editLinkedZone();
  await userEvent.keyboard("{Escape}");
  await choose("keep");
  expect(location.pathname).toBe("/venue-operations/department/d1/view/zones/zone/z1");
  expect(input.value).toBe("Draft name");
  await userEvent.click(page.elementLocator(input));
  await userEvent.keyboard("{Escape}");
  await choose("discard");
  await expect.poll(() => location.pathname).toBe(opener);
  expect(navigationGuardFor(window)!.position.index).toBe(0);
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("Cancel in a zone opened by a link drops its edits and returns without asking", async () => {
  const { editor } = await editLinkedZone();
  await userEvent.click(
    page.elementLocator(editor.shadowRoot!.querySelector("wt-button[slot=cancel]")!),
  );
  await expect.poll(() => location.pathname).toBe(opener);
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("keeps an unfinished period across tabs and asks before leaving the department", async () => {
  const tab = "/venue-operations/department/d1/view/periods";
  const { page: editor, settings } = await mount(tab);
  expect(settings.tab).toBe("periods");
  const list = settings.shadowRoot!.querySelector("periods-list")!;
  const add = () =>
    list.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=add-period]");
  await expect.poll(() => add()?.disabled).toBe(false);
  add()!.click();
  const dialog = () => list.shadowRoot!.querySelector("period-dialog");
  await expect.poll(dialog).not.toBeNull();
  const name = () =>
    dialog()!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
  name().dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Dinner" }, bubbles: true, composed: true }),
  );
  await selectDepartmentTab(settings, "details");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
  settings.dispatchEvent(
    new CustomEvent("department-receipt-cancel", { detail: { departmentId: "d1" } }),
  );
  await choose("keep");
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-editor]")!.click();
  await choose("keep");
  await selectDepartmentTab(settings, "periods");
  await expect.poll(() => location.pathname).toBe(tab + "/period/new");
  expect(name().value).toBe("Dinner");
  expect(editor.shadowRoot!.querySelector("wt-form-actions")).toBeNull();
  editor.shadowRoot!.querySelector("a")!.click();
  await choose("keep");
  expect(name().value).toBe("Dinner");
  list.shadowRoot!.querySelector<HTMLAnchorElement>("nav.parent-link a")!.click();
  await choose("discard");
  await expect.poll(() => location.pathname).toBe(tab);
  expect(dialog()).toBeNull();
});

it("saving Details keeps the unfinished period on its tab", async () => {
  const { page: editor, settings } = await mount(
    "/venue-operations/department/d1/view/periods/period/new",
  );
  const name = () =>
    settings
      .shadowRoot!.querySelector("periods-list")
      ?.shadowRoot?.querySelector("period-dialog")
      ?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]");
  await expect.poll(name).toBeTruthy();
  name()!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Dinner" }, bubbles: true, composed: true }),
  );
  await selectDepartmentTab(settings, "details");
  await edit(settings);
  const saved = { ...model, departments: [{ ...model.departments[0]!, name: "Draft" }] };
  vi.spyOn(app.api, "saveDepartmentSettings").mockResolvedValue(saved);
  vi.spyOn(VenueServiceApi.prototype, "load").mockResolvedValue(saved);
  const written = vi.fn();
  editor.addEventListener("written", written);
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-editor]")!.click();
  await expect.poll(() => written.mock.calls.length).toBe(1);
  await selectDepartmentTab(settings, "periods");
  await expect.poll(() => name()?.value).toBe("Dinner");
});

async function saveDinner(dialog: HTMLElementTagNameMap["period-dialog"]) {
  const root = dialog.shadowRoot!;
  for (const [field, value] of [
    ["name", "Dinner"],
    ["menuId", "lunch"],
  ]) {
    root
      .querySelector("[name=" + field + "]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
  }
  await dialog.updateComplete;
  root.querySelector<HTMLElement>("[data-test=save-period]")!.click();
}
it.each([true, false])(
  "opens Calendar after saving a period unless Details has a draft (dirty %s)",
  async (dirty) => {
    const tab = "/venue-operations/department/d1/view/periods";
    const { settings } = await mount();
    if (dirty) await edit(settings);
    const create = vi
      .spyOn(app.api.openingHours, "createPeriod")
      .mockResolvedValue({ id: "new-period" });
    await selectDepartmentTab(settings, "periods");
    const list = settings.shadowRoot!.querySelector("periods-list")!;
    const add = () =>
      list.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=add-period]");
    await expect.poll(() => add()?.disabled).toBe(false);
    add()!.click();
    const dialog = () => list.shadowRoot!.querySelector("period-dialog");
    await expect.poll(dialog).not.toBeNull();
    await saveDinner(dialog()!);
    await expect
      .poll(() => create.mock.calls)
      .toEqual([["d1", expect.objectContaining({ name: "Dinner" })]]);
    await expect
      .poll(() => location.pathname)
      .toBe(
        dirty ? tab : "/opening-hours/view/season/season/autumn/department/d1/paint/new-period",
      );
    expect(dialog()).toBeNull();
    expect(app.leave.coordinator.isDirty()).toBe(dirty);
  },
);

it.each(["new", "p1"])(
  "returns to the list when period %s finishes saving on Details",
  async (id) => {
    const tab = "/venue-operations/department/d1/view/periods";
    const { settings } = await mount(tab + "/period/" + id);
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const save =
      id === "new"
        ? vi
            .spyOn(app.api.openingHours, "createPeriod")
            .mockReturnValue(pending.then(() => ({ id: "saved" })))
        : vi.spyOn(app.api.openingHours, "updatePeriod").mockReturnValue(pending);
    const list = settings.shadowRoot!.querySelector("periods-list")!;
    const dialog = () => list.shadowRoot!.querySelector("period-dialog");
    await expect.poll(dialog).not.toBeNull();
    await saveDinner(dialog()!);
    await expect.poll(() => save.mock.calls.length).toBe(1);
    await selectDepartmentTab(settings, "details");
    finish();
    await expect.poll(dialog).toBeNull();
    expect(location.pathname).toBe("/venue-operations/department/d1");
    await selectDepartmentTab(settings, "periods");
    await expect.poll(() => location.pathname).toBe(tab);
    expect(list.shadowRoot!.querySelector<HTMLElement>(".periods")!.hidden).toBe(false);
  },
);

it("opens only Bar’s sets and returns to its Floor plans tab from the editor", async () => {
  const view = structuredClone(model);
  Object.assign(view.departments[0]!, { id: "bar", name: "Bar" });
  Object.assign(view.zones[0]!, { departmentId: "bar", serviceMode: "table_tab" });
  await page.viewport(1280, 900);
  const tab = "/venue-operations/department/bar/view/floor-plans";
  const { settings, page: editor } = await mount(tab, view);
  expect(settings.tab).toBe("floor-plans");
  expect(editor.shadowRoot!.querySelector("wt-form-actions")).toBeNull();
  const root = settings.shadowRoot!.querySelector("dashboard-floor-plans-screen")!.shadowRoot!;
  await expect
    .poll(() => root.querySelector(".zone-row")?.getAttribute("href"))
    .toBe(
      "/floor-plan/set/bar-standard/zone/bar-zone?back=%2Fvenue-operations%2Fdepartment%2Fbar%2Fview%2Ffloor-plans",
    );
  expect(root.querySelector("wt-help-tooltip")?.getAttribute("guide-href")).toBe(
    "/help/en/table-service#floor-plan-sets",
  );
  expect(root.querySelectorAll("[data-test=add-set]")).toHaveLength(1);
  expect(root.querySelector(".lead a")?.getAttribute("href")).toBe(
    "/venue-operations/department/bar/view/periods",
  );
  expect(root.querySelector("[data-test=rename-set]")?.getAttribute("href")).toBe(
    tab + "/rename/bar-standard",
  );
  await page.viewport(390, 844);
  const add = root.querySelector<HTMLElement>("[data-test=add-set]")!;
  await expect
    .poll(
      () =>
        add.getBoundingClientRect().top >=
        root.querySelector(".lead")!.getBoundingClientRect().bottom,
    )
    .toBe(true);
  expect(add.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
});

it("shows just the department failure when the first Periods read fails, without reporting an empty list", async () => {
  const { shell, settings } = await mount();
  const error = { code: "connection.failed" };
  shell.readFailure = { error };
  vi.spyOn(app.api.openingHours, "watchOpeningHours").mockImplementation((_, failed) => {
    failed(error);
    return () => {};
  });
  await selectDepartmentTab(settings, "periods");
  const list = settings.shadowRoot!.querySelector("periods-list")!;
  await list.updateComplete;
  expect(shell.shadowRoot!.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
  expect(list.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
  expect(list.shadowRoot!.querySelector("wt-data-table")).toBeNull();
});
