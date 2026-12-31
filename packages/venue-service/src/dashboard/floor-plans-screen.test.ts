import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { applyTokens, NavigationGuard, setHelpMode } from "@waitron/ui";
import { frames } from "@waitron/ui/src/test-helpers.js";
import type { FloorPlanSetsModel } from "../floor-plan-set-types.js";
import { casaMarina } from "./floor-plans-fixture.js";
import { VenueServiceApi } from "./client.js";
import type { FloorPlansScreen } from "./floor-plans-screen.js";
import "./floor-plans-screen.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

const floorTab = "/venue-operations/department/restaurant/view/floor-plans";
const back = encodeURIComponent(floorTab);
const originalUrl = location.href;
const hosts: HTMLElement[] = [];
beforeEach(async () => {
  history.replaceState(null, "", floorTab);
  setLocale("en");
  await page.viewport(1200, 900);
});
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  history.replaceState(null, "", originalUrl);
  setLocale("en");
});

const FLOOR_PLAN_SETS = "/management-api/venue-service/floor-plan-sets";
function withoutFollowers() {
  const model = casaMarina();
  model.departments[0]!.sets[0]!.usedBy[0]!.followsDefault = false;
  return model;
}
type Write = { path: string; method: string; body: unknown };
async function mountScreen(
  options: {
    departmentId?: string;
    readOnly?: boolean;
    types?: () => unknown;
    model?: FloorPlanSetsModel;
    /** Answers a write; a throw is the request's refusal. */
    write?: (write: Write) => unknown;
    /** Answers a read other than the page's own; a throw is the read's failure. */
    read?: (path: string) => unknown;
    /** Answers each of the page's own reads, in place of `model`. */
    page?: () => FloorPlanSetsModel | Promise<FloorPlanSetsModel>;
  } = {},
): Promise<{
  screen: FloorPlansScreen;
  root: ShadowRoot;
  paths: string[];
  writes: Write[];
}> {
  const paths: string[] = [];
  const writes: Write[] = [];
  const request = (async (path: string, method: string, body: unknown, init?: unknown) => {
    if (method !== "GET") {
      writes.push({ path, method, body });
      return options.write?.({ path, method, body });
    }
    paths.push(`${path} ${JSON.stringify(init ?? {})}`);
    if (path.endsWith("/table-types")) return options.types?.() ?? [];
    if (options.read && path !== FLOOR_PLAN_SETS) return options.read(path);
    return options.page?.() ?? options.model ?? casaMarina();
  }) as DashboardRequest;
  const screen = document.createElement("dashboard-floor-plans-screen") as FloorPlansScreen;
  screen.departmentId = options.departmentId ?? "restaurant";
  screen.api = new VenueServiceApi(request);
  screen.readOnly = options.readOnly ?? false;
  applyTokens(screen);
  document.body.append(screen);
  hosts.push(screen);
  const root = screen.shadowRoot!;
  await expect.poll(() => root.querySelector("section .lead")).not.toBeNull();
  return { screen, root, paths, writes };
}

const text = (element: Element) => element.textContent!.replace(/\s+/g, " ").trim();
const section = (root: ShadowRoot, name: string) =>
  root.querySelector("#floor-plans-" + name.toLowerCase())!.closest("section")!;
const grid = (root: ShadowRoot, name = "Restaurant") => section(root, name).querySelector("table")!;
const setHeading = (root: ShadowRoot, id: string) =>
  root
    .querySelector(`wt-row-actions[data-set-id="${id}"]`)!
    .closest("th")!
    .querySelector(".set-title")!;

