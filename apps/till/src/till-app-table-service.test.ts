import { sheetRefusal } from "./widgets/test-helpers.js";
import { es } from "./i18n/strings.js";
import { appRefusal } from "../test/order-refusal.js";
import { openTestTable, waitForTableExit } from "../test/open-test-table.js";
import { userEvent } from "vitest/browser";
import type { TillCancelSheet } from "./widgets/cancel-sheet.js";
import {
  balanceOf,
  cash,
  handBackGuestBill,
  takenOf,
  dialog as payingDialog,
  type as typePay,
  press as pressPay,
  openDialog as openPay,
} from "../test/bill-pay-app.js";
import { answeredPartyAllergy } from "../test/answered-party-allergy.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import {
  floorPartyBills,
  adjustmentStubs,
  cancelThroughSheet,
  cancellationStubs,
  cleanupWidgets,
  draftServer,
  mountWidget,
  servedMenus,
  type DraftServer,
} from "./widgets/test-helpers.js";
import { productUnit } from "./widgets/product-name.js";
import { TillApp } from "./till-app.js";
import { DRAFT_SAVE_DELAY_MS } from "./state/draft-sync.js";
import { sentFallbackFor } from "./screens/till-table-order-screen.sent.test-helpers.js";
import { currentLocale, fill, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { formatMoney } from "@waitron/shared";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillFloorScreen } from "./screens/till-floor-screen.js";
import type { TillModifierPicker } from "./widgets/modifier-picker.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";
import { row } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import type { WtDialog, WtFormActions, WtStepSheet, WtTextarea } from "@waitron/ui";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { FormFactor, CapabilityFlag } from "./layout.js";
import type { MadeHereItem, TillApi } from "./api/client.js";
import type { FloorZone, PartyBill, TableState } from "./api/floor-api.js";
import type { TillSaleResult } from "./api/payments-api.js";
import type { Station, TabLine } from "./api/kitchen-api.js";
import type { TillMenu, TillProduct, ZoneOffers } from "./api/menu-api.js";
import { billChoiceText } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { openSentDetails } from "../test/open-sent-row.js";

const coffee: TillProduct = {
  id: "cafe",
  name: "Coffee",
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
  menuId: "cat-default",
  menuName: "Menu",
};

const floorZone: FloorZone = {
  id: "z1",
  name: "Dining room",
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
};

const openTable: TableState = {
  id: "t2",
  label: "2",
  shortName: "2",
  zoneId: "z1",
  state: "open-tab",
  condition: "free",
  hasOpenTab: true,
  tabLineCount: 2,
  tabTotal: "12.00",
  pendingDeliveries: 0,
  pendingToServe: 1,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  signals: [],
  party: {
    kitchenNote: { scope: { partyId: "v-2" }, note: null, revision: 0, ownerRevision: 3 },
    id: "v-2",
    revision: 3,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: "2",
    openingBillId: "wo-7",
    outstanding: "12.00",
    billCount: 1,
    tableIds: ["t2"],
    unsentDrafts: [],
    reminder: null,
  },
};

const seatedFloor = () => ({ getTablesState: vi.fn().mockResolvedValue([openTable]) });

const tabLine: TabLine = {
  customerName: "Customer name",
  changesAfterSending: "held-or-waiting",
  stationId: null,
  movable: false,
  id: "line-1",
  groupId: null,
  lineNo: 1,
  productId: "cafe",
  quantity: "2.000",
  unitPriceGross: "1.50",
  servedAt: null,
  courseId: null,
  sentAt: "2026-08-17T09:59:00.000Z",
  firedAt: "2026-08-17T09:59:00.000Z",
  state: "queued",
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
};

const saleResult: TillSaleResult = {
  receiptTrim: {},
  venueAddress: [],
  receiptSettings: { printAddress: false },
  orderLabel: null,
  orderNumber: 1,
  invoiceNumber: "F-0001",
  issuedAt: "2026-08-05T10:00:00.000Z",
  total: "3.00",
  vatBreakdown: [{ rate: "21", base: "2.48", tax: "0.52" }],
  lines: [{ descriptions: { "es-ES": "Coffee" }, quantity: "2", gross: "3.00" }],
  tender: { method: "cash", change: "2.00" },
  qr: "https://example.test/vf?nif=B1&num=F-0001&fecha=05-08-2026&total=3.00",
};

const tillFormFactor: FormFactor = "till";

const phoneFormFactor: FormFactor = "phone-portrait";

const till = {
  locale: "es-ES",
  invoiceLocale: "es-ES",
  venueName: "Bar Pepe",
  nif: "B12345678",
  orderFlow: "prepay" as const,
  courses: [] as { id: string; name: string; displayOrder: number }[],
  cardProvider: "none" as const,
  tipsEnabled: false,
  tipRates: ["5", "10", "15"],
  formFactor: "pos",
  capabilities: ["print-receipt"] as CapabilityFlag[],
  inactivityTimeoutSeconds: null as number | null,
  nodeId: "n1",
  servers: [],
};

function zoneOffers(
  menu: { menus: TillMenu[]; products: TillProduct[] },
  defaultMenuId: string | null,
): ZoneOffers {
  const body: ZoneOffers = {
    service: {
      open: true,
      zoneOpen: true,
      periodName: null,
      periodOccurrenceKey: null,
      keepOpen: null,
      closedZoneName: null,
    },
    context: {
      dining: null,
      departmentName: "Restaurant",
      zoneId: floorZone.id,
      departmentId: "department-default",
      serviceMode: "prepay",
    },
    defaultMenuId,
    // No `versionId`: a line added from these offers asserts no version, so the wire bodies the
    // suites pin are the ones a till sends against the live version.
    menus: [],
    offers: menu.products.map((product, index): ZoneOffers["offers"][number] => ({
      id: product.menuItemId ?? `menu-item-${product.id}-${index}`,
      menuId: product.menuId ?? "menu-fixture",
      productId: product.productId ?? product.id,
      grossPrice: product.unitPrice,
      unitPrice: product.unitPrice,
      available: true,
      image: null,
      description: null,
      menuName: product.menuName ?? "Menu",
      placements: [[]],
      name: product.name,
      customerName: null,
      kitchenName: null,
      unit: productUnit(product),
      category: product.category ?? "Other",
      allergens: product.allergens,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      offeredModifiers: [],
      variants: [],
      courseId: null,
    })),
  };
  body.menus = servedMenus(menu.menus, body.offers) as ZoneOffers["menus"];
  return body;
}

const counterOffers = zoneOffers(
  { menus: [{ id: "cat-default", name: "Menu", isDefault: true }], products: [coffee] },
  "cat-default",
);

const diningMenus = [
  { id: "menu-lunch", name: "Lunch", isDefault: false },
  { id: "menu-dinner", name: "Dinner", isDefault: true },
];
const diningOffers = zoneOffers(
  {
    menus: diningMenus,
    products: [
      { ...coffee, id: "soup", name: "Soup", menuId: "menu-lunch" },
      { ...coffee, id: "lamb", name: "Lamb", menuId: "menu-dinner" },
    ],
  },
  "menu-dinner",
);

let api: TillApi;
function stubApi(overrides: Record<string, unknown> = {}): TillApi {
  return {
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"])),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: "Spanish" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "es-ES",
      loginDefault: "es-ES",
    }),
    getTill: vi.fn().mockResolvedValue(till),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
    }),
    getDeviceStationScreen: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    listStaff: vi.fn().mockResolvedValue([]),
    listDefaultZoneOffers: vi
      .fn()
      .mockResolvedValue({ ...counterOffers, context: { ...counterOffers.context, zoneId: "zc" } }),
    listZoneOffers: vi.fn().mockResolvedValue(diningOffers),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    getLayoutWarnings: vi.fn().mockResolvedValue([]),
    getTablesState: vi.fn().mockResolvedValue([openTable]),
    listZones: vi.fn().mockResolvedValue([floorZone]),
    seatTable: vi.fn().mockResolvedValue({ tabId: "wo-new", orderNumber: 12 }),
    getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
    getBillBalance: vi.fn(async (workingOrderId: string) => ({
      workingOrderId,
      status: "open",
      total: "3.00",
      received: "0.00",
      reserved: "0.00",
      outstanding: "3.00",
      tips: "0.00",
      payments: [],
    })),
    getPartyBills: floorPartyBills(),
    listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [], printProblems: [] }),
    fireGroup: vi.fn().mockResolvedValue({ revision: 4 }),
    fireCourse: vi.fn().mockResolvedValue(undefined),
    markServed: vi.fn().mockResolvedValue({ revision: 4 }),
    setLineCourse: vi.fn().mockResolvedValue(undefined),
    sendLines: vi.fn().mockResolvedValue(undefined),
    ...adjustmentStubs(),
    ...cancellationStubs("wo-7"),
    updateOrderLine: vi.fn().mockResolvedValue({ revision: 1, party: null }),
    moveGuests: vi.fn().mockResolvedValue({ partyId: "v-2", billIds: ["wo-7"] }),
    joinTables: vi.fn().mockResolvedValue({ partyId: "v-2", billIds: ["wo-7"] }),
    splitTable: vi.fn().mockResolvedValue({ partyId: "v-new", billIds: ["wo-new"] }),
    setPartyName: vi.fn().mockResolvedValue({ revision: 4, name: "Ana" }),
    setPartyGuestCount: vi.fn().mockResolvedValue({ revision: 4, guestCount: 4 }),
    mergeBills: vi.fn().mockResolvedValue(undefined),
    moveDishes: vi.fn().mockResolvedValue({ billId: "wo-check" }),
    recordSale: vi.fn().mockResolvedValue(saleResult),
    logout: vi.fn().mockResolvedValue(undefined),
    listDrafts: drafts.listDrafts,
    saveDraft: drafts.saveDraft,
    submitDraft: drafts.submitDraft,
    ...overrides,
  } as unknown as TillApi;
}

/** The server's side of the party's drafts, fresh for each test. */
let drafts: DraftServer;

async function ringCoffee(el: TillApp, screen: TillTableOrderScreen) {
  const store = screen.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!.store;
  store.addProduct(
    {
      id: "cafe",
      menuId: screen.selectedMenuId ?? "menu-dinner",
      menuItemId: "menu-item-cafe-0",
      name: "Coffee",
      pricingUnit: "each",
      unitPrice: "1.50",
      category: null,
      allergens: null,
    },
    "1",
  );
  await flush(el);
  return {
    lines: [{ menuItemId: "menu-item-cafe-0", quantity: "1" }],
    groups: [{ release: "fire", lineIndexes: [0] }],
    store,
    sent: store.lines,
  };
}

async function mountApp(overrides: Record<string, unknown> = {}) {
  const { smallScreen = false, ...apiOverrides } = overrides;
  api = stubApi(apiOverrides);
  const mounted = await mountWidget<TillApp>("till-app", {
    api,
    smallScreen: smallScreen === true,
  });
  Object.assign(api, answeredPartyAllergy(mounted.el));
  return mounted;
}

async function flush(el: TillApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

/** A table dish's open Move to station sheet: one sliding away is inert. */
function stationSheet(el: TillApp): WtStepSheet | null {
  return el.shadowRoot!.querySelector<WtStepSheet>(
    "wt-step-sheet[data-move-station-sheet]:not([inert])",
  );
}

/** Taps `stationId`'s row in `sheet`. */
async function chooseStation(sheet: Element, stationId: string): Promise<void> {
  await (sheet as WtStepSheet).updateComplete;
  await userEvent.click(sheet.querySelector<HTMLElement>(`[data-station="${stationId}"]`)!);
}

function emit(source: Element, type: string, detail?: unknown): void {
  if (
    (type === "change-line" || type === "set-line-course" || type === "send-lines") &&
    typeof detail === "object" &&
    detail !== null &&
    !Object.hasOwn(detail, "expectedEdit")
  )
    detail = { ...detail, expectedEdit: (source as TillTableOrderScreen).billEdit };
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const lock = (el: TillApp) => el.shadowRoot!.querySelector<TillLockScreen>("till-lock-screen")!;
const shell = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElement & { activeScreen?: string }>("till-shell")!;
const tabGrid = (el: TillApp) => el;
const floor = (el: TillApp) =>
  tabGrid(el)?.shadowRoot?.querySelector<TillFloorScreen>("till-floor-screen") ?? null;
/** A till opens table-order as a drill (app shadow root); a handheld mounts it as a tab card. */
const tableOrder = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
  tabGrid(el)?.shadowRoot?.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
  null;
const banner = (el: TillApp) => appRefusal(el);
const ticket = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-ticket-view, till-settlement-document-dialog");

async function logIn(el: TillApp): Promise<void> {
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Ana",
    permissions: ["payment.take"],
  });
  await flush(el);
}

async function openFromFloor(el: TillApp, table: TableState): Promise<void> {
  emit(floor(el)!, "open-table", { tableId: table.id, seated: table.hasOpenTab });
  await flush(el);
}

async function toTableOrder(el: TillApp): Promise<TillTableOrderScreen> {
  await logIn(el);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  await openFromFloor(el, openTable);
  return tableOrder(el)!;
}

beforeEach(() => {
  setLocale("es-ES");
  drafts = draftServer(() => ({ tabId: "wo-7", revision: 4, groups: [] }));
  for (const billId of ["wo-7", "wo-8", "wo-9", "wo-new", "order-a", "order-b"])
    drafts.bills.add(billId);
});
const initialUrl = location.href;
afterEach(() => {
  cleanupWidgets();
  localStorage.removeItem("waitron.makeNow.till-dev");
  history.replaceState(null, "", initialUrl);
});

describe("till-app table ordering: the table's menus", () => {
  it("shows Make now after a table Send reports a drink", async () => {
    let receive: ((items: MadeHereItem[]) => void) | undefined;
    const submitDraft = vi.fn(async (...args: Parameters<TillApi["submitDraft"]>) => {
      const result = await drafts.submitDraft(args[0], args[1], args[2]);
      receive!([
        {
          lineId: "table-lager",
          name: "Lager",
          quantity: "1.000",
          unitName: null,
          soldInEach: true,
          optionSnapshots: [],
          extras: [],
          note: null,
        },
      ]);
      return result;
    });
    const { el } = await mountApp({
      onMadeHere: vi.fn((listener) => {
        receive = (items) => listener(items, "till-dev");
      }),
      submitDraft,
    });
    const screen = await toTableOrder(el);
    emit(screen, "submit-draft", await ringCoffee(el, screen));
    await flush(el);
    expect(submitDraft).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent).toContain(
      "Lager",
    );
  });

  it("does not invent a table default when the server explicitly names none", async () => {
    const { el } = await mountApp({
      listZoneOffers: vi.fn(async () => ({ ...diningOffers, defaultMenuId: null })),
    });
    const screen = await toTableOrder(el);

    expect(api.listZoneOffers).toHaveBeenCalledWith(floorZone.id, {
      signal: expect.any(AbortSignal),
    });
    expect(screen.menus).toEqual(diningOffers.menus);
    expect(screen.selectedMenuId).toBe("");
    const browser = screen.shadowRoot!.querySelector("till-menu-browser")!;
    expect(browser.shadowRoot!.querySelector("wt-input")).toBeNull();
    expect(browser.querySelector("till-diet-filter")).toBeNull();
    expect(browser.shadowRoot!.querySelector(".tile")).toBeNull();
  });

  it("switches the TABLE's menu on a pick, leaving the counter's menu and its stored preference alone", async () => {
    const { el } = await mountApp();
    const screen = await toTableOrder(el);
    const counterMenu = (el as unknown as { selectedMenuId: string }).selectedMenuId;
    const storedPreference = sessionStorage.getItem("waitron.lastMenu");

    emit(screen, "menu-selected", { id: "menu-lunch" });
    await flush(el);

    expect(tableOrder(el)!.selectedMenuId).toBe("menu-lunch");
    expect((el as unknown as { selectedMenuId: string }).selectedMenuId).toBe(counterMenu);
    expect(sessionStorage.getItem("waitron.lastMenu")).toBe(storedPreference);
  });

  it("ignores a pick naming a menu the table's zone does not offer", async () => {
    const { el } = await mountApp();
    const screen = await toTableOrder(el);

    emit(screen, "menu-selected", { id: "menu-from-another-zone" });
    await flush(el);

    expect(tableOrder(el)!.selectedMenuId).toBe("menu-dinner");
  });

  it("accepts an empty pick, which selects no menu", async () => {
    const { el } = await mountApp();
    const screen = await toTableOrder(el);

    emit(screen, "menu-selected", { id: "" });
    await flush(el);

    expect(tableOrder(el)!.selectedMenuId).toBe("");
  });

  it("ignores a table menu pick that reaches an app no longer on the page", async () => {
    const { el, host } = await mountApp();
    await toTableOrder(el);
    const wrapper = el.shadowRoot!.querySelector<HTMLElement>(".app")!;

    host.removeChild(el);
    emit(wrapper, "menu-selected", { id: "menu-lunch" });

    expect((el as unknown as { tableSelectedMenuId: string }).tableSelectedMenuId).toBe(
      "menu-dinner",
    );
  });

  it("stays on the floor with table.error and opens no tab when the table's offers cannot load", async () => {
    const freeTable: TableState = {
      ...openTable,
      id: "t1",
      state: "free",
      hasOpenTab: false,
    };
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([freeTable]),
      listZoneOffers: vi.fn().mockRejectedValue({ code: "service_zone.not_found" }),
    });
    await logIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);

    await openFromFloor(el, freeTable);

    expect(banner(el)!.textContent).toContain(t("table.error"));
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
    expect(api.getTabLines).not.toHaveBeenCalled();
    expect(api.seatTable).not.toHaveBeenCalled();
  });

  it("says nothing about a failed offer load for a table the operator has already left", async () => {
    const tableA = {
      ...openTable,
      id: "table-a",
      zoneId: "zone-a",
      party: { ...openTable.party!, id: "party-a", openingBillId: "order-a" },
    };
    const tableB = {
      ...openTable,
      id: "table-b",
      zoneId: "zone-b",
      party: { ...openTable.party!, id: "party-b", openingBillId: "order-b" },
    };
    let rejectA!: (reason: unknown) => void;
    const listZoneOffers = vi.fn((zoneId: string) =>
      zoneId === "zone-a"
        ? new Promise<ZoneOffers>((_resolve, reject) => (rejectA = reject))
        : Promise.resolve(diningOffers),
    );
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([tableA, tableB]),
      listZoneOffers,
    });
    await logIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);

    emit(floor(el)!, "open-table", { tableId: tableA.id, seated: true });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: tableB.id, seated: true });
    await flush(el);
    rejectA({ code: "service_zone.not_found" });
    await flush(el);

    expect(banner(el)).toBeNull();
    expect(tableOrder(el)!.orderId).toBe("order-b");
    expect(tableOrder(el)!.menus).toEqual(diningOffers.menus);
    expect(api.getTabLines).toHaveBeenCalledTimes(1);
    expect(api.getTabLines).toHaveBeenCalledWith("order-b");
  });
});

it.each([
  [
    "moves a table dish with one submission id and reloads its current orders",
    undefined,
    ["line-1"],
  ],
  [
    "A803 portion grouping: moves every member of a grouped row in one request",
    ["line-1", "line-2"],
    ["line-1", "line-2"],
  ],
] as const)("%s", async (_, lineIds, sent) => {
  const listStations = vi.fn().mockResolvedValue([
    {
      id: "bar",
      name: "Bar",
      displayOrder: 0,
      isDefault: false,
      active: true,
      open: true,
      byHand: null,
      sendsTo: null,
      why: "open" as const,
    },
    {
      id: "kitchen",
      name: "Kitchen",
      displayOrder: 1,
      isDefault: true,
      active: true,
      open: true,
      byHand: null,
      sendsTo: null,
      why: "default" as const,
    },
  ]);
  const moveDishStation = vi.fn().mockResolvedValue({
    revision: 1,
    stationId: "kitchen",
    moved: [{ workingOrderLineId: "line-1", fromStationId: "bar" }],
  });
  const readCurrentOrders = vi.fn().mockResolvedValue({
    hasGroups: false,
    nextDisplayNumber: 1,
    retainedCourses: [],
    revision: 1,
    reminder: null,
    groups: [],
    ungrouped: [],
  });
  const { el } = await mountApp({
    ...seatedFloor(),
    listStations,
    moveDishStation,
    readCurrentOrders,
  });
  const screen = await toTableOrder(el);
  const readsBefore = readCurrentOrders.mock.calls.length;
  emit(screen, "move-station", {
    workingOrderId: "wo-7",
    lineId: "line-1",
    ...(lineIds === undefined ? {} : { lineIds }),
    name: "Coffee",
    stationId: "bar",
  });
  await flush(el);
  const dialog = stationSheet(el)!;
  expect(dialog).not.toBeNull();
  await chooseStation(dialog, "kitchen");
  await flush(el);
  expect(moveDishStation).toHaveBeenCalledOnce();
  expect(moveDishStation).toHaveBeenCalledWith(
    "wo-7",
    {
      submissionId: expect.any(String),
      lineIds: sent,
      stationId: "kitchen",
      expectedEdit: { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
    },
    expect.any(Object),
  );
  expect(stationSheet(el)).toBeNull();
  expect(readCurrentOrders.mock.calls.length).toBeGreaterThan(readsBefore);
});

describe("opening a table station move while its station list is pending", () => {
  const listed: Station[] = [
    {
      id: "bar",
      name: "Bar",
      isDefault: false,
      active: true,
      open: true,
      byHand: null,
      sendsTo: null,
      why: "open" as const,
    },
    {
      id: "kitchen",
      name: "Kitchen",
      isDefault: true,
      active: true,
      open: true,
      byHand: null,
      sendsTo: null,
      why: "default" as const,
    },
  ];
  const move = { workingOrderId: "wo-7", lineId: "line-1", name: "Coffee", stationId: "bar" };

  it("does not reopen the dialog or repopulate stations after logout", async () => {
    const listStations = vi.fn().mockResolvedValue(listed);
    const { el } = await mountApp({ ...seatedFloor(), listStations });
    const screen = await toTableOrder(el);
    let answer!: (stations: Station[]) => void;
    listStations.mockImplementationOnce(
      () => new Promise<Station[]>((resolve) => (answer = resolve)),
    );
    emit(screen, "move-station", move);
    await flush(el);
    emit(shell(el), "logout");
    await flush(el);
    answer(listed);
    await flush(el);
    expect(stationSheet(el)).toBeNull();
    expect((el as unknown as { stations: Station[] }).stations).toEqual([]);
  });

  it("does not open the old dish's dialog after switching tables", async () => {
    const otherTable: TableState = {
      ...openTable,
      id: "t3",
      label: "3",
      shortName: "3",
      party: {
        ...openTable.party!,
        kitchenNote: {
          scope: { partyId: "v-3" },
          note: null,
          revision: 0,
          ownerRevision: openTable.party!.revision,
        },
        id: "v-3",
        openingBillId: "wo-8",
        tableIds: ["t3"],
      },
    };
    const listStations = vi.fn().mockResolvedValue(listed);
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([openTable, otherTable]),
      listStations,
    });
    const screen = await toTableOrder(el);
    let answer!: (stations: Station[]) => void;
    listStations.mockImplementationOnce(
      () => new Promise<Station[]>((resolve) => (answer = resolve)),
    );
    emit(screen, "move-station", move);
    await flush(el);
    emit(screen, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    await openFromFloor(el, otherTable);
    expect(tableOrder(el)!.orderId).toBe("wo-8");
    answer(listed);
    await flush(el);
    expect(stationSheet(el)).toBeNull();
  });

  it("loads stations once for two rapid presses on the same dish", async () => {
    const listStations = vi.fn().mockResolvedValue(listed);
    const moveDishStation = vi.fn().mockResolvedValue({
      revision: 1,
      stationId: "kitchen",
      moved: [{ workingOrderLineId: "line-1", fromStationId: "bar" }],
    });
    const { el } = await mountApp({ ...seatedFloor(), listStations, moveDishStation });
    const screen = await toTableOrder(el);
    const reads = listStations.mock.calls.length;
    let answer!: (stations: Station[]) => void;
    listStations.mockImplementationOnce(
      () => new Promise<Station[]>((resolve) => (answer = resolve)),
    );
    emit(screen, "move-station", move);
    emit(screen, "move-station", move);
    await flush(el);
    expect(listStations.mock.calls.length).toBe(reads + 1);
    answer(listed);
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("wt-step-sheet[data-move-station-sheet]")).toHaveLength(
      1,
    );
    await chooseStation(stationSheet(el)!, "kitchen");
    await flush(el);
    expect(moveDishStation).toHaveBeenCalledOnce();
  });
});

