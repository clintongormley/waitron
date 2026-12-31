import { applyTokens } from "@waitron/ui/src/tokens/index.js";
import { casaMarina } from "./floor-plans-fixture.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { html, render } from "lit";
import { LiveData, createRequest, currentLocale, setLocale } from "@waitron/dashboard-kit";
import { VENUE_SERVICE_DASHBOARD } from "./index.js";
import type { VenueOperationsScreen } from "./venue-operations-screen.js";
import type { PrepStationsScreen } from "./prep-stations-screen.js";
import type { OpeningHoursScreen } from "./opening-hours-screen.js";
import { painterModel, withBar } from "../testing/season-painter-fixture.js";

const containers: HTMLElement[] = [];
const originalUrl = location.href;
const originalLocale = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  for (const container of containers.splice(0)) container.remove();
  vi.useRealTimers();
  history.replaceState(null, "", originalUrl);
  setLocale(originalLocale);
});

describe("VENUE_SERVICE_DASHBOARD", () => {
  it("adds no Venue settings panel", () => {
    expect(VENUE_SERVICE_DASHBOARD.settingsPanels ?? []).toEqual([]);
  });

  it("places Departments after Venue settings", () => {
    expect(VENUE_SERVICE_DASHBOARD.module).toBe("venue-service");
    expect(VENUE_SERVICE_DASHBOARD.screen).toEqual({
      id: "venue-operations",
      navLabelKey: "nav.departments_zones",
      group: "operations",
      order: 20,
      requiresPermission: "venue.configure",
      readPermission: "venue.view",
    });
    expect(VENUE_SERVICE_DASHBOARD.strings.en["nav.departments_zones"]).toBe("Departments");
    expect(VENUE_SERVICE_DASHBOARD.strings.es["nav.departments_zones"]).toBe("Departamentos");
  });

  it("create() renders the screen on the context's request and live data", async () => {
    const empty = {
      departments: [],
      zones: [],
      routes: [],
      hours: [],
      readiness: [],
      needsClearingDepartmentIds: [],
      lateSendManagerDepartmentIds: [],
      warningMinutesByDepartment: {},
      estimatedMarginByDepartment: {},
    };
    const fetchImpl = vi.fn((path: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: async () => JSON.stringify(path === "/management-api/venue-service" ? empty : []),
      } as Response),
    );
    const liveData = new LiveData();
    const handle = VENUE_SERVICE_DASHBOARD.create({
      request: createRequest({ fetchImpl: fetchImpl as unknown as typeof fetch }),
      liveData,
    });

    const container = document.createElement("div");
    document.body.append(container);
    containers.push(container);
    render(handle.render(), container);
    const screen = container.querySelector<VenueOperationsScreen>(
      "dashboard-venue-operations-screen",
    )!;
    await screen.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.api.liveData).toBe(liveData);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/venue-service",
      expect.objectContaining({ method: "GET" }),
    );
    await vi.waitFor(() =>
      expect(
        screen
          .shadowRoot!.querySelector("venue-departments-shell")!
          .shadowRoot!.querySelector("departments-list"),
      ).not.toBeNull(),
    );
  });

  it("create() answers navigationScopes from the open department page", async () => {
    const view = {
      departments: [{ id: "d1", name: "Restaurant", tradingName: "Casa", active: true }],
      zones: [
        { id: "bar-zone", departmentId: "d1", name: "Bar", active: true, serviceMode: "table_tab" },
      ],
      floorZones: [],
      salePolicies: { departments: [], zones: [] },
      readiness: [],

      needsClearingDepartmentIds: [],
      lateSendManagerDepartmentIds: [],
      warningMinutesByDepartment: {},
      estimatedMarginByDepartment: {},
    };
    let finish!: () => void;
    const save = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const fetchImpl = vi.fn((path: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: async () => {
          if (path.endsWith("/floor-plan-sets/bar-standard")) await save;
          if (path.endsWith("/floor-plan-sets")) {
            const sets = casaMarina();
            sets.departments[1]!.id = "d1";
            return JSON.stringify(sets);
          }
          return JSON.stringify(
            path === "/management-api/venue-service"
              ? view
              : path.endsWith("/transfers")
                ? { departmentId: "d1", receivingProfileId: null, destinationDepartmentIds: [] }
                : [],
          );
        },
      } as Response),
    );
    history.replaceState(
      null,
      "",
      "/venue-operations/department/d1/view/floor-plans/rename/bar-standard",
    );
    const handle = VENUE_SERVICE_DASHBOARD.create({
      request: createRequest({ fetchImpl: fetchImpl as unknown as typeof fetch }),
      liveData: new LiveData(),
    });
    const at = (path: string) => new URL(path, location.origin);
    expect(handle.navigationScopes!(at("/venue-operations/department/d1/view/tables"))).toBe(
      undefined,
    );
    const container = document.createElement("div");
    document.body.append(container);
    containers.push(container);
    render(handle.render(), container);
    const screen = container.querySelector<VenueOperationsScreen>(
      "dashboard-venue-operations-screen",
    )!;
    await vi.waitFor(() =>
      expect(
        screen
          .shadowRoot!.querySelector("venue-departments-shell")
          ?.shadowRoot!.querySelector("department-page"),
      ).toBeTruthy(),
    );
    const floor = () =>
      screen
        .shadowRoot!.querySelector("venue-departments-shell")
        ?.shadowRoot?.querySelector("department-page")
        ?.shadowRoot?.querySelector("department-settings")
        ?.shadowRoot?.querySelector("dashboard-floor-plans-screen");
    expect(handle.navigationScopes!(at("/venue-operations/department/d2"))).toBe(undefined);
    const dialog = () => floor()?.shadowRoot?.querySelector("dashboard-floor-plan-set-dialog");
    await expect.poll(() => dialog()?.set?.id).toBe("bar-standard");
    expect(handle.navigationScopes!(at("/venue-operations/department/d1/view/tables"))).toEqual([
      floor(),
    ]);
    expect(floor()!.readOnly).toBe(false);
    expect(floor()!.api.liveData).toBe(screen.api.liveData);
    const form = dialog()!;
    form.shadowRoot!.querySelector("[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Weekend" },
        bubbles: true,
        composed: true,
      }),
    );
    await form.updateComplete;
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=save-set]")!.click();
    const pending = handle.blocksNavigation?.();
    finish();
    expect(pending).toBeInstanceOf(Promise);
    await pending;
    await expect
      .poll(() => location.pathname)
      .toBe("/venue-operations/department/d1/view/floor-plans");
    expect(handle.blocksNavigation?.()).toBe(false);
  });

  it("opens Prep stations with the same request and live-data context", async () => {
    const fetchImpl = vi.fn((path: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify(
            path === "/management-api/venue-service/routing"
              ? {
                  zones: [],
                  periods: [],
                  categories: [],
                  products: [],
                  cells: [],
                  defaultStationId: null,
                  stations: [],
                  canMakeDefault: true,
                }
              : [],
          ),
      } as Response),
    );
    const liveData = new LiveData();
    const prep = VENUE_SERVICE_DASHBOARD.moreScreens![0]!;
    expect(prep.screen).toEqual({
      id: "prep-stations",
      navLabelKey: "nav.prep_stations",
      group: "operations",
      order: 25,
      requiresPermission: "venue.configure",
    });
    const handle = prep.create({
      request: createRequest({ fetchImpl: fetchImpl as unknown as typeof fetch }),
      liveData,
    });
    const container = document.createElement("div");
    document.body.append(container);
    containers.push(container);
    render(handle.render(), container);
    const screen = container.querySelector<PrepStationsScreen>("dashboard-prep-stations-screen")!;
    expect(screen.api.liveData).toBe(liveData);
    await vi.waitFor(() =>
      expect(
        screen.shadowRoot!.querySelector('[slot="routing"] venue-routing-grid'),
      ).not.toBeNull(),
    );
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/venue-service/routing",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("registers Opening hours readable with venue.view", async () => {
    const model = {
      dayCutover: "06:00",
      menus: [{ id: "m1", name: "Desayunos", active: true, includes: [] }],
      departments: [
        {
          id: "d1",
          name: "Restaurant",
          active: true,
          periods: [],
        },
      ],
    };
    const yearRead = (year: number) => ({
      businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
      clockRevision: 0,
      currentBusinessDay: `${year}-10-07`,
      pending: null,
      year,
      timeZone: "Europe/Madrid",
      today: `${year}-10-07`,
      seasons: [],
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
    });
    const fetchImpl = vi.fn((path: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify(
            path === "/management-api/stations"
              ? []
              : path.includes("/opening-hours/year?")
                ? yearRead(Number(new URL(path, location.href).searchParams.get("year")))
                : model,
          ),
      } as Response),
    );
    history.replaceState(null, "", "/opening-hours/view/year");
    const liveData = new LiveData();
    const timetable = VENUE_SERVICE_DASHBOARD.moreScreens!.find(
      (entry) => entry.screen.id === "opening-hours",
    )!;
    expect(timetable.screen).toEqual({
      id: "opening-hours",
      navLabelKey: "nav.calendar",
      group: "overview",
      order: 25,
      icon: "clock",
      requiresPermission: "venue.configure",
      readPermission: "venue.view",
    });
    expect(VENUE_SERVICE_DASHBOARD.strings.en["nav.calendar"]).toBe("Calendar");
    expect(VENUE_SERVICE_DASHBOARD.strings.es["nav.calendar"]).toBe("Calendario");
    const handle = timetable.create({
      request: createRequest({ fetchImpl: fetchImpl as unknown as typeof fetch }),
      liveData,
    });
    const container = document.createElement("div");
    document.body.append(container);
    containers.push(container);
    render(handle.render(true), container);
    const screen = container.querySelector<OpeningHoursScreen>("dashboard-opening-hours-screen")!;
    expect(screen.api.liveData).toBe(liveData);
    expect(screen.readOnly).toBe(true);
    const year = () => screen.shadowRoot!.querySelector("opening-hours-year");
    await vi.waitFor(() =>
      expect(year()?.shadowRoot?.querySelector("[data-test=year]")).toBeTruthy(),
    );
    expect(year()!.readOnly).toBe(true);
    render(handle.render(false), container);
    await screen.updateComplete;
    expect(screen.readOnly).toBe(false);
    await year()!.updateComplete;
    expect(year()!.readOnly).toBe(false);
    const [path, init] = (fetchImpl.mock.calls as unknown as [string, RequestInit][]).find(
      ([path]) => path === "/management-api/venue-service/opening-hours",
    )!;
    expect(path).toBe("/management-api/venue-service/opening-hours");
    expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
  });
});

