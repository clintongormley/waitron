import { collection } from "./collection.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { LitElement, html } from "lit";
import { page, userEvent } from "vitest/browser";
import { clickRowBlank } from "@waitron/ui/src/test-helpers.js";
import { LiveData, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import {
  EMPTY_REQUIRED,
  applyTokens,
  LeaveController,
  NavigationGuard,
  type WtDataTable,
} from "@waitron/ui";
import { CALENDAR_COLOURS } from "../hours-types.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { OpeningHoursApi, type PaintedInRow } from "./opening-hours-client.js";
import type { PeriodDialog } from "./period-dialog.js";
import type { PeriodRow, PeriodsList } from "./periods-list.js";

import "./periods-list.js";

const hosts: HTMLElement[] = [];
beforeEach(async () => {
  await page.viewport(1280, 900);
  setLocale("en");
  history.replaceState({}, "", "/periods");
});
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en");
});

type Period = OpeningHoursModel["departments"][number]["periods"][number];
const lunch = (): Period => ({
  id: "p1",
  name: "Lunch",
  colour: "green",
  menuId: "lunch",
  staffMenuIds: ["staff"],
  floorPlanSetId: null,
});

/** One active department, Restaurant, and an inactive Deli the list does not show. */
function model(): OpeningHoursModel {
  return {
    businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
    clockRevision: 0,
    currentBusinessDay: "2026-10-12",
    pending: null,
    timeZone: "Europe/Madrid",
    clockReadable: true,
    dayCutover: "06:00",
    menus: [
      { id: "lunch", name: "Lunch menu", active: true, includes: ["desserts", "drinks"] },
      { id: "desserts", name: "Desserts", active: true, includes: [] },
      { id: "drinks", name: "Drinks", active: true, includes: [] },
      { id: "staff", name: "Staff snacks", active: true, includes: [] },
    ],
    seasons: [{ id: "winter", name: "Winter", startsOn: "12-01", colour: "blue" }],
    currentSeasonId: "winter",
    departments: [
      {
        id: "restaurant",
        name: "Restaurant",
        active: true,
        runningPeriodId: null,
        zones: [],
        periods: [lunch()],
        seasonWeeks: [],
      },
      {
        id: "deli",
        name: "Deli",
        active: false,
        runningPeriodId: null,
        zones: [],
        periods: [],
        seasonWeeks: [],
      },
    ],
  };
}
function twoDepartments(): OpeningHoursModel {
  const data = model();
  data.departments = [
    ...data.departments,
    {
      id: "bar",
      name: "Bar",
      active: true,
      runningPeriodId: null,
      zones: [],
      periods: [{ ...lunch(), id: "p3", name: "All day", colour: "red" }],
      seasonWeeks: [],
    },
  ];
  return data;
}

const PAINTED_IN = "/management-api/venue-service/menu-periods/painted-in";
const unpainted = (): PaintedInRow[] => [{ periodId: "p1", seasons: [], specialDays: [] }];
/** Answers the list's Painted-in watch with `painted`; everything else goes to `request`. */
function withPaintedIn(
  request: DashboardRequest,
  painted: () => PaintedInRow[] = unpainted,
): DashboardRequest {
  return (async (path, method, body, options) =>
    method === "GET" && path === PAINTED_IN
      ? structuredClone(painted())
      : request(path, method, body, options)) as DashboardRequest;
}

async function mount(
  request: DashboardRequest = (async () => structuredClone(model())) as DashboardRequest,
  readOnly = false,
  parent: HTMLElement = document.body,
) {
  const el = document.createElement("periods-list") as PeriodsList;
  el.api = new OpeningHoursApi(withPaintedIn(request));
  el.readOnly = readOnly;
  applyTokens(el);
  hosts.push(el);
  parent.append(el);
  await expect.poll(() => table(el)).not.toBeNull();
  await expect.poll(() => table(el)!.loading).toBe(false);
  await table(el)!.updateComplete;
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
const tableRefusal = (el: PeriodsList) =>
  table(el)?.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    'wt-banner[variant="floating-dismissible"]',
  );
const periodRow = (el: PeriodsList, id: string) =>
  table(el)!.rows.find((row) => row.kind === "period" && row.id === id) as
    (PeriodRow & { kind: "period" }) | undefined;
function editRow(el: PeriodsList, id = "p1") {
  const grid = table(el)!;
  const opener = grid.shadowRoot!.querySelector<HTMLElement>(
    `tr[data-row-key="period:${id}"] a.row-activate`,
  );
  expect(opener, `Edit on ${id}`).not.toBeNull();
  return opener!;
}
const dialogOf = (el: PeriodsList) => el.shadowRoot!.querySelector<PeriodDialog>("period-dialog");
async function edit(el: PeriodsList, existing?: string) {
  await table(el)!.updateComplete;
  if (existing) editRow(el, existing).click();
  else el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-period]")!.click();
  await el.updateComplete;
  await expect.poll(() => dialogOf(el)).not.toBeNull();
  const dialog = dialogOf(el);
  expect(dialog, "period editor opens").not.toBeNull();
  await dialog!.updateComplete;
  expect(dialog!.shadowRoot!.querySelector("wt-modal"), "list opens an individual page").toBeNull();
  expect(el.shadowRoot!.querySelector("nav[aria-label] a")).not.toBeNull();
  expect(location.pathname).toBe(
    el.departmentId
      ? `/venue-operations/department/${el.departmentId}/view/periods/period/${existing ?? "new"}`
      : existing
        ? `/periods/period/${existing}`
        : "/periods/view/new",
  );
  return dialog!;
}
async function change(dialog: PeriodDialog, name: string, value: string) {
  dialog
    .shadowRoot!.querySelector<HTMLElement>(`[name="${name}"]`)!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
  await dialog.updateComplete;
}
const saveButton = (dialog: PeriodDialog) =>
  dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save-period]")!;
function submit(dialog: PeriodDialog) {
  saveButton(dialog).click();
}
const nameField = (dialog: PeriodDialog) =>
  dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
const checkedColour = (dialog: PeriodDialog) => {
  const value =
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
      "wt-colour-chooser[name=colour]",
    )?.value ?? "";
  return (CALENDAR_COLOURS as readonly string[]).includes(value) ? value : null;
};
const isHoursRead = (path: string, method: string) =>
  method === "GET" && path.endsWith("/opening-hours");