describe("A773 table station moves retain their bill observation", () => {
  const stations: Station[] = ["bar", "kitchen"].map((id, displayOrder) => ({
    id,
    name: id,
    displayOrder,
    isDefault: displayOrder === 0,
    active: true,
    open: true,
    byHand: null,
    sendsTo: null,
    why: "open",
  }));
  const move = { workingOrderId: "wo-7", lineId: "line-1", name: "Coffee", stationId: "bar" };
  const observation = (editorVersion: number) => ({
    billId: "wo-7",
    editorVersion,
    draftId: null,
    draftRevision: null,
  });
  async function fixture(overrides: Record<string, unknown> = {}) {
    let version = 7;
    const listDrafts = vi.fn(async () => ({
      drafts: [],
      billEdits: [{ ...observation(version), editorId: null, editorName: null }],
    }));
    const moveDishStation = vi.fn().mockResolvedValue({ revision: 1, moved: [] });
    const listStations = vi.fn().mockResolvedValue(stations);
    const { el } = await mountApp({
      ...seatedFloor(),
      listDrafts,
      listStations,
      moveDishStation,
      ...overrides,
    });
    const screen = await toTableOrder(el);
    await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(0);
    const refresh = async () => {
      const reads = listDrafts.mock.calls.length;
      version++;
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
      await flush(el);
    };
    const open = async () => {
      emit(screen, "move-station", move);
      await expect.poll(() => stationSheet(el)).not.toBeNull();
      return stationSheet(el)!;
    };
    return { el, screen, listDrafts, listStations, moveDishStation, refresh, open };
  }

  it("keeps the original request after an unanswered move and a newer ownership read", async () => {
    const { el, open, moveDishStation, refresh } = await fixture();
    moveDishStation.mockImplementationOnce(async () => {
      await refresh();
      throw new TypeError("No answer");
    });
    await chooseStation(await open(), "kitchen");
    await expect.poll(() => moveDishStation.mock.calls.length, { timeout: 10000 }).toBe(2);
    const first = moveDishStation.mock.calls[0]![1];
    expect(first.expectedEdit).toEqual(observation(7));
    expect(moveDishStation.mock.calls[1]![1]).toEqual(first);
    await flush(el);
  });

  it("does not send an old dialog through a replacement API", async () => {
    const { el, open, moveDishStation } = await fixture();
    const target = await open();
    const replacement = vi.fn();
    el.api = stubApi({ moveDishStation: replacement });
    await flush(el);
    await chooseStation(target, "kitchen");
    await flush(el);
    expect(moveDishStation).not.toHaveBeenCalled();
    expect(replacement).not.toHaveBeenCalled();
  });

  it("does not reload another table after an earlier move is answered", async () => {
    const { el, screen, open, moveDishStation } = await fixture();
    let answer!: (value: unknown) => void;
    moveDishStation.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await chooseStation(await open(), "kitchen");
    await expect.poll(() => moveDishStation.mock.calls.length).toBe(1);
    emit(screen, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    const read = vi.mocked(api.getTabLines);
    const reads = read.mock.calls.length;
    answer({ revision: 1, moved: [] });
    await flush(el);
    expect(read.mock.calls.length).toBe(reads);
  });

  it.each(["success", "refusal"])(
    "refreshes the bill after a station move %s before another choice",
    async (outcome) => {
      const { el, open, moveDishStation, listDrafts } = await fixture();
      const first = await open();
      listDrafts.mockResolvedValueOnce({
        drafts: [],
        billEdits: [{ ...observation(8), editorId: null, editorName: null }],
      });
      if (outcome === "refusal")
        moveDishStation.mockRejectedValueOnce({ code: "draft.out_of_date" });
      await chooseStation(first, "kitchen");
      await flush(el);
      const remaining = stationSheet(el);
      if (remaining !== null) emit(remaining, "wt-step-sheet-dismiss", { reason: "escape" });
      await flush(el);
      await chooseStation(await open(), "kitchen");
      await expect.poll(() => moveDishStation.mock.calls.length).toBe(2);
      expect(moveDishStation.mock.calls[1]![1].expectedEdit).toEqual(observation(8));
    },
  );

  it("sends the bill version that was shown when choosing a destination", async () => {
    const { el, open, moveDishStation } = await fixture();
    await chooseStation(await open(), "kitchen");
    await expect.poll(() => moveDishStation.mock.calls.length).toBe(1);
    expect(moveDishStation.mock.calls[0]![1]).toEqual({
      submissionId: expect.any(String),
      lineIds: ["line-1"],
      stationId: "kitchen",
      expectedEdit: observation(7),
    });
    await flush(el);
  });

  it("does not open a destination choice after the bill version changes during the station read", async () => {
    const { el, screen, listStations, refresh } = await fixture();
    let answer!: (rows: Station[]) => void;
    listStations.mockImplementationOnce(
      () =>
        new Promise<Station[]>((resolve) => {
          answer = resolve;
        }),
    );
    emit(screen, "move-station", move);
    await expect.poll(() => answer).toBeDefined();
    await refresh();
    answer(stations);
    await flush(el);
    expect(stationSheet(el)).toBeNull();
  });

  it("refuses an already-open destination choice after its bill version changes", async () => {
    const { el, open, moveDishStation, refresh } = await fixture();
    const dialog = await open();
    await refresh();
    await chooseStation(dialog, "kitchen");
    await flush(el);
    expect(moveDishStation).not.toHaveBeenCalled();
    expect(sheetRefusal(stationSheet(el)!)).toBe(codeMessage("draft.out_of_date"));
  });
});

it("clears a saved draft station missing from the station list", async () => {
  drafts.drafts.push({
    id: "draft-1",
    partyId: "v-2",
    billId: "wo-7",
    ownerId: "p1",
    ownerName: "Ana",
    revision: 1,
    takenOverFrom: null,
    lines: [
      {
        slot: 0,
        joinGroupId: null,
        afterGroupId: null,
        id: "draft-line-1",
        sourceLineId: null,
        source: null,
        menuItemId: "menu-item-cafe-0",
        variantId: null,
        menuVersionId: null,
        options: [],
        extras: [],
        note: null,
        quantity: "1",
        courseId: null,
        makeAt: "switched-off",
        noMerge: false,
        unavailable: false,
      },
    ],
  });
  const { el } = await mountApp({
    ...seatedFloor(),
    listStations: vi.fn().mockResolvedValue([
      {
        id: "kitchen",
        name: "Kitchen",
        displayOrder: 0,
        isDefault: true,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "default" as const,
      },
    ]),
  });
  const screen = await toTableOrder(el);
  expect(screen.draftStore!.lines[0]!.makeAt).toBeUndefined();
});

it("keeps the move dialog open with a raced start refusal and rereads the lines", async () => {
  const moveDishStation = vi.fn().mockRejectedValue({ code: "ticket.already_started" });
  const getTabLines = vi.fn().mockResolvedValue({
    lines: [{ ...tabLine, movable: false, state: "preparing" }],
    revision: 1,
  });
  const { el } = await mountApp({
    ...seatedFloor(),
    moveDishStation,
    getTabLines,
    listStations: vi.fn().mockResolvedValue([
      {
        id: "bar",
        name: "Bar",
        displayOrder: 0,
        isDefault: false,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "open" as const,
      },
      {
        id: "kitchen",
        name: "Kitchen",
        displayOrder: 1,
        isDefault: true,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "default" as const,
      },
    ]),
  });
  const screen = await toTableOrder(el);
  const readsBefore = getTabLines.mock.calls.length;
  emit(screen, "move-station", {
    workingOrderId: "wo-7",
    lineId: "line-1",
    name: "Coffee",
    stationId: "bar",
  });
  await flush(el);
  await chooseStation(stationSheet(el)!, "kitchen");
  await flush(el);
  const dialog = stationSheet(el)!;
  expect(dialog).not.toBeNull();
  expect(sheetRefusal(dialog)).toContain("se queda donde está");
  expect(getTabLines.mock.calls.length).toBeGreaterThan(readsBefore);
});

it("reuses the submission id when a station move gets no answer", async () => {
  const moveDishStation = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue({
      revision: 1,
      stationId: "kitchen",
      moved: [{ workingOrderLineId: "line-1", fromStationId: "bar" }],
    });
  const { el } = await mountApp({
    ...seatedFloor(),
    moveDishStation,
    listStations: vi.fn().mockResolvedValue([
      {
        id: "bar",
        name: "Bar",
        displayOrder: 0,
        isDefault: false,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "open" as const,
      },
      {
        id: "kitchen",
        name: "Kitchen",
        displayOrder: 1,
        isDefault: true,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "default" as const,
      },
    ]),
  });
  const screen = await toTableOrder(el);
  emit(screen, "move-station", {
    workingOrderId: "wo-7",
    lineId: "line-1",
    name: "Coffee",
    stationId: "bar",
  });
  await flush(el);
  await chooseStation(stationSheet(el)!, "kitchen");
  // One pause before the second try runs on real time; wait for that try.
  await vi.waitFor(() => expect(moveDishStation).toHaveBeenCalledTimes(2), {
    timeout: 4000,
    interval: 50,
  });
  await flush(el);
  expect(moveDishStation).toHaveBeenCalledTimes(2);
  expect(moveDishStation.mock.calls[0]![1].submissionId).toBe(
    moveDishStation.mock.calls[1]![1].submissionId,
  );
});

describe("till-app table ordering: a handheld's order screen with no table opened", () => {
  // The address reaches the order screen before any table is opened, so the table-order screen can
  // emit its actions while the app holds no tab (and no table) to apply them to.
  async function toEmptyOrderScreen(): Promise<{ el: TillApp; screen: TillTableOrderScreen }> {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "h1", formFactor: "pos" }),
      smallScreen: true,
    });
    await logIn(el);
    openTestTable(el);
    await flush(el);
    const screen = tableOrder(el)!;
    expect(screen.orderId).toBeUndefined();
    return { el, screen };
  }

  it.each([
    [
      "submit-draft",
      {
        lines: [{ menuItemId: "menu-item-cafe-0", quantity: "1" }],
        groups: [{ release: "fire", lineIndexes: [0] }],
      },
      "submitDraft",
    ],
    ["serve-lines", { items: [{ lineId: "line-1", quantity: "1" }] }, "markServed"],
    ["set-line-course", { lineNo: 1, courseId: null }, "setLineCourse"],
    ["send-lines", { lineNos: [1] }, "sendLines"],
    ["cancel-item", { lineId: "line-1" }, "getCancellation"],
    [
      "change-line",
      { lineNo: 1, lineName: "Coffee", patch: { note: "no salt" }, revision: 0 },
      "updateOrderLine",
    ],
    ["move-guests", { toTableId: "t9" }, "moveGuests"],
    ["join-tables", { tableId: "t9" }, "joinTables"],
    [
      "split-table",
      {
        tableId: "t9",
        selection: { wholeBillIds: [], loose: [] },
        guestCounts: { staying: null, leaving: null },
      },
      "splitTable",
    ],
    ["name-party", { name: "Ana" }, "setPartyName"],
    ["guests-party", { guestCount: 4 }, "setPartyGuestCount"],
    ["merge-bills", { fromBillId: "wo-9" }, "mergeBills"],
    ["move-dishes", { lineIds: ["line-1"], toBillId: "wo-9" }, "moveDishes"],
    ["pay-tab", { method: "cash", amount: "10.00" }, "recordSale"],
  ] as const)("%s sends nothing to the server", async (type, detail, method) => {
    const { el, screen } = await toEmptyOrderScreen();

    emit(screen, type, detail);
    await flush(el);

    expect(
      (api as unknown as Record<string, ReturnType<typeof vi.fn>>)[method],
    ).not.toHaveBeenCalled();
    expect(api.getTabLines).not.toHaveBeenCalled();
    expect(banner(el)).toBeNull();
    expect(ticket(el)).toBeNull();
  });
});