it("finds Periods and Floor plans under Departments in search", () => {
  for (const [view, labelKey] of [
    ["periods", "period.title"],
    ["floor-plans", "nav.floor_plans"],
  ]) {
    expect(VENUE_SERVICE_DASHBOARD.searchDestinations).toContainEqual({
      id: `venue-service:${view}`,
      screen: "venue-operations",
      labelKey,
      path: `/venue-operations/view/${view}`,
    });
  }
  expect(VENUE_SERVICE_DASHBOARD.strings.en["nav.floor_plans"]).toBe("Floor plans");
  expect(VENUE_SERVICE_DASHBOARD.strings.es["nav.floor_plans"]).toBe("Planos de sala");
});

it("registers Opening hours without a separate Station hours page", () => {
  const screens = [
    VENUE_SERVICE_DASHBOARD.screen,
    ...VENUE_SERVICE_DASHBOARD.moreScreens!.map((entry) => entry.screen),
  ];
  expect(screens.map((screen) => screen.id)).toEqual([
    "venue-operations",
    "prep-stations",
    "opening-hours",
  ]);
  expect(customElements.get("dashboard-hours-screen")).toBeUndefined();
});

it("opens each declared prep-station search destination on its named tab", async () => {
  const request = (async (path: string) =>
    path === "/management-api/venue-service/routing"
      ? {
          zones: [],
          periods: [],
          categories: [],
          products: [],
          cells: [],
          defaultStationId: null,
          stations: [],
          canMakeDefault: true,
        }
      : []) as import("@waitron/dashboard-kit").DashboardRequest;
  const contribution = VENUE_SERVICE_DASHBOARD.moreScreens!.find(
    (x) => x.screen.id === "prep-stations",
  )!;
  const destinations = VENUE_SERVICE_DASHBOARD.searchDestinations
    ?.filter((x) => x.kind !== "setting")
    .filter((x) => x.screen === "prep-stations");
  expect(destinations?.map((x) => x.path)).toEqual([
    "/prep-stations/view/stations",
    "/prep-stations/view/routing",
  ]);
  for (const destination of destinations!) {
    history.replaceState(null, "", destination.path);
    const container = document.createElement("div");
    document.body.append(container);
    containers.push(container);
    const handle = contribution.create({ request });
    render(handle.render(), container);
    const screen = container.querySelector<PrepStationsScreen>("dashboard-prep-stations-screen")!;
    await vi.waitFor(() =>
      expect(screen.shadowRoot!.querySelector("wt-tabs")?.value).toBe(
        destination.path.split("/").at(-1),
      ),
    );
    container.remove();
  }
});

