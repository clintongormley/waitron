import { accessRoleChoices } from "./testing/access-role-fixture.js";
import { phoneDefaults as phone } from "./screens/table-codes-page.test-helpers.js";
// Dashboard search and navigation connect available modules to screens and browser history.
import { deep, venueServiceModel } from "./testing/department-receipt-app-fixture.js";
import { deferred } from "./testing/backup-settings-evidence-fixture.js";
import { page, userEvent } from "vitest/browser";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { LiveData, type DashboardRequest } from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { leaveCoordinatorFor, navigationGuardFor, type WtInput } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { DashboardApi } from "./api/client.js";
import type { DashboardApp } from "./dashboard-app.js";
import { cleanupWidgets, mountWidget, expectNoA11yViolations } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";
import { NOT_PERMITTED, words } from "./screens/table-codes-page.test-helpers.js";
import "./dashboard-app.js";

const viewport: [number, number] = [window.innerWidth, window.innerHeight];
afterEach(async () => {
  cleanupWidgets();
  setLocale("es-ES");
  vi.restoreAllMocks();
  await page.viewport(...viewport);
});
const clock = { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] };
const model = {
  businessDayClock: clock,
  clockRevision: 0,
  currentBusinessDay: "2026-10-15",
  pending: null,
  timeZone: "Europe/Madrid",
  clockReadable: true,
  dayCutover: "06:00",
  menus: [{ id: "menu", name: "Lunch menu", active: true, includes: [] }],
  seasons: [{ id: "spring", name: "Spring", startsOn: "03-01", colour: "green" }],
  currentSeasonId: "spring",
  departments: [
    {
      id: "restaurant",
      name: "Restaurant",
      active: true,
      zones: [],
      periods: [
        {
          id: "lunch",
          name: "Lunch",
          colour: "blue",
          menuId: "menu",
          staffMenuIds: [],
        },
      ],
      seasonWeeks: [
        {
          seasonId: "spring",
          week: Array.from({ length: 7 }, (_, weekday) => ({ weekday, slots: [] })),
        },
      ],
    },
  ],
};
const request = (async (path: string) => {
  const url = new URL(path, location.origin);
  if (path.includes("/opening-hours/year?"))
    return {
      ...model,
      year: Number(url.searchParams.get("year")),
      today: "2026-10-15",
      days: [],
      publicHolidaysAvailable: true,
      holidayCoverage: [],
      area: {
        addressKey: "fixture",
        readiness: "ready",
        options: [],
        required: false,
        chosen: null,
      },
      seasons: [{ id: "spring", name: "Spring", startsOn: "03-01", lastDay: "02-28" }],
    };
  if (path.includes("/staffing/month?"))
    return {
      month: url.searchParams.get("month"),
      today: "2026-10-15",
      areas: [],
      seasons: [],
      days: [],
    };
  if (path.includes("/staffing/rota?"))
    return {
      week: url.searchParams.get("week"),
      timeZone: "Europe/Madrid",
      version: null,
      seasons: [],
      days: [],
      shifts: [],
      openSwaps: [],
      people: [],
      absences: [],
      areas: [],
      staffRoles: [],
    };
  if (path.includes("/staffing/seasons/"))
    return {
      seasons: model.seasons,
      month: url.searchParams.get("month"),
      areas: [],
      cutoverChanges: [],
    };
  if (path.endsWith("/staffing/special-days/sd1"))
    return { name: "Christmas dinners", dates: [], areas: [] };
  if (path.endsWith("/staffing/staff-roles")) return { staffRoles: [], areas: [] };
  if (path.includes("/roster/breaches?"))
    return {
      breaches: [],
      rules: {
        profiles: [],
        contracts: [],
        limits: [],
        breakRule: { minutes: 0, overMinutes: 0, counts: false },
      },
    };
  if (path.endsWith("/special-days")) return [];
  if (path.endsWith("/special-days/sd1"))
    return {
      id: "sd1",
      name: "Christmas dinners",
      repeatsYearly: false,
      dates: [{ date: "2026-12-14", closedAllDay: false }],
      paint: [],
      zonePaint: [],
    };
  if (path.includes("/opening-hours/season-days?"))
    return {
      days: url.searchParams
        .get("dates")!
        .split(",")
        .map((date) => ({ date, seasonId: "spring", dayCutover: "06:00", departments: [] })),
    };
  if (path.endsWith("/floor-plan-sets/period-choices")) return { departments: [] };
  if (path.endsWith("/menu-periods/painted-in"))
    return [{ periodId: "lunch", seasons: [{ id: "spring", name: "Spring" }], specialDays: [] }];
  if (path.endsWith("/routing"))
    return {
      zones: [],
      periods: [],
      categories: [],
      products: [],
      cells: [],
      defaultStationId: null,
      stations: [],
      canMakeDefault: true,
    };
  if (path === "/management-api/venue-service") return venueServiceModel(model.departments);
  if (path.endsWith("/opening-hours")) return model;
  if (
    ["stations", "categories", "zones", "products", "printers", "devices", "printer-stations"].some(
      (name) => path === `/management-api/${name}`,
    )
  )
    return [];
  throw new Error(`Unexpected search fixture request ${path}`);
}) as DashboardRequest;
const periodsPage = "/venue-operations/department/restaurant/view/periods";
const periodsList = (el: DashboardApp) =>
  deep(el.shadowRoot!, "periods-list") as HTMLElementTagNameMap["periods-list"] | null;