describe("till-app table ordering: refused and failed table actions", () => {
  it.each([
    [
      "submit-draft",
      {
        lines: [{ menuItemId: "menu-item-cafe-0", quantity: "1" }],
        groups: [{ release: "fire", lineIndexes: [0] }],
      },
      "submitDraft",
    ],
    [
      "change-line",
      { lineNo: 1, lineName: "Coffee", patch: { note: "no salt" }, revision: 0 },
      "updateOrderLine",
    ],
    ["send-lines", { lineNos: [1] }, "sendLines"],
    ["move-dishes", { lineIds: ["line-1"], toBillId: "wo-9" }, "moveDishes"],
    [
      "split-table",
      {
        tableId: "t9",
        selection: { wholeBillIds: [], loose: [] },
        guestCounts: { staying: 2, leaving: null },
      },
      "splitTable",
    ],
  ] as const)(
    "a %s refused because a card payment of the order is running says so",
    async (type, detail, method) => {
      const { el } = await mountApp({
        ...seatedFloor(),
        [method]: vi.fn().mockRejectedValue({ code: "order.payment_in_flight" }),
      });
      const screen = await toTableOrder(el);

      emit(screen, type, type === "submit-draft" ? await ringCoffee(el, screen) : detail);
      await flush(el);

      expect(banner(el)!.textContent).toContain(
        "Este pedido ya tiene un cobro con tarjeta en curso.",
      );
      expect(banner(el)!.textContent).not.toContain("order.payment_in_flight");
    },
  );

  it.each([
    ["submit-draft", "submitDraft", "wo-8", "Cuenta 2: "],
    ["submit-draft", "submitDraft", "wo-unlisted", "Otra cuenta: "],
    ["submit-draft", "submitDraft", "wo-7", ""],
    ["send-lines", "sendLines", "wo-8", "Cuenta 2: "],
  ] as const)(
    "a %s refused over a card payment names its bill when it is another one (%s refused over %s)",
    async (type, method, workingOrderId, label) => {
      const bills = floorPartyBills();
      const { el } = await mountApp({
        ...seatedFloor(),
        getPartyBills: vi.fn(async (partyId: string) => {
          const [bill] = await bills(partyId);
          return [bill, { ...bill, workingOrderId: "wo-8", billNumber: 2 }];
        }),
        [method]: vi
          .fn()
          .mockRejectedValue({ code: "order.payment_in_flight", status: 409, workingOrderId }),
      });
      const screen = await toTableOrder(el);

      emit(screen, type, type === "submit-draft" ? await ringCoffee(el, screen) : { lineNos: [1] });

      await expect
        .poll(() => banner(el)?.textContent?.trim())
        .toBe(`${label}${codeMessage("order.payment_in_flight")}`);
    },
  );

  it.each([
    ["send-lines", "sendLines"],
    ["submit-draft", "submitDraft"],
  ] as const)("a %s refused because no station can make a dish says so", async (type, method) => {
    const { el } = await mountApp({
      ...seatedFloor(),
      [method]: vi.fn().mockRejectedValue({ code: "station.no_default", status: 409 }),
    });
    const screen = await toTableOrder(el);

    emit(screen, type, type === "submit-draft" ? await ringCoffee(el, screen) : { lineNos: [1] });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("station.no_default"));
    expect(banner(el)!.textContent).not.toContain(t("table.error"));
  });

  it.each([
    ["send-lines", "sendLines"],
    ["submit-draft", "submitDraft"],
  ] as const)(
    "a %s refused because no station can make two dishes names them",
    async (type, method) => {
      const { el } = await mountApp({
        ...seatedFloor(),
        [method]: vi.fn().mockRejectedValue({
          code: "station.no_default",
          status: 409,
          dishes: "Mussels, Clams",
        }),
      });
      const screen = await toTableOrder(el);

      emit(screen, type, type === "submit-draft" ? await ringCoffee(el, screen) : { lineNos: [1] });
      await flush(el);

      expect(banner(el)!.textContent).toContain(
        fill(t("station.no_default_named"), { dishes: "Mussels, Clams" }),
      );
      expect(banner(el)!.textContent).not.toContain(codeMessage("station.no_default"));
    },
  );

  it("a cancel refused because a card payment of the order is running says so", async () => {
    const { el } = await mountApp({
      ...seatedFloor(),
      previewAdjustment: vi.fn().mockRejectedValue({ code: "order.payment_in_flight" }),
    });
    const screen = await toTableOrder(el);

    await cancelThroughSheet(el, screen, "line-1", async () => {
      await flush(el);
      await flush(el);
    });

    const dialog = el.shadowRoot!.querySelector("till-cancel-sheet")!;
    const message = sheetRefusal(dialog.shadowRoot!.querySelector("wt-step-sheet")!);
    expect(message).toContain("Este pedido ya tiene un cobro con tarjeta en curso.");
    expect(message).not.toContain("order.payment_in_flight");
  });

  it.each([
    ["join-tables", { tableId: "t9" }, "joinTables"],
    ["merge-bills", { fromBillId: "wo-9" }, "mergeBills"],
    ["move-dishes", { lineIds: ["line-1"], toBillId: "wo-9" }, "moveDishes"],
    [
      "split-table",
      {
        tableId: "t9",
        selection: { wholeBillIds: [], loose: [] },
        guestCounts: { staying: 2, leaving: null },
      },
      "splitTable",
    ],
  ] as const)(
    "a refused %s shows its refusal and re-reads neither the tab nor the floor",
    async (type, detail, method) => {
      const { el } = await mountApp({
        [method]: vi.fn().mockRejectedValue({
          code: method === "moveDishes" ? "tab.transfer_modifier_line" : "tab.not_open",
        }),
      });
      const screen = await toTableOrder(el);
      const floorReads = vi.mocked(api.getTablesState).mock.calls.length;
      const lineReads = vi.mocked(api.getTabLines).mock.calls.length;

      emit(screen, type, detail);
      await flush(el);

      const words = banner(el)!.textContent!;
      if (method === "mergeBills") {
        expect(words).toContain(codeMessage("tab.not_open"));
        expect(words).not.toContain(t("table.error"));
      } else expect(words).toContain(t("table.error"));
      expect(api.getTablesState).toHaveBeenCalledTimes(floorReads);
      expect(api.getTabLines).toHaveBeenCalledTimes(lineReads);
      expect(tableOrder(el)).not.toBeNull();
    },
  );

  it.each([
    ["join-tables", "storage.disk_full", 507, { tableId: "t9" }, "joinTables"],
    ["join-tables", "server.internal", 500, { tableId: "t9" }, "joinTables"],
    [
      "change-line",
      "storage.disk_full",
      507,
      { lineNo: 1, lineName: "Coffee", patch: { note: "no sugar" }, revision: 0 },
      "updateOrderLine",
    ],
    [
      "change-line",
      "server.internal",
      500,
      { lineNo: 1, lineName: "Coffee", patch: { note: "no sugar" }, revision: 0 },
      "updateOrderLine",
    ],
  ] as const)(
    "a %s refused %s shows that refusal's sentence",
    async (type, code, status, detail, method) => {
      const { el } = await mountApp({
        ...seatedFloor(),
        [method]: vi.fn().mockRejectedValue({ code, status }),
      });
      const screen = await toTableOrder(el);

      emit(screen, type, detail);
      await flush(el);

      expect(banner(el)!.textContent!.trim()).toBe(
        code === "storage.disk_full" ? codeMessage(code) : t("table.error"),
      );
    },
  );

  for (const locale of ["en-GB", "es-ES"])
    for (const code of ["clock.unconfirmed"])
      it.each([
        ["join-tables", { tableId: "t9" }, "joinTables"],
        [
          "change-line",
          { lineNo: 1, lineName: "Coffee", patch: { note: "no sugar" }, revision: 0 },
          "updateOrderLine",
        ],
      ] as const)(
        `a %s refused for ${code} says it can't be recorded (${locale})`,
        async (type, detail, method) => {
          const { el } = await mountApp({
            ...seatedFloor(),
            [method]: vi.fn().mockRejectedValue({ code, status: 409 }),
          });
          const screen = await toTableOrder(el);
          setLocale(locale);

          emit(screen, type, detail);
          await flush(el);

          const shown = banner(el)!.textContent!.trim();
          expect(shown).toBe(codeMessage(code, locale));
          expect(shown).not.toBe(t("table.error"));
        },
      );

  for (const locale of ["en-GB", "es-ES"])
    it(`a dish sent after its period ended says a dish's station has stopped taking orders (${locale})`, async () => {
      const { el } = await mountApp({
        ...seatedFloor(),
        submitDraft: vi.fn().mockRejectedValue({ code: "menu_period.ended", status: 409 }),
      });
      const screen = await toTableOrder(el);
      const draft = await ringCoffee(el, screen);
      setLocale(locale);

      emit(screen, "submit-draft", draft);
      await flush(el);

      const shown = banner(el)!.textContent!.trim();
      expect(shown).toBe(codeMessage("menu_period.ended", locale));
      expect(shown).not.toBe(t("table.error"));
    });

  for (const locale of ["en-GB", "es-ES"])
    it(`a send that would leave the bill owing less than it received names the amount and offers its refund (${locale})`, async () => {
      const { el } = await mountApp({
        ...seatedFloor(),
        submitDraft: vi.fn().mockRejectedValue({
          code: "bill.received_exceeds_total",
          status: 409,
          workingOrderId: "wo-7",
          excess: "2.00",
        }),
      });
      const screen = await toTableOrder(el);
      const draft = await ringCoffee(el, screen);
      setLocale(locale);

      emit(screen, "submit-draft", draft);
      await flush(el);

      const amount = formatMoney("2.00", currentLocale());
      const shown = banner(el)!.textContent!;
      expect(shown).toContain(
        t("bill.received_exceeds_total_send_excess").replaceAll("{amount}", amount),
      );
      expect(shown).not.toContain(codeMessage("bill.received_exceeds_total", locale));
      expect(shown).not.toContain(
        t("bill.received_exceeds_total_line_excess").replaceAll("{amount}", amount),
      );
      expect(
        banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!.textContent!.trim(),
      ).toBe(t("bill.refund_excess").replace("{amount}", amount));
    });

  it.each([
    ["fire-group", { groupId: "g1" }, "fireGroup"],
    ["send-lines", { lineNos: [1] }, "sendLines"],
  ] as const)(
    "a %s that would leave the bill owing less than it received names the amount and offers its refund",
    async (type, detail, method) => {
      const { el } = await mountApp({
        ...seatedFloor(),
        [method]: vi.fn().mockRejectedValue({
          code: "bill.received_exceeds_total",
          status: 409,
          workingOrderId: "wo-7",
          excess: "2.00",
        }),
      });
      const screen = await toTableOrder(el);
      setLocale("en-GB");

      emit(screen, type, detail);
      await flush(el);

      expect(api[method]).toHaveBeenCalled();
      const amount = formatMoney("2.00", currentLocale());
      expect(banner(el)!.textContent).toContain(
        t("bill.received_exceeds_total_send_excess").replaceAll("{amount}", amount),
      );
      expect(
        banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!.textContent!.trim(),
      ).toBe(t("bill.refund_excess").replace("{amount}", amount));
    },
  );

  for (const locale of ["en-GB", "es-ES"])
    it(`a merge that would leave the bill owing less than it received offers the refund and keeping the bills apart (${locale})`, async () => {
      const { el } = await mountApp({
        ...seatedFloor(),
        mergeBills: vi.fn().mockRejectedValue({
          code: "bill.received_exceeds_total",
          status: 409,
          workingOrderId: "wo-7",
          excess: "2.00",
        }),
      });
      const screen = await toTableOrder(el);
      setLocale(locale);

      emit(screen, "merge-bills", { fromBillId: "wo-9" });
      await flush(el);

      const amount = formatMoney("2.00", currentLocale());
      const shown = banner(el)!.textContent!;
      expect(shown).toContain(
        t("bill.received_exceeds_total_merge_excess").replaceAll("{amount}", amount),
      );
      expect(shown).not.toContain(
        t("bill.received_exceeds_total_excess").replaceAll("{amount}", amount),
      );
      expect(
        banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!.textContent!.trim(),
      ).toBe(t("bill.refund_excess").replace("{amount}", amount));
    });

  it.each(["bill.presented", "bill.paid", "bill.other_party", "bill.payments_received"])(
    "a merge refused %s says so in that code's own words",
    async (code) => {
      const { el } = await mountApp({
        ...seatedFloor(),
        mergeBills: vi.fn().mockRejectedValue({ code }),
      });
      const screen = await toTableOrder(el);

      emit(screen, "merge-bills", { fromBillId: "wo-9" });
      await flush(el);

      const text = banner(el)!.textContent!;
      expect(text).toContain(codeMessage(code));
      expect(text).not.toContain(t("table.error"));
    },
  );

  it.each([
    ["move-dishes", { lineIds: ["line-1"], toBillId: "wo-9" }, "moveDishes"],
    [
      "split-table",
      {
        tableId: "t9",
        selection: { wholeBillIds: [], loose: [] },
        guestCounts: { staying: 2, leaving: null },
      },
      "splitTable",
    ],
  ] as const)(
    "a %s refused because the bill would owe less than it received says so in that code's own words",
    async (type, detail, method) => {
      const { el } = await mountApp({
        ...seatedFloor(),
        [method]: vi.fn().mockRejectedValue({ code: "bill.received_exceeds_total" }),
      });
      const screen = await toTableOrder(el);

      emit(screen, type, detail);
      await flush(el);

      expect(banner(el)!.textContent).toContain(codeMessage("bill.received_exceeds_total"));
    },
  );

  it("a move of dishes refused because a bill has taken payments does not say the merge sentence", async () => {
    const { el } = await mountApp({
      ...seatedFloor(),
      moveDishes: vi.fn().mockRejectedValue({ code: "bill.payments_received", status: 409 }),
    });
    const screen = await toTableOrder(el);

    emit(screen, "move-dishes", { lineIds: ["line-1"], toBillId: "wo-9" });
    await flush(el);

    const text = banner(el)!.textContent!;
    expect(text).toContain(t("table.error"));
    expect(text).not.toContain(codeMessage("bill.payments_received"));
  });

  it("a move to a new bill refused for any other reason shows table.error and keeps paying the original tab", async () => {
    const { el } = await mountApp({
      moveDishes: vi.fn().mockRejectedValue({ code: "tab.transfer_modifier_line" }),
    });
    const screen = await toTableOrder(el);

    emit(screen, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);

    const text = banner(el)!.textContent!;
    expect(text).toContain(t("table.error"));

    emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "3.00" });
    await flush(el);
    expect(api.recordSale).toHaveBeenCalledWith(
      [],
      { method: "cash", amount: "3.00" },
      "wo-7",
      undefined,
      undefined,
      undefined,
      undefined,
      { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
      "eat_in",
      null,
    );
  });

  it("empties the floor the table actions pick from when the re-read after a move fails", async () => {
    const getTablesState = vi
      .fn()
      .mockResolvedValueOnce([openTable])
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      getTablesState,
      getPartyBills: vi.fn().mockResolvedValue([
        {
          dining: "eat_in",
          diningChoice: "none",
          discounts: [],
          workingOrderId: "wo-7",
          revision: 0,
          invoiceType: "F2",
          recipient: null,
          partyId: "v-2",
          label: null,
          billNumber: 1,
          billName: null,
          status: "open",
          total: "3.00",
          outstanding: "3.00",
          hasPayments: false,
          receiptAvailable: false,
        } satisfies PartyBill,
      ]),
    });
    const screen = await toTableOrder(el);
    expect(screen.tables).toEqual([openTable]);

    emit(screen, "move-guests", { toTableId: "t9" });
    await flush(el);

    expect(api.moveGuests).toHaveBeenCalledWith("v-2", "t9", {
      expectedPartyRevision: 3,
      otherPartyId: null,
      expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
    });
    expect(tableOrder(el)!.tables).toEqual([]);
    expect(banner(el)).toBeNull();
  });

  it("shows an empty tab rather than stale lines when the re-read after a round fails", async () => {
    const getTabLines = vi
      .fn()
      .mockResolvedValueOnce({ lines: [tabLine], revision: 0 })
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ ...seatedFloor(), getTabLines });
    const screen = await toTableOrder(el);
    expect(screen.lines).toEqual([tabLine]);

    emit(screen, "submit-draft", await ringCoffee(el, screen));
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.lines).toEqual([]);
    expect(banner(el)).toBeNull();
  });
});

