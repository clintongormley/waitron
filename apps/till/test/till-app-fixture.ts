import { balanceOf } from "./bill-pay-app.js";
import { deviceZonesFixture } from "./device-zones.js";
import { passBoard } from "./pass-board-fixtures.js";
import {
  billOptions,
  billRow,
  transactionRow,
  listPage,
  resolvedDates,
} from "./find-bill-fixtures.js";
import { vi, type Mock } from "vitest";
import {
  coffeeName,
  coffeeCustomerName,
  spanishLocaleLabel,
  spanishReceiptQr,
} from "./i18n/till-app-text.js";
import {
  adjustmentStubs,
  cancellationStubs,
  draftServer,
  mountWidget,
  openTillMore,
  servedMenus,
  startCounterBasket,
  type DraftServer,
} from "../src/widgets/test-helpers.js";
import { pricingUnitOf } from "@waitron/shared";
import { productUnit } from "../src/widgets/product-name.js";
import type { TillApp } from "../src/till-app.js";
import type { TillCounterScreen } from "../src/screens/till-counter-screen.js";
import type { TillLockScreen } from "../src/screens/till-lock-screen.js";
import type { TillScheduleScreen } from "../src/screens/till-schedule-screen.js";
import type { TillTableOrderScreen } from "../src/screens/till-table-order-screen.js";
import type { TillTenderPay } from "../src/widgets/tender-pay.js";
import type { CapabilityFlag } from "../src/layout.js";
import type { TillApi } from "../src/api/client.js";
import type { TillSaleResult } from "../src/api/payments-api.js";
import type { TillMenu, TillProduct, ZoneOffers } from "../src/api/menu-api.js";

export const defaultMenu = { id: "cat-default", name: "Carta", isDefault: true };

export const coffee: TillProduct = {
  id: "cafe",
  menuItemId: "menu-item-cafe-0",
  name: coffeeName,
  customerName: { es: coffeeCustomerName },
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
  menuId: "cat-default",
  menuName: "Carta",
};

export const saleResult: TillSaleResult = {
  receiptTrim: {},
  venueAddress: [],
  receiptSettings: { printAddress: false },
  orderLabel: null,
  orderNumber: 1,
  invoiceNumber: "F-0001",
  issuedAt: "2026-08-05T10:00:00.000Z",
  total: "3.00",
  vatBreakdown: [{ rate: "21", base: "2.48", tax: "0.52" }],
  lines: [{ descriptions: { "es-ES": coffeeName }, quantity: "2", gross: "3.00" }],
  tender: { method: "cash", change: "2.00" },
  qr: spanishReceiptQr,
};

export const till = {
  onboardingIntent: "prepare" as const,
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
  capabilities: [
    "print-receipt",
    "show-station",
    "show-expo",
    "show-schedule",
    "take-cash",
  ] as CapabilityFlag[],
  inactivityTimeoutSeconds: null as number | null,
  nodeId: "n1",
  servers: [] as {
    nodeId: string;
    url: string;
    standing: "serving-primary" | "serving-secondary" | "sell-only";
  }[],
  simplifiedInvoiceLimit: "3000.00" as string | null,
};

export const placedResult = {
  id: "wo-1",
  status: "placed" as const,
  invoiceNumber: "A/1",
  issuedAt: "2026-08-06T10:00:00.000Z",
  total: "3.00",
  qr: "x",
  vatBreakdown: [{ rate: "21", base: "2.48", tax: "0.52" }],
};

export const defaultStation = {
  id: "st-default",
  name: "Cocina",
  displayOrder: 0,
  isDefault: true,
  active: true,
  open: true,
};