async function clickCalendar(el: DashboardApp) {
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-opening-hours]")!,
  );
}
async function mount(
  options: {
    path?: string;
    locale?: string;
    theme?: "light" | "dark";
    width?: number;
    permissions?: string[];
    modules?: string[];
    request?: DashboardRequest;
    waitForScreen?: string;
  } = {},
) {
  await page.viewport(options.width ?? 1280, 800);
  history.replaceState(null, "", options.path ?? "/opening-hours/view/year");
  const session = {
    personId: "p1",
    roleIds: ["manager"],
    email: "ada@example.com",
    locale: options.locale ?? "en-GB",
    venueLocale: "en-GB",
    sessionDefault: "en-GB",
    venueName: "Search destination checks",
    permissions: options.permissions ?? ["venue.configure", "venue.view", "schedule.manage"],
    modules: options.modules ?? ["venue-service", "staffing"],
  };
  const getMe = vi.fn(async () => session);
  const liveData = new LiveData();
  const api = {
    getMe,
    listStaffPage: async () => ({ rows: [], page: 0, pageSize: 50, total: 0, anyPeople: false }),
    listAccessRoles: async () => accessRoleChoices,
    createPerson: async () => ({ id: "cy", invitationSent: true }),
    listJobRoles: async () => [],
    liveData,
    listMenus: async () => model.menus,
    listLibraryProducts: async () => [],
    listCategories: async () => [],
    getMenuSettings: async () => ({}),
    getMenuStatuses: async () => ({}),
    getMenuStatus: async () => ({ state: "unpublished", clashes: 0 }),
    getMenuStructure: async () => {
      throw new Error("No editor model in this fixture");
    },
    getGoogleConfig: async () => ({ configured: false }),
    getVenueTheme: vi.fn().mockResolvedValue({ hash: "waitron", css: "", logo: null }),
    getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "test" }),
    getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
    listAlerts: async () => ({ visible: false, alerts: [] }),
    getDiskStop: async () => ({ stopped: false, deleted: null }),
    getSalesOverview: () => new Promise(() => undefined),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<DashboardApp>(
    "dashboard-app",
    { api, request: options.request ?? request },
    options.theme,
  );
  await vi.waitFor(() =>
    expect(
      deep(
        el.shadowRoot!,
        options.waitForScreen ??
          (options.path === "/menus"
            ? "dashboard-menus-screen"
            : options.path?.startsWith("/periods")
              ? "periods-list"
              : "dashboard-opening-hours-screen"),
      ),
    ).not.toBeNull(),
  );
  if (options.width === 390)
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!);
  return { el, session, getMe, liveData };
}
async function search(el: DashboardApp, term: string) {
  const input = el.shadowRoot!.querySelector<WtInput>("[data-test=nav-search]")!;
  input.focus();
  input.shadowRoot!.querySelector("input")!.select();
  await userEvent.keyboard(term);
  await el.updateComplete;
}
const result = (el: DashboardApp, id: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-search-destination="${id}"]`);
const calendar = (el: DashboardApp) =>
  el.shadowRoot!.querySelector("dashboard-opening-hours-screen")!;
const calendarChips = (el: DashboardApp) =>
  calendar(el)?.shadowRoot?.querySelector("opening-hours-year")?.querySelector("season-chips");

it("opens Team Rota Month, Everyone and the Routes tab from search", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  vi.setSystemTime(new Date("2026-10-20T08:00:00Z"));
  const { el } = await mount();
  await search(el, "staffing");
  await userEvent.click(result(el, "staffing:month")!);
  await vi.waitFor(() =>
    expect(
      el
        .shadowRoot!.querySelector("dashboard-rota-screen")!
        .shadowRoot!.querySelector("staffing-month")
        ?.shadowRoot?.querySelector("[data-test=month]")?.textContent,
    ).toContain("2026"),
  );
  expect(location.pathname).toBe("/rota/view/month");
  await search(el, "everyone");
  await userEvent.click(result(el, "staffing:everyone")!);
  await vi.waitFor(() =>
    expect(
      el
        .shadowRoot!.querySelector("dashboard-rota-screen")!
        .shadowRoot!.querySelector("staffing-rota")
        ?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=area]")
        ?.value,
    ).toBe("everyone"),
  );
  expect(location.pathname).toBe("/rota/view/week/area/everyone");
  await search(el, "routes");
  await userEvent.click(result(el, "venue-service:prep:routing")!);
  await vi.waitFor(() =>
    expect(
      el
        .shadowRoot!.querySelector("dashboard-prep-stations-screen")
        ?.shadowRoot?.querySelector("wt-tabs")?.value,
    ).toBe("routing"),
  );
});
it("opens Rota from Team and restores it on Back from Calendar", async () => {
  const { el } = await mount({ path: "/products", waitForScreen: "dashboard-products-screen" });
  const root = el.shadowRoot!;
  const row = (key: string) => root.querySelector<HTMLElement>(`[data-test=nav-${key}]`)!;
  await search(el, "rota");
  expect(root.querySelector("#nav-group-panel-team [data-test=nav-rota]")).toBe(row("rota"));
  expect(row("rota")).not.toBeNull();
  expect(result(el, "calendar:rota")).toBeNull();

  let draft = "saved";
  const scope = leaveCoordinatorFor(el)!.register({
    id: el,
    current: () => draft,
    snapshot: (value) => value,
    equal: (left, right) => left === right,
    restore: (value) => {
      draft = value;
    },
  });
  draft = "edited";
  scope.changed();
  await userEvent.click(row("rota"));
  const question = root.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(question.open).toBe(true));
  await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
  await vi.waitFor(() => expect(question.open).toBe(false));
  expect(location.pathname).toBe("/products");
  expect(draft).toBe("edited");

  await userEvent.click(row("rota"));
  await vi.waitFor(() => expect(question.open).toBe(true));
  await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!);
  await vi.waitFor(() => expect(location.pathname).toBe("/rota"));
  expect(draft).toBe("saved");
  scope.dispose();
  const current = () =>
    [...root.querySelectorAll('.nav-item[aria-current="page"]')].map((item) =>
      item.getAttribute("data-test"),
    );
  expect(current()).toEqual(["nav-rota"]);
  expect(row("group-team").getAttribute("aria-expanded")).toBe("true");

  row("group-operations").click();
  await el.updateComplete;
  await userEvent.click(row("opening-hours"));
  await vi.waitFor(() => expect(location.pathname).toBe("/opening-hours"));
  expect(current()).toEqual(["nav-opening-hours"]);
  await vi.waitFor(() => expect(document.title).toBe("Calendar · Waitron"));

  history.back();
  await vi.waitFor(() => expect(current()).toEqual(["nav-rota"]));
  expect(location.pathname).toBe("/rota");
  expect(row("group-team").getAttribute("aria-expanded")).toBe("true");
});

it("offers Team Rota to a schedule manager without Calendar access", async () => {
  const { el } = await mount({
    path: "/staff-roles",
    waitForScreen: "dashboard-staff-roles-screen",
    permissions: ["schedule.manage"],
  });
  await search(el, "rota");
  expect(el.shadowRoot!.querySelector("[data-test=nav-rota]")).not.toBeNull();
});

it("rebuilds destinations when modules and permissions change at the next session probe", async () => {
  const { el, session, getMe } = await mount();
  await search(el, "everyone");
  expect(result(el, "staffing:everyone")).not.toBeNull();
  await search(el, "rota");
  expect(el.shadowRoot!.querySelector("[data-test=nav-rota]")).not.toBeNull();
  session.permissions = ["venue.view"];
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(getMe.mock.calls.length).toBeGreaterThan(1));
  await vi.waitFor(() => expect(result(el, "staffing:everyone")).toBeNull());
  expect(el.shadowRoot!.querySelector("[data-test=nav-rota]")).not.toBeNull();
  await search(el, "staffing");
  expect(result(el, "staffing:month")).not.toBeNull();
  session.modules = ["venue-service"];
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(result(el, "staffing:month")).toBeNull());
  expect(el.shadowRoot!.querySelector("[data-test=nav-rota]")).toBeNull();
});
it.each([
  ["season", "spring"],
  ["special-day", "sd1"],
])(
  "switches the Calendar's %s editor through Staffing and closes to the original view",
  async (kind, id) => {
    const origin = "/opening-hours/view/month/month/2026-12";
    const { el } = await mount({
      path: `/opening-hours/view/${kind}/${kind}/${id}?back=${encodeURIComponent(origin)}`,
    });
    const hoursPainter = () => calendar(el)?.shadowRoot?.querySelector(`${kind}-painter`);
    const toggle = () => hoursPainter()?.shadowRoot?.querySelector("wt-segmented-control");
    await expect.poll(toggle).toBeTruthy();
    const coordinator = leaveCoordinatorFor(el)!;
    const draft = { amount: 0 };
    const scope = coordinator.register({
      id: hoursPainter()!,
      current: () => draft.amount,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        draft.amount = value;
      },
    });
    draft.amount = 1;
    scope.changed();
    const change = () =>
      page.elementLocator(toggle()!).getByRole("radio", { name: "Staffing" }).click();
    await change();
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
    await expect.poll(() => question.open).toBe(false);
    expect(draft.amount).toBe(1);
    expect(toggle()!.value).toBe("hours");

    await change();
    await expect.poll(() => question.open).toBe(true);
    await userEvent.click(
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!,
    );
    await expect.poll(() => location.pathname).toContain(`/rota/view/month/`);
    expect(location.pathname).toContain(`/painter/${kind}/${kind}/${id}`);
    expect(draft.amount).toBe(0);
    scope.dispose();
    const editor = () =>
      el
        .shadowRoot!.querySelector("dashboard-rota-screen")
        ?.shadowRoot?.querySelector(`staffing-${kind}-painter`);
    const dismiss = () =>
      editor()
        ?.shadowRoot?.querySelector("painter-frame")
        ?.shadowRoot?.querySelector<HTMLElement>("[data-test=dismiss]");
    await expect.poll(dismiss).toBeTruthy();
    await userEvent.click(dismiss()!);
    await expect.poll(() => location.pathname + location.search).toBe(origin);
  },
);

it.each(["staffing", "opening hours"] as const)(
  "closes the %s editor back to the Team week that opened Staffing needs",
  async (side) => {
    const origin = "/rota/view/week/week/2026-11-30";
    const { el } = await mount({ path: origin, waitForScreen: "dashboard-rota-screen" });
    const rota = () => el.shadowRoot!.querySelector("dashboard-rota-screen")!;
    const needs = () => rota().shadowRoot?.querySelector<HTMLElement>("[data-test=staffing-needs]");
    await expect.poll(needs).toBeTruthy();
    await userEvent.click(needs()!);
    const staffing = () => rota().shadowRoot?.querySelector("staffing-season-painter");
    if (side === "opening hours") {
      const toggle = () => staffing()?.shadowRoot?.querySelector("wt-segmented-control");
      await expect.poll(toggle).toBeTruthy();
      await page.elementLocator(toggle()!).getByRole("radio", { name: "Opening hours" }).click();
    }
    const painter =
      side === "staffing"
        ? staffing
        : () => calendar(el)?.shadowRoot?.querySelector("season-painter");
    const dismiss = () =>
      painter()
        ?.shadowRoot?.querySelector("painter-frame")
        ?.shadowRoot?.querySelector<HTMLElement>("[data-test=dismiss]");
    await expect.poll(dismiss).toBeTruthy();
    await userEvent.click(dismiss()!);
    await expect.poll(() => location.pathname + location.search).toBe(origin);
  },
);

it("closes a switched direct staffing link to Team Month", async () => {
  const { el } = await mount({
    path: "/rota/view/month/month/2026-12/painter/season/season/spring",
    waitForScreen: "dashboard-rota-screen",
  });
  const toggle = () =>
    el
      .shadowRoot!.querySelector("dashboard-rota-screen")
      ?.shadowRoot?.querySelector("staffing-season-painter")
      ?.shadowRoot?.querySelector("wt-segmented-control");
  await expect.poll(toggle).toBeTruthy();
  await page.elementLocator(toggle()!).getByRole("radio", { name: "Opening hours" }).click();
  const dismiss = () =>
    calendar(el)
      ?.shadowRoot?.querySelector("season-painter")
      ?.shadowRoot?.querySelector("painter-frame")
      ?.shadowRoot?.querySelector<HTMLElement>("[data-test=dismiss]");
  await expect.poll(dismiss).toBeTruthy();
  await userEvent.click(dismiss()!);
  await expect
    .poll(() => location.pathname + location.search)
    .toBe("/rota/view/month/month/2026-12");
});
it.each(["/seasons", "/seasons/season/spring", "/seasons/view/new"])(
  "replaces the retired %s address with Calendar Year",
  async (path) => {
    const { el } = await mount({ path });
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year");
    expect(el.shadowRoot!.querySelector("[data-test=nav-seasons]")).toBeNull();
    await expect.poll(() => calendarChips(el)?.seasons.map(({ name }) => name)).toEqual(["Spring"]);
  },
);

it.each([
  ["en-GB", "seasons"],
  ["es-ES", "temporadas"],
])("searching in %s for %s opens Calendar Year", async (locale, word) => {
  const { el } = await mount({ path: "/periods", locale });
  await search(el, word);
  const hit = result(el, "venue-service:seasons");
  expect(hit, "Calendar search destination for seasons").not.toBeNull();
  expect(hit!.textContent).toContain(locale === "es-ES" ? "Calendario" : "Calendar");
  await userEvent.click(hit!);
  await expect.poll(() => location.pathname).toBe("/opening-hours/view/year");
  await expect.poll(() => calendarChips(el)?.seasons.map(({ name }) => name)).toEqual(["Spring"]);
});
it.each(["light", "dark"] as const)(
  "searching peri finds and opens the Periods page (%s)",
  async (theme) => {
    const { el } = await mount({ theme });
    expect(el.shadowRoot!.querySelector("[data-test=nav-periods]")).toBeNull();
    await search(el, "peri");
    await userEvent.click(result(el, "venue-service:periods")!);
    await vi.waitFor(() =>
      expect(
        periodsList(el)
          ?.shadowRoot?.querySelector("wt-data-table")
          ?.shadowRoot?.querySelector("a.row-activate"),
      ).toBeTruthy(),
    );
    expect(location.pathname).toBe(periodsPage);
    await expectNoA11yViolations(periodsList(el)!);
  },
);
it("opens the new period form from its saved address", async () => {
  const { el } = await mount({ path: "/periods/view/new" });
  await expect.poll(() => location.pathname).toBe(periodsPage + "/period/new");
  await expect.poll(() => deep(el.shadowRoot!, "period-dialog")).toBeTruthy();
});
it("searching for Floor plans finds the department destination", async () => {
  const { el } = await mount();
  expect(el.shadowRoot!.querySelector("[data-test=nav-floor-plans]")).toBeNull();
  await search(el, "floor plans");
  await userEvent.click(result(el, "venue-service:floor-plans")!);
  await expect.poll(() => location.pathname).toContain("/venue-operations/department/restaurant");
});
it.each(["light", "dark"] as const)(
  "real search destinations fit phones and desktops in both languages (%s)",
  async (theme) => {
    for (const width of [390, 1280])
      for (const locale of ["en-GB", "es-ES"]) {
        const { el } = await mount({ theme, width, locale });
        await search(el, locale === "es-ES" ? "rutas" : "routes");
        const row = result(el, "venue-service:prep:routing")!;
        expect(row.checkVisibility()).toBe(true);
        await expect.poll(() => row.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        await expect.poll(() => row.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
        await page.screenshot({
          path: `__screenshots__/a727-look/search-${theme}-${width}-${locale}.png`,
        });
        await search(el, locale === "es-ES" ? "temporadas" : "seasons");
        await userEvent.click(result(el, "venue-service:seasons")!);
        await expect
          .poll(() => calendarChips(el)?.seasons.map(({ name }) => name))
          .toEqual(["Spring"]);
        const native = calendar(el);
        await expect.poll(() => native.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        await expect.poll(() => native.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        await page.screenshot({
          path: `__screenshots__/a727-look/seasons-${theme}-${width}-${locale}.png`,
        });
        cleanupWidgets();
      }
  },
);

it.each(["sidebar", "Back", "Back within Calendar", "loss of edit rights"])(
  "whether the real shell protects the Calendar season draft on %s",
  async (way) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.setSystemTime(new Date("2026-10-20T08:00:00Z"));
    const { el } = await mount({ path: "/periods" });
    await clickCalendar(el);
    await expect.poll(() => calendarChips(el)?.seasons.map(({ name }) => name)).toEqual(["Spring"]);
    const withinYear = way === "Back within Calendar";
    if (withinYear) await navigationGuardFor(window)!.write("/opening-hours/view/year/year/2027");
    const calendarPath = location.pathname;
    const editingPath = calendarPath + "/edit-season/spring";
    const menu = calendarChips(el)!.shadowRoot!.querySelector("wt-row-actions")!;
    await menu.updateComplete;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await userEvent.click(menu.querySelector<HTMLElement>("[data-test=season-edit]")!);
    const editor = () => calendar(el)?.shadowRoot?.querySelector("seasons-window");
    await expect.poll(editor).toBeTruthy();
    const input = editor()!.shadowRoot!.querySelector<WtInput>("wt-input")!;
    await input.updateComplete;
    await userEvent.fill(input.shadowRoot!.querySelector("input")!, "Late spring");
    await expect.poll(() => leaveCoordinatorFor(el)!.isDirty()).toBe(true);
    if (way === "loss of edit rights") {
      calendar(el).readOnly = true;
      await expect.poll(() => location.pathname).toBe(calendarPath);
      expect(editor()).toBeFalsy();
      expect(calendar(el).shadowRoot!.querySelector("wt-banner")?.message).toBe(
        "You don't have permission to edit this season.",
      );
      expect(leaveCoordinatorFor(el)!.isDirty()).toBe(false);
      history.back();
      await expect.poll(() => location.pathname).toBe(periodsPage);
      return;
    }
    const leave = () => {
      if (way !== "sidebar") history.back();
      else el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-venue-operations]")!.click();
    };
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    leave();
    await expect.poll(() => question.open).toBe(true);
    await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
    await expect.poll(() => question.open).toBe(false);
    expect(location.pathname).toBe(editingPath);
    expect(input.value).toBe("Late spring");
    leave();
    await expect.poll(() => question.open).toBe(true);
    await userEvent.click(
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!,
    );
    if (way !== "sidebar") {
      await expect.poll(() => location.pathname).toBe(calendarPath);
      await expect.poll(editor).toBeFalsy();
      history.forward();
      await expect
        .poll(() => editor()?.shadowRoot?.querySelector<WtInput>("wt-input")?.value)
        .toBe("Spring");
      history.back();
      await expect.poll(() => location.pathname).toBe(calendarPath);
      history.back();
    }
    await expect
      .poll(() => location.pathname)
      .toBe(withinYear ? "/opening-hours" : way === "sidebar" ? "/venue-operations" : periodsPage);
    await expect.poll(editor).toBeFalsy();
    expect(leaveCoordinatorFor(el)!.isDirty()).toBe(false);
  },
);
it("Painted in opens its painter through the shell and Close returns to Periods", async () => {
  const department = "/venue-operations/department/restaurant";
  const list = department + "/view/periods";
  const { el } = await mount({
    path: department,
    waitForScreen: "dashboard-venue-operations-screen",
  });
  const tab = () => deep(el.shadowRoot!, 'button[data-key="periods"]');
  await expect.poll(tab).toBeTruthy();
  await userEvent.click(tab()!);
  await expect.poll(() => location.pathname).toBe(list);
  const chip = () =>
    deep(el.shadowRoot!, "periods-list")
      ?.shadowRoot?.querySelector("wt-data-table")
      ?.shadowRoot?.querySelector<HTMLAnchorElement>("a[data-painted-in]");
  await vi.waitFor(() => expect(chip()).toBeTruthy());
  const navigation = vi.spyOn(history, "pushState");
  const back = vi.spyOn(history, "back");
  const preventNativeNavigation = (event: MouseEvent) => {
    if (event.composedPath().includes(chip()!)) event.preventDefault();
  };
  document.addEventListener("click", preventNativeNavigation);
  try {
    await userEvent.click(chip()!);
    await vi.waitFor(() =>
      expect(location.pathname).toBe(
        "/opening-hours/view/season/season/spring/department/restaurant",
      ),
    );
    expect(location.search).toBe("?back=" + encodeURIComponent(list));
    expect(navigation).toHaveBeenCalledTimes(1);
    const painter = calendar(el).shadowRoot!.querySelector("season-painter")!;
    await vi.waitFor(() => expect(painter.shadowRoot?.querySelector("painter-frame")).toBeTruthy());
    const frame = painter.shadowRoot!.querySelector("painter-frame")!;
    await frame.updateComplete;
    await userEvent.click(frame.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!);
    await vi.waitFor(() => expect(location.pathname).toBe(list));
    expect(back).toHaveBeenCalledTimes(1);
    await expect.poll(() => deep(el.shadowRoot!, "periods-list")).not.toBeNull();
  } finally {
    document.removeEventListener("click", preventNativeNavigation);
  }
});
it("uses phone rows for periods when the dashboard sidebar leaves less than 600 pixels", async () => {
  const key = "waitron-dashboard-sidebar-folded";
  const previous = localStorage.getItem(key);
  try {
    const { el } = await mount({ path: "/periods", width: 800 });
    const toggle = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!;
    if (toggle.getAttribute("aria-expanded") !== "true") await userEvent.click(toggle);
    await expect.poll(() => toggle.getAttribute("aria-expanded")).toBe("true");
    const periods = periodsList(el)!;
    await expect.poll(() => periods.getBoundingClientRect().width).toBeLessThan(600);
    expect(periods.getBoundingClientRect().width).toBeGreaterThan(300);
    await expect
      .poll(() =>
        periods.shadowRoot
          ?.querySelector("wt-data-table")
          ?.shadowRoot?.querySelector('[data-row-key="period:lunch"] [part="phone-row"]')
          ?.checkVisibility(),
      )
      .toBe(true);
    expect(periods.scrollWidth).toBe(periods.clientWidth);
  } finally {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  }
});

it("opens the week after Add and can reopen it from Set hours after Cancel", async () => {
  const read = structuredClone(model);
  const { el } = await mount({
    path: "/periods",
    request: (async (path, method, body, options) => {
      if (method === "POST" && path.endsWith("/departments/restaurant/menu-periods")) {
        read.departments[0]!.periods.push({
          ...model.departments[0]!.periods[0]!,
          id: "brunch",
          name: "Brunch",
          colour: "green",
        });
        return { id: "brunch" };
      }
      if (path.endsWith("/opening-hours")) return structuredClone(read);
      if (path.endsWith("/menu-periods/painted-in")) {
        const current = (await request(path, method, body, options)) as {
          periodId: string;
          seasons: unknown[];
          specialDays: unknown[];
        }[];
        return read.departments[0]!.periods.length === 1
          ? current
          : [...current, { periodId: "brunch", seasons: [], specialDays: [] }];
      }
      return request(path, method, body, options);
    }) as DashboardRequest,
  });
  const periods = () => periodsList(el)?.shadowRoot;
  const add = () => periods()?.querySelector<HTMLElement>("[data-test=add-period]");
  await expect.poll(() => add()?.hasAttribute("disabled")).toBe(false);
  await userEvent.click(add()!);
  const editor = () => periods()?.querySelector("period-dialog")?.shadowRoot;
  await expect.poll(() => editor()?.querySelector("[name=name]")).toBeTruthy();
  for (const [field, value] of [
    ["name", "Brunch"],
    ["menuId", "menu"],
  ]) {
    editor()!
      .querySelector(`[name=${field}]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
  }
  await userEvent.click(editor()!.querySelector<HTMLElement>("[data-test=save-period]")!);
  const href = "/opening-hours/view/season/season/spring/department/restaurant/paint/brunch";
  const painter = () => calendar(el).shadowRoot!.querySelector("season-painter")?.shadowRoot;
  for (const entry of ["after Add", "after Set hours"]) {
    await expect.poll(() => location.pathname).toBe(href);
    expect(location.search).toBe("?back=" + encodeURIComponent(periodsPage));
    const brush = () => painter()?.querySelector("paint-grid")?.chosen;
    await expect.poll(brush).toBe("brunch");
    const cancel = () =>
      painter()
        ?.querySelector("painter-frame")
        ?.shadowRoot?.querySelector<HTMLElement>("[data-test=cancel]");
    await expect.poll(cancel).toBeTruthy();
    await userEvent.click(cancel()!);
    await expect.poll(() => location.pathname).toBe(periodsPage);
    const setHours = () =>
      periods()
        ?.querySelector("wt-data-table")
        ?.shadowRoot?.querySelector<HTMLAnchorElement>(
          'tr[data-row-key="period:brunch"] a[href*="/paint/"]',
        );
    await expect.poll(() => setHours()?.textContent?.trim()).toBe("Set hours");
    if (entry === "after Add") await userEvent.click(setHours()!);
  }
});