describe("till-app table ordering: changing and cancelling a sent line", () => {
  const sent = "2026-08-17T09:59:00.000Z";
  const burgerOffers: ZoneOffers = (() => {
    const offers = zoneOffers(
      {
        menus: diningMenus,
        products: [
          {
            ...coffee,
            id: "burger",
            menuItemId: "menu-item-burger",
            name: "Burger",
            unitPrice: "9.50",
            menuId: "menu-dinner",
          },
        ],
      },
      null,
    );
    // Three different texts for the three names, so a surface reading the wrong one fails.
    offers.offers[0] = {
      ...offers.offers[0]!,
      customerName: { es: "House burger" },
      kitchenName: "BRG",
    };
    return offers;
  })();
  const burgerLine: TabLine = {
    customerName: "Customer name",
    changesAfterSending: "held-or-waiting",
    stationId: null,
    movable: false,
    id: "line-5",
    groupId: null,
    lineNo: 5,
    name: "Burger",
    productId: "burger",
    quantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "9.50",
    servedAt: null,
    courseId: null,
    sentAt: sent,
    firedAt: sent,
    state: "queued",
    note: null,
    listId: null,
    menuItemId: "menu-item-burger",
    parentProductId: null,
  };
  const change = { lineNo: 5, lineName: "Burger", patch: { note: "no onions" }, revision: 7 };

  async function openBurgerTab(overrides: Record<string, unknown> = {}) {
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue(burgerOffers),
      getTabLines: vi.fn().mockResolvedValue({ lines: [burgerLine], revision: 7 }),
      ...cancellationStubs("wo-7", "2"),
      ...overrides,
    });
    const screen = await toTableOrder(el);
    return { el, screen };
  }

  /** The app's cancel dialog, or null when none is open. */
  const cancelDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet:not([inert])");

  it("applies the retained line-edit command with its opening revision and shows the note at the same price", async () => {
    const getTabLines = vi
      .fn()
      .mockResolvedValueOnce({ lines: [burgerLine], revision: 7 })
      .mockResolvedValueOnce({
        lines: [{ ...burgerLine, note: "no onions" }],
        revision: 8,
      });
    const { el, screen } = await openBurgerTab({
      getTabLines,
      updateOrderLine: vi.fn().mockResolvedValue({ revision: 8, party: null }),
    });
    emit(screen, "change-line", {
      lineNo: 5,
      lineName: "Burger",
      patch: { note: "no onions" },
      revision: 7,
      expectedEdit: { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
      saleLine: {
        menuItemId: "menu-item-burger",
        quantity: "1.000",
        options: [],
        extras: [],
        note: "no onions",
      },
    });
    await flush(el);

    expect(api.updateOrderLine).toHaveBeenCalledWith(
      "wo-7",
      5,
      { note: "no onions" },
      7,
      { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
      undefined,
    );
    const fallback = await sentFallbackFor(tableOrder(el)!);
    const row = fallback.querySelector('[data-sent-fallback-line="line-5"]')!;
    expect(
      row.querySelector(".line-note"),
      "the refreshed saved note is shown in Sent",
    ).not.toBeNull();
    expect(row.querySelector(".line-note")!.textContent).toContain("no onions");
    expect(row.querySelector(".line-total")!.textContent).toBe(
      formatMoney("9.50", currentLocale()),
    );
    expect(tableOrder(el)!.revision).toBe(8);
    expect(banner(el)).toBeNull();
  });

  it("hands the order's revision and each line's station choice to the drilled-in table screen", async () => {
    const { screen } = await openBurgerTab({
      getTabLines: vi.fn().mockResolvedValue({
        lines: [{ ...burgerLine, changesAfterSending: "never" }],
        revision: 7,
      }),
    });
    expect(screen.revision).toBe(7);
    expect(screen.lines.map((line) => line.changesAfterSending)).toEqual(["never"]);
  });

  it("hands them to the table screen a handheld mounts as a card too", async () => {
    const stations: Station[] = [
      {
        id: "bar",
        name: "Bar",
        isDefault: true,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "default" as const,
      },
      {
        id: "grill",
        name: "Grill",
        isDefault: false,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "open" as const,
      },
    ];
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "h1", formFactor: "pos" }),
      listZoneOffers: vi.fn().mockResolvedValue(burgerOffers),
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [{ ...burgerLine, changesAfterSending: "never" }],
        revision: 7,
      }),
      smallScreen: true,
    });
    await logIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await openFromFloor(el, openTable);
    await flush(el);
    const screen = tableOrder(el)!;
    expect(screen.embedded).toBe(true);
    expect(screen.revision).toBe(7);
    expect(screen.lines.map((line) => line.changesAfterSending)).toEqual(["never"]);
    expect(screen.stations).toEqual(stations);
  });

  it("reloads the order and says so when another device changed it first", async () => {
    const { el, screen } = await openBurgerTab({
      updateOrderLine: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
    });
    const reads = vi.mocked(api.getTabLines).mock.calls.length;

    emit(screen, "change-line", change);
    await flush(el);

    expect(api.updateOrderLine).toHaveBeenCalledWith(
      "wo-7",
      5,
      { note: "no onions" },
      7,
      { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
      undefined,
    );
    expect(api.getTabLines).toHaveBeenCalledTimes(reads + 1);
    expect(banner(el)!.textContent).toContain(t("held.changed_elsewhere"));
  });

  /** The burger as Sent shows it: fired, and the kitchen has started it. */
  const startedBurger = row("line-5", "Burger", "1.000", {
    workingOrderId: "wo-7",
    lineNo: 5,
    netAmount: "9.50",
    note: "no salt",
    kitchen: { stationId: null, movable: false, state: "preparing", firedAt: sent },
  });
  const sentBurger = {
    hasGroups: false,
    nextDisplayNumber: 1,
    retainedCourses: [],
    revision: 7,
    reminder: null,
    groups: [],
    ungrouped: [startedBurger],
  };
  const started = {
    es: es["table.change_dish_started"].replace("{dish}", "Burger"),
  } as const;

  /** The table with the started burger in Sent, its window open. */
  async function openBurgerWindow(overrides: Record<string, unknown> = {}, locale = "es-ES") {
    const { el } = await openBurgerTab({
      readCurrentOrders: vi.fn().mockResolvedValue(sentBurger),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [{ ...burgerLine, state: "preparing", note: "no salt" }],
        revision: 7,
      }),
      updateOrderLine: vi.fn().mockRejectedValue({ code: "ticket.already_started" }),
      ...overrides,
    });
    setLocale(locale);
    await flush(el);
    // A language change draws the screen afresh.
    const screen = tableOrder(el)!;
    const dialog = await openSentWindow(el, screen, "line-5");
    return { el, screen, dialog };
  }

  /** Opens a started dish's window from Sent: Change…, then The kitchen can change it. */
  async function openSentWindow(el: TillApp, screen: TillTableOrderScreen, lineId: string) {
    const panel = screen.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
    await panel.updateComplete;
    await openSentDetails(panel, lineId);
    await flush(el);
    for (const selector of ["[data-sent-line-change]", '[data-sent-change-kitchen="can"]']) {
      const tap = panel.shadowRoot!.querySelector<HTMLElement>(`li[data-open] ${selector}`);
      expect(tap, `${selector} is drawn`).not.toBeNull();
      await userEvent.click(tap!);
      await flush(el);
    }
    const dialog = screen.shadowRoot!.querySelector<WtDialog>("[data-sent-line-dialog]")!;
    await expect.poll(() => dialog.open).toBe(true);
    return dialog;
  }

  /** The note box inside the burger's window. */
  async function noteBox(screen: TillTableOrderScreen): Promise<HTMLTextAreaElement> {
    const picker = screen.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;
    await picker.updateComplete;
    const field = picker.shadowRoot!.querySelector<WtTextarea>('[data-test="line-note"]')!;
    await field.updateComplete;
    return field.shadowRoot!.querySelector("textarea")!;
  }

  /** Types `note` into the window's fields and presses Change dish. */
  async function changeNote(el: TillApp, screen: TillTableOrderScreen, note: string) {
    const box = await noteBox(screen);
    box.value = note;
    box.dispatchEvent(new Event("input"));
    await screen.updateComplete;
    const button = screen.shadowRoot!.querySelector<HTMLElement>("[data-sent-change]")!;
    await expect.poll(() => button.hasAttribute("disabled")).toBe(false);
    button.click();
    await flush(el);
    await flush(el);
  }

  /** Closes the window, throwing away the change its fields hold. */
  async function closeDiscarding(el: TillApp, screen: TillTableOrderScreen, dialog: WtDialog) {
    screen.shadowRoot!.querySelector<HTMLElement>("[data-sent-line-close]")!.click();
    const question = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
      "wt-unsaved-changes",
    )!;
    await expect.poll(() => question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => dialog.open).toBe(false);
  }

  /** The window's sentence above its buttons. */
  const windowSentence = async (dialog: WtDialog) =>
    (
      await formMessageOf(
        dialog.querySelector<WtFormActions>(":scope > wt-form-actions[slot=footer]")!,
      )
    )?.textContent?.trim();

  it.each(["es", "en"] as const)(
    "shows a started item's refusal inside its window, as it was left, with Cancel dish and Discount… (%s)",
    async (language) => {
      const stationName = language === "en" ? "Grill" : undefined;
      const { el, screen, dialog } = await openBurgerWindow(
        {
          updateOrderLine: vi
            .fn()
            .mockRejectedValue({ code: "ticket.already_started", stationName }),
        },
        language === "es" ? "es-ES" : "en-GB",
      );

      await changeNote(el, screen, "no onions");

      expect(api.updateOrderLine).toHaveBeenCalledWith(
        "wo-7",
        5,
        { note: "no onions", portionLineNos: [], kitchenAgreed: true },
        7,
        { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
        undefined,
      );
      await expect.poll(() => dialog.open).toBe(true);
      await expect
        .poll(() => windowSentence(dialog))
        .toBe(
          stationName === undefined
            ? started.es
            : fill(t("table.change_dish_started_named"), { dish: "Burger", name: stationName }),
        );
      expect((await noteBox(screen)).value).toBe("no onions");
      const button = (selector: string) =>
        screen.shadowRoot!.querySelector<HTMLElement>(`[data-sent-line-dialog] ${selector}`);
      expect(button("[data-sent-change]")!.hasAttribute("disabled")).toBe(false);
      expect(button("[data-sent-change-refused-void]")!.textContent!.trim()).toBe(t("cancel.one"));
      expect(button("[data-sent-change-refused-comp]")!.textContent!.trim()).toBe(t("comp.title"));
      expect(banner(el)).toBeNull();
      expect(cancelDialog(el)).toBeNull();
    },
  );

  it("opens Discount after discarding a refused kitchen change", async () => {
    const { el, screen, dialog } = await openBurgerWindow({
      listAdjustmentReasons: vi.fn().mockResolvedValue([]),
    });
    await changeNote(el, screen, "no onions");
    await expect.poll(() => windowSentence(dialog)).toBe(started.es);
    screen.shadowRoot!.querySelector<HTMLElement>("[data-sent-change-refused-comp]")!.click();
    const question = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
      "wt-unsaved-changes",
    )!;
    await expect.poll(() => question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => dialog.open).toBe(false);
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-discount-sheet:not([inert])"))
      .not.toBeNull();
  });

  it("changes only the sent dish, leaving the New order's water unsaved and unsent, when the kitchen had started the dish", async () => {
    const { el, screen, dialog } = await openBurgerWindow();
    screen.draftStore!.addProduct(
      {
        id: "water",
        menuId: "menu-dinner",
        menuItemId: "menu-item-water",
        name: "Water",
        pricingUnit: "each",
        unitPrice: "1.50",
        category: null,
        allergens: null,
      },
      "1",
    );
    await flush(el);
    expect(screen.draftStore!.lines.map((line) => line.product.name)).toEqual(["Water"]);
    const saves = vi.mocked(api.saveDraft).mock.calls.length;

    await changeNote(el, screen, "no onions");
    await expect.poll(() => windowSentence(dialog)).toBe(started.es);

    expect(api.updateOrderLine).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(api.sendLines).not.toHaveBeenCalled();
    expect(vi.mocked(api.saveDraft).mock.calls.length).toBe(saves);
    expect(tableOrder(el)!.draftStore!.lines.map((line) => line.product.name)).toEqual(["Water"]);
  });

  it("says a started dish's refusal on the banner when the screen that sent it was drawn afresh before the answer", async () => {
    let refuse!: (error: unknown) => void;
    const { el, screen } = await openBurgerWindow({
      updateOrderLine: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    });
    await changeNote(el, screen, "no onions");
    setLocale("en-GB");
    await flush(el);
    expect(tableOrder(el)).not.toBe(screen);

    refuse({ code: "ticket.already_started", stationName: "Grill" });
    await flush(el);

    expect(banner(el)!.textContent!.trim()).toBe(
      fill(t("table.change_dish_started_void_named"), { dish: "Burger", name: "Grill" }),
    );
    expect(tableOrder(el)!.changeRefusal).toBeNull();
  });

  it("shows the refusal again when the reopened window's change is refused a second time", async () => {
    const { el, screen, dialog } = await openBurgerWindow();
    await changeNote(el, screen, "no onions");
    await expect.poll(() => windowSentence(dialog)).toBe(started.es);

    await changeNote(el, screen, "no onions, no salt");

    expect(api.updateOrderLine).toHaveBeenCalledTimes(2);
    await expect.poll(() => dialog.open).toBe(true);
    await expect.poll(() => windowSentence(dialog)).toBe(started.es);
    expect((await noteBox(screen)).value).toBe("no onions, no salt");
    expect(banner(el)).toBeNull();
  });

  it("does not say a refusal the window already showed again when a language change draws the screen afresh", async () => {
    const { el, screen, dialog } = await openBurgerWindow();
    await changeNote(el, screen, "no onions");
    await expect.poll(() => windowSentence(dialog)).toBe(started.es);
    await closeDiscarding(el, screen, dialog);

    setLocale("en-GB");
    await flush(el);
    await flush(el);

    expect(tableOrder(el)).not.toBe(screen);
    expect(banner(el)).toBeNull();
  });

  describe("a started dish's refusal while the waiter is busy with another sent dish", () => {
    const flanLine: TabLine = {
      ...burgerLine,
      id: "line-6",
      lineNo: 6,
      name: "Flan",
      productId: "flan",
      menuItemId: "menu-item-flan",
      unitPriceGross: "4.00",
      state: "preparing",
      note: "cold",
    };
    const startedFlan = row("line-6", "Flan", "1.000", {
      workingOrderId: "wo-7",
      lineNo: 6,
      netAmount: "4.00",
      note: "cold",
      kitchen: { stationId: null, movable: false, state: "preparing", firedAt: sent },
    });
    const burgerAndFlanOffers = zoneOffers(
      {
        menus: diningMenus,
        products: [
          { ...coffee, id: "burger", menuItemId: "menu-item-burger", name: "Burger" },
          { ...coffee, id: "flan", menuItemId: "menu-item-flan", name: "Flan" },
        ].map((product) => ({ ...product, menuId: "menu-dinner" })),
      },
      null,
    );

    /** The burger's window open beside a started flan; each Change dish waits for the test's answer. */
    async function openBurgerBesideFlan() {
      const answers: Array<(reason: unknown) => void> = [];
      const opened = await openBurgerWindow({
        listZoneOffers: vi.fn().mockResolvedValue(burgerAndFlanOffers),
        readCurrentOrders: vi
          .fn()
          .mockResolvedValue({ ...sentBurger, ungrouped: [startedBurger, startedFlan] }),
        getTabLines: vi.fn().mockResolvedValue({
          lines: [{ ...burgerLine, state: "preparing", note: "no salt" }, flanLine],
          revision: 7,
        }),
        updateOrderLine: vi.fn(() => new Promise((_resolve, reject) => answers.push(reject))),
      });
      return { ...opened, answers };
    }

    async function openFlan(el: TillApp, screen: TillTableOrderScreen) {
      const dialog = await openSentWindow(el, screen, "line-6");
      const fields = dialog.querySelector<TillModifierPicker>("[data-sent-change-fields]")!;
      expect(fields.product!.name).toContain("Flan");
      return dialog;
    }

    it("says the burger's refusal on the banner when it lands while the flan's window is open", async () => {
      const { el, screen, answers } = await openBurgerBesideFlan();
      await changeNote(el, screen, "no onions");
      const flan = await openFlan(el, screen);

      answers[0]!({ code: "ticket.already_started", stationName: "Grill" });
      await flush(el);

      await expect
        .poll(() => banner(el)?.textContent ?? "")
        .toContain(
          fill(es["table.change_dish_started_void_named"], { dish: "Burger", name: "Grill" }),
        );
      expect(flan.open).toBe(true);
      expect(
        flan.querySelector<TillModifierPicker>("[data-sent-change-fields]")!.product!.name,
      ).toContain("Flan");
      expect((await windowSentence(flan)) ?? "").toBe("");
    });

    it("matches each refusal to its own change: the burger's in its window, then the flan's on the banner", async () => {
      const { el, screen, dialog, answers } = await openBurgerBesideFlan();
      await changeNote(el, screen, "no onions");
      await openFlan(el, screen);
      await changeNote(el, screen, "warm");
      expect(api.updateOrderLine).toHaveBeenCalledTimes(2);

      answers[0]!({ code: "ticket.already_started" });
      await flush(el);

      await expect.poll(() => windowSentence(dialog)).toBe(started.es);
      expect((await noteBox(screen)).value).toBe("no onions");
      expect(banner(el)).toBeNull();

      answers[1]!({ code: "ticket.already_started" });
      await flush(el);

      await expect
        .poll(() => banner(el)?.textContent ?? "")
        .toContain("Flan ya se está preparando y no se puede cambiar.");
      expect(banner(el)!.textContent).not.toContain("Usa Cancelar…");
      expect(await windowSentence(dialog)).toBe(started.es);
      expect((await noteBox(screen)).value).toBe("no onions");
    });
  });

  describe("an answer that arrives after the waiter has moved to another table", () => {
    // Another zone, so its open reads offers and can be held or refused by the test.
    const otherTable: TableState = {
      ...openTable,
      id: "t3",
      label: "3",
      shortName: "3",
      zoneId: "z2",
      party: {
        ...openTable.party!,
        kitchenNote: {
          scope: { partyId: "v-3" },
          note: null,
          revision: 0,
          ownerRevision: openTable.party!.revision,
        },
        id: "v-3",
        openingBillId: "wo-8",
        tableIds: ["t3"],
      },
    };
    const otherLine: TabLine = { ...burgerLine, name: "Cake", state: "preparing" };

    /** Sends a change on table 2, then opens table 3 before the server answers it. */
    async function changeThenOpenTable3(table2: TableState = openTable) {
      let settle!: { resolve: (value: unknown) => void; reject: (reason: unknown) => void };
      const { el, screen } = await openBurgerTab({
        getTablesState: vi.fn().mockResolvedValue([table2, otherTable]),
        getTabLines: vi.fn((orderId: string) =>
          Promise.resolve({
            lines: [orderId === "wo-8" ? otherLine : burgerLine],
            revision: orderId === "wo-8" ? 2 : 7,
          }),
        ),
        updateOrderLine: vi.fn(
          () => new Promise((resolve, reject) => (settle = { resolve, reject })),
        ),
      });
      emit(screen, "change-line", change);
      await flush(el);
      emit(screen, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      await openFromFloor(el, otherTable);
      await flush(el);
      expect(tableOrder(el)!.orderId).toBe("wo-8");
      return { el, settle, reads: vi.mocked(api.getTabLines).mock.calls.length };
    }

    for (const locale of ["ca-ES", "ca-ES-valencia"])
      it.each([
        ["unconfirmed", new TypeError("Failed to fetch")],
        ["refused", { code: "ticket.already_started", stationName: "Grill" }],
      ] as const)(`keeps the saved name in a late %s change (${locale})`, async (_, error) => {
        const { el, settle } = await changeThenOpenTable3({
          ...openTable,
          label: "Interior 2",
          shortName: "P",
        });
        setLocale(locale);
        settle.reject(error);
        await flush(el);
        expect(banner(el)!.textContent).toContain("Burger (Interior 2).");
      });

    it("names the station when a change is refused after the waiter opens another table", async () => {
      const { el, settle, reads } = await changeThenOpenTable3();

      settle.reject({ code: "ticket.already_started", stationName: "Grill" });
      await flush(el);

      expect(banner(el)!.textContent!.trim()).toBe(
        fill(t("table.change_not_saved"), {
          line: "Burger",
          table: "2",
          reason: fill(t("table.change_dish_started_void_named"), {
            dish: "Burger",
            name: "Grill",
          }),
        }),
      );
      expect(banner(el)!.textContent).not.toContain("Cake");
      await flush(el);
      expect(cancelDialog(el)).toBeNull();
      expect(tableOrder(el)!.revision).toBe(2);
      expect(api.getTabLines).toHaveBeenCalledTimes(reads);
    });

    it("says it cannot tell whether the change was saved when the server did not answer", async () => {
      const { el, settle } = await changeThenOpenTable3();

      settle.reject(new TypeError("Failed to fetch"));
      await flush(el);

      expect(banner(el)!.textContent).toContain(
        "El servidor no ha respondido a tu cambio en Burger de 2. Puede que se haya guardado.",
      );
    });

    it("says the change was not saved, in general words, when the failure names no reason", async () => {
      const { el, settle } = await changeThenOpenTable3();

      settle.reject(new Error("unexpected"));
      await flush(el);

      expect(banner(el)!.textContent).toContain(
        "Tu cambio en Burger de 2 no se ha guardado. No se pudo completar la solicitud. Inténtalo de nuevo.",
      );
    });

    const terrace: TableState = {
      ...openTable,
      today: {
        placement: { x: 0, y: 0, width: 2, height: 2, shape: "rect", rotation: 0 },
        seats: 4,
        fixed: false,
        takenOff: false,
        joinId: null,
        joinSeats: null,
        zoneRevision: 1,
        name: "Terrace",
      },
    };

    it("names the old table by its name for today when the change was refused", async () => {
      const { el, settle } = await changeThenOpenTable3(terrace);

      settle.reject(new Error("unexpected"));
      await flush(el);

      expect(banner(el)!.textContent).toContain(
        "Tu cambio en Burger de Terrace no se ha guardado. No se pudo completar la solicitud. Inténtalo de nuevo.",
      );
    });

    it("names the old table exactly as typed when its name spells the reason's slot", async () => {
      const { el, settle } = await changeThenOpenTable3({
        ...terrace,
        today: { ...terrace.today!, name: "Terrace {reason}" },
      });

      settle.reject(new Error("unexpected"));
      await flush(el);

      expect(banner(el)!.textContent).toContain(
        fill(t("table.change_not_saved"), {
          line: "Burger",
          table: "Terrace {reason}",
          reason: codeMessage("server.internal"),
        }),
      );
    });

    it("names the old table by its name for today when the server did not answer", async () => {
      const { el, settle } = await changeThenOpenTable3(terrace);

      settle.reject(new TypeError("Failed to fetch"));
      await flush(el);

      expect(banner(el)!.textContent).toContain(
        "El servidor no ha respondido a tu cambio en Burger de Terrace. Puede que se haya guardado.",
      );
    });

    it("says nothing when the change was saved", async () => {
      const { el, settle, reads } = await changeThenOpenTable3();

      settle.resolve({ revision: 8, party: null });
      await flush(el);

      expect(banner(el)).toBeNull();
      expect(tableOrder(el)!.revision).toBe(2);
      expect(api.getTabLines).toHaveBeenCalledTimes(reads);
    });

    /** Sends a change on table 2 and goes back to the floor; the server's answer and table 3's
     * offers are each settled by the test. */
    async function changeThenLeave(overrides: Record<string, unknown> = {}) {
      let settle!: { resolve: (value: unknown) => void; reject: (reason: unknown) => void };
      let releaseOffers: () => void = () => undefined;
      const { el, screen } = await openBurgerTab({
        getTablesState: vi.fn().mockResolvedValue([openTable, otherTable]),
        getTabLines: vi.fn((orderId: string) =>
          Promise.resolve({
            lines: [orderId === "wo-8" ? otherLine : burgerLine],
            revision: orderId === "wo-8" ? 2 : 7,
          }),
        ),
        updateOrderLine: vi.fn(
          () => new Promise((resolve, reject) => (settle = { resolve, reject })),
        ),
        listZoneOffers: vi
          .fn()
          .mockResolvedValueOnce(burgerOffers)
          .mockImplementation(
            () => new Promise((resolve) => (releaseOffers = () => resolve(burgerOffers))),
          ),
        ...overrides,
      });
      emit(screen, "change-line", change);
      await flush(el);
      emit(screen, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      return {
        el,
        settle: () => settle,
        release: () => releaseOffers(),
        reads: vi.mocked(api.getTabLines).mock.calls.length,
      };
    }

    const startedRefusal =
      "Tu cambio en Burger de 2 no se ha guardado. Burger ya se está preparando y no se puede cambiar.";

    it("names the refused change, and offers nothing on the next table, when the refusal lands while that table is still opening", async () => {
      const { el, settle, release, reads } = await changeThenLeave();
      await openFromFloor(el, otherTable);

      settle().reject({ code: "ticket.already_started" });
      await flush(el);
      release();
      await flush(el);
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-8");
      await flush(el);
      expect(cancelDialog(el)).toBeNull();
      expect(banner(el)!.textContent).toContain(startedRefusal);
      expect(tableOrder(el)!.revision).toBe(2);
      expect(vi.mocked(api.getTabLines).mock.calls.slice(reads)).toEqual([["wo-8"]]);
    });

    it("keeps the named refusal that landed on the floor once the waiter opens another table", async () => {
      const { el, settle, release, reads } = await changeThenLeave();

      settle().reject({ code: "ticket.already_started" });
      await flush(el);
      expect(banner(el)!.textContent).toContain(startedRefusal);
      await openFromFloor(el, otherTable);
      release();
      await flush(el);
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-8");
      expect(banner(el)!.textContent).toContain(startedRefusal);
      await flush(el);
      expect(cancelDialog(el)).toBeNull();
      expect(vi.mocked(api.getTabLines).mock.calls.slice(reads)).toEqual([["wo-8"]]);
    });

    it("keeps the named refusal on screen when the waiter goes back to the floor again", async () => {
      const { el, settle } = await changeThenOpenTable3();
      settle.reject({ code: "ticket.already_started" });
      await flush(el);

      emit(tableOrder(el)!, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);

      expect(tableOrder(el)).toBeNull();
      expect(banner(el)!.textContent).toContain(startedRefusal);
    });

    it("names the refused change on a handheld, which leaves the order through its Floor tab, while the next table is opening", async () => {
      let settle!: { reject: (reason: unknown) => void };
      let releaseOffers!: () => void;
      const { el } = await mountApp({
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "h1", formFactor: "pos" }),
        getTablesState: vi.fn().mockResolvedValue([openTable, otherTable]),
        getTabLines: vi.fn((orderId: string) =>
          Promise.resolve({
            lines: [orderId === "wo-8" ? otherLine : burgerLine],
            revision: orderId === "wo-8" ? 2 : 7,
          }),
        ),
        updateOrderLine: vi.fn(() => new Promise((_resolve, reject) => (settle = { reject }))),
        listZoneOffers: vi
          .fn()
          .mockResolvedValueOnce(burgerOffers)
          .mockImplementation(
            () => new Promise((resolve) => (releaseOffers = () => resolve(burgerOffers))),
          ),
        smallScreen: true,
      });
      await logIn(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      await openFromFloor(el, openTable);
      await flush(el);
      emit(tableOrder(el)!, "change-line", change);
      await flush(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      await openFromFloor(el, otherTable);

      settle.reject({ code: "ticket.already_started" });
      await flush(el);
      releaseOffers();
      await flush(el);
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-8");
      await flush(el);
      expect(cancelDialog(el)).toBeNull();
      expect(banner(el)!.textContent).toContain(startedRefusal);
    });

    /** `fromWindow`: the change is pressed in the started burger's Sent window, not handed to the
     * app as an event. */
    async function changeOnFormFactor(
      formFactor: FormFactor,
      overrides: Record<string, unknown> = {},
      fromWindow = false,
    ) {
      let settle!: { resolve: (value: unknown) => void; reject: (reason: unknown) => void };
      let releaseOffers: () => void = () => undefined;
      const { el } = await mountApp({
        getDeviceZones: vi
          .fn()
          .mockResolvedValue(
            deviceZonesFixture(undefined, ["z1"], formFactor === "till" ? "profile" : null),
          ),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "h1", formFactor: "pos" }),
        getTablesState: vi.fn().mockResolvedValue([openTable, otherTable]),
        getTabLines: vi.fn((orderId: string) =>
          Promise.resolve({
            lines: [orderId === "wo-8" ? otherLine : burgerLine],
            revision: orderId === "wo-8" ? 2 : 7,
          }),
        ),
        updateOrderLine: vi.fn(
          () => new Promise((resolve, reject) => (settle = { resolve, reject })),
        ),
        listZoneOffers: vi
          .fn()
          .mockResolvedValueOnce(burgerOffers)
          .mockImplementation(
            () => new Promise((resolve) => (releaseOffers = () => resolve(burgerOffers))),
          ),
        ...overrides,
        smallScreen: formFactor !== "till",
      });
      await logIn(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      await openFromFloor(el, openTable);
      await flush(el);
      const screen = tableOrder(el)!;
      if (fromWindow) {
        await openSentWindow(el, screen, "line-5");
        await changeNote(el, screen, "no onions");
      } else emit(screen, "change-line", change);
      await flush(el);
      return {
        el,
        screen,
        settle: () => settle,
        release: () => releaseOffers(),
        reads: () => vi.mocked(api.getTabLines).mock.calls.length,
      };
    }

    it("names the refusal that lands while a handheld shows its Floor tab, and keeps it when another table opens", async () => {
      const { el, settle, release, reads } = await changeOnFormFactor(phoneFormFactor);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      const readsOnLeaving = reads();

      settle().reject({ code: "ticket.already_started" });
      await flush(el);
      expect(banner(el)!.textContent).toContain(startedRefusal);
      expect(reads()).toBe(readsOnLeaving);
      await openFromFloor(el, otherTable);
      release();
      await flush(el);
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-8");
      expect(banner(el)!.textContent).toContain(startedRefusal);
      await flush(el);
      expect(cancelDialog(el)).toBeNull();
    });

    it("names the refusal that lands after a till closes the table's view by selecting another tab", async () => {
      const { el, settle, reads } = await changeOnFormFactor(tillFormFactor);
      emit(shell(el), "screen-select", { screen: "counter" });
      await flush(el);
      expect(tableOrder(el)).toBeNull();
      const readsOnLeaving = reads();

      settle().reject({ code: "ticket.already_started" });
      await flush(el);

      expect(banner(el)!.textContent).toContain(startedRefusal);
      expect(reads()).toBe(readsOnLeaving);
    });

    it("shows the refusal in the dish's window while staff stay on the handheld order", async () => {
      const { el, screen, settle } = await changeOnFormFactor(
        phoneFormFactor,
        {
          readCurrentOrders: vi.fn().mockResolvedValue(sentBurger),
          getTabLines: vi.fn().mockResolvedValue({
            lines: [{ ...burgerLine, state: "preparing", note: "no salt" }],
            revision: 7,
          }),
        },
        true,
      );
      settle().reject({ code: "ticket.already_started" });
      await flush(el);

      const dialog = screen.shadowRoot!.querySelector<WtDialog>("[data-sent-line-dialog]")!;
      await expect.poll(() => windowSentence(dialog)).toBe(started.es);
      expect(dialog.open).toBe(true);
      expect((await noteBox(screen)).value).toBe("no onions");
      expect(banner(el)).toBeNull();
    });

    it("does not say a refusal the window already showed again once a handheld goes to its Floor tab and back", async () => {
      const { el, screen, settle } = await changeOnFormFactor(
        phoneFormFactor,
        {
          readCurrentOrders: vi.fn().mockResolvedValue(sentBurger),
          getTabLines: vi.fn().mockResolvedValue({
            lines: [{ ...burgerLine, state: "preparing", note: "no salt" }],
            revision: 7,
          }),
        },
        true,
      );
      settle().reject({ code: "ticket.already_started" });
      await flush(el);
      const dialog = screen.shadowRoot!.querySelector<WtDialog>("[data-sent-line-dialog]")!;
      await expect.poll(() => windowSentence(dialog)).toBe(started.es);
      await closeDiscarding(el, screen, dialog);

      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      openTestTable(el);
      await flush(el);
      await flush(el);

      expect(tableOrder(el)).not.toBe(screen);
      expect(banner(el)).toBeNull();
    });

    it("names the refusal that lands while narrow POS opens another table from the same tab", async () => {
      const { el, settle, release } = await changeOnFormFactor(phoneFormFactor);
      expect(tableOrder(el)).not.toBeNull();
      emit(tableOrder(el)!, "open-table", {
        tableId: otherTable.id,
        seated: otherTable.hasOpenTab,
      });
      await flush(el);

      settle().reject({ code: "ticket.already_started" });
      await flush(el);
      release();
      await flush(el);
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-8");
      await flush(el);
      expect(cancelDialog(el)).toBeNull();
      expect(banner(el)!.textContent).toContain(startedRefusal);
    });

    it("keeps the named refusal when the next table's menus then fail to load", async () => {
      const { el, settle } = await changeThenLeave({
        listZoneOffers: vi
          .fn()
          .mockResolvedValueOnce(burgerOffers)
          .mockRejectedValue(new Error("offers down")),
      });
      settle().reject({ code: "ticket.already_started" });
      await flush(el);

      await openFromFloor(el, otherTable);
      await flush(el);

      expect(banner(el)!.textContent).toContain(startedRefusal);
    });

    it("leaves the table out of the message when the floor no longer lists the changed order's table", async () => {
      const { el, settle } = await changeThenLeave({
        getTablesState: vi
          .fn()
          .mockResolvedValueOnce([openTable, otherTable])
          .mockResolvedValue([otherTable]),
      });

      settle().reject({ code: "ticket.already_started" });
      await flush(el);

      expect(banner(el)!.textContent!.trim()).toBe(
        "Tu cambio en Burger no se ha guardado. Burger ya se está preparando y no se puede cambiar.",
      );
    });

    it("leaves the table out of the unanswered message too", async () => {
      const { el, settle } = await changeThenLeave({
        getTablesState: vi
          .fn()
          .mockResolvedValueOnce([openTable, otherTable])
          .mockResolvedValue([otherTable]),
      });

      settle().reject(new TypeError("Failed to fetch"));
      await flush(el);

      expect(banner(el)!.textContent!.trim()).toBe(
        "El servidor no ha respondido a tu cambio en Burger. Puede que se haya guardado.",
      );
    });

    it("also says the next table did not open when its menus fail to load under the named refusal", async () => {
      const { el, settle } = await changeThenLeave({
        listZoneOffers: vi
          .fn()
          .mockResolvedValueOnce(burgerOffers)
          .mockRejectedValue(new Error("offers down")),
      });
      settle().reject({ code: "ticket.already_started" });
      await flush(el);

      await openFromFloor(el, otherTable);
      await flush(el);

      const text = banner(el)!.textContent!;
      expect(text).toContain(startedRefusal);
      expect(text).toContain(t("table.error"));
    });

    it("shows the named refusal and the failed open as two visibly separate messages", async () => {
      const { el, settle } = await changeThenLeave({
        listZoneOffers: vi
          .fn()
          .mockResolvedValueOnce(burgerOffers)
          .mockRejectedValue(new Error("offers down")),
      });
      settle().reject({ code: "ticket.already_started" });
      await flush(el);
      await openFromFloor(el, otherTable);
      await flush(el);

      await expect
        .poll(() => banner(el)?.querySelector(".error-part")?.checkVisibility())
        .toBe(true);
      const parts = [...banner(el)!.querySelectorAll<HTMLElement>(".error-part")];
      expect(parts.map((part) => part.textContent!.trim())).toEqual([
        startedRefusal,
        t("table.error"),
      ]);
      const second = getComputedStyle(parts[1]!);
      expect(second.display).toBe("block");
      expect(parseFloat(second.borderTopWidth)).toBeGreaterThan(0);
      expect(parseFloat(second.paddingTop)).toBeGreaterThan(0);
      expect(parseFloat(second.marginTop)).toBeGreaterThan(0);
    });

    it("drops the failed open from the banner, and keeps the named refusal, when the waiter tries a table again", async () => {
      let offersUp = true;
      const { el, settle } = await changeThenLeave({
        listZoneOffers: vi.fn(() =>
          offersUp ? Promise.resolve(burgerOffers) : Promise.reject(new Error("offers down")),
        ),
      });
      offersUp = false;
      settle().reject({ code: "ticket.already_started" });
      await flush(el);
      await openFromFloor(el, otherTable);
      await flush(el);
      expect(banner(el)!.textContent).toContain(t("table.error"));

      offersUp = true;
      await openFromFloor(el, otherTable);
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-8");
      const text = banner(el)!.textContent!;
      expect(text).toContain(startedRefusal);
      expect(text).not.toContain(t("table.error"));
    });

    it("ignores the prior operator's late refusal after logout, and reads nothing again", async () => {
      const { el, settle, reads } = await changeOnFormFactor(tillFormFactor);
      emit(shell(el), "logout");
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull();
      const readsOnLeaving = reads();

      settle().reject({ code: "ticket.already_started" });
      await flush(el);

      expect(banner(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull();
      expect(reads()).toBe(readsOnLeaving);
    });
  });

  describe("an answer that arrives once the waiter is back on the same order", () => {
    // Another zone, so its open reads offers and can be held or refused by the test.
    const otherTable: TableState = {
      ...openTable,
      id: "t3",
      label: "3",
      shortName: "3",
      zoneId: "z2",
      party: {
        ...openTable.party!,
        kitchenNote: {
          scope: { partyId: "v-3" },
          note: null,
          revision: 0,
          ownerRevision: openTable.party!.revision,
        },
        id: "v-3",
        openingBillId: "wo-8",
        tableIds: ["t3"],
      },
    };
    const noted: TabLine = { ...burgerLine, note: "no onions" };

    async function changeHeld(formFactor: FormFactor, overrides: Record<string, unknown> = {}) {
      let settle!: { resolve: (value: unknown) => void; reject: (reason: unknown) => void };
      let releaseOffers: () => void = () => undefined;
      let isSaved = false;
      const { el } = await mountApp({
        getDeviceZones: vi
          .fn()
          .mockResolvedValue(
            deviceZonesFixture(undefined, ["z1"], formFactor === "till" ? "profile" : null),
          ),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "h1", formFactor: "pos" }),
        getTablesState: vi.fn().mockResolvedValue([openTable, otherTable]),
        getTabLines: vi.fn((orderId: string) =>
          Promise.resolve(
            orderId === "wo-8"
              ? { lines: [{ ...burgerLine, name: "Cake" }], revision: 2 }
              : isSaved
                ? { lines: [noted], revision: 8 }
                : { lines: [burgerLine], revision: 7 },
          ),
        ),
        updateOrderLine: vi.fn(
          () => new Promise((resolve, reject) => (settle = { resolve, reject })),
        ),
        listZoneOffers: vi
          .fn()
          .mockResolvedValueOnce(burgerOffers)
          .mockImplementation(
            () => new Promise((resolve) => (releaseOffers = () => resolve(burgerOffers))),
          ),
        ...overrides,
        smallScreen: formFactor !== "till",
      });
      await logIn(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      await openFromFloor(el, openTable);
      await flush(el);
      emit(tableOrder(el)!, "change-line", change);
      await flush(el);
      return {
        el,
        settle: () => settle,
        saved: () => (isSaved = true),
        release: () => releaseOffers(),
        reads: () => vi.mocked(api.getTabLines).mock.calls.length,
      };
    }

    it("takes the saved revision and reads the order again after a handheld goes to its Floor tab and back", async () => {
      const { el, settle, saved, reads } = await changeHeld(phoneFormFactor);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      await openFromFloor(el, openTable);
      const readsBack = reads();

      saved();
      settle().resolve({ revision: 8, party: null });
      await flush(el);

      expect(reads()).toBe(readsBack + 1);
      expect(tableOrder(el)!.revision).toBe(8);
      expect(tableOrder(el)!.lines[0]!.note).toBe("no onions");
      expect(banner(el)).toBeNull();
    });

    it("says the kitchen has started the line on the banner after a handheld goes to its Floor tab and back, which draws its screen afresh", async () => {
      const { el, settle, reads } = await changeHeld(phoneFormFactor);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      await openFromFloor(el, openTable);
      const readsBack = reads();

      settle().reject({ code: "ticket.already_started" });
      await flush(el);

      const text = banner(el)!.textContent!;
      expect(text).not.toContain("Tu cambio");
      expect(text).toContain("Burger ya se está preparando y no se puede cambiar.");
      expect(text).not.toContain("Usa Cancelar…");
      expect(reads()).toBe(readsBack + 1);
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      expect(tableOrder(el)!.changeRefusal).toBeNull();
      await flush(el);
      expect(cancelDialog(el)).toBeNull();
    });

    it("takes the saved revision after a till goes back to the floor and opens the same table again", async () => {
      const { el, settle, saved, release, reads } = await changeHeld(tillFormFactor);
      emit(tableOrder(el)!, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      await openFromFloor(el, openTable);
      release();
      await flush(el);
      await flush(el);
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      const readsBack = reads();

      saved();
      settle().resolve({ revision: 8, party: null });
      await flush(el);

      expect(reads()).toBe(readsBack + 1);
      expect(tableOrder(el)!.revision).toBe(8);
      expect(banner(el)).toBeNull();
    });

    it("takes the saved revision when narrow POS fails to open another table and leaves the order on screen", async () => {
      const { el, settle, saved, reads } = await changeHeld(phoneFormFactor, {
        listZoneOffers: vi
          .fn()
          .mockResolvedValueOnce(burgerOffers)
          .mockRejectedValue(new Error("offers down")),
      });
      expect(tableOrder(el)).not.toBeNull();
      emit(tableOrder(el)!, "open-table", {
        tableId: otherTable.id,
        seated: otherTable.hasOpenTab,
      });
      await flush(el);
      await flush(el);
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      const readsBefore = reads();

      saved();
      settle().resolve({ revision: 8, party: null });
      await flush(el);

      expect(reads()).toBe(readsBefore + 1);
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      expect(tableOrder(el)!.revision).toBe(8);
      expect(tableOrder(el)!.lines[0]!.note).toBe("no onions");
    });

    it("reads the order again at once when the change is saved while a till is reopening the same table", async () => {
      const { el, settle, saved, release, reads } = await changeHeld(tillFormFactor);
      emit(tableOrder(el)!, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      await openFromFloor(el, openTable);
      const readsBefore = reads();

      saved();
      settle().resolve({ revision: 8, party: null });
      await flush(el);
      expect(reads()).toBe(readsBefore + 1);

      release();
      await flush(el);
      await flush(el);
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      expect(tableOrder(el)!.revision).toBe(8);
    });

    it("names the refusal when a handheld goes back to the order while another table is still opening", async () => {
      const { el, settle, release } = await changeHeld(phoneFormFactor);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      await openFromFloor(el, otherTable);
      await flush(el);
      expect(tableOrder(el)!.orderId).toBe("wo-7");

      settle().reject({ code: "ticket.already_started" });
      await flush(el);
      release();
      await flush(el);
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-8");
      await flush(el);
      expect(cancelDialog(el)).toBeNull();
      expect(banner(el)!.textContent).toContain("Tu cambio en Burger de 2 no se ha guardado.");
    });
  });

  it("shows the table the waiter opened, not the lines of an earlier order whose read answers later", async () => {
    const otherTable: TableState = {
      ...openTable,
      id: "t3",
      label: "3",
      shortName: "3",
      party: {
        ...openTable.party!,
        kitchenNote: {
          scope: { partyId: "v-3" },
          note: null,
          revision: 0,
          ownerRevision: openTable.party!.revision,
        },
        id: "v-3",
        openingBillId: "wo-8",
        tableIds: ["t3"],
      },
    };
    const otherLine: TabLine = { ...burgerLine, name: "Cake", state: "preparing" };
    let finishReload!: () => void;
    const getTabLines = vi
      .fn()
      .mockResolvedValueOnce({ lines: [burgerLine], revision: 7 })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishReload = () =>
              resolve({
                lines: [{ ...burgerLine, note: "no onions", changesAfterSending: "never" }],
                revision: 8,
              });
          }),
      )
      .mockResolvedValue({ lines: [otherLine], revision: 2 });
    const { el, screen } = await openBurgerTab({
      getTablesState: vi.fn().mockResolvedValue([openTable, otherTable]),
      getTabLines,
      updateOrderLine: vi.fn().mockResolvedValue({ revision: 8, party: null }),
    });

    emit(screen, "change-line", change);
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    await openFromFloor(el, otherTable);
    await flush(el);
    finishReload();
    await flush(el);

    expect(getTabLines.mock.calls.map(([orderId]) => orderId)).toEqual(["wo-7", "wo-7", "wo-8"]);
    expect(tableOrder(el)!.orderId).toBe("wo-8");
    expect(tableOrder(el)!.lines.map((line) => line.name)).toEqual(["Cake"]);
    expect(tableOrder(el)!.revision).toBe(2);
    expect(tableOrder(el)!.lines.map((line) => line.changesAfterSending)).toEqual([
      "held-or-waiting",
    ]);
  });

  it("keeps the opened table's lines when an earlier order's read fails after them", async () => {
    const otherTable: TableState = {
      ...openTable,
      id: "t3",
      label: "3",
      shortName: "3",
      party: {
        ...openTable.party!,
        kitchenNote: {
          scope: { partyId: "v-3" },
          note: null,
          revision: 0,
          ownerRevision: openTable.party!.revision,
        },
        id: "v-3",
        openingBillId: "wo-8",
        tableIds: ["t3"],
      },
    };
    const otherLine: TabLine = { ...burgerLine, name: "Cake", state: "preparing" };
    let failReload!: () => void;
    const getTabLines = vi
      .fn()
      .mockResolvedValueOnce({ lines: [burgerLine], revision: 7 })
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            failReload = () => reject(new TypeError("Failed to fetch"));
          }),
      )
      .mockResolvedValue({ lines: [otherLine], revision: 2 });
    const { el, screen } = await openBurgerTab({
      getTablesState: vi.fn().mockResolvedValue([openTable, otherTable]),
      getTabLines,
      updateOrderLine: vi.fn().mockResolvedValue({ revision: 8, party: null }),
    });

    emit(screen, "change-line", change);
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    await openFromFloor(el, otherTable);
    await flush(el);
    failReload();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-8");
    expect(tableOrder(el)!.lines.map((line) => line.name)).toEqual(["Cake"]);
  });

  it("hands the next table's screen no refusal when the waiter moves to another table while the refused line reloads", async () => {
    const otherTable: TableState = {
      ...openTable,
      id: "t3",
      label: "3",
      shortName: "3",
      party: {
        ...openTable.party!,
        kitchenNote: {
          scope: { partyId: "v-3" },
          note: null,
          revision: 0,
          ownerRevision: openTable.party!.revision,
        },
        id: "v-3",
        openingBillId: "wo-8",
        tableIds: ["t3"],
      },
    };
    const otherLine: TabLine = { ...burgerLine, name: "Cake", state: "preparing" };
    let finishReload!: () => void;
    const getTabLines = vi
      .fn()
      .mockResolvedValueOnce({ lines: [burgerLine], revision: 7 })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishReload = () => resolve({ lines: [otherLine], revision: 7 });
          }),
      )
      .mockResolvedValue({ lines: [otherLine], revision: 2 });
    const { el, screen } = await openBurgerTab({
      getTablesState: vi.fn().mockResolvedValue([openTable, otherTable]),
      getTabLines,
      updateOrderLine: vi.fn().mockRejectedValue({ code: "ticket.already_started" }),
    });

    emit(screen, "change-line", change);
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    await openFromFloor(el, otherTable);
    await flush(el);
    finishReload();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-8");
    await flush(el);
    expect(tableOrder(el)!.changeRefusal).toBeNull();
    expect(cancelDialog(el)).toBeNull();
  });

  it("says a raised dish not sold by the unit cannot keep its extras, not the generic table error", async () => {
    const { el, screen } = await openBurgerTab({
      updateOrderLine: vi.fn().mockRejectedValue({
        code: "extras.unsupported_product",
        status: 400,
        productId: "p-burger",
        soldBy: "fraction",
      }),
    });

    emit(screen, "change-line", { ...change, patch: { quantity: "2" } });
    await flush(el);

    expect(api.updateOrderLine).toHaveBeenCalledWith(
      "wo-7",
      5,
      { quantity: "2" },
      7,
      { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
      undefined,
    );
    expect(banner(el)!.textContent).toContain(codeMessage("extras.unsupported_product"));
    expect(banner(el)!.textContent).not.toContain(t("table.error"));
  });

  it("asks the waiter to keep the original quantity after last orders", async () => {
    const { el, screen } = await openBurgerTab({
      updateOrderLine: vi.fn().mockRejectedValue({ code: "menu_period.last_orders", status: 409 }),
    });

    emit(screen, "change-line", { ...change, patch: { quantity: "2" } });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("menu_period.last_orders"));
    expect(tableOrder(el)!.lines[0]!.quantity).toBe(burgerLine.quantity);
  });

  it("says a raise adding too many of one dish is refused in its own words, not the generic table error", async () => {
    const { el, screen } = await openBurgerTab({
      updateOrderLine: vi.fn().mockRejectedValue({ code: "tab.portions_too_many", status: 400 }),
    });

    emit(screen, "change-line", { ...change, patch: { quantity: "101" } });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("tab.portions_too_many"));
    expect(banner(el)!.textContent).not.toContain(t("table.error"));
  });

  it("names the station in the banner and reloads the sent item's actions", async () => {
    const { el, screen } = await openBurgerTab({
      updateOrderLine: vi
        .fn()
        .mockRejectedValue({ code: "ticket.already_fired", stationName: "Grill" }),
    });
    const reads = vi.mocked(api.getTabLines).mock.calls.length;

    emit(screen, "change-line", change);
    await flush(el);

    expect(banner(el)!.textContent).toContain(
      fill(es["table.change_dish_fired_void_named"], { dish: "Burger", name: "Grill" }),
    );
    expect(api.getTabLines).toHaveBeenCalledTimes(reads + 1);
  });

  it.each([
    ["es-ES", "Burger ya se ha servido y no se puede cambiar."],
    ["en-GB", "Burger has already been served and can no longer be changed."],
  ])(
    "in %s, says a served dish cannot be changed and reloads the line's actions",
    async (locale, words) => {
      const { el } = await openBurgerTab({
        updateOrderLine: vi.fn().mockRejectedValue({ code: "ticket.already_served" }),
      });
      setLocale(locale);
      await flush(el);
      const reads = vi.mocked(api.getTabLines).mock.calls.length;

      emit(tableOrder(el)!, "change-line", change);
      await flush(el);

      expect(banner(el)!.textContent!.trim()).toBe(words);
      expect(api.getTabLines).toHaveBeenCalledTimes(reads + 1);
    },
  );

  const settle = (el: TillApp) => async () => {
    await flush(el);
    await flush(el);
  };

  it("cancels one of a line through the Cancel sheet with the quantity", async () => {
    const cancelItem = vi.fn().mockResolvedValue({ revision: 4 });
    const { el, screen } = await openBurgerTab({ cancelItem });

    await cancelThroughSheet(el, screen, "line-5", settle(el), "1");

    expect(cancelItem).toHaveBeenCalledWith(
      "v-2",
      "line-5",
      expect.objectContaining({ outcome: "remove_charge", quantity: "1" }),
      expect.anything(),
    );
    expect(api.updateOrderLine).not.toHaveBeenCalled();
  });

  it("says adjustment.quantity_invalid on the Cancel sheet until the count changes", async () => {
    const cancelItem = vi.fn().mockRejectedValue({ code: "adjustment.quantity_invalid" });
    const { el, screen } = await openBurgerTab({ cancelItem });

    await cancelThroughSheet(el, screen, "line-5", settle(el), "1");

    await cancelDialog(el)!.updateComplete;
    const message = () =>
      sheetRefusal(cancelDialog(el)!.shadowRoot!.querySelector("wt-step-sheet")!);
    expect(message()).toBe(codeMessage("adjustment.quantity_invalid"));
    const stepper = cancelDialog(el)!
      .shadowRoot!.querySelector("wt-count-row")!
      .shadowRoot!.querySelector("wt-stepper")!;
    await stepper.updateComplete;
    await userEvent.click(stepper.shadowRoot!.querySelector<HTMLElement>('[data-step="1"]')!);
    await settle(el)();
    await cancelDialog(el)!.updateComplete;
    expect(message()).toBe("");
  });
});