it("declares Seasons and the Calendar’s Year, Month and Week as search destinations", async () => {
  const destinations = VENUE_SERVICE_DASHBOARD.searchDestinations
    ?.filter((x) => x.kind !== "setting")
    .filter((x) => x.screen === "opening-hours");
  expect(destinations?.map(({ labelKey, path }) => [labelKey, path])).toEqual([
    ["opening.view.year", "/opening-hours/view/year"],
    ["season.seasons", "/opening-hours/view/year"],
    ["opening.view.month", "/opening-hours/view/month"],
    ["opening.view.week", "/opening-hours/view/week"],
  ]);
  const model = {
    dayCutover: "06:00",
    currentBusinessDay: "2026-12-02",
    menus: [],
    seasons: [],
    departments: [{ id: "d1", name: "Restaurant", active: true, periods: [] }],
  };
  const request = (async (path: string) =>
    path === "/management-api/stations"
      ? []
      : path.includes("/opening-hours/month?")
        ? new Promise(() => {})
        : model) as import("@waitron/dashboard-kit").DashboardRequest;
  history.replaceState(null, "", destinations!.at(-1)!.path);
  const contribution = VENUE_SERVICE_DASHBOARD.moreScreens!.find(
    (x) => x.screen.id === "opening-hours",
  )!;
  const container = document.createElement("div");
  document.body.append(container);
  containers.push(container);
  render(contribution.create({ request }).render(), container);
  const screen = container.querySelector<OpeningHoursScreen>("dashboard-opening-hours-screen")!;
  await vi.waitFor(() =>
    expect(screen.shadowRoot!.querySelector("opening-hours-week")).not.toBeNull(),
  );
});