it("a direct Painted in address closes to Periods without stepping outside this document", async () => {
  const { el } = await mount({
    path: "/opening-hours/view/season/season/spring/department/restaurant?back=/periods",
  });
  const back = vi.spyOn(history, "back").mockImplementation(() => {});
  const painter = () => calendar(el).shadowRoot!.querySelector("season-painter");
  await vi.waitFor(() =>
    expect(painter()?.shadowRoot?.querySelector("painter-frame")).toBeTruthy(),
  );
  const frame = painter()!.shadowRoot!.querySelector("painter-frame")!;
  await frame.updateComplete;
  await userEvent.click(frame.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!);
  await vi.waitFor(() => expect(location.pathname).toBe(periodsPage));
  expect(back).not.toHaveBeenCalled();
});
describe("inline period editing inside the real shell", () => {
  const seasonBase = "/opening-hours/view/season/season/spring/department/restaurant";
  const specialBase = "/opening-hours/view/special-day/special-day/sd1";
  async function openPeriodEditor(el: DashboardApp, painter: HTMLElement, base: string) {
    const pushed = vi.spyOn(history, "pushState");
    expect(painter.shadowRoot!.querySelector("[data-test=periods-link]")).toBeNull();
    await userEvent.click(painter.shadowRoot!.querySelector<HTMLElement>('[data-test^="edit-"]')!);
    await vi.waitFor(() =>
      expect(painter.shadowRoot!.querySelector("period-dialog")).not.toBeNull(),
    );
    expect(location.pathname).toBe(base);
    expect(pushed.mock.calls).toEqual([]);
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  }

  it.each([true, false])(
    "opens the period editor over the season painter, with paint %s, keeping the painter",
    async (dirty) => {
      const { el } = await mount({ path: seasonBase });
      await vi.waitFor(() =>
        expect(
          calendar(el)
            .shadowRoot!.querySelector("season-painter")
            ?.shadowRoot?.querySelector("paint-grid"),
        ).not.toBeNull(),
      );
      const painter = calendar(el).shadowRoot!.querySelector("season-painter")!;
      const grid = painter.shadowRoot!.querySelector("paint-grid")!;
      const painted = [{ periodId: "lunch", startsAt: "12:00", endsAt: "14:00" }];
      if (dirty) {
        grid.dispatchEvent(
          new CustomEvent("paint-change", {
            detail: { key: "3", day: painted },
            bubbles: true,
            composed: true,
          }),
        );
        await painter.updateComplete;
      }
      expect(leaveCoordinatorFor(el)!.isDirty()).toBe(dirty);
      await openPeriodEditor(el, painter, seasonBase);
      expect(calendar(el).shadowRoot!.querySelector("season-painter")).toBe(painter);
      if (dirty) expect(grid.days.get("3")).toEqual(painted);
      expect(leaveCoordinatorFor(el)!.isDirty()).toBe(dirty);
    },
  );

  it("opens the period editor over the special-day painter, keeping its unsaved name", async () => {
    const { el } = await mount({ path: specialBase });
    await vi.waitFor(() =>
      expect(
        calendar(el)
          .shadowRoot!.querySelector("special-day-painter")
          ?.shadowRoot?.querySelector("wt-input[name=name]"),
      ).not.toBeNull(),
    );
    const painter = calendar(el).shadowRoot!.querySelector("special-day-painter")!;
    const name = () => painter.shadowRoot!.querySelector<WtInput>("wt-input[name=name]")!.value;
    await vi.waitFor(() => expect(name()).toBe("Christmas dinners"));
    painter.shadowRoot!.querySelector("wt-input[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Staff party" },
        bubbles: true,
        composed: true,
      }),
    );
    await painter.updateComplete;
    expect(leaveCoordinatorFor(el)!.isDirty()).toBe(true);
    await openPeriodEditor(el, painter, specialBase);
    expect(calendar(el).shadowRoot!.querySelector("special-day-painter")).toBe(painter);
    expect(name()).toBe("Staff party");
    expect(leaveCoordinatorFor(el)!.isDirty()).toBe(true);
  });
});
it("search finds Cancellations and discounts only with its permission", async () => {
  const { el, session } = await mount({
    modules: ["venue-service", "adjustments"],
    permissions: ["venue.view"],
  });
  const page = () => el.shadowRoot!.querySelector('[data-test="nav-adjustment-reasons"]');
  await search(el, "cancellations");
  expect(page()).toBeNull();
  session.permissions = ["venue.view", "adjustment.manage"];
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(page()).not.toBeNull());
  await search(el, "adjustment");
  expect(result(el, "settings:adjustment-reasons")).toBeNull();
  await search(el, "kitchen");
  expect(
    el.shadowRoot!.querySelectorAll('[data-search-destination="settings:kitchen"]'),
  ).toHaveLength(0);
  for (const key of ["business", "venue", "languages"]) {
    await search(el, key);
    expect(result(el, `settings:${key}`)).not.toBeNull();
  }
});