describe("till-app table ordering: paying the tab", () => {
  it("files the tab once when pay-tab fires again while the first payment is in flight", async () => {
    let settle!: (result: TillSaleResult) => void;
    const recordSale = vi.fn(() => new Promise<TillSaleResult>((resolve) => (settle = resolve)));
    const { el } = await mountApp({ recordSale });
    const screen = await toTableOrder(el);

    emit(screen, "pay-tab", { method: "cash", amount: "3.00" });
    emit(screen, "pay-tab", { method: "cash", amount: "3.00" });
    await flush(el);
    expect(recordSale).toHaveBeenCalledOnce();

    settle(saleResult);
    await flush(el);
    expect(ticket(el)).not.toBeNull();
    expect(recordSale).toHaveBeenCalledOnce();
  });

  it("says the sale is unconfirmed when paying the tab gets no answer", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const screen = await toTableOrder(el);

    emit(screen, "pay-tab", { method: "cash", amount: "3.00" });
    await flush(el);

    const text = banner(el)!.textContent!;
    expect(text).toContain(t("sale.unconfirmed"));
    expect(text).not.toContain(t("sale.error"));
    expect(ticket(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("says the operator may not take payments when paying the tab is refused the payment permission", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({
        code: "authorization.not_permitted",
        status: 403,
        permission: "payment.take",
      }),
    });
    const screen = await toTableOrder(el);

    emit(screen, "pay-tab", { method: "cash", amount: "3.00" });
    await flush(el);

    const text = banner(el)!.textContent!;
    expect(text).toContain(t("take_payment.not_permitted"));
    expect(text).not.toContain(t("sale.error"));
    expect(ticket(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("says the bill is over the simplified-invoice limit, naming the limit, when paying the tab is refused for it", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({
        code: "sale.total_exceeds_simplified_limit",
        total: "3150.00",
        limit: "3010.00",
        status: 409,
      }),
    });
    const screen = await toTableOrder(el);

    emit(screen, "pay-tab", { method: "cash", amount: "3.00" });
    await flush(el);

    const text = banner(el)!.textContent!;
    expect(text).toBe(
      t("sale.over_simplified_limit").replace("{amount}", () =>
        formatMoney("3010.00", currentLocale()),
      ),
    );
    expect(text).toContain("3010,00");
    expect(ticket(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("says the department needs a tax-agency description when paying the tab is refused for it", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({
        code: "department.operation_description_required",
        departmentId: "143d2fc1-2e8b-4a1f-8ca6-12cd8a1fd63c",
        status: 409,
      }),
    });
    const screen = await toTableOrder(el);

    emit(screen, "pay-tab", { method: "cash", amount: "3.00" });
    await flush(el);

    const text = banner(el)!.textContent!;
    expect(text).toContain(codeMessage("department.operation_description_required"));
    expect(text).not.toContain(t("sale.error"));
    expect(ticket(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
  });
});

describe("till-app table ordering: what Pay sends", () => {
  type Stepper = HTMLElement & { value: string; updateComplete: Promise<unknown> };
  const tableWith = (guestCount: number, billCount: number): TableState => ({
    ...openTable,
    party: { ...openTable.party!, guestCount, billCount },
  });
  const bill = (overrides: Partial<PartyBill> = {}): PartyBill => ({
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId: "wo-7",
    revision: 0,
    invoiceType: "F2",
    recipient: null,
    partyId: "v-2",
    label: null,
    billNumber: 1,
    billName: null,
    status: "open",
    total: "3.00",
    outstanding: "3.00",
    hasPayments: false,
    receiptAvailable: false,
    ...overrides,
  });
  const pay = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "till-bill-pay-dialog, till-presented-pay-dialog",
    )!;
  const guests = (el: TillApp) => pay(el).shadowRoot!.querySelector<Stepper>('[name="guests"]');

  async function openTableWith(
    table: TableState,
    bills: PartyBill[] = [],
    formFactor: FormFactor = tillFormFactor,
  ) {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        formFactor: "pos",
        capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[],
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "h1", formFactor: "pos" }),
      getTablesState: vi.fn().mockResolvedValue([table]),
      getPartyBills: vi.fn().mockResolvedValue(bills),
      collectOrder: vi.fn().mockResolvedValue(saleResult),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(
          balanceOf({ workingOrderId: "wo-7", total: "3.00", outstanding: "3.00" }),
        ),
      previewBillPayment: vi.fn().mockResolvedValue(cash("3.00", "2.00")),
      takeBillPayment: vi.fn().mockResolvedValue(
        takenOf(
          { applied: "3.00", tendered: "5.00", change: "2.00" },
          {
            workingOrderId: "wo-7",
            total: "3.00",
            received: "3.00",
            outstanding: "0.00",
            status: "settled",
          },
          saleResult,
        ),
      ),
      smallScreen: formFactor !== "till",
    });
    await toTableOrder(el);
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    if (pay(el).localName === "till-bill-pay-dialog") {
      await handBackGuestBill(el);
      await typePay(el, "tendered", "5");
    }
    return el;
  }

  async function payCash(el: TillApp): Promise<void> {
    const panel = pay(el);
    if (panel.localName === "till-bill-pay-dialog")
      panel.shadowRoot!.querySelector<HTMLElement>("[data-pay-continue]")!.click();
    else {
      panel.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-cash]")!.click();
      await flush(el);
      const field = panel.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        "[data-cash-pay] wt-price-input[name=tendered]",
      )!;
      await field.updateComplete;
      const input = field.shadowRoot!.querySelector("input")!;
      input.value = "5";
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await flush(el);
      panel.shadowRoot!.querySelector<HTMLElement>("[data-cash-pay] [data-pay-continue]")!.click();
    }
    await flush(el);
  }

  it.each([
    ["phone", phoneFormFactor],
    ["till", tillFormFactor],
  ])(
    "a table of 4 on one open bill, on a %s, draws no guests field at Pay and sends no guests beside a bare tender",
    async (_device, formFactor) => {
      const el = await openTableWith(tableWith(4, 1), [bill()], formFactor);
      expect(pay(el).localName).toBe("till-bill-pay-dialog");
      const dialog = pay(el) as HTMLElementTagNameMap["till-bill-pay-dialog"];
      expect(dialog.handheld).toBe(formFactor !== "till");
      expect(guests(el)).toBeNull();

      await payCash(el);

      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.takeBillPayment).toHaveBeenCalledExactlyOnceWith(
        "wo-7",
        {
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: "5",
          applied: "3.00",
          tip: "0.00",
          submissionId: expect.any(String),
          expectedEdit: { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
          shownInvoice: null,
        },
        { signal: expect.any(AbortSignal) },
      );
      expect(vi.mocked(api.takeBillPayment).mock.calls[0]![1]).not.toHaveProperty("guestCount");
    },
  );

  it("a placed bill of a table of 4 draws no guests field at Pay and is collected with no guests beside a bare tender", async () => {
    const el = await openTableWith(tableWith(4, 1), [bill({ status: "placed" })]);
    expect(pay(el).localName).toBe("till-presented-pay-dialog");
    expect(guests(el)).toBeNull();

    await payCash(el);

    expect(api.recordSale).not.toHaveBeenCalled();
    const call = vi.mocked(api.collectOrder).mock.calls[0]!;
    expect(call[0]).toBe("wo-7");
    expect(call[1]).toStrictEqual({ method: "cash", amount: "5", owed: "3.00" });
  });

  it("a bill with a full invoice sends its shown invoice with the payment", async () => {
    const el = await openTableWith(tableWith(4, 1), [
      bill({
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Ana Morgan",
          address: "1 Main Street",
          countryCode: "ES",
        },
      }),
    ]);

    await payCash(el);

    expect(api.takeBillPayment).toHaveBeenCalledExactlyOnceWith(
      "wo-7",
      {
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "5",
        applied: "3.00",
        tip: "0.00",
        submissionId: expect.any(String),
        expectedEdit: { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
        shownInvoice: { taxId: "12345678Z" },
      },
      { signal: expect.any(AbortSignal) },
    );
  });
});

