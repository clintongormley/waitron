import type { HomeOrder, TranslationQuery } from "./client.js";
import type { DeleteImpact } from "@waitron/shared";
import { expect, it, vi } from "vitest";
import { DEFAULT_ORDERS_FILTER } from "../screens/orders-filter.js";
import { venueDetailsFixture } from "../testing/venue-details-fixture.js";
import { DashboardApi } from "./client.js";
import { QUERY_DEPENDENCIES, dashboardQuery, type DashboardQueryName } from "./live-queries.js";

it("quiets only the audited database queries while connected", () => {
  const expected = `listMenus getMenuStructure getMenuStructures getMenuHome
    listCategories getCategory listLibraryProducts listProducts listUnits listUnitsWithProductCounts getUnitDeleteImpact listOptionLists getOptionList
    listExtraLists getExtraList getVenueTheme listThemes listPrinters listPrinterProfiles
    listPrinterStationNames listPagePrinters listPagePrinterSummaries listPrinterStations getPrinterDeleteImpact listReaders
    listReaderHolders getProfileReaders listHeldPayments getDailyClose getSalesPeriod getCategorySales
    getDrawerCloses getReportPrinters getOrderPrinters listOrderStaff listStaff listStaffPage getStaffRoster getProfile
    listPendingAbsences listPendingSwaps getRoster listMySwaps listMyAbsences listDeviceProfiles
    getDeviceProfile listProfileKitchenScreens getProfileScopeChoices listDevices listStations
    listCourses listZones getFloorPlan getStationDeleteImpact getCourseDeleteImpact
    getVenueLanguages getVenueDefaults getVenuePrivacy listPurchaseInvoices
    getContentLanguages getContentTranslationGaps getContentTranslationTargets getContentTranslationCells
    getGoogleConfig getLocales getDepartmentReceipt getReceiptPaperWidths pairingMode
    getTaxOfficeMonthDownload getBackupDownload`.split(/\s+/);
  const api = new DashboardApi();
  const quiet = (Object.keys(QUERY_DEPENDENCIES) as DashboardQueryName[]).filter((name) => {
    const args = name === "getMenuRead" ? ["menu-1", ["status"]] : [];
    return dashboardQuery(api, name, args as never).quietWhileConnected;
  });
  expect(quiet.sort()).toEqual(expected.sort());
});

it("reads the person's tax-office month file on its own event, and every minute without the stream", () => {
  const query = dashboardQuery(new DashboardApi(), "getTaxOfficeMonthDownload", []);
  expect(query.dependencies).toEqual([{ type: "tax_office_download" }]);
  expect(query.refreshMs).toBe(60_000);
});

it("reads the backup to download on its own event, and every minute without the stream", () => {
  const query = dashboardQuery(new DashboardApi(), "getBackupDownload", []);
  expect(query.dependencies).toEqual([{ type: "backup_download" }]);
  expect(query.refreshMs).toBe(60_000);
});

it("refreshes overdue orders every 30 seconds and the sales overview every 60", () => {
  const api = new DashboardApi();
  expect(dashboardQuery(api, "getOverdueOrders", []).refreshMs).toBe(30_000);
  expect(dashboardQuery(api, "getSalesOverview", []).refreshMs).toBe(60_000);
});

it.each(["listPrinters", "getMenuStructures"] as const)(
  "counts the initial %s read as activity and subsequent refreshes as passive",
  async (name) => {
    const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
      async () => new Response("[]", { status: 200 }),
    );
    const active = vi.fn();
    const api = new DashboardApi("", fetchImpl, undefined, active);
    const query = dashboardQuery(api, name, []);
    await query.read();
    expect(new Headers(fetchImpl.mock.calls[0]![1].headers).has("x-waitron-live")).toBe(false);
    await query.read();
    expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
    expect(active).toHaveBeenCalledOnce();
  },
);

it("reads a printer's delete impact passively after the first read, and sends its delete as activity", async () => {
  const impact = { target: { id: "p1", name: "Kitchen" }, refusals: [], ends: [], removes: [] };
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify(impact), { status: 200 }),
  );
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  const query = dashboardQuery(api, "getPrinterDeleteImpact", ["p1"]);
  expect(await query.read()).toEqual(impact);
  await query.read();
  expect(fetchImpl.mock.calls[1]![0]).toBe("/management-api/printers/p1/delete-impact");
  expect(fetchImpl.mock.calls[1]![1].method).toBe("GET");
  expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
  expect(active).toHaveBeenCalledOnce();

  expect(await api.deletePrinter("p1")).toEqual(impact);
  expect(fetchImpl.mock.calls[2]![0]).toBe("/management-api/printers/p1");
  expect(fetchImpl.mock.calls[2]![1].method).toBe("DELETE");
  expect(new Headers(fetchImpl.mock.calls[2]![1].headers).has("x-waitron-live")).toBe(false);
  expect(active).toHaveBeenCalledTimes(2);
});

it("reads a device's delete impact passively after the first read, and sends its delete as activity", async () => {
  const impact = { target: { id: "d1", name: "Bar till" }, refusals: [], ends: [], removes: [] };
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify(impact), { status: 200 }),
  );
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  const query = dashboardQuery(api, "getDeviceDeleteImpact", ["d1"]);
  expect(await query.read()).toEqual(impact);
  await query.read();
  expect(fetchImpl.mock.calls[1]![0]).toBe("/management-api/devices/d1/delete-impact");
  expect(fetchImpl.mock.calls[1]![1].method).toBe("GET");
  expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
  expect(active).toHaveBeenCalledOnce();

  expect(await api.deleteDevice("d1")).toEqual(impact);
  expect(fetchImpl.mock.calls[2]![0]).toBe("/management-api/devices/d1");
  expect(fetchImpl.mock.calls[2]![1].method).toBe("DELETE");
  expect(new Headers(fetchImpl.mock.calls[2]![1].headers).has("x-waitron-live")).toBe(false);
  expect(active).toHaveBeenCalledTimes(2);
});

it("reads a card reader's delete impact passively after the first read, and sends its delete as activity", async () => {
  const impact = { target: { id: "r1", name: "Bar" }, refusals: [], ends: [], removes: [] };
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify(impact), { status: 200 }),
  );
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  const query = dashboardQuery(api, "getReaderDeleteImpact", ["r1"]);
  expect(await query.read()).toEqual(impact);
  await query.read();
  expect(fetchImpl.mock.calls[1]![0]).toBe("/management-api/payments/readers/r1/delete-impact");
  expect(fetchImpl.mock.calls[1]![1].method).toBe("GET");
  expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
  expect(active).toHaveBeenCalledOnce();

  expect(await api.deleteReader("r1")).toEqual(impact);
  expect(fetchImpl.mock.calls[2]![0]).toBe("/management-api/payments/readers/r1");
  expect(fetchImpl.mock.calls[2]![1].method).toBe("DELETE");
  expect(new Headers(fetchImpl.mock.calls[2]![1].headers).has("x-waitron-live")).toBe(false);
  expect(await api.deleteReader("r1", { acceptRegistrationKept: true })).toEqual(impact);
  expect(fetchImpl.mock.calls[3]![0]).toBe(
    "/management-api/payments/readers/r1?acceptRegistrationKept=true",
  );
  expect(fetchImpl.mock.calls[3]![1].method).toBe("DELETE");
  expect(active).toHaveBeenCalledTimes(3);
});

const translationQuery: TranslationQuery = { languages: ["en"], missing: { mode: "any" } };