it.each(["parent", "Back", "sidebar", "Cancel"])(
  "the real shell protects a Periods page draft on %s",
  async (way) => {
    const { el } = await mount({ path: "/periods" });
    const screen = periodsList(el)!;
    await expect.poll(() => screen.shadowRoot!.querySelector("wt-data-table")).not.toBeNull();
    const table = screen.shadowRoot!.querySelector("wt-data-table")!;
    await expect.poll(() => table.shadowRoot!.querySelector("a.row-activate")).not.toBeNull();
    await userEvent.click(table.shadowRoot!.querySelector<HTMLElement>("a.row-activate")!);
    await expect.poll(() => location.pathname).toBe(periodsPage + "/period/lunch");
    const editor = screen.shadowRoot!.querySelector("period-dialog")!;
    await editor.updateComplete;
    const input = editor.shadowRoot!.querySelector<WtInput>("[name=name]")!;
    input.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Late lunch" },
        bubbles: true,
        composed: true,
      }),
    );
    await editor.updateComplete;
    const leave = async () => {
      if (way === "Back") history.back();
      else if (way === "Cancel")
        await userEvent.click(
          editor.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!,
        );
      else if (way === "parent")
        await userEvent.click(screen.shadowRoot!.querySelector<HTMLElement>("nav.parent-link a")!);
      else await clickCalendar(el);
    };
    await leave();
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
    await expect.poll(() => question.open).toBe(false);
    expect(location.pathname).toBe(periodsPage + "/period/lunch");
    expect(
      periodsList(el)!
        .shadowRoot!.querySelector("period-dialog")!
        .shadowRoot!.querySelector<WtInput>("[name=name]")!.value,
    ).toBe("Late lunch");
    await leave();
    await expect.poll(() => question.open).toBe(true);
    await userEvent.click(
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!,
    );
    await expect
      .poll(() => location.pathname)
      .toBe(way === "sidebar" ? "/opening-hours" : periodsPage);
    expect(leaveCoordinatorFor(el)!.isDirty()).toBe(false);
  },
);