it("compares each set in a column with zone and period row headers", async () => {
  const { root, paths } = await mountScreen();
  expect(paths).toEqual([
    '/management-api/venue-service/floor-plan-sets {"passive":true}',
    '/management-api/departments/restaurant/table-types {"passive":true}',
  ]);
  expect(root.querySelectorAll("section")).toHaveLength(1);
  expect(
    [...grid(root).querySelectorAll("thead th[scope=col]")].map((heading) =>
      text(heading.querySelector(".set-title") ?? heading),
    ),
  ).toEqual(["Zone", "Standard Default", "Dinner", "Private party"]);
  expect(page.getByRole("columnheader", { name: "Dinner", exact: true }).elements()).toHaveLength(
    1,
  );
  expect(
    page.getByRole("button", { name: "Dinner, Restaurant: Actions", exact: true }).elements(),
  ).toHaveLength(1);
  const rows = [...grid(root).tBodies[0]!.rows];
  expect(rows.map((row) => text(row.querySelector("th[scope=row]")!))).toEqual([
    "Periods",
    "Inside",
    "Terrace",
  ]);
  expect(rows.map((row) => [...row.querySelectorAll("td")].map(text))).toEqual([
    ["Lunch", "Dinner", "Not used"],
    ["12 on the plan", "11 on the plan", "4 on the plan · 7 spare"],
    ["10 on the plan · 6 spare", "8 on the plan · 8 spare", "None on the plan · 16 spare"],
  ]);
  expect(rows[0]!.querySelector("a[data-colour=blue], a [data-colour=blue]")).not.toBeNull();
  expect(rows[0]!.querySelector("a")?.getAttribute("href")).toBe(
    "/venue-operations/department/restaurant/view/periods/period/lunch",
  );
  expect(rows[0]!.cells[2]!.querySelector("a")?.getAttribute("href")).toBe(
    "/venue-operations/department/restaurant/view/periods/period/dinner-period",
  );
  const cell = rows[2]!.cells[2]!.querySelector("a")!;
  expect(cell.getAttribute("href")).toBe(`/floor-plan/set/dinner/zone/terrace?back=${back}`);
  expect(cell.getAttribute("aria-label")).toBe(
    "Restaurant, Terrace, Dinner: 8 on the plan · 8 spare",
  );
  expect(rows[1]!.cells[1]!.querySelector("a")?.getAttribute("href")).toBe(
    `/floor-plan/set/standard/zone/inside?back=${back}`,
  );
  expect(cell.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
  expect(cell.getBoundingClientRect().width).toBeGreaterThan(rows[2]!.cells[2]!.clientWidth - 2);
  expect(root.querySelector(".lead wt-help-tooltip")?.getAttribute("guide-href")).toBe(
    "/help/en/table-service#floor-plan-sets",
  );
  expect(root.querySelector<HTMLElement>(".lead")?.innerText.trim()).toBe(
    "Each period uses its department's default set unless you choose another for it on Periods.",
  );
  expect(
    root.querySelector('a[href="/venue-operations/department/restaurant/view/periods"]')
      ?.textContent,
  ).toBe("Periods");
  expect(root.querySelector("wt-data-table")).toBeNull();
});

it("says a layout places no table when the zone has tables but none counts as spare", async () => {
  const model = casaMarina();
  model.departments[1]!.zones[0]!.tableCount = 2;
  const { root } = await mountScreen({ model });
  const count = grid((await mountScreen({ departmentId: "bar", model })).root, "Bar").tBodies[0]!
    .rows[1]!.cells[1]!;
  expect(text(count)).toBe("None on the plan");
  expect(count.querySelector(".count")?.classList.contains("muted")).toBe(true);
  expect(
    grid(root)
      .querySelector('a[href*="/standard/zone/inside"] .count')
      ?.classList.contains("muted"),
  ).toBe(false);
});

it("keeps the first set and a zone with no tables reachable, but excludes a department with no table-service zones", async () => {
  const model = casaMarina();
  model.departments.push({
    id: "counter",
    name: "Counter kitchen",
    zones: [],
    sets: [{ id: "unused", name: "Existing", isDefault: true, usedBy: [], layouts: [] }],
  });
  const { root } = await mountScreen({ model });
  const counter = section((await mountScreen({ departmentId: "counter", model })).root, "counter");
  expect(counter?.textContent ?? "").toContain("Counter kitchen has no table-service zones");
  expect(text(counter.querySelector('a[href="/venue-operations/department/counter"]')!)).toBe(
    "Change how its orders start",
  );
  expect(counter.querySelector("table, wt-button, wt-row-actions")).toBeNull();
  expect(counter.textContent).not.toContain("Existing");
  const deli = section((await mountScreen({ departmentId: "deli" })).root, "Deli");
  expect(text(deli)).toContain("No sets yet. Add one to place this department's tables.");
  expect(deli.querySelector("[data-test=add-set]")).not.toBeNull();
  const bar = grid((await mountScreen({ departmentId: "bar" })).root, "Bar");
  expect(
    text(
      bar.querySelector(
        'a[href="/floor-plan/set/bar-standard/zone/bar-zone?back=%2Fvenue-operations%2Fdepartment%2Fbar%2Fview%2Ffloor-plans"]',
      )!,
    ),
  ).toBe("No tables yet");
  expect(root.querySelector("[data-set-id=standard]")?.getAttribute("label")).toBe(
    "Standard, Restaurant: Actions",
  );
  expect(bar.querySelector("[data-set-id=bar-standard]")?.getAttribute("label")).toBe(
    "Standard, Bar: Actions",
  );
  expect(
    section(root, "Restaurant").querySelector("[data-test=add-set]")?.getAttribute("icon"),
  ).toBeNull();
});

it("gives a venue.view reader the Periods list link and plain grid values", async () => {
  const model = casaMarina();
  model.departments[2]!.zones = [];
  const { root } = await mountScreen({ readOnly: true, model });
  expect(root.querySelector("[data-test=add-set], wt-row-actions")).toBeNull();
  expect([...root.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual([
    "/venue-operations/department/restaurant/view/periods",
  ]);
  expect(text(grid(root).tBodies[0]!.rows[2]!.cells[2]!)).toBe("8 on the plan · 8 spare");
  expect(text(grid(root).tBodies[0]!.rows[0]!.cells[2]!)).toBe("Dinner");
  expect(
    section((await mountScreen({ departmentId: "deli", model, readOnly: true })).root, "Deli")
      .textContent,
  ).toContain("Deli has no table-service zones");
});

it("keeps the named help button in the tab introduction when help mode is on", async () => {
  const { root } = await mountScreen();
  setHelpMode(true);
  onTestFinished(() => setHelpMode(false));
  const help = root.querySelector("wt-help-tooltip")!;
  await help.updateComplete;
  const button = help.shadowRoot!.querySelector("button")!;
  expect(help.closest(".lead")).not.toBeNull();
  await expect.element(button).toBeVisible();
  expect(button.getAttribute("aria-label")).toBe("About floor plan sets");
});

it.each(["empty venue", "no selection"])(
  "shows no sets without a department (%s)",
  async (reason) => {
    const screen = document.createElement("dashboard-floor-plans-screen") as FloorPlansScreen;
    if (reason === "empty venue") screen.departmentId = "restaurant";
    screen.api = new VenueServiceApi((async () =>
      reason === "empty venue" ? { departments: [] } : casaMarina()) as DashboardRequest);
    document.body.append(screen);
    hosts.push(screen);
    await expect
      .poll(() => screen.shadowRoot!.querySelector("section, [data-test=no-departments]"))
      .not.toBeNull();
    expect(screen.shadowRoot!.querySelector("section")).toBeNull();
    await expect
      .poll(
        () =>
          screen.shadowRoot!.querySelector("[data-test=no-departments] [role=status]")?.textContent,
      )
      .toBe("No departments yet. Add one in Departments.");
  },
);

it("shows placeholders during the first read", async () => {
  const screen = document.createElement("dashboard-floor-plans-screen");
  screen.departmentId = "restaurant";
  let finish!: (value: FloorPlanSetsModel) => void;
  const pending = new Promise<FloorPlanSetsModel>((resolve) => {
    finish = resolve;
  });
  screen.api = new VenueServiceApi(((path: string) =>
    path.endsWith("/table-types") ? Promise.resolve([]) : pending) as DashboardRequest);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  document.body.append(screen);
  hosts.push(screen);
  await screen.updateComplete;
  const root = screen.shadowRoot!;
  expect(root.querySelector("h1")).toBeNull();
  expect(root.querySelector("wt-placeholder")).toBeNull();
  await vi.advanceTimersByTimeAsync(300);
  expect(root.querySelectorAll("wt-placeholder").length).toBeGreaterThan(1);
  vi.useRealTimers();
  expect(root.querySelector("section .lead, [data-test=read-error]")).toBeNull();
  finish(casaMarina());
  await expect.poll(() => root.querySelector("table")).not.toBeNull();
  expect(root.querySelector("wt-placeholder")).toBeNull();
});

it("keeps the read notice and last counts through Try again, then clears only the read error", async () => {
  let nextRead: () => FloorPlanSetsModel | Promise<FloorPlanSetsModel> = withoutFollowers;
  const { screen, root, paths } = await mountScreen({
    page: () => nextRead(),
    write: () => {
      throw Object.assign(new Error("gone"), { code: "floor_plan_set.not_found", params: {} });
    },
  });
  root
    .querySelector<HTMLElement>(
      'wt-row-actions[data-set-id="dinner"] [data-test=make-default-set]',
    )!
    .click();
  await expect
    .poll(() => root.querySelector("wt-banner")?.message)
    .toBe("This set no longer exists.");
  nextRead = () => {
    throw { code: "connection.failed" };
  };
  screen.api.rereadFloorPlanSets();
  const noticeSelector = "[data-test=read-error]";
  await expect
    .poll(() => root.querySelector(`${noticeSelector} [role=alert]`)?.textContent?.trim())
    .toBe("Can't reach the box.");
  const notice = root.querySelector(noticeSelector)!;
  expect(notice.querySelector("[role=alert] wt-button")).toBeNull();
  expect(root.querySelector("h1")).toBeNull();
  expect(text(grid(root).tBodies[0]!.rows[2]!.cells[2]!)).toBe("8 on the plan · 8 spare");
  let finish!: (value: FloorPlanSetsModel) => void;
  nextRead = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  const reread = vi.spyOn(screen.api, "rereadFloorPlanSets");
  await userEvent.click(page.getByRole("button", { name: "Try again" }));
  expect(reread).toHaveBeenCalledTimes(1);
  await expect.poll(() => paths.length).toBe(6);
  expect(root.querySelector(noticeSelector)).toBe(notice);
  expect(notice.getBoundingClientRect().height).toBeGreaterThan(0);
  finish(casaMarina());
  await expect.poll(() => root.querySelector(noticeSelector)).toBeNull();
  expect(root.querySelector("wt-banner")?.message).toBe("This set no longer exists.");
  expect(text(grid(root).tBodies[0]!.rows[2]!.cells[2]!)).toBe("8 on the plan · 8 spare");
});

it("speaks Spanish", async () => {
  setLocale("es");
  const { root } = await mountScreen();
  expect(root.querySelector(".lead a")?.textContent).toBe("Periodos");
  expect(text(root.querySelector("[data-test=add-set]")!)).toBe(
    VENUE_SERVICE_STRINGS.es["floor_plans.add_set"],
  );
  expect(root.querySelector("wt-help-tooltip")?.getAttribute("guide-href")).toBe(
    "/help/es/table-service#floor-plan-sets",
  );
  const rows = grid(root).tBodies[0]!.rows;
  expect(text(rows[0]!.cells[0]!)).toBe("Periodos");
  expect(text(setHeading(root, "standard"))).toBe("Standard Predeterminado");
  expect(text(rows[0]!.cells[3]!)).toBe(VENUE_SERVICE_STRINGS.es["floor_plans.not_used"]);
  expect(text(rows[1]!.cells[1]!)).toBe("12 en el plano");
  expect(text(rows[2]!.cells[1]!)).toBe("10 en el plano · 6 de reserva");
  expect(text(rows[2]!.cells[3]!)).toBe("Ninguna en el plano · 16 de reserva");
  expect(
    text(
      grid((await mountScreen({ departmentId: "bar" })).root, "Bar").tBodies[0]!.rows[1]!.cells[1]!,
    ),
  ).toBe(VENUE_SERVICE_STRINGS.es["floor_plans.no_tables"]);
  expect(text(section((await mountScreen({ departmentId: "deli" })).root, "Deli"))).toContain(
    VENUE_SERVICE_STRINGS.es["floor_plans.no_sets"],
  );
  expect(root.querySelector("[data-set-id=dinner]")?.getAttribute("label")).toBe(
    "Dinner, Restaurant: Acciones",
  );
});

const menuItems = (root: ShadowRoot, setId: string) => [
  ...root.querySelectorAll<HTMLElement>(`wt-row-actions[data-set-id="${setId}"] :is(wt-button,a)`),
];
const dialogOf = (screen: FloorPlansScreen) =>
  screen.shadowRoot!.querySelector("dashboard-floor-plan-set-dialog");
async function fill(screen: FloorPlansScreen, name: string, value: string) {
  const dialog = dialogOf(screen)!;
  dialog
    .shadowRoot!.querySelector(`[name=${name}]`)!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
  await dialog.updateComplete;
}
async function saveDialog(screen: FloorPlansScreen) {
  dialogOf(screen)!.shadowRoot!.querySelector<HTMLElement>("[data-test=save-set]")!.click();
}

it("draws Rename in a set's menu in the menu's text colour, and the page's own links in the link colour", async () => {
  const { root } = await mountScreen();
  const resolved = (token: string) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${token})`;
    root.append(probe);
    return getComputedStyle(probe).color;
  };
  const menuText = resolved("--wt-color-text");
  const link = resolved("--wt-color-primary-text");
  expect(menuText).not.toBe(link);
  expect(menuItems(root, "dinner")[0]!.matches("a[data-test=rename-set]")).toBe(true);
  expect(getComputedStyle(menuItems(root, "dinner")[0]!).color).toBe(menuText);
  expect(getComputedStyle(root.querySelector(".lead a[href]")!).color).toBe(link);
});

it("Add set for a department with no set sends no fromSetId, then reads the page again", async () => {
  const { screen, paths, writes } = await mountScreen({
    departmentId: "deli",
    write: () => ({ setId: "new" }),
  });
  expect(dialogOf(screen)).toBeNull();
  section(screen.shadowRoot!, "Deli").querySelector<HTMLElement>("[data-test=add-set]")!.click();
  await screen.updateComplete;
  expect(dialogOf(screen)!.mode).toBe("add");
  expect(dialogOf(screen)!.shadowRoot!.querySelector("wt-modal")?.heading).toBe(
    "Add a set to Deli",
  );
  expect(dialogOf(screen)!.shadowRoot!.querySelector("[name=departmentId]")).toBeNull();
  expect(dialogOf(screen)!.shadowRoot!.querySelector("[name=fromSetId]")).toBeNull();
  await fill(screen, "name", "Standard");
  await saveDialog(screen);
  await expect.poll(() => dialogOf(screen)).toBeNull();
  expect(writes).toEqual([
    {
      path: "/management-api/venue-service/floor-plan-sets",
      method: "POST",
      body: { departmentId: "deli", name: "Standard" },
    },
  ]);
  await expect.poll(() => paths.length).toBe(4);
});

it("Add set for Restaurant starts from its default set", async () => {
  const { screen, writes } = await mountScreen({ write: () => ({ setId: "new" }) });
  section(screen.shadowRoot!, "Restaurant")
    .querySelector<HTMLElement>("[data-test=add-set]")!
    .click();
  await screen.updateComplete;
  expect(dialogOf(screen)!.shadowRoot!.querySelector("wt-modal")?.heading).toBe(
    "Add a set to Restaurant",
  );
  const from =
    dialogOf(screen)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=fromSetId]",
    )!;
  expect(from.value).toBe("standard");
  await fill(screen, "name", "Brunch");
  await saveDialog(screen);
  await expect.poll(() => dialogOf(screen)).toBeNull();
  expect(writes.map(({ body }) => body)).toEqual([
    { departmentId: "restaurant", name: "Brunch", fromSetId: "standard" },
  ]);
});

it("keeps the Add set draft while a live refresh makes the department unavailable", async () => {
  let model = casaMarina();
  const { screen, root, writes } = await mountScreen({ page: () => model });
  section(root, "Restaurant").querySelector<HTMLElement>("[data-test=add-set]")!.click();
  await screen.updateComplete;
  const dialog = dialogOf(screen)!.shadowRoot!;
  await fill(screen, "name", "Brunch");
  model = casaMarina();
  model.departments[0]!.zones = [];
  screen.api.rereadFloorPlanSets();
  await expect
    .poll(() => section(root, "Restaurant").querySelector("[data-test=add-set]"))
    .toBeNull();
  expect(dialog.querySelector("wt-input")!.value).toBe("Brunch");
  expect(dialog.querySelector("wt-modal")!.heading).toBe("Add a set to Restaurant");
  expect(dialog.querySelector("wt-form-actions")!.error).toContain("no table-service zones");
  expect(
    dialog.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save-set]")!.disabled,
  ).toBe(true);
  await saveDialog(screen);
  expect(writes).toEqual([]);
  model = casaMarina();
  model.departments.shift();
  screen.api.rereadFloorPlanSets();
  await expect
    .poll(() => dialog.querySelector("wt-form-actions")!.error)
    .toBe("This department no longer exists.");
  expect(dialog.querySelector("wt-input")!.value).toBe("Brunch");
  model = casaMarina();
  screen.api.rereadFloorPlanSets();
  await expect.poll(() => dialog.querySelector("wt-form-actions")!.error).toBe("");
  await saveDialog(screen);
  await expect.poll(() => dialogOf(screen)).toBeNull();
  expect(writes.map(({ body }) => body)).toEqual([
    { departmentId: "restaurant", name: "Brunch", fromSetId: "standard" },
  ]);
});

it("opens the saved set from its address without a second history entry", async () => {
  history.replaceState(
    null,
    "",
    "/venue-operations/department/bar/view/floor-plans/rename/bar-standard",
  );
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  const { screen } = await mountScreen({ departmentId: "bar" });
  expect(dialogOf(screen)?.set?.id).toBe("bar-standard");
  expect(push).not.toHaveBeenCalled();
});

it.each([
  ["missing", "This set no longer exists."],
  ["viewer", "You don't have permission to rename this set."],
  ["no zones", "This department has no table-service zones."],
])("clears a refused Rename link (%s)", async (reason, message) => {
  const model = casaMarina();
  if (reason === "no zones") model.departments[0]!.zones = [];
  history.replaceState(
    null,
    "",
    `${floorTab}/rename/` + (reason === "missing" ? "gone" : "dinner") + "?x=y#here",
  );
  const { screen, root } = await mountScreen({ model, readOnly: reason === "viewer" });
  expect(location.pathname + location.search + location.hash).toBe(`${floorTab}?x=y#here`);
  expect(dialogOf(screen)).toBeNull();
  expect(root.querySelector("wt-banner")?.message).toBe(message);
});

it("Rename… and Copy… send the set's routes", async () => {
  const { screen, root, writes } = await mountScreen({ write: () => ({ setId: "new" }) });
  const rename = menuItems(root, "dinner")[0]!;
  expect(rename.getAttribute("href")).toBe(`${floorTab}/rename/dinner`);
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  rename.click();
  await expect.poll(() => location.pathname).toBe(`${floorTab}/rename/dinner`);
  expect(push).toHaveBeenCalledTimes(1);
  await expect.poll(() => dialogOf(screen)?.mode).toBe("rename");
  await fill(screen, "name", "Evening");
  await saveDialog(screen);
  await expect.poll(() => dialogOf(screen)).toBeNull();
  await expect.poll(() => location.pathname).toBe(floorTab);
  menuItems(root, "dinner")[1]!.click();
  await screen.updateComplete;
  expect(dialogOf(screen)!.mode).toBe("copy");
  await fill(screen, "name", "Party");
  await saveDialog(screen);
  await expect.poll(() => dialogOf(screen)).toBeNull();
  expect(writes).toEqual([
    {
      path: "/management-api/venue-service/floor-plan-sets/dinner",
      method: "PATCH",
      body: { name: "Evening" },
    },
    {
      path: "/management-api/venue-service/floor-plan-sets/dinner/copy",
      method: "POST",
      body: { name: "Party" },
    },
  ]);
});

it("keeps the dialog open and marks Name when the name is taken", async () => {
  const { screen, root } = await mountScreen({
    write: () => {
      throw Object.assign(new Error("taken"), {
        code: "floor_plan_set.name_taken",
        params: { departmentId: "restaurant", name: "Standard" },
      });
    },
  });
  menuItems(root, "dinner")[1]!.click();
  await screen.updateComplete;
  await fill(screen, "name", "Standard");
  await saveDialog(screen);
  const dialog = dialogOf(screen)!;
  await expect
    .poll(
      () =>
        dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.error,
    )
    .toBe("Another set of this department already has this name.");
  expect(dialog.busy).toBe(false);
});

it("offers Make default and Delete… on a set that is not the default, and neither on the default", async () => {
  const { root } = await mountScreen();
  expect(menuItems(root, "standard").map((item) => text(item))).toEqual(["Rename…", "Copy…"]);
  expect(menuItems(root, "dinner").map((item) => text(item))).toEqual([
    "Rename…",
    "Copy…",
    "Make default…",
    "Delete…",
  ]);
  expect(
    menuItems((await mountScreen({ departmentId: "bar" })).root, "bar-standard").map((item) =>
      text(item),
    ),
  ).toEqual(["Rename…", "Copy…"]);
});

function askDefault(root: ShadowRoot) {
  root
    .querySelector<HTMLElement>(
      'wt-row-actions[data-set-id="dinner"] [data-test=make-default-set]',
    )!
    .click();
}

const defaultDialog = (root: ShadowRoot) =>
  root.querySelector("dashboard-floor-plan-default-confirmation")?.shadowRoot ?? null;

it("joins both lists of periods in Galician before changing the default", async () => {
  setLocale("gl-ES");
  const model = casaMarina();
  model.departments[0]!.sets[0]!.usedBy.unshift(
    { id: "bar-period", name: "Bar", colour: "blue", followsDefault: true },
    { id: "breakfast", name: "Breakfast", colour: "blue", followsDefault: false },
  );
  const { root } = await mountScreen({ page: () => model });
  askDefault(root);
  await expect.poll(() => defaultDialog(root)?.querySelectorAll("p").length).toBe(2);
  const paragraphs = [...defaultDialog(root)!.querySelectorAll("p")].map(text);
  expect(paragraphs[0]).toContain("«Bar» e «Lunch»");
  expect(paragraphs[1]).toContain("«Breakfast» e «Dinner»");
});

it("asks before moving followers and saves once on confirmation", async () => {
  let model = casaMarina();
  let readFails = false;
  model.departments[0]!.sets[0]!.usedBy.unshift(
    { id: "bar-period", name: "Bar", colour: "blue", followsDefault: true },
    { id: "breakfast", name: "Breakfast", colour: "blue", followsDefault: false },
  );
  const { root, writes, paths } = await mountScreen({
    write: () => {
      const sets = model.departments[0]!.sets;
      sets[0]!.isDefault = false;
      sets[1]!.isDefault = true;
      sets[1]!.usedBy.push(...sets[0]!.usedBy.filter((period) => period.followsDefault));
      sets[0]!.usedBy = sets[0]!.usedBy.filter((period) => !period.followsDefault);
      model = structuredClone(model);
      readFails = true;
      return undefined;
    },
    page: () => {
      if (readFails) throw new Error("offline after saving");
      return model;
    },
  });
  askDefault(root);
  expect(writes).toEqual([]);
  await expect
    .element(page.getByRole("dialog", { name: "Make Dinner the default?" }))
    .toBeVisible();
  const dialog = defaultDialog(root)!;
  expect([...dialog.querySelectorAll("p")].map(text)).toEqual([
    'The periods "Bar" and "Lunch" follow the default, so from their next service the till puts free tables where Dinner has them.',
    'The periods "Breakfast" and "Dinner" keep the sets chosen for them.',
  ]);
  expect([...dialog.querySelectorAll("p:first-of-type strong")].map(text)).toEqual([
    '"Bar"',
    '"Lunch"',
  ]);
  await userEvent.click(page.getByRole("button", { name: "Make Dinner the default" }));
  await expect.poll(() => writes.length).toBe(1);
  expect(writes).toEqual([
    { path: `${FLOOR_PLAN_SETS}/dinner/make-default`, method: "POST", body: undefined },
  ]);
  await expect.poll(() => paths.length).toBe(4);
  await expect.element(page.getByRole("button", { name: "Try again" })).toBeVisible();
  expect(defaultDialog(root)).toBeNull();
  readFails = false;
  await userEvent.click(page.getByRole("button", { name: "Try again" }));
  await expect.poll(() => text(setHeading(root, "dinner"))).toBe("Dinner Default");
  expect(text(setHeading(root, "standard"))).toBe("Standard");
});

it("saves immediately and reports a refusal on the page when no period follows", async () => {
  const { root: immediate, writes } = await mountScreen({ model: withoutFollowers() });
  askDefault(immediate);
  expect(writes).toEqual([
    { path: `${FLOOR_PLAN_SETS}/dinner/make-default`, method: "POST", body: undefined },
  ]);
  expect(defaultDialog(immediate)).toBeNull();
  immediate.host.remove();
  const model = withoutFollowers();
  model.departments.reverse();
  const { screen, root } = await mountScreen({
    model,
    write: () => {
      throw Object.assign(new Error("gone"), { code: "floor_plan_set.not_found", params: {} });
    },
  });
  const body = grid(root).tBodies[0]!;
  await frames(2);
  const rowOffset = () => body.getBoundingClientRect().top - screen.getBoundingClientRect().top;
  const top = rowOffset();
  askDefault(root);
  await expect
    .poll(() => body.querySelector("wt-banner")?.message)
    .toBe("This set no longer exists.");
  expect(root.querySelectorAll("wt-banner")).toHaveLength(1);
  expect(rowOffset()).toBe(top);
  const boxBounds = body.querySelector("wt-banner")!.getBoundingClientRect();
  expect(boxBounds.left).toBeCloseTo(body.getBoundingClientRect().left, 0);
  expect(boxBounds.right).toBeCloseTo(body.getBoundingClientRect().right, 0);
  expect(body.querySelector("wt-banner")!.getBoundingClientRect().top).toBeCloseTo(
    body.getBoundingClientRect().top + 4,
    0,
  );
  await page.viewport(390, 844);
  await phoneTable(root, "Restaurant");
  const box = root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    'wt-data-table [slot="row-refusal"] wt-banner',
  )!;
  expect(box.message).toBe("This set no longer exists.");
  await userEvent.click(box.shadowRoot!.querySelector("wt-icon-button")!);
  await screen.updateComplete;
  expect(root.querySelector("wt-banner")).toBeNull();
  expect(root.activeElement).toBe(section(root, "Restaurant").querySelector(".department-heading"));
});

it("keeps a confirmation refusal inside the dialog and Cancel sends no further write", async () => {
  const { root, writes } = await mountScreen({
    write: () => {
      throw Object.assign(new Error("gone"), { code: "floor_plan_set.not_found", params: {} });
    },
  });
  askDefault(root);
  await userEvent.click(page.getByRole("button", { name: "Make Dinner the default" }));
  await expect
    .poll(() => defaultDialog(root)?.querySelector("wt-form-actions")?.error)
    .toBe("This set no longer exists.");
  expect(root.querySelector("wt-banner")).toBeNull();
  await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
  await expect.poll(() => defaultDialog(root)).toBeNull();
  expect(writes).toHaveLength(1);
});

it.each(["gone", "already default"])(
  "refreshes the confirmation and closes when the target is %s",
  async (end) => {
    let model = casaMarina();
    const { screen, root, writes } = await mountScreen({ page: () => model });
    askDefault(root);
    await expect
      .element(page.getByRole("dialog", { name: "Make Dinner the default?" }))
      .toBeVisible();
    expect(defaultDialog(root)!.textContent).toContain('The period "Lunch" follows the default');
    expect(defaultDialog(root)!.textContent).toContain(
      'The period "Dinner" keeps the set chosen for it.',
    );
    model = withoutFollowers();
    screen.api.rereadFloorPlanSets();
    await expect.poll(() => defaultDialog(root)?.querySelectorAll("p").length).toBe(1);
    expect(defaultDialog(root)!.textContent).toContain(
      'The periods "Lunch" and "Dinner" keep the sets chosen for them.',
    );
    expect(writes).toEqual([]);
    model = structuredClone(model);
    const sets = model.departments[0]!.sets;
    if (end === "gone") sets.splice(1, 1);
    else {
      sets[0]!.isDefault = false;
      sets[1]!.isDefault = true;
    }
    screen.api.rereadFloorPlanSets();
    await expect.poll(() => defaultDialog(root)).toBeNull();
    expect(writes).toEqual([]);
  },
);

const deleteDialogOf = (screen: FloorPlansScreen) =>
  screen.shadowRoot!.querySelector("dashboard-floor-plan-set-delete-dialog");
const deleteActions = (dialog: NonNullable<ReturnType<typeof deleteDialogOf>>) =>
  dialog.shadowRoot!.querySelector("wt-delete-dialog")!.shadowRoot!;
const dinnerImpact = {
  periods: [{ id: "dinner-period", name: "Dinner" }],
  zonesShowing: [{ id: "inside", name: "Inside" }],
};

it("Delete… reads the impact, offers the default, and deletes with the choice", async () => {
  const { screen, root, writes, paths } = await mountScreen({
    read: () => dinnerImpact,
    write: () => undefined,
  });
  menuItems(root, "dinner")
    .find((item) => text(item) === "Delete…")!
    .click();
  await screen.updateComplete;
  const dialog = deleteDialogOf(screen)!;
  expect(dialog.set).toEqual({ id: "dinner", name: "Dinner" });
  await expect.poll(() => dialog.impact).toEqual(dinnerImpact);
  expect(paths).toContain(`${FLOOR_PLAN_SETS}/dinner/delete-impact {}`);
  await dialog.updateComplete;
  const body = [...dialog.shadowRoot!.querySelectorAll("[data-test=body] p")].map((p) => text(p));
  expect(body).toEqual([
    "Periods that use it: Dinner.",
    "The tables stay: every set shares them.",
    "On the till, today's layout stays in Inside until someone presses Update layout.",
  ]);
  const field =
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=replaceWith]")!;
  expect(field.options).toEqual([
    { value: "", label: "Inherit: Standard", valueLabel: "Standard", inherited: true },
    { value: "private", label: "Private party" },
  ]);
  const button = deleteActions(dialog).querySelector<HTMLElement>("[data-test=delete-confirm]")!;
  expect(text(button)).toBe("Delete");
  button.click();
  await expect.poll(() => deleteDialogOf(screen)).toBeNull();
  expect(writes).toEqual([
    { path: `${FLOOR_PLAN_SETS}/dinner/delete`, method: "POST", body: { replaceWith: null } },
  ]);
  await expect
    .poll(() => paths.filter((path) => path.startsWith(`${FLOOR_PLAN_SETS} `)))
    .toHaveLength(2);
});