describe("till-app table ordering: logout while a request is waiting for the server", () => {
  it("stays on the lock screen when a new tab's answer arrives after the operator logged out", async () => {
    let answerOpenTab!: (tab: { tabId: string; orderNumber: number }) => void;
    const { el } = await mountApp({
      seatTable: vi.fn(
        () =>
          new Promise<{ tabId: string; orderNumber: number }>(
            (resolve) => (answerOpenTab = resolve),
          ),
      ),
    });
    await logIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await openFromFloor(el, { ...openTable, hasOpenTab: false });
    expect(api.seatTable).toHaveBeenCalledWith(openTable.id, null);

    emit(shell(el), "logout");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull();

    answerOpenTab({ tabId: "wo-new", orderNumber: 12 });
    await flush(el);
    await flush(el);

    expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-shell")).toBeNull();
    expect((el as unknown as { operatorName: string }).operatorName).toBe("");
  });

  it("stays locked when a tab payment's answer arrives after logout, and the next sign-in opens on the first tab, not that ticket", async () => {
    let settle!: (result: TillSaleResult) => void;
    const recordSale = vi.fn(() => new Promise<TillSaleResult>((resolve) => (settle = resolve)));
    const { el } = await mountApp({ recordSale });
    const screen = await toTableOrder(el);
    emit(screen, "pay-tab", { method: "cash", amount: "3.00" });
    await flush(el);
    emit(shell(el), "logout");
    await flush(el);

    settle(saleResult);
    await flush(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-shell")).toBeNull();

    await logIn(el);
    expect(shell(el).activeScreen).toBe("counter");
    expect(ticket(el)).toBeNull();
  });
});

describe("till-app table ordering: a menu published while a table is open", () => {
  it("reloads the table's offers, sends the round again once, and says why when that is refused too", async () => {
    const { el } = await mountApp({
      ...seatedFloor(),
      submitDraft: vi.fn().mockRejectedValue({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: "menu-lunch", liveVersionId: "v2" }],
      }),
    });
    const screen = await toTableOrder(el);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(1);

    const round = screen.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!.store;
    round.addProduct(
      screen.products.find((product) => product.menuItemId === "menu-item-soup-0")!,
      "1",
    );
    await flush(el);
    emit(screen, "submit-draft", {
      lines: [{ menuItemId: "menu-item-soup-0", quantity: "1" }],
      groups: [{ release: "fire", lineIndexes: [0] }],
      store: round,
      sent: round.lines,
    });
    await flush(el);
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledTimes(2);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(3);
    expect(api.listZoneOffers).toHaveBeenLastCalledWith(floorZone.id, {
      signal: expect.any(AbortSignal),
    });
    expect(banner(el)!.textContent).toContain(codeMessage("menu.version_changed"));
  });

  it("greys a table's sold-out dish at the next poll of the table's zone, without reloading", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const menuState = vi.fn(async (zoneId: string) => ({
        service: {
          open: true,
          zoneOpen: true,
          periodName: null,
          periodOccurrenceKey: null,
          keepOpen: null,
          closedZoneName: null,
        },
        menus: (zoneId === floorZone.id ? diningOffers : counterOffers).menus.map((menu) => ({
          menuId: menu.id,
          versionId: menu.versionId,
          orderable: menu.orderable,
          endedPeriodName: menu.endedPeriodName,
        })),
        unavailable: {
          products: ["lamb"],
          optionLabels: [],
        },
      }));
      const { el } = await mountApp({
        menuState,
        listDefaultZoneOffers: vi.fn().mockResolvedValue({
          ...counterOffers,
          context: { ...counterOffers.context, zoneId: "zone-counter" },
        }),
      });
      await toTableOrder(el);
      vi.advanceTimersByTime(15_000);
      await flush(el);
      await flush(el);

      expect(menuState.mock.calls.map((call) => call[0])).toEqual(["zone-counter", floorZone.id]);
      const lamb = tableOrder(el)!.products.find((product) => product.id === "lamb")!;
      expect(lamb.available).toBe(false);
      expect(api.listZoneOffers).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it("reloads a table's offers when the poll names a new version of a menu in the table's zone", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const republished = {
        ...diningOffers,
        menus: diningOffers.menus
          .filter((menu) => menu.id === "menu-dinner")
          .map((menu) => ({ ...menu, versionId: "v2" })),
        offers: diningOffers.offers.filter((offer) => offer.menuId === "menu-dinner"),
      };
      const listZoneOffers = vi
        .fn()
        .mockResolvedValueOnce(diningOffers)
        .mockResolvedValue(republished);
      const menuState = vi.fn(async (zoneId: string) => ({
        service: {
          open: true,
          zoneOpen: true,
          periodName: null,
          periodOccurrenceKey: null,
          keepOpen: null,
          closedZoneName: null,
        },
        menus:
          zoneId === floorZone.id
            ? [{ menuId: "menu-dinner", versionId: "v2", orderable: true, endedPeriodName: null }]
            : counterOffers.menus.map((menu) => ({
                menuId: menu.id,
                versionId: menu.versionId,
                orderable: menu.orderable,
                endedPeriodName: menu.endedPeriodName,
              })),
        unavailable: { products: [], optionLabels: [] },
      }));
      const { el } = await mountApp({
        menuState,
        listZoneOffers,
        listDefaultZoneOffers: vi.fn().mockResolvedValue({
          ...counterOffers,
          context: { ...counterOffers.context, zoneId: "zone-counter" },
        }),
      });
      const screen = await toTableOrder(el);
      emit(screen, "menu-selected", { id: "menu-lunch" });
      await flush(el);
      vi.advanceTimersByTime(15_000);
      await flush(el);
      await flush(el);

      expect(listZoneOffers).toHaveBeenLastCalledWith(floorZone.id, {
        signal: expect.any(AbortSignal),
      });
      expect(tableOrder(el)!.products.map((product) => product.id)).toEqual(["lamb"]);
      // Lunch is no longer in the zone, so the table falls back to its default menu.
      expect(tableOrder(el)!.selectedMenuId).toBe("menu-dinner");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("A803 action results: the bill on screen after a table action", () => {
  const partyBill = (
    workingOrderId: string,
    partyId: string,
    billNumber: number,
    status: PartyBill["status"] = "open",
  ): PartyBill => ({
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId,
    revision: 0,
    invoiceType: "F2",
    recipient: null,
    partyId,
    label: null,
    billNumber,
    billName: null,
    status,
    total: "3.00",
    outstanding: status === "settled" ? "0.00" : "3.00",
    hasPayments: false,
    receiptAvailable: false,
  });
  const seated = (
    table: Pick<TableState, "id" | "label">,
    party: Partial<NonNullable<TableState["party"]>>,
  ): TableState => ({
    ...openTable,
    ...table,
    shortName: table.label,
    party: { ...openTable.party!, ...party },
  });

  /** The bill the next draft save names, once a dish is rung on the screen now showing. */
  async function nextSavedBill(el: TillApp): Promise<string | undefined> {
    const screen = tableOrder(el)!;
    const before = vi.mocked(drafts.saveDraft).mock.calls.length;
    await ringCoffee(el, screen);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);
    const calls = vi.mocked(drafts.saveDraft).mock.calls.slice(before);
    expect(calls.length).toBeGreaterThan(0);
    return calls.at(-1)![1].billId;
  }

  beforeEach(() => drafts.bills.add("wo-10"));

  /** The drafts read of the party seated at the destination before the action lists its own bill
   * only, as the server's does; the shared fake lists every bill it knows. */
  const destinationDrafts = (before: () => boolean) =>
    vi.fn(async (partyId: string) =>
      partyId === "v-9" && before()
        ? { drafts: [], billEdits: [drafts.edit("wo-8")] }
        : drafts.listDrafts(partyId),
    );

  it("Move guests onto a seated table keeps the bill on screen, which the answer lists, and the next draft names it", async () => {
    let floorAfter = false;
    const t9 = { id: "t9", label: "9" };
    const { el } = await mountApp({
      getTablesState: vi.fn(async () =>
        floorAfter
          ? [seated(t9, { id: "v-9", revision: 5, openingBillId: null, tableIds: ["t9"] })]
          : [
              openTable,
              seated(t9, { id: "v-9", revision: 4, openingBillId: "wo-8", tableIds: ["t9"] }),
            ],
      ),
      getPartyBills: vi.fn(async (partyId: string) =>
        partyId === "v-9"
          ? [partyBill("wo-8", "v-9", 1), partyBill("wo-7", "v-9", 2)]
          : [partyBill("wo-7", "v-2", 1)],
      ),
      listDrafts: destinationDrafts(() => !floorAfter),
      moveGuests: vi.fn(async () => {
        floorAfter = true;
        return { partyId: "v-9", billIds: ["wo-8", "wo-7"] };
      }),
    });
    const screen = await toTableOrder(el);
    expect(screen.orderId).toBe("wo-7");

    emit(screen, "move-guests", { toTableId: "t9" });
    await flush(el);
    await flush(el);

    expect(api.moveGuests).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(banner(el)).toBeNull();
    expect(await nextSavedBill(el)).toBe("wo-7");
  });

  it("Join a seated table keeps the bill on screen, and the next draft names it", async () => {
    const getSeatBooking = vi.fn().mockResolvedValue({
      booking: null,
      warnings: [{ guestName: "Garcia", tableLabel: "9", time: "21:30" }],
    });
    let floorAfter = false;
    const t9 = { id: "t9", label: "9" };
    const next = seated(
      { id: "t4", label: "4" },
      { id: "v-4", openingBillId: "wo-9", tableIds: ["t4"] },
    );
    const { el } = await mountApp({
      getSeatBooking,
      getTablesState: vi.fn(async () =>
        floorAfter
          ? [
              next,
              seated(openTable, { revision: 4, openingBillId: null, tableIds: ["t2", "t9", "t3"] }),
              seated(t9, { revision: 4, openingBillId: null, tableIds: ["t2", "t9", "t3"] }),
            ]
          : [
              openTable,
              seated(t9, { id: "v-9", revision: 4, openingBillId: "wo-8", tableIds: ["t9", "t3"] }),
            ],
      ),
      getPartyBills: vi.fn(async (id: string) =>
        id === "v-4"
          ? [partyBill("wo-9", "v-4", 1)]
          : floorAfter
            ? [partyBill("wo-8", "v-2", 1), partyBill("wo-7", "v-2", 2)]
            : [partyBill("wo-7", "v-2", 1)],
      ),
      listDrafts: destinationDrafts(() => !floorAfter),
      joinTables: vi.fn(async () => {
        floorAfter = true;
        return { partyId: "v-2", billIds: ["wo-8", "wo-7"] };
      }),
    });
    const screen = await toTableOrder(el);

    emit(screen, "join-tables", { tableId: "t9" });
    await flush(el);
    await flush(el);

    expect(api.joinTables).toHaveBeenCalledOnce();
    expect(getSeatBooking).toHaveBeenCalledWith("t9", ["t2", "t3"], "warningsOnly");
    await vi.waitFor(() =>
      expect(tableOrder(el)!.renderRoot.textContent).toContain(
        fill(t("seat.booking_warning"), { guestName: "Garcia", tableLabel: "9", time: "21:30" }),
      ),
    );
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(banner(el)).toBeNull();
    expect(await nextSavedBill(el)).toBe("wo-7");
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    await openFromFloor(el, next);
    expect(tableOrder(el)!.orderId).toBe("wo-9");
    expect(tableOrder(el)!.renderRoot.textContent).not.toContain("Garcia");
  });

  it("Split a table giving away the bill on screen shows the staying party's lowest-numbered owing bill, and the next draft names it", async () => {
    let floorAfter = false;
    const t3 = { id: "t3", label: "3" };
    const before = { revision: 3, openingBillId: "wo-8", tableIds: ["t2", "t3"] };
    const { el } = await mountApp({
      getTablesState: vi.fn(async () =>
        floorAfter
          ? [
              seated(openTable, { revision: 4, openingBillId: null, tableIds: ["t2"] }),
              seated(t3, { id: "v-new", revision: 0, openingBillId: null, tableIds: ["t3"] }),
            ]
          : [seated(openTable, before), seated(t3, before)],
      ),
      // Read with Bill 3 first, so a pick of the first owing bill read would differ.
      getPartyBills: vi.fn(async () =>
        floorAfter
          ? [
              partyBill("wo-9", "v-2", 3),
              partyBill("wo-10", "v-2", 2),
              partyBill("wo-7", "v-2", 1, "settled"),
            ]
          : [
              partyBill("wo-9", "v-2", 3),
              partyBill("wo-8", "v-2", 4),
              partyBill("wo-10", "v-2", 2),
              partyBill("wo-7", "v-2", 1, "settled"),
            ],
      ),
      splitTable: vi.fn(async () => {
        floorAfter = true;
        return { partyId: "v-new", billIds: ["wo-8"] };
      }),
    });
    const screen = await toTableOrder(el);
    expect(screen.orderId).toBe("wo-8");

    emit(screen, "split-table", {
      tableId: "t3",
      selection: { wholeBillIds: ["wo-8"], loose: [] },
      guestCounts: { staying: null, leaving: null },
    });
    await flush(el);
    await flush(el);

    expect(api.splitTable).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-10");
    expect(await nextSavedBill(el)).toBe("wo-10");
  });

  it("Split a table giving away the bill on screen still shows the staying party's lowest-numbered owing bill when the bills read after it fails once", async () => {
    let floorAfter = false;
    let failed = false;
    const t3 = { id: "t3", label: "3" };
    const before = { revision: 3, openingBillId: "wo-8", tableIds: ["t2", "t3"] };
    const { el } = await mountApp({
      getTablesState: vi.fn(async () =>
        floorAfter
          ? [
              seated(openTable, { revision: 4, openingBillId: null, tableIds: ["t2"] }),
              seated(t3, { id: "v-new", revision: 0, openingBillId: null, tableIds: ["t3"] }),
            ]
          : [seated(openTable, before), seated(t3, before)],
      ),
      getPartyBills: vi.fn(async () => {
        if (floorAfter && !failed) {
          failed = true;
          throw new TypeError("Failed to fetch");
        }
        return floorAfter
          ? [
              partyBill("wo-9", "v-2", 3),
              partyBill("wo-10", "v-2", 2),
              partyBill("wo-7", "v-2", 1, "settled"),
            ]
          : [
              partyBill("wo-9", "v-2", 3),
              partyBill("wo-8", "v-2", 4),
              partyBill("wo-10", "v-2", 2),
              partyBill("wo-7", "v-2", 1, "settled"),
            ];
      }),
      splitTable: vi.fn(async () => {
        floorAfter = true;
        return { partyId: "v-new", billIds: ["wo-8"] };
      }),
    });
    const screen = await toTableOrder(el);
    expect(screen.orderId).toBe("wo-8");

    emit(screen, "split-table", {
      tableId: "t3",
      selection: { wholeBillIds: ["wo-8"], loose: [] },
      guestCounts: { staying: null, leaving: null },
    });
    await flush(el);
    await flush(el);

    expect(failed).toBe(true);
    expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toEqual([
      "wo-9",
      "wo-10",
      "wo-7",
    ]);
    expect(tableOrder(el)!.orderId).toBe("wo-10");
    expect(tableOrder(el)!.billGone).toBeNull();
    expect(await nextSavedBill(el)).toBe("wo-10");
  });

  /** Opens table 2, whose party's only bill is wo-8, and splits table 3 off with that bill. Each
   * bills read after the split takes the next of `reads`, the last repeating; an Error is thrown. */
  async function splitOffOnlyBill(
    reads: (PartyBill[] | Error)[],
    loose = false,
    overrides: Record<string, unknown> = {},
  ) {
    let floorAfter = false;
    const t3 = { id: "t3", label: "3" };
    const before = { revision: 3, openingBillId: "wo-8", tableIds: ["t2", "t3"] };
    const mounted = await mountApp({
      getTablesState: vi.fn(async () =>
        floorAfter
          ? [
              seated(openTable, { revision: 4, openingBillId: null, tableIds: ["t2"] }),
              seated(t3, { id: "v-new", revision: 0, openingBillId: null, tableIds: ["t3"] }),
            ]
          : [seated(openTable, before), seated(t3, before)],
      ),
      getPartyBills: vi.fn(async () => {
        if (!floorAfter) return [partyBill("wo-8", "v-2", 1)];
        const answer = reads.length > 1 ? reads.shift()! : reads[0]!;
        if (answer instanceof Error) throw answer;
        return answer;
      }),
      splitTable: vi.fn(async () => {
        floorAfter = true;
        return { partyId: "v-new", billIds: ["wo-8"] };
      }),
      ...overrides,
    });
    const screen = await toTableOrder(mounted.el);
    emit(screen, "split-table", {
      tableId: "t3",
      selection: loose
        ? { wholeBillIds: [], loose: [{ billId: "wo-8", lineIds: ["line-1"] }] }
        : { wholeBillIds: ["wo-8"], loose: [] },
      guestCounts: { staying: null, leaving: null },
    });
    await flush(mounted.el);
    await flush(mounted.el);
    return mounted;
  }

  async function nameParty(el: TillApp, name: string): Promise<void> {
    emit(tableOrder(el)!, "name-party", { name });
    await flush(el);
    await flush(el);
  }

  it("a first draft arriving during split follow-up keeps the staying table and its bill", async () => {
    let split = false;
    let followStarted = false;
    let releaseFloor!: () => void;
    let releaseDraft!: (value: Awaited<ReturnType<TillApi["listDrafts"]>>) => void;
    const floorHeld = new Promise<void>((resolve) => (releaseFloor = resolve));
    const draftHeld = new Promise<Awaited<ReturnType<TillApi["listDrafts"]>>>(
      (resolve) => (releaseDraft = resolve),
    );
    const t3 = { id: "t3", label: "3" };
    const { el } = await mountApp({
      listDrafts: vi
        .fn()
        .mockImplementationOnce(() => draftHeld)
        .mockImplementation(drafts.listDrafts),
      getTablesState: vi.fn(async () => {
        if (split) {
          followStarted = true;
          await floorHeld;
        }
        return split
          ? [
              seated(openTable, { revision: 4, tableIds: ["t2"] }),
              seated(t3, { id: "v-new", tableIds: ["t3"] }),
            ]
          : [seated(openTable, { tableIds: ["t2", "t3"] }), seated(t3, { tableIds: ["t2", "t3"] })];
      }),
      getPartyBills: vi.fn().mockResolvedValue([partyBill("wo-7", "v-2", 1)]),
      splitTable: vi.fn(async () => {
        split = true;
        return { partyId: "v-new", billIds: [] };
      }),
    });
    const screen = await toTableOrder(el);
    emit(screen, "split-table", {
      tableId: "t3",
      guestCounts: { staying: 1, leaving: 1 },
      selection: { wholeBillIds: [], loose: [] },
    });
    await vi.waitFor(() => expect(followStarted).toBe(true));
    releaseDraft(await drafts.listDrafts("v-2"));
    await flush(el);
    releaseFloor();
    await flush(el);
    await flush(el);
    expect(tableOrder(el)!.party?.tableIds).toEqual(["t2"]);
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(await nextSavedBill(el)).toBe("wo-7");
    expect(api.splitTable).toHaveBeenCalledOnce();
  });

  it("after a loose split and two failed bills reads, the next read leaves the paid bill for the lowest owing bill", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    try {
      const reads: (PartyBill[] | Error)[] = [
        new TypeError("Failed to fetch"),
        new TypeError("Failed to fetch"),
      ];
      const { el } = await splitOffOnlyBill(reads, true);
      expect(tableOrder(el)!.orderId).toBe("wo-8");
      expect(reads).toHaveLength(1);
      reads.splice(0, reads.length, [
        partyBill("wo-8", "v-2", 1, "settled"),
        partyBill("wo-9", "v-2", 3),
        partyBill("wo-10", "v-2", 2),
      ]);
      await vi.advanceTimersByTimeAsync(15_000);
      await flush(el);
      await flush(el);
      expect(tableOrder(el)!.orderId).toBe("wo-10");
      expect(tableOrder(el)!.billGone).toBeNull();
      expect(api.getTabLines).toHaveBeenLastCalledWith("wo-10");
      expect(await nextSavedBill(el)).toBe("wo-10");
      expect(api.splitTable).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["busy", "unconfirmed"] as const)(
    "a delayed paid-bill follow keeps its %s payment window and bill",
    async (state) => {
      const reads: (PartyBill[] | Error)[] = [
        new TypeError("Failed to fetch"),
        new TypeError("Failed to fetch"),
      ];
      let release!: (value: ReturnType<typeof cash>) => void;
      const preview = new Promise<ReturnType<typeof cash>>((resolve) => (release = resolve));
      let continued = false;
      const { el } = await splitOffOnlyBill(reads, true, {
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, capabilities: ["print-receipt", "take-cash"] }),
        previewBillPayment: vi
          .fn()
          .mockImplementation(() =>
            state === "busy" && continued ? preview : Promise.resolve(cash("1.00", "0.00")),
          ),
        takeBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      });
      await openPay(el, "contribution");
      await typePay(el, "amount", "1");
      await typePay(el, "tendered", "1");
      continued = true;
      await pressPay(el, "[data-pay-continue]");
      if (state === "unconfirmed") {
        await vi.waitFor(() => expect(payingDialog(el)!.confirmationLocked).toBe(true), {
          timeout: 10_000,
        });
      } else expect(payingDialog(el)!.busy).toBe(true);
      const panel = payingDialog(el)!;
      reads.splice(0, reads.length, [
        partyBill("wo-8", "v-2", 1, "settled"),
        partyBill("wo-10", "v-2", 2),
      ]);
      await nameParty(el, "Ana");
      expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toEqual(["wo-8", "wo-10"]);
      expect(tableOrder(el)!.orderId).toBe("wo-8");
      expect(payingDialog(el)).toBe(panel);
      expect(state === "busy" ? panel.busy : panel.confirmationLocked).toBe(true);
      release(cash("1.00", "0.00"));
      await flush(el);
    },
  );

  it("a bill explicitly chosen after a split stays chosen, including a later return to the paid bill", async () => {
    const reads: (PartyBill[] | Error)[] = [
      new TypeError("Failed to fetch"),
      new TypeError("Failed to fetch"),
    ];
    const { el } = await splitOffOnlyBill(reads, true, {
      createPartyBill: vi.fn().mockResolvedValue({ billId: "wo-10", revision: 5 }),
    });
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-action="new-bill"]')!.click();
    await flush(el);
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-10");
    reads.splice(0, reads.length, [
      partyBill("wo-8", "v-2", 1, "settled"),
      partyBill("wo-10", "v-2", 3),
      partyBill("wo-9", "v-2", 2),
    ]);
    await nameParty(el, "Ana");
    expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toEqual([
      "wo-8",
      "wo-10",
      "wo-9",
    ]);
    expect(tableOrder(el)!.orderId).toBe("wo-10");
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-switch-bill="wo-8"]')!.click();
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-8");
    await nameParty(el, "Eva");
    expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toEqual([
      "wo-8",
      "wo-10",
      "wo-9",
    ]);
    expect(tableOrder(el)!.orderId).toBe("wo-8");
  });

  it("Split a table giving away the staying party's only bill shows the empty bill the server made for it once a bills read succeeds after one that failed", async () => {
    const reads: (PartyBill[] | Error)[] = [
      new TypeError("Failed to fetch"),
      [partyBill("wo-new", "v-2", 2)],
    ];
    const { el } = await splitOffOnlyBill(reads);

    expect(reads).toHaveLength(1);
    expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toEqual(["wo-new"]);
    expect(tableOrder(el)!.orderId).toBe("wo-new");
    expect(tableOrder(el)!.billGone).toBeNull();
    expect(await nextSavedBill(el)).toBe("wo-new");
  });

  it("Split a table giving away the staying party's only bill shows the server's new bill at a later successful bills read, after every read the split made failed", async () => {
    const reads: (PartyBill[] | Error)[] = [
      new TypeError("Failed to fetch"),
      new TypeError("Failed to fetch"),
      [partyBill("wo-new", "v-2", 2)],
    ];
    const { el } = await splitOffOnlyBill(reads);
    expect(reads).toHaveLength(1);
    expect(tableOrder(el)!.orderId).toBeUndefined();

    await nameParty(el, "Ana");

    expect(tableOrder(el)!.orderId).toBe("wo-new");
    expect(tableOrder(el)!.billGone).toBeNull();
    expect(await nextSavedBill(el)).toBe("wo-new");
  });

  it("Split a table's wait for the staying party's new bill ends once a bill is shown: that bill gone with none left later stays so", async () => {
    const reads: (PartyBill[] | Error)[] = [
      new TypeError("Failed to fetch"),
      [partyBill("wo-new", "v-2", 2)],
    ];
    const { el } = await splitOffOnlyBill(reads);
    expect(tableOrder(el)!.orderId).toBe("wo-new");

    reads.splice(0, reads.length, []);
    await nameParty(el, "Ana");
    expect(tableOrder(el)!.orderId).toBeUndefined();
    expect(tableOrder(el)!.billGone).toBeNull();

    reads.splice(0, reads.length, [partyBill("wo-9", "v-2", 3)]);
    await nameParty(el, "Eva");
    expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toEqual(["wo-9"]);
    expect(tableOrder(el)!.orderId).toBeUndefined();
  });

  it("Split a table whose bills read afterwards succeeds listing no bill waits for none: a bill read later is not chosen", async () => {
    const reads: (PartyBill[] | Error)[] = [[]];
    const { el } = await splitOffOnlyBill(reads);
    expect(tableOrder(el)!.orderId).toBeUndefined();

    reads.splice(0, reads.length, [partyBill("wo-9", "v-2", 3)]);
    await nameParty(el, "Ana");
    expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toEqual(["wo-9"]);
    expect(tableOrder(el)!.orderId).toBeUndefined();
  });

  it("Split a table's wait for the staying party's new bill ends at the first successful bills read, even one listing no bill: a bill read later is not chosen", async () => {
    const reads: (PartyBill[] | Error)[] = [new TypeError("Failed to fetch"), []];
    const { el } = await splitOffOnlyBill(reads);
    expect(reads).toHaveLength(1);
    expect(tableOrder(el)!.orderId).toBeUndefined();

    reads.splice(0, reads.length, [partyBill("wo-9", "v-2", 3)]);
    await nameParty(el, "Ana");
    expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toEqual(["wo-9"]);
    expect(tableOrder(el)!.orderId).toBeUndefined();
  });

  it("Split a table's wait for the staying party's new bill ends when the waiter leaves the table: on a later visit to the party with no bill, a bill read later is not chosen", async () => {
    const reads: (PartyBill[] | Error)[] = [
      new TypeError("Failed to fetch"),
      new TypeError("Failed to fetch"),
      [],
    ];
    const { el } = await splitOffOnlyBill(reads);
    expect(reads).toHaveLength(1);
    expect(tableOrder(el)!.orderId).toBeUndefined();

    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    await openFromFloor(el, openTable);
    await flush(el);
    expect(tableOrder(el)!.orderId).toBeUndefined();

    reads.splice(0, reads.length, [partyBill("wo-9", "v-2", 3)]);
    await nameParty(el, "Ana");
    expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toEqual(["wo-9"]);
    expect(tableOrder(el)!.orderId).toBeUndefined();
  });

  describe("the room's revision a split answered", () => {
    const layoutOffer: FloorZone = {
      ...floorZone,
      hasPlan: true,
      layoutSetName: "Lunch",
      layoutDue: { setId: "set-dinner", revision: 3, periodName: "Dinner" },
    };
    const inRoom = (table: TableState, zoneRevision: number): TableState => ({
      ...table,
      today: {
        placement: { x: 0, y: 0, width: 2, height: 2, shape: "rect", rotation: 0 },
        seats: 4,
        fixed: false,
        takenOff: false,
        joinId: null,
        joinSeats: null,
        zoneRevision,
      },
    });

    /** A server that holds the room at `room.revision` and refuses any other: the split moves it
     * to 9, and every floor read after the split finds the room at `readRevision`. A read waits for
     * `letTheReadAnswer`, except one made while `holdAnswer` keeps the split's answer back until
     * `answerTheSplit`. */
    async function splitWithReadHeld(
      formFactor: FormFactor,
      { readRevision = 12, holdAnswer = false, lostReply = false } = {},
    ) {
      const room = { revision: 1 };
      const t3 = { id: "t3", label: "3" };
      const before = { revision: 3, openingBillId: "wo-8", tableIds: ["t2", "t3"] };
      const atOne = [inRoom(seated(openTable, before), 1), inRoom(seated(t3, before), 1)];
      const afterSplit = [
        inRoom(
          seated(openTable, { revision: 4, openingBillId: null, tableIds: ["t2"] }),
          readRevision,
        ),
        inRoom(
          seated(t3, { id: "v-new", revision: 0, openingBillId: null, tableIds: ["t3"] }),
          readRevision,
        ),
      ];
      let split = false;
      let answerHeld = false;
      let release!: () => void;
      const released = new Promise<void>((resolve) => (release = resolve));
      let answer!: () => void;
      const answered = new Promise<void>((resolve) => (answer = resolve));
      const updateLayoutToday = vi.fn(async (_zone: string, _layout: unknown, sent: number) => {
        if (sent !== room.revision) throw { code: "floor_today.out_of_date" };
        room.revision = sent + 1;
        return { zoneId: "z1", revision: room.revision };
      });
      const { el } = await mountApp({
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, formFactor: "pos", capabilities: ["take-orders"] }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        listZones: vi.fn().mockResolvedValue([layoutOffer]),
        getTablesState: vi.fn(async () => {
          if (!split) return atOne;
          if (!answerHeld) await released;
          room.revision = readRevision;
          return afterSplit;
        }),
        getPartyBills: vi.fn(async () => [partyBill("wo-8", "v-2", 1)]),
        splitTable: vi.fn(async () => {
          split = true;
          room.revision = 9;
          if (holdAnswer) {
            answerHeld = true;
            await answered;
            answerHeld = false;
          }
          if (lostReply) throw new TypeError("Failed to fetch");
          return { partyId: "v-new", billIds: ["wo-8"], zoneRevisions: { z1: 9 } };
        }),
        updateLayoutToday,
        smallScreen: formFactor !== "till",
      });
      const screen = await toTableOrder(el);
      const readsBefore = vi.mocked(api.getTablesState).mock.calls.length;
      emit(screen, "split-table", {
        tableId: "t3",
        guestCounts: { staying: 2, leaving: 2 },
        selection: { wholeBillIds: ["wo-8"], loose: [] },
      });
      await flush(el);
      await flush(el);
      expect(api.splitTable).toHaveBeenCalledOnce();
      if (!holdAnswer) {
        expect(vi.mocked(api.getTablesState).mock.calls.length).toBeGreaterThan(readsBefore);
      }
      const settled = async () => {
        await flush(el);
        await flush(el);
      };
      const backToFloor = async () => {
        if (formFactor === tillFormFactor) emit(tableOrder(el)!, "back-to-floor");
        else emit(shell(el), "screen-select", { screen: "floor" });
        await settled();
      };
      const refreshFloor = async () => {
        emit(floor(el)!, "floor-refresh");
        await settled();
      };
      const pressUpdateLayout = async () => {
        floor(el)!.shadowRoot!.querySelector<HTMLElement>("[data-update-layout]")!.click();
        await settled();
      };
      const letTheReadAnswer = async () => {
        release();
        await settled();
      };
      const answerTheSplit = async () => {
        answer();
        await settled();
      };
      const floorRevision = () => floor(el)!.tables[0]!.today!.zoneRevision;
      const refusalShown = () =>
        `${banner(el)?.textContent ?? ""}${floor(el)!.shadowRoot!.textContent}`.includes(
          codeMessage("floor_today.out_of_date"),
        );
      return {
        backToFloor,
        refreshFloor,
        pressUpdateLayout,
        letTheReadAnswer,
        answerTheSplit,
        floorRevision,
        refusalShown,
        updateLayoutToday,
      };
    }

    it("Move guests carries the changed room revision before its floor read answers", async () => {
      let moved = false;
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const before = { revision: 3, tableIds: ["t2", "t3"] };
      const t3 = { id: "t3", label: "3" };
      const getTablesState = vi.fn(async () => {
        if (moved) {
          await held;
          return [
            inRoom({ ...openTable, party: null, hasOpenTab: false, state: "free" }, 9),
            inRoom(seated(t3, { revision: 4, tableIds: ["t3"] }), 9),
          ];
        }
        return [inRoom(seated(openTable, before), 1), inRoom(seated(t3, before), 1)].map(
          (table) => ({
            ...table,
            today: { ...table.today!, joinId: "joined-t2-t3", joinSeats: 8 },
          }),
        );
      });
      const updateLayoutToday = vi.fn<TillApi["updateLayoutToday"]>(async () => ({
        zoneId: "z1",
        revision: 10,
      }));
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: "pos",
          capabilities: ["take-orders"],
        }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        listZones: vi.fn().mockResolvedValue([layoutOffer]),
        getTablesState,
        moveGuests: vi.fn(async () => {
          moved = true;
          return { partyId: "v-2", billIds: ["wo-7"], zoneRevisions: { z1: 9 } };
        }),
        updateLayoutToday,
      });
      const screen = await toTableOrder(el);
      emit(screen, "move-guests", { toTableId: "t3" });
      await flush(el);
      await flush(el);
      expect(api.moveGuests).toHaveBeenCalledOnce();
      emit(screen, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      await flush(el);
      floor(el)!.shadowRoot!.querySelector<HTMLElement>("[data-update-layout]")!.click();
      await flush(el);
      expect(updateLayoutToday.mock.calls.map(([, , revision]) => revision)).toEqual([9]);
      release();
      await flush(el);
    });

    it("a split whose reply is lost keeps the occupancy-confirming floor revision", async () => {
      const floorEdit = await splitWithReadHeld(tillFormFactor, { lostReply: true });
      await floorEdit.letTheReadAnswer();
      await floorEdit.backToFloor();
      await floorEdit.pressUpdateLayout();
      expect(floorEdit.updateLayoutToday.mock.calls.map(([, , revision]) => revision)).toEqual([
        12,
      ]);
      expect(floorEdit.refusalShown()).toBe(false);
    });

    it("A803 applies split room revision before reload", async () => {
      const floorEdit = await splitWithReadHeld(tillFormFactor);
      await floorEdit.backToFloor();
      await floorEdit.pressUpdateLayout();
      expect(floorEdit.updateLayoutToday.mock.calls.map(([, , revision]) => revision)).toEqual([9]);
      expect(floorEdit.refusalShown()).toBe(false);
    });

    it("A803 applies split room revision before reload on a handheld, whose floor mounts after the split", async () => {
      const floorEdit = await splitWithReadHeld(phoneFormFactor);
      await floorEdit.backToFloor();
      await floorEdit.pressUpdateLayout();
      expect(floorEdit.updateLayoutToday.mock.calls.map(([, , revision]) => revision)).toEqual([9]);
      expect(floorEdit.refusalShown()).toBe(false);
    });

    it("A803 the read started after a split's answer takes over from the revision it answered", async () => {
      const floorEdit = await splitWithReadHeld(tillFormFactor);
      await floorEdit.backToFloor();
      await floorEdit.letTheReadAnswer();
      await floorEdit.pressUpdateLayout();
      expect(floorEdit.updateLayoutToday.mock.calls.map(([, , revision]) => revision)).toEqual([
        12,
      ]);
      expect(floorEdit.refusalShown()).toBe(false);
    });

    it("A803 the read started after a split's answer takes over even when it holds a lower revision", async () => {
      const floorEdit = await splitWithReadHeld(tillFormFactor, { readRevision: 2 });
      await floorEdit.backToFloor();
      await floorEdit.letTheReadAnswer();
      await floorEdit.pressUpdateLayout();
      expect(floorEdit.updateLayoutToday.mock.calls.map(([, , revision]) => revision)).toEqual([2]);
      expect(floorEdit.refusalShown()).toBe(false);
    });

    it("A803 a split's answer that arrives after a floor read holding a newer revision leaves the read's revision", async () => {
      const floorEdit = await splitWithReadHeld(tillFormFactor, { holdAnswer: true });
      await floorEdit.backToFloor();
      await floorEdit.refreshFloor();
      expect(floorEdit.floorRevision()).toBe(12);
      await floorEdit.answerTheSplit();
      await floorEdit.pressUpdateLayout();
      expect(floorEdit.updateLayoutToday.mock.calls.map(([, , revision]) => revision)).toEqual([
        12,
      ]);
      expect(floorEdit.refusalShown()).toBe(false);
    });
  });
});