it.each([
  ["listMyShifts", ["2026-05-04", "2026-05-11"], "roster_versions"],
  [
    "listOrdersPage",
    [
      {
        status: "all",
        anyDate: false,
        credited: false,
        page: 0,
        sortKey: "",
        sortDirection: "descending",
      },
    ],
    "working_orders",
  ],
  [
    "listOrdersPage",
    [
      {
        status: "all",
        anyDate: false,
        credited: false,
        page: 0,
        sortKey: "",
        sortDirection: "descending",
      },
    ],
    "bill_payments",
  ],
  [
    "listOrdersPage",
    [
      {
        status: "all",
        anyDate: false,
        credited: false,
        page: 0,
        sortKey: "",
        sortDirection: "descending",
      },
    ],
    "sale_reissues",
  ],
  [
    "listOrdersPage",
    [{ ...DEFAULT_ORDERS_FILTER, page: 0, sortKey: "", sortDirection: "descending" }],
    "order_events",
  ],
  ["getOrder", ["bill-1"], "order_events"],
  ["getOrder", ["bill-1"], "receipt_reprints"],
  ["getOrder", ["bill-1"], "invoice_deliveries"],
  ["getOrder", ["bill-1"], "invoice_pdf_downloads"],
  ["getOrder", ["bill-1"], "printers"],
  ["getOrderMoney", ["bill-1"], "devices"],
  ["getOrderMoney", ["bill-1"], "device_profiles"],
  ["getOrderMoney", ["bill-1"], "printers"],
  ["getOverdueOrders", [], "ticket_items"],
  ["getOverdueOrders", [], "party_tables"],
  ["getOverdueOrders", [], "parties"],
  ["getOverdueOrders", [], "dining_tables"],
  ["getOverdueOrders", [], "dining_tables.today"],
  ["getSalesOverview", [], "dining_tables.today"],
  ["getOverdueOrders", [], "table_merges"],
  ["getDailyClose", ["2026-09-11"], "sale_reissues"],
  ["getSalesOverview", [], "sale_reissues"],
  ["getSalesPeriod", ["2026-09-01", "2026-09-11"], "sale_reissues"],
  ["getOrder", ["bill-1"], "sale_reissues"],
  ["getDailyClose", ["2026-09-11"], "sale_lines"],
  ["getDailyClose", ["2026-09-11"], "working_orders"],
  ["getDailyClose", ["2026-09-11"], "bill_payments"],
  ["getDailyClose", ["2026-09-11"], "refunds"],
  ["getSalesOverview", [], "bill_payments"],
  ["getSalesOverview", [], "refunds"],
  ["getDailyClose", ["2026-09-11"], "devices"],
  ["listAlerts", [], "incidents"],
  ["listAlerts", [], "backup_status"],
  ["listAlerts", [], "content_suggestion_jobs"],
  ["listAlerts", [], "content_suggestions"],
  ["listAlerts", [], "products"],
  ["listAlerts", [], "settings.venue"],
  ["getContentSuggestions", [], "content_suggestions"],
  ["getContentSuggestions", [], "content_suggestion_jobs"],
  ["getContentTranslationGaps", [], "menus"],
  ["getContentTranslationGaps", [], "kitchen_courses"],
  ["getContentTranslationGaps", [], "media_images"],
  ["getContentTranslationTargets", [translationQuery], "adjustment_reasons"],
  ["getContentTranslationTargets", [translationQuery], "content_suggestions"],
  [
    "getContentTranslationCells",
    [[{ kind: "unit", id: "u", language: "en", field: "name" }]],
    "settings.venue",
  ],
  [
    "getContentTranslationCells",
    [[{ kind: "unit", id: "u", language: "en", field: "name" }]],
    "products",
  ],
  [
    "getContentTranslationCells",
    [[{ kind: "unit", id: "u", language: "en", field: "name" }]],
    "option_lists",
  ],
  [
    "getContentTranslationCells",
    [[{ kind: "unit", id: "u", language: "en", field: "name" }]],
    "option_labels",
  ],
  [
    "getContentTranslationCells",
    [[{ kind: "unit", id: "u", language: "en", field: "name" }]],
    "extra_lists",
  ],
  [
    "getContentTranslationCells",
    [[{ kind: "unit", id: "u", language: "en", field: "name" }]],
    "sections",
  ],
  [
    "getContentTranslationCells",
    [[{ kind: "unit", id: "u", language: "en", field: "name" }]],
    "section_members",
  ],
  [
    "getContentTranslationCells",
    [[{ kind: "unit", id: "u", language: "en", field: "name" }]],
    "menus",
  ],
  [
    "getContentTranslationCells",
    [[{ kind: "unit", id: "u", language: "en", field: "name" }]],
    "menus",
  ],
  [
    "getContentTranslationCells",
    [[{ kind: "unit", id: "u", language: "en", field: "name" }]],
    "units",
  ],
  ["getContentSuggestions", [], "settings.venue"],
  ["getContentSuggestions", [], "products"],
  ["getContentSuggestions", [], "option_lists"],
  ["getContentSuggestions", [], "option_labels"],
  ["getContentSuggestions", [], "extra_lists"],
  ["getContentSuggestions", [], "sections"],
  ["getContentSuggestions", [], "section_members"],
  ["getContentSuggestions", [], "menus"],
  ["getContentSuggestions", [], "menus"],
  ["getContentSuggestions", [], "units"],
  ["listHandledAlerts", [], "incidents"],
  ["listHandledAlerts", [], "persons"],
  ["listStuckTenderRefunds", [], "refunds"],
  ["listStuckTenderRefunds", [], "sales"],
  ["listStuckTenderRefunds", [], "invoice_series"],
  ["listStuckBillPayments", [], "bill_payments"],
  ["listStuckBillPayments", [], "payments"],
  ["listStuckBillPayments", [], "payment_refunds"],
  ["listHeldPayments", [], "payments"],
  ["listHeldPayments", [], "working_orders"],
  ["listStuckBillRefunds", [], "bill_payments"],
  ["listStuckBillRefunds", [], "refunds"],
  ["listStuckBillRefunds", [], "persons"],
  ["listStuckBillRefunds", [], "payments"],
  ["listStuckBillRefunds", [], "working_orders"],
  ["listReaders", [], "devices"],
  ["listReaders", [], "device_profiles"],
  ["listServers", [], "node_membership"],
  ["listServers", [], "nodes"],
  ["getVenueLanguages", [], "settings.venue"],
  ["getVenueDefaults", [], "settings.business_day"],
  ["getVenueDefaults", [], "settings.menu"],
  ["getLocales", [], "taxpayer"],
  ["getVenuePrivacy", [], "settings.venue"],
  ["getGoogleConfig", [], "settings.venue"],
  ["getFloorPlan", ["s1", "z1"], "floor_plans"],
  ["getFloorPlan", ["s1", "z1"], "floor_plan_tables"],
  ["getFloorPlan", ["s1", "z1"], "dining_tables"],
  ["getFloorPlan", ["s1", "z1"], "floor_plan_placements"],
  ["getSalesOverview", [], "party_tables"],
] as const)(
  "refreshes %s when its contributing %s query changes through %s",
  async (name, args, type) => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          name === "listOrdersPage"
            ? JSON.stringify({ rows: [], total: 0, page: 0, pageSize: 50, from: null, to: null })
            : "[]",
        ),
    );
    const api = new DashboardApi("", fetchImpl);
    const observed = api.liveData.observe(dashboardQuery(api, name, [...args]), () => {});
    try {
      await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
      api.liveData.invalidate([{ type, id: "changed-elsewhere" }]);
      await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    } finally {
      observed.unsubscribe();
    }
  },
);