it("Delete… says when the impact cannot be read, and reads it again on Try again", async () => {
  let fail = true;
  const { screen, root } = await mountScreen({
    read: () => {
      if (fail) throw new Error("offline");
      return dinnerImpact;
    },
  });
  menuItems(root, "dinner")
    .find((item) => text(item) === "Delete…")!
    .click();
  await screen.updateComplete;
  const dialog = deleteDialogOf(screen)!;
  await expect.poll(() => dialog.readError).toBe("What deleting it changes could not be read.");
  fail = false;
  await dialog.updateComplete;
  deleteActions(dialog).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(() => dialog.impact).toEqual(dinnerImpact);
  expect(dialog.readError).toBe("");
});

it("lets a manager cancel Delete when the preview cannot reach the box", async () => {
  const { screen, root, writes } = await mountScreen({
    read: () => {
      throw Object.assign(new Error("offline"), { code: "connection.failed" });
    },
  });
  menuItems(root, "dinner")
    .find((item) => text(item) === "Delete…")!
    .click();
  await expect.element(page.getByText("Can't reach the box.", { exact: true })).toBeVisible();
  const actions = deleteActions(deleteDialogOf(screen)!);
  expect(actions.querySelector('[data-stage="unreachable"]')).not.toBeNull();
  const confirm = actions.querySelector<HTMLElementTagNameMap["wt-button"]>(
    '[data-test="delete-confirm"]',
  );
  expect(confirm?.disabled).toBe(true);

  await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
  await expect.poll(() => deleteDialogOf(screen)).toBeNull();
  expect(writes).toEqual([]);
});