it("places Prep stations after Departments with no separate Periods or Floor plans pages", () => {
  const screens = [
    VENUE_SERVICE_DASHBOARD.screen!,
    ...VENUE_SERVICE_DASHBOARD.moreScreens!.map(({ screen }) => screen),
  ]
    .filter(({ group }) => group === "operations")
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  expect(screens.map(({ id }) => id)).toEqual(["venue-operations", "prep-stations"]);
});

it("A725 offers only Stations and Routes as Prep search destinations", () => {
  expect(
    VENUE_SERVICE_DASHBOARD.searchDestinations!.filter((x) => x.kind !== "setting")
      .filter((row) => row.screen === "prep-stations")
      .map((row) => row.path),
  ).toEqual(["/prep-stations/view/stations", "/prep-stations/view/routing"]);
});

describe("menu period usage", () => {
  const model = withBar();
  const restaurant = model.departments[0]!;
  const bar = model.departments[2]!;
  const read = {
    ...model,
    departments: [
      {
        ...restaurant,
        periods: [
          { ...restaurant.periods[0]!, onlineMenu: { menuId: "unused" } },
          { ...restaurant.periods[1]!, onlineMenu: { menuId: null } },
        ],
      },
      {
        ...bar,
        zones: [{ id: "outside", name: "Terrace", seasonWeeks: [] }],
        periods: [
          {
            ...bar.periods[0]!,
            zoneMenus: [{ zoneId: "outside", menuId: "garden" }],
            name: "Lunch",
            onlineMenu: { menuId: "pickup" },
            staffMenuIds: ["evening"],
          },
        ],
      },
      { ...model.departments[1]!, periods: [{ ...restaurant.periods[1]!, id: "old" }] },
    ],
  };

  it.each([
    [true, true],
    [false, true],
    [true, false],
  ] as const)(
    "lists active departments and disambiguates their names (edit: %s, collection: %s)",
    async (canEdit, collectionAvailable) => {
      const request = vi.fn().mockResolvedValue({
        ...read,
        collectionDepartmentIds: collectionAvailable ? [bar.id, "another"] : [],
      });
      const publish = vi.fn();
      const stop = VENUE_SERVICE_DASHBOARD.menuPeriodUsage
        ?.create({ request }, canEdit)
        .watch(publish);
      try {
        await expect
          .poll(() => publish.mock.lastCall?.[0])
          .toEqual([
            {
              periodId: "p1",
              label: "Restaurant: Lunch",
              menuId: "m1",
              staffMenuIds: [],
              ...(canEdit
                ? { href: "/venue-operations/department/d1/view/periods/period/p1" }
                : {}),
            },
            {
              periodId: "p2",
              label: "Dinner",
              menuId: "m1",
              staffMenuIds: [],
              ...(canEdit
                ? { href: "/venue-operations/department/d1/view/periods/period/p2" }
                : {}),
            },
            {
              periodId: "q1",
              label: "Bar: Lunch",
              menuId: "m1",
              ...(collectionAvailable ? { onlineMenuId: "pickup" } : {}),
              staffMenuIds: ["evening"],
              ...(canEdit
                ? { href: "/venue-operations/department/d3/view/periods/period/q1" }
                : {}),
            },
            {
              periodId: "q1",
              label: "Bar: Lunch (Terrace)",
              menuId: "garden",
              staffMenuIds: [],
              ...(canEdit
                ? { href: "/venue-operations/department/d3/view/periods/period/q1" }
                : {}),
            },
          ]);
      } finally {
        stop?.();
      }
    },
  );

  it("publishes an unavailable read instead of an empty usage list", async () => {
    const request = vi.fn().mockRejectedValue(new Error("offline"));
    const publish = vi.fn();
    const stop = VENUE_SERVICE_DASHBOARD.menuPeriodUsage?.create({ request }, false).watch(publish);
    try {
      await expect.poll(() => publish.mock.lastCall).toEqual([null, new Error("offline")]);
    } finally {
      stop?.();
    }
  });
});