it("refreshes the open alerts passively and when incidents change", async () => {
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify({ visible: true, alerts: [] })),
  );
  const api = new DashboardApi("", fetchImpl);
  const query = dashboardQuery(api, "listAlerts", []);
  expect(query.dependencies).toEqual([
    { type: "bill_payments" },
    { type: "refunds" },
    { type: "working_orders" },
    { type: "working_order_lines" },
    { type: "bill_kept_tips" },
    { type: "bill_reopenings" },
    { type: "incidents" },
    { type: "backup_status" },
    { type: "settings.recovery_pack" },
    { type: "content_suggestion_jobs" },
    { type: "content_suggestions" },
    ...[
      "settings.venue",
      "products",
      "option_lists",
      "option_labels",
      "extra_lists",
      "sections",
      "section_members",
      "menus",
      "units",
      "kitchen_courses",
      "media_images",
      "adjustment_reasons",
    ].map((type) => ({ type })),
  ]);
  expect(query.refreshMs).toBe(60_000);
  await query.read();
  await query.read();
  expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
});

it.each([
  // The list reads also count what carries each list (`listOptionLists` in
  // packages/menu/src/options.ts, `listExtraLists` in extras.ts).
  ["listOptionLists", [], ["option_lists", "option_labels", "product_modifiers"]],
  ["getOptionList", ["o1"], ["option_lists", "option_labels"]],
  ["listExtraLists", [], ["extra_lists", "extra_list_items", "product_modifiers"]],
  ["getExtraList", ["e1"], ["extra_lists", "extra_list_items"]],
  ["listLibraryProducts", [], ["products", "product_takeaway_vat_rates"]],
  ["listMenus", [], ["menus", "sections", "section_members"]],
  ["getMenuStructure", ["menu-1"], ["sections", "section_members", "menus"]],
  ["getMenuStructures", [], ["sections", "section_members", "menus"]],
  ["getMenuHome", ["menu-1"], ["sections", "section_members", "products", "menus"]],
  // `/management-api/printer-profiles` (apps/server/src/print-assignments-routes.ts):
  // the list rows, joined to their profile and the profile’s department. This query omits
  // `devices`, which a device’s heartbeat changes every minute.
  ["listPrinterProfiles", [], ["device_profiles", "departments"]],
  // `/management-api/printer-stations` (apps/server/src/print-assignments-routes.ts):
  // the station rows, joined to their station’s name.
  ["listPrinterStationNames", [], ["kitchen_stations"]],
  // `printerDeleteRules` (apps/server/src/printer-delete.ts): the printer, its live jobs and
  // invoice receipts, its holder, the devices choosing or inheriting it and the profile rows they
  // inherit through, the stations it prints for, each named, and the venue's and departments' printer choices.
  [
    "getPrinterDeleteImpact",
    ["p1"],
    [
      "printers",
      "drawer_entries",
      "print_jobs",
      "invoice_deliveries",
      "devices",
      "device_profiles",
      "kitchen_stations",
      "settings.venue_printers",
      "settings.department_printers",
      "departments",
    ],
  ],
  // `pagePrinterDeleteRules` (apps/server/src/page-printers.ts): the printer, its invoice
  // receipts, the devices and profiles choosing it, and the venue's printer choices.
  [
    "getPagePrinterDeleteImpact",
    ["pp1"],
    ["printers", "invoice_deliveries", "devices", "device_profiles", "settings.venue_printers"],
  ],
  [
    // `till_sessions` has no declared live resource.
    "getDeviceDeleteImpact",
    ["d1"],
    [
      "devices",
      "payments",
      "bill_payments",
      "refunds",
      "working_orders",
      "printers",
      "card_readers",
      "join_requests",
      "kitchen_stations",
      "device_approved_profiles",
      "device_profiles",
    ],
  ],
  // `cardReaderDeleteRules` (apps/server/src/card-reader-delete.ts): the reader, its payments in
  // progress, and the devices, profiles and holders it would be taken from, each named. The
  // provider check reads `venue_credentials`, which no module declares as a live resource.
  ["getReaderDeleteImpact", ["r1"], ["card_readers", "payments", "devices", "device_profiles"]],
  // `readProfileKitchenScreens` (packages/venue-service/src/kitchen-screens.ts): each profile's
  // rows and lists, joined to the stations and zones they name.
  ["listProfileKitchenScreens", [], ["device_profiles", "kitchen_stations", "floor_zones"]],
  // `GET /management-api/devices` (apps/server/src/device-api.ts): each device with its profile,
  // equipment and kitchen screens, which `readDevicesKitchenScreens`
  // (packages/venue-service/src/kitchen-screens.ts) resolves against the profile's lists, the
  // stations and zones.
  [
    "listDevices",
    [],
    [
      "devices",
      "device_profiles",
      "kitchen_stations",
      "device_approved_profiles",
      "printers",
      "card_readers",
      "floor_zones",
    ],
  ],

  [
    "getCategorySales",
    ["2026-09-01", "2026-09-11", "current", false],
    [
      "sales",
      "sale_lines",
      "sale_voids",
      "sale_reissues",
      "settings.business_day",
      "settings.venue",
      "products",
      "categories",
      "day_cutover_changes",
    ],
  ],
  // At time of sale names each line's category from the snapshot the line recorded, so no
  // menu table moves the answer.
  [
    "getCategorySales",
    ["2026-09-01", "2026-09-11", "at_time_of_sale", false],
    [
      "sales",
      "sale_lines",
      "sale_voids",
      "sale_reissues",
      "settings.business_day",
      "settings.venue",
      "day_cutover_changes",
    ],
  ],
  [
    "getDrawerCloses",
    ["2026-11-20", "2026-11-20"],
    [
      "drawer_entries",
      "printers",
      "devices",
      "persons",
      "settings.business_day",
      "settings.venue",
      "day_cutover_changes",
    ],
  ],
  ["getReportPrinters", [], ["printers"]],
  // Device requests include returning-device details and in-memory pairing claims.
  ["joinRequests", ["device"], ["join_requests", "devices", "device_profiles", "pairing"]],
  // Print-agent requests omit both.
  ["joinRequests", ["print_agent"], ["join_requests"]],
  // The server works the rules out once at boot, so no table change moves them.
  ["getContentLanguageRules", [], []],
  // `listTranslationGapReport` (packages/menu/src/content-translation-report.ts): the setting,
  // then each table it names a row from.
  [
    "getContentTranslationGaps",
    [],
    [
      "settings.venue",
      "products",
      "option_lists",
      "option_labels",
      "extra_lists",
      "sections",
      "section_members",
      "menus",
      "units",
      "kitchen_courses",
      "media_images",
      "adjustment_reasons",
    ],
  ],
] as const)("subscribes %s %j to its live sources", async (name, args, types) => {
  const query = dashboardQuery(new DashboardApi("", vi.fn()), name, [...args]);
  expect(query.dependencies).toEqual(types.map((type) => ({ type })));
});

it("refreshes the bucket copy's settings every ten seconds and on backup document changes", () => {
  const query = dashboardQuery(new DashboardApi("", vi.fn()), "getStreamSettings", []);
  expect(query.dependencies).toEqual([{ type: "backup_status" }, { type: "settings.backup" }]);
  expect(query.refreshMs).toBe(10_000);
});

it("reads the recovery-pack status on pack, master key, maker, backup and time-zone changes, and on its timer", () => {
  const query = dashboardQuery(new DashboardApi("", vi.fn()), "getRecoveryPackStatus", []);
  expect(query.dependencies.map(({ type }) => type)).toEqual([
    "settings.recovery_pack",
    "master_keys",
    "persons",
    "backup_status",
    "settings.backup",
    "settings.business_day",
  ]);
  expect(query.quietWhileConnected).toBe(false);
  expect(query.refreshMs).toBe(60_000);
});

it("refreshes course settings and product counts when either changes", () => {
  const query = dashboardQuery(new DashboardApi("", vi.fn()), "listCourses", []);
  expect(query.dependencies).toEqual([{ type: "kitchen_courses" }, { type: "products" }]);
});

