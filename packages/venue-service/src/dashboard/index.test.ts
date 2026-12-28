import { applyTokens } from "@waitron/ui/src/tokens/index.js";
import { casaMarina } from "./floor-plans-fixture.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { LiveData, createRequest, currentLocale, setLocale } from "@waitron/dashboard-kit";
import { VENUE_SERVICE_DASHBOARD } from "./index.js";
import type { VenueOperationsScreen } from "./venue-operations-screen.js";
import type { PrepStationsScreen } from "./prep-stations-screen.js";
import type { OpeningHoursScreen } from "./opening-hours-screen.js";
import type { PeriodsList } from "./periods-list.js";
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
    expect(handle.navigationScopes!(at("/venue-operations/department/d1/view/service"))).toBe(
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
    expect(handle.navigationScopes!(at("/venue-operations/department/d1/view/service"))).toEqual(
      [],
    );
    expect(handle.navigationScopes!(at("/venue-operations/department/d2"))).toBe(undefined);
    const dialog = () =>
      screen
        .shadowRoot!.querySelector("venue-departments-shell")
        ?.shadowRoot?.querySelector("department-page")
        ?.shadowRoot?.querySelector("department-settings")
        ?.shadowRoot?.querySelector("dashboard-floor-plans-screen")
        ?.shadowRoot?.querySelector("dashboard-floor-plan-set-dialog");
    await expect.poll(() => dialog()?.set?.id).toBe("bar-standard");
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

it("registers Floor plans in Operations, configured with venue.configure and read with venue.view", async () => {
  const fetchImpl = vi.fn(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ departments: [] }),
    } as Response),
  );
  const entry = VENUE_SERVICE_DASHBOARD.moreScreens!.find((x) => x.screen.id === "floor-plans")!;
  expect(entry.screen).toEqual({
    id: "floor-plans",
    navLabelKey: "nav.floor_plans",
    group: "operations",
    order: 70,
    requiresPermission: "venue.configure",
    readPermission: "venue.view",
  });
  expect(VENUE_SERVICE_DASHBOARD.strings.en["nav.floor_plans"]).toBe("Floor plans");
  expect(VENUE_SERVICE_DASHBOARD.strings.es["nav.floor_plans"]).toBe("Planos de sala");
  const liveData = new LiveData();
  const handle = entry.create({
    request: createRequest({ fetchImpl: fetchImpl as unknown as typeof fetch }),
    liveData,
  });
  const container = document.createElement("div");
  document.body.append(container);
  containers.push(container);
  render(handle.render(true), container);
  const screen = container.querySelector("dashboard-floor-plans-screen")!;
  expect(handle.blocksNavigation?.()).toBe(false);
  const pending = Promise.resolve();
  vi.spyOn(screen, "blocksNavigation").mockReturnValue(pending);
  expect(handle.blocksNavigation?.()).toBe(pending);
  expect(screen.api.liveData).toBe(liveData);
  expect(screen.readOnly).toBe(true);
  render(handle.render(), container);
  expect(screen.readOnly).toBe(false);
  await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled());
  const [path, init] = (fetchImpl.mock.calls as unknown as [string, RequestInit][])[0]!;
  expect(path).toBe("/management-api/venue-service/floor-plan-sets");
  expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
});

