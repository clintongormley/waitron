import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  LiveData,
  codeMessage,
  currentLocale,
  setLocale,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import { applyTokens, type DataTableColumn } from "@waitron/ui";
import { chooseOptions, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import {
  StaffingApi,
  type ListedStaffRole,
  type StaffingArea,
  type StaffPerson,
  type StaffRole,
} from "./client.js";
import { HOLDER_NAMES_SHOWN, type StaffRolesScreen } from "./staff-roles-screen.js";
import { STAFFING_STRINGS } from "./strings.js";
import "./staff-roles-screen.js";

const BASE = "/management-api/staffing/staff-roles";
it("does not offer Access roles without permission to open it", async () => {
  await mount(fakeRequest(() => [waiter]));
  expect(el.shadowRoot!.querySelector(".heading + p")).toBeNull();
  expect(
    el.shadowRoot!.querySelector("wt-data-table")!.getBoundingClientRect().top -
      el.shadowRoot!.querySelector(".heading")!.getBoundingClientRect().bottom,
  ).toBeGreaterThan(0);
  expect(el.shadowRoot!.querySelector('a[href="/access-roles"]')).toBeNull();
});

it.each(["en", "es"])("links job roles to access roles (%s)", async (locale) => {
  setLocale(locale);
  await mount(
    fakeRequest(() => [waiter]),
    { canOpenAccessRoles: true },
  );
  const link = el.shadowRoot!.querySelector<HTMLAnchorElement>('a[href="/access-roles"]');
  expect(link?.textContent?.trim()).toBe(
    locale === "es"
      ? STAFFING_STRINGS.es["staffing.role.access_roles"]
      : "Access roles decide what people may do.",
  );
});

/** Counts describe the existing shifts and paint in each deletion fixture. */
type Role = StaffRole & { blockCount: number; shiftCount: number };

const waiter: Role = {
  id: "role-w",
  name: "Waiter",
  colour: "green",
  worksIn: null,
  holderIds: ["p-ana", "p-marc"],
  blockCount: 0,
  shiftCount: 0,
};
const cook: Role = {
  id: "role-c",
  name: "Cook",
  colour: "red",
  worksIn: null,
  holderIds: ["p-ana"],
  blockCount: 1,
  shiftCount: 2,
};
const runner: Role = {
  id: "role-r",
  name: "Runner",
  colour: "purple",
  worksIn: null,
  holderIds: [],
  blockCount: 3,
  shiftCount: 0,
};
const people: StaffPerson[] = [{ personId: "p-ana", displayName: "Ana", status: "active" }];
const holderNameOf: Record<string, string> = { "p-ana": "Ana", "p-marc": "Marc" };

/** What the list read answers for `role`: it does not say what uses it. */
const listed = (
  { id, name, colour, worksIn, holderIds }: Role,
  nameOf: (personId: string) => string = (personId) => holderNameOf[personId] ?? personId,
): ListedStaffRole => ({
  id,
  name,
  colour,
  worksIn,
  holderIds,
  holderNames: holderIds.map(nameOf),
  places: [],
});

type Answer = (body: unknown) => unknown;
type Routes = Record<string, Answer>;

/** A request that answers `"<METHOD> <path>"` from `routes`, and lists `roles` for the page's read. */
function fakeRequest(roles: () => Role[], routes: Routes = {}) {
  return vi.fn(async (path: string, method: string = "GET", body?: unknown) => {
    const route = routes[`${method} ${path}`];
    if (route) return route(body);
    if (method === "GET" && path.endsWith("/empty-devices")) return { profiles: [] };
    if (method === "GET" && path === BASE)
      return { staffRoles: roles().map((role) => listed(role)), areas: [] };
    if (method === "GET" && path === "/management-api/staff") return people;
    if (method === "DELETE")
      return {
        outcome: "deleted",
        removedFrom: roles().find((role) => path === `${BASE}/${role.id}`)!.holderIds.length,
      };
    throw new Error(`unexpected ${method} ${path}`);
  });
}

let el: StaffRolesScreen;
let host: HTMLElement;
let locale: string;
let originalUrl: string;
let originalState: unknown;
let viewport: { width: number; height: number };
beforeEach(async () => {
  viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 844);
  originalUrl = location.href;
  originalState = history.state;
  locale = currentLocale();
  setLocale("en");
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(async () => {
  host?.remove();
  await page.viewport(viewport.width, viewport.height);
  history.replaceState(originalState, "", originalUrl);
  setLocale(locale);
  sessionStorage.clear();
  localStorage.clear();
});

async function settle() {
  for (let i = 0; i < 4; i++) {
    await el.updateComplete;
    await table()?.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function mount(
  request: ReturnType<typeof fakeRequest>,
  options: { liveData?: LiveData; readOnly?: boolean; canOpenAccessRoles?: boolean } = {},
) {
  host = document.createElement("div");
  applyTokens(host);
  document.body.append(host);
  el = document.createElement("dashboard-staff-roles-screen");
  el.api = new StaffingApi(request as unknown as DashboardRequest, options.liveData);
  el.readOnly = options.readOnly ?? false;
  el.canOpenAccessRoles = options.canOpenAccessRoles ?? false;
  host.append(el);
  await settle();
  return request;
}

const table = () =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
    "wt-data-table[data-test=staff-roles]",
  );
const rows = () => [
  ...table()!.shadowRoot!.querySelectorAll<HTMLElement>("tbody tr[data-row-key]"),
];
const rowKeys = () => rows().map((row) => row.dataset.rowKey);
const row = (id: string) => rows().find((found) => found.dataset.rowKey === id)!;
const cells = (id: string) =>
  [...row(id).querySelectorAll("td")].map((cell) => cell.textContent!.trim());
async function mountPhone(...args: Parameters<typeof mount>) {
  await page.viewport(390, 844);
  await mount(...args);
  await expect.poll(() => table()!.hasAttribute("phone-rows")).toBe(true);
}
const phonePart = (id: string, part: string) =>
  row(id).querySelector(`[part="phone-row-${part}"]`)!;
const phoneText = (id: string, part: string) =>
  phonePart(id, part)
    .textContent!.replace(/[ \n]+/g, " ")
    .trim();
const menuItem = (test: string) =>
  table()!.shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`);
it("saves Works in and shows a painted-place refusal beside that choice", async () => {
  const request = await mount(
    fakeRequest(() => [cook], {
      "GET /management-api/staffing/areas": () => ({
        areas: [
          { area: { kind: "department", id: "dining" }, name: "Dining" },
          { area: { kind: "station", id: "grill" }, name: "Dining" },
        ],
      }),
      [`PUT ${BASE}/role-c`]: () => {
        throw {
          code: "staff_role.areas_in_use",
          params: {
            role: "Cook",
            places: [{ areaLabel: "Dining", kind: "station" }],
          },
        };
      },
    }),
  );
  await choose("edit-role-c");
  const mode = dialog().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    "wt-segmented-control[name=worksIn]",
  )!;
  await userEvent.click(
    mode.shadowRoot!.querySelectorAll<HTMLButtonElement>('button[role="radio"]')[1]!,
  );
  await dialog().updateComplete;
  const places = dialog().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "wt-combobox[name=places]",
  )!;
  expect(places.options.map(({ group }) => group)).toEqual(["Departments", "Prep stations"]);
  await chooseOptions(places, ["station:grill"]);
  dialog().shadowRoot!.querySelector<HTMLElement>("[data-test=save-staff-role]")!.click();
  await vi.waitFor(() =>
    expect(places.error).toBe(
      "Cook still has staffing painted in Dining (prep station). Remove it there first, then take those places off.",
    ),
  );
  expect(mode.error).toBe("");
  expect(places.shadowRoot!.querySelector('[role="combobox"]')!.getAttribute("aria-invalid")).toBe(
    "true",
  );
  expect(request).toHaveBeenCalledWith(`${BASE}/role-c`, "PUT", {
    name: "Cook",
    colour: "red",
    worksIn: [{ kind: "station", id: "grill" }],
  });
});

it("names the selected places in the Spanish dialog", async () => {
  setLocale("es");
  const areas = [
    { area: { kind: "department" as const, id: "deli" }, name: "Deli" },
    { area: { kind: "station" as const, id: "kitchen" }, name: "Kitchen" },
  ];
  let finishAreas!: (answer: { areas: typeof areas }) => void;
  const loading = new Promise<{ areas: typeof areas }>((resolve) => (finishAreas = resolve));
  await mount(
    fakeRequest(() => [{ ...cook, worksIn: areas.map(({ area }) => area) }], {
      "GET /management-api/staffing/areas": () => loading,
    }),
  );
  await choose("edit-role-c");
  const places = dialog().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "wt-combobox[name=places]",
  )!;
  const value = () => places.shadowRoot!.querySelector('[part="value"]')!.textContent?.trim();
  expect(value()).toBe("2 seleccionados");
  finishAreas({ areas });
  await vi.waitFor(() => expect(value()).toBe("Deli, Kitchen"));
});

it("puts Delete under the divider after the ordinary role actions", async () => {
  await mount(fakeRequest(() => [waiter, cook, runner]));
  const menu = menuItem("delete-role-c")!.closest("wt-row-actions")!;
  expect(
    Array.from(
      menu.children,
      (item) =>
        item.getAttribute("icon") ??
        item.querySelector("wt-icon")?.getAttribute("name") ??
        item.localName,
    ),
  ).toEqual(["menu-edit", "hr", "menu-delete"]);
});

const dialog = () => el.shadowRoot!.querySelector("staff-role-dialog")!;
const deleteDialog = () =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-delete-dialog"]>(
    "wt-delete-dialog[data-test=delete-staff-role]",
  );
const inDialog = <T extends Element = HTMLElementTagNameMap["wt-button"]>(selector: string) =>
  deleteDialog()!.shadowRoot!.querySelector<T>(selector)!;
const confirmDelete = () => inDialog("[data-test=delete-confirm]");
const dialogText = () => deleteDialog()!.shadowRoot!.textContent!.replace(/\s+/g, " ");
const dialogLines = () =>
  [...deleteDialog()!.shadowRoot!.querySelectorAll("li")].map((line) => line.textContent!.trim());
const alertText = (test: string) =>
  el.shadowRoot!.querySelector(`[data-test=${test}]`)?.textContent?.trim() ?? "";
const savedLinkRefusal = () =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    'wt-banner[variant="floating-dismissible"]',
  )?.message;
const GONE = "This staff role is no longer available.";
const roleName = () =>
  dialog()?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="name"]');

describe("saved staff role links", () => {
  it("keeps the row and Edit links draggable and opens the saved role on a click", async () => {
    history.replaceState(null, "", "/staff-roles");
    await mount(fakeRequest(() => [waiter]));
    const link = row(waiter.id).querySelector<HTMLAnchorElement>('a[aria-label="Edit Waiter"]')!;
    expect(link?.getAttribute("href")).toBe("/staff-roles/role/role-w");
    expect(link.tabIndex).toBe(0);
    const edit = row(waiter.id).querySelector<HTMLAnchorElement>('a[data-test="edit-role-w"]');
    expect(edit?.getAttribute("href")).toBe(link.getAttribute("href"));
    expect(link.draggable).toBe(true);
    expect(edit?.draggable).toBe(true);
    await userEvent.click(link);
    await expect.poll(() => location.pathname).toBe("/staff-roles/role/role-w");
    await expect.poll(() => roleName()?.value).toBe("Waiter");
    history.back();
    await expect.poll(() => dialog().open).toBe(false);
    expect(location.pathname).toBe("/staff-roles");
    await expect.poll(() => table()!.shadowRoot!.activeElement).toBe(link);
  });

  it("opens a copied address after the list answers and returns focus to the list on Cancel", async () => {
    history.replaceState(null, "", "/staff-roles?previous=1");
    history.pushState(null, "", "/staff-roles/role/role-w?keep=1#keep");
    let deliver!: (list: { staffRoles: ListedStaffRole[]; areas: StaffingArea[] }) => void;
    const pending = new Promise<{ staffRoles: ListedStaffRole[]; areas: StaffingArea[] }>(
      (resolve) => (deliver = resolve),
    );
    await mount(fakeRequest(() => [], { [`GET ${BASE}`]: () => pending }));
    expect(dialog().open).toBe(false);
    deliver({ staffRoles: [listed(waiter)], areas: [] });
    await expect.poll(() => roleName()?.value).toBe("Waiter");
    await userEvent.click(
      dialog().shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-staff-role]")!,
    );
    await expect.poll(() => location.pathname).toBe("/staff-roles");
    expect(location.search + location.hash).toBe("?keep=1#keep");
    await expect.poll(() => el.shadowRoot!.activeElement?.tagName).toBe("H1");
  });

  it("keeps an unread address and clears it only when a successful read finds no role", async () => {
    history.replaceState(null, "", "/staff-roles/role/role-w");
    const liveData = new LiveData();
    let canRead = false;
    await mount(
      fakeRequest(() => [], {
        [`GET ${BASE}`]: () => {
          if (!canRead) throw { code: "connection.failed" };
          return { staffRoles: [], areas: [] };
        },
      }),
      { liveData },
    );
    expect(table()!.readError?.unreachable).toBe(true);
    expect(location.pathname).toBe("/staff-roles/role/role-w");
    expect(savedLinkRefusal()).toBeUndefined();
    canRead = true;
    liveData.invalidate([{ type: "staff_roles" }]);
    await expect.poll(savedLinkRefusal).toBe("This staff role is no longer available.");
    expect(location.pathname).toBe("/staff-roles");
    expect(dialog().open).toBe(false);
    await userEvent.click(
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="new-staff-role"]')!,
    );
    await expect.poll(savedLinkRefusal).toBeUndefined();
    liveData.clear();
  });

  it("can edit a visible role after refreshing the list fails", async () => {
    history.replaceState(null, "", "/staff-roles");
    const liveData = new LiveData();
    let failed = false;
    await mount(
      fakeRequest(() => [], {
        [`GET ${BASE}`]: () => {
          if (failed) throw { code: "connection.failed" };
          return { staffRoles: [listed(waiter)], areas: [] };
        },
      }),
      { liveData },
    );
    failed = true;
    liveData.invalidate([{ type: "staff_roles" }]);
    await expect.poll(() => alertText("load-alert")).not.toBe("");
    await userEvent.click(row(waiter.id).querySelector("td")!);
    await expect.poll(() => roleName()?.value).toBe("Waiter");
    expect(location.pathname).toBe("/staff-roles/role/role-w");
    expect(alertText("load-alert")).toBe("");
    failed = false;
    dialog().shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await expect
      .poll(() => dialog().shadowRoot!.querySelector("[data-first-read-failed]"))
      .toBeNull();
    expect(roleName()?.value).toBe("Waiter");
    liveData.clear();
  });

  it("keeps an unknown address while the visible list is stale after a failed refresh", async () => {
    history.replaceState(null, "", "/staff-roles");
    const liveData = new LiveData();
    let failed = false;
    await mount(
      fakeRequest(() => [], {
        [`GET ${BASE}`]: () => {
          if (failed) throw { code: "connection.failed" };
          return { staffRoles: [listed(waiter)], areas: [] };
        },
      }),
      { liveData },
    );
    failed = true;
    liveData.invalidate([{ type: "staff_roles" }]);
    await expect.poll(() => alertText("load-alert")).not.toBe("");
    history.replaceState(null, "", "/staff-roles/role/missing");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await el.updateComplete;
    expect(location.pathname).toBe("/staff-roles/role/missing");
    expect(savedLinkRefusal()).toBeUndefined();
    liveData.clear();
  });

  it("does not reopen a closing editor when a fresh list arrives before Back", async () => {
    history.replaceState(null, "", "/staff-roles");
    const liveData = new LiveData();
    let roles = [waiter];
    await mount(
      fakeRequest(() => roles),
      { liveData },
    );
    await userEvent.click(row(waiter.id).querySelector("td")!);
    await expect.poll(() => roleName()?.value).toBe("Waiter");
    const goBack = history.back.bind(history);
    const back = vi.spyOn(history, "back").mockImplementation(() => {});
    try {
      await userEvent.click(
        dialog().shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-staff-role]")!,
      );
      await expect.poll(() => back).toHaveBeenCalledOnce();
      roles = [{ ...waiter, name: "Head waiter" }];
      liveData.invalidate([{ type: "staff_roles" }]);
      await expect.poll(() => cells(waiter.id)[0]).toBe("Head waiter");
      expect(dialog().open).toBe(false);
    } finally {
      back.mockRestore();
      goBack();
      await expect.poll(() => location.pathname).toBe("/staff-roles");
      liveData.clear();
    }
  });

  it("clears a read-only address and names the role the viewer can see", async () => {
    history.replaceState(null, "", "/staff-roles/role/role-w");
    await mount(
      fakeRequest(() => [waiter]),
      { readOnly: true },
    );
    expect(location.pathname).toBe("/staff-roles");
    expect(savedLinkRefusal()).toBe("Your access does not allow you to edit Waiter.");
    expect(dialog()).toBeNull();
    expect(row(waiter.id).querySelector("a.row-activate")).toBeNull();
  });

  it("keeps a role draft when a live refresh no longer lists its role", async () => {
    history.replaceState(null, "", "/staff-roles/role/role-w");
    let roles = [waiter];
    const liveData = new LiveData();
    await mount(
      fakeRequest(() => roles),
      { liveData },
    );
    await expect.poll(() => roleName()?.value).toBe("Waiter");
    await userEvent.fill(roleName()!.shadowRoot!.querySelector("input")!, "Head waiter");
    roles = [];
    liveData.invalidate([{ type: "staff_roles" }]);
    await expect.poll(rowKeys).toEqual([]);
    expect(roleName()?.value).toBe("Head waiter");
    expect(location.pathname).toBe("/staff-roles/role/role-w");
    liveData.clear();
  });
});

async function choose(test: string) {
  const item = menuItem(test);
  expect(item, test).not.toBeNull();
  const menu = item!.closest("wt-row-actions")!;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  await userEvent.click(item!);
  await settle();
}

async function deleteMessage() {
  const actions = inDialog<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions");
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

/** Presses Delete in the dialog and waits for it to close itself. */
async function confirmAndClose() {
  const dialog = deleteDialog()!;
  confirmDelete().click();
  await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
  await settle();
}

describe("the staff roles page", () => {
  it("shows named places, distinguishes shared names, and updates a renamed department live", async () => {
    const dining = { area: { kind: "department", id: "dining" }, name: "Dining" } as const;
    const station = { area: { kind: "station", id: "station" }, name: "Dining" } as const;
    const bar = { area: { kind: "station", id: "bar" }, name: "Bar" } as const;
    const grill = { area: { kind: "station", id: "grill" }, name: "Grill" } as const;
    let areas: StaffingArea[] = [dining, station, bar, grill];
    const liveData = new LiveData();
    await mount(
      fakeRequest(() => [], {
        [`GET ${BASE}`]: () => ({
          staffRoles: [
            { ...listed(waiter), places: [] },
            { ...listed(cook), worksIn: areas.map(({ area }) => area), places: areas },
            { ...listed(runner), worksIn: [], places: [] },
          ],
          areas,
        }),
      }),
      { liveData },
    );
    expect(cells(waiter.id)[1]).toBe("Everywhere");
    const worksIn = row(waiter.id).querySelectorAll("td")[1]!;
    const muted = document.createElement("span");
    muted.style.color = "var(--wt-color-text-muted)";
    host.append(muted);
    expect(getComputedStyle(worksIn.firstElementChild ?? worksIn).color).toBe(
      getComputedStyle(muted).color,
    );
    muted.remove();
    expect(cells(cook.id)[1]).toBe("Dining (department), Dining (prep station), Bar plus 1 more");
    expect(cells(runner.id)[1]).toBe("No places");
    const renamed = { ...dining, name: "Terrace" } as const;
    areas = [renamed, station, bar, grill];
    liveData.invalidate([{ type: "departments" }]);
    await vi.waitFor(() => expect(cells(cook.id)[1]).toBe("Terrace, Dining, Bar plus 1 more"));
    liveData.clear();
  });

  it("filters by any chosen place and keeps Everywhere for an unused place", async () => {
    const dining = { area: { kind: "department", id: "dining" }, name: "Dining" } as const;
    const bar = { area: { kind: "station", id: "bar" }, name: "Dining" } as const;
    await mount(
      fakeRequest(() => [], {
        [`GET ${BASE}`]: () => ({
          staffRoles: [
            { ...listed(waiter), places: [] },
            { ...listed(cook), worksIn: [dining.area], places: [dining] },
            { ...listed(runner), worksIn: [], places: [] },
          ],
          areas: [dining, bar],
        }),
      }),
    );
    const root = table()!.shadowRoot!;
    expect(root.querySelector(".filters-trigger")).not.toBeNull();
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-trigger")!);
    const filter = root.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      '[data-filter="works-in"]',
    )!;
    expect(filter.options.map(({ label }) => label)).toContain("Dining (prep station)");
    await chooseOptions(filter, ["station:bar"]);
    await settle();
    expect(rowKeys()).toEqual([waiter.id]);
    await chooseOptions(filter, ["station:bar", "department:dining"]);
    await settle();
    expect(rowKeys()).toEqual([cook.id, waiter.id]);
  });

  it.each([
    ["works-in", "Ana, Marc"],
    ["people", "Everywhere"],
  ])("remembers when the %s column is hidden", async (key, remaining) => {
    const request = fakeRequest(() => [waiter]);
    await mount(request);
    const root = table()!.shadowRoot!;
    await userEvent.click(root.querySelector<HTMLButtonElement>(".columns-trigger")!);
    const choice = root.querySelector<HTMLInputElement>(
      `.columns-panel input[data-column="${key}"]`,
    )!;
    expect(choice.disabled).toBe(false);
    await userEvent.click(choice.closest("label")!);
    host.remove();
    await mount(request);
    expect(cells(waiter.id).slice(0, -1)).toEqual(["Waiter", remaining]);
  });

  it.each([false, true])(
    "opens Edit from a row only for managers (read only %s)",
    async (readOnly) => {
      await mount(
        fakeRequest(() => [waiter]),
        { readOnly },
      );
      const waiterRow = row(waiter.id);
      expect(waiterRow.querySelector('a[aria-label="Edit Waiter"]') !== null).toBe(!readOnly);
      await userEvent.click(waiterRow.querySelector("td")!);
      await settle();
      expect(el.shadowRoot!.querySelector("staff-role-dialog")?.open ?? false).toBe(!readOnly);
    },
  );
  it("lists each staff role's swatch and name, and who holds it, by name", async () => {
    await mount(fakeRequest(() => [runner, waiter, cook]));
    const title = el.shadowRoot!.querySelector("h1");
    expect(title).not.toBeNull();
    const size = (token: string) => {
      const probe = document.createElement("span");
      probe.style.fontSize = `var(${token})`;
      el.shadowRoot!.append(probe);
      const value = getComputedStyle(probe).fontSize;
      probe.remove();
      return value;
    };
    expect(getComputedStyle(title!).fontSize).toBe(size("--wt-font-size-xl"));
    expect(title!.textContent).toBe("Staff roles");
    expect(rowKeys()).toEqual(["role-c", "role-r", "role-w"]);
    expect(
      (table()!.columns as readonly DataTableColumn<StaffRole>[]).map((column) => column.key),
    ).toEqual(["name", "works-in", "people", "actions"]);
    expect(cells("role-w").slice(0, 3)).toEqual(["Waiter", "Everywhere", "Ana, Marc"]);
    expect(cells("role-c").slice(0, 3)).toEqual(["Cook", "Everywhere", "Ana"]);
    expect(cells("role-r").slice(0, 3)).toEqual(["Runner", "Everywhere", "No people"]);
    const nameCell = row("role-c").querySelector("td")!;
    const swatch = nameCell.querySelector<HTMLElement>("[part~=swatch]")!;
    expect(nameCell.textContent!.trim()).toBe("Cook");
    expect(swatch.parentElement!.firstElementChild).toBe(swatch);
    expect(swatch.getAttribute("part")).toBe("swatch swatch-red");
    const painted = getComputedStyle(swatch).backgroundColor;
    const probe = document.createElement("span");
    probe.style.background = "var(--wt-color-palette-red)";
    host.append(probe);
    expect(painted).toBe(getComputedStyle(probe).backgroundColor);
    expect(painted).not.toBe(
      getComputedStyle(row("role-w").querySelector("[part~=swatch]")!).backgroundColor,
    );
  });

  it("names the first holders and says how many more there are, to a reader too", async () => {
    const holders = (count: number) =>
      Array.from({ length: count }, (_, index) => `p-${String(index + 1).padStart(2, "0")}`);
    const nameOf = (personId: string) => `Person ${personId.slice(2)}`;
    const many = { ...waiter, holderIds: holders(HOLDER_NAMES_SHOWN + 2) };
    const exact = { ...cook, holderIds: holders(HOLDER_NAMES_SHOWN) };
    const request = () =>
      fakeRequest(() => [many, exact], {
        [`GET ${BASE}`]: () => ({
          staffRoles: [many, exact].map((role) => listed(role, nameOf)),
          areas: [],
        }),
      });
    const shown = holders(HOLDER_NAMES_SHOWN).map(nameOf).join(", ");
    for (const readOnly of [false, true]) {
      host?.remove();
      await mount(request(), { readOnly });
      expect(cells("role-w")[2], `readOnly ${readOnly}`).toBe(`${shown} plus 2 more`);
      expect(cells("role-c")[2], `readOnly ${readOnly}`).toBe(shown);
    }
    host.remove();
    setLocale("es");
    await mount(request());
    expect(cells("role-w")[2]).toBe(`${shown} y 2 más`);
    expect(cells("role-c")[2]).toBe(shown);
  });

  it("keeps the People names visible beside actions on a phone", async () => {
    const names = ["Diego Molina", "Sofia Navarro", "Javier Torres", "Lucia Fernandez"];
    const role = { ...waiter, holderIds: names };
    await mountPhone(
      fakeRequest(() => [role], {
        [`GET ${BASE}`]: () => ({ staffRoles: [listed(role, (name) => name)], areas: [] }),
      }),
    );
    const detail = phonePart(role.id, "detail");
    const actions = row(role.id).querySelector("td[data-actions]")!;
    const text = document.createRange();
    text.selectNodeContents(detail);
    const lines = [...text.getClientRects()];
    expect(phoneText(role.id, "detail")).toBe(
      `Works\u00a0in:\u00a0Everywhere\u00a0· People:\u00a0${names.join(", ")}`,
    );
    expect(Math.max(...lines.map((line) => line.right))).toBeLessThan(
      actions.getBoundingClientRect().left,
    );
  });

  it("shows a role's colour, name, places and people in its phone row", async () => {
    const placed = {
      ...listed(waiter),
      worksIn: [
        { kind: "department", id: "kitchen" },
        { kind: "station", id: "bar" },
      ],
      places: [
        { area: { kind: "department", id: "kitchen" }, name: "Kitchen" },
        { area: { kind: "station", id: "bar" }, name: "Upstairs bar" },
      ],
    };
    await mountPhone(
      fakeRequest(() => [waiter], {
        [`GET ${BASE}`]: () => ({ staffRoles: [placed, listed(runner)], areas: [] }),
      }),
    );
    expect(phoneText("role-w", "title")).toBe("Waiter");
    expect(phonePart("role-w", "title").querySelector('[part~="swatch-green"]')).not.toBeNull();
    expect(phoneText("role-w", "detail")).toBe(
      "Works\u00a0in:\u00a0Kitchen, Upstairs bar\u00a0· People:\u00a0Ana, Marc",
    );
    expect(phoneText("role-r", "detail")).toBe("Works\u00a0in:\u00a0Everywhere\u00a0· No people");
  });

  it.each([false, true])(
    "links a phone row and gives it a menu unless read-only (%s)",
    async (readOnly) => {
      await mountPhone(
        fakeRequest(() => [waiter]),
        { readOnly },
      );
      expect(row("role-w").querySelector("a.row-activate") === null).toBe(readOnly);
      expect(row("role-w").querySelector("wt-row-actions") === null).toBe(readOnly);
    },
  );

  it("centres the swatch on the name, and keeps the name on the row's text line", async () => {
    await mount(fakeRequest(() => [waiter]));
    const [nameCell, , peopleCell] = [...row("role-w").querySelectorAll("td")];
    const textBox = (cell: Element) => {
      const range = document.createRange();
      const text = [...cell.querySelectorAll("*"), cell]
        .flatMap((node) => [...node.childNodes])
        .find((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "")!;
      range.selectNodeContents(text);
      return range.getBoundingClientRect();
    };
    const name = textBox(nameCell!);
    const people = textBox(peopleCell!);
    expect(Math.abs(name.bottom - people.bottom)).toBeLessThan(0.5);
    const swatch = nameCell!.querySelector("[part~=swatch]")!.getBoundingClientRect();
    expect(swatch.width).toBeGreaterThan(0);
    expect(Math.abs((swatch.top + swatch.bottom) / 2 - (name.top + name.bottom) / 2)).toBeLessThan(
      1.5,
    );
    expect(swatch.right).toBeLessThan(name.left);
  });

  it("paints a swatch in a calendar colour beyond the first six", async () => {
    await mount(fakeRequest(() => [{ ...waiter, colour: "brown" }]));
    const painted = getComputedStyle(
      row("role-w").querySelector("[part~=swatch]")!,
    ).backgroundColor;
    const probe = document.createElement("span");
    probe.style.background = "var(--wt-color-palette-brown)";
    host.append(probe);
    expect(painted).toBe(getComputedStyle(probe).backgroundColor);
    expect(painted).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("pins the actions column to the end", async () => {
    await mount(fakeRequest(() => [waiter]));
    const columns = table()!.columns as readonly DataTableColumn<StaffRole>[];
    expect(columns.at(-1)).toMatchObject({ key: "actions", pinned: "end" });
    expect(row("role-w").querySelector("wt-row-actions")!.getAttribute("label")).toBe(
      "Actions for Waiter",
    );
  });

  it("shows the table's loading message until the first read answers", async () => {
    let answer!: (value: unknown) => void;
    const request = fakeRequest(() => [waiter], {
      [`GET ${BASE}`]: () => new Promise((resolve) => (answer = resolve)),
    });
    await mount(request);
    expect(table()!.loading).toBe(true);
    expect(table()!.loadingMessage).toBe("Loading staff roles…");
    answer({ staffRoles: [listed(waiter)], areas: [] });
    await settle();
    expect(table()!.loading).toBe(false);
    expect(rowKeys()).toEqual(["role-w"]);
  });

  it("says when there are no staff roles yet", async () => {
    await mount(fakeRequest(() => []));
    expect(table()!.emptyMessage).toBe("No staff roles yet.");
    expect(table()!.shadowRoot!.textContent).toContain("No staff roles yet.");
  });

  it("does not claim the list is empty when Add takes over its failed first read", async () => {
    await mount(
      fakeRequest(() => [], {
        [`GET ${BASE}`]: () => Promise.reject({ code: "connection.failed" }),
      }),
    );
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=new-staff-role]")!);
    expect(dialog().shadowRoot!.querySelector("[data-first-read-retry]")).toBeTruthy();
    expect(table()!.checkVisibility()).toBe(false);
    expect(table()!.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    expect(table()!.shadowRoot!.textContent).not.toContain("No staff roles yet.");
  });

  it("says why the staff roles could not be loaded, and clears it once a read answers", async () => {
    let fail = true;
    const request = fakeRequest(() => [waiter], {
      [`GET ${BASE}`]: () => {
        if (fail) throw { code: "connection.failed" };
        return { staffRoles: [listed(waiter)], areas: [] };
      },
    });
    const liveData = new LiveData();
    await mount(request, { liveData });
    const retry = table()!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!;
    expect(retry).toBeTruthy();
    expect(table()!.shadowRoot!.textContent).toContain("Can't reach the box.");
    fail = false;
    retry.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => el.shadowRoot!.activeElement?.localName).toBe("h1");
    await vi.waitFor(() => expect(rowKeys()).toEqual(["role-w"]));
    expect(table()!.errorMessage).toBe("");
    expect(alertText("load-alert")).toBe("");
    liveData.clear();
  });

  it("keeps the list and says so above it when a later read fails", async () => {
    let fail = false;
    const request = fakeRequest(() => [waiter], {
      [`GET ${BASE}`]: () => {
        if (fail) throw { code: "connection.failed" };
        return { staffRoles: [listed(waiter)], areas: [] };
      },
    });
    const liveData = new LiveData();
    await mount(request, { liveData });
    fail = true;
    liveData.invalidate([{ type: "staff_roles" }]);
    await vi.waitFor(() => expect(alertText("load-alert")).toContain("Can't reach the box."));
    expect(rowKeys()).toEqual(["role-w"]);
    expect(table()!.errorMessage).toBe("");
    liveData.clear();
  });

  it("refreshes from the live query when a staff role changes elsewhere", async () => {
    let roles = [waiter];
    const liveData = new LiveData();
    await mount(
      fakeRequest(() => roles),
      { liveData },
    );
    roles = [waiter, cook];
    liveData.invalidate([{ type: "person_staff_roles" }]);
    await vi.waitFor(() => expect(rowKeys()).toEqual(["role-c", "role-w"]));
    liveData.clear();
  });

  it("opens the dialog for a new staff role from Add staff role", async () => {
    await mount(fakeRequest(() => [waiter]));
    const add = el.shadowRoot!.querySelector<HTMLElement>("[data-test=new-staff-role]")!;
    expect(add.textContent!.trim()).toBe("Add staff role");
    expect(dialog().open).toBe(false);
    await userEvent.click(add);
    await settle();
    expect(dialog().open).toBe(true);
    expect(dialog().staffRole).toBeUndefined();
  });

  it("opens the dialog on a staff role from its Edit action", async () => {
    await mount(fakeRequest(() => [waiter, cook]));
    await choose("edit-role-c");
    expect(dialog().open).toBe(true);
    expect(dialog().staffRole).toEqual(listed(cook));
  });

  it("hands a new staff role's dialog the staff roles, so it starts on a colour none uses", async () => {
    const roles = [waiter, { ...cook, colour: "blue" as const }, runner];
    await mount(fakeRequest(() => roles));
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=new-staff-role]")!);
    await settle();
    expect(dialog().staffRoles).toEqual(
      [roles[1]!, roles[2]!, roles[0]!].map((role) => listed(role)),
    );
    const colour = dialog().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
      "wt-colour-chooser[name=colour]",
    )!;
    expect(colour.value).toBe("amber");
  });

  it("hands an edited staff role's dialog every staff role, its own included", async () => {
    await mount(fakeRequest(() => [waiter, cook, runner]));
    await choose("edit-role-c");
    expect(dialog().staffRoles).toEqual([cook, runner, waiter].map((role) => listed(role)));
  });

  it("does not read the list again when the dialog is cancelled", async () => {
    const request = await mount(fakeRequest(() => [waiter]));
    await choose("edit-role-w");
    const reads = () =>
      request.mock.calls.filter(([path, method]) => path === BASE && (method ?? "GET") === "GET")
        .length;
    const before = reads();
    const closed = new Promise((resolve) =>
      dialog()
        .shadowRoot!.querySelector("wt-modal")!
        .addEventListener("wt-close", resolve, { once: true }),
    );
    dialog().shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-staff-role]")!.click();
    await closed;
    await settle();
    expect(dialog().open).toBe(false);
    expect(reads()).toBe(before);
  });

  it("with no live updates, reads again when a dialog that wrote closes, even with no saved event", async () => {
    const request = await mount(
      fakeRequest(() => [waiter], {
        [`POST ${BASE}`]: () => ({ ...runner, holderIds: [] }),
        [`PUT ${BASE}/role-r/holders`]: () => {
          throw { code: "connection.failed" };
        },
      }),
    );
    const reads = () =>
      request.mock.calls.filter(([path, method]) => path === BASE && (method ?? "GET") === "GET")
        .length;
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=new-staff-role]")!);
    await settle();
    const saved = vi.fn();
    el.addEventListener("staff-role-saved", saved);
    const inner = dialog();
    inner.shadowRoot!.querySelector("wt-input[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Runner" },
        bubbles: true,
        composed: true,
      }),
    );
    await inner.updateComplete;
    await chooseOptions(inner.shadowRoot!.querySelector("wt-combobox[name=people]")!, ["p-ana"]);
    await inner.updateComplete;
    inner.shadowRoot!.querySelector<HTMLElement>("[data-test=save-staff-role]")!.click();
    await vi.waitFor(() =>
      expect(request).toHaveBeenCalledWith(`${BASE}/role-r/holders`, "PUT", {
        personIds: ["p-ana"],
      }),
    );
    await settle();
    const before = reads();
    const closed = new Promise((resolve) =>
      inner.shadowRoot!.querySelector("wt-modal")!.addEventListener("wt-close", resolve, {
        once: true,
      }),
    );
    inner.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-staff-role]")!.click();
    await closed;
    await settle();
    expect(saved).not.toHaveBeenCalled();
    expect(reads()).toBe(before + 1);
  });

  it("with live updates, leaves the refresh after a write to the live layer", async () => {
    const liveData = new LiveData();
    const request = await mount(
      fakeRequest(() => [waiter, cook]),
      { liveData },
    );
    const reads = () =>
      request.mock.calls.filter(([path, method]) => path === BASE && (method ?? "GET") === "GET")
        .length;
    const before = reads();
    await choose("delete-role-w");
    await confirmAndClose();
    expect(request).toHaveBeenCalledWith(`${BASE}/role-w`, "DELETE");
    expect(reads()).toBe(before);
    liveData.clear();
  });

  it.each(["en", "es"] as const)(
    "names profiles left with nobody before confirming in %s",
    async (locale) => {
      setLocale(locale);
      await mount(
        fakeRequest(() => [cook], {
          [`GET ${BASE}/role-c/empty-devices`]: () => ({
            profiles: [
              { id: "front", name: "Front till" },
              { id: "bar", name: "Bar tablet" },
            ],
          }),
        }),
      );
      await choose("delete-role-c");
      expect(inDialog<HTMLElement & { heading: string }>("wt-modal").heading).toBe(
        locale === "en" ? "Delete Cook?" : "¿Eliminar Cook?",
      );
      expect(deleteDialog()!.shadowRoot!.querySelector("[data-target]")).toBeNull();
      expect(dialogText()).toContain(
        locale === "en"
          ? "Deleting it leaves nobody able to sign in on: Front till, Bar tablet."
          : "Al eliminarlo nadie podrá iniciar sesión en: Front till, Bar tablet.",
      );
      expect(confirmDelete().disabled).toBe(false);
    },
  );

  it("holds Delete while the empty-device read waits or fails and retries it", async () => {
    let answer!: (value: unknown) => void;
    let reject!: (reason: unknown) => void;
    const request = await mount(
      fakeRequest(() => [cook], {
        [`GET ${BASE}/role-c/empty-devices`]: () =>
          new Promise((resolve, refuse) => {
            answer = resolve;
            reject = refuse;
          }),
      }),
    );
    await choose("delete-role-c");
    expect(confirmDelete().disabled).toBe(true);
    reject({ code: "connection.failed" });
    await settle();
    expect(confirmDelete().disabled).toBe(true);
    expect(inDialog('.first-read-notice [role="alert"]').textContent?.trim()).toBe(
      "Can't reach the box.",
    );
    inDialog("[data-first-read-retry]").click();
    await settle();
    answer({ profiles: [] });
    await settle();
    expect(confirmDelete().disabled).toBe(false);
    expect(request.mock.calls.filter(([path]) => path.endsWith("empty-devices"))).toHaveLength(2);
  });

  it("confirms once with the holder count after reading affected profiles", async () => {
    const request = await mount(fakeRequest(() => [cook]));
    await choose("delete-role-c");
    expect(dialogText()).toContain(
      "1 person holds this role. Deleting it removes it from them, from every device and from the staffing plan. Shifts that used it keep its name.",
    );
    expect(dialogLines()).toEqual([]);
    expect(
      [...deleteDialog()!.shadowRoot!.querySelectorAll("[data-note], [data-irreversible]")].map(
        (line) => line.textContent!.trim().slice(0, 30),
      ),
    ).toEqual(["1 person holds this role. Dele", "This can't be undone."]);
    expect(confirmDelete().disabled).toBe(false);
    expect(request.mock.calls.some(([path]) => path.endsWith("delete-impact"))).toBe(false);
    await confirmAndClose();
    expect(request.mock.calls.filter(([, method]) => method === "DELETE")).toHaveLength(1);
  });

  it("shows a refused delete and leaves Delete usable", async () => {
    const request = await mount(
      fakeRequest(() => [{ ...cook, shiftCount: 0 }], {
        [`DELETE ${BASE}/role-c`]: () => {
          throw { code: "connection.failed" };
        },
      }),
    );
    await choose("delete-role-c");
    expect(dialogLines()).toEqual([]);
    expect(confirmDelete().variant).toBe("danger");
    confirmDelete().click();
    await settle();
    expect(request).toHaveBeenCalledWith(`${BASE}/role-c`, "DELETE");
    expect(await deleteMessage()).toBe(
      `Could not delete the staff role: ${codeMessage("connection.failed")}`,
    );
    expect(confirmDelete().disabled).toBe(false);
    expect(deleteDialog()).not.toBeNull();
  });

  it("words the same holder-count confirmation in Spanish and closes on Cancel", async () => {
    setLocale("es");
    await mount(fakeRequest(() => [runner]));
    await choose("delete-role-r");
    expect(dialogText()).toContain(
      STAFFING_STRINGS.es["staffing.role.delete_question"].replace("{count}", "0"),
    );
    inDialog("[data-test=delete-cancel]").click();
    await vi.waitFor(() => expect(deleteDialog()).toBeNull());
  });

  it("sends one delete for a confirmation pressed again before it answers", async () => {
    let answer!: () => void;
    const request = await mount(
      fakeRequest(() => [waiter], {
        [`DELETE ${BASE}/role-w`]: () => new Promise<void>((resolve) => (answer = resolve)),
      }),
    );
    await choose("delete-role-w");
    confirmDelete().click();
    confirmDelete().click();
    await settle();
    confirmDelete().click();
    answer();
    await settle();
    expect(request.mock.calls.filter(([, method]) => method === "DELETE")).toHaveLength(1);
  });

  it("closes the delete question, says why and reads the list again when the delete finds the staff role gone", async () => {
    let roles = [cook, waiter, runner];
    const request = await mount(
      fakeRequest(() => roles, {
        [`DELETE ${BASE}/role-r`]: () => {
          throw { code: "staff_role.not_found", params: { staffRoleId: "role-r" } };
        },
      }),
    );
    const reads = () =>
      request.mock.calls.filter(([path, method]) => path === BASE && (method ?? "GET") === "GET")
        .length;
    await choose("delete-role-r");
    const before = reads();
    roles = [cook, waiter];
    confirmDelete().click();
    await settle();
    expect(request).toHaveBeenCalledWith(`${BASE}/role-r`, "DELETE");
    expect(deleteDialog()).toBeNull();
    expect(reads()).toBe(before + 1);
    expect(rowKeys()).toEqual(["role-c", "role-w"]);
    expect(savedLinkRefusal()).toBe(GONE);
    await choose("delete-role-w");
    expect(savedLinkRefusal()).toBeUndefined();
  });

  it("keeps the delete question open when asked to close while its delete is in flight, then closes it on success", async () => {
    let answer!: (result: { outcome: "deleted"; removedFrom: number }) => void;
    const request = await mount(
      fakeRequest(() => [waiter, runner], {
        [`DELETE ${BASE}/role-r`]: () =>
          new Promise<{ outcome: "deleted"; removedFrom: number }>((resolve) => (answer = resolve)),
      }),
    );
    const reads = () =>
      request.mock.calls.filter(([path, method]) => path === BASE && (method ?? "GET") === "GET")
        .length;
    await choose("delete-role-r");
    confirmDelete().click();
    await settle();
    deleteDialog()!.dispatchEvent(
      new CustomEvent("wt-close", { detail: {}, bubbles: true, composed: true }),
    );
    await settle();
    expect(deleteDialog()).not.toBeNull();
    expect(deleteDialog()!.submitting).toBe(true);
    const before = reads();
    answer({ outcome: "deleted", removedFrom: 0 });
    await settle();
    expect(deleteDialog()).toBeNull();
    expect(reads()).toBe(before + 1);
  });

  it.each(["answers", "is refused"] as const)(
    "drops a delete that %s after the page was taken out",
    async (outcome) => {
      let settleDelete!: { resolve: () => void; reject: (error: unknown) => void };
      await mount(
        fakeRequest(() => [waiter], {
          [`DELETE ${BASE}/role-w`]: () =>
            new Promise<void>((resolve, reject) => (settleDelete = { resolve, reject })),
        }),
      );
      await choose("delete-role-w");
      confirmDelete().click();
      await settle();
      el.remove();
      if (outcome === "answers") settleDelete.resolve();
      else settleDelete.reject({ code: "connection.failed" });
      await new Promise((resolve) => setTimeout(resolve, 20));
      host.append(el);
      await settle();
      expect(deleteDialog()).toBeNull();
    },
  );

  it("creates the next staff role after a held create answers once the page was taken out and put back", async () => {
    let answer!: (value: StaffRole) => void;
    let creates = 0;
    const request = await mount(
      fakeRequest(() => [waiter], {
        [`POST ${BASE}`]: (body) => {
          creates += 1;
          if (creates === 1) return new Promise<StaffRole>((resolve) => (answer = resolve));
          return { ...cook, ...(body as object), id: "role-cook" };
        },
      }),
    );
    const typeAndSave = async (name: string) => {
      const inner = dialog();
      inner
        .shadowRoot!.querySelector("wt-input[name=name]")!
        .dispatchEvent(
          new CustomEvent("wt-change", { detail: { value: name }, bubbles: true, composed: true }),
        );
      await inner.updateComplete;
      inner.shadowRoot!.querySelector<HTMLElement>("[data-test=save-staff-role]")!.click();
      await settle();
    };
    const add = () => el.shadowRoot!.querySelector<HTMLElement>("[data-test=new-staff-role]")!;
    await userEvent.click(add());
    await settle();
    await typeAndSave("Runner");
    el.remove();
    host.append(el);
    await settle();
    await userEvent.click(add());
    await settle();
    answer({ ...runner, id: "role-runner" });
    await settle();
    await typeAndSave("Cook");
    expect(
      request.mock.calls.filter(([, method]) => method === "POST").map(([, , body]) => body),
    ).toEqual([
      { name: "Runner", colour: "blue", worksIn: null },
      { name: "Cook", colour: "blue", worksIn: null },
    ]);
    expect(request.mock.calls.filter(([, method]) => method === "PUT")).toEqual([]);
  });

  it("offers no changes to a reader", async () => {
    await mount(
      fakeRequest(() => [waiter]),
      { readOnly: true },
    );
    expect(el.shadowRoot!.querySelector("[data-test=new-staff-role]")).toBeNull();
    expect((table()!.columns as readonly DataTableColumn<StaffRole>[]).map((c) => c.key)).toEqual([
      "name",
      "works-in",
      "people",
    ]);
    expect(row("role-w").querySelector("wt-row-actions")).toBeNull();
  });

  it("speaks Spanish", async () => {
    setLocale("es");
    await mount(fakeRequest(() => [waiter, runner]));
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Roles de personal");
    expect(cells("role-w").slice(0, 3)).toEqual(["Waiter", "En todas partes", "Ana, Marc"]);
    expect(cells("role-r").slice(0, 3)).toEqual(["Runner", "En todas partes", "Sin personas"]);
    expect(el.shadowRoot!.querySelector("[data-test=new-staff-role]")!.textContent!.trim()).toBe(
      "Añadir rol de personal",
    );
  });

  it("stops watching when taken out of the page, and reads again when put back", async () => {
    const request = await mount(fakeRequest(() => [waiter]));
    const reads = () =>
      request.mock.calls.filter(([path, method]) => path === BASE && (method ?? "GET") === "GET")
        .length;
    const before = reads();
    el.remove();
    host.append(el);
    await settle();
    expect(reads()).toBe(before + 1);
    expect(rowKeys()).toEqual(["role-w"]);
  });
});