it("reads the categories' routing again when a routing cell's period lines change", () => {
  const query = dashboardQuery(new DashboardApi("", vi.fn()), "getFolderRouting", []);
  expect(query.dependencies).toContainEqual({ type: "routing_cell_periods" });
});

it("reads the categories' routing again when a zone's department changes", () => {
  const query = dashboardQuery(new DashboardApi("", vi.fn()), "getFolderRouting", []);
  expect(query.dependencies).toContainEqual({ type: "floor_zones" });
});

it("keeps plain category routing independent of periods, department labels and opening hours", () => {
  const query = dashboardQuery(new DashboardApi("", vi.fn()), "getFolderRouting", []);
  for (const type of [
    "menu_periods",
    "departments",
    "seasons",
    "opening_hours",
    "special_days",
    "special_day_dates",
  ])
    expect(query.dependencies).not.toContainEqual({ type });
});

it("subscribes no read to the retired watcher tables, and has no watcher list", () => {
  const named = Object.values(QUERY_DEPENDENCIES).flat();
  for (const table of ["watchers", "watcher_stations", "watcher_zones", "watcher_printers"]) {
    expect(named).not.toContain(table);
  }
  expect(Object.keys(QUERY_DEPENDENCIES)).not.toContain("listWatchers");
  expect(QUERY_DEPENDENCIES.listPrinters).toEqual(["printers", "print_jobs"]);
});

it("subscribes no read to the product label tables, which products no longer carry", () => {
  const named = Object.values(QUERY_DEPENDENCIES).flat();
  expect(named).not.toContain("labels");
  expect(named).not.toContain("product_labels");
});

it.each(["getMenuStatus", "getMenuStatuses", "getMenuPreview"] as const)(
  "refreshes %s after an included menu's decision changes",
  async (name) => {
    const fetchImpl = vi.fn(async () => new Response("[]"));
    const api = new DashboardApi("", fetchImpl);
    const args: [] | [string] = name === "getMenuStatuses" ? [] : ["parent"];
    const observed = api.liveData.observe(dashboardQuery(api, name, args), () => {});
    try {
      await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
      for (const type of [
        "menu_items",
        "menu_item_variant_overrides",
        "menus",
        "sections",
        "section_members",
      ]) {
        const before = fetchImpl.mock.calls.length;
        api.liveData.invalidate([{ type, id: "included-menu-record" }]);
        await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(before + 1));
      }
    } finally {
      observed.unsubscribe();
    }
  },
);

it.each(["getMenuStatus", "getMenuStatuses", "getMenuPreview"] as const)(
  "refreshes %s when a category changes, since a category's colour is part of each offer's",
  async (name) => {
    const fetchImpl = vi.fn(async () => new Response("[]"));
    const api = new DashboardApi("", fetchImpl);
    const args: [] | [string] = name === "getMenuStatuses" ? [] : ["lunch"];
    const observed = api.liveData.observe(dashboardQuery(api, name, args), () => {});
    try {
      await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
      for (const type of ["categories"]) {
        const before = fetchImpl.mock.calls.length;
        api.liveData.invalidate([{ type, id: "soft-drinks" }]);
        await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(before + 1));
      }
    } finally {
      observed.unsubscribe();
    }
  },
);

it.each(["getMenuStatus", "getMenuStatuses", "getMenuPreview"] as const)(
  "refreshes %s when the menu settings change, since the venue default colour ends each offer's colour walk",
  async (name) => {
    const fetchImpl = vi.fn(async () => new Response("[]"));
    const api = new DashboardApi("", fetchImpl);
    const args: [] | [string] = name === "getMenuStatuses" ? [] : ["lunch"];
    const observed = api.liveData.observe(dashboardQuery(api, name, args), () => {});
    try {
      await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
      const before = fetchImpl.mock.calls.length;
      api.liveData.invalidate([{ type: "settings.menu" }]);
      await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(before + 1));
    } finally {
      observed.unsubscribe();
    }
  },
);

it("leaves the category report at time of sale alone when the menu is edited", async () => {
  const fetchImpl = vi.fn(async () => new Response("{}"));
  const api = new DashboardApi("", fetchImpl);
  const query = dashboardQuery(api, "getCategorySales", [
    "2026-09-01",
    "2026-09-11",
    "at_time_of_sale",
    false,
  ]);
  const observed = api.liveData.observe(query, () => {});
  try {
    await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
    for (const type of ["products", "categories"]) {
      api.liveData.invalidate([{ type, id: "edited" }]);
      await new Promise((settle) => setTimeout(settle, 0));
      expect(observed.snapshot.loading).toBe(false);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    api.liveData.invalidate([{ type: "sales", id: "sold" }]);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
  } finally {
    observed.unsubscribe();
  }
});

it.each(["settings.business_day", "settings.venue", "taxpayer", "day_cutover_changes"])(
  "refreshes venue details passively after %s changes, retaining active PATCH activity",
  async (type) => {
    const model = venueDetailsFixture();
    const changed = venueDetailsFixture({ name: "Changed elsewhere" });
    let reads = 0;
    const fetchImpl = vi.fn(async (_path: string, init: RequestInit) => {
      if (init.method === "PATCH") return new Response(JSON.stringify({ changed: false, model }));
      reads++;
      return new Response(JSON.stringify(reads === 1 ? model : changed));
    });
    const active = vi.fn();
    const api = new DashboardApi("", fetchImpl, undefined, active);
    const query = dashboardQuery(api, "getVenueDetails", []);
    expect(query.dependencies).toEqual([
      { type: "settings.business_day" },
      { type: "settings.venue" },
      { type: "taxpayer" },
      { type: "day_cutover_changes" },
    ]);
    const observed = api.liveData.observe(query, () => {});
    try {
      await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
      expect(observed.snapshot.value).toEqual(model);
      api.liveData.invalidate([{ type, id: "another-client" }]);
      await vi.waitFor(() => expect(observed.snapshot.value).toEqual(changed));
      expect(fetchImpl.mock.calls.map(([path, init]) => [path, init.method])).toEqual([
        ["/management-api/venue-details", "GET"],
        ["/management-api/venue-details", "GET"],
      ]);
      expect(new Headers(fetchImpl.mock.calls[0]![1].headers).has("x-waitron-live")).toBe(false);
      expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
      expect(active).toHaveBeenCalledTimes(1);
      expect(
        await api.background.patchVenueDetails({
          changes: {},
          expected: venueDetailsFixture().details,
        }),
      ).toEqual({ changed: false, model });
      expect(new Headers(fetchImpl.mock.calls[2]![1].headers).has("x-waitron-live")).toBe(false);
      expect(active).toHaveBeenCalledTimes(1);
      expect(await api.patchVenueDetails({ changes: {}, expected: model.details })).toEqual({
        changed: false,
        model,
      });
      expect(new Headers(fetchImpl.mock.calls[3]![1].headers).has("x-waitron-live")).toBe(false);
      expect(active).toHaveBeenCalledTimes(2);
    } finally {
      observed.unsubscribe();
    }
  },
);

it("reads a shared menu snapshot through one encoded GET, preserving independent refusals", async () => {
  const paths: string[] = [];
  const headers: Headers[] = [];
  const response = {
    structure: { status: 200, body: { rootSectionId: "root" } },
    home: { status: 200, body: { order: "menu_first" } },
    status: {
      status: 409,
      body: { error: { code: "menu.reset_required", params: { menuId: "menu&one" } } },
    },
  };
  const api = new DashboardApi("", async (path, init) => {
    paths.push(path);
    headers.push(new Headers(init.headers));
    return Response.json(response);
  });
  const query = dashboardQuery(api, "getMenuRead", ["menu&one", ["structure", "home", "status"]]);
  expect(await query.read()).toEqual(response);
  expect(paths).toEqual([
    "/management-api/menus/menu%26one/read?part=structure&part=home&part=status",
  ]);
  expect(headers[0]!.has("x-waitron-live")).toBe(false);
  expect(await query.read()).toEqual(response);
  expect(headers[1]!.get("x-waitron-live")).toBe("1");
});

it("refreshes the shared menu snapshot for product and publication changes", async () => {
  let order: HomeOrder = "home_first";
  const reads: string[] = [];
  const api = new DashboardApi("", async (path) => {
    reads.push(path);
    return Response.json({ home: { status: 200, body: { order } } });
  });
  const observed = api.liveData.observe(
    dashboardQuery(api, "getMenuRead", ["menu-1", ["home", "preview"]]),
    () => {},
  );
  try {
    await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
    order = "menu_first";
    api.liveData.invalidate([{ type: "products", id: "changed-product" }]);
    await vi.waitFor(() =>
      expect(observed.snapshot.value).toEqual({
        home: { status: 200, body: { order: "menu_first" } },
      }),
    );
    order = "home_first";
    api.liveData.invalidate([{ type: "menu_releases" }]);
    await vi.waitFor(() =>
      expect(observed.snapshot.value).toEqual({
        home: { status: 200, body: { order: "home_first" } },
      }),
    );
    expect(reads).toHaveLength(3);
  } finally {
    observed.unsubscribe();
  }
});

it("does not subscribe a Structure-only shared read to unrelated publication tables", () => {
  const api = new DashboardApi("", async () => Response.json({}));
  const query = dashboardQuery(api, "getMenuRead", ["menu-1", ["structure"]]);
  expect(query.dependencies).toEqual([
    { type: "sections" },
    { type: "section_members" },
    { type: "menus" },
  ]);
});

it("subscribes menu defaults to their stored settings, the rows that decide takeaway VAT and the saved time zone that dates the dine-in rate", async () => {
  const api = new DashboardApi("", async () => new Response('{"takeawayVat":true}'));
  const query = dashboardQuery(api, "getMenuSettings", []);
  expect(query.dependencies).toEqual([
    { type: "settings.menu" },
    { type: "settings.venue" },
    { type: "taxpayer" },
    { type: "settings.business_day" },
  ]);
  expect(await query.read()).toEqual({ takeawayVat: true });
});

// The dine-in rate is the one in force on the venue's date, and no table change announces a new
// date, so only the timer can bring a dated rate in.
it("reads the menu settings' dine-in rate again on its passive minute timer while connected", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  let reads = 0;
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(async () => {
    reads++;
    return new Response(JSON.stringify({ dineInVatRate: reads === 1 ? "10.00" : "21.00" }));
  });
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  api.liveData.setConnected(true);
  // `vi.waitFor` moves faked timers itself, so the reads are awaited through the observer.
  let firstReady!: () => void;
  const ready = new Promise<void>((resolve) => {
    firstReady = resolve;
  });
  let refreshReady!: () => void;
  const refreshed = new Promise<void>((resolve) => {
    refreshReady = resolve;
  });
  const observed = api.liveData.observe(dashboardQuery(api, "getMenuSettings", []), () => {
    if (observed.snapshot.value?.dineInVatRate === "10.00") firstReady();
    if (observed.snapshot.value?.dineInVatRate === "21.00") refreshReady();
  });
  try {
    await ready;
    await vi.advanceTimersByTimeAsync(59_999);
    expect(reads).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toBe(2);
    await refreshed;
    expect(new Headers(fetchImpl.mock.calls[0]![1].headers).has("x-waitron-live")).toBe(false);
    expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
    expect(active).toHaveBeenCalledOnce();
  } finally {
    observed.unsubscribe();
    vi.useRealTimers();
  }
});