it("the Periods page is read-only for a viewer and editable for a manager", async () => {
  const model = painterModel();
  const fetchImpl = vi.fn((path: string) =>
    Promise.resolve({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify(
          path === "/management-api/stations" ||
            path.endsWith("/menu-periods/painted-in") ||
            path.endsWith("/special-days")
            ? []
            : path.endsWith("/floor-plan-sets/period-choices")
              ? { departments: [] }
              : model,
        ),
    } as Response),
  );
  history.replaceState(null, "", "/periods");
  const entry = VENUE_SERVICE_DASHBOARD.moreScreens!.find((x) => x.screen.id === "periods")!;
  expect(entry, "module contributes the Periods page").toBeDefined();
  const liveData = new LiveData();
  const handle = entry.create({
    request: createRequest({ fetchImpl: fetchImpl as unknown as typeof fetch }),
    liveData,
  });
  const container = document.createElement("div");
  document.body.append(container);
  containers.push(container);
  render(handle.render(true), container);
  const list = () => container.querySelector<PeriodsList>("periods-list");
  await vi.waitFor(() => expect(list()).not.toBeNull());
  expect(list()!.readOnly).toBe(true);
  expect(list()!.api.liveData).toBe(liveData);
  await vi.waitFor(() => expect(list()!.shadowRoot!.querySelector("wt-data-table")).not.toBeNull());
  expect(list()!.shadowRoot!.querySelector("[data-test=add-period]")).toBeNull();
  render(handle.render(false), container);
  await list()!.updateComplete;
  expect(list()!.readOnly).toBe(false);
  expect(list()!.shadowRoot!.querySelector("[data-test=add-period]")).not.toBeNull();
});

it("registers Opening hours without a separate Station hours page", () => {
  const screens = [
    VENUE_SERVICE_DASHBOARD.screen,
    ...VENUE_SERVICE_DASHBOARD.moreScreens!.map((entry) => entry.screen),
  ];
  expect(screens.map((screen) => screen.id)).toEqual([
    "venue-operations",
    "prep-stations",
    "floor-plans",
    "opening-hours",
    "periods",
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

it("places Prep stations after Departments and before Periods and Floor plans", () => {
  const screens = [
    VENUE_SERVICE_DASHBOARD.screen!,
    ...VENUE_SERVICE_DASHBOARD.moreScreens!.map(({ screen }) => screen),
  ]
    .filter(({ group }) => group === "operations")
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  expect(screens.map(({ id }) => id)).toEqual([
    "venue-operations",
    "prep-stations",
    "periods",
    "floor-plans",
  ]);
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
        collectionDepartmentId: collectionAvailable ? bar.id : null,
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

it("refreshes Ways to order with the saved revision and keeps automatic reads passive", async () => {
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
  const api = VENUE_SERVICE_DASHBOARD.collection?.create({ request });
  expect(api).toBeDefined();
  const publish = vi.fn();
  const stop = api!.watch(publish);
  try {
    await expect.poll(() => publish.mock.lastCall?.[0]?.revision).toBe(3);
    await api!.save(doc, 3);
    await expect.poll(() => publish.mock.lastCall?.[0]).toEqual(saved);
    const url = "/management-api/venue-service/collection";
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
  const paths: string[] = [];
  const handle = VENUE_SERVICE_DASHBOARD.create({
    request: createRequest({
      fetchImpl: async (input) => {
        const url = String(input);
        paths.push(url);
        if (url === "/management-api/venue-service" || url === "/management-api/zones")
          return Response.json({ error: { code: "authorization.not_permitted" } }, { status: 403 });
        const data = url.endsWith("/opening-hours")
          ? {
              ...hours,
              departments: [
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
    liveData: new LiveData(),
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
  const heading = list()!.querySelector("h2")!;
  expect(list()!.querySelector("wt-data-table")!.getBoundingClientRect().top).toBeGreaterThan(
    heading.getBoundingClientRect().bottom,
  );
  table()!.querySelector<HTMLElement>('[data-row-key="department:d1"] a.row-activate')!.click();
  const tabs = () => root.querySelector("wt-tabs");
  await expect.poll(() => tabs()?.items.map(({ key }) => key)).toEqual(["periods", "floor-plans"]);
  expect(root.querySelector("periods-list")?.readOnly).toBe(true);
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
  expect(paths).not.toContain("/management-api/venue-service");
  expect(paths).not.toContain("/management-api/zones");
});

it("keeps department and zone setting searches for people who can configure the venue", () => {
  const settings = VENUE_SERVICE_DASHBOARD.searchDestinations!.filter(
    (item) => item.screen === "venue-operations" && item.kind === "setting",
  );
  expect(settings.length).toBeGreaterThan(0);
  for (const item of settings) expect(item.requiresPermission).toBe("venue.configure");
});