it("keeps the delete dialog open with the refusal when the delete is refused", async () => {
  const { screen, root } = await mountScreen({
    read: () => dinnerImpact,
    write: () => {
      throw Object.assign(new Error("default"), { code: "floor_plan_set.is_default", params: {} });
    },
  });
  menuItems(root, "dinner")
    .find((item) => text(item) === "Delete…")!
    .click();
  await screen.updateComplete;
  const dialog = deleteDialogOf(screen)!;
  await expect.poll(() => dialog.impact).toEqual(dinnerImpact);
  await dialog.updateComplete;
  deleteActions(dialog).querySelector<HTMLElement>("[data-test=delete-confirm]")!.click();
  await expect.poll(() => dialog.refusal?.code).toBe("floor_plan_set.is_default");
  expect(deleteDialogOf(screen)).toBe(dialog);
  expect(dialog.busy).toBe(false);
});

it("speaks Spanish in the set menu and fits the confirmation action on a phone", async () => {
  setLocale("es");
  await page.viewport(390, 900);
  let model = casaMarina();
  model.departments[0]!.sets[1]!.name = "Summer terrace";
  const { root, screen } = await mountScreen({ page: () => model });
  const phone = await phoneTable(root, "Restaurant");
  const actions = page.getByRole("button", { name: "Summer terrace, Restaurant: Acciones" });
  await actions.click({ timeout: 2000 });
  await expect.element(page.getByRole("link", { name: "Renombrar…" })).toBeVisible();
  expect(menuItems(phone, "dinner")[0]!.getAttribute("href")).toBe(`${floorTab}/rename/dinner`);
  expect(phone.querySelectorAll('tr[aria-level="2"]')).toHaveLength(0);
  expect(menuItems(phone, "dinner").map((item) => text(item))).toEqual([
    VENUE_SERVICE_STRINGS.es["floor_plans.rename"],
    VENUE_SERVICE_STRINGS.es["floor_plans.copy"],
    VENUE_SERVICE_STRINGS.es["floor_plans.make_default"],
    VENUE_SERVICE_STRINGS.es["floor_plans.delete"],
  ]);
  askDefault(phone);
  const heading = VENUE_SERVICE_STRINGS.es["floor_plans.default_heading"].replace(
    "{set}",
    "Summer terrace",
  );
  await expect.element(page.getByRole("dialog", { name: heading })).toBeVisible();
  const dialog = defaultDialog(root)!;
  const [follower, assigned] = [...dialog.querySelectorAll("p")];
  expect(text(follower!)).toMatch(/^El \S+ «Lunch» /);
  expect(text(assigned!)).toMatch(/^El \S+ «Dinner» /);
  const [cancel, confirm] = [...dialog.querySelectorAll("wt-button")];
  expect(text(confirm!)).toBe("Hacer predeterminado");
  expect(confirm!.getBoundingClientRect().height).toBe(cancel!.getBoundingClientRect().height);
  model = structuredClone(model);
  const [standard, dinner] = model.departments[0]!.sets;
  standard!.usedBy.push({ id: "bar", name: "Bar", colour: "blue", followsDefault: true });
  dinner!.usedBy.push({ id: "island", name: "Island", colour: "blue", followsDefault: false });
  screen.api.rereadFloorPlanSets();
  await expect.poll(() => text(follower!)).toMatch(/^Los \S+ «Lunch» y «Bar» /);
  expect(text(assigned!)).toMatch(/^Los \S+ «Dinner» e «Island» /);
});