export function fixtureOffers(
  zoneOffers: { menus: TillMenu[]; products: TillProduct[] },
  zonePolicy: Partial<ZoneOffers["context"]> = {},
): ZoneOffers {
  const defaultMenuId = zoneOffers.menus.find((menu) => menu.isDefault)?.id ?? null;
  const offers = zoneOffers.products.map((product, index): ZoneOffers["offers"][number] => ({
    id: product.menuItemId ?? `menu-item-${product.id}-${index}`,
    menuId: product.menuId ?? defaultMenuId ?? "menu-fixture",
    productId: product.productId ?? product.id,
    grossPrice: product.unitPrice,
    unitPrice: product.unitPrice,
    available: true,
    image: null,
    description: null,
    menuName: product.menuName ?? zoneOffers.menus[0]?.name ?? "Menu",
    placements: [[]],
    name: product.name,
    customerName: product.customerName ?? null,
    kitchenName: product.kitchenName ?? null,
    // `productUnit` is the till's own fallback, reused so the fixture cannot drift from it.
    unit: productUnit(product),
    category: product.category ?? "Other",
    allergens: product.allergens,
    diet: product.diet ?? null,
    dietOverride: product.dietOverride ?? null,
    // The source `TillProduct` types the declarations looser than the offer's wire shape (plain
    // `string[]`), so the fixture narrows them — the fixtures only ever supply real labels.
    dietaryDeclarations: (product.dietaryDeclarations ??
      []) as ZoneOffers["offers"][number]["dietaryDeclarations"],
    offeredModifiers: (product.offeredModifiers ?? []).map((entry) =>
      entry.kind === "extras"
        ? {
            ...entry,
            items: entry.items.map((item) => ({
              ...item,
              image: null,
              available: true,
            })),
          }
        : { ...entry, publishedDefaultLabelId: entry.defaultLabelId },
    ),
    variants: (product.variants ?? []).map(
      (variant): ZoneOffers["offers"][number]["variants"][number] => ({
        id: variant.id,
        name: variant.name,
        customerName: variant.customerName ?? null,
        kitchenName: variant.kitchenName ?? null,
        image: variant.image ?? null,
        unitPrice: variant.unitPrice,
        menuPrice: null,
        available: variant.available,
        unit: productUnit(product),
        pricingUnit: pricingUnitOf(productUnit(product).hardwareUnit),
        category: product.category ?? "Other",
        allergens: product.allergens,
        diet: product.diet ?? null,
        dietOverride: product.dietOverride ?? null,
        dietaryDeclarations: (product.dietaryDeclarations ??
          []) as ZoneOffers["offers"][number]["dietaryDeclarations"],
        courseId: product.courseId ?? null,
      }),
    ),
    courseId: product.courseId ?? null,
  }));
  return {
    service: {
      open: true,
      zoneOpen: true,
      periodName: null,
      periodOccurrenceKey: "fixture-period-1",
      keepOpen: null,
      closedZoneName: null,
    },
    context: {
      dining: null,
      departmentName: "Restaurant",
      zoneId: "zone-counter",
      departmentId: "department-default",
      serviceMode: "prepay",
      ...zonePolicy,
    },
    defaultMenuId,
    // No `versionId`: a line added from these offers asserts no version, so the wire bodies the
    // suites pin are the ones a till sends against the live version.
    menus: servedMenus(zoneOffers.menus, offers) as ZoneOffers["menus"],
    offers,
  };
}

export function stubApi(overrides: Record<string, unknown> = {}): TillApi {
  const api = {
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"])),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    setWorkingOrderLabel: vi.fn(async (_id: string, request: { revision: number }) => ({
      revision: request.revision + 1,
    })),
    getKitchenNote: vi.fn(async (scope: { workingOrderId: string } | { partyId: string }) => ({
      scope,
      note: null,
      revision: 0,
      ownerRevision: 0,
    })),
    getTill: vi.fn().mockResolvedValue(till),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
    listBills: vi.fn().mockResolvedValue(listPage()),
    listTransactions: vi
      .fn()
      .mockResolvedValue({ ...listPage([transactionRow()]), dates: resolvedDates }),
    getFindBill: vi.fn().mockResolvedValue(
      billRow({
        workingOrderId: "wo-debt",
        collectionStatus: "waiting_for_payment",
        stillOwed: "30.00",
        invoiceNumber: "A/12",
      }),
    ),
    getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
    getReceiptEmailDeliveries: vi.fn().mockResolvedValue(null),
    getRefundableTenders: vi.fn().mockResolvedValue([]),
    listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]),
    login: vi.fn().mockResolvedValue({ personId: "p1", permissions: [], locale: "en-GB" }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: spanishLocaleLabel },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "es-ES",
      loginDefault: "es-ES",
    }),
    putLocale: vi.fn().mockResolvedValue(undefined),
    reportBattery: vi.fn().mockResolvedValue(undefined),
    listDefaultZoneOffers: vi
      .fn()
      .mockResolvedValue(
        fixtureOffers(
          { menus: [defaultMenu], products: [coffee] },
          overrides.zonePolicy as Partial<ZoneOffers["context"]>,
        ),
      ),
    recordSale: vi.fn().mockResolvedValue(saleResult),
    pay: vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult }),
    parkOrder: vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 5 }),
    setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 1 }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [] }),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    retrieveWorkingOrder: vi.fn(async (id: string) => ({
      zoneId: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 3 },
      id,
      orderNumber: 5,
      label: "Table 4",
      billName: "Table 4",
      revision: 3,
      discounts: [],
      lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
    })),
    abandonWorkingOrder: vi.fn().mockResolvedValue(undefined),
    updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 4 }),
    placeOrder: vi.fn().mockResolvedValue(placedResult),
    collectOrder: vi.fn().mockResolvedValue(saleResult),
    reprint: vi.fn().mockResolvedValue(undefined),
    printReceipt: vi.fn().mockResolvedValue(undefined),
    openDrawer: vi.fn().mockResolvedValue(undefined),
    listDrawerAuthorizers: vi
      .fn()
      .mockResolvedValue([{ personId: "sup-1", displayName: "Responsable" }]),
    listStations: vi.fn().mockResolvedValue([defaultStation]),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    advanceTicketItem: vi.fn().mockResolvedValue(undefined),
    markCollected: vi.fn().mockResolvedValue(undefined),
    bumpBillReady: vi.fn().mockResolvedValue(undefined),
    markCourseAway: vi.fn().mockResolvedValue(undefined),
    getTablesState: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue([]),
    seatTable: vi.fn().mockResolvedValue({ tabId: "wo-new", orderNumber: 12 }),
    getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
    getBillBalance: vi.fn(async (id: string) =>
      balanceOf({ workingOrderId: id, total: "3.00", outstanding: "3.00" }),
    ),
    listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [], printProblems: [] }),
    fireGroup: vi.fn().mockResolvedValue({ revision: 4 }),
    fireCourse: vi.fn().mockResolvedValue(undefined),
    markServed: vi.fn().mockResolvedValue({ revision: 4 }),
    setLineCourse: vi.fn().mockResolvedValue(undefined),
    sendLines: vi.fn().mockResolvedValue(undefined),
    ...adjustmentStubs(),
    ...cancellationStubs("wo-7"),
    moveGuests: vi.fn().mockResolvedValue({ partyId: "v-2", billIds: ["wo-7"] }),
    joinTables: vi.fn().mockResolvedValue({ partyId: "v-2", billIds: ["wo-7"] }),
    mergeBills: vi.fn().mockResolvedValue(undefined),
    moveDishes: vi.fn().mockResolvedValue({ billId: "wo-check" }),
    logout: vi.fn().mockResolvedValue(undefined),
    // A remounted app finds the note an earlier mount wrote; unless a test says otherwise, the box no
    // longer holds that sign-in, so the remount shows the lock screen.
    resume: vi.fn().mockRejectedValue({ code: "session.required", status: 401 }),
    listDrafts: drafts.listDrafts,
    saveDraft: drafts.saveDraft,
    submitDraft: drafts.submitDraft,
    setServiceZone: vi.fn(),
    // `getDevDevices` rejects by default, so the default boot is not the dev chooser; `getDeviceIdentity`
    // resolves an enrolled `till`, so the default boot lands on the login (lock) screen.
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
      kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
    }),
    getDevicePassBoard: vi.fn().mockResolvedValue({
      board: passBoard(),
      stations: [],
      zones: null,
      display: { showNonPassStations: true },
    }),
    getDeviceStationScreen: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    join: vi.fn().mockResolvedValue({ joinId: "dev-1", verificationNumber: "47" }),
    joinStatus: vi.fn().mockResolvedValue({ status: "pending" }),
    deviceAdvance: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as TillApi;
  if (!("listZoneOffers" in overrides)) {
    api.listZoneOffers = vi.fn(async () => api.listDefaultZoneOffers());
  }
  return api;
}