it("returns a dirty Periods editor to the list when a session refresh removes editing access", async () => {
  const { el, session, getMe } = await mount({ path: "/periods/period/lunch" });
  const screen = periodsList(el)!;
  await expect.poll(() => screen.shadowRoot!.querySelector("period-dialog")).not.toBeNull();
  const editor = screen.shadowRoot!.querySelector("period-dialog")!;
  await editor.updateComplete;
  editor.shadowRoot!.querySelector<WtInput>("[name=name]")!.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "Late lunch" },
      bubbles: true,
      composed: true,
    }),
  );
  await editor.updateComplete;
  expect(leaveCoordinatorFor(el)!.isDirty()).toBe(true);
  const reads = getMe.mock.calls.length;
  session.permissions = ["venue.view"];
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => getMe.mock.calls.length).toBeGreaterThan(reads);
  const current = () => periodsList(el)!;
  await expect.poll(() => current()?.readOnly).toBe(true);
  await expect.poll(() => location.pathname).toBe(periodsPage);
  expect(screen.isConnected).toBe(false);
  expect(current().shadowRoot!.querySelector("period-dialog")).toBeNull();
  expect(current().shadowRoot!.querySelector("wt-data-table")!.closest("[hidden]")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(leaveCoordinatorFor(el)!.isDirty()).toBe(false);
});

const openingHours = "/management-api/venue-service/opening-hours";
const usagePermissions = ["menu.manage", "venue.view", "venue.configure"];
const menusTable = (el: DashboardApp) =>
  el
    .shadowRoot!.querySelector("dashboard-menus-screen")
    ?.shadowRoot?.querySelector("wt-data-table");
const periodLink = (el: DashboardApp) =>
  menusTable(el)?.shadowRoot?.querySelector<HTMLAnchorElement>(
    'a[href="/venue-operations/department/restaurant/view/periods/period/lunch"]',
  );

it("opens the exact period from Menus and follows changes passively while the list is open", async () => {
  const read = vi.fn(request);
  const { el, liveData } = await mount({
    path: "/menus",
    request: read as DashboardRequest,
    permissions: usagePermissions,
  });
  await expect.poll(() => periodLink(el)?.textContent?.trim()).toBe("Lunch");
  expect(read).toHaveBeenCalledWith(openingHours, "GET", undefined, { passive: true });
  const reads = () => read.mock.calls.filter(([path]) => path === openingHours).length;
  const first = reads();
  liveData.invalidate([{ type: "products" }]);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(reads()).toBe(first);
  liveData.invalidate([{ type: "menu_periods" }]);
  await expect.poll(reads).toBe(first + 1);

  await userEvent.click(periodLink(el)!);
  await expect
    .poll(() => location.pathname)
    .toBe("/venue-operations/department/restaurant/view/periods/period/lunch");
  const editor = () =>
    deep(el.shadowRoot!, "periods-list")?.shadowRoot?.querySelector("period-dialog");
  await expect
    .poll(() => editor()?.shadowRoot?.querySelector<WtInput>("[name=name]")?.value)
    .toBe("Lunch");
  expect(reads()).toBe(first + 2);
  history.back();
  await expect.poll(() => location.pathname).toBe("/menus");
  await expect.poll(() => periodLink(el)).toBeTruthy();
  await userEvent.click(periodLink(el)!);
  await expect
    .poll(() => editor()?.shadowRoot?.querySelector("wt-button[slot=cancel]"))
    .toBeTruthy();
  await userEvent.click(
    editor()!.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!,
  );
  await expect
    .poll(() => location.pathname)
    .toBe("/venue-operations/department/restaurant/view/periods");
  history.back();
  await expect
    .poll(() =>
      menusTable(el)?.shadowRoot?.querySelector<HTMLElement>(
        'tr[data-row-key="menu"] a.row-activate',
      ),
    )
    .toBeTruthy();
  await userEvent.click(
    menusTable(el)!.shadowRoot!.querySelector<HTMLElement>(
      'tr[data-row-key="menu"] [part="name"]',
    )!,
    { force: true },
  );
  await expect.poll(() => location.pathname).toMatch(/^\/menus\/menu\/menu/);
  await expect.poll(() => menusTable(el)).toBeNull();
  const inEditor = reads();
  liveData.invalidate([{ type: "menu_periods" }]);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(reads()).toBe(inEditor);
});

it("shows plain period names after edit access ends and stops the watch when read access ends", async () => {
  let finish!: (value: unknown) => void;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const read = vi.fn(request);
  const { el, session, liveData } = await mount({
    path: "/menus",
    request: read as DashboardRequest,
    permissions: usagePermissions,
  });
  await expect.poll(() => periodLink(el)).toBeTruthy();
  session.permissions = ["menu.manage", "venue.view"];
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => periodLink(el)).toBeNull();
  const row = () => menusTable(el)?.shadowRoot?.querySelector('tr[data-row-key="menu"]');
  await expect
    .poll(() => [...(row()?.querySelectorAll("td") ?? [])][2]?.textContent)
    .toContain("Lunch");
  expect(periodLink(el)).toBeNull();
  const reads = () => read.mock.calls.filter(([path]) => path === openingHours).length;
  read.mockImplementationOnce(() => pending);
  liveData.invalidate([{ type: "menu_periods" }]);
  await expect.poll(() => read.mock.results.at(-1)?.value === pending).toBe(true);
  session.permissions = ["menu.manage"];
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => menusTable(el)?.shadowRoot?.querySelectorAll("th").length).toBe(3);
  finish({
    ...model,
    departments: [
      {
        ...model.departments[0],
        periods: [{ ...model.departments[0]!.periods[0], name: "Stale period" }],
      },
    ],
  });
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(row()?.textContent).not.toContain("Stale period");
  expect(menusTable(el)?.shadowRoot?.querySelectorAll("th")).toHaveLength(3);
  expect(periodLink(el)).toBeNull();
  const afterAccessEnded = reads();
  liveData.invalidate([{ type: "menu_periods" }]);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(reads()).toBe(afterAccessEnded);
});

it("does not read periods when the venue-service module is disabled", async () => {
  const read = vi.fn(request);
  const { el } = await mount({
    path: "/menus",
    request: read as DashboardRequest,
    permissions: usagePermissions,
    modules: [],
  });
  await expect
    .poll(() => menusTable(el)?.shadowRoot?.querySelector('tr[data-row-key="menu"]'))
    .toBeTruthy();
  expect(read.mock.calls.some(([path]) => path === openingHours)).toBe(false);
});

it("refuses to mount with two enabled menu usage providers", async () => {
  const contributions = DASHBOARD_MODULES as unknown as Record<string, unknown>[];
  const venue = contributions.find((entry) => entry.module === "venue-service")!;
  const duplicate = {
    module: "another",
    strings: { en: {}, es: {} },
    menuPeriodUsage: venue.menuPeriodUsage,
  };
  contributions.push(duplicate);
  try {
    const { el } = await mount({
      path: "/menus",
      permissions: usagePermissions,
      modules: ["venue-service", "another"],
      waitForScreen: "dashboard-login-screen",
    });
    expect(menusTable(el)).toBeUndefined();
  } finally {
    contributions.pop();
  }
});