it("reads the menu settings' dine-in rate again when the saved time zone changes", async () => {
  let reads = 0;
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(async () => {
    reads++;
    return new Response(JSON.stringify({ dineInVatRate: reads === 1 ? "10.00" : "7.50" }));
  });
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  api.liveData.setConnected(true);
  const observed = api.liveData.observe(dashboardQuery(api, "getMenuSettings", []), () => {});
  try {
    await vi.waitFor(() => expect(observed.snapshot.value?.dineInVatRate).toBe("10.00"));
    api.liveData.invalidate([{ type: "settings.business_day" }]);
    await vi.waitFor(() => expect(observed.snapshot.value?.dineInVatRate).toBe("7.50"));
    expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
    expect(active).toHaveBeenCalledOnce();
  } finally {
    observed.unsubscribe();
  }
});

it("subscribes the venue defaults to the clock document, venue document, menu settings and the taxpayer row that decides takeaway VAT", () => {
  const api = new DashboardApi("", async () => new Response("{}"));
  expect(dashboardQuery(api, "getVenueDefaults", []).dependencies).toEqual([
    { type: "settings.business_day" },
    { type: "settings.venue" },
    { type: "settings.menu" },
    { type: "taxpayer" },
  ]);
});

// Of the live queries, only the products route's answer carries a takeaway rate (`listProducts`,
// packages/menu/src/operations.ts).
it.each([
  ["listProducts", true],
  ["listLibraryProducts", true],
  ["getMenuHome", false],
  ["getMenuStatus", false],
  ["getMenuPreview", false],
  ["getSalesOverview", false],
  ["getSalesPeriod", false],
  ["getCategorySales", false],
  ["getFolderRouting", false],
  ["getCourseDeleteImpact", false],
  ["getContentTranslationGaps", false],
] as const)("%s subscribes to takeaway rates: %s", (name, rated) => {
  expect(QUERY_DEPENDENCIES[name]).toContain("products");
  expect(
    (QUERY_DEPENDENCIES[name] as readonly string[]).includes("product_takeaway_vat_rates"),
  ).toBe(rated);
});

it("subscribes to takeaway rates only from the products route's reads", () => {
  expect(
    Object.entries(QUERY_DEPENDENCIES)
      .filter(([, types]) => (types as readonly string[]).includes("product_takeaway_vat_rates"))
      .map(([name]) => name),
  ).toEqual(["listLibraryProducts", "listProducts"]);
});

it("subscribes the venue's privacy contact to its venue settings document alone", () => {
  const api = new DashboardApi("", async () => new Response("{}"));
  expect(dashboardQuery(api, "getVenuePrivacy", []).dependencies).toEqual([
    { type: "settings.venue" },
  ]);
});

it.each([
  "settings.venue",
  "products",
  "option_lists",
  "option_labels",
  "extra_lists",
  "sections",
  "section_members",
  "menus",
  "units",
])("refreshes translation targets passively when %s changes", async (type) => {
  const calls: RequestInit[] = [];
  const api = new DashboardApi("", async (_path, init) => {
    calls.push(init);
    return new Response(
      JSON.stringify({
        configuration: "translation-config",
        config: { defaultLanguage: "es", languages: ["es", "en"] },
        required: [],
        rows: [],
        next: null,
        total: 0,
      }),
    );
  });
  const observed = api.liveData.observe(
    dashboardQuery(api, "getContentTranslationTargets", [translationQuery]),
    () => {},
  );
  try {
    await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
    api.liveData.invalidate([{ type, id: "changed-elsewhere" }]);
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(new Headers(calls[1]!.headers).get("x-waitron-live")).toBe("1");
  } finally {
    observed.unsubscribe();
  }
});