it("keeps live collection reads separate for two departments", async () => {
  const liveData = new LiveData();
  const request = vi.fn().mockImplementation(async (url: string) => ({
    doc: { zoneId: new URL(url, location.origin).searchParams.get("departmentId") },
  }));
  const bar = vi.fn();
  const deli = vi.fn();
  const watch = (id: string, publish: typeof bar) =>
    VENUE_SERVICE_DASHBOARD.collection!.create({ request, liveData }, id).watch(publish);
  const stopBar = watch("bar", bar);
  const stopDeli = watch("deli", deli);
  try {
    await expect
      .poll(() => [bar, deli].map((fn) => fn.mock.lastCall?.[0]?.doc.zoneId), { timeout: 1500 })
      .toEqual(["bar", "deli"]);
  } finally {
    stopBar();
    stopDeli();
  }
});

it("refreshes the saved department revision and keeps automatic reads passive", async () => {
  const doc = {
    enabled: true,
    zoneId: "deli",
    preparationMinutes: 25,
    intervalMinutes: 10,
    limit: 4,
  };
  const saved = { revision: 4, doc, counters: [], periods: [] };
  const request = vi
    .fn()
    .mockResolvedValueOnce({ ...saved, revision: 3, doc: { ...doc, enabled: false } })
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce(saved);
  const api = VENUE_SERVICE_DASHBOARD.collection?.create({ request }, "restaurant");
  expect(api).toBeDefined();
  const publish = vi.fn();
  const stop = api!.watch(publish);
  try {
    await expect.poll(() => publish.mock.lastCall?.[0]?.revision).toBe(3);
    await api!.save(doc, 3);
    await expect.poll(() => publish.mock.lastCall?.[0]).toEqual(saved);
    const url = "/management-api/venue-service/collection?departmentId=restaurant";
    expect(request.mock.calls).toEqual([
      [url, "GET", undefined, { passive: true }],
      [url, "PUT", { doc, expectedRevision: 3 }],
      [url, "GET", undefined, { passive: true }],
    ]);
  } finally {
    stop();
  }
});