it.each(["edit", "save", "delete", "publication", "direct publication", "removal"])(
  "Back protects a shift during %s",
  async (action) => {
    const { rotaWeek } = await import("@waitron/dashboard-modules/src/testing/rota.js");
    const pending = deferred<void>();
    const write = vi.fn(() => pending.promise);
    const direct = action === "direct publication";
    const publication = direct || action === "publication";
    const path = direct
      ? "/rota/view/week/week/2026-11-30/area/everyone/by/person"
      : "/rota/view/week/area/everyone/by/person";
    let refreshed = false;
    const { el, liveData } = await mount({
      path: direct ? path + "/shift/filled" : path,
      waitForScreen: "dashboard-rota-screen",
      request: (async (url: string) => {
        if (url.includes("/rota/shifts/")) {
          if (publication) throw { code: "roster.not_draft" };
          return write();
        }
        if (url.includes("/staffing/rota?")) {
          const read = rotaWeek(new URL(url, location.origin).searchParams.get("week")!);
          if (refreshed && publication) read.version!.status = "published";
          if (refreshed && action === "removal") {
            read.shifts = read.shifts.filter((s) => s.shiftId !== "filled");
            read.days[1]!.areas[0]!.match.slots[0]!.status = { kind: "unfilled" };
          }
          return read;
        }
        return request(url, "GET");
      }) as DashboardRequest,
    });
    const root = () =>
      el
        .shadowRoot!.querySelector("dashboard-rota-screen")
        ?.shadowRoot?.querySelector("staffing-rota")?.shadowRoot;
    const card = () =>
      root()
        ?.querySelector("rota-by-person")
        ?.shadowRoot?.querySelector<HTMLElement>("[data-shift=filled]");
    await expect.poll(card).toBeTruthy();
    const link = card()!.getAttribute("href");
    const push = vi.spyOn(history, "pushState");
    const position = () => navigationGuardFor(window)!.position.index;
    const before = position();
    if (!direct) await userEvent.click(card()!);
    await expect.poll(() => location.pathname).toBe(link);
    expect(push).toHaveBeenCalledTimes(direct ? 0 : 1);
    const dialog = () => root()?.querySelector("rota-shift-dialog")?.shadowRoot;
    const end = () => dialog()?.querySelector<WtInput>("[name=endsAt]");
    await expect.poll(end).toBeTruthy();
    if (action !== "delete") {
      end()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "18:00" } }));
      await expect.poll(() => end()?.value).toBe("18:00");
    }
    if (publication || action === "removal") {
      refreshed = true;
      liveData.invalidate([{ type: "shifts" }]);
      if (publication) {
        await expect.poll(() => root()?.querySelector("[data-test=change-week]")).toBeTruthy();
        expect(end()?.value).toBe("18:00");
        expect(location.pathname).toBe(link);
        await userEvent.click(dialog()!.querySelector<HTMLElement>("[data-test=save]")!);
        const reload = () => dialog()?.querySelector<HTMLElement>("[data-reload]");
        await expect.poll(reload).toBeTruthy();
        await userEvent.click(reload()!);
        await expect.poll(() => location.pathname).toBe(path);
        expect(position()).toBe(before);
      } else {
        await expect.poll(card).toBeNull();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        expect(end()?.value).toBe("18:00");
        expect(location.pathname).toBe(link);
      }
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    } else if (action === "edit") {
      for (const choice of ["keep", "discard"]) {
        history.back();
        const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
        await expect.poll(() => question.open).toBe(true);
        await userEvent.click(
          question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!,
        );
        await expect.poll(() => question.open).toBe(false);
        if (choice === "keep") expect(end()?.value).toBe("18:00");
      }
      await expect.poll(() => location.pathname).toBe(path);
      history.forward();
      await expect.poll(() => location.pathname).toBe(link);
      await expect.poll(() => end()?.value).toBe("17:00");
    } else {
      await userEvent.click(dialog()!.querySelector<HTMLElement>(`[data-test=${action}]`)!);
      if (action === "delete") {
        const confirm = () =>
          dialog()
            ?.querySelector("wt-delete-dialog")
            ?.shadowRoot?.querySelector<HTMLElement>("[data-test=delete-confirm]");
        await expect.poll(confirm).toBeTruthy();
        await userEvent.click(confirm()!);
      }
      await expect.poll(() => write.mock.calls.length).toBe(1);
      expect(await navigationGuardFor(window)!.write(path)).not.toBe("proceeded");
      expect(location.pathname).toBe(link);
      pending.resolve();
      await expect.poll(() => location.pathname).toBe(path);
      await expect.poll(() => card()?.matches(":focus")).toBe(true);
    }
  },
);

it("goes Back from a staffing day link to the same Month and area", async () => {
  const season = deferred<void>();
  const origin = "/rota/view/month/month/2026-12/area/department%3Arestaurant";
  const { el } = await mount({
    path: origin,
    waitForScreen: "dashboard-rota-screen",
    request: (async (url: string) => {
      if (url.includes("/staffing/seasons/spring")) return season.promise;
      if (!url.includes("/staffing/month?")) return request(url, "GET");
      return {
        month: "2026-12",
        today: "2026-12-14",
        seasons: model.seasons,
        weekStatus: {},
        weeksChangedSincePublished: [],
        areas: [{ area: { kind: "department", id: "restaurant" }, name: "Restaurant" }],
        days: Array.from({ length: 7 }, (_, i) => ({
          date: "2026-12-" + (14 + i),
          inMonth: true,
          seasonId: "spring",
          specialDay: null,
          closedAllDay: false,
          areas: [],
        })),
      };
    }) as DashboardRequest,
  });
  const rota = () => el.shadowRoot!.querySelector("dashboard-rota-screen")?.shadowRoot;
  const month = () => rota()?.querySelector("staffing-month")?.shadowRoot;
  const day = () => month()?.querySelector<HTMLElement>('[data-date="2026-12-14"] button.day');
  await expect.poll(day).toBeTruthy();
  await userEvent.click(day()!);
  const link = () =>
    month()?.querySelector("calendar-day-box wt-button")?.shadowRoot?.querySelector("a");
  await expect.poll(link).toBeTruthy();
  await userEvent.click(link()!);
  await expect.poll(() => location.pathname).toBe(origin + "/painter/season/season/spring");
  expect(rota()?.querySelector("staffing-season-painter")).toBeTruthy();
  history.back();
  await expect.poll(() => location.pathname + location.search).toBe(origin);
  await expect.poll(() => rota()?.querySelector("staffing-season-painter")).toBeNull();
  season.reject({ code: "season.not_found" });
  await new Promise(requestAnimationFrame);
  expect(rota()?.querySelector("wt-banner")).toBeNull();
});

it("keeps collection out of navigation and direct links before online ordering opens", async () => {
  const { el } = await mount({
    path: "/ways-to-order/way/collection",
    waitForScreen: "[data-test=nav-overview]",
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-test=nav-ways-to-order]")).toBeNull();
  expect(root.querySelector("dashboard-ways-to-order")).toBeNull();
  expect(root.querySelector("dashboard-overview-screen")).toBeTruthy();
});

it.each([
  [false, false],
  [true, false],
  [true, true],
])(
  "opens collection from its address only with edit rights (edit %s, cancel with changes %s)",
  async (edit, change) => {
    openOnlineOrdering("collection");
    const address = "/venue-operations/department/restaurant/view/collection";
    let view = {
      revision: 3,
      doc: { enabled: true, zoneId: "bar", preparationMinutes: 20, intervalMinutes: 15, limit: 6 },
      counters: [{ id: "bar", name: "Bar", departmentName: "Restaurant" }],
      periods: [],
    };
    const { el } = await mount({
      path: address,
      permissions: edit ? ["venue.view", "venue.configure"] : ["venue.view"],
      request: (async (url, method, body, options) => {
        if (url === "/management-api/venue-service")
          return venueServiceModel(model.departments, [
            {
              id: "bar",
              name: "Bar",
              departmentId: "restaurant",
              departmentName: "Restaurant",
              serviceMode: "prepay",
            },
          ]);
        if (!url.endsWith("/venue-service/collection?departmentId=restaurant"))
          return request(url, method, body, options);
        if (method === "PUT") {
          if ((body as { expectedRevision: number }).expectedRevision !== view.revision)
            throw { code: "settings.out_of_date" };
          view = { ...view, revision: 5, doc: (body as typeof view).doc };
        }
        return view;
      }) as DashboardRequest,
      waitForScreen: edit ? "dashboard-collection-dialog" : "department-viewer",
    });
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=nav-ways-to-order]")).toBeNull();
    const editor = () => deep(root, "dashboard-collection-dialog")?.shadowRoot;
    if (!edit) {
      expect(editor()).toBeFalsy();
      return;
    }
    await expect.poll(() => editor()?.querySelector("wt-number-stepper")?.value).toBe("20");
    expect(location.pathname).toBe(address);
    const minutes = () => editor()!.querySelector("wt-number-stepper")!;
    view = { ...view, revision: 4, doc: { ...view.doc, limit: 10 } };
    await userEvent.fill(minutes().shadowRoot!.querySelector("input")!, "25");
    const form = () =>
      deep(root, "department-settings") as HTMLElementTagNameMap["department-settings"];
    expect(form().hasUnsavedChanges).toBe(true);
    const department = () => deep(root, "department-page")!.shadowRoot!;
    const save = () => department().querySelector<HTMLElement>("wt-form-actions [data-test=save]");
    expect(save()).not.toBeNull();
    await userEvent.click(save()!);
    await expect.poll(() => editor()?.querySelectorAll("wt-number-stepper")[1]?.value).toBe("10");
    await userEvent.click(save()!);
    await expect.poll(() => view.doc.preparationMinutes).toBe(25);
    expect(location.pathname).toBe(address);
    await expect.poll(() => form().hasUnsavedChanges).toBe(false);
    expect(minutes().value).toBe("25");
    if (change) {
      const limit = () => editor()!.querySelectorAll("wt-number-stepper")[1]!;
      await userEvent.fill(limit().shadowRoot!.querySelector("input")!, "9");
      const question = root.querySelector("wt-unsaved-changes")!;
      for (const choice of ["keep", "discard"]) {
        root.querySelector<HTMLElement>("[data-test=nav-venue-operations]")!.click();
        await expect.poll(() => question.open).toBe(true);
        await userEvent.click(question.shadowRoot!.querySelector(`[data-choice=${choice}]`)!);
        await expect.poll(() => question.open).toBe(false);
        if (choice === "keep") {
          expect(location.pathname).toBe(address);
          expect(limit().value).toBe("9");
        }
      }
      await expect.poll(() => location.pathname).toBe("/venue-operations");
      history.back();
      await expect.poll(() => editor()?.querySelectorAll("wt-number-stepper")[1]?.value).toBe("10");
      await userEvent.fill(minutes().shadowRoot!.querySelector("input")!, "30");
      expect(form().hasUnsavedChanges).toBe(true);
    }
    await userEvent.click(
      department().querySelector<HTMLElement>('wt-form-actions [slot="cancel"]')!,
    );
    await expect.poll(() => location.pathname).toBe("/venue-operations");
  },
);