/** Drains the microtask queue (settling awaited API promises + chained awaits) then Lit's render. */
export async function flush(el: TillApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

export const lock = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillLockScreen>("till-lock-screen");

export const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen");

export const schedule = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillScheduleScreen>("till-schedule-screen");

export const shell = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElement & { activeScreen?: string }>("till-shell");

export const counterBody = (el: TillApp) => counter(el);

export const tenderPay = (el: TillApp) =>
  counterBody(el)!.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;

export function emit(source: Element, type: string, detail?: unknown): void {
  if (
    (type === "set-line-course" || type === "send-lines") &&
    typeof detail === "object" &&
    detail !== null &&
    !Object.hasOwn(detail, "expectedEdit")
  )
    detail = { ...detail, expectedEdit: (source as TillTableOrderScreen).billEdit };
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

export async function openMore(el: TillApp, layer?: "bills" | "phone" | "you") {
  return openTillMore(shell(el)!, layer);
}

type SessionActivityMethod =
  "configure" | "idleDeadline" | "noteInteraction" | "reacquire" | "start" | "stop";

export function fakeSessionActivity(): Record<SessionActivityMethod, Mock> {
  return {
    configure: vi.fn(),
    idleDeadline: vi.fn(() => null),
    noteInteraction: vi.fn(),
    reacquire: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

/** Boots the app, settles boot, and logs a person in — leaving the app on the counter. */
export async function toCounter(
  el: TillApp,
  basket = true,
  permissions: string[] = [],
): Promise<TillCounterScreen> {
  await flush(el);
  // Log in as an operator without `venue.configure` by default — the permission tests below drive
  // one holding it.
  emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions });
  await flush(el);
  if (basket) await startCounterBasket(el);
  return counter(el)!;
}

export let currentApi: TillApi;

export async function mountApp(overrides: Record<string, unknown> = {}, theme?: "light" | "dark") {
  const { smallScreen = false, ...apiOverrides } = overrides;
  currentApi = stubApi(apiOverrides);
  return mountWidget<TillApp>(
    "till-app",
    { api: currentApi, smallScreen: smallScreen === true },
    theme,
  );
}

/** The server's side of the party's drafts, fresh for each test. */
export let drafts: DraftServer;

export function setCurrentApi(api: TillApi): void {
  currentApi = api;
}

export function resetDraftServer(): void {
  drafts = draftServer(() => ({ tabId: "wo-7", revision: 4, groups: [] }));
  drafts.bills.add("wo-7");
  drafts.bills.add("wo-new");
}