it("follows the live read while Delete… is open, and closes once the set is gone", async () => {
  let model = casaMarina();
  const { screen, root } = await mountScreen({ read: () => dinnerImpact, page: () => model });
  menuItems(root, "dinner")
    .find((item) => text(item) === "Delete…")!
    .click();
  await screen.updateComplete;
  const dialog = deleteDialogOf(screen)!;
  await expect.poll(() => dialog.impact).toEqual(dinnerImpact);
  model = casaMarina();
  const sets = model.departments[0]!.sets;
  sets[0]!.isDefault = false;
  sets[2]!.isDefault = true;
  sets[2]!.name = "House";
  sets[1]!.name = "Supper";
  screen.api.rereadFloorPlanSets();
  await expect.poll(() => dialog.set?.name).toBe("Supper");
  await dialog.updateComplete;
  const field =
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=replaceWith]")!;
  expect(field.options).toEqual([
    { value: "", label: "Inherit: House", valueLabel: "House", inherited: true },
    { value: "standard", label: "Standard" },
  ]);
  model = casaMarina();
  model.departments[0]!.sets.splice(1, 1);
  screen.api.rereadFloorPlanSets();
  await expect.poll(() => deleteDialogOf(screen)).toBeNull();
  await expect.poll(() => root.querySelector('wt-row-actions[data-set-id="dinner"]')).toBeNull();
  menuItems(root, "private")[0]!.click();
  await expect.poll(() => dialogOf(screen)?.mode).toBe("rename");
});