it.each(["getFolderRouting"] as const)(
  "%s ignores retired station sources and applies current station changes",
  async (name) => {
    let station = "bar";
    const value = () => ({
      stationTimes: [],
      todayEnds: null,
      clockReadable: true,
      zones: [],
      categories: [],
      products: [],
      cells: [],
      defaultStationId: station,
      stations: [{ id: station, name: station, active: true }],
      canMakeDefault: true,
    });
    const fetchImpl = vi.fn(async () => Response.json(value()));
    const api = new DashboardApi("", fetchImpl);
    const observed = api.liveData.observe(dashboardQuery(api, name, []), () => {});
    try {
      await vi.waitFor(() => expect(observed.snapshot.value).toEqual(value()));
      station = "kitchen";
      for (const type of [
        "hours_week_cells",
        "hours_week_periods",
        "special_date_hours",
        "special_date_hours_periods",
        "station_fallbacks",
      ]) {
        api.liveData.invalidate([{ type }]);
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        expect(fetchImpl).toHaveBeenCalledTimes(1);
      }
      api.liveData.invalidate([{ type: "kitchen_stations" }]);
      await vi.waitFor(() => expect(observed.snapshot.value).toEqual(value()));
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    } finally {
      observed.unsubscribe();
    }
  },
);

it("scopes department receipt subscriptions by department and refreshes passively", async () => {
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () =>
      new Response(
        JSON.stringify({
          receipt: {},
          venueDefaults: {},
          languages: ["es-ES"],
          warningLanguages: [],
          venueAddress: [],
        }),
      ),
  );
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  // The runtime boundary also makes a missing registry entry fail on its undefined dependencies.
  const query = dashboardQuery(api, "getDepartmentReceipt", ["bar"]);
  expect(query.dependencies).toEqual([
    { type: "departments" },
    { type: "settings.business_day" },
    { type: "settings.venue" },
    { type: "printers" },
    { type: "settings.venue_printers" },
    { type: "settings.department_printers" },
  ]);
  const other = dashboardQuery(api, "getDepartmentReceipt", ["cafe"]);
  expect(other.key).not.toBe(query.key);
  await query.read();
  await query.read();
  expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
    "/management-api/venue-service/departments/bar/receipt",
    "/management-api/venue-service/departments/bar/receipt",
  ]);
  expect(active).toHaveBeenCalledOnce();
});

it("department receipt, policy, content and address refresh through the department route passively", async () => {
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () =>
      new Response(
        JSON.stringify({
          receipt: {},
          policy: { printTradingName: true },
          operationDescriptionRequired: false,
          receiptLanguage: "es-ES",
          languages: ["es-ES"],
          warningLanguages: [],
          venueAddress: [],
        }),
      ),
  );
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  const observed = api.liveData.observe(
    dashboardQuery(api, "getDepartmentReceipt", ["dept"]),
    () => {},
  );
  try {
    await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
    for (const [index, type] of [
      "settings.venue",
      "settings.business_day",
      "departments",
    ].entries()) {
      api.liveData.invalidate([{ type }]);
      await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(index + 2));
      expect(fetchImpl.mock.calls[index + 1]![0]).toBe(
        "/management-api/venue-service/departments/dept/receipt",
      );
      expect(new Headers(fetchImpl.mock.calls[index + 1]![1].headers).get("x-waitron-live")).toBe(
        "1",
      );
    }
    expect(active).toHaveBeenCalledOnce();
  } finally {
    observed.unsubscribe();
  }
});

it.each(["Course", "Station"] as const)(
  "kitchen delete %s reads impact passively and deletes actively without a body",
  async (kind) => {
    const impact = { target: { id: "a/b", name: "Kitchen" }, refusals: [], ends: [], removes: [] };
    const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify(impact), { status: 200 }),
    );
    const active = vi.fn();
    const api = new DashboardApi("", fetchImpl, undefined, active);
    const query = dashboardQuery(
      api,
      kind === "Course" ? "getCourseDeleteImpact" : "getStationDeleteImpact",
      ["a/b"],
    );
    expect(await query.read()).toEqual(impact);
    expect(await query.read()).toEqual(impact);
    const path = `/management-api/${kind === "Course" ? "courses" : "stations"}/a%2Fb`;
    expect(fetchImpl.mock.calls[1]![0]).toBe(`${path}/delete-impact`);
    expect(fetchImpl.mock.calls[1]![1].method).toBe("GET");
    expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
    expect(active).toHaveBeenCalledOnce();
    expect(await (kind === "Course" ? api.deleteCourse("a/b") : api.deleteStation("a/b"))).toEqual(
      impact,
    );
    expect(fetchImpl.mock.calls[2]![0]).toBe(path);
    expect(fetchImpl.mock.calls[2]![1].method).toBe("DELETE");
    expect(fetchImpl.mock.calls[2]![1].body).toBeUndefined();
    expect(new Headers(fetchImpl.mock.calls[2]![1].headers).has("x-waitron-live")).toBe(false);
    expect(active).toHaveBeenCalledTimes(2);
    await (kind === "Course"
      ? api.background.deleteCourse("a/b")
      : api.background.deleteStation("a/b"));
    expect(new Headers(fetchImpl.mock.calls[3]![1].headers).has("x-waitron-live")).toBe(false);
    expect(fetchImpl.mock.calls[3]![1].body).toBeUndefined();
  },
);

const stationDeleteReads = [
  "ticket_items",
  "working_order_lines",
  "working_orders",
  "dining_tables",
  "dining_tables.today",
  "party_tables",
  "parties",
  "order_drafts",
  "order_draft_lines",
  "kitchen_stations",
  "printers",
  "devices",
  "device_profiles",
  "routing_cells",
  "routing_cell_periods",
  "floor_zones",
  "table_merges",
] as const;
it("refreshes the unit count and delete impact when either source changes", () => {
  const api = new DashboardApi();
  for (const query of [
    dashboardQuery(api, "listUnitsWithProductCounts", []),
    dashboardQuery(api, "getUnitDeleteImpact", ["u1"]),
  ]) {
    expect(query.dependencies).toEqual([{ type: "units" }, { type: "products" }]);
  }
});

it("kitchen delete impact subscribes to every refusal, setting and naming source", () => {
  const api = new DashboardApi("", vi.fn());
  expect(dashboardQuery(api, "getStationDeleteImpact", ["station"]).dependencies).toEqual(
    stationDeleteReads.map((type) => ({ type })),
  );
  expect(dashboardQuery(api, "getCourseDeleteImpact", ["course"]).dependencies).toEqual([
    { type: "kitchen_courses" },
    { type: "products" },
  ]);
});
it("kitchen delete receives an arriving blocker and removed binding through passive rereads", async () => {
  const before = {
    target: { id: "grill", name: "Grill" },
    refusals: [],
    ends: [],
    removes: [{ key: "station_made_here", count: 1, targets: [{ id: "till", name: "Till" }] }],
  };
  const blocked = {
    ...before,
    refusals: [
      {
        code: "station.work_in_progress",
        params: { stationId: "grill", count: 1 },
        targets: [{ id: "order", name: "Table 8" }],
      },
    ],
  };
  const cleared = { ...blocked, removes: [] };
  let model: DeleteImpact = before;
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify(model), { status: 200 }),
  );
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  const observed = api.liveData.observe(
    dashboardQuery(api, "getStationDeleteImpact", ["grill"]),
    () => {},
  );
  try {
    await vi.waitFor(() => expect(observed.snapshot.value).toEqual(before));
    model = blocked;
    api.liveData.invalidate([{ type: "ticket_items", id: "new-ticket" }]);
    await vi.waitFor(() => expect(observed.snapshot.value).toEqual(blocked));
    model = cleared;
    api.liveData.invalidate([{ type: "devices", id: "till-1" }]);
    await vi.waitFor(() => expect(observed.snapshot.value).toEqual(cleared));
    expect(fetchImpl.mock.calls).toHaveLength(3);
    expect(
      fetchImpl.mock.calls
        .slice(1)
        .every(
          ([path, init]) =>
            path === "/management-api/stations/grill/delete-impact" &&
            new Headers(init.headers).get("x-waitron-live") === "1",
        ),
    ).toBe(true);
    expect(active).toHaveBeenCalledOnce();
  } finally {
    observed.unsubscribe();
  }
});