type OnlineOrdering = "collection" | "tableCodes";
function openOnlineOrdering(...names: OnlineOrdering[]) {
  for (const name of names) {
    const contribution = DASHBOARD_MODULES.find((m) => m[name])![name]!;
    contribution.available = true;
    onTestFinished(() => {
      contribution.available = false;
    });
  }
}
const zonesLoading = ((path, method, body, options) =>
  /\/(table-ordering|floor-plan-sets|collection|customer-menu)$|\/opening-hours\/month/.test(path)
    ? new Promise(() => {})
    : request(path, method, body, options)) as DashboardRequest;
const TABLE_CODES = "/ways-to-order/way/tables";

/** A box with these zones on, passing whatever is not about them to `other`. */
const withZonesOn = (names: string[], other = request) =>
  (async (path, method, body, options) => {
    if (path.endsWith("/table-codes/address"))
      return {
        status: "ready",
        publicAddressUrl: "https://cloud.example/account/remote-access/venue#public-address",
      };
    if (path.endsWith("/table-codes/printers")) return [];
    if (path.endsWith("/table-codes/availability")) return { card: true, email: true };
    if (path.endsWith("/table-ordering"))
      return names.map((name) => ({
        id: name.toLowerCase(),
        name,
        mode: "on",
        tablePayFirst: false,
        devices: [],
        deviceId: null,
      }));
    if (path.endsWith("/floor-plan-sets")) {
      const zones = names.map((name) => ({ id: name.toLowerCase(), tableCount: 3 }));
      return { departments: [{ id: "deli", name: "Deli", sets: [], zones }] };
    }
    if (path.includes("/opening-hours/month")) return { days: [] };
    return other(path, method, body, options);
  }) as DashboardRequest;

it.each([
  [false, true],
  [true, false],
  [true, true],
])(
  "opens the department phone link with availability %s and edit rights %s",
  async (available, edit) => {
    if (available) openOnlineOrdering("tableCodes");
    const department = "/venue-operations/department/deli";
    const room = { id: "bar", name: "Bar", departmentId: "deli", departmentName: "Deli" };
    const venue = venueServiceModel(
      [{ id: "deli", name: "Deli" }],
      [{ ...room, serviceMode: "table_tab" }],
    );
    const zones = [{ zoneId: "bar", orderStart: "table" }];
    const salePolicies = { ...venue.salePolicies, zones };
    const settings = { ...venue, phoneByDepartment: { deli: phone }, salePolicies };
    const { el } = await mount({
      path: department + "/view/phone",
      permissions: edit ? ["venue.view", "venue.configure"] : ["venue.view"],
      waitForScreen: edit ? "department-settings" : "department-viewer",
      request: withZonesOn(["Bar"], (async (path, ...args) =>
        path === "/management-api/venue-service"
          ? settings
          : request(path, ...args)) as DashboardRequest),
    });
    const panel = () => deep(el.shadowRoot!, "dashboard-table-codes-page");
    if (!available || !edit) {
      await expect.poll(() => location.pathname).toBe(edit ? department : "/venue-operations");
      expect(panel()).toBeNull();
      expect(deep(el.shadowRoot!, 'button[data-key="phone"]')).toBeNull();
      return;
    }
    await expect.poll(panel).toMatchObject({
      departmentId: "deli",
      phoneDraft: { phone, zones: [expect.objectContaining({ id: "bar" })] },
    });
    expect(location.pathname).toBe(department + "/view/phone");
    await expect.poll(() => panel()?.shadowRoot?.querySelector(".choose-address a")).toBeTruthy();
    await expect.poll(() => panel()?.shadowRoot?.textContent).toContain("Print codes…");
  },
);