it("clears a bad Rename link refusal when a department menu opens", async () => {
  history.replaceState(null, "", `${floorTab}/rename/gone`);
  const { root } = await mountScreen();
  expect(root.querySelector("wt-banner")?.message).toBe("This set no longer exists.");
  await page.getByRole("button", { name: "Dinner, Restaurant: Actions", exact: true }).click();
  await expect.poll(() => root.querySelector("wt-banner")).toBeNull();
});

it("clears a Rename address without replacing an open Copy window", async () => {
  const guard = new NavigationGuard(window, { isDirty: () => false, request: vi.fn() });
  onTestFinished(() => guard.dispose());
  const { root, screen } = await mountScreen();
  menuItems(root, "dinner")[1]!.click();
  await screen.updateComplete;
  const copy = dialogOf(screen);
  expect(copy?.mode).toBe("copy");
  await guard.write(`${floorTab}/rename/standard`);
  await expect.poll(() => location.pathname).toBe(floorTab);
  expect(dialogOf(screen)).toBe(copy);
});

it("shows only the latest refusal when Rename and Make default both fail", async () => {
  const guard = new NavigationGuard(window, { isDirty: () => false, request: vi.fn() });
  onTestFinished(() => guard.dispose());
  const { root } = await mountScreen({
    model: withoutFollowers(),
    write: () => {
      throw new Error("failed");
    },
  });
  const messages = () => [...root.querySelectorAll("wt-banner")].map((box) => box.message);
  askDefault(root);
  await expect.poll(messages).toEqual([VENUE_SERVICE_STRINGS.en["menu.save_error"]]);
  await guard.write(`${floorTab}/rename/gone`);
  await expect.poll(messages).toEqual(["This set no longer exists."]);
  askDefault(root);
  await expect.poll(messages).toEqual([VENUE_SERVICE_STRINGS.en["menu.save_error"]]);
});

it("clears a refused Make default once another action begins", async () => {
  const { screen, root } = await mountScreen({
    model: withoutFollowers(),
    write: () => {
      throw Object.assign(new Error("gone"), { code: "floor_plan_set.not_found", params: {} });
    },
  });
  askDefault(root);
  await expect.poll(() => screen.shadowRoot!.querySelector("wt-banner")).not.toBeNull();
  menuItems(root, "dinner")[0]!.click();
  await expect.poll(() => dialogOf(screen)?.mode).toBe("rename");
  expect(screen.shadowRoot!.querySelector("wt-banner")).toBeNull();
});

it("scrolls extra desktop columns inside the department, even with long set names", async () => {
  const model = casaMarina();
  model.departments[0]!.sets.push({
    ...model.departments[0]!.sets[0]!,
    id: "events",
    name: "PrivateEventsOnTheTerraceDuringWeekendLunchAndDinner",
    isDefault: false,
  });
  const { screen, root } = await mountScreen({ model });
  screen.style.maxWidth = "1000px";
  expect(root.querySelector("table")).not.toBeNull();
  const scroller = grid(root).parentElement!;
  expect(screen.clientWidth).toBe(1000);
  expect(scroller.getAttribute("aria-labelledby")).toBe(
    section(root, "Restaurant").querySelector(".lead")!.id,
  );
  expect(scroller.tabIndex).toBe(0);
  expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
  expect(screen.scrollWidth).toBeLessThanOrEqual(screen.clientWidth);
});

async function phoneTable(root: ShadowRoot, department: string) {
  const table = () => section(root, department).querySelector("wt-data-table[phone-rows]");
  await expect.poll(table).not.toBeNull();
  return table()!.shadowRoot!;
}

it("gives empty and populated set lists the same card corners on a phone", async () => {
  await page.viewport(390, 844);
  const { root } = await mountScreen();
  const phone = await phoneTable(root, "Restaurant");
  await mountScreen({ departmentId: "deli" });
  const emptyMessage = page.getByText("No sets yet. Add one to place this department's tables.", {
    exact: true,
  });
  await expect.element(emptyMessage).toBeVisible();
  expect(getComputedStyle(emptyMessage.element().parentElement!).borderRadius).toBe(
    getComputedStyle(phone.querySelector(".scroll")!).borderRadius,
  );
});