it.each([true, false])(
  "saves the new period and closes Add with a season available: %s",
  async (hasSeason) => {
    const writes: unknown[] = [];
    let reads = 0;
    const data = model();
    if (!hasSeason) {
      data.seasons = [];
      data.currentSeasonId = null;
    }
    const el = await mount((async (path, method, body) => {
      if (method === "GET") {
        if (isHoursRead(path, method)) reads++;
        return structuredClone(data);
      }
      writes.push({ path, method, body });
      data.departments[0]!.periods = [
        ...data.departments[0]!.periods,
        { ...lunch(), id: "p2", name: "Dinner", colour: "blue", staffMenuIds: [] },
      ];
      return { id: "p2" };
    }) as DashboardRequest);
    const dialog = await edit(el);
    await change(dialog, "name", " Dinner ");
    await change(dialog, "menuId", "lunch");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => replace.mockRestore());
    submit(dialog);
    await expect
      .poll(() => location.pathname)
      .toBe(
        hasSeason
          ? "/opening-hours/view/season/season/winter/department/restaurant/paint/p2"
          : "/periods",
      );
    expect(location.search).toBe(hasSeason ? "?back=/periods" : "");
    expect(replace).toHaveBeenCalledTimes(1);
    await expect.poll(() => writes.length).toBe(1);
    await expect.poll(() => dialogOf(el)).toBeNull();
    await expect.poll(() => reads).toBe(2);
    expect(writes).toEqual([
      {
        path: "/management-api/venue-service/departments/restaurant/menu-periods",
        method: "POST",
        body: {
          name: "Dinner",
          colour: "blue",
          menuId: "lunch",
          staffMenuIds: [],
        },
      },
    ]);
    await expect.poll(() => periodRow(el, "p2")?.name).toBe("Dinner");
  },
);

it("opens the saved period’s week while its changed station choices are still loading", async () => {
  const writes: unknown[] = [];
  const app = document.body.appendChild(new LeaveApp());
  hosts.push(app);
  const leave = app.leave.coordinator;
  const guard = new NavigationGuard(window, {
    isDirty: () => leave.isDirty(),
    request: (proceed, signal) =>
      leave.request({ scopes: "all", reason: "navigation", proceed, signal }),
  });
  onTestFinished(() => guard.dispose());
  const el = await mount(
    (async (path, method, body) => {
      if (path.includes("/last-order-choices?")) {
        if (new URL(path, location.origin).searchParams.get("menuId") === "desserts")
          return new Promise<never>(() => {});
        return [{ kind: "station", stationId: "bar", name: "Bar" }];
      }
      if (method === "GET") return model();
      writes.push(body);
      return { id: "p2" };
    }) as DashboardRequest,
    false,
    app,
  );
  const dialog = await edit(el);
  await change(dialog, "name", "Dinner");
  await change(dialog, "menuId", "lunch");
  await expect
    .poll(() => dialog.shadowRoot!.querySelector('[name="lastOrders.bar"]'))
    .not.toBeNull();
  await change(dialog, "lastOrders.bar", "60");
  await change(dialog, "menuId", "desserts");
  submit(dialog);
  await expect
    .poll(() => location.pathname)
    .toBe("/opening-hours/view/season/season/winter/department/restaurant/paint/p2");
  await expect.poll(() => dialogOf(el)).toBeNull();
  expect(writes).toHaveLength(1);
  expect(writes[0]).not.toHaveProperty("lastOrders");
});