it("keeps table codes out of navigation and direct links before they open", async () => {
  const { el } = await mount({
    path: TABLE_CODES,
    request: zonesLoading,
    waitForScreen: "[data-test=nav-overview]",
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-test=nav-ways-to-order]")).toBeNull();
  expect(root.querySelector("dashboard-table-codes-page")).toBeNull();
  expect(root.querySelector("dashboard-overview-screen")).toBeTruthy();
});

it("keeps table codes out of direct links when only collection has opened", async () => {
  openOnlineOrdering("collection");
  const { el } = await mount({
    path: TABLE_CODES,
    request: zonesLoading,
    waitForScreen: "[data-test=nav-overview]",
  });
  expect(el.shadowRoot!.querySelector("[data-test=nav-ways-to-order]")).toBeNull();
  expect(el.shadowRoot!.querySelector("dashboard-table-codes-page")).toBeNull();
});

it("retires the old table codes address even for editors with phone orders enabled", async () => {
  openOnlineOrdering("tableCodes");
  const { el } = await mount({
    path: TABLE_CODES,
    permissions: ["venue.configure", "venue.view"],
    request: zonesLoading,
    waitForScreen: "[data-test=nav-overview]",
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-test=nav-ways-to-order]")).toBeNull();
  expect(root.querySelector("dashboard-table-codes-page")).toBeNull();
  expect(root.querySelector("dashboard-overview-screen")).toBeTruthy();
});

async function openTableCodesSignedIn() {
  openOnlineOrdering("tableCodes");
  const labels: Record<string, string[]> = { bar: ["1", "2", "3"], terrace: ["20", "21"] };
  const printed: string[][] = [];
  const append = document.body.append.bind(document.body);
  vi.spyOn(document.body, "append").mockImplementation((...nodes) => {
    for (const frame of nodes)
      if (frame instanceof HTMLIFrameElement)
        frame.addEventListener("load", () => {
          frame.contentWindow!.print = () => {
            const sheet = [...frame.contentDocument!.querySelectorAll("section")];
            printed.push(sheet.map((label) => label.querySelectorAll("p")[1]!.textContent!));
            frame.contentWindow!.dispatchEvent(new Event("afterprint"));
          };
        });
    append(...nodes);
  });
  const box = {
    allowed: true,
    replaced: [] as unknown[],
    zonesRead: Promise.resolve(),
  };
  const rooms = ["Bar", "Terrace"].map((name) => ({
    id: name.toLowerCase(),
    name,
    departmentId: "deli",
    departmentName: "Deli",
    serviceMode: "table_tab" as const,
  }));
  const venue = venueServiceModel([{ id: "deli", name: "Deli" }], rooms);
  const zones = rooms.map(({ id }) => ({ zoneId: id, orderStart: "table" }));
  const answer = withZonesOn(["Bar", "Terrace"], (async (path, method, body, options) => {
    if (path === "/management-api/venue-service")
      return {
        ...venue,
        phoneByDepartment: { deli: phone },
        salePolicies: { ...venue.salePolicies, zones },
      };
    const zone = /\/zones\/(\w+)\/table-codes$/.exec(path)?.[1];
    if (!zone && !path.endsWith("/table-codes/replace"))
      return request(path, method, body, options);
    if (!box.allowed) throw NOT_PERMITTED;
    if (!zone) return void box.replaced.push(body);
    return {
      origin: "https://order.example.test",
      venueName: "Deli",
      note: "Order from your phone",
      tables: labels[zone]!.map((label) => ({ id: `${zone}-${label}`, label, code: label })),
    };
  }) as DashboardRequest);
  const { el, session } = await mount({
    path: "/venue-operations/department/deli/view/phone",
    request: (async (...args) => {
      if (args[0].endsWith("/table-ordering")) await box.zonesRead;
      return answer(...args);
    }) as DashboardRequest,
    waitForScreen: "department-settings",
  });
  const root = el.shadowRoot!;
  const codes = () => deep(root, "dashboard-table-codes-page")?.shadowRoot;
  const paper = () => codes()?.querySelector("dashboard-table-codes-paper-dialog")?.shadowRoot;
  /** The window that prints or replaces codes, only while it has this heading. */
  const dialog = (heading: string) =>
    paper()?.querySelector("wt-dialog")?.heading === heading ? paper() : undefined;
  const buttons = (within?: ParentNode | null) => [
    ...(within?.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-button") ?? []),
  ];
  const press = async (within: () => ParentNode | null | undefined, label: string) => {
    const button = () => buttons(within()).find((shown) => words(shown) === label);
    await expect.poll(() => button()?.disabled).toBe(false);
    await userEvent.click(button()!);
  };
  return {
    codes,
    dialog,
    press,
    printed,
    box,
    actions: (name: string) => buttons(dialog(name)).map(words),
    pills: () =>
      [...(paper()?.querySelectorAll(".toggle-pill") ?? [])].map(
        (pill) => words(pill) + (pill.getAttribute("aria-pressed") === "true" ? "*" : ""),
      ),
    async signIn() {
      Object.assign(el.api, {
        login: vi.fn(async () => {
          Object.assign(session, {
            personId: "p2",
            permissions: ["venue.configure", "venue.view"],
          });
          box.allowed = true;
          return { personId: "p2", offerPasskey: false };
        }),
      });
      const login = () => root.querySelector("dashboard-login-screen")?.shadowRoot;
      const field = (name: string) =>
        login()?.querySelector<WtInput>(`[name=${name}]`)?.shadowRoot?.querySelector("input");
      await expect.poll(() => field("email")).toBeTruthy();
      await userEvent.fill(field("email")!, "administrator@example.test");
      await userEvent.click(login()!.querySelector("[data-test=continue]")!);
      await expect.poll(() => field("password")).toBeTruthy();
      await userEvent.fill(field("password")!, "synthetic-secret-731");
      await userEvent.click(login()!.querySelector("[data-test=submit]")!);
      await expect.poll(() => root.querySelector("[data-test=permission-sign-in]")).toBeNull();
    },
  };
}

async function pickBar2(dialog: () => ShadowRoot | null | undefined) {
  await chooseOption(dialog()!.querySelector("wt-combobox")!, "bar");
  const pill = () =>
    [...dialog()!.querySelectorAll<HTMLElement>(".toggle-pill")].find((all) => words(all) === "2");
  await expect.poll(pill).toBeTruthy();
  await userEvent.click(pill()!);
}

/** Long enough for a print or a replacement nobody asked for to reach the page or the box. */
const wouldHaveActed = () => new Promise((resolve) => setTimeout(resolve, 500));

it("returns to Print with its tables after signing in, and prints only when pressed again", async () => {
  const { codes, dialog, press, pills, actions, printed, box, signIn } =
    await openTableCodesSignedIn();
  const print = () => dialog("Print codes");
  await press(codes, "Print codes…");
  await expect.poll(() => actions("Print codes")).toContain("Print 5 codes");
  await pickBar2(print);
  await expect.poll(pills).toEqual(["All", "1", "2*", "3"]);
  box.allowed = false;
  await press(print, "Print 1 code");
  await press(print, "Sign in for this action");
  const before = codes();
  await signIn();
  await expect.poll(pills).toEqual(["All", "1", "2*", "3"]);
  expect(codes()).not.toBe(before);
  expect(print()!.querySelector("wt-combobox")!.value).toBe("bar");
  await wouldHaveActed();
  expect(printed).toEqual([]);
  expect(actions("Print codes")).toEqual(["Cancel", "Print 1 code"]);
  await press(print, "Print 1 code");
  await expect.poll(() => printed).toEqual([["2"]]);
});

it("returns to Replace with its tables after signing in, and replaces only when pressed again", async () => {
  const { codes, dialog, press, pills, printed, actions, box, signIn } =
    await openTableCodesSignedIn();
  const replace = () => dialog("Replace codes");
  await press(codes, "Replace codes…");
  await expect.poll(replace).toBeTruthy();
  await pickBar2(replace);
  box.allowed = false;
  await press(replace, "Replace 1 code");
  await press(replace, "Sign in for this action");
  const before = codes();
  let sendZones!: () => void;
  box.zonesRead = new Promise((resolve) => (sendZones = resolve));
  await signIn();
  await expect.poll(() => codes() && codes() !== before).toBe(true);
  expect(replace()).toBeUndefined();
  sendZones();
  await expect.poll(() => actions("Replace codes")).toEqual(["Cancel", "Replace 1 code"]);
  expect(pills()).toEqual(["All", "1", "2*", "3"]);
  await wouldHaveActed();
  expect(box.replaced).toEqual([]);
  await press(replace, "Replace 1 code");
  await expect.poll(() => box.replaced).toEqual([{ tables: ["bar-2"] }]);
  await expect.poll(() => actions("Print codes")).toEqual(["Cancel", "Print 1 code"]);
  expect(printed).toEqual([]);
});

it("puts Contracts after Users and opens Rule profiles from search", async () => {
  const { el } = await mount({
    modules: ["staffing", "workforce"],
    permissions: ["schedule.manage", "person.admin", "venue.view"],
    path: "/staff-roles",
    waitForScreen: "dashboard-staff-roles-screen",
  });
  const root = el.shadowRoot!;
  const items = [...root.querySelectorAll("#nav-group-panel-team [data-test^=nav-]")].map((item) =>
    item.getAttribute("data-test"),
  );
  expect(items).toContain("nav-staff");
  expect(items[items.indexOf("nav-staff") + 1]).toBe("nav-contracts");
  expect(root.querySelector("[data-test=nav-contracts]")!.querySelector("wt-icon")).toBeNull();
  await search(el, "rule profiles");
  const link = result(el, "contracts:profiles")!;
  expect(link.textContent).toContain("Rule profiles");
  await userEvent.click(link);
  await expect.poll(() => location.pathname).toBe("/contracts/view/profiles");
  await expect.poll(() => deep(root, "dashboard-contracts-screen")).toBeTruthy();
});

it("keeps Contracts and Rule profiles out of search without schedule management", async () => {
  const { el } = await mount({
    modules: ["venue-service", "workforce"],
    permissions: ["venue.view", "workforce.correct", "person.admin"],
  });
  await search(el, "contracts");
  expect(el.shadowRoot!.querySelector("[data-test=nav-contracts]")).toBeNull();
  await search(el, "rule profiles");
  expect(result(el, "contracts:profiles")).toBeNull();
});

it.each(["/contracts/person/cy", "/staff/contract/cy"])(
  "uses the same fallback without schedule management at %s",
  async (path) => {
    const { el } = await mount({
      path,
      modules: ["venue-service", "workforce"],
      permissions: ["venue.view", "person.admin", "person.manage"],
      waitForScreen: "[data-test=nav-overview]",
    });
    expect(el.shadowRoot!.querySelector("dashboard-overview-screen")).toBeTruthy();
  },
);

it.each(["/staff", "/staff/contract/cy"])(
  "opens the contract from %s then Not now returns to Users in the Dashboard",
  async (path) => {
    const get = vi.fn().mockResolvedValue({
      person: { personId: "cy", name: "Cy Young" },
      today: "2026-12-31",
      revision: 0,
      contracts: [],
      limits: [],
      profiles: [],
    });
    const { el } = await mount({
      path,
      modules: ["venue-service", "workforce"],
      permissions: ["venue.view", "person.admin", "person.manage", "schedule.manage"],
      waitForScreen: "dashboard-staff-screen",
      request: get,
    });
    const root = el.shadowRoot!.querySelector("dashboard-staff-screen")!.shadowRoot!;
    if (path === "/staff") {
      root.querySelector<HTMLElement>("[data-test=add]")!.click();
      const form = root.querySelector("dashboard-person-form")!;
      await vi.waitFor(() => expect(form.open).toBe(true));
      for (const [key, value] of [
        ["first-names", "Cy"],
        ["last-names", "Young"],
        ["email", "cy@example.com"],
      ]) {
        form
          .shadowRoot!.querySelector("[data-test=" + key + "]")!
          .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
      }
      await form.updateComplete;
      await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!);
    }
    const modal = () => root.querySelector("wt-contract-window");
    await vi.waitFor(() => expect(modal()?.shadowRoot?.querySelector("wt-modal")?.open).toBe(true));
    expect(location.pathname).toBe("/staff/contract/cy");
    await userEvent.click(modal()!.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!);
    await vi.waitFor(() => expect(location.pathname).toBe("/staff"));
    expect(modal()).toBeNull();
    expect(root.activeElement).toBe(root.querySelector("[data-test=add]"));
  },
);

it("offers booking settings only while the box offers online booking", async () => {
  const { el, session } = await mount({ modules: ["venue-service", "bookings"] });
  await search(el, "when new dates open");
  const opens = () => result(el, "venue-service:department:opens");
  expect(opens()).toBeNull();
  Object.assign(session, { guestBooking: true });
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(opens()?.textContent).toContain("Online booking"));
  await search(el, "customers can book online");
  expect(result(el, "venue-service:department:enable")).not.toBeNull();
  await search(el, "booking profiles");
  expect(result(el, "venue-service:department:profiles")).not.toBeNull();
  await search(el, "day of the month");
  expect(result(el, "venue-service:department:month_day")).not.toBeNull();
  await search(el, "last moment to book");
  expect(result(el, "venue-service:department:book_until")).not.toBeNull();
  session.modules = ["venue-service"];
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(result(el, "venue-service:department:book_until")).toBeNull());
});