it.each(["en", "es"] as const)(
  "at 390 px in %s lists one row per set and opens only that set's zone plans",
  async (locale) => {
    setLocale(locale);
    await page.viewport(390, 844);
    const model = casaMarina();
    const longName = "SaturdayAndSundayBrunchWithTheTerraceOpenThroughoutLunch";
    model.departments[0]!.sets[0]!.usedBy[0]!.name = longName;
    const { screen, root } = await mountScreen({ model });
    const phone = await phoneTable(root, "Restaurant");
    const rows = [...phone.querySelectorAll('tr[aria-level="1"]')];
    expect(rows.map((row) => text(row.querySelector('[part="phone-row-title"]')!))).toEqual([
      "Standard",
      "Dinner",
      "Private party",
    ]);
    expect(text(rows[0]!.querySelector("wt-lozenge")!)).toBe(
      locale === "en" ? "Default" : "Predeterminado",
    );
    const details = rows.map((row) => text(row.querySelector('[part="phone-row-detail"]')!));
    expect(details[0]).toBe(
      `${locale === "en" ? "Periods" : "Periodos"}: ${longName} · ${locale === "en" ? "Zones" : "Zonas"}: Inside (12), Terrace (10)`,
    );
    expect(rows[0]!.querySelector('[part="phone-row-detail"]')?.textContent).toContain(
      `${longName}\u00a0· ${locale === "en" ? "Zones" : "Zonas"}: Inside\u00a0(12), Terrace\u00a0(10)`,
    );
    expect(details[2]).toContain(VENUE_SERVICE_STRINGS[locale]["floor_plans.not_used"]);
    expect(phone.querySelector("tbody a[href]:not([data-test=rename-set])")).toBeNull();
    const toggle = rows[1]!.querySelector<HTMLElement>('wt-button[part="phone-row-toggle"]')!;
    expect(text(toggle)).toBe(locale === "en" ? "2 zones" : "2 zonas");
    expect(toggle.getAttribute("aria-description")).toBe("Dinner");
    toggle.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => toggle.getAttribute("aria-expanded")).toBe("true");
    expect(
      [...phone.querySelectorAll("tbody a.row-activate")].map((link) => link.getAttribute("href")),
    ).toEqual([
      `/floor-plan/set/dinner/zone/inside?back=${back}`,
      `/floor-plan/set/dinner/zone/terrace?back=${back}`,
    ]);
    expect(
      [...phone.querySelectorAll('tbody [part="row-link-chevron"]')].map((marker) =>
        marker.closest("td")?.querySelector("a")?.getAttribute("href"),
      ),
    ).toEqual([
      `/floor-plan/set/dinner/zone/inside?back=${back}`,
      `/floor-plan/set/dinner/zone/terrace?back=${back}`,
    ]);
    expect(text(phone.querySelector('tr[aria-level="2"] + tr')!)).toContain("Terrace");
    await userEvent.keyboard("{Enter}");
    await expect
      .poll(() => phone.querySelector("tbody a[href]:not([data-test=rename-set])"))
      .toBeNull();
    expect(phone.activeElement).toBe(toggle);
    expect(screen.scrollWidth).toBeLessThanOrEqual(screen.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
);

it("opens a zone’s existing plan when a manager taps the expanded row", async () => {
  await page.viewport(390, 844);
  const { root } = await mountScreen();
  const phone = await phoneTable(root, "Restaurant");
  const originalHref = location.href;
  const originalState: unknown = history.state;
  const guard = new NavigationGuard(window, { isDirty: () => false, request: vi.fn() });
  onTestFinished(() => {
    guard.dispose();
    history.replaceState(originalState, "", originalHref);
  });
  await userEvent.click(phone.querySelector<HTMLElement>('wt-button[aria-description="Dinner"]')!);
  await expect.poll(() => phone.querySelector("tbody a.row-activate")).not.toBeNull();
  await userEvent.click(phone.querySelector<HTMLAnchorElement>("tbody a.row-activate")!);
  expect(location.pathname + location.search).toBe(
    `/floor-plan/set/dinner/zone/inside?back=${back}`,
  );
});

it("lets a viewer expand a set to read its zone counts with no edit links or menus", async () => {
  await page.viewport(390, 844);
  const { root } = await mountScreen({ readOnly: true });
  const phone = await phoneTable(root, "Restaurant");
  await mountScreen({ departmentId: "deli", readOnly: true });
  await expect.element(page.getByText("No sets yet", { exact: true })).toBeVisible();
  phone.querySelector<HTMLElement>('wt-button[aria-description="Dinner"]')!.click();
  await expect.poll(() => phone.querySelectorAll('tr[aria-level="2"]').length).toBe(2);
  const terrace = phone.querySelector('tr[aria-level="2"] + tr')!;
  const zoneName = terrace.querySelector('[part="phone-row-title"]')!;
  const zoneCounts = terrace.querySelector('[part="phone-row-detail"]')!;
  expect(text(zoneName)).toBe("Terrace");
  expect(text(zoneCounts)).toBe("8 on the plan · 8 spare");
  const setName = phone.querySelector('tr[data-row-key="dinner"] [part="phone-row-title"]')!;
  const titleStart = (element: Element) => {
    const range = document.createRange();
    range.selectNode(document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!);
    return range.getBoundingClientRect().left;
  };
  expect(titleStart(zoneName)).toBeGreaterThan(titleStart(setName));
  expect(titleStart(zoneCounts)).toBe(titleStart(zoneName));
  expect(Number(getComputedStyle(zoneName.firstElementChild!).fontWeight)).toBeLessThan(
    Number(getComputedStyle(setName).fontWeight),
  );
  expect(phone.querySelector("tbody a, wt-row-actions")).toBeNull();
});

it("uses the available column width and returns focus to its department when the layout changes", async () => {
  const { screen, root } = await mountScreen();
  const link = grid(root).querySelector<HTMLAnchorElement>('a[href*="/standard/zone/inside"]')!;
  const heading = section(root, "Restaurant").querySelector(".lead");
  const errors: string[] = [];
  const record = (event: ErrorEvent) => errors.push(event.message);
  addEventListener("error", record);
  onTestFinished(() => removeEventListener("error", record));
  link.focus();
  screen.style.width = "768px";
  const phone = await phoneTable(root, "Restaurant");
  expect(root.querySelector("table")).toBeNull();
  expect(root.activeElement).toBe(heading);
  const toggle = phone.querySelector<HTMLElement>('wt-button[aria-description="Dinner"]')!;
  toggle.focus();
  expect(phone.activeElement).toBe(toggle);
  expect(root.activeElement).toBe(phone.host);
  screen.style.width = "769px";
  expect(phone.host.getBoundingClientRect().width).toBe(768);
  expect(phone.host.hasAttribute("phone-rows")).toBe(true);
  await expect.poll(() => root.querySelector("table")).not.toBeNull();
  await expect.poll(() => root.activeElement).toBe(heading);
  await frames(2);
  expect(errors).toEqual([]);
});

const typesPath = "/management-api/departments/restaurant/table-types";
const booth = { id: "booth", name: "Corner booth", seats: 6, lostPerSide: 2, tables: 10 };
it("lists the department's types below its sets, linking the row to Edit", async () => {
  const { root } = await mountScreen({ types: () => [booth] });
  const section = root.querySelector("wt-table-types-section")?.shadowRoot;
  await expect
    .poll(() => section?.querySelector("wt-data-table")?.shadowRoot?.textContent)
    .toContain("Corner booth");
  const table = section!.querySelector("wt-data-table")!.shadowRoot!;
  await expect.poll(() => text(table.querySelector("tbody")!)).toContain("6 seats");
  expect(text(table.querySelector("tbody")!)).toContain("10 tables");
  expect(table.textContent).not.toContain("Seats lost");
  expect(text(table.querySelector("wt-row-actions")!)).toContain("Edit…");
  const link = table.querySelector<HTMLAnchorElement>('a[href$="/table-type/booth"]')!;
  expect(link.getAttribute("href")).toBe(floorTab + "/table-type/booth");
  link.click();
  await expect.poll(() => location.pathname).toBe(floorTab + "/table-type/booth");
  await expect.poll(() => section!.querySelector("wt-table-type-dialog")?.type).toEqual(booth);
});

it("shows the counts without editing controls to a viewer", async () => {
  const { root } = await mountScreen({ readOnly: true, types: () => [booth] });
  const section = root.querySelector("wt-table-types-section")?.shadowRoot;
  await expect
    .poll(() => section?.querySelector("wt-data-table")?.shadowRoot?.textContent)
    .toContain("Corner booth");
  expect(section!.querySelector("wt-button")).toBeNull();
  expect(
    section!.querySelector("wt-data-table")!.shadowRoot!.querySelector("wt-row-actions,a"),
  ).toBeNull();
});

it("adds a type and reads the saved list again", async () => {
  const rows: (typeof booth)[] = [];
  const { root, writes } = await mountScreen({
    types: () => [...rows],
    write: () => {
      rows.push(booth);
      return { id: "booth" };
    },
  });
  const section = root.querySelector("wt-table-types-section")!.shadowRoot!;
  section.querySelector<HTMLElement>("wt-button")!.click();
  await expect.poll(() => section.querySelector("wt-table-type-dialog")).not.toBeNull();
  const dialog = section.querySelector("wt-table-type-dialog")!.shadowRoot!;
  for (const [name, value] of [
    ["name", "Corner booth"],
    ["seats", "6"],
    ["lostPerSide", "2"],
  ]) {
    const input = dialog
      .querySelector('[name="' + name + '"]')!
      .shadowRoot!.querySelector("input")!;
    input.value = value!;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  await frames(2);
  dialog.querySelector<HTMLElement>("[data-save]")!.click();
  await expect
    .poll(() => section.querySelector("wt-data-table")?.shadowRoot?.textContent)
    .toContain("Corner booth");
  expect(writes).toEqual([
    { path: typesPath, method: "POST", body: { name: "Corner booth", seats: 6, lostPerSide: 2 } },
  ]);
  expect(section.querySelector("wt-table-type-dialog")).toBeNull();
});

it.each([0, 1, 10])("only offers deletion for an unused type (%i tables)", async (tables) => {
  const { root, writes } = await mountScreen({ types: () => [{ ...booth, tables }] });
  const section = root.querySelector("wt-table-types-section")!.shadowRoot!;
  const actions = () =>
    section.querySelector("wt-data-table")?.shadowRoot?.querySelector("wt-row-actions");
  await expect.poll(actions).toBeTruthy();
  actions()!.querySelector<HTMLElement>('[icon="menu-delete"]')!.click();
  await expect.poll(() => section.querySelector("wt-delete-dialog")).toBeTruthy();
  const host = section.querySelector("wt-delete-dialog")!;
  const dialog = host.shadowRoot!;
  if (tables) {
    expect(text(host)).toContain(
      tables === 1 ? "1 table uses 'Corner booth'." : "10 tables use 'Corner booth'.",
    );
    expect(text(host)).toContain("Corner booth");
    expect([...dialog.querySelectorAll("wt-button")].map(text)).toEqual(["Close"]);
    expect(writes).toHaveLength(0);
  } else {
    dialog.querySelector<HTMLElement>('[variant="danger"]')!.click();
    await expect.poll(() => section.querySelector("wt-delete-dialog")).toBeNull();
    expect(writes).toEqual([
      { path: "/management-api/table-types/booth", method: "DELETE", body: undefined },
    ]);
  }
});

it("waits for the seat change to finish before Back can offer Discard", async () => {
  let dirty = false;
  const guard = new NavigationGuard(window, {
    isDirty: () => dirty,
    request: async (proceed) => {
      await screen.blocksNavigation();
      await proceed();
      return "proceeded";
    },
  });
  onTestFinished(() => guard.dispose());
  let finish!: () => void;
  const saving = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const { screen, root, writes } = await mountScreen({ types: () => [booth], write: () => saving });
  const section = root.querySelector("wt-table-types-section")!.shadowRoot!;
  const link = () =>
    section
      .querySelector("wt-data-table")
      ?.shadowRoot?.querySelector<HTMLAnchorElement>('a[href$="/table-type/booth"]');
  await expect.poll(link).toBeTruthy();
  link()!.click();
  await expect.poll(() => section.querySelector("wt-table-type-dialog")).toBeTruthy();
  const dialog = section.querySelector("wt-table-type-dialog")!;
  dialog
    .shadowRoot!.querySelector('[name="seats"]')!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "5" } }));
  await dialog.updateComplete;
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-save]")!.click();
  expect(writes[0]?.method).toBe("PATCH");
  dirty = true;
  const backStep = vi.spyOn(history, "back").mockImplementation(() => {});
  onTestFinished(() => {
    backStep.mockRestore();
  });
  const move = guard.write(floorTab);
  const hold = screen.blocksNavigation();
  finish();
  expect(hold).toBeInstanceOf(Promise);
  await hold;
  expect(await move).toBe("proceeded");
  expect(backStep).not.toHaveBeenCalled();
  await expect.poll(() => screen.blocksNavigation()).toBe(false);
});