it("shows a Last orders failure from a menu change alone", async () => {
  const el = await mount((async (url: string) => {
    if (!url.includes("/last-order-choices?")) return model();
    if (new URL(url, location.origin).searchParams.get("menuId") === "desserts")
      throw { code: "connection.failed" };
    return [];
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "menuId", "desserts");
  await expect.poll(() => failedWords(el)).toEqual(["Can't reach the box."]);
  await change(dialog, "menuId", "lunch");
  await expect.poll(() => failedWords(el)).toEqual([]);
});

it("keeps an unsaved offset through a failed refresh without sending an empty second patch", async () => {
  let refused = false;
  const readChoices = vi.fn();
  const writes: unknown[] = [];
  const el = await mount((async (path, method, body, options) => {
    if (path.includes("/last-order-choices?")) {
      readChoices(
        options?.passive,
        new URL(path, location.origin).searchParams.getAll("staffMenuId"),
      );
      if (refused) throw new Error("could not refresh choices");
      return [{ kind: "station", stationId: "bar", name: "Bar" }];
    }
    if (method === "GET") return model();
    writes.push(body);
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await expect
    .poll(() => dialog.shadowRoot!.querySelector('[name="lastOrders.bar"]'))
    .not.toBeNull();
  expect(readChoices).toHaveBeenNthCalledWith(1, true, ["staff"]);
  await change(dialog, "lastOrders.bar", "60");
  await change(dialog, "name", "Late Lunch");
  refused = true;
  el.api!.rereadWatches();
  await expect.poll(() => failedWords(el)).toEqual(["Last orders could not be loaded."]);
  expect(dialog.shadowRoot!.querySelector("wt-disclosure [role=alert]")).toBeNull();
  submit(dialog);
  await expect.poll(() => writes).toHaveLength(1);
  await expect.poll(() => dialog.busy).toBe(false);
  await dialog.updateComplete;
  expect(writes[0]).not.toHaveProperty("lastOrders");
  expect(dialogOf(el)).toBe(dialog);
  expect(saveButton(dialog).disabled).toBe(true);
  refused = false;
  failedPanels(el)[0]!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(() => failedWords(el)).toEqual([]);
  await expect
    .poll(
      () =>
        dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
          '[name="lastOrders.bar"]',
        )?.value,
    )
    .toBe("60");
  expect(saveButton(dialog).disabled).toBe(false);
  submit(dialog);
  await expect.poll(() => dialogOf(el)).toBeNull();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({
    lastOrders: [{ kind: "station", stationId: "bar", minutes: 60 }],
  });
});

it("updates the existing period and preserves every other submitted value", async () => {
  const writes: unknown[] = [];
  const el = await mount((async (path, method, body) => {
    if (method === "GET") return model();
    writes.push({ path, method, body });
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "name", "Late lunch");
  submit(dialog);
  await expect.poll(() => writes.length).toBe(1);
  expect(writes).toEqual([
    {
      path: "/management-api/venue-service/menu-periods/p1",
      method: "PATCH",
      body: {
        name: "Late lunch",
        colour: "green",
        menuId: "lunch",
        staffMenuIds: ["staff"],
      },
    },
  ]);
  await expect.poll(() => dialogOf(el)).toBeNull();
  // The back step lands late, and must not land in the next case.
  await expect.poll(() => location.pathname).toBe("/periods");
});

it("keeps a field refusal under the name and permits retry", async () => {
  let writes = 0;
  const data = model();
  const el = await mount((async (_path, method) => {
    if (method === "GET") return structuredClone(data);
    writes++;
    throw { code: "menu_period.name_taken" };
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "name", "Dinner");
  submit(dialog);
  await expect
    .poll(() => nameField(dialog).error)
    .toBe("Another period of this department already has this name.");
  data.departments[0]!.periods = [{ ...lunch(), name: "New server label" }];
  el.api.rereadWatches();
  await expect.poll(() => periodRow(el, "p1")?.name).toBe("New server label");
  expect(nameField(dialog).error).toBe("Another period of this department already has this name.");
  expect(saveButton(dialog).disabled).toBe(false);
  submit(dialog);
  await expect.poll(() => writes).toBe(2);
});

it("places a refused period name under Name and keeps retry enabled", async () => {
  const writes: unknown[] = [];
  const el = await mount((async (_path, method, body) => {
    if (method === "GET") return model();
    writes.push(body);
    throw { code: "menu_timetable.invalid", params: { field: "name" } };
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "name", "Dinner");
  submit(dialog);
  await expect.poll(() => nameField(dialog).error).toBe("Check this value.");
  expect(
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe("");
  expect(saveButton(dialog).disabled).toBe(false);
  expect(nameField(dialog).value).toBe("Dinner");
  submit(dialog);
  await expect.poll(() => writes.length).toBe(2);
  const body = {
    name: "Dinner",
    colour: "green",
    menuId: "lunch",
    staffMenuIds: ["staff"],
  };
  expect(writes).toEqual([body, body]);
});

it("reports a failed refresh as a load failure after the write closed the dialog", async () => {
  let reads = 0;
  const el = await mount((async (path, method) => {
    if (method === "GET") {
      if (isHoursRead(path, method) && ++reads > 1) throw new Error("offline");
      return model();
    }
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "name", "Dinner");
  submit(dialog);
  await expect.poll(() => dialogOf(el)).toBeNull();
  await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
  expect(
    [el.shadowRoot!, table(el)!.shadowRoot!].flatMap((root) => [
      ...root.querySelectorAll("[role=alert]"),
    ]),
  ).toHaveLength(1);
});

it.each(["p1", undefined])(
  "shows one panel above the open period page when a read fails (period: %s)",
  async (id) => {
    let down = false;
    const el = await mount((async () => {
      if (down) throw new Error("offline");
      return model();
    }) as DashboardRequest);
    const dialog = await edit(el, id);
    expect(failedWords(el)).toEqual([]);
    down = true;
    el.api.rereadWatches();
    await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
    const panel = failedPanels(el)[0]!;
    expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      dialog.getBoundingClientRect().top,
    );
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
    expect(table(el)!.readError).toBeUndefined();
    expect(dialog.shadowRoot!.querySelector("wt-disclosure [role=alert]")).toBeNull();
    expect(dialogOf(el)).toBe(dialog);
    down = false;
    panel.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await expect.poll(() => failedWords(el)).toEqual([]);
    expect(dialogOf(el)).toBe(dialog);
  },
);

it("does not reset an edited period when a background snapshot arrives", async () => {
  const data = model();
  const el = await mount((async () => structuredClone(data)) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "name", "My draft");
  data.departments[0]!.periods = [{ ...lunch(), name: "Someone else's edit" }];
  el.api.rereadWatches();
  await expect.poll(() => periodRow(el, "p1")?.name).toBe("Someone else's edit");
  expect(nameField(dialog).value).toBe("My draft");
});

it("does not let a departed dialog's close event dismiss the new dialog", async () => {
  const el = await mount();
  const old = await edit(el, "p1");
  old.dispatchEvent(new CustomEvent("period-close", { bubbles: true, composed: true }));
  await expect.poll(() => location.pathname).toBe("/periods");
  const current = await edit(el);
  old.dispatchEvent(new CustomEvent("period-close", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(dialogOf(el)).toBe(current);
  expect(current.open).toBe(true);
});

it("keeps input entered after submission and makes the written input its new baseline", async () => {
  let resolve!: () => void;
  const el = await mount((async (_path, method) => {
    if (method === "GET") return model();
    await new Promise<void>((done) => {
      resolve = done;
    });
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "name", "Written lunch");
  submit(dialog);
  await change(dialog, "name", "Newer lunch");
  await expect.poll(() => typeof resolve).toBe("function");
  resolve();
  await expect.poll(() => dialog.busy).toBe(false);
  expect(dialogOf(el)).toBe(dialog);
  expect(nameField(dialog).value).toBe("Newer lunch");
  await change(dialog, "name", "Written lunch");
  expect(saveButton(dialog).disabled).toBe(true);
});

it("blocks duplicate pending writes and read-only submissions", async () => {
  let writes = 0;
  let resolve!: () => void;
  const el = await mount((async (_path, method) => {
    if (method === "GET") return model();
    writes++;
    await new Promise<void>((done) => {
      resolve = done;
    });
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "name", "Dinner");
  submit(dialog);
  submit(dialog);
  expect(writes).toBe(1);
  resolve();
  await expect.poll(() => dialogOf(el)).toBeNull();
  await expect.poll(() => location.pathname).toBe("/periods");
  const next = await edit(el, "p1");
  await change(next, "name", "Supper");
  el.readOnly = true;
  submit(next);
  await el.updateComplete;
  expect(writes).toBe(1);
  // The back step lands late, and must not land in the next case.
  await expect.poll(() => location.pathname).toBe("/periods");
});

it("ignores a late refused save after the screen disconnects", async () => {
  let reject!: (error: unknown) => void;
  const el = await mount((async (_path, method) => {
    if (method === "GET") return model();
    await new Promise<void>((_done, fail) => {
      reject = fail;
    });
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "name", "Dinner");
  submit(dialog);
  el.remove();
  reject({ code: "menu_period.name_taken" });
  await el.updateComplete;
  expect(dialog.refusal).toBeUndefined();
});

it("saves a changed period through the visible native button", async () => {
  let writes = 0;
  const el = await mount((async (_path, method) => {
    if (method === "GET") return model();
    writes++;
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "name", "Dinner");
  const button = saveButton(dialog);
  await button.updateComplete;
  const native = button.shadowRoot!.querySelector("button")!;
  expect(native.disabled).toBe(false);
  expect(native.getBoundingClientRect().width).toBeGreaterThan(0);
  await userEvent.click(native);
  await expect.poll(() => writes).toBe(1);
  await expect.poll(() => dialogOf(el)).toBeNull();
});

it("on a phone a row tap opens its page and its row menu stays on screen", async () => {
  const initial = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(390, 844);
    expect(window.innerWidth).toBe(390);
    const el = await mount();
    const grid = table(el)!;
    await expect.poll(() => grid.hasAttribute("phone-rows")).toBe(true);
    const row = grid.shadowRoot!.querySelector('tr[data-row-key="period:p1"]')!;
    const menu = row.querySelector("wt-row-actions")!;
    await menu.updateComplete;
    const button = menu.shadowRoot!.querySelector("button")!;
    const at = button.getBoundingClientRect();
    expect(at.width).toBeGreaterThan(0);
    expect(at.left).toBeGreaterThanOrEqual(0);
    expect(at.right).toBeLessThanOrEqual(window.innerWidth);
    expect(grid.shadowRoot!.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)).toBe(menu);
    await userEvent.click(button);
    expect(dialogOf(el)).toBeNull();
    expect(menu.shadowRoot!.querySelector("button")!.getAttribute("aria-expanded")).toBe("true");
    await userEvent.keyboard("{Escape}");
    await clickRowBlank(row.querySelector('[part="phone-menus"]')!, (box) => ({
      x: box.width / 2,
      y: box.height / 2,
    }));
    await expect.poll(() => dialogOf(el)?.period?.id).toBe("p1");
  } finally {
    await page.viewport(initial.width, initial.height);
  }
});

it("switches between period page addresses and retires the previous editor", async () => {
  const data = model();
  data.departments[0]!.periods = [lunch(), { ...lunch(), id: "p2", name: "Dinner", colour: "red" }];
  const el = await mount((async () => structuredClone(data)) as DashboardRequest);
  const old = await edit(el, "p1");
  history.replaceState({}, "", "/periods/period/p2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => dialogOf(el)?.period?.id).toBe("p2");
  expect(old.isConnected).toBe(false);
  old.dispatchEvent(new CustomEvent("period-close", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(dialogOf(el)?.period?.id).toBe("p2");
});

it.each([
  [[], "blue"],
  [["blue", "green"], "purple"],
  [
    [
      "red",
      "orange",
      "amber",
      "yellow",
      "lime",
      "green",
      "teal",
      "cyan",
      "sky",
      "blue",
      "indigo",
      "purple",
      "magenta",
      "pink",
      "brown",
      "grey",
    ],
    "blue",
  ],
] as const)(
  "starts a new period with the first unused colour of the chosen department (%j → %s)",
  async (used, expected) => {
    const data = model();
    data.departments[0]!.periods = used.map((colour, index) => ({
      ...lunch(),
      id: `p${index}`,
      colour,
    }));
    const writes: unknown[] = [];
    const el = await mount((async (path, method, body) => {
      if (method === "GET") return structuredClone(data);
      writes.push({ path, method, body });
      return { id: "new" };
    }) as DashboardRequest);
    const dialog = await edit(el);
    expect(dialog.shadowRoot!.querySelector(".department")?.textContent?.trim()).toBe("Restaurant");
    expect(dialog.shadowRoot!.querySelector("[name=departmentId]")).toBeNull();
    expect(checkedColour(dialog)).toBe(expected);
    expect(saveButton(dialog).variant).toBe("secondary");
    expect(saveButton(dialog).disabled).toBe(true);
    await change(dialog, "name", "Breakfast");
    await change(dialog, "menuId", "lunch");
    submit(dialog);
    await expect.poll(() => writes.length).toBe(1);
    expect(writes).toEqual([
      {
        path: "/management-api/venue-service/departments/restaurant/menu-periods",
        method: "POST",
        body: {
          name: "Breakfast",
          colour: expected,
          menuId: "lunch",
          staffMenuIds: [],
        },
      },
    ]);
  },
);

it("keeps a new period's selected colour through background reads and uses fresh colours on reopening", async () => {
  const data = model();
  const el = await mount((async () => structuredClone(data)) as DashboardRequest);
  const dialog = await edit(el);
  expect(checkedColour(dialog)).toBe("blue");
  await change(dialog, "colour", "purple");
  data.departments[0]!.periods = [{ ...lunch(), colour: "blue" }];
  el.api.rereadWatches();
  await expect.poll(() => periodRow(el, "p1")?.colour).toBe("blue");
  expect(checkedColour(dialog)).toBe("purple");
  dialog.dispatchEvent(new CustomEvent("period-close", { bubbles: true, composed: true }));
  await el.updateComplete;
  const reopened = await edit(el);
  expect(checkedColour(reopened)).toBe("green");
  expect(saveButton(reopened).disabled).toBe(true);
});

it("marks the new period's missing name, menu and department without submitting", async () => {
  const writes: unknown[] = [];
  const el = await mount((async (_path, method, body) => {
    if (method === "GET") return twoDepartments();
    writes.push(body);
  }) as DashboardRequest);
  const dialog = await edit(el);
  await change(dialog, "colour", "purple");
  submit(dialog);
  await dialog.updateComplete;
  expect(nameField(dialog).error).toBe(EMPTY_REQUIRED);
  expect(
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=menuId]")!.error,
  ).toBe(EMPTY_REQUIRED);
  expect(
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=departmentId]")!
      .error,
  ).toBe(EMPTY_REQUIRED);
  expect(
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe("");
  expect(saveButton(dialog).disabled).toBe(true);
  expect(writes).toEqual([]);
});

it("sends a colour-only edit through the real period client and closes before a failed refresh", async () => {
  const writes: unknown[] = [];
  let reads = 0;
  const el = await mount((async (path, method, body) => {
    if (method === "GET") {
      if (isHoursRead(path, method) && ++reads > 1) throw { code: "connection.failed" };
      return structuredClone(model());
    }
    writes.push({ path, method, body });
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "colour", "purple");
  submit(dialog);
  await expect
    .poll(() => writes)
    .toEqual([
      {
        path: "/management-api/venue-service/menu-periods/p1",
        method: "PATCH",
        body: {
          name: "Lunch",
          colour: "purple",
          menuId: "lunch",
          staffMenuIds: ["staff"],
        },
      },
    ]);
  await expect.poll(() => dialogOf(el)).toBeNull();
  await expect.poll(() => reads).toBe(2);
  // The back step lands late, and must not land in the next case.
  await expect.poll(() => location.pathname).toBe("/periods");
});

it("cannot start a period for another department when the open one is inactive", async () => {
  const el = await mount();
  el.departmentId = "deli";
  await el.updateComplete;
  expect(table(el)!.rows).toEqual([]);
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=add-period]")!
      .disabled,
  ).toBe(true);
});

it("lists and creates periods only in the open department", async () => {
  const tab = "/venue-operations/department/bar/view/periods";
  history.replaceState({}, "", tab);
  let offline = false;
  const writes: string[] = [];
  const el = await mount((async (path, method) => {
    if (offline) throw new Error("offline");
    if (method === "GET") return twoDepartments();
    writes.push(path);
    return { id: "p9" };
  }) as DashboardRequest);
  el.departmentId = "bar";
  await el.updateComplete;
  expect(table(el)!.rows.map((row) => row.name)).toEqual(["All day"]);
  await table(el)!.updateComplete;
  expect(table(el)!.shadowRoot!.querySelector("thead")?.textContent ?? "").toContain("Period");
  const intro = el.shadowRoot!.querySelector(".intro")!.getBoundingClientRect();
  const add = el.shadowRoot!.querySelector("[data-test=add-period]")!.getBoundingClientRect();
  expect(add.left).toBeGreaterThanOrEqual(intro.right);
  expect(add.top).toBeLessThan(intro.bottom);
  expect(editRow(el, "p3").getAttribute("href")).toBe(`${tab}/period/p3`);
  expect
    .soft(
      el
        .shadowRoot!.querySelector(".intro wt-help-tooltip[placement=inline]")
        ?.getAttribute("guide-href") ?? "",
    )
    .toContain("periods");
  const dialog = await edit(el);
  expect.soft(getComputedStyle(el.shadowRoot!.querySelector("h2")!).fontSize).toBe("18px");
  const form = dialog.shadowRoot!.querySelector(".form")!.getBoundingClientRect();
  expect.soft(saveButton(dialog).getBoundingClientRect().right).toBeCloseTo(form.right, 0);
  expect(el.shadowRoot!.querySelector("nav.parent-link a")!.getAttribute("href")).toBe(tab);
  expect(
    el.shadowRoot!.querySelector("nav a")!.getBoundingClientRect().height,
  ).toBeGreaterThanOrEqual(44);
  const linkBottom = el.shadowRoot!.querySelector("nav a")!.getBoundingClientRect().bottom;
  expect(el.shadowRoot!.querySelector("h2")!.getBoundingClientRect().top).toBeCloseTo(
    linkBottom,
    0,
  );
  expect(el.shadowRoot!.querySelector("nav")!.textContent!.trim()).toBe("Periods");
  expect(el.shadowRoot!.querySelector("h2")?.textContent?.trim()).toBe("Add period");
  expect(dialog.shadowRoot!.querySelector(".department")).toBeNull();
  expect(dialog.shadowRoot!.querySelector("[name=departmentId]")).toBeNull();
  offline = true;
  el.api.rereadWatches();
  await expect.poll(() => failedPanels(el)).toHaveLength(1);
  const retry = failedPanels(el)[0]!.querySelector<HTMLElement>("[data-first-read-retry]")!;
  retry.focus();
  offline = false;
  retry.click();
  await expect.poll(() => el.shadowRoot!.activeElement?.localName).toBe("h2");
  await change(dialog, "name", "Dinner");
  await change(dialog, "menuId", "lunch");
  submit(dialog);
  await expect
    .poll(() => writes)
    .toEqual(["/management-api/venue-service/departments/bar/menu-periods"]);
  await expect.poll(() => dialogOf(el)).toBeNull();
  expect(new URL(location.href).searchParams.get("back")).toBe(tab);
});

it("Add period on a venue with two departments asks for the department and creates the period in the one chosen", async () => {
  const writes: unknown[] = [];
  const el = await mount((async (path, method, body) => {
    if (method === "GET") return twoDepartments();
    writes.push({ path, method, body });
    return { id: "p9" };
  }) as DashboardRequest);
  const dialog = await edit(el);
  expect(
    dialog.departments?.map(({ id, name, colourUsers }) => ({ id, name, colourUsers })),
  ).toEqual([
    { id: "restaurant", name: "Restaurant", colourUsers: [{ name: "Lunch", colour: "green" }] },
    { id: "bar", name: "Bar", colourUsers: [{ name: "All day", colour: "red" }] },
  ]);
  expect(el.shadowRoot!.querySelector("h1")!.textContent!.trim()).toBe("Add period");
  expect(saveButton(dialog).textContent!.trim()).toBe("Save");
  emit(dialog, "period-save", {
    periodId: null,
    input: {
      name: "No department",
      colour: "red",
      menuId: "lunch",
      staffMenuIds: [],
    },
  });
  await el.updateComplete;
  expect(writes).toEqual([]);
  await change(dialog, "departmentId", "bar");
  await change(dialog, "name", "Dinner");
  await change(dialog, "menuId", "lunch");
  submit(dialog);
  await expect.poll(() => writes.length).toBe(1);
  expect(writes).toEqual([
    {
      path: "/management-api/venue-service/departments/bar/menu-periods",
      method: "POST",
      body: {
        name: "Dinner",
        colour: "blue",
        menuId: "lunch",
        staffMenuIds: [],
      },
    },
  ]);
  await expect.poll(() => dialogOf(el)).toBeNull();
});

it("Add period: a chosen department a live update deactivates is no longer sent, and a department.not_found refusal shows under Department", async () => {
  const data = twoDepartments();
  const writes: unknown[] = [];
  const el = await mount((async (path, method) => {
    if (method === "GET") return structuredClone(data);
    writes.push(path);
    throw { code: "department.not_found", params: { departmentId: "restaurant" } };
  }) as DashboardRequest);
  const dialog = await edit(el);
  const department = () =>
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=departmentId]")!;
  await change(dialog, "departmentId", "bar");
  await change(dialog, "name", "Dinner");
  await change(dialog, "menuId", "lunch");
  data.departments.find(({ id }) => id === "bar")!.active = false;
  el.api.rereadWatches();
  await expect.poll(() => dialog.departments?.map(({ id }) => id)).toEqual(["restaurant"]);
  await dialog.updateComplete;
  submit(dialog);
  await dialog.updateComplete;
  expect(writes).toEqual([]);
  expect(department().error).toBe("Choose a department.");
  expect(saveButton(dialog).disabled).toBe(true);
  expect(nameField(dialog).value).toBe("Dinner");

  await change(dialog, "departmentId", "restaurant");
  submit(dialog);
  await expect
    .poll(() => writes)
    .toEqual(["/management-api/venue-service/departments/restaurant/menu-periods"]);
  await expect.poll(() => department().error).toBe("This department no longer exists.");
  expect(dialogOf(el)).toBe(dialog);
});

it("Add period is disabled until the periods have been read, and after a failed first read", async () => {
  let fail!: (error: unknown) => void;
  let reads = 0;
  const el = document.createElement("periods-list") as PeriodsList;
  el.api = new OpeningHoursApi(
    withPaintedIn((() =>
      ++reads === 1
        ? new Promise<OpeningHoursModel>((_done, reject) => {
            fail = reject;
          })
        : Promise.resolve(model())) as unknown as DashboardRequest),
  );
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  const add = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=add-period]")!;
  expect(add().disabled).toBe(true);
  fail(new Error("offline"));
  await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
  expect(add().disabled).toBe(true);
  add().click();
  await el.updateComplete;
  expect(dialogOf(el)).toBeNull();
  el.api.rereadWatches();
  await expect.poll(() => table(el)).not.toBeNull();
  await expect.poll(() => table(el)!.rows.length).toBeGreaterThan(0);
  expect(add().disabled).toBe(false);
  expect((await edit(el)).departments?.map(({ id }) => id)).toEqual(["restaurant"]);
});

it("opening a period keeps Open in on the list and makes no extra request", async () => {
  const paintedReads: string[] = [];
  const el = document.createElement("periods-list") as PeriodsList;
  el.api = new OpeningHoursApi((async (path: string) => {
    if (path.startsWith(PAINTED_IN)) {
      paintedReads.push(path);
      return [
        {
          periodId: "p1",
          seasons: [{ id: "winter", name: "Winter" }],
          specialDays: [{ id: "sd1", name: "Company dinners" }],
        },
      ];
    }
    return model();
  }) as DashboardRequest);
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await expect.poll(() => table(el)).not.toBeNull();
  await expect.poll(() => table(el)!.rows.length).toBeGreaterThan(0);
  await expect.poll(() => paintedReads).toEqual([PAINTED_IN]);
  const dialog = await edit(el, "p1");
  expect(dialog.shadowRoot!.querySelector("[data-test=painted-in]")).toBeNull();
  expect(dialog.shadowRoot!.querySelector(".department")?.textContent?.trim()).toBe("Restaurant");
  await el.updateComplete;
  expect(paintedReads).toEqual([PAINTED_IN]);
});

class LeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot
      >${this.leave.render({ heading: "Unsaved changes", message: "Discard?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("periods-editing-leave-app", LeaveApp);

function liveFixture(): OpeningHoursModel {
  return {
    ...model(),
    menus: [{ id: "m1", name: "Menu", active: true, includes: [] }],
    departments: ["d1", "d2"].map((id, index) => ({
      id,
      name: id,
      active: true,
      runningPeriodId: null,
      zones: [],
      periods: [
        {
          id: `p${index + 1}`,
          name: "Lunch",
          colour: "blue" as const,
          menuId: "m1",
          staffMenuIds: [],
          floorPlanSetId: null,
        },
      ],
      seasonWeeks: [],
    })),
  };
}
async function live(write: () => Promise<unknown> = async () => undefined) {
  const app = document.createElement("periods-editing-leave-app") as LeaveApp;
  applyTokens(app);
  hosts.push(app);
  document.body.append(app);
  await app.updateComplete;
  const liveData = new LiveData();
  let current = liveFixture();
  const writes: unknown[][] = [];
  const screen = document.createElement("periods-list") as PeriodsList;
  screen.api = new OpeningHoursApi(
    withPaintedIn((async (path, method, body) => {
      if (method === "GET") return structuredClone(current);
      writes.push([path, method, body]);
      return write();
    }) as DashboardRequest),
    liveData,
  );
  app.append(screen);
  await expect.poll(() => table(screen)).not.toBeNull();
  await expect.poll(() => table(screen)!.rows.length).toBeGreaterThan(0);
  async function replace(next: OpeningHoursModel) {
    current = next;
    liveData.invalidate([{ type: "departments" }, { type: "floor_zones" }]);
    await expect
      .poll(() => table(screen)!.rows.length)
      .toBe(
        next.departments
          .filter((department) => department.active)
          .reduce((count, department) => count + 1 + department.periods.length, 0),
      );
    await screen.updateComplete;
  }
  async function staged() {
    const dialog = await edit(screen, "p1");
    await change(dialog, "name", "Staged lunch");
    expect(app.leave.coordinator.isDirty()).toBe(true);
    return dialog;
  }
  return { app, screen, writes, replace, staged };
}
function emit(el: Element, name: string, detail: unknown) {
  el.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
}

it.each(["department", "inactive department", "period"])(
  "remote %s deletion retires the dirty retained period dialog",
  async (kind) => {
    const { app, screen, writes, replace, staged } = await live();
    const dialog = await staged();
    const data = liveFixture();
    await replace(
      kind === "department"
        ? { ...data, departments: data.departments.slice(1) }
        : {
            ...data,
            departments: data.departments.map((d) =>
              d.id !== "d1"
                ? d
                : kind === "period"
                  ? { ...d, periods: [] }
                  : { ...d, active: false },
            ),
          },
    );
    await expect.poll(() => dialogOf(screen)).toBeNull();
    await expect.poll(() => location.pathname).toBe("/periods");
    expect(tableRefusal(screen)?.message).toBe("This period is no longer available.");
    expect(dialog.isConnected).toBe(false);
    expect(app.leave.coordinator.isDirty()).toBe(false);
    emit(dialog, "period-save", { periodId: "p1", input: { name: "Stale" } });
    await screen.updateComplete;
    expect(writes).toEqual([]);
  },
);

it.each(["removed", "removed while leaving", "view-only"])(
  "a dirty copied period returns to its list when it becomes %s",
  async (changeTo) => {
    history.replaceState({}, "", "/periods/period/p1");
    const { app, screen, replace } = await live();
    const leave = app.leave.coordinator;
    const guard = new NavigationGuard(window, {
      isDirty: () => leave.isDirty(),
      request: (proceed, signal) =>
        leave.request({ scopes: "all", reason: "navigation", proceed, signal }),
    });
    onTestFinished(() => guard.dispose());
    await change(dialogOf(screen)!, "name", "Staged lunch");
    expect(leave.isDirty()).toBe(true);
    const leaving = changeTo === "removed while leaving" ? guard.write("/menus") : undefined;
    if (leaving) {
      const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
      await expect.poll(() => question.open).toBe(true);
    }
    if (changeTo === "view-only") screen.readOnly = true;
    else {
      const data = liveFixture();
      await replace({ ...data, departments: data.departments.slice(1) });
    }
    const refusalMessage = () => tableRefusal(screen)?.message;
    await expect
      .poll(refusalMessage)
      .toBe(
        changeTo === "view-only"
          ? "You don't have permission to edit this period."
          : "This period is no longer available.",
      );
    expect(table(screen)!.closest("[hidden]")).toBeNull();
    expect(dialogOf(screen)).toBeNull();
    expect(leave.isDirty()).toBe(false);
    if (leaving) {
      expect(await leaving).toBe("stale");
      screen.api.rereadWatches();
    }
    await expect.poll(() => location.pathname).toBe("/periods");
    if (changeTo === "view-only") {
      screen.readOnly = false;
      await screen.updateComplete;
      expect(tableRefusal(screen)).toBeNull();
      expect(editRow(screen).getAttribute("href")).toBe("/periods/period/p1");
    }
  },
);

it("a live change to another department preserves the retained dirty period dialog", async () => {
  const { app, screen, replace, staged } = await live();
  const dialog = await staged();
  const data = liveFixture();
  await replace({ ...data, departments: data.departments.slice(0, 1) });
  expect(dialogOf(screen)).toBe(dialog);
  expect(nameField(dialog).value).toBe("Staged lunch");
  expect(app.leave.coordinator.isDirty()).toBe(true);
});

it("Cancel asks before discarding the period page draft and returns to the list", async () => {
  const { app, screen, staged } = await live();
  const dialog = await staged();
  dialog.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
  await app.updateComplete;
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => dialogOf(screen)).toBeNull();
  expect(location.pathname).toBe("/periods");
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("a late period save cannot revive the removed department's retained dialog", async () => {
  let finish!: () => void;
  const { app, screen, writes, replace, staged } = await live(
    () =>
      new Promise<void>((done) => {
        finish = done;
      }),
  );
  const dialog = await staged();
  submit(dialog);
  await expect.poll(() => writes.length).toBe(1);
  const data = liveFixture();
  await replace({ ...data, departments: data.departments.slice(1) });
  finish();
  await new Promise((done) => setTimeout(done, 0));
  await screen.updateComplete;
  expect(dialog.isConnected).toBe(false);
  expect(dialogOf(screen)).toBeNull();
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("editing a period marks the colours its department's other periods use, never its own", async () => {
  const data = model();
  data.departments[0]!.periods = [
    { ...lunch(), colour: "red" },
    { ...lunch(), id: "p2", name: "Dinner", colour: "red" },
    { ...lunch(), id: "p3", name: "Brunch", colour: "blue" },
  ];
  const el = await mount((async () => structuredClone(data)) as DashboardRequest);
  const dialog = await edit(el, "p1");
  const chooser = dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
    "wt-colour-chooser[name=colour]",
  )!;
  const marks = Object.fromEntries(chooser.choices.map((c) => [c.value, c.usedBy ?? []]));
  expect(marks.red).toEqual(["Dinner"]);
  expect(marks.blue).toEqual(["Brunch"]);
  expect(checkedColour(dialog)).toBe("red");
});

it("a list redraw that changes neither the periods nor the period edited hands the dialog the same colour arrays", async () => {
  const data = model();
  data.departments[0]!.periods = [lunch(), { ...lunch(), id: "p2", name: "Dinner", colour: "red" }];
  const el = await mount((async () => structuredClone(data)) as DashboardRequest);
  const dialog = await edit(el, "p1");
  const chooser = () =>
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
      "wt-colour-chooser[name=colour]",
    )!;
  const users = dialog.colourUsers;
  const choices = chooser().choices;
  el.requestUpdate();
  await el.updateComplete;
  await dialog.updateComplete;
  expect(dialog.colourUsers).toBe(users);
  expect(chooser().choices).toBe(choices);
  data.departments[0]!.periods[1]!.colour = "blue";
  el.api.rereadWatches();
  await expect.poll(() => dialog.colourUsers).not.toBe(users);
  expect(dialog.colourUsers).toEqual([{ name: "Dinner", colour: "blue" }]);
});

it("a list redraw hands a dialog asking for the department the same department list", async () => {
  const el = await mount((async () => twoDepartments()) as DashboardRequest);
  const dialog = await edit(el);
  const departments = dialog.departments;
  const users = dialog.colourUsers;
  el.requestUpdate();
  await el.updateComplete;
  expect(dialog.departments).toBe(departments);
  expect(dialog.colourUsers).toBe(users);
});

it.each(["new", "p1", "missing"])(
  "opens a direct period page or cleans an unknown address (%s)",
  async (id) => {
    if (id === "missing") await page.viewport(390, 800);
    history.replaceState(
      {},
      "",
      id === "new" ? "/periods/view/new?keep=yes" : `/periods/period/${id}?keep=yes`,
    );
    const el = await mount();
    if (id === "missing") {
      await expect.poll(() => location.pathname).toBe("/periods");
      expect(dialogOf(el)).toBeNull();
      const notice = () => tableRefusal(el);
      expect(notice()?.message).toBe("This period is no longer available.");
      expect(notice()).toBeVisible();
      expect(notice()?.parentElement?.slot).toBe("row-refusal");
      await userEvent.click(notice()!.shadowRoot!.querySelector("wt-icon-button")!);
      await expect.poll(notice).toBeNull();
    } else {
      await expect.poll(() => dialogOf(el)).not.toBeNull();
      expect(dialogOf(el)!.period?.id ?? "new").toBe(id);
    }
    expect(location.search).toBe("?keep=yes");
  },
);
it("floats a saved period refusal below the first department's headings when it is empty", async () => {
  await page.viewport(1440, 800);
  history.replaceState({}, "", "/periods/period/missing");
  const data = twoDepartments();
  data.departments[0]!.periods = [];
  const el = await mount((async () => data) as DashboardRequest);
  await expect.poll(() => location.pathname).toBe("/periods");
  const grid = table(el)!.shadowRoot!;
  const firstDepartment = grid.querySelector('tr[data-row-key="department:restaurant"]')!;
  expect(firstDepartment.textContent).toContain("No periods");
  const headings = grid.querySelector("tr[data-repeated-headings]")!;
  expect(headings.previousElementSibling?.getAttribute("data-row-key")).toBe(
    "department:restaurant",
  );
  const notice = tableRefusal(el)!;
  expect(notice).toBeVisible();
  await expect
    .poll(() => notice.getBoundingClientRect().top - headings.getBoundingClientRect().bottom)
    .toBeCloseTo(0, 0);
  await userEvent.click(notice.shadowRoot!.querySelector("wt-icon-button")!);
  await expect.poll(() => tableRefusal(el)).toBeNull();
  await expect
    .poll(() =>
      grid
        .querySelector('tr[data-row-key="department:restaurant"]')
        ?.nextElementSibling?.getAttribute("data-row-key"),
    )
    .toBe("department:bar");
});

it("shows the saved period refusal when there are no departments to list", async () => {
  history.replaceState({}, "", "/periods/period/missing");
  const data = { ...model(), departments: [] };
  const el = document.createElement("periods-list");
  el.api = new OpeningHoursApi(withPaintedIn((async () => data) as DashboardRequest));
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await expect.poll(() => location.pathname).toBe("/periods");
  const banner = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>("wt-banner");
  expect(banner?.message).toBe("This period is no longer available.");
  expect(banner).toBeVisible();
});

it.each(["/periods/period/p1", "/periods/view/new"])("a viewer cannot open %s", async (path) => {
  history.replaceState({}, "", path);
  const el = await mount(undefined, true);
  await expect.poll(() => location.pathname).toBe("/periods");
  expect(dialogOf(el)).toBeNull();
  const refusal = tableRefusal(el);
  if (path.endsWith("/p1")) {
    expect(refusal?.message).toBe("You don't have permission to edit this period.");
    expect(refusal?.parentElement?.slot).toBe("row-refusal");
    expect(refusal).toBeVisible();
    const headings = table(el)!.shadowRoot!.querySelector("tr[data-repeated-headings]")!;
    await expect
      .poll(() => refusal!.getBoundingClientRect().top)
      .toBeGreaterThanOrEqual(headings.getBoundingClientRect().bottom - 0.5);
  } else {
    expect(refusal).toBeNull();
  }
});

it("returns an open period page to its list when access becomes view-only", async () => {
  const el = await mount();
  await edit(el, "p1");
  el.readOnly = true;
  await el.updateComplete;
  await expect.poll(() => location.pathname).toBe("/periods");
  expect(dialogOf(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("a.parent")).toBeNull();
  expect(table(el)!.closest("[hidden]")).toBeNull();
  expect(tableRefusal(el)?.message).toBe("You don't have permission to edit this period.");
});
it("Edit opens the period once and Back focuses its menu", async () => {
  history.replaceState({}, "", "/periods");
  const el = await mount();
  const menu = editRow(el).closest("tr")!.querySelector("wt-row-actions")!;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  await userEvent.click(trigger);
  await userEvent.click(menu.querySelector("[data-test=edit-period]")!);
  await expect.poll(() => dialogOf(el)?.period?.id).toBe("p1");
  expect(location.pathname).toBe("/periods/period/p1");
  expect(push).toHaveBeenCalledTimes(1);
  history.back();
  await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
  expect(location.pathname).toBe("/periods");
});
it.each(["Save", "Cancel", "Back"])(
  "%s returns to the preceding list entry and focuses the period link",
  async (action) => {
    history.replaceState({ listEntry: true }, "", "/periods");
    const el = await mount();
    const opener = editRow(el);
    const editor = await edit(el, "p1");
    history.replaceState({ ...history.state, listEntry: false }, "");
    const replace = vi.spyOn(history, "replaceState");
    const push = vi.spyOn(history, "pushState");
    try {
      if (action === "Save") {
        await change(editor, "name", "Late lunch");
        submit(editor);
      } else if (action === "Cancel") await editor.requestClose();
      else history.back();
      await expect.poll(() => location.pathname).toBe("/periods");
      expect(dialogOf(el)).toBeNull();
      expect(history.state.listEntry).toBe(true);
      expect(replace).not.toHaveBeenCalled();
      await expect.poll(() => table(el)!.shadowRoot!.activeElement).toBe(opener);
      expect(push).not.toHaveBeenCalled();
    } finally {
      replace.mockRestore();
      push.mockRestore();
    }
  },
);

it.each(["Save", "Cancel"])("%s clears a copied period address in place", async (action) => {
  history.replaceState({}, "", "/periods/period/p1?keep=yes");
  const el = await mount();
  const editor = dialogOf(el)!;
  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => replace.mockRestore());
  if (action === "Save") {
    await change(editor, "name", "Late lunch");
    submit(editor);
  } else await editor.requestClose();
  await expect.poll(() => dialogOf(el)).toBeNull();
  expect(location.pathname + location.search).toBe("/periods?keep=yes");
  expect(replace).toHaveBeenCalledTimes(1);
});

it("Ctrl-click leaves the Periods breadcrumb to the browser and keeps the editor open", async () => {
  const el = await mount();
  const editor = await edit(el, "p1");
  const link = el.shadowRoot!.querySelector<HTMLAnchorElement>("a.parent")!;
  expect(link.pathname).toBe("/periods");
  const prevented: boolean[] = [];
  const record = (event: MouseEvent) => {
    prevented.push(event.defaultPrevented);
    event.preventDefault();
  };
  window.addEventListener("click", record, { once: true });
  try {
    link.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, composed: true, ctrlKey: true }),
    );
    expect(prevented).toEqual([false]);
    await el.updateComplete;
    expect(location.pathname).toBe("/periods/period/p1");
    expect(dialogOf(el)).toBe(editor);
  } finally {
    window.removeEventListener("click", record);
  }
});

it("wraps a long single-word period heading within a phone's page", async () => {
  const old = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const data = model();
    data.departments[0]!.periods[0]!.name = "EveningServiceWithWelcomeDrinksAndThreeCourseDinner";
    const el = await mount((async () => data) as DashboardRequest);
    await userEvent.click(editRow(el));
    await expect.poll(() => dialogOf(el)?.period?.id).toBe("p1");
    const heading = el.shadowRoot!.querySelector("h1")!;
    expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth);
    expect(heading.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
  } finally {
    await page.viewport(...old);
  }
});

it("hides the online choice before ordering opens even with saved collection settings", async () => {
  const el = await mount((async () => ({
    ...model(),
    collectionDepartmentId: "restaurant",
  })) as DashboardRequest);
  const dialog = await edit(el, "p1");
  expect(dialog.shadowRoot!.querySelector('[name="onlineMenu"]')).toBeNull();
});

it("hides Online menu in Restaurant when Bar takes collections", async () => {
  collection.available = true;
  onTestFinished(() => {
    collection.available = false;
  });
  const el = await mount((async () => ({
    ...twoDepartments(),
    collectionDepartmentId: "bar",
  })) as DashboardRequest);
  const dialog = await edit(el, "p1");
  expect(dialog.shadowRoot!.querySelector('[name="onlineMenu"]')).toBeNull();
});

it("refreshes Last orders for a fixed online menu and drops it when disabled", async () => {
  collection.available = true;
  onTestFinished(() => {
    collection.available = false;
  });
  const reads: (string | null)[] = [];
  const el = await mount((async (url: string) => {
    if (!url.includes("/last-order-choices?"))
      return { ...model(), collectionDepartmentId: "restaurant" };
    reads.push(new URL(url, location.origin).searchParams.get("onlineMenuId"));
    return [];
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "onlineMenu", "drinks");
  await expect.poll(() => reads.at(-1)).toBe("drinks");
  await change(dialog, "onlineMenu", "off");
  await expect.poll(() => reads.at(-1)).toBeNull();
});

it("refreshes Last orders when a terrace menu is chosen and cleared", async () => {
  const data = model();
  data.departments[0]!.zones = [{ id: "outside", name: "Terrace", seasonWeeks: [] }];
  const reads: string[][] = [];
  const el = await mount((async (url: string) => {
    if (!url.includes("/last-order-choices?")) return data;
    reads.push(new URL(url, location.origin).searchParams.getAll("zoneMenu"));
    return [];
  }) as DashboardRequest);
  const dialog = await edit(el, "p1");
  await change(dialog, "zone-outside", "drinks");
  await expect.poll(() => reads.at(-1), { timeout: 1000 }).toEqual(["outside:drinks"]);
  await change(dialog, "menuId", "drinks");
  await expect.poll(() => reads.at(-1)).toEqual([]);
  await change(dialog, "menuId", "lunch");
  await expect.poll(() => reads.at(-1)).toEqual(["outside:drinks"]);
  await change(dialog, "zone-outside", "");
  await expect.poll(() => reads.at(-1)).toEqual([]);
});