describe("A803 new bill: the switcher's + New bill and switching bills", () => {
  const bill = (
    workingOrderId: string,
    billNumber: number,
    over: Partial<PartyBill> = {},
  ): PartyBill => ({
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId,
    revision: 0,
    invoiceType: "F2",
    recipient: null,
    partyId: "v-2",
    label: null,
    billNumber,
    billName: null,
    status: "open",
    total: "12.00",
    outstanding: "12.00",
    hasPayments: false,
    receiptAvailable: false,
    ...over,
  });
  const euros = (amount: string) => formatMoney(amount, currentLocale());
  const switcher = (el: TillApp) =>
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-bill-switcher]")!;
  const newBillAction = (el: TillApp) =>
    tableOrder(el)!.shadowRoot!.querySelector<HTMLButtonElement>('[data-action="new-bill"]')!;
  const closedLabel = (el: TillApp) =>
    switcher(el).shadowRoot!.querySelector("button")!.getAttribute("aria-label");
  const billRows = (el: TillApp) => [
    ...(switcher(el)?.querySelectorAll<HTMLElement>("[data-switch-bill]") ?? []),
  ];
  const rows = (el: TillApp) => billRows(el).map((row) => row.dataset.switchBill);
  const billValue = (el: TillApp, id: string) =>
    billChoiceText(
      billRows(el).find((row) => row.dataset.switchBill === id)!,
      "value",
    );

  async function choose(el: TillApp, selector: string): Promise<void> {
    const menu = switcher(el);
    const choice =
      selector === "[data-new-bill]" && menu === null
        ? newBillAction(el)
        : menu.querySelector<HTMLElement>(selector)!;
    choice.click();
    await flush(el);
    await flush(el);
  }

  /** The bill the next draft save names, once a dish is rung on the screen now showing. */
  async function nextSavedBill(el: TillApp): Promise<string | undefined> {
    const before = vi.mocked(drafts.saveDraft).mock.calls.length;
    await ringCoffee(el, tableOrder(el)!);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);
    return vi.mocked(drafts.saveDraft).mock.calls.slice(before).at(-1)?.[1].billId;
  }

  it("+ New bill asks once for a bill with the party's revision, shows it, and the next draft save names it", async () => {
    let created = false;
    const createPartyBill = vi.fn(async () => {
      created = true;
      return { billId: "wo-new", revision: 4 };
    });
    const { el } = await mountApp({
      createPartyBill,
      getPartyBills: vi.fn(async () =>
        created
          ? [bill("wo-7", 1), bill("wo-new", 2, { total: "0.00", outstanding: "0.00" })]
          : [bill("wo-7", 1)],
      ),
    });
    const screen = await toTableOrder(el);
    expect(screen.orderId).toBe("wo-7");

    await choose(el, "[data-new-bill]");

    expect(createPartyBill).toHaveBeenCalledOnce();
    expect(createPartyBill).toHaveBeenCalledWith("v-2", 3);
    expect(tableOrder(el)!.orderId).toBe("wo-new");
    expect(closedLabel(el)).toBe("2 · Cuenta 2");
    expect(rows(el)).toEqual(["wo-7", "wo-new"]);
    expect(billValue(el, "wo-new")).toBe(euros("0.00"));
    expect(await nextSavedBill(el)).toBe("wo-new");
  });

  it("two tills tap + New bill on the same revision: the second shows the party.out_of_date refusal, lists the first till's new bill, stays on its bill, and sends exactly one createPartyBill", async () => {
    let refused = false;
    const createPartyBill = vi.fn(async () => {
      refused = true;
      throw { code: "party.out_of_date", partyId: "v-2", revision: 4 };
    });
    const { el } = await mountApp({
      createPartyBill,
      getTablesState: vi.fn(async () =>
        refused
          ? [{ ...openTable, party: { ...openTable.party!, revision: 4, billCount: 2 } }]
          : [openTable],
      ),
      getPartyBills: vi.fn(async () =>
        refused ? [bill("wo-7", 1), bill("wo-other", 2)] : [bill("wo-7", 1)],
      ),
    });
    await toTableOrder(el);

    await choose(el, "[data-new-bill]");
    await flush(el);

    expect(banner(el)?.textContent?.trim()).toBe(
      `Otro dispositivo ha cambiado 2, así que se ha vuelto a cargar. Sus cuentas han cambiado y quedan ${euros("12.00")} por pagar.`,
    );
    expect(rows(el)).toEqual(["wo-7", "wo-other"]);
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(createPartyBill).toHaveBeenCalledOnce();
  });

  it("a refusal other than out of date is said on the banner and changes no bill", async () => {
    const createPartyBill = vi.fn().mockRejectedValue({ code: "party.not_open" });
    const getPartyBills = vi.fn(async () => [bill("wo-7", 1)]);
    const { el } = await mountApp({ createPartyBill, getPartyBills });
    await toTableOrder(el);

    await choose(el, "[data-new-bill]");

    expect(banner(el)).not.toBeNull();
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(createPartyBill).toHaveBeenCalledOnce();
  });

  it("choosing a bill in the switcher shows it, by its id", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn(async () => [bill("wo-7", 1), bill("wo-8", 2), bill("wo-9", 3)]),
    });
    await toTableOrder(el);

    await choose(el, '[data-switch-bill="wo-9"]');

    expect(tableOrder(el)!.orderId).toBe("wo-9");
    expect(closedLabel(el)).toBe("2 · Cuenta 3");
    expect(rows(el)).toEqual(["wo-7", "wo-8", "wo-9"]);
    expect(billValue(el, "wo-9")).toBe(euros("12.00"));
    expect(await nextSavedBill(el)).toBe("wo-9");
  });

  it("switching to a paid bill shows it, and New order refuses it as paid", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn(async () => [
        bill("wo-7", 1),
        bill("wo-8", 2, { status: "settled", outstanding: "0.00", receiptAvailable: true }),
      ]),
    });
    await toTableOrder(el);

    await choose(el, '[data-switch-bill="wo-8"]');

    expect(tableOrder(el)!.orderId).toBe("wo-8");
    expect(closedLabel(el)).toBe("2 · Cuenta 2");
    expect(rows(el)).toEqual(["wo-7", "wo-8"]);
    expect(billValue(el, "wo-8")).toBe("Pagada");
    const store = tableOrder(el)!.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!
      .store as unknown as { billStatus: string; editsLocked: boolean };
    expect({ billStatus: store.billStatus, locked: store.editsLocked }).toEqual({
      billStatus: "settled",
      locked: true,
    });
  });

  it("after the bill on screen vanishes, the closed label names the bill now shown", async () => {
    let gone = false;
    const { el } = await mountApp({
      getPartyBills: vi.fn(async () =>
        gone
          ? [bill("wo-7", 1, { total: "9.00", outstanding: "9.00" })]
          : [bill("wo-7", 1), bill("wo-8", 2)],
      ),
    });
    await toTableOrder(el);
    await choose(el, '[data-switch-bill="wo-8"]');
    expect(closedLabel(el)).toBe("2 · Cuenta 2");
    expect(rows(el)).toEqual(["wo-7", "wo-8"]);
    expect(billValue(el, "wo-8")).toBe(euros("12.00"));

    gone = true;
    vi.mocked(api.setPartyName).mockRejectedValueOnce({
      code: "party.out_of_date",
      partyId: "v-2",
      revision: 4,
    });
    emit(tableOrder(el)!, "name-party", { name: "Ana" });
    await flush(el);
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(switcher(el)).toBeNull();
    expect(
      tableOrder(el)!.shadowRoot!.querySelector("[data-table-menu]")?.getAttribute("sheet-heading"),
    ).toBe(`Cuenta 1 · ${euros("9.00")}`);
  });

  type Created = { billId: string; revision: number };
  /** A `createPartyBill` whose answer waits for `answer`; `created()` is true once it has answered. */
  function heldCreate() {
    let answered = false;
    let release!: (value: Created) => void;
    const createPartyBill = vi.fn(
      () =>
        new Promise<Created>((resolve) => {
          release = (value) => {
            answered = true;
            resolve(value);
          };
        }),
    );
    return { createPartyBill, answer: (value: Created) => release(value), created: () => answered };
  }
  const newBillItem = (el: TillApp) => switcher(el).querySelector<HTMLElement>("[data-new-bill]")!;

  it("a second tap on + New bill while the first is out sends nothing more, draws + New bill busy, and says nothing", async () => {
    const held = heldCreate();
    const { el } = await mountApp({
      createPartyBill: held.createPartyBill,
      getPartyBills: vi.fn(async () =>
        held.created() ? [bill("wo-7", 1), bill("wo-new", 2)] : [bill("wo-7", 1)],
      ),
    });
    const screen = await toTableOrder(el);

    emit(screen, "new-bill", {});
    emit(screen, "new-bill", {});
    await flush(el);
    await flush(el);
    expect(newBillAction(el).disabled).toBe(true);
    held.answer({ billId: "wo-new", revision: 4 });
    await flush(el);
    await flush(el);

    expect(held.createPartyBill).toHaveBeenCalledOnce();
    expect(banner(el)).toBeNull();
    expect(tableOrder(el)!.orderId).toBe("wo-new");
    expect(newBillItem(el).hasAttribute("aria-disabled")).toBe(false);
  });

  it("a bill chosen while + New bill is out stays on screen when the answer comes, and the switcher lists the new bill", async () => {
    const held = heldCreate();
    const { el } = await mountApp({
      createPartyBill: held.createPartyBill,
      getPartyBills: vi.fn(async () =>
        held.created()
          ? [bill("wo-7", 1), bill("wo-8", 2), bill("wo-new", 3)]
          : [bill("wo-7", 1), bill("wo-8", 2)],
      ),
    });
    await toTableOrder(el);

    await choose(el, "[data-new-bill]");
    await choose(el, '[data-switch-bill="wo-8"]');
    expect(tableOrder(el)!.orderId).toBe("wo-8");
    held.answer({ billId: "wo-new", revision: 4 });
    await flush(el);
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-8");
    expect(rows(el)).toEqual(["wo-7", "wo-8", "wo-new"]);
    expect(banner(el)).toBeNull();
    expect(await nextSavedBill(el)).toBe("wo-8");
  });

  it("a bill chosen while + New bill's own bills read is out stays on screen when that read answers", async () => {
    let created = false;
    let holdRead = false;
    let releaseRead!: () => void;
    const { el } = await mountApp({
      createPartyBill: vi.fn(async () => {
        created = true;
        holdRead = true;
        return { billId: "wo-new", revision: 4 };
      }),
      getPartyBills: vi.fn(async () => {
        if (holdRead) {
          holdRead = false;
          await new Promise<void>((resolve) => (releaseRead = resolve));
        }
        return created
          ? [bill("wo-7", 1), bill("wo-8", 2), bill("wo-new", 3)]
          : [bill("wo-7", 1), bill("wo-8", 2)];
      }),
    });
    await toTableOrder(el);

    await choose(el, "[data-new-bill]");
    await choose(el, '[data-switch-bill="wo-8"]');
    expect(tableOrder(el)!.orderId).toBe("wo-8");
    releaseRead();
    await flush(el);
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-8");
    expect(rows(el)).toEqual(["wo-7", "wo-8", "wo-new"]);
    expect(await nextSavedBill(el)).toBe("wo-8");
  });

  it("two bills chosen in a row while a draft save is out: the screen shows the last one once the save answers", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const saveDraft = vi.fn(drafts.saveDraft).mockImplementationOnce(async (...args) => {
      await held;
      return drafts.saveDraft(...args);
    });
    const { el } = await mountApp({
      saveDraft,
      getPartyBills: vi.fn(async () => [bill("wo-7", 1), bill("wo-8", 2), bill("wo-9", 3)]),
    });
    await toTableOrder(el);
    await ringCoffee(el, tableOrder(el)!);

    await choose(el, '[data-switch-bill="wo-8"]');
    await choose(el, '[data-switch-bill="wo-9"]');
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    release();
    await flush(el);
    await flush(el);
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-9");
    expect(saveDraft).toHaveBeenCalled();
    expect(new Set(saveDraft.mock.calls.map((call) => call[1].billId))).toEqual(new Set(["wo-7"]));
  });

  it("+ New bill saves the draft of the bill on screen before it asks for the new bill", async () => {
    const createPartyBill = vi.fn(async () => ({ billId: "wo-new", revision: 4 }));
    const { el } = await mountApp({ createPartyBill });
    await toTableOrder(el);
    await ringCoffee(el, tableOrder(el)!);
    const saveDraft = vi.mocked(drafts.saveDraft);
    const before = saveDraft.mock.calls.length;

    await choose(el, "[data-new-bill]");

    expect(saveDraft.mock.calls.slice(before).map((call) => call[1].billId)).toEqual(["wo-7"]);
    expect(saveDraft.mock.invocationCallOrder[before]).toBeLessThan(
      createPartyBill.mock.invocationCallOrder[0]!,
    );
    expect(tableOrder(el)!.orderId).toBe("wo-new");
  });

  it("+ New bill asks for no bill when the draft's save is refused, and stays on its bill", async () => {
    const createPartyBill = vi.fn(async () => ({ billId: "wo-new", revision: 4 }));
    const { el } = await mountApp({
      createPartyBill,
      saveDraft: vi.fn(drafts.saveDraft).mockRejectedValueOnce({
        code: "draft.out_of_date",
        status: 409,
      }),
    });
    await toTableOrder(el);
    await ringCoffee(el, tableOrder(el)!);

    await choose(el, "[data-new-bill]");
    await flush(el);

    expect(api.saveDraft).toHaveBeenCalled();
    expect(createPartyBill).not.toHaveBeenCalled();
    expect(tableOrder(el)!.orderId).toBe("wo-7");
  });

  it("a party command after + New bill carries the revision + New bill answered", async () => {
    const { el } = await mountApp({
      createPartyBill: vi.fn(async () => ({ billId: "wo-new", revision: 4 })),
    });
    await toTableOrder(el);
    await choose(el, "[data-new-bill]");

    emit(tableOrder(el)!, "name-party", { name: "Ana" });
    await flush(el);
    await flush(el);

    expect(api.setPartyName).toHaveBeenCalledWith("v-2", "Ana", 4);
  });

  it("a failed bills read after + New bill keeps the new bill on screen and says the table could not be read again", async () => {
    let created = false;
    const { el } = await mountApp({
      createPartyBill: vi.fn(async () => {
        created = true;
        return { billId: "wo-new", revision: 4 };
      }),
      getPartyBills: vi.fn(async () => {
        if (created) throw new TypeError("Failed to fetch");
        return [bill("wo-7", 1)];
      }),
    });
    await toTableOrder(el);

    await choose(el, "[data-new-bill]");
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-new");
    expect(banner(el)?.textContent?.trim()).toBe(t("table.reread_failed"));
  });

  it("A797 slice 11, worked example 3: back on Bill 1, the switcher says Bill 2 unsent once the floor read answers", async () => {
    let created = false;
    const { el } = await mountApp({
      createPartyBill: vi.fn(async () => {
        created = true;
        return { billId: "wo-new", revision: 4 };
      }),
      getPartyBills: vi.fn(async () =>
        created ? [bill("wo-7", 1), bill("wo-new", 2, { outstanding: "0.00" })] : [bill("wo-7", 1)],
      ),
      // The floor read answers with every saved draft holding dishes, as the server's does.
      getTablesState: vi.fn(async () => [
        {
          ...openTable,
          party: {
            ...openTable.party!,
            revision: created ? 4 : 3,
            billCount: created ? 2 : 1,
            unsentDrafts: drafts.drafts
              .filter((draft) => draft.lines.length > 0)
              .map((draft) => ({
                billId: draft.billId,
                billNumber: draft.billId === "wo-new" ? 2 : 1,
                ownerId: draft.ownerId,
                ownerName: draft.ownerName,
                lineCount: draft.lines.length,
                savedAt: "2026-08-17T10:00:00.000Z",
              })),
          },
        },
      ]),
    });
    await toTableOrder(el);
    await choose(el, "[data-new-bill]");
    expect(tableOrder(el)!.orderId).toBe("wo-new");
    await ringCoffee(el, tableOrder(el)!);

    await choose(el, '[data-switch-bill="wo-7"]');
    await flush(el);
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-7");
    const trigger = switcher(el).querySelector<HTMLElement>('[slot="trigger"]')!;
    expect(trigger.textContent!.replace(/\s+/g, " ").trim()).toBe("2 · Cuenta 1");
    expect(rows(el)).toEqual(["wo-7", "wo-new"]);
    expect(billValue(el, "wo-7")).toBe(euros("12.00"));
    expect(
      switcher(el).querySelector('[data-switch-bill="wo-new"] [data-bill-row-unsent-mark]'),
    ).not.toBeNull();
    expect(
      switcher(el)
        .querySelector('[data-switch-bill="wo-new"] .bill-row-unsent')
        ?.textContent?.trim(),
    ).toBe("Tu pedido sin enviar: 1 artículo");
  });

  describe("A1760: Close this bill", () => {
    const empty = (workingOrderId: string, billNumber: number, over: Partial<PartyBill> = {}) =>
      bill(workingOrderId, billNumber, { total: "0.00", outstanding: "0.00", ...over });

    /** Shows the empty bill wo-8 beside `others`, then chooses Close this bill on it. */
    async function closeEmpty(others: PartyBill[], overrides: Record<string, unknown> = {}) {
      let closed = false;
      const closeBill = vi.fn(async () => {
        closed = true;
        return { state: "bill_closed" as const };
      });
      const { el } = await mountApp({
        closeBill,
        finishTable: vi.fn().mockResolvedValue({ state: "closed" }),
        getPartyBills: vi.fn(async () => [
          ...others,
          empty("wo-8", 2, closed ? { status: "abandoned" } : {}),
        ]),
        ...overrides,
      });
      await toTableOrder(el);
      await choose(el, '[data-switch-bill="wo-8"]');
      expect(tableOrder(el)!.orderId).toBe("wo-8");
      emit(tableOrder(el)!, "close-bill", { workingOrderId: "wo-8" });
      await flush(el);
      await flush(el);
      await flush(el);
      return el;
    }

    it.each([
      ["a bill still owing money", bill("wo-7", 1)],
      ["another empty bill", empty("wo-7", 1)],
      ["a presented bill", bill("wo-7", 1, { status: "placed" })],
    ])("beside %s, closes the bill alone and shows that bill", async (_, other) => {
      const el = await closeEmpty([other]);

      expect(api.finishTable).not.toHaveBeenCalled();
      expect(api.closeBill).toHaveBeenCalledWith("wo-8", {
        expectedPartyRevision: 3,
        partyId: "v-2",
        expectedEdits: [expect.objectContaining({ billId: "wo-8" })],
      });
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      expect(switcher(el)).toBeNull();
      expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toContain("wo-7");
      expect(banner(el)).toBeNull();
      const [closing] = vi.mocked(api.closeBill).mock.invocationCallOrder;
      expect(
        vi.mocked(api.getPartyBills).mock.invocationCallOrder.filter((order) => order > closing!),
      ).toHaveLength(1);
    });

    it("a copied bill nobody has answered asks Has this table paid? of it", async () => {
      const el = await closeEmpty([], {
        getPartyBills: vi
          .fn()
          .mockResolvedValue([bill("wo-7", 1), empty("wo-8", 2, { fromCopy: true, revision: 5 })]),
        closeBill: vi.fn().mockRejectedValue({
          code: "copied_bill.unanswered",
          status: 409,
          workingOrderId: "wo-8",
        }),
      });

      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull(),
      );
      expect(banner(el)?.textContent ?? "").not.toContain(t("table.error"));
      expect(tableOrder(el)!.orderId).toBe("wo-8");
    });

    it.each([
      ["a paid bill", bill("wo-7", 1, { status: "settled", outstanding: "0.00" })],
      ["a bill its guests left unpaid", bill("wo-7", 1, { leftUnpaid: true })],
    ])(
      "beside %s, which owes nothing, closes the bill and leaves the table seated",
      async (_, beside) => {
        const el = await closeEmpty([beside]);

        expect(api.closeBill).toHaveBeenCalledWith("wo-8", {
          expectedPartyRevision: 3,
          partyId: "v-2",
          expectedEdits: [expect.objectContaining({ billId: "wo-8" })],
        });
        expect(api.finishTable).not.toHaveBeenCalled();
        expect(banner(el)).toBeNull();
        expect(tableOrder(el)!.billGone).toBeNull();
        expect(tableOrder(el)!.party?.id).toBe("v-2");
        expect(tableOrder(el)!.orderId).toBe("wo-7");
        expect(switcher(el)).toBeNull();
        expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toContain("wo-7");
        const [closing] = vi.mocked(api.closeBill).mock.invocationCallOrder;
        expect(
          vi
            .mocked(api.getTablesState)
            .mock.invocationCallOrder.filter((order) => order > closing!),
        ).not.toHaveLength(0);
      },
    );

    it("when another till closed the other bill meanwhile, says this is the table's only bill and keeps it on screen without the row", async () => {
      let refused = false;
      const { el } = await mountApp({
        getPartyBills: vi.fn(async () => [
          empty("wo-7", 1, refused ? { status: "abandoned" } : {}),
          empty("wo-8", 2),
        ]),
        closeBill: vi.fn(async () => {
          refused = true;
          throw { code: "bill.last_bill", status: 409 };
        }),
        finishTable: vi.fn().mockResolvedValue({ state: "closed" }),
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      });
      await toTableOrder(el);
      await choose(el, '[data-switch-bill="wo-8"]');
      const closeRow = () =>
        tableOrder(el)!.shadowRoot!.querySelector('[data-table-menu] [data-action="close-bill"]');
      expect(closeRow()).not.toBeNull();

      emit(tableOrder(el)!, "close-bill", { workingOrderId: "wo-8" });
      await flush(el);
      await flush(el);
      await flush(el);

      expect(api.closeBill).toHaveBeenCalledTimes(1);
      expect(banner(el)!.textContent).toContain(codeMessage("bill.last_bill"));
      expect(api.finishTable).not.toHaveBeenCalled();
      expect(tableOrder(el)!.party?.id).toBe("v-2");
      expect(tableOrder(el)!.orderId).toBe("wo-8");
      expect(switcher(el)).toBeNull();
      expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toContain("wo-8");
      expect(closeRow()).toBeNull();
    });

    it("when the other bill moved away meanwhile, shows no bill and no closed one", async () => {
      const closed = () => vi.mocked(api.closeBill).mock.calls.length > 0;
      const el = await closeEmpty([], {
        getPartyBills: vi.fn(async () => [
          ...(closed() ? [] : [empty("wo-7", 1)]),
          empty("wo-8", 2, closed() ? { status: "abandoned" } : {}),
        ]),
      });

      expect(api.finishTable).not.toHaveBeenCalled();
      expect(banner(el)).toBeNull();
      expect(tableOrder(el)!.party?.id).toBe("v-2");
      expect(tableOrder(el)!.orderId).toBeUndefined();
      expect(rows(el)).toEqual([]);
    });

    it("a failed bills read after the close keeps the other bill listed and says the table could not be read again", async () => {
      const closed = () => vi.mocked(api.closeBill).mock.calls.length > 0;
      const el = await closeEmpty([], {
        getPartyBills: vi.fn(async () => {
          if (closed()) throw new TypeError("Failed to fetch");
          return [bill("wo-7", 1), empty("wo-8", 2)];
        }),
      });

      expect(api.closeBill).toHaveBeenCalledTimes(1);
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      expect(switcher(el)).toBeNull();
      expect(tableOrder(el)!.bills.map((bill) => bill.workingOrderId)).toContain("wo-7");
      expect(banner(el)?.textContent?.trim()).toBe(t("table.reread_failed"));
    });

    it("a close asked for a bill no longer on screen sends nothing", async () => {
      const { el } = await mountApp({
        closeBill: vi.fn().mockResolvedValue({ state: "bill_closed" }),
        getPartyBills: vi.fn().mockResolvedValue([bill("wo-7", 1), empty("wo-8", 2)]),
      });
      await toTableOrder(el);
      await choose(el, '[data-switch-bill="wo-7"]');

      emit(tableOrder(el)!, "close-bill", { workingOrderId: "wo-8" });
      await flush(el);

      expect(api.closeBill).not.toHaveBeenCalled();
      expect(tableOrder(el)!.orderId).toBe("wo-7");
    });

    it.each(["en-GB", "es-ES"])(
      "a bill dishes reached meanwhile says so in its own words (%s)",
      async (locale) => {
        setLocale(locale);
        const el = await closeEmpty([bill("wo-7", 1)], {
          closeBill: vi.fn().mockRejectedValue({ code: "bill.not_empty", status: 409 }),
        });

        expect(banner(el)!.textContent).toContain(codeMessage("bill.not_empty"));
        expect(tableOrder(el)!.orderId).toBe("wo-8");
      },
    );

    it("a bill paid meanwhile says it cannot be closed, and the bills are read again", async () => {
      const el = await closeEmpty([bill("wo-7", 1)], {
        closeBill: vi.fn().mockRejectedValue({ code: "bill.payments_received", status: 409 }),
      });

      expect(banner(el)!.textContent).toContain(t("table.close_bill_paid"));
      const [closing] = vi.mocked(api.closeBill).mock.invocationCallOrder;
      expect(Math.max(...vi.mocked(api.getPartyBills).mock.invocationCallOrder)).toBeGreaterThan(
        closing!,
      );
    });
  });
});