it.each([true, false])(
  "explains an unavailable table type address (viewer %s)",
  async (readOnly) => {
    history.replaceState(null, "", floorTab + "/table-type/booth");
    const { root } = await mountScreen({ readOnly, types: () => (readOnly ? [booth] : []) });
    await expect.poll(() => location.pathname).toBe(floorTab);
    expect(root.querySelector("wt-banner")?.message).toBe(
      readOnly ? "You don't have permission to do that." : "This table type no longer exists.",
    );
    if (!readOnly) {
      root.querySelector("wt-table-types-section")!.shadowRoot!.querySelector("wt-button")!.click();
      await expect.poll(() => root.querySelector("wt-banner")).toBeNull();
    }
  },
);

it("lets the page report a shared failure once", async () => {
  const { screen, root } = await mountScreen({
    types: () => {
      throw new Error("offline");
    },
  });
  const table = root
    .querySelector("wt-table-types-section")!
    .shadowRoot!.querySelector("wt-data-table")!;
  await expect.poll(() => table.readError).toBeTruthy();
  screen.pageReadFailed = true;
  await screen.updateComplete;
  await frames(2);
  expect(table.getClientRects()).toHaveLength(0);
});

it("keeps a single retry when plans and types both fail and restores both", async () => {
  let offline = false;
  const read = () => {
    if (offline) throw { code: "connection.failed" };
  };
  const { screen, root } = await mountScreen({
    page: () => {
      read();
      return casaMarina();
    },
    types: () => {
      read();
      return [booth];
    },
  });
  const table = root
    .querySelector("wt-table-types-section")!
    .shadowRoot!.querySelector("wt-data-table")!;
  await expect.poll(() => table.rows).toEqual([booth]);
  offline = true;
  screen.api.rereadFloorPlanSets();
  await expect.poll(() => root.querySelector("[data-test=read-error]")).toBeTruthy();
  await frames(2);
  expect(table.readError).toBeUndefined();
  expect(table.rows).toEqual([booth]);
  offline = false;
  await userEvent.click(page.getByRole("button", { name: "Try again" }));
  await expect.poll(() => root.querySelector("[data-test=read-error]")).toBeNull();
  expect(table.readError).toBeUndefined();
});

it("Enter saves a new set, and Cancel closes the next one without saving", async () => {
  const { root, writes } = await mountScreen();
  const add = () => root.querySelector<HTMLElement>("[data-test=add-set]")!.click();
  const dialog = () => root.querySelector("dashboard-floor-plan-set-dialog");
  add();
  await userEvent.fill(page.getByRole("textbox", { name: "Name" }), "Brunch");
  await userEvent.keyboard("{Enter}");
  await expect.poll(dialog).toBeNull();
  add();
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await expect.poll(dialog).toBeNull();
  expect(writes).toMatchObject([{ method: "POST", body: { name: "Brunch" } }]);
});