it("shows supervisors the running service and just the readable tabs without requesting settings", async () => {
  const hours = painterModel();
  const first = hours.departments[0]!;
  const plans = casaMarina();
  plans.departments[0]!.id = first.id;
  plans.departments[1]!.sets[0]!.name = "Bar layout";
  const paths: string[] = [];
  const liveData = new LiveData();
  const livePlans: string[] = [];
  const handle = VENUE_SERVICE_DASHBOARD.create({
    request: createRequest({
      fetchImpl: async (input, init) => {
        if (
          String(input).endsWith("/floor-plan-sets") &&
          new Headers(init?.headers).get("x-waitron-live") === "1"
        )
          livePlans.push(String(input));
        const url = String(input);
        paths.push(url);
        if (url === "/management-api/venue-service" || url === "/management-api/zones")
          return Response.json({ error: { code: "authorization.not_permitted" } }, { status: 403 });
        const data = url.endsWith("/opening-hours")
          ? {
              ...hours,
              departments: [
                { ...first, id: "bar", name: "Bar", periods: [] },
                { ...first, runningPeriodId: first.periods[0]!.id, runningPeriodEndsAt: "16:00" },
              ],
            }
          : url.endsWith("/floor-plan-sets/period-choices")
            ? { departments: [] }
            : url.endsWith("/floor-plan-sets")
              ? plans
              : [];
        return Response.json(data);
      },
    }),
    liveData,
  });
  history.replaceState(null, "", "/venue-operations");
  const container = document.createElement("div");
  document.body.append(container);
  containers.push(container);
  applyTokens(container);
  render(handle.render(true), container);
  const root = container.firstElementChild!.shadowRoot!;
  const list = () => root.querySelector("departments-list")?.shadowRoot;
  const table = () => list()?.querySelector("wt-data-table")?.shadowRoot;
  await expect.poll(() => table()?.textContent).toContain("16:00");
  expect(table()!.textContent).toContain("Dining room, Terrace");
  expect(list()!.querySelector("[data-test=add-department]")).toBeNull();
  expect(table()!.querySelector("wt-row-actions")).toBeNull();
  expect(table()!.querySelector('[part~="row-link-chevron"]')).not.toBeNull();
  expect(list()!.querySelector("wt-data-table")!.columns.at(-1)?.hideHeadingLabel).toBe(true);
  const heading = list()!.querySelector("h2")!;
  expect(list()!.querySelector("wt-data-table")!.getBoundingClientRect().top).toBeGreaterThan(
    heading.getBoundingClientRect().bottom,
  );
  table()!.querySelector<HTMLElement>('[data-row-key="department:d1"] a.row-activate')!.click();
  const tabs = () => root.querySelector("wt-tabs");
  await expect.poll(() => tabs()?.items.map(({ key }) => key)).toEqual(["periods", "floor-plans"]);
  const periods = root.querySelector("periods-list")!;
  expect(periods.api.liveData).toBe(liveData);
  expect(periods.readOnly).toBe(true);
  expect(periods.shadowRoot!.querySelector("[data-test=add-period]")).toBeNull();
  await expect
    .poll(() => root.querySelector("periods-list")?.shadowRoot?.textContent)
    .toContain("Each period's hours are on the Calendar.");
  const now = () =>
    root
      .querySelector("periods-list")
      ?.shadowRoot?.querySelector("wt-data-table")
      ?.shadowRoot?.querySelector('[part="now"]');
  await expect.poll(now).toBeTruthy();
  expect(parseFloat(getComputedStyle(now()!, "::before").height)).toBeLessThanOrEqual(
    now()!.closest("tr")!.getBoundingClientRect().height + 1,
  );
  tabs()!.shadowRoot!.querySelector<HTMLElement>('[data-key="floor-plans"]')!.click();
  await expect
    .poll(() => root.querySelector("dashboard-floor-plans-screen")?.shadowRoot?.textContent)
    .toContain("unless another is chosen");
  expect(root.querySelector("dashboard-floor-plans-screen")?.readOnly).toBe(true);
  expect(location.pathname).toBe("/venue-operations/department/d1/view/floor-plans");
  const layouts = () => {
    const screen = root.querySelector("dashboard-floor-plans-screen")?.shadowRoot;
    return screen?.querySelector("wt-data-table")?.shadowRoot?.textContent ?? screen?.textContent;
  };
  await expect.poll(layouts).toContain("Private party");
  history.replaceState(null, "", "/venue-operations/department/bar/view/floor-plans");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => root.querySelector("h1")?.textContent).toBe("Bar");
  await expect.poll(layouts).toContain("Bar layout");
  expect(layouts()).not.toContain("Private party");
  expect(paths).not.toContain("/management-api/venue-service");
  expect(paths).not.toContain("/management-api/zones");
  expect(livePlans).toContain("/management-api/venue-service/floor-plan-sets");
  expect(root.querySelector("dashboard-floor-plans-screen")?.api.liveData).toBe(liveData);
  history.replaceState(null, "", "/venue-operations/department/gone/view/periods/period/p1");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(list).toBeTruthy();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-banner"]>('[slot="row-refusal"] wt-banner')
      ?.message,
  ).toBe("This department is no longer available.");
  await expect.poll(() => location.pathname).toBe("/venue-operations");
});