it.each(["Zone", "Department"] as const)(
  "hierarchy %s query refreshes every dependency passively and disposes its interests",
  async (kind) => {
    const reads = [
      "floor_zones",
      "floor_zones.today",
      "bookings",
      "dining_tables",
      "dining_tables.today",
      "floor_plans",
      "floor_plan_tables",
      "floor_reset_tables",
      "table_merges",
      "parties",
      "party_tables",
      "working_orders",
      "working_order_lines",
      "ticket_items",
      "departments",
      "device_profiles",
      "device_approved_profiles",
      "devices",
      "routing_cells",
      "routing_cell_periods",
      "menu_periods",
      "opening_hours",
      "department_transfer_destinations",
      "department_transfer_requests",
      "floor_plan_sets",
    ];
    let revision = 0;
    const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
      async () =>
        new Response(
          JSON.stringify({
            target: { id: "a/b", name: `Garden ${revision}` },
            refusals: [],
            ends: [],
            removes: [],
          }),
        ),
    );
    const active = vi.fn();
    const api = new DashboardApi("", fetchImpl, undefined, active);
    const query = dashboardQuery(
      api,
      kind === "Zone" ? "getZoneDeleteImpact" : "getDepartmentDeleteImpact",
      ["a/b"],
    );
    expect(query.dependencies).toEqual(reads.map((type) => ({ type })));
    const observed = api.liveData.observe(query, () => {});
    try {
      await vi.waitFor(() => expect(observed.snapshot.value?.target.name).toBe("Garden 0"));
      for (const type of reads) {
        revision++;
        api.liveData.invalidate([{ type, id: "changed" }]);
        await vi.waitFor(() =>
          expect(observed.snapshot.value?.target.name).toBe(`Garden ${revision}`),
        );
      }
      expect(active).toHaveBeenCalledOnce();
      expect(
        fetchImpl.mock.calls
          .slice(1)
          .every(
            ([, init]) => new Headers((init as RequestInit).headers).get("x-waitron-live") === "1",
          ),
      ).toBe(true);
    } finally {
      observed.unsubscribe();
    }
    expect(api.liveData.interests).toEqual([]);
  },
);

for (const type of ["settings.business_day", "day_cutover_changes"]) {
  it(`an order detail is refreshed passively when ${type} changes its today's-order visibility`, async () => {
    let reads = 0;
    const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify({ id: "order", snapshot: ++reads }), { status: 200 }),
    );
    const active = vi.fn();
    const api = new DashboardApi("", fetchImpl, undefined, active);
    const observed = api.liveData.observe(dashboardQuery(api, "getOrder", ["order"]), () => {});
    try {
      await expect.poll(() => observed.snapshot.value).toEqual({ id: "order", snapshot: 1 });
      api.liveData.invalidate([{ type }]);
      await expect.poll(() => observed.snapshot.value).toEqual({ id: "order", snapshot: 2 });
      expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
      expect(active).toHaveBeenCalledOnce();
    } finally {
      observed.unsubscribe();
    }
  });
}

it("re-reads the venue theme on a theme change or an image library edit", () => {
  expect(QUERY_DEPENDENCIES.getVenueTheme).toEqual(["custom_themes", "media_images"]);
});

it("refreshes the theme list on a theme change, passively after the first read", async () => {
  expect(QUERY_DEPENDENCIES.listThemes).toEqual(["custom_themes"]);
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify({ themes: [], inUse: null }), { status: 200 }),
  );
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  const query = dashboardQuery(api, "listThemes", []);
  await query.read();
  expect(new Headers(fetchImpl.mock.calls[0]![1].headers).has("x-waitron-live")).toBe(false);
  await query.read();
  expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
  expect(active).toHaveBeenCalledOnce();
});

it("refreshes the full-disk stop every thirty seconds and when incidents change, passively after the first read", async () => {
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify({ stopped: false, deleted: null }), { status: 200 }),
  );
  const api = new DashboardApi("", fetchImpl);
  const query = dashboardQuery(api, "getDiskStop", []);
  expect(query.dependencies).toEqual([{ type: "incidents" }]);
  expect(query.refreshMs).toBe(30_000);
  await query.read();
  await query.read();
  expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
    "/management-api/disk-stop",
    "/management-api/disk-stop",
  ]);
  expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
});

it("refreshes the box's health every fifteen seconds, from no table, passively after the first read", async () => {
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response("{}", { status: 200 }),
  );
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  const query = dashboardQuery(api, "getBoxHealth", []);
  expect(query.dependencies).toEqual([]);
  expect(query.refreshMs).toBe(15_000);
  await query.read();
  await query.read();
  expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
    "/api/box/health",
    "/api/box/health",
  ]);
  expect(new Headers(fetchImpl.mock.calls[0]![1].headers).has("x-waitron-live")).toBe(false);
  expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
  expect(active).toHaveBeenCalledOnce();
});

it("refreshes the live menu read only when a publication, version, product or the venue's zone changes", async () => {
  expect([...QUERY_DEPENDENCIES.getLiveMenu].sort()).toEqual([
    "menu_releases",
    "menu_versions",
    "products",
    "settings.business_day",
    "settings.venue",
  ]);
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response("null"),
  );
  const api = new DashboardApi("", fetchImpl);
  const observed = api.liveData.observe(dashboardQuery(api, "getLiveMenu", ["lunch"]), () => {});
  try {
    await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
    expect(fetchImpl.mock.calls[0]![0]).toBe("/management-api/menus/lunch/live");
    const before = fetchImpl.mock.calls.length;
    api.liveData.invalidate([{ type: "menu_versions", id: "v4" }]);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(before + 1));
  } finally {
    observed.unsubscribe();
  }
});

it("refreshes print queue visibility after fifteen seconds without table changes and keeps it passive", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  let reads = 0;
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(async () => {
    reads++;
    return new Response(
      JSON.stringify({
        jobs: [
          {
            id: "job",
            printerId: "printer",
            printerName: "USB",
            status: "queued",
            attempts: 0,
            lastError: null,
            createdAt: "2026-11-08T12:00:00.000Z",
            deliveredAt: null,
            canResend: false,
            ...(reads === 1 ? {} : { waitReason: "printer.not_visible" }),
          },
        ],
        moveOffers: [],
      }),
    );
  });
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  let firstReady!: () => void;
  const ready = new Promise<void>((resolve) => {
    firstReady = resolve;
  });
  let refreshReady!: () => void;
  const refreshed = new Promise<void>((resolve) => {
    refreshReady = resolve;
  });
  const observed = api.liveData.observe(dashboardQuery(api, "listRecentJobs", []), () => {
    if (observed.snapshot.status === "ready") firstReady();
    if (observed.snapshot.value?.[0]?.waitReason === "printer.not_visible") refreshReady();
  });
  try {
    await ready;
    expect(observed.snapshot.value?.[0]?.waitReason).toBeUndefined();
    await vi.advanceTimersByTimeAsync(14_999);
    expect(reads).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toBe(2);
    await refreshed;
    expect(observed.snapshot.value?.[0]?.waitReason).toBe("printer.not_visible");
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      "/management-api/print-jobs?moveOffers=1",
      "/management-api/print-jobs?moveOffers=1",
    ]);
    expect(new Headers(fetchImpl.mock.calls[0]![1].headers).has("x-waitron-live")).toBe(false);
    expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
    expect(active).toHaveBeenCalledOnce();
  } finally {
    observed.unsubscribe();
    vi.useRealTimers();
  }
});