it("keeps department and zone setting searches for people who can configure the venue", () => {
  const settings = VENUE_SERVICE_DASHBOARD.searchDestinations!.filter(
    (item) => item.screen === "venue-operations" && item.kind === "setting",
  );
  expect(settings.length).toBeGreaterThan(0);
  for (const item of settings) expect(item.requiresPermission).toBe("venue.configure");
});

it("tells a supervisor what could not be read, tries again and returns to the list", async () => {
  let failing = /./;
  const request = (async (path: string) => {
    if (failing.test(path)) throw { code: "server.error" };
    if (path.endsWith("/opening-hours")) return painterModel();
    return path.includes("/floor-plan-sets") ? { departments: [] } : [];
  }) as never;
  history.replaceState(null, "", "/venue-operations/department/d1");
  const container = document.body.appendChild(document.createElement("div"));
  containers.push(container);
  render(VENUE_SERVICE_DASHBOARD.create({ request }).render(true), container);
  const root = container.firstElementChild!.shadowRoot!;
  await expect.poll(() => root.textContent).toContain("Opening hours could not be loaded.");
  failing = /floor-plan-sets$/;
  root.querySelector<HTMLElement>("wt-button")!.click();
  await expect.poll(() => root.textContent).toContain("Floor plans could not be loaded.");
  failing = /^$/;
  root.querySelector<HTMLElement>("wt-button")!.click();
  await expect.poll(() => root.textContent).not.toContain("could not be loaded");
  root.querySelector<HTMLElement>('a[href="/venue-operations"]')!.click();
  await expect.poll(() => root.querySelector("departments-list")).not.toBeNull();
});

it.each([true, false])(
  "opens a supervisor’s booking link only with table zones (tables %s)",
  async (tables) => {
    const hours = painterModel();
    const plans = casaMarina();
    plans.departments[0]!.id = "d1";
    if (!tables) plans.departments[0]!.zones = [];
    const handle = VENUE_SERVICE_DASHBOARD.create({
      request: createRequest({
        fetchImpl: async (url) =>
          Response.json(
            String(url).endsWith("/opening-hours")
              ? hours
              : String(url).endsWith("/floor-plan-sets")
                ? plans
                : String(url).endsWith("/period-choices")
                  ? { departments: [] }
                  : [],
          ),
      }),
      renderPanel: (key, department) =>
        key === "department-online-booking-view" ? html`<section>${department.id}</section>` : null,
    });
    history.replaceState(null, "", "/venue-operations/department/d1/view/online-booking");
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    render(handle.render(true), container);
    const root = container.firstElementChild!.shadowRoot!;
    await expect
      .poll(() => root.querySelector("wt-tabs")?.value)
      .toBe(tables ? "online-booking" : "periods");
    expect(root.querySelector('[slot="online-booking"]')?.textContent?.trim()).toBe(
      tables ? "d1" : undefined,
    );
  },
);