it("refreshes device join claims passively when pairing changes", async () => {
  let pairingBy: string | null = "Alex";
  const request = {
    id: "request-1",
    kind: "device",
    label: "Bar till",
    createdAt: "2026-11-11T12:00:00Z",
    returning: null,
  };
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () =>
      new Response(
        JSON.stringify([
          { ...request, pairingBy: pairingBy === null ? null : { name: pairingBy, mine: false } },
        ]),
      ),
  );
  const api = new DashboardApi("", fetchImpl);
  const observed = api.liveData.observe(dashboardQuery(api, "joinRequests", ["device"]), () => {});
  try {
    await vi.waitFor(() =>
      expect(observed.snapshot.value?.[0]?.pairingBy).toEqual({ name: "Alex", mine: false }),
    );
    pairingBy = "Sam";
    api.liveData.invalidate([{ type: "pairing" }]);
    await vi.waitFor(() =>
      expect(observed.snapshot.value?.[0]?.pairingBy).toEqual({ name: "Sam", mine: false }),
    );
    expect(new Headers(fetchImpl.mock.calls[1]![1]?.headers).get("x-waitron-live")).toBe("1");
    pairingBy = null;
    api.liveData.invalidate([{ type: "pairing" }]);
    await vi.waitFor(() => expect(observed.snapshot.value?.[0]?.pairingBy).toBeNull());
  } finally {
    observed.unsubscribe();
  }
});

it("subscribes the sales overview to the clock document once", () => {
  const query = dashboardQuery(new DashboardApi("", vi.fn()), "getSalesOverview", []);
  expect(query.dependencies.filter(({ type }) => type === "settings.business_day")).toEqual([
    { type: "settings.business_day" },
  ]);
});

it("refreshes the host network every minute even while connected, passively after the first read", async () => {
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response("{}"),
  );
  const active = vi.fn();
  const query = dashboardQuery(
    new DashboardApi("", fetchImpl, undefined, active),
    "getBoxNetwork",
    [],
  );
  expect(query.dependencies).toEqual([]);
  expect(query.refreshMs).toBe(60_000);
  expect(query.quietWhileConnected).toBe(false);
  await query.read();
  await query.read();
  expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
    "/api/box/network",
    "/api/box/network",
  ]);
  expect(new Headers(fetchImpl.mock.calls[0]![1].headers).has("x-waitron-live")).toBe(false);
  expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
  expect(active).toHaveBeenCalledOnce();
});

it("refreshes Users pages passively and watches all inputs to their displayed sort keys", async () => {
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () =>
      new Response(JSON.stringify({ rows: [], page: 0, pageSize: 50, total: 0, anyPeople: true }), {
        status: 200,
      }),
  );
  const api = new DashboardApi("", fetchImpl);
  const query = dashboardQuery(api, "listStaffPage", [
    {
      page: 0,
      search: "",
      roleIds: [],
      status: "current",
      sortKey: "role",
      sortDirection: "ascending",
      locale: "en-GB",
    },
  ]);
  expect(query.dependencies).toEqual([
    { type: "persons" },
    { type: "person_roles" },
    { type: "roles" },
    { type: "staff_roles" },
    { type: "person_staff_roles" },
  ]);
  expect(query.quietWhileConnected).toBe(true);
  await query.read();
  await query.read();
  expect(new Headers(fetchImpl.mock.calls[0]![1]?.headers).has("x-waitron-live")).toBe(false);
  expect(new Headers(fetchImpl.mock.calls[1]![1]?.headers).get("x-waitron-live")).toBe("1");
});

it("refreshes returned invoice pages passively every minute and watches their venue inputs", async () => {
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () =>
      new Response(
        JSON.stringify({ rows: [], page: 0, pageSize: 50, total: 0, timeZone: "Europe/Madrid" }),
      ),
  );
  const active = vi.fn();
  const query = dashboardQuery(
    new DashboardApi("", fetchImpl, undefined, active),
    "listReturnedInvoices",
    [{ search: "", page: 0, sortKey: "", sortDirection: "descending" }],
  );
  expect(query.dependencies).toEqual(
    ["nodes", "settings.venue", "settings.business_day", "day_cutover_changes"].map((type) => ({
      type,
    })),
  );
  expect(query.refreshMs).toBe(60_000);
  expect(query.quietWhileConnected).toBe(false);
  await query.read();
  expect(new Headers(fetchImpl.mock.calls[0]![1]?.headers).get("x-waitron-live")).toBe("1");
  expect(active).not.toHaveBeenCalled();
});

it.each([
  "kitchen_courses",
  "set_menu_lines",
  "set_menu_line_courses",
  "set_menu_variant_exclusions",
])("refreshes the full menu's Preview after a %s change", async (type) => {
  const fetchImpl = vi.fn(async () => new Response("{}"));
  const api = new DashboardApi("", fetchImpl);
  const observed = api.liveData.observe(dashboardQuery(api, "getMenuPreview", ["full"]), () => {});
  try {
    await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
    api.liveData.invalidate([{ type, id: "set-menu-record" }]);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
  } finally {
    observed.unsubscribe();
  }
});

it("reads the venue's printers again when that setting or a department's changes", () => {
  const query = dashboardQuery(new DashboardApi(), "getVenuePrinters", []);
  expect(query.dependencies).toEqual([
    { type: "settings.venue_printers" },
    { type: "settings.department_printers" },
    { type: "departments" },
  ]);
});

it("refreshes both Sales reports when an outstanding balance or tip share changes", () => {
  const api = new DashboardApi();
  for (const query of [
    dashboardQuery(api, "getDailyClose", ["2026-11-22"]),
    dashboardQuery(api, "getSalesPeriod", ["2026-11-22", "2026-11-23"]),
  ]) {
    for (const type of [
      "time_entries",
      "attendance_questions",
      "attendance_answers",
      "tip_rules",
      "tip_members",
      "departments",
      "settings.workforce",
      "bill_payments",
      "refunds",
      "working_orders",
      "working_order_lines",
      "bill_kept_tips",
      "bill_reopenings",
    ]) {
      expect(query.dependencies).toContainEqual({ type });
    }
  }
});

it("refreshes access role holders when a person is renamed", () => {
  expect(QUERY_DEPENDENCIES.listAccessRoles).toContain("persons");
});

it.each(["listPendingSwaps", "listPendingAbsences"] as const)(
  "refreshes names in %s when someone is renamed",
  (name) => {
    expect(dashboardQuery(new DashboardApi(), name, []).dependencies).toContainEqual({
      type: "persons",
    });
  },
);

it("reads the approval total passively after decisions and rota changes and repeats for expiry", async () => {
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify({ count: 11 })),
  );
  expect(QUERY_DEPENDENCIES).toHaveProperty("getApprovalCount");
  const query = dashboardQuery(new DashboardApi("", fetchImpl).background, "getApprovalCount", []);
  expect(query.refreshMs).toBe(300_000);
  expect(query.quietWhileConnected).toBe(false);
  for (const type of [
    "time_entries",
    "attendance_questions",
    "attendance_answers",
    "shift_swaps",
    "absences",
    "shifts",
    "roster_versions",
  ]) {
    expect(query.dependencies).toContainEqual({ type });
  }
  expect(await query.read()).toEqual({ count: 11 });
  expect(fetchImpl).toHaveBeenCalledWith(
    "/management-api/approvals/count",
    expect.objectContaining({ method: "GET" }),
  );
  expect(new Headers(fetchImpl.mock.calls[0]![1].headers).get("x-waitron-live")).toBe("1");
});

it("refreshes listPendingAbsences balances after corrections, clock-ins and payroll changes", () => {
  expect(QUERY_DEPENDENCIES.listPendingAbsences).toEqual(
    expect.arrayContaining([
      "balance_corrections",
      "before_waitron",
      "time_entries",
      "payroll_additions",
      "payroll_months",
      "time_off_choices",
      "pay_period_closures",
    ]),
  );
});
