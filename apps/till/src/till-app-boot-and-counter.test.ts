import { usePressClock, pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import { asPage } from "../test/page-layout.js";
import { counterOrderAfterCard, parkedAtCounter } from "../test/till-app-shared.js";
import { balanceOf } from "../test/bill-pay-app.js";
import { deferred } from "../test/clock-app.js";
import { zone as floorZone } from "../test/party-app-fixture.js";
import type { TillKitchenScreens } from "./screens/till-kitchen-screens.js";
import { liveReadFixture } from "../test/live-connection.js";
import { receiptLine, appRefusal, appRefusals, pressOrder } from "../test/order-refusal.js";
import { invoiceBack, invoiceScreen } from "../test/invoice-screen.js";
import { openTestTable } from "../test/open-test-table.js";
import { idleLiveReadFor, openAllZones } from "./widgets/test-helpers.js";
import { navigate } from "../test/floor-navigation.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { deviceZonesFixture, deviceZonesFor } from "../test/device-zones.js";
import { passBoard, passCard, passItem } from "../test/pass-board-fixtures.js";
import { receiptPrinterEquipment } from "../test/pay-equipment-fixtures.js";
import { discardUnsavedLeave, cashCollection, receivedCash } from "../test/bill-pay-app.js";
import { collectFindBillCashExact } from "../test/cash-pay.js";
import {
  transactionRow,
  billRow,
  billOptions,
  listPage,
  resolvedDates,
} from "../test/find-bill-fixtures.js";
import { page, userEvent } from "vitest/browser";
import {
  applyTokens,
  currentContentLanguages,
  startVenueTheme,
  VENUE_THEME_STORAGE_KEY,
} from "@waitron/ui";
import { FIXTURE_ANSWER } from "@waitron/ui/test/venue-theme-fixture.js";
import { png } from "@waitron/ui/test/venue-logo-fixture.js";
import { formatMoney, type ContentLanguages } from "@waitron/shared";
import { BUILD_CHANGED_EVENT, watchBuild } from "@waitron/diagnostics";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  blurAll,
  cleanupWidgets,
  counterInvoiceAction,
  counterTicketMenu,
  expectNoA11yViolations,
  mountWidget,
  openTillMore,
  startCounterBasket,
  loadPhoneFont,
  PHONE_FONT,
  textRects,
  pageAt,
  panelBackButton,
  resetPage,
  servedMenus,
} from "./widgets/test-helpers.js";
import indexHtml from "../index.html?raw";
import { productUnit } from "./widgets/product-name.js";
import { TillApp } from "./till-app.js";
import { SessionActivity } from "./session-activity.js";
import { ServerRouter } from "./api/server-router.js";
import { TillApi as TillClient } from "./api/client.js";
import { currentLocale, fill, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { DEV_DEVICE_STORAGE_KEY } from "./api/dev-device.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillStationScreen } from "./screens/till-station-screen.js";
import type { TillTicketView } from "./screens/till-ticket-view.js";
import type { CapabilityFlag } from "./layout.js";
import type { MadeHereItem, TillApi } from "./api/client.js";
import type { TableParty } from "./api/floor-api.js";
import type { TillSaleResult } from "./api/payments-api.js";
import type { KitchenScreenKind, ResolvedKitchenScreen } from "./api/device-session-api.js";
import type { ServiceZoneSummary, TillMenu, TillProduct, ZoneOffers } from "./api/menu-api.js";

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

const defaultMenu = { id: "cat-default", name: "Menu", isDefault: true };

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
  qr: "https://example.test/vf?nif=B1&num=F-0001&date=05-08-2026&total=3.00",
};

function kitchenScreen(kind: KitchenScreenKind, available = true): ResolvedKitchenScreen {
  return {
    kind,
    available,
    stations: [],
    zones: null,
    showNonPassStations: true,
  };
}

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
  capabilities: ["print-receipt", "show-station", "show-expo", "show-schedule"] as CapabilityFlag[],
  inactivityTimeoutSeconds: null as number | null,
  nodeId: "n1",
  servers: [],
};

function zoneOffers(
  menu: { menus: TillMenu[]; products: TillProduct[] },
  zoneId: string,
  serviceMode: ServiceZoneSummary["serviceMode"] = "prepay",
  defaultMenuId: string | null = menu.menus.find((menu) => menu.isDefault)?.id ?? null,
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
      zoneId,
      departmentId: "department-default",
      serviceMode,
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

const zone = (id: string, serviceMode: ServiceZoneSummary["serviceMode"]): ServiceZoneSummary => ({
  id,
  name: id,
  departmentId: `department-${id}`,
  departmentName: id,
  serviceMode,
});

let api: TillApi;
function stubApi(overrides: Record<string, unknown> = {}): TillApi {
  return idleLiveReadFor({
    getBillBalance: vi.fn(async (workingOrderId: string) =>
      balanceOf({ workingOrderId, total: "0.00", outstanding: "0.00" }),
    ),
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["look-zone"])),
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
    getFindBill: vi.fn(async (id: string) => ({ ...billRow({ workingOrderId: id }), edit: null })),
    getTill: vi.fn().mockResolvedValue(till),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: "Spanish" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "es-ES",
    }),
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
      .mockResolvedValue(zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter")),
    listZoneOffers: vi.fn(),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [] }),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    getDevicePassBoard: vi.fn().mockResolvedValue({
      board: passBoard(),
      stations: [],
      zones: null,
      display: { showNonPassStations: true },
    }),
    getTablesState: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue([]),
    recordSale: vi.fn().mockResolvedValue(saleResult),
    pay: vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult }),
    retrieveWorkingOrder: vi.fn(),
    listSentDepartmentTransfers: vi.fn().mockResolvedValue({ requests: [] }),
    reprint: vi.fn().mockResolvedValue(undefined),
    printReceipt: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as TillApi);
}

function fakeSessionActivity() {
  return {
    configure: vi.fn(),
    noteInteraction: vi.fn(),
    reacquire: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

async function mountApp(overrides: Record<string, unknown> = {}, props: Partial<TillApp> = {}) {
  api = stubApi(overrides);
  return mountWidget<TillApp>("till-app", { api, smallScreen: false, ...props });
}

async function flush(el: TillApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

function emit(source: Element, type: string, detail?: unknown): void {
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const lock = (el: TillApp) => el.shadowRoot!.querySelector<TillLockScreen>("till-lock-screen");
const shell = (el: TillApp) =>
  el.shadowRoot!.querySelector<
    HTMLElement & {
      activeScreen?: string;
      formFactor?: string;
      loadLocales?: () => Promise<unknown>;
      showCounter: boolean;
      counterZones: readonly { id: string; name: string }[];
    }
  >("till-shell");
const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen");
const ticket = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTicketView>("till-ticket-view, till-settlement-document-dialog");
const banner = (el: TillApp) => appRefusal(el);
const privateState = <T>(el: TillApp, field: string): T =>
  (el as unknown as Record<string, T>)[field]!;

async function toCounter(el: TillApp, permissions: string[] = []): Promise<TillCounterScreen> {
  await flush(el);
  emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions });
  await flush(el);
  return counter(el)!;
}

/** Stands in for the page's `setTimeout` so the one-minute content-language refresh can be fired by
 * hand; every other delay still runs on the real timer. */
function captureMinuteTimers() {
  const realSetTimeout = window.setTimeout.bind(window);
  const minuteTimers: (() => void)[] = [];
  const spy = vi.spyOn(window, "setTimeout").mockImplementation(((
    handler: () => void,
    ms?: number,
  ) => {
    if (ms === 60_000) {
      minuteTimers.push(handler);
      return 0;
    }
    return realSetTimeout(handler, ms);
  }) as unknown as typeof window.setTimeout);
  return { minuteTimers, restore: () => spy.mockRestore() };
}

beforeEach(() => {
  setLocale("es-ES");
  sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
});
const initialUrl = location.href;
afterEach(() => {
  cleanupWidgets();
  localStorage.removeItem("waitron.makeNow.till-dev");
  history.replaceState(null, "", initialUrl);
});

describe("the POS presentation", () => {
  it("keeps the bottom bar and layered More while a wide till reads its opening zones", async () => {
    let answer!: (zones: ReturnType<typeof deviceZonesFixture>) => void;
    const getDeviceZones = vi.fn(
      () => new Promise<ReturnType<typeof deviceZonesFixture>>((resolve) => (answer = resolve)),
    );
    const { el } = await mountApp({ getDeviceZones });
    await toCounter(el);
    await vi.waitFor(() => expect(getDeviceZones).toHaveBeenCalledOnce());
    try {
      const bar = shell(el)!.shadowRoot!.querySelector("[data-floor-bar]");
      expect(bar).not.toBeNull();
      expect(bar!.querySelector("[data-floor-bar] > button")).toHaveProperty("disabled", true);
      expect(bar!.querySelector("[data-view-toggle]")).toBeNull();
      const more =
        bar!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>('[data-test="more-menu"]')!;
      expect(more.querySelector('[data-floor-layer-link="phone"]')).not.toBeNull();
    } finally {
      answer(deviceZonesFixture());
    }
    await vi.waitFor(() => expect(counter(el)).not.toBeNull());
  });

  it.each([
    [390, 844, true],
    [844, 390, true],
    [1280, 800, false],
  ] as const)(
    "shows separate table shapes with the zone control disabled at %i × %i",
    async (width, height, smallScreen) => {
      await pageAt(width, height);
      onTestFinished(resetPage);
      if (smallScreen) history.replaceState(null, "", "/app/tabs/floor");
      const chosen = deviceZonesFixture([], ["look-zone"]);
      let answer!: (value: typeof chosen) => void;
      const getDeviceZones = vi.fn(
        () => new Promise<typeof chosen>((resolve) => (answer = resolve)),
      );
      const { el } = await mountApp(
        {
          getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
          getDeviceZones,
          listZones: vi.fn().mockResolvedValue([{ ...floorZone, id: "look-zone" }]),
        },
        { smallScreen },
      );
      await toCounter(el);
      await vi.waitFor(() => expect(getDeviceZones).toHaveBeenCalledOnce());
      const chooser = () =>
        shell(el)?.shadowRoot?.querySelector<HTMLButtonElement>("[data-floor-bar] > button");
      const floor = () => el.shadowRoot!.querySelector("till-floor-screen");
      const standIns = () =>
        (floor()?.shadowRoot ?? el.shadowRoot!).querySelectorAll(
          ".first-floor-read wt-placeholder",
        );
      let openingWidth: number;
      try {
        await vi.waitFor(() => expect(standIns()).toHaveLength(8));
        const positions = [...standIns()].map((item) => item.getBoundingClientRect());
        expect(new Set(positions.map(({ left }) => left)).size).toBe(2);
        expect(chooser()?.disabled).toBe(true);
        openingWidth = chooser()!.getBoundingClientRect().width;
      } finally {
        answer(chosen);
      }
      await vi.waitFor(() => {
        expect(floor()).not.toBeNull();
        expect(floor()?.firstRead).toBeUndefined();
      });
      await vi.waitFor(() => expect(chooser()?.disabled).toBe(false));
      if (width >= 844) expect(chooser()!.getBoundingClientRect().width).toBe(openingWidth);
    },
  );

  it("lists a station allowed by the live till profile on All zones", async () => {
    const counts = vi.fn().mockResolvedValue({});
    const { el } = await mountApp({
      getKitchenEntryCounts: counts,
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
        kitchenScreens: [
          {
            ...kitchenScreen("station"),
            stations: [{ id: "grill", name: "Grill", available: true }],
          },
        ],
      }),
    });
    await toCounter(el);
    await openAllZones(shell(el)!);
    await expect.element(page.getByRole("button", { name: "Grill" })).toBeVisible();
    const signal = counts.mock.calls[0]![0].signal;
    expect(signal.aborted).toBe(false);
    const counter = shell(el)!
      .querySelector("till-floor-screen")!
      .shadowRoot!.querySelector("[data-floor-overview-counter]")!;
    await userEvent.click(counter.shadowRoot!.querySelector("button")!);
    await vi.waitFor(() => expect(shell(el)!.querySelector("till-floor-screen")).toBeNull());
    expect(signal.aborted).toBe(true);
  });

  it.each([
    { width: 844, height: 390, expected: "phone-portrait" },
    { width: 1180, height: 820, expected: "till" },
    { width: 820, height: 1180, expected: "till" },
    { smallScreen: true, width: 1180, height: 820, expected: "phone-portrait" },
    { smallScreen: false, width: 844, height: 390, expected: "till" },
  ])(
    "opens Counter with the $expected layout on a $width × $height screen",
    async ({ width, height, smallScreen, expected }) => {
      const screenWidth = vi.spyOn(window.screen, "width", "get").mockReturnValue(width);
      const screenHeight = vi.spyOn(window.screen, "height", "get").mockReturnValue(height);
      onTestFinished(() => {
        screenWidth.mockRestore();
        screenHeight.mockRestore();
      });
      const { el } = await mountApp(
        {
          getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
          getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, [], null)),
          listZoneOffers: vi
            .fn()
            .mockResolvedValue(
              zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter"),
            ),
          getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "till-dev", formFactor: "pos" }),
        },
        { smallScreen },
      );
      await toCounter(el);
      await vi.waitFor(() => expect(counter(el)).not.toBeNull());
      expect(shell(el)!.formFactor).toBe(expected);
      expect(shell(el)!.shadowRoot!.querySelector("[data-floor-bar]")).not.toBeNull();
      expect(shell(el)!.shadowRoot!.querySelector("[data-view-toggle]")).toBeNull();
    },
  );
});

describe("till-app session activity", () => {
  it.each([
    [["prepare-orders", "run-the-pass"], true],
    [["prepare-orders"], false],
  ] as const)(
    "opens an enrolled pass screen without asking for a station (%j)",
    async (capabilities, runsPass) => {
      const board = { board: passBoard(), stations: [], zones: null };
      const getDeviceStationScreen = vi.fn().mockRejectedValue({ code: "device.unauthorized" });
      const getDevicePassBoard = vi.fn().mockResolvedValue(board);
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "pass-device",
          name: "Pass display",
          formFactor: "kds",
          kitchenScreens: [kitchenScreen("pass")],
        }),
        getDeviceStationScreen,
        getDevicePassBoard,
      });
      await flush(el);
      const screen = el.shadowRoot!.querySelector<
        HTMLElement & {
          deviceMode: boolean;
          initialBoard: unknown;
          runsPass: boolean;
          deviceName?: string;
        }
      >("till-pass-screen");
      expect(screen).not.toBeNull();
      expect(screen!.deviceMode).toBe(true);
      expect(screen!.initialBoard).toBe(board);
      expect(screen!.runsPass).toBe(runsPass);
      expect(screen!.deviceName).toBe("Pass display");
      expect(getDevicePassBoard).toHaveBeenCalledTimes(1);
      expect(getDeviceStationScreen).not.toHaveBeenCalled();
    },
  );

  it("keeps an enrolled station screen on its station board", async () => {
    const getDeviceStationScreen = vi.fn().mockResolvedValue({
      stations: [
        {
          name: "Kitchen",
          available: true,
          today: {
            open: true,
            isDefault: true,
            byHand: null,
            sendsTo: null,
            why: "default" as const,
          },
          id: "st-1",
          queue: [],
          notices: [],
          printersDown: [],
        },
      ],
    });
    const getDevicePassBoard = vi.fn().mockRejectedValue({ code: "device.unauthorized" });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities: [] }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "station-device",
        name: "Grill",
        formFactor: "kds",
        kitchenScreens: [kitchenScreen("station")],
      }),
      getDeviceStationScreen,
      getDevicePassBoard,
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-station-screen")).not.toBeNull();
    expect(getDeviceStationScreen).toHaveBeenCalledTimes(1);
    expect(getDevicePassBoard).not.toHaveBeenCalled();
  });

  it("a kitchen display's station screen gets its columns scope: this box and this device", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities: [] }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "station-device",
        name: "Grill",
        formFactor: "kds",
        kitchenScreens: [kitchenScreen("station")],
      }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({ stations: [] }),
      getDevicePassBoard: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    });
    await flush(el);
    const screen = el.shadowRoot!.querySelector<TillStationScreen>("till-station-screen");
    expect(screen).not.toBeNull();
    expect(screen!.serverOrigin).toBe(location.origin);
    expect(screen!.deviceId).toBe("station-device");
  });

  it("a kitchen display whose board read fails offers a retry with its logo and no ordering sign-in", async () => {
    const answer = {
      ...FIXTURE_ANSWER,
      hash: "logo-hash",
      logo: { light: png(120, 40), dark: null },
    };
    localStorage.setItem(VENUE_THEME_STORAGE_KEY, JSON.stringify(answer));
    startVenueTheme(document.documentElement, { fetchImpl: () => new Promise<Response>(() => {}) });
    try {
      const getDeviceStationScreen = vi.fn().mockRejectedValue({ code: "server.internal" });
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities: [] }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "station-device",
          name: "Grill",
          formFactor: "kds",
          kitchenScreens: [kitchenScreen("station")],
        }),
        getDeviceStationScreen,
        listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]),
      });
      await flush(el);
      expect(getDeviceStationScreen).toHaveBeenCalledTimes(1);
      expect(el.shadowRoot!.querySelector("till-station-screen")).toBeNull();
      const screen = lock(el)!;
      expect(screen).not.toBeNull();
      await screen.updateComplete;
      const logo = screen.shadowRoot!.querySelector("wt-venue-logo")!;
      expect(logo).not.toBeNull();
      expect(logo.getAttribute("alt")).toBe(till.venueName);
      expect(screen.shadowRoot!.querySelector("wt-powered-by")).not.toBeNull();
      expect(screen.shadowRoot!.querySelector(".operator-button")).toBeNull();
      getDeviceStationScreen.mockResolvedValue({ stations: [] });
      screen.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-station-screen")).not.toBeNull(),
      );
    } finally {
      localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
      startVenueTheme(document.documentElement, {
        fetchImpl: () => Promise.reject(new TypeError("Failed to fetch")),
      });
    }
  });

  it.each([false, true])("shows one Kitchen retry (offline=%s)", async (offline) => {
    const previousLocale = currentLocale();
    onTestFinished(() => setLocale(previousLocale));
    let answer!: { resolve: (board: unknown) => void; reject: (error: unknown) => void };
    const getDeviceStationScreen = vi.fn(
      () => new Promise((resolve, reject) => (answer = { resolve, reject })),
    );
    const router = offline
      ? new ServerRouter({
          origin: "https://box.example.test",
          fetchImpl: async () => {
            throw new TypeError("Failed to fetch");
          },
        })
      : undefined;
    const { el } = await mountApp(
      {
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities: [] }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "station-device",
          name: "Grill",
          formFactor: "kds",
          kitchenScreens: [kitchenScreen("station")],
        }),
        getDeviceStationScreen,
        listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]),
      },
      { router },
    );
    const loading = async () => {
      await vi.waitFor(() => expect(getDeviceStationScreen).toHaveBeenCalled());
      await flush(el);
      const screen = lock(el)!;
      await screen.updateComplete;
      expect(screen.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
      expect(screen.shadowRoot!.textContent).not.toContain(t("login.kitchen_unavailable"));
      expect(screen.shadowRoot!.querySelector(".operator-button")).toBeNull();
    };
    await loading();
    setLocale("en-GB");
    await router?.probeNow();
    expect(router?.noBoxAnswering ?? false).toBe(offline);

    answer.reject(offline ? new TypeError("Failed to fetch") : { code: "server.internal" });
    await flush(el);
    const failed = lock(el)!;
    await failed.updateComplete;
    const panels = failed.shadowRoot!.querySelectorAll(
      "[data-first-read-failed], wt-banner[data-server-notice]",
    );
    expect(panels).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("wt-banner[data-server-notice]")).toBeNull();
    expect(panels[0]!.getAttribute("data-stage")).toBe(offline ? "unreachable" : "failed");
    expect(panels[0]!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
      offline ? "Can't reach the box." : "The kitchen screen could not be loaded.",
    );
    vi.mocked(api.getTill).mockRejectedValueOnce(
      offline ? new TypeError("Failed to fetch") : { code: "server.internal", status: 500 },
    );
    failed.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(api.getTill).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(el.shadowRoot!.textContent).not.toContain(t("boot.error"));
    const afterRetry = lock(el)!.shadowRoot!.querySelectorAll("[data-first-read-failed]");
    expect(afterRetry).toHaveLength(1);
    expect(afterRetry[0]!.getAttribute("data-stage")).toBe(offline ? "unreachable" : "failed");

    getDeviceStationScreen.mockClear();
    failed.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await loading();

    answer.resolve({ stations: [] });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-station-screen")).not.toBeNull(),
    );
  });

  it("a keyboard Try again on a kitchen read that fails again keeps focus on Try again", async () => {
    const getDeviceStationScreen = vi.fn().mockRejectedValue({ code: "server.internal" });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities: [] }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "station-device",
        name: "Grill",
        formFactor: "kds",
        kitchenScreens: [kitchenScreen("station")],
      }),
      getDeviceStationScreen,
      listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]),
    });
    const retry = () => lock(el)?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-retry]");
    await vi.waitFor(() => expect(retry() ?? null).not.toBeNull());
    const first = retry()!;
    first.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(getDeviceStationScreen).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => {
      expect(retry() ?? null).not.toBeNull();
      expect(composedContains(retry()!, deepActiveElement()), "focus on Try again").toBe(true);
    });
  });

  it("a keyboard Try again on a kitchen read that then loads hands focus to the kitchen board's heading", async () => {
    const getDeviceStationScreen = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue({ stations: [] });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities: [] }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "station-device",
        name: "Grill",
        formFactor: "kds",
        kitchenScreens: [kitchenScreen("station")],
      }),
      getDeviceStationScreen,
      listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]),
    });
    const retry = await vi.waitFor(() => {
      const button = lock(el)?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-retry]");
      expect(button ?? null).not.toBeNull();
      return button!;
    });
    retry.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(deepActiveElement()?.localName, "focus on the board's heading").toBe("h1"),
    );
    const heading = deepActiveElement()!;
    expect((heading.getRootNode() as ShadowRoot).host.localName).toBe("till-kitchen-device-header");
    expect(composedContains(el.shadowRoot!.querySelector("till-station-screen")!, heading)).toBe(
      true,
    );
  });

  it.each([
    [["take-orders"], true],
    [[], false],
  ] as const)(
    "lets an enrolled station screen offer Move to station only with Take orders (%j)",
    async (capabilities, canMoveStation) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "station-device",
          name: "Grill",
          formFactor: "kds",
          kitchenScreens: [kitchenScreen("station")],
        }),
        getDeviceStationScreen: vi.fn().mockResolvedValue({ stations: [] }),
      });
      await flush(el);
      const screen = el.shadowRoot!.querySelector<HTMLElement & { canMoveStation: boolean }>(
        "till-station-screen",
      )!;
      expect(screen.canMoveStation).toBe(canMoveStation);
    },
  );

  it("hands an enrolled station screen its device id, which keys its remembered view", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities: [] }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "station-device",
        name: "Grill",
        formFactor: "kds",
        kitchenScreens: [kitchenScreen("station")],
      }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Kitchen",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-1",
            queue: [],
            notices: [],
            printersDown: [],
          },
        ],
      }),
    });
    await flush(el);
    const screen = el.shadowRoot!.querySelector<HTMLElement & { deviceId?: string }>(
      "till-station-screen",
    )!;
    expect(screen.deviceId).toBe("station-device");
  });

  it("replaces a pass screen when the device is given a station screen", async () => {
    const getDeviceIdentity = vi
      .fn()
      .mockResolvedValueOnce({
        deviceId: "watcher-device",
        name: "Pass",
        formFactor: "kds",
        kitchenScreens: [kitchenScreen("pass")],
      })
      .mockResolvedValueOnce({
        deviceId: "station-device",
        name: "Grill",
        formFactor: "kds",
        kitchenScreens: [kitchenScreen("station")],
      });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities: [] }),
      getDeviceIdentity,
      getDevicePassBoard: vi
        .fn()
        .mockResolvedValue({ board: passBoard(), stations: [], zones: null }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Kitchen",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-1",
            queue: [],
            notices: [],
            printersDown: [],
          },
        ],
      }),
    });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "enrolled");
    await flush(el);
    expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
    const grid = el;
    expect(grid.shadowRoot!.querySelector("till-station-screen")).not.toBeNull();
    expect(grid.shadowRoot!.querySelector("till-pass-screen")).toBeNull();
  });

  describe("a Ready refused because the device's screen changed", () => {
    const passOrder = passCard({
      items: [passItem({ course: { id: "course-1", name: "Starter", displayOrder: null } })],
    });
    const identity = (kind: KitchenScreenKind) => ({
      deviceId: "kd-1",
      name: "Pass display",
      formFactor: "kds",
      kitchenScreens: [kitchenScreen(kind)],
    });
    const stationBoard = {
      stations: [
        {
          name: "Kitchen",
          available: true,
          today: {
            open: true,
            isDefault: false,
            byHand: null,
            sendsTo: null,
            why: "open" as const,
          },
          id: "st-1",
          queue: [],
          notices: [],
          printersDown: [],
        },
      ],
    };

    const readyBoard = { board: passBoard({ inProgress: [passOrder] }), stations: [], zones: null };

    describe("idle kitchen profile checks", () => {
      async function start(screens: ResolvedKitchenScreen[]) {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        onTestFinished(() => {
          vi.useRealTimers();
        });
        const initial = { ...identity("pass"), kitchenScreens: screens };
        const getDeviceIdentity = vi.fn().mockResolvedValue(initial);
        const getDevicePassBoard = vi.fn().mockResolvedValue(readyBoard);
        const getDeviceStationScreen = vi.fn().mockResolvedValue(stationBoard);
        const { el } = await mountApp({
          getTill: vi.fn().mockResolvedValue({
            ...till,
            formFactor: "kds",
            capabilities: ["prepare-orders", "run-the-pass"],
          }),
          getDeviceIdentity,
          getDevicePassBoard,
          getDeviceStationScreen,
        });
        await flush(el);
        const tick = async (ms = 3000) => {
          await vi.advanceTimersByTimeAsync(ms);
          await flush(el);
        };
        return { el, tick, getDeviceIdentity, getDevicePassBoard, getDeviceStationScreen, initial };
      }

      it.each(["pass", "unavailable", "empty"] as const)(
        "switches once from %s at three seconds",
        async (from) => {
          const { el, tick, getDeviceIdentity, getDeviceStationScreen } = await start(
            from === "empty" ? [] : [kitchenScreen("pass", from === "pass")],
          );
          await tick(2999);
          expect(getDeviceIdentity).toHaveBeenCalledTimes(1);
          getDeviceIdentity.mockResolvedValue(identity("station"));
          await tick(1);
          expect(getDeviceIdentity.mock.calls[1]?.[0]).toMatchObject({ passive: true });
          expect(el.shadowRoot!.querySelector("till-station-screen")).not.toBeNull();
          await tick();
          expect(getDeviceStationScreen).toHaveBeenCalledTimes(1);
        },
      );

      it("ignores slot order and older changes but picks up a zone edit on the same profile", async () => {
        const a = { id: "a", name: "A", available: true };
        const b = { ...a, id: "b" };
        const screen = { ...kitchenScreen("pass"), stations: [a, b] };
        const { tick, getDeviceIdentity, getDevicePassBoard, initial } = await start([screen]);
        const late = deferred<unknown>();
        getDeviceIdentity
          .mockReturnValueOnce(late.promise)
          .mockResolvedValue({ ...initial, kitchenScreens: [{ ...screen, stations: [b, a] }] });
        await tick(6000);
        late.resolve(identity("station"));
        await tick();
        expect(getDeviceIdentity).toHaveBeenCalledTimes(4);
        expect(getDevicePassBoard).toHaveBeenCalledTimes(1);
        getDeviceIdentity.mockResolvedValue({
          ...initial,
          kitchenScreens: [{ ...screen, zones: [a] }],
        });
        await tick();
        expect(getDevicePassBoard).toHaveBeenCalledTimes(2);
      });

      it("ignores an older refusal and still refreshes setup on a notice", async () => {
        const { tick, getDeviceIdentity } = await start([]);
        const late = deferred<unknown>();
        getDeviceIdentity.mockReturnValueOnce(late.promise);
        await tick(6000);
        late.reject({ code: "device.unauthorized" });
        await tick(8999);
        expect(api.getTill).toHaveBeenCalledTimes(1);
        await tick(1);
        expect(api.getTill).toHaveBeenCalledTimes(2);
      });

      it("expires only the stalled profile read after five seconds", async () => {
        const { tick, getDeviceIdentity } = await start([kitchenScreen("pass")]);
        const limit = new AbortController();
        const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(limit.signal);
        onTestFinished(() => void timeout.mockRestore());
        getDeviceIdentity.mockReturnValue(deferred<unknown>().promise);
        await tick(6000);
        const first = getDeviceIdentity.mock.calls[1]![0].signal;
        const second = getDeviceIdentity.mock.calls[2]![0].signal;
        expect(first.aborted).toBe(false);
        limit.abort();
        expect(first.aborted).toBe(true);
        expect(second.aborted).toBe(false);
        expect(timeout).toHaveBeenNthCalledWith(1, 5000);
      });

      it("keeps the normal station refresh and aborts the profile check on disconnect", async () => {
        const { el, tick, getDeviceIdentity, getDeviceStationScreen } = await start([
          kitchenScreen("station"),
        ]);
        await tick(14999);
        expect(getDeviceStationScreen).toHaveBeenCalledTimes(1);
        await tick(1);
        expect(getDeviceStationScreen).toHaveBeenCalledTimes(2);
        const late = deferred<unknown>();
        getDeviceIdentity.mockReturnValueOnce(late.promise);
        await tick();
        const signal = getDeviceIdentity.mock.calls.at(-1)![0].signal;
        const count = getDeviceIdentity.mock.calls.length;
        el.remove();
        expect(signal.aborted).toBe(true);
        late.resolve(identity("pass"));
        await tick();
        expect(getDeviceIdentity).toHaveBeenCalledTimes(count);
      });

      it.each([true, false])(
        "answers overlapping notice checks once (revoked %s) after a transient failure",
        async (revoked) => {
          const { el, tick, getDeviceIdentity } = await start([kitchenScreen("pass", false)]);
          const first = deferred<unknown>();
          const second = deferred<unknown>();
          const refusal = { code: "device.unauthorized" };
          const changed = {
            ...identity("station"),
            kitchenScreens: [kitchenScreen("station", false)],
          };
          getDeviceIdentity
            .mockRejectedValueOnce({ code: "server.internal" })
            .mockReturnValueOnce(first.promise)
            .mockReturnValueOnce(second.promise);
          if (revoked) getDeviceIdentity.mockRejectedValue(refusal);
          else getDeviceIdentity.mockResolvedValue(changed);
          await tick(9000);
          expect(getDeviceIdentity).toHaveBeenCalledTimes(4);
          if (revoked) first.reject(refusal);
          else first.resolve(changed);
          await flush(el);
          const boots = vi.mocked(api.getTill).mock.calls.length;
          if (revoked) second.reject(refusal);
          else second.resolve(identity("pass"));
          await flush(el);
          expect(api.getTill).toHaveBeenCalledTimes(boots);
          expect(getDeviceIdentity).toHaveBeenCalledTimes(5);
          expect(
            el.shadowRoot!.querySelector(revoked ? "till-enrol-screen" : ".kitchen-screen-message"),
          ).not.toBeNull();
        },
      );
    });

    async function pressReady(
      locale: string,
      now: KitchenScreenKind,
      overrides: Record<string, unknown> = {},
    ) {
      const getDeviceIdentity = vi
        .fn()
        .mockResolvedValueOnce(identity("pass"))
        .mockResolvedValue(identity(now));
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          locale,
          formFactor: "kds",
          capabilities: ["prepare-orders", "run-the-pass"],
        }),
        getDeviceIdentity,
        getDevicePassBoard: vi.fn().mockResolvedValue(readyBoard),
        getDeviceStationScreen: vi.fn().mockResolvedValue(stationBoard),
        bumpDeviceBillReady: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
        ...overrides,
      });
      await flush(el);
      const grid = () => el.shadowRoot!;
      const original = grid().querySelector("till-pass-screen")!;
      original
        .shadowRoot!.querySelector("till-pass-board")!
        .shadowRoot!.querySelector<HTMLElement>('[data-ready="order-1"]')!
        .click();
      await flush(el);
      await flush(el);
      return { el, grid, getDeviceIdentity, original };
    }

    it.each(["en-GB", "es-ES"])(
      "keeps the old cards until Station arrives in %s",
      async (locale) => {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        onTestFinished(() => {
          vi.useRealTimers();
        });
        const station = deferred<typeof stationBoard>();
        const later = deferred<typeof stationBoard>();
        const refused = { code: "device.unauthorized" };
        const { el, grid, getDeviceIdentity, original } = await pressReady(locale, "station", {
          getDevicePassBoard: vi.fn().mockResolvedValueOnce(readyBoard).mockRejectedValue(refused),
          getDeviceStationScreen: vi
            .fn()
            .mockReturnValueOnce(station.promise)
            .mockReturnValue(later.promise),
        });
        expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
        const old = grid().querySelector("till-pass-screen");
        expect.soft(old === original).toBe(true);
        expect(old?.inert).toBe(true);
        expect(lock(el)).toBeNull();
        const board = old!.shadowRoot!.querySelector("till-pass-board")!.shadowRoot!;
        expect(board.querySelector('[data-ready="order-1"]')).not.toBeNull();
        expect(
          board
            .querySelector("till-kitchen-device-header")!
            .shadowRoot!.querySelector('wt-banner[tone="neutral"] [slot="message"]')
            ?.textContent?.trim(),
        ).toBe(
          locale === "en-GB"
            ? "Switching to Station…"
            : t("kitchen_screen.switching").replace("{screen}", t("kitchen_screen.short_station")),
        );
        expect(getComputedStyle(board.querySelector(".kanban, .list")!).opacity).toBe("0.5");
        await vi.advanceTimersByTimeAsync(15_000);
        station.resolve(stationBoard);
        await flush(el);
        expect(grid().querySelector("till-station-screen")?.inert).toBe(false);
        expect(grid().querySelector("till-pass-screen")).toBeNull();
        expect(grid().querySelector("[data-switch-status]")).toBeNull();
      },
    );

    it.each(["merged", "tabs"])("dims the %s controls while Pass loads", async (layout) => {
      const key = "waitron.stationScreenView.kd-1";
      localStorage.setItem(key, layout);
      onTestFinished(() => localStorage.removeItem(key));
      const pass = deferred<unknown>();
      const first = stationBoard.stations[0]!;
      const { el } = await mountApp({
        getTill: async () => ({
          ...till,
          locale: "en-GB",
          formFactor: "kds",
          capabilities: ["prepare-orders", "run-the-pass"],
        }),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValueOnce(identity("station"))
          .mockResolvedValue(identity("pass")),
        getDeviceStationScreen: async () => ({
          stations: [first, { ...first, id: "st-2", name: "Bar" }],
        }),
        getDevicePassBoard: () => pass.promise,
      });
      await flush(el);
      const old = () => el.shadowRoot!.querySelector("till-station-screen")!;
      const row = () =>
        layout === "merged"
          ? old().shadowRoot!.querySelector(".station-controls")!
          : old()
              .shadowRoot!.querySelector(".station-tabs")!
              .shadowRoot!.querySelector('[part="tablist"]')!;
      expect(getComputedStyle(row()).opacity).toBe("1");
      emit(old(), "kitchen-screen-changed");
      await flush(el);
      expect(old().inert).toBe(true);
      expect(getComputedStyle(row()).opacity).toBe("0.5");
      pass.resolve({ board: passBoard(), stations: [], zones: null });
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-pass-screen")?.inert).toBe(false);
    });

    it.each([false, true, "profile"])("reloads all-Watch (%s)", async (mode) => {
      const control = !!mode;
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => void vi.useRealTimers());
      const watch = deferred<typeof readyBoard>();
      const watched = { ...stationBoard, canControl: false };
      const read = vi.fn().mockResolvedValue(watched);
      const monitor = vi.fn().mockReturnValue(watch.promise);
      const display = { ...till, locale: "en-GB", formFactor: "kds", capabilities: [] };
      const pass = { ...display, capabilities: ["prepare-orders", "run-the-pass"] };
      const { el, grid, getDeviceIdentity } = await pressReady("en-GB", "station", {
        getTill: vi.fn().mockResolvedValueOnce(pass).mockResolvedValue(display),
        getDeviceStationScreen: read,
        getDeviceStationWatchBoard: monitor,
      });
      const strip = () => grid().querySelector("[data-switch-status]")?.textContent?.trim();
      expect(strip()).toBe("Switching to Pass display…");
      expect(grid().querySelector("till-pass-screen")?.inert).toBe(true);
      watch.resolve(readyBoard);
      await flush(el);
      const station = grid().querySelector("till-station-screen")!;
      expect(station.shadowRoot!.querySelector("till-pass-screen")?.monitor).toBe(true);
      expect(strip()).toBeUndefined();

      const next = deferred<typeof watched>();
      const reload = deferred<typeof readyBoard>();
      read.mockClear().mockReturnValue(next.promise);
      monitor.mockReturnValue(reload.promise);
      if (control) api.getTill = vi.fn().mockResolvedValue(pass);
      if (mode === "profile") {
        getDeviceIdentity.mockResolvedValue({ ...identity("station"), profileId: "control" });
        await vi.advanceTimersByTimeAsync(3000);
      } else emit(station, "kitchen-screen-changed");
      await flush(el);
      expect(strip()).toBe(control ? "Switching to Station…" : undefined);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(read).toHaveBeenCalledTimes(1);
      next.resolve({ ...watched, canControl: control });
      await flush(el);
      expect(strip()).toBeUndefined();
      reload.resolve(readyBoard);
      await flush(el);
      expect(grid().querySelector("till-station-screen")?.inert).toBe(false);
    });

    it("shows the kitchen stale warning when the all-Watch read fails", async () => {
      const { grid } = await pressReady("en-GB", "station", {
        getDeviceStationScreen: async () => ({ ...stationBoard, canControl: false }),
        getDeviceStationWatchBoard: vi.fn().mockRejectedValue({ code: "server.internal" }),
      });
      const station = grid().querySelector("till-station-screen");
      const pass = station?.shadowRoot!.querySelector("till-pass-screen");
      expect(pass?.shadowRoot!.querySelector("[data-stale]")).toBeTruthy();
    });

    it("uses normal sign-in when the display becomes a till", async () => {
      const { el, grid } = await pressReady("en-GB", "pass", {
        getTill: vi
          .fn()
          .mockResolvedValueOnce({
            ...till,
            formFactor: "kds",
            capabilities: ["prepare-orders", "run-the-pass"],
          })
          .mockResolvedValue({ ...till, formFactor: "pos" }),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValueOnce(identity("pass"))
          .mockResolvedValue({ ...identity("pass"), formFactor: "pos", kitchenScreens: [] }),
      });
      expect(lock(el)).not.toBeNull();
      expect(grid().querySelector("till-pass-screen, [data-switch-status]")).toBeNull();
    });

    it("drops the old display on revocation even if an earlier Station read answers later", async () => {
      const station = deferred<typeof stationBoard>();
      const { el, grid, getDeviceIdentity } = await pressReady("en-GB", "station", {
        getDeviceStationScreen: () => station.promise,
      });
      getDeviceIdentity.mockRejectedValue({ code: "device.unauthorized" });
      emit(grid().querySelector("till-pass-screen")!, "device-unauthorized");
      await flush(el);
      station.resolve(stationBoard);
      await flush(el);
      expect(grid().querySelector("till-enrol-screen")).not.toBeNull();
      expect(
        grid().querySelector("till-pass-screen, till-station-screen, [data-switch-status]"),
      ).toBeNull();
    });

    it("says nothing when the re-boot opens a pass screen again", async () => {
      const next = deferred<unknown>();
      const { el, grid, getDeviceIdentity } = await pressReady("en-GB", "pass", {
        getDevicePassBoard: vi.fn().mockResolvedValueOnce(readyBoard).mockReturnValue(next.promise),
      });
      expect(grid().querySelector("[data-switch-status]")).toBeNull();
      next.resolve({ board: passBoard(), stations: [], zones: null });
      await flush(el);
      expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
      expect(grid().querySelector("till-pass-screen")?.inert).toBe(false);
      expect(grid().querySelector("[data-switch-status]")).toBeNull();
    });
  });

  it.each(["pass", "pass_monitor"] as const)(
    "a refused %s re-boots to the line saying a narrowing took it",
    async (kind) => {
      setLocale("en-GB");
      const board = { board: passBoard(), stations: [], zones: null };
      const getDeviceIdentity = vi
        .fn()
        .mockResolvedValueOnce({
          deviceId: "kd-1",
          name: "Pass display",
          formFactor: "kds",
          kitchenScreens: [kitchenScreen(kind)],
        })
        .mockResolvedValue({
          deviceId: "kd-1",
          name: "Pass display",
          formFactor: "kds",
          kitchenScreens: [kitchenScreen(kind, false)],
        });
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          locale: "en-GB",
          formFactor: "kds",
          capabilities: [],
        }),
        getDeviceIdentity,
        getDevicePassBoard: vi.fn().mockResolvedValue(board),
        getDevicePassMonitorBoard: vi.fn().mockResolvedValue(board),
      });
      await flush(el);
      const grid = () => el.shadowRoot!;
      emit(grid().querySelector("till-pass-screen")!, "device-unauthorized");
      await flush(el);
      expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
      expect(grid().querySelector("till-pass-screen")).toBeNull();
      expect(grid().querySelector(".kitchen-screen-message")?.textContent?.trim()).toBe(
        `This screen is no longer available: ${kind === "pass" ? "Pass" : "Pass display (view only)"}`,
      );
    },
  );

  it("re-boots from the line to the pass screen when its notice says the choice changed", async () => {
    const board = { board: passBoard(), stations: [], zones: null };
    const passIdentity = (available: boolean) => ({
      deviceId: "kd-1",
      name: "Pass display",
      formFactor: "kds",
      kitchenScreens: [kitchenScreen("pass", available)],
    });
    const getDeviceIdentity = vi
      .fn()
      .mockResolvedValueOnce(passIdentity(false))
      .mockResolvedValue(passIdentity(true));
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        locale: "en-GB",
        formFactor: "kds",
        capabilities: [],
      }),
      getDeviceIdentity,
      getDevicePassBoard: vi.fn().mockResolvedValue(board),
    });
    await flush(el);
    const grid = () => el.shadowRoot!;
    emit(grid().querySelector("till-kitchen-screen-notice")!, "kitchen-screen-changed");
    await flush(el);
    expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
    expect(grid().querySelector(".kitchen-screen-message")).toBeNull();
    expect(grid().querySelector("till-pass-screen")).not.toBeNull();
  });

  it.each(["answers", "fails"] as const)(
    "a re-boot overtaken by a newer one, whose till read %s last, changes nothing",
    async (outcome) => {
      const board = { board: passBoard(), stations: [], zones: null };
      const kds = { ...till, locale: "en-GB", formFactor: "kds", capabilities: [] };
      const passIdentity = (available: boolean) => ({
        deviceId: "kd-1",
        name: "Pass display",
        formFactor: "kds",
        kitchenScreens: [kitchenScreen("pass", available)],
      });
      let settleOlder!: () => void;
      const getTill = vi
        .fn()
        .mockResolvedValueOnce(kds)
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              settleOlder = () =>
                outcome === "answers" ? resolve(kds) : reject({ code: "server.internal" });
            }),
        )
        .mockResolvedValue(kds);
      const getDeviceIdentity = vi
        .fn()
        .mockResolvedValueOnce(passIdentity(false))
        .mockResolvedValueOnce(passIdentity(true))
        .mockResolvedValue(passIdentity(false));
      const { el } = await mountApp({
        getTill,
        getDeviceIdentity,
        getDevicePassBoard: vi.fn().mockResolvedValue(board),
      });
      await flush(el);
      const grid = () => el.shadowRoot!;
      const notice = () => grid().querySelector("till-kitchen-screen-notice")!;
      emit(notice(), "kitchen-screen-changed"); // its till read waits
      await flush(el);
      emit(notice(), "kitchen-screen-changed"); // the newer re-boot reads the pass
      await flush(el);
      expect(grid().querySelector("till-pass-screen")).not.toBeNull();
      settleOlder();
      await flush(el);
      await flush(el);
      expect(getTill).toHaveBeenCalledTimes(3);
      expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
      expect(grid().querySelector("till-pass-screen")).not.toBeNull();
      expect(grid().querySelector(".kitchen-screen-message")).toBeNull();
      expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
    },
  );

  it.each(["identity", "pass board"] as const)(
    "a re-boot overtaken by a newer one, whose %s read answers last, changes nothing",
    async (last) => {
      const board = { board: passBoard(), stations: [], zones: null };
      const passIdentity = (available: boolean) => ({
        deviceId: "kd-1",
        name: "Pass display",
        formFactor: "kds",
        kitchenScreens: [kitchenScreen("pass", available)],
      });
      let answerOlder!: () => void;
      const waitForOlder = <T>(value: T) =>
        new Promise<T>((resolve) => (answerOlder = () => resolve(value)));
      // Mount shows the line; the older re-boot is given the pass, the newer one the line again.
      const getDeviceIdentity = vi.fn().mockResolvedValueOnce(passIdentity(false));
      if (last === "identity")
        getDeviceIdentity.mockImplementationOnce(() => waitForOlder(passIdentity(true)));
      else getDeviceIdentity.mockResolvedValueOnce(passIdentity(true));
      getDeviceIdentity.mockResolvedValue(passIdentity(false));
      const getDevicePassBoard =
        last === "pass board" ? vi.fn(() => waitForOlder(board)) : vi.fn().mockResolvedValue(board);
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          locale: "en-GB",
          formFactor: "kds",
          capabilities: [],
        }),
        getDeviceIdentity,
        getDevicePassBoard,
      });
      await flush(el);
      const grid = () => el.shadowRoot!;
      emit(grid()!.querySelector("till-kitchen-screen-notice")!, "kitchen-screen-changed");
      await flush(el);
      emit(lock(el)!, "device-unauthorized"); // the newer re-boot, from the lock screen shown meanwhile
      await flush(el);
      expect(grid()!.querySelector(".kitchen-screen-message")).not.toBeNull();
      answerOlder();
      await flush(el);
      await flush(el);
      expect(getDeviceIdentity).toHaveBeenCalledTimes(3);
      expect(getDevicePassBoard).toHaveBeenCalledTimes(last === "identity" ? 0 : 1);
      expect(
        privateState<TillKitchenScreens>(el, "kitchenScreens").initialDevicePass,
      ).toBeUndefined();
      expect(grid()!.querySelector("till-pass-screen")).toBeNull();
      expect(grid()!.querySelector(".kitchen-screen-message")).not.toBeNull();
    },
  );

  describe("a narrowing between the boot's identity read and its screen read", () => {
    const passIdentity = (available = true) => ({
      deviceId: "kd-1",
      name: "Pass display",
      formFactor: "kds",
      kitchenScreens: [kitchenScreen("pass", available)],
    });
    const mountRaced = (overrides: Record<string, unknown>) =>
      mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          locale: "en-GB",
          formFactor: "kds",
          capabilities: [],
        }),
        ...overrides,
      });
    const grid = (el: TillApp) => el.shadowRoot!;

    it("reads the identity again and shows the line instead of the join screen", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => void vi.useRealTimers());
      setLocale("en-GB");
      const getDeviceIdentity = vi
        .fn()
        .mockResolvedValueOnce(passIdentity())
        .mockResolvedValue(passIdentity(false));
      const getDevicePassBoard = vi.fn().mockRejectedValue({ code: "device.unauthorized" });
      const { el } = await mountRaced({ getDeviceIdentity, getDevicePassBoard });
      await flush(el);
      expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
      expect(getDevicePassBoard).toHaveBeenCalledTimes(1);
      expect(el.shadowRoot!.querySelector("till-enrol-screen")).toBeNull();
      expect(grid(el)!.querySelector(".kitchen-screen-message")?.textContent?.trim()).toBe(
        "This screen is no longer available: Pass",
      );
      getDeviceIdentity.mockResolvedValue(passIdentity());
      getDevicePassBoard.mockResolvedValue({ board: passBoard(), stations: [], zones: null });
      await vi.advanceTimersByTimeAsync(3000);
      await flush(el);
      expect(grid(el).querySelector("till-pass-screen")).not.toBeNull();
    });

    it("opens the screen the identity now names", async () => {
      const getDeviceIdentity = vi
        .fn()
        .mockResolvedValueOnce(passIdentity())
        .mockResolvedValue({ ...passIdentity(), kitchenScreens: [kitchenScreen("station")] });
      const getDeviceStationScreen = vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Kitchen",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-1",
            queue: [],
            notices: [],
            printersDown: [],
          },
        ],
      });
      const { el } = await mountRaced({
        getDeviceIdentity,
        getDevicePassBoard: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
        getDeviceStationScreen,
      });
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-enrol-screen")).toBeNull();
      expect(grid(el)!.querySelector("till-station-screen")).not.toBeNull();
      expect(getDeviceStationScreen).toHaveBeenCalledTimes(1);
    });

    it("goes to the join screen when the screen read is refused a second time", async () => {
      const getDeviceIdentity = vi.fn().mockResolvedValue(passIdentity());
      const getDevicePassBoard = vi.fn().mockRejectedValue({ code: "device.unauthorized" });
      const { el } = await mountRaced({ getDeviceIdentity, getDevicePassBoard });
      await flush(el);
      expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
      expect(getDevicePassBoard).toHaveBeenCalledTimes(2);
      expect(el.shadowRoot!.querySelector("till-enrol-screen")).not.toBeNull();
    });

    it("goes to the join screen when the second identity read is refused", async () => {
      const getDeviceIdentity = vi
        .fn()
        .mockResolvedValueOnce(passIdentity())
        .mockRejectedValue({ code: "device.unauthorized" });
      const { el } = await mountRaced({
        getDeviceIdentity,
        getDevicePassBoard: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
      });
      await flush(el);
      expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
      expect(el.shadowRoot!.querySelector("till-enrol-screen")).not.toBeNull();
    });

    it("reads the identity once when the screen read fails for another reason", async () => {
      const getDeviceIdentity = vi.fn().mockResolvedValue(passIdentity());
      const { el } = await mountRaced({
        getDeviceIdentity,
        getDevicePassBoard: vi.fn().mockRejectedValue({ code: "server.internal" }),
      });
      await flush(el);
      expect(getDeviceIdentity).toHaveBeenCalledTimes(1);
      expect(el.shadowRoot!.querySelector("till-enrol-screen")).toBeNull();
    });
  });

  describe("a pass monitor", () => {
    const board = {
      board: passBoard(),
      stations: [{ id: "st-1", name: "Grill", available: false }],
      zones: null,
    };
    const mountMonitor = async (theme?: "light" | "dark") => {
      const getDeviceStationScreen = vi.fn();
      const getDevicePassBoard = vi.fn();
      const getDevicePassMonitorBoard = vi.fn().mockResolvedValue(board);
      api = stubApi({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: "kds",
          capabilities: ["run-the-pass"],
        }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "kd-1",
          name: "Pass wall",
          formFactor: "kds",
          kitchenScreens: [kitchenScreen("pass_monitor")],
        }),
        getDeviceStationScreen,
        getDevicePassBoard,
        getDevicePassMonitorBoard,
      });
      const { el, host } = await mountWidget<TillApp>("till-app", { api }, theme);
      await flush(el);
      return { el, host, getDeviceStationScreen, getDevicePassBoard, getDevicePassMonitorBoard };
    };
    type MonitorScreen = HTMLElement & {
      monitor: boolean;
      deviceMode: boolean;
      deviceName?: string;
      initialBoard: unknown;
    };
    const monitor = (el: TillApp) =>
      el.shadowRoot!.querySelector<MonitorScreen>("till-pass-screen");

    it("boots straight into the monitor, read once from the pass monitor route", async () => {
      const { el, getDeviceStationScreen, getDevicePassBoard, getDevicePassMonitorBoard } =
        await mountMonitor();
      expect(lock(el)).toBeNull();
      const screen = monitor(el);
      expect(screen).not.toBeNull();
      expect(screen!.monitor).toBe(true);
      expect(screen!.deviceMode).toBe(true);
      expect(screen!.deviceName).toBe("Pass wall");
      expect(screen!.initialBoard).toBe(board);
      expect(screen!.shadowRoot!.querySelector("[data-unavailable]")).not.toBeNull();
      const grid = el.shadowRoot!;
      expect(grid.querySelector(".kitchen-screen-message")).toBeNull();
      expect(grid.querySelector("till-station-screen")).toBeNull();
      expect(getDevicePassMonitorBoard).toHaveBeenCalledTimes(1);
      expect(getDeviceStationScreen).not.toHaveBeenCalled();
      expect(getDevicePassBoard).not.toHaveBeenCalled();
    });

    it("leaves the monitor when the device is given a station screen", async () => {
      const { el } = await mountMonitor();
      vi.mocked(api.getDeviceIdentity).mockResolvedValue({
        deviceId: "kd-1",
        name: "Grill",
        formFactor: "kds",
        kitchenScreens: [kitchenScreen("station")],
      });
      vi.mocked(api.getDeviceStationScreen).mockResolvedValue({
        stations: [
          {
            name: "Kitchen",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-1",
            queue: [],
            notices: [],
            printersDown: [],
          },
        ],
      });
      emit(el.shadowRoot!.querySelector("till-shell")!, "enrolled");
      await flush(el);
      const grid = el.shadowRoot!;
      expect(grid.querySelector("till-station-screen")).not.toBeNull();
      expect(grid.querySelector("till-pass-screen")).toBeNull();
    });

    it.each(["light", "dark"] as const)("has no axe violations in the %s theme", async (theme) => {
      const { el, host } = await mountMonitor(theme);
      expect(monitor(el)).not.toBeNull();
      await expectNoA11yViolations(host);
    });
  });

  describe.each([
    {
      name: "a kitchen display with no kitchen screen says so",
      kitchenScreens: [],
      en: "This device has no kitchen screen selected.",
      es: "Este dispositivo no tiene ninguna pantalla de cocina seleccionada.",
      guidance: { en: null, es: null },
    },
    {
      name: "a kitchen display whose kind a narrowing removed names it",
      kitchenScreens: [kitchenScreen("pass", false)],
      en: "This screen is no longer available: Pass",
      es: "Esta pantalla ya no está disponible: Pase",
      guidance: { en: null, es: null },
    },
  ])("$name", ({ kitchenScreens, en, es, guidance }) => {
    const mountKitchenDisplay = async (locale: string, theme?: "light" | "dark") => {
      const getDeviceStationScreen = vi.fn();
      const getDevicePassBoard = vi.fn();
      api = stubApi({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          locale,
          formFactor: "kds",
          capabilities: [],
        }),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: "kd-1", name: "Wall", formFactor: "kds", kitchenScreens }),
        getDeviceStationScreen,
        getDevicePassBoard,
      });
      const { el, host } = await mountWidget<TillApp>("till-app", { api }, theme);
      await flush(el);
      return { el, host, getDeviceStationScreen, getDevicePassBoard };
    };
    const grid = (el: TillApp) => el.shadowRoot!;

    it.each([
      ["en-GB", en, guidance.en],
      ["es-ES", es, guidance.es],
    ])("in %s, with no queue", async (locale, text, chooseAgain) => {
      const { el, getDeviceStationScreen, getDevicePassBoard } = await mountKitchenDisplay(locale);
      expect(lock(el)).toBeNull();
      expect(grid(el).querySelector(".kitchen-screen-message")?.textContent?.trim()).toBe(text);
      expect(grid(el).querySelector("[data-choose-again]")?.textContent?.trim() ?? null).toBe(
        chooseAgain,
      );
      expect(grid(el).querySelector("till-station-screen")).toBeNull();
      expect(grid(el).querySelector("till-pass-screen")).toBeNull();
      expect(
        grid(el)
          .querySelector("till-shell")!
          .shadowRoot!.querySelector(".language-corner wt-language-chooser"),
      ).toBeVisible();
      expect(getDeviceStationScreen).not.toHaveBeenCalled();
      expect(getDevicePassBoard).not.toHaveBeenCalled();
    });

    it.each(["light", "dark"] as const)("has no axe violations in the %s theme", async (theme) => {
      const { el, host } = await mountKitchenDisplay("es-ES", theme);
      expect(grid(el).querySelector(".kitchen-screen-message")).not.toBeNull();
      await expectNoA11yViolations(host);
    });
  });

  it("keeps a made-here instruction through navigation and restores it for the same device", async () => {
    setLocale("en-GB");
    localStorage.removeItem("waitron.makeNow.till-dev");
    let receive: ((items: MadeHereItem[]) => void) | undefined;
    const { el } = await mountApp({
      onMadeHere: vi.fn((listener) => {
        receive = (items) => listener(items, "till-dev");
      }),
    });
    await flush(el);
    const made = {
      lineId: "lager-1",
      name: "Lager",
      quantity: "2.000",
      unitName: null,
      soldInEach: true,
      optionSnapshots: [],
      extras: [],
      note: null,
    };
    receive!([made, made]);
    await flush(el);
    expect(
      el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.querySelectorAll("li"),
    ).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent).toContain(
      "2 × Lager",
    );
    await toCounter(el);
    expect(el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent).toContain(
      "2 × Lager",
    );
    expect(localStorage.getItem("waitron.makeNow.till-dev")).toContain("lager-1");
    el.remove();
    const reloaded = await mountApp();
    await flush(reloaded.el);
    expect(
      reloaded.el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent,
    ).toContain("2 × Lager");
    reloaded.el
      .shadowRoot!.querySelector("till-make-now")!
      .shadowRoot!.querySelector("button")!
      .click();
    await flush(reloaded.el);
    expect(localStorage.getItem("waitron.makeNow.till-dev")).toBeNull();
    expect(
      reloaded.el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent,
    ).not.toContain("2 × Lager");
  });

  const oldDrink = {
    lineId: "old-drink",
    name: "Old drink",
    quantity: "1.000",
    unitName: null,
    soldInEach: true,
    optionSnapshots: [],
    extras: [],
    note: null,
  };

  it("a live ticket change removes a cancelled Make now card on narrow POS", async () => {
    const cancelled = { ...oldDrink, lineId: crypto.randomUUID(), name: "Hake" };
    localStorage.setItem("waitron.makeNow.till-dev", JSON.stringify([cancelled]));
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "till-dev");
    const read = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([cancelled.lineId]);
    const stream = liveReadFixture();
    const { el } = await mountApp(
      {
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Phone",
          formFactor: "pos",
        }),
        getDevDevices: vi.fn().mockResolvedValue({ devices: [] }),
        getDeviceZones: vi
          .fn()
          .mockResolvedValue(deviceZonesFixture(undefined, ["look-zone"], null)),
        getMakeNowCancellations: read,
        readLiveEvents: stream.read,
      },
      { smallScreen: true },
    );
    const cards = () => el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent;
    await toCounter(el);
    expect(read).toHaveBeenCalledTimes(1);
    expect(cards()).toContain("Hake");
    expect(stream.reads.at(-1)?.types).toContain("ticket_items");

    stream.event("change", '[{"type":"ticket_items"}]');
    await vi.waitFor(() => expect(cards()).not.toContain("Hake"));
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("clears only the fully voided Make now card", async () => {
    const voided = { ...oldDrink, lineId: crypto.randomUUID(), name: "Hake" };
    const kept = { ...oldDrink, lineId: crypto.randomUUID(), name: "Water" };
    const storage = "waitron.makeNow.till-dev";
    localStorage.setItem(storage, JSON.stringify([voided, kept]));
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "till-dev");
    let reply = () => Promise.resolve(Response.json({ code: "server.internal" }, { status: 500 }));
    const read = vi.fn<typeof fetch>(async (input) => {
      const asked = new URL(input instanceof Request ? input.url : input, location.origin);
      expect(asked.pathname).toBe("/api/make-now/cancellations");
      const ids = asked.searchParams.getAll("lineIds");
      expect(ids).toContain(kept.lineId);
      expect(asked.searchParams.getAll("quantities")).toEqual(ids.map(() => "1.000"));
      return reply();
    });
    const client = new TillClient("", read);
    let change!: (name: string, data: string) => void;
    const overrides = {
      getDeviceIdentity: vi.fn(async () => ({
        deviceId: sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY),
        name: "Device",
        formFactor: "pos",
      })),
      getDevDevices: vi.fn().mockResolvedValue({ devices: [] }),
      getMakeNowCancellations: (items: MadeHereItem[]) => client.getMakeNowCancellations(items),
      readLiveEvents: vi.fn(
        (_: readonly string[], onEvent: typeof change, { signal }: { signal: AbortSignal }) => {
          change = onEvent;
          return new Promise<void>((resolve) =>
            signal.addEventListener("abort", () => resolve(), { once: true }),
          );
        },
      ),
    };
    const cards = (el: TillApp) =>
      Array.from(
        el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.querySelectorAll("li"),
        (item) => item.textContent!.trim(),
      );
    const { el } = await mountApp(overrides);
    await toCounter(el);
    const restoredReads = read.mock.calls.length;
    expect(cards(el)).toEqual(["1 × Hake", "1 × Water"]);

    reply = () => Promise.resolve(Response.json({ cancelledLineIds: [voided.lineId] }));
    change("change", '[{"type":"ticket_items"}]');
    await vi.waitFor(() => expect(cards(el)).toEqual(["1 × Water"]));
    expect(restoredReads).toBe(1);
    expect(JSON.parse(localStorage.getItem(storage)!)).toEqual([kept]);
    el.remove();

    const reloaded = (await mountApp(overrides)).el;
    await toCounter(reloaded);
    expect(cards(reloaded)).toEqual(["1 × Water"]);
    let answer!: (value: Response) => void;
    const pending = new Promise<Response>((resolve) => (answer = resolve));
    reply = () => pending;
    read.mockClear();
    change("change", '[{"type":"line_service_cancellations"}]');
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    reply = () => Promise.resolve(Response.json({ cancelledLineIds: [] }));
    emit(shell(reloaded)!, "logout");
    await flush(reloaded);
    emit(lock(reloaded)!, "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
    await flush(reloaded);
    expect(counter(reloaded)).not.toBeNull();
    answer(Response.json({ cancelledLineIds: [kept.lineId] }));
    await flush(reloaded);
    expect(cards(reloaded)).toEqual(["1 × Water"]);
    expect(JSON.parse(localStorage.getItem(storage)!)).toEqual([kept]);
  });

  it("keeps new instructions and honours Done while the same device is checked again", async () => {
    const identity = { deviceId: "till-dev", name: "Till 1", formFactor: "pos" as const };
    let confirm!: (device: typeof identity) => void;
    const check = new Promise<typeof identity>((resolve) => (confirm = resolve));
    let reply = oldDrink;
    const client = new TillClient("", async () => Response.json({ madeHere: [reply] }));
    const { el } = await mountApp({
      getDeviceIdentity: vi.fn().mockResolvedValueOnce(identity).mockReturnValueOnce(check),
      onMadeHere: client.onMadeHere.bind(client),
    });
    await flush(el);
    await client.getTill();
    await flush(el);
    emit(lock(el)!, "device-unauthorized");
    await flush(el);
    expect(lock(el)!.deviceName).toBeUndefined();
    const card = el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!;
    expect(card.textContent).toContain("Old drink");
    await userEvent.click(card.querySelector("button")!);
    await flush(el);
    expect(localStorage.getItem("waitron.makeNow.till-dev")).toBeNull();
    reply = { ...oldDrink, lineId: "new-drink", name: "New drink" };
    await client.getTill();
    confirm(identity);
    await flush(el);
    expect(lock(el)!.deviceName).toBe(identity.name);
    expect(card.textContent).not.toContain("Old drink");
    expect(card.textContent).toContain("New drink");
    expect(localStorage.getItem("waitron.makeNow.till-dev")).toContain("new-drink");
  });

  it("does not restore another device's instructions", async () => {
    localStorage.setItem(
      "waitron.makeNow.other-device",
      JSON.stringify([
        {
          lineId: "other",
          name: "Other drink",
          quantity: "1.000",
          unitName: null,
          soldInEach: true,
          optionSnapshots: [],
          extras: [],
          note: null,
        },
      ]),
    );
    const { el } = await mountApp();
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent).not.toContain(
      "Other drink",
    );
    localStorage.removeItem("waitron.makeNow.other-device");
  });

  it("clears old instructions on a same-app device switch and restores them on return", async () => {
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "till-dev");
    const identity = vi.fn(async () => ({
      deviceId: sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY),
      name: "Device",
      formFactor: "pos",
    }));
    let receive!: Parameters<TillApi["onMadeHere"]>[0];
    const { el } = await mountApp({
      getDeviceIdentity: identity,
      getDevDevices: vi.fn().mockResolvedValue({ devices: [] }),
      onMadeHere: vi.fn((listener) => {
        receive = listener;
      }),
    });
    await flush(el);
    receive([oldDrink], "till-dev");
    await flush(el);
    const widget = el.shadowRoot!.querySelector("till-make-now")!;
    expect(widget.shadowRoot!.textContent).toContain("Old drink");
    emit(el.shadowRoot!.querySelector(".app")!, "switch-device");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-device-chooser")).not.toBeNull();
    expect(widget.shadowRoot!.textContent).not.toContain("Old drink");
    expect(localStorage.getItem("waitron.makeNow.till-dev")).toContain("old-drink");
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "other-device");
    emit(el.shadowRoot!.querySelector(".app")!, "enrolled");
    await flush(el);
    expect(widget.shadowRoot!.textContent).not.toContain("Old drink");
    receive([{ ...oldDrink, lineId: "late-drink", name: "Late drink" }], "till-dev");
    await flush(el);
    expect(widget.shadowRoot!.textContent).not.toContain("Late drink");
    expect(localStorage.getItem("waitron.makeNow.other-device")).toBeNull();
    emit(el.shadowRoot!.querySelector(".app")!, "switch-device");
    await flush(el);
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "till-dev");
    emit(el.shadowRoot!.querySelector(".app")!, "enrolled");
    await flush(el);
    expect(widget.shadowRoot!.textContent).toContain("Old drink");
    expect(widget.shadowRoot!.textContent).toContain("Late drink");
  });

  it("clears old instructions on a same-app switch when localStorage access throws", async () => {
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "till-dev");
    const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    try {
      let receive: ((items: MadeHereItem[]) => void) | undefined;
      const { el } = await mountApp({
        getDevDevices: vi.fn().mockResolvedValue({ devices: [] }),
        getDeviceIdentity: vi.fn(async () => ({
          deviceId: sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY),
          name: "Device",
          formFactor: "pos",
        })),
        onMadeHere: vi.fn((listener) => {
          receive = (items) => listener(items, "till-dev");
        }),
      });
      await flush(el);
      receive!([
        {
          lineId: "old-line",
          name: "Old drink",
          quantity: "1.000",
          unitName: null,
          soldInEach: true,
          optionSnapshots: [],
          extras: [],
          note: null,
        },
      ]);
      await flush(el);
      const widget = el.shadowRoot!.querySelector("till-make-now")!;
      expect(widget.shadowRoot!.textContent).toContain("Old drink");
      emit(el.shadowRoot!.querySelector(".app")!, "switch-device");
      await flush(el);
      expect(widget.shadowRoot!.textContent).not.toContain("Old drink");
      sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "other-device");
      emit(el.shadowRoot!.querySelector(".app")!, "enrolled");
      await flush(el);
      expect(widget.shadowRoot!.textContent).not.toContain("Old drink");
    } finally {
      if (previous !== undefined) Object.defineProperty(globalThis, "localStorage", previous);
    }
  });

  it("ignores a stored value that is not an item list", async () => {
    localStorage.setItem("waitron.makeNow.till-dev", "{}");
    let receive: ((items: MadeHereItem[]) => void) | undefined;
    const { el } = await mountApp({
      onMadeHere: vi.fn((listener) => {
        receive = (items) => listener(items, "till-dev");
      }),
    });
    await flush(el);
    receive!([
      {
        lineId: "fresh",
        name: "Lager",
        quantity: "1.000",
        unitName: null,
        soldInEach: true,
        optionSnapshots: [],
        extras: [],
        note: null,
      },
    ]);
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent).toContain(
      "Lager",
    );
  });

  it("drops a stored item with malformed option snapshots before rendering", async () => {
    localStorage.setItem(
      "waitron.makeNow.till-dev",
      JSON.stringify([
        {
          lineId: "bad",
          name: "Lager",
          quantity: "1.000",
          unitName: null,
          soldInEach: true,
          optionSnapshots: [{}],
          extras: [],
          note: null,
        },
        {
          lineId: "good",
          name: "Coffee",
          quantity: "1.000",
          unitName: null,
          soldInEach: true,
          optionSnapshots: [
            {
              listName: { es: "Size" },
              listCustomerName: null,
              listKitchenName: null,
              labelName: { es: "Large" },
              labelCustomerName: null,
              labelKitchenName: null,
            },
          ],
          extras: [],
          note: null,
        },
      ]),
    );
    const { el } = await mountApp();
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent).not.toContain(
      "Lager",
    );
    expect(el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent).toContain(
      "Size: Large",
    );
  });

  it("restores stored extras with usable amounts and drops malformed extras", async () => {
    const stored = {
      name: "Lager",
      quantity: "2.000",
      unitName: null,
      soldInEach: true,
      optionSnapshots: [],
      note: null,
    };
    localStorage.setItem(
      "waitron.makeNow.till-dev",
      JSON.stringify([
        { ...stored, lineId: "bad", name: "Cider", extras: ["Lime"] },
        {
          ...stored,
          lineId: "good",
          extras: [
            { name: "Lime", quantity: "4.000", unitName: null, soldInEach: true, perDish: 2 },
            {
              name: "Cheese",
              quantity: "0.500",
              amountPerDish: "0.250",
              unitName: { en: "kg" },
              soldInEach: false,
              perDish: 1,
            },
            {
              name: "Ham",
              quantity: "0.500",
              unitName: { en: "kg" },
              soldInEach: false,
              perDish: 1,
            },
          ],
        },
      ]),
    );
    const { el } = await mountApp();
    await flush(el);
    const card = el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!.textContent;
    expect(card).not.toContain("Cider");
    expect(card).toContain("2 × Lager");
    expect(card).toContain("+ 2 × Lime");
    expect(card).toMatch(/\+ 0[.,]25 kg Cheese/);
    expect(card).toContain("+ Ham");
    expect(card).not.toMatch(/0[.,]5 kg/);
  });

  it("says a kept entry's coded weight in grams and drops an entry whose code is no unit or whose coded amount is no plain decimal", async () => {
    const weighed = {
      name: "Cheese",
      quantity: "0.250",
      unitName: { en: "kg" },
      soldInEach: false,
      optionSnapshots: [],
      extras: [],
      note: null,
    };
    const extra = { name: "Ham", quantity: "0.050", amountPerDish: "0.050", perDish: 1 };
    const kg = { unitName: { en: "kg" }, soldInEach: false };
    localStorage.setItem(
      "waitron.makeNow.till-dev",
      JSON.stringify([
        {
          ...weighed,
          lineId: "coded",
          hardwareUnit: "kg",
          extras: [{ ...extra, ...kg, hardwareUnit: "kg" }],
        },
        { ...weighed, lineId: "uncoded", name: "Olives" },
        { ...weighed, lineId: "bad", name: "Cider", hardwareUnit: "stone" },
        {
          ...weighed,
          lineId: "bad-extra",
          name: "Soup",
          extras: [{ ...extra, ...kg, hardwareUnit: 1 }],
        },
        { ...weighed, lineId: "comma", name: "Trout", hardwareUnit: "kg", quantity: "0,3" },
        {
          ...weighed,
          lineId: "comma-extra",
          name: "Bread",
          extras: [{ ...extra, ...kg, hardwareUnit: "kg", amountPerDish: "0,3" }],
        },
      ]),
    );
    const { el } = await mountApp();
    await flush(el);
    const card = el
      .shadowRoot!.querySelector("till-make-now")!
      .shadowRoot!.textContent.replace(/\s+/g, " ");
    expect(card).toContain("250 g Cheese");
    expect(card).toContain("+ 50 g Ham");
    expect(card).toMatch(/0[.,]25 kg Olives/);
    expect(card).not.toContain("Cider");
    expect(card).not.toContain("Soup");
    expect(card).not.toContain("Trout");
    expect(card).not.toContain("Bread");
  });

  it("keeps Done usable when site data methods throw", async () => {
    const getItem = Storage.prototype.getItem;
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
      this: Storage,
      key: string,
    ) {
      if (this === localStorage) throw new Error("blocked");
      return getItem.call(this, key);
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      let receive: ((items: MadeHereItem[]) => void) | undefined;
      const { el } = await mountApp({
        onMadeHere: vi.fn((listener) => {
          receive = (items) => listener(items, "till-dev");
        }),
      });
      await flush(el);
      receive!([
        {
          lineId: "lager",
          name: "Lager",
          quantity: "1.000",
          unitName: null,
          soldInEach: true,
          optionSnapshots: [],
          extras: [],
          note: null,
        },
      ]);
      await flush(el);
      const widget = el.shadowRoot!.querySelector("till-make-now")!;
      expect(widget.shadowRoot!.textContent).toContain("Lager");
      widget.shadowRoot!.querySelector("button")!.click();
      await flush(el);
      expect(widget.shadowRoot!.textContent).not.toContain("Lager");
    } finally {
      get.mockRestore();
      set.mockRestore();
      remove.mockRestore();
    }
  });

  it("keeps the instruction when the localStorage global itself throws", async () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    try {
      let receive: ((items: MadeHereItem[]) => void) | undefined;
      const { el } = await mountApp({
        onMadeHere: vi.fn((listener) => {
          receive = (items) => listener(items, "till-dev");
        }),
      });
      await flush(el);
      receive!([
        {
          lineId: "lager",
          name: "Lager",
          quantity: "1.000",
          unitName: null,
          soldInEach: true,
          optionSnapshots: [],
          extras: [],
          note: null,
        },
      ]);
      await flush(el);
      const widget = el.shadowRoot!.querySelector("till-make-now")!;
      expect(widget.shadowRoot!.textContent).toContain("Lager");
      widget.shadowRoot!.querySelector("button")!.click();
      await flush(el);
      expect(widget.shadowRoot!.textContent).not.toContain("Lager");
    } finally {
      if (previous !== undefined) Object.defineProperty(globalThis, "localStorage", previous);
    }
  });

  it("restarts the idle countdown on a pointer or key press anywhere inside the app", async () => {
    const sa = fakeSessionActivity();
    const { el } = await mountApp({}, { sessionActivity: sa as never });
    await flush(el);
    const inner = lock(el)!;

    inner.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));
    expect(sa.noteInteraction).toHaveBeenCalledTimes(1);
    inner.dispatchEvent(new Event("keydown", { bubbles: true, composed: true }));
    expect(sa.noteInteraction).toHaveBeenCalledTimes(2);
  });

  it("a digit typed into the PIN pad with nothing focused restarts the idle countdown", async () => {
    const sa = fakeSessionActivity();
    const { el } = await mountApp(
      { listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]) },
      { sessionActivity: sa as never },
    );
    await flush(el);
    lock(el)!
      .shadowRoot!.querySelector<HTMLElement>('wt-button.operator-button[data-person="p1"]')!
      .click();
    await flush(el);
    await blurAll();
    sa.noteInteraction.mockClear();
    await userEvent.keyboard("5");
    await lock(el)!.updateComplete;
    expect(lock(el)!.shadowRoot!.querySelectorAll("[data-pin-dot]")).toHaveLength(1);
    expect(sa.noteInteraction).toHaveBeenCalledTimes(1);
  });

  it.each([
    { logo: false, scale: 100 },
    { logo: true, scale: 100 },
    { logo: true, scale: 130 },
    { logo: true, scale: 100, height: 625 },
    { logo: true, scale: 130, height: 600 },
  ])(
    "keeps the phone PIN keys still through notices, a wrong PIN and the wait, and takes a refusal's room from above Log in, which on a sign-in already past its area moves at most the line down and never up (logo $logo, text $scale%, height $height)",
    async ({ logo, scale, height = 735 }) => {
      let refuse!: (reason: unknown) => void;
      const response = new Promise<never>((_resolve, reject) => {
        refuse = reject;
      });
      const login = vi
        .fn()
        .mockReturnValueOnce(response)
        .mockRejectedValueOnce({ code: "storage.disk_full" })
        .mockRejectedValue({ code: "pin.throttled", retryAfterSeconds: 30 });
      if (logo) {
        const answer = { ...FIXTURE_ANSWER, logo: { light: png(120, 40), dark: null } };
        localStorage.setItem(VENUE_THEME_STORAGE_KEY, JSON.stringify(answer));
        startVenueTheme(document.documentElement, {
          fetchImpl: () => new Promise<Response>(() => {}),
        });
      }
      const hadPageTokens = document.documentElement.hasAttribute("data-wt-theme-root");
      let font: FontFace | undefined;
      try {
        applyTokens(document.documentElement);
        await pageAt(363, height, scale);
        font = await loadPhoneFont();
        const { el, host } = await mountApp({
          login,
          listStaff: vi.fn().mockResolvedValue([
            { personId: "p1", displayName: "Ana Martin Soto" },
            { personId: "p2", displayName: "Ben" },
          ]),
        });
        host.style.height = "100%";
        host.style.setProperty("--wt-font-family", PHONE_FONT);
        await flush(el);
        const screen = lock(el)!;
        const root = screen.shadowRoot!;
        if (logo)
          await root.querySelector("wt-venue-logo")!.shadowRoot!.querySelector("img")!.decode();
        const [firstPerson, secondPerson] = root.querySelectorAll<HTMLElement>(".operator-button");
        expect
          .soft(firstPerson!.getBoundingClientRect().top)
          .toBe(secondPerson!.getBoundingClientRect().top);
        firstPerson!.click();
        await screen.updateComplete;
        const pad = root.querySelector("till-numeric-pad")!;
        await pad.updateComplete;
        const key = pad.shadowRoot!.querySelector('[data-key="1"]')!;
        const submit = root.querySelector<HTMLElement>(".submit")!;
        const status = root.querySelector(".pin-line")!;
        const top = () => key.getBoundingClientRect().top;
        const restingTop = top();
        const restingLogIn = submit.getBoundingClientRect().bottom;
        const pinScreen = root.querySelector(".pin-screen")!;
        // Spec: the buttons stay still where they are fixed to the bottom; on a sign-in already
        // running past its area, a full-page form, they move down by at most the line's height.
        const overflowsAtRest =
          pinScreen.lastElementChild!.getBoundingClientRect().bottom >
          pinScreen.getBoundingClientRect().bottom;
        expect(overflowsAtRest).toBe(height < 735);
        const fitsStatus = (element = status) => {
          const line = element.getBoundingClientRect();
          for (const rect of textRects(element)) {
            expect(rect.bottom).toBeLessThanOrEqual(line.bottom);
            expect(rect.right).toBeLessThanOrEqual(line.right);
          }
        };
        const cancel = root.querySelector(".cancel")!.shadowRoot!.querySelector("button")!;
        const logIn = submit.shadowRoot!.querySelector("button")!;
        expect(logIn.getBoundingClientRect().height).toBe(cancel.getBoundingClientRect().height);
        const bottomGap = innerHeight - submit.getBoundingClientRect().bottom;
        if (scale === 100) expect(bottomGap).toBeGreaterThanOrEqual(0);
        expect(bottomGap).toBeLessThan(65);
        await userEvent.keyboard("1234");
        await screen.updateComplete;
        expect(top()).toBe(restingTop);
        screen.loggedOutByOther = true;
        await screen.updateComplete;
        const notices = root.querySelector<HTMLElement>('[role="region"][tabindex="0"]')!;
        expect(notices.clientHeight).toBeGreaterThan(0);
        expect(notices.querySelector("[data-logged-out-by-other]")).not.toBeNull();
        expect.soft(top()).toBe(restingTop);
        screen.loggedOutByOther = false;
        await screen.updateComplete;
        expect(top()).toBe(restingTop);
        submit.click();
        await flush(el);
        expect(login).toHaveBeenCalledExactlyOnceWith("p1", "1234");
        expect(top()).toBe(restingTop);
        refuse({ code: "pin.invalid" });
        await flush(el);
        expect(status.textContent).toContain(t("pin.invalid"));
        expect(top()).toBe(restingTop);
        await userEvent.keyboard("1234");
        await screen.updateComplete;
        submit.click();
        await flush(el);
        const refusal = root.querySelector(".form-message")!;
        expect(refusal.textContent).toContain(codeMessage("storage.disk_full"));
        if (overflowsAtRest) {
          expect(submit.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(restingLogIn - 0.5);
          expect(submit.getBoundingClientRect().bottom).toBeLessThanOrEqual(
            restingLogIn + refusal.getBoundingClientRect().height,
          );
          for (const each of pad.shadowRoot!.querySelectorAll("[data-key]"))
            expect(each.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
          submit.scrollIntoView({ block: "end" });
          // The page scrolls in whole pixels, so a fraction of one can stay below the edge.
          expect(submit.getBoundingClientRect().bottom).toBeLessThan(innerHeight + 1);
          scrollTo(0, 0);
        } else {
          expect(submit.getBoundingClientRect().bottom).toBe(restingLogIn);
          expect(top()).toBeLessThan(restingTop);
        }
        fitsStatus(refusal);
        await userEvent.keyboard("1234");
        await screen.updateComplete;
        submit.click();
        await flush(el);
        expect(root.querySelector(".pad-wrap")!.hasAttribute("inert")).toBe(true);
        expect(top()).toBe(restingTop);
        fitsStatus();
        if (scale === 130) {
          await page.viewport(320, 420);
          fitsStatus();
          const actions = root.querySelector(".actions")!;
          actions.scrollIntoView({ block: "end" });
          expect(actions.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
          expect(scrollY).toBeGreaterThan(0);
        }
      } finally {
        if (font) document.fonts.delete(font);
        await resetPage();
        if (!hadPageTokens) document.documentElement.removeAttribute("data-wt-theme-root");
        if (logo) {
          localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
          startVenueTheme(document.documentElement, {
            fetchImpl: () => Promise.reject(new TypeError("Failed to fetch")),
          });
        }
      }
    },
  );

  it("stops hearing key presses once the app leaves the page", async () => {
    const sa = fakeSessionActivity();
    const { el } = await mountApp({}, { sessionActivity: sa as never });
    await flush(el);
    el.remove();
    sa.noteInteraction.mockClear();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "5", bubbles: true }));
    expect(sa.noteInteraction).not.toHaveBeenCalled();
  });

  it("asks for the screen wake lock again when the tab's visibility changes", async () => {
    const sa = fakeSessionActivity();
    const { el } = await mountApp({}, { sessionActivity: sa as never });
    await flush(el);
    expect(sa.reacquire).not.toHaveBeenCalled();

    document.dispatchEvent(new Event("visibilitychange"));

    expect(sa.reacquire).toHaveBeenCalledOnce();
  });

  it("treats a device with an unknown form factor as POS on the login screen", async () => {
    const sa = fakeSessionActivity();
    const readLiveEvents = vi.fn(async () => {});
    const { el } = await mountApp(
      {
        readLiveEvents,
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "d9",
          name: "Future device",
          formFactor: "wall-panel",
        }),
      },
      { sessionActivity: sa as never },
    );
    await flush(el);

    expect(sa.configure.mock.calls.at(-1)![0]).toMatchObject({ loggedIn: false, kind: "pos" });
    expect(lock(el)).not.toBeNull();
    expect(lock(el)!.deviceName).toBe("Future device");
    expect(readLiveEvents).not.toHaveBeenCalled();
  });
});

describe("till-app first update", () => {
  it("schedules no further update from inside its first one", async () => {
    const message = "Element till-app scheduled an update";
    // Lit's development build prints each warning once per page.
    const issued = (globalThis as { litIssuedWarnings?: Set<string> }).litIssuedWarnings;
    for (const warning of [...(issued ?? [])])
      if (warning.includes(message)) issued!.delete(warning);
    const warn = vi.spyOn(console, "warn");
    try {
      const { el } = await mountApp();
      await flush(el);
      expect(warn.mock.calls.flat().map(String).join("\n")).not.toContain(message);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("till-app boot interrupted by removal from the page", () => {
  it("does not open the dev device chooser when the device list arrives after removal", async () => {
    let resolveDevices!: (list: unknown) => void;
    const { el, host } = await mountApp({
      getDevDevices: vi.fn(() => new Promise((resolve) => (resolveDevices = resolve))),
    });
    await flush(el);

    host.removeChild(el);
    resolveDevices({ devices: [] });
    await flush(el);
    host.appendChild(el);
    await flush(el);

    expect(el.shadowRoot!.querySelector("till-device-chooser")).toBeNull();
    expect(lock(el)).not.toBeNull();
  });

  it("does not enter kitchen-display mode when the station arrives after removal", async () => {
    const sa = fakeSessionActivity();
    let resolveStation!: (station: unknown) => void;
    const { el, host } = await mountApp(
      {
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities: [] }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "kds1",
          name: "Pass",
          formFactor: "kds",
          kitchenScreens: [kitchenScreen("station")],
        }),
        getDeviceStationScreen: vi.fn(() => new Promise((resolve) => (resolveStation = resolve))),
      },
      { sessionActivity: sa as never },
    );
    await flush(el);

    host.removeChild(el);
    resolveStation({
      stations: [
        {
          name: "Kitchen",
          available: true,
          today: {
            open: true,
            isDefault: true,
            byHand: null,
            sendsTo: null,
            why: "default" as const,
          },
          id: "st-1",
          queue: [],
          notices: [],
        },
      ],
    });
    await flush(el);

    expect(sa.configure).not.toHaveBeenCalled();
    host.appendChild(el);
    await flush(el);
    expect(shell(el)).toBeNull();
    expect(lock(el)).not.toBeNull();
  });
});

describe("till-app content languages", () => {
  // `captureMinuteTimers` takes every one-minute timer, and the battery reporter's send limit is one.
  beforeEach(() => {
    Object.defineProperty(navigator, "getBattery", { configurable: true, value: undefined });
  });
  afterEach(() => {
    delete (navigator as { getBattery?: unknown }).getBattery;
  });

  it("learns, probes and forgets a spare on minute reads with unchanged languages", async () => {
    const timers = captureMinuteTimers();
    const main = { url: "https://main.test" };
    const spare = { url: "https://spare.test" };
    const languages = { defaultLanguage: "en", languages: ["en"] };
    const probes: string[] = [];
    let saved = "";
    const router = new ServerRouter({
      origin: main.url,
      storage: { getItem: () => null, setItem: (_, value) => (saved = value) },
      fetchImpl: async (url) => {
        probes.push(String(url));
        return Response.json({ acceptingSales: String(url).startsWith(main.url) });
      },
    });
    try {
      const getContentLanguages = vi
        .fn()
        .mockResolvedValueOnce(languages)
        .mockResolvedValueOnce({ ...languages, servers: [main, spare] })
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(languages)
        .mockResolvedValueOnce({ ...languages, servers: [main] });
      const fetchLanguages = vi.fn(async () => Response.json(await getContentLanguages()));
      const client = new TillClient("", fetchLanguages);
      const { el } = await mountApp(
        { getContentLanguages: () => client.getContentLanguages() },
        { router },
      );
      await flush(el);
      router.setLive(true);
      router.start();
      const minute = async () => {
        timers.minuteTimers.shift()!();
        await vi.waitFor(() => expect(timers.minuteTimers).toHaveLength(1));
        return JSON.parse(saved).servers;
      };
      expect(probes).toEqual([]);
      expect(await minute()).toEqual([main, spare]);
      expect(fetchLanguages).toHaveBeenLastCalledWith(
        "/api/content-languages?servers=1",
        expect.objectContaining({ method: "GET" }),
      );
      expect(probes).toContain(spare.url + "/api/node");
      expect(await minute()).toEqual([main, spare]);
      expect(await minute()).toEqual([main, spare]);
      expect(await minute()).toEqual([main]);
      expect(router.statuses().map((s) => s.url)).toEqual([main.url]);
    } finally {
      router.stop();
      timers.restore();
    }
  });

  it("keeps the serving box after a switch despite a late old reply and an empty refresh", async () => {
    const timers = captureMinuteTimers();
    const main = { url: "https://main.test" };
    const spare = { url: "https://spare.test" };
    const languages = { defaultLanguage: "en", languages: ["en"] };
    const router = new ServerRouter({
      origin: main.url,
      storage: { getItem: () => null, setItem: () => {} },
      fetchImpl: async (url) =>
        Response.json({ acceptingSales: String(url).startsWith(spare.url) }),
    });
    try {
      const old = deferred<unknown>();
      const getContentLanguages = vi
        .fn()
        .mockResolvedValueOnce(languages)
        .mockReturnValueOnce(old.promise)
        .mockResolvedValueOnce(languages)
        .mockResolvedValueOnce({ ...languages, servers: [] });
      const { el } = await mountApp(
        {
          getContentLanguages,
          getTill: vi
            .fn()
            .mockResolvedValueOnce({ ...till, servers: [main, spare] })
            .mockResolvedValueOnce({ ...till, servers: [main] }),
        },
        { router },
      );
      await flush(el);
      timers.minuteTimers.shift()!();
      await router.probeNow();
      await flush(el);
      expect(router.current).toBe(spare.url);
      expect(getContentLanguages).toHaveBeenCalledTimes(3);
      expect(router.statuses().map((s) => s.url)).toContain(spare.url);
      old.resolve({ ...languages, servers: [{ url: "https://old.test" }] });
      await flush(el);
      expect(router.statuses().map((s) => s.url)).toEqual([main.url, spare.url]);
      timers.minuteTimers.shift()!();
      await flush(el);
      expect(getContentLanguages).toHaveBeenCalledTimes(4);
      expect(router.statuses().map((s) => s.url)).toContain(spare.url);
    } finally {
      timers.restore();
    }
  });

  it("re-reads the content languages every minute and applies the new answer", async () => {
    const timers = captureMinuteTimers();
    try {
      const getContentLanguages = vi
        .fn()
        .mockResolvedValueOnce({ defaultLanguage: "fr", languages: ["fr", "en"] })
        .mockResolvedValueOnce({ defaultLanguage: "ca", languages: ["ca", "es"] });
      const { el } = await mountApp({ getContentLanguages });
      await flush(el);
      expect(currentContentLanguages().defaultLanguage).toBe("fr");
      expect(timers.minuteTimers).toHaveLength(1);

      timers.minuteTimers[0]!();
      await flush(el);

      expect(getContentLanguages).toHaveBeenCalledTimes(2);
      expect(currentContentLanguages().defaultLanguage).toBe("ca");
      expect(timers.minuteTimers).toHaveLength(2);
    } finally {
      timers.restore();
    }
  });

  it("keeps the minute refresh going after a refresh fails, without an unhandled rejection", async () => {
    const timers = captureMinuteTimers();
    const rejections: unknown[] = [];
    const onRejection = (event: PromiseRejectionEvent): void => {
      rejections.push(event.reason);
      event.preventDefault();
    };
    window.addEventListener("unhandledrejection", onRejection);
    try {
      const getContentLanguages = vi
        .fn()
        .mockResolvedValueOnce({ defaultLanguage: "fr", languages: ["fr", "en"] })
        .mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const { el } = await mountApp({ getContentLanguages });
      await flush(el);

      timers.minuteTimers[0]!();
      await flush(el);
      await flush(el);

      expect(getContentLanguages).toHaveBeenCalledTimes(2);
      expect(rejections).toEqual([]);
      expect(currentContentLanguages().defaultLanguage).toBe("fr");
      expect(timers.minuteTimers).toHaveLength(2);
    } finally {
      window.removeEventListener("unhandledrejection", onRejection);
      timers.restore();
    }
  });

  it("applies nothing and schedules no refresh when the first answer arrives after removal", async () => {
    const timers = captureMinuteTimers();
    try {
      let answer!: (config: ContentLanguages) => void;
      const { el, host } = await mountApp({
        getContentLanguages: vi.fn(() => new Promise((resolve) => (answer = resolve))),
      });
      const before = currentContentLanguages().defaultLanguage;
      expect(before).not.toBe("fr");

      host.removeChild(el);
      answer({ defaultLanguage: "fr", languages: ["fr", "en"] });
      await flush(el);

      expect(currentContentLanguages().defaultLanguage).toBe(before);
      expect(timers.minuteTimers).toHaveLength(0);
    } finally {
      timers.restore();
    }
  });
});

describe("till-app receipt issuance", () => {
  const identityChecks = ["ready", "refused", "waiting"];
  it.each(identityChecks)("Make now after cash, identity %s", async (check) => {
    const item = {
      lineId: "lager-pay",
      name: "Lager",
      quantity: "1.000",
      unitName: null,
      soldInEach: true,
      optionSnapshots: [],
      extras: [],
      note: null,
    };
    const client = new TillClient("", async () => Response.json({ madeHere: [item] }));
    const getDeviceIdentity = vi.fn().mockRejectedValue({ code: "server.internal", status: 500 });
    const identity = { deviceId: "till-dev", name: "Till", formFactor: "pos" as const };
    let confirm!: (device: typeof identity) => void;
    if (check === "waiting")
      getDeviceIdentity.mockReturnValueOnce(
        new Promise<typeof identity>((resolve) => (confirm = resolve)),
      );
    const { el } = await mountApp({
      ...(check === "ready" ? {} : { getDeviceIdentity }),
      onMadeHere: client.onMadeHere.bind(client),
      recordSale: vi.fn(async () => {
        await client.getTill();
        return saleResult;
      }),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    const card = el.shadowRoot!.querySelector("till-make-now")!.shadowRoot!;
    await vi.waitFor(() => expect(card.textContent).toContain("Lager"));
    expect(localStorage.getItem("waitron.makeNow.till-dev") !== null).toBe(check === "ready");
    if (check === "waiting") {
      const saved = { ...item, lineId: "previous", name: "Earlier drink" };
      localStorage.setItem("waitron.makeNow.till-dev", JSON.stringify([saved]));
      confirm(identity);
      await vi.waitFor(() => expect(card.textContent).toContain("Earlier drink"));
      expect(card.textContent).toContain("Lager");
      expect(localStorage.getItem("waitron.makeNow.till-dev")).toBe(JSON.stringify([saved]));
      await userEvent.click(ticket(el)!.shadowRoot!.querySelector("[data-settlement-done]")!);
      await flush(el);
      await userEvent.click(card.querySelector("button")!);
      await flush(el);
      expect(card.textContent).not.toContain("Lager");
      expect(card.textContent).not.toContain("Earlier drink");
      expect(localStorage.getItem("waitron.makeNow.till-dev")).toBeNull();
    }
  });

  it("takes pay timing from the zone context when no zone chooser is supplied", async () => {
    const menu = zoneOffers(
      { menus: [defaultMenu], products: [coffee] },
      "zone-counter",
      "ticket_then_pay",
    );
    delete menu.zones;
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(menu)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
    });
    const c = await toCounter(el);

    expect(c.orderFlow).toBe("ticket_then_pay");
  });

  it("keeps the original receipt on offer and says why when printing it fails", async () => {
    const printReceipt = vi.fn().mockRejectedValue({ code: "printing.no_printer" });
    const menu = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter");
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(menu)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
      printReceipt,
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    const workingOrderId = vi.mocked(api.recordSale).mock.calls[0]![2];
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();

    emit(ticket(el)!, "print-receipt");
    await flush(el);

    expect(printReceipt).toHaveBeenCalledWith(workingOrderId);
    expect(receiptLine(el)!.textContent).toContain(t("receipt.error"));
    expect(ticket(el)!.originalReceiptAvailable).toBe(true);
  });

  it.each([
    ["reprint", "reprint"],
    ["print-receipt", "printReceipt"],
  ] as const)("a full disk refuses %s without losing the paid ticket", async (event, method) => {
    const { el } = await mountApp({
      [method]: vi.fn().mockRejectedValue({ code: "storage.disk_full" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    const paid = ticket(el)!.result;

    emit(ticket(el)!, event, { capturedPaymentId: "pay-1" });
    await flush(el);

    expect(receiptLine(el)!.textContent).toContain(codeMessage("storage.disk_full"));
    expect(ticket(el)!.result).toEqual(paid);
    expect(api.recordSale).toHaveBeenCalledOnce();
  });

  it.each([
    ["reprint", "reprint"],
    ["print-receipt", "printReceipt"],
  ] as const)("a %s request with no filed sale on screen sends nothing", async (type, method) => {
    const { el } = await mountApp();
    const c = await toCounter(el);

    emit(c, type);
    await flush(el);

    expect(
      (api as unknown as Record<string, ReturnType<typeof vi.fn>>)[method],
    ).not.toHaveBeenCalled();
    expect(banner(el)).toBeNull();
  });
});

describe("till-app counter menus and service zones", () => {
  it("uses pay-first controls when zone offers fail despite a retired venue-wide mode", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      listDefaultZoneOffers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });

    const c = await toCounter(el);

    expect(c.orderFlow).toBe("prepay");
    expect(banner(el)!.textContent).toContain(t("service_zone.load_error"));
    expect(c.counterFloor).toBe(false);
    expect(
      el
        .shadowRoot!.querySelector("till-shell")!
        .shadowRoot!.querySelector('[data-test="more-menu"]'),
    ).toBeVisible();
  });

  const twoMenus = [
    { id: "menu-food", name: "Food", isDefault: false },
    { id: "menu-drinks", name: "Drinks", isDefault: true },
  ];

  it("ignores a menu pick naming a menu the counter's zone does not offer", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    expect(privateState<string>(el, "selectedMenuId")).toBe("cat-default");
    sessionStorage.removeItem("waitron.lastMenu");

    emit(c, "menu-selected", { id: "menu-elsewhere" });
    await flush(el);

    expect(privateState<string>(el, "selectedMenuId")).toBe("cat-default");
    expect(sessionStorage.getItem("waitron.lastMenu")).toBeNull();
  });

  it("ignores a zone change naming a zone the counter was not offered", async () => {
    const menu = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter");
    menu.zones = [zone("zone-counter", "prepay"), zone("zone-deli", "prepay")];
    const { el } = await mountApp({ listDefaultZoneOffers: vi.fn().mockResolvedValue(menu) });
    const c = await toCounter(el);

    emit(c, "counter-zone-selected", { zoneId: "zone-unknown" });
    await flush(el);

    expect(api.listZoneOffers).not.toHaveBeenCalled();
    expect(c.selectedServiceZoneId).toBe("zone-counter");
  });

  it("keeps the current counter and pay timing when a forged counter pick names a table zone", async () => {
    const menu = zoneOffers(
      { menus: [defaultMenu], products: [coffee] },
      "zone-counter",
      "ticket_then_pay",
    );
    menu.zones = [zone("zone-counter", "ticket_then_pay"), zone("zone-terrace", "table_tab")];
    const terrace = zoneOffers(
      {
        menus: twoMenus,
        products: [
          { ...coffee, id: "tostada", menuId: "menu-food" },
          { ...coffee, id: "cana", menuId: "menu-drinks" },
        ],
      },
      "zone-terrace",
      "table_tab",
      null,
    );
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(menu)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
      listZoneOffers: vi.fn().mockResolvedValue(terrace),
    });
    const c = await toCounter(el);
    expect(c.orderFlow).toBe("ticket_then_pay");

    emit(c, "counter-zone-selected", { zoneId: "zone-terrace" });
    await flush(el);

    expect(c.selectedServiceZoneId).toBe("zone-counter");
    expect(c.orderFlow).toBe("ticket_then_pay");
    expect(c.selectedMenuId).toBe("cat-default");
    expect(api.listZoneOffers).not.toHaveBeenCalled();
  });

  it("shows service_zone.load_error when the new zone's menus cannot load, but not for a superseded request", async () => {
    const menu = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter");
    menu.zones = [
      zone("zone-counter", "prepay"),
      zone("zone-a", "prepay"),
      zone("zone-b", "prepay"),
    ];
    let rejectA!: (reason: unknown) => void;
    let rejectB!: (reason: unknown) => void;
    const listZoneOffers = vi.fn(
      (zoneId: string) =>
        new Promise<ZoneOffers>((_resolve, reject) => {
          if (zoneId === "zone-a") rejectA = reject;
          else rejectB = reject;
        }),
    );
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(menu)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
      listZoneOffers,
    });
    const c = await toCounter(el);

    emit(c, "counter-zone-selected", { zoneId: "zone-a" });
    emit(c, "counter-zone-selected", { zoneId: "zone-b" });
    rejectA(new TypeError("Failed to fetch"));
    await flush(el);
    expect(banner(el)).toBeNull();

    rejectB(new TypeError("Failed to fetch"));
    await flush(el);
    expect(banner(el)!.textContent).toContain(t("service_zone.load_error"));
    expect(c.selectedServiceZoneId).toBe("zone-counter");
  });

  it("says in its own words that the profile no longer works in the zone chosen", async () => {
    const menu = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter");
    menu.zones = [zone("zone-counter", "prepay"), zone("zone-a", "prepay")];
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(menu)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
      listZoneOffers: vi
        .fn()
        .mockRejectedValue({ code: "service_zone.not_allowed", status: 403, zoneId: "zone-a" }),
    });
    const c = await toCounter(el);

    emit(c, "counter-zone-selected", { zoneId: "zone-a" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("service_zone.not_allowed"));
    expect(banner(el)!.textContent).not.toContain(t("service_zone.load_error"));
    expect(c.selectedServiceZoneId).toBe("zone-counter");
  });

  it("searches the menus of the zone the counter switches to", async () => {
    const lunch = { id: "menu-lunch", name: "Lunch", isDefault: true };
    const toast = { ...coffee, id: "tostada", name: "Toast", menuId: "menu-lunch" };
    const lunchOffers = { menus: [lunch], products: [toast] };
    const zoneA = zoneOffers(
      {
        menus: [...lunchOffers.menus, { id: "menu-drinks", name: "Drinks", isDefault: false }],
        products: [
          ...lunchOffers.products,
          { ...coffee, id: "tea", name: "Tea", menuId: "menu-drinks" },
        ],
      },
      "zone-a",
    );
    zoneA.zones = [zone("zone-a", "prepay"), zone("zone-b", "prepay")];
    const zoneB = zoneOffers(
      {
        menus: [...lunchOffers.menus, { id: "menu-brunch", name: "Brunch", isDefault: false }],
        products: [
          ...lunchOffers.products,
          { ...coffee, id: "tortilla", name: "Tortilla", menuId: "menu-brunch" },
        ],
      },
      "zone-b",
    );
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(zoneA)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneA),
      listZoneOffers: vi.fn().mockResolvedValue(zoneB),
    });
    const c = await toCounter(el);
    await startCounterBasket(el);
    const searchedGroups = async () => {
      const browser = deepFind(el, "till-menu-browser") as HTMLElement & {
        updateComplete: Promise<unknown>;
      };
      const input = browser
        .shadowRoot!.querySelector("wt-input")!
        .shadowRoot!.querySelector("input")!;
      input.value = "t";
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await browser.updateComplete;
      return [
        ...browser.shadowRoot!.querySelectorAll<HTMLElement>(
          '[data-region="results"] section[data-menu]',
        ),
      ].map((group) => group.dataset.menu);
    };
    expect(await searchedGroups()).toEqual(["menu-lunch", "menu-drinks"]);

    emit(c, "counter-zone-selected", { zoneId: "zone-b" });
    await flush(el);

    expect(c.selectedServiceZoneId).toBe("zone-b");
    expect(await searchedGroups()).toEqual(["menu-lunch", "menu-brunch"]);
  });
});

/** The first element matching `selector` anywhere under `root`, through shadow roots. */
function deepFind(root: Element, selector: string): Element | null {
  const tree = root.shadowRoot ?? root;
  const direct = tree.querySelector(selector);
  if (direct !== null) return direct;
  for (const child of tree.querySelectorAll("*")) {
    const found = child.shadowRoot === null ? null : deepFind(child, selector);
    if (found !== null) return found;
  }
  return null;
}

describe("till-app simplified-invoice limit", () => {
  // The counter with its basket card, so the basket's own buttons are on screen.
  const limitedTill = {
    ...till,
    simplifiedInvoiceLimit: "3.00",
    formFactor: "pos",
  };
  /** The banner's words, with the no-break space a formatted amount carries read as a space. */
  const said = (el: TillApp) => banner(el)!.textContent!.replace(/\s/g, " ");

  it("takes a line past the limit, and Pay refuses the basket in its own words, sending nothing", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(limitedTill) });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "2");
    await el.updateComplete;
    expect(banner(el)).toBeNull();

    c.store.addProduct(c.products[0]!, "1");
    await el.updateComplete;
    expect(c.store.total).toBe("4.50");
    expect(c.store.lines).toHaveLength(2);
    expect(banner(el)).toBeNull();

    emit(c, "confirm-payment", { method: "cash", amount: "4.50" });
    await flush(el);
    expect(said(el)).toBe(
      t("sale.order_over_simplified_limit")
        .replace("{amount}", () => formatMoney("3.00", currentLocale()))
        .replace(/\s/g, " "),
    );
    expect(currentLocale()).toBe("es-ES");
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it("raises a line's quantity past the limit from the basket's own button", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(limitedTill) });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "2");
    await flush(el);
    const basket = deepFind(el, "till-basket")!;
    basket.shadowRoot!.querySelector<HTMLElement>("[data-draft-row]")!.click();
    await flush(el);
    const stepper = basket.querySelector("wt-stepper")!;
    await stepper.updateComplete;
    stepper.shadowRoot!.querySelector<HTMLButtonElement>('[data-step="1"]')!.click();
    await flush(el);
    expect(c.store.lines[0]!.quantity).toBe("3");
    expect(banner(el)).toBeNull();
  });

  it("with full invoices off, choosing Full invoice opens no dialog and Pay still refuses past the limit", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(limitedTill) });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "2");
    emit(c, "choose-invoice");
    await flush(el);
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
    expect(api.getInvoiceDeliveryOptions).not.toHaveBeenCalled();

    c.store.addProduct(c.products[0]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "4.50" });
    await flush(el);
    expect(c.store.total).toBe("4.50");
    expect(said(el)).toContain("3,00 €");
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it("with full invoices off, paying a loaded basket over the limit asks for no recipient and sends nothing", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(limitedTill) });
    const c = await toCounter(el);
    c.store.loadFrom("large", [{ product: c.products[0]!, quantity: "2001" }]);
    await flush(el);
    expect(c.store.total).toBe("3001.50");

    emit(c, "confirm-payment", { method: "cash", amount: "3001.50" });
    await flush(el);
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
    expect(said(el)).toContain("3,00 €");
    expect(banner(el)!.querySelector("[data-over-limit-full-invoice]")).toBeNull();
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it.each([
    ["off", false, false],
    ["on", true, true],
  ])(
    "draws the counter's Full invoice only while full invoices are on (%s)",
    async (_case, fullInvoices, drawn) => {
      const paying = {
        ...limitedTill,
        fullInvoices,
        formFactor: "pos",
      };
      const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(paying) });
      const c = await toCounter(el);
      await startCounterBasket(el);
      expect(counterInvoiceAction(c)).toBeNull();
      c.store.addProduct(c.products[0]!, "1");
      await flush(el);
      const panel = deepFind(el, "till-tender-pay")!;
      expect(panel.shadowRoot!.querySelector(".hold")).toBeNull();
      expect(counterInvoiceAction(c) !== null).toBe(drawn);
    },
  );

  it("lets a named full-invoice basket be paid past the limit without releasing the next basket", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...limitedTill, fullInvoices: true }),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "2");
    emit(c, "choose-invoice");
    await flush(el);
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ana Smith",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await flush(el);

    c.store.addProduct(c.products[0]!, "1");
    await flush(el);
    expect(c.store.total).toBe("4.50");
    expect(banner(el)).toBeNull();
    emit(c, "confirm-payment", { method: "cash", amount: "4.50" });
    await flush(el);
    expect(banner(el)?.textContent ?? "").not.toContain("3,00");

    c.store.clear();
    c.store.addProduct(c.products[0]!, "2");
    c.store.addProduct(c.products[0]!, "1");
    await flush(el);
    expect(c.store.total).toBe("4.50");
    emit(c, "confirm-payment", { method: "cash", amount: "4.50" });
    await flush(el);
    expect(said(el)).toContain("3,00 €");
  });

  it("refuses, offering Full invoice, over the server's limit, not over €3,000", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...limitedTill, fullInvoices: true }),
    });
    const c = await toCounter(el);
    c.store.loadFrom("large", [{ product: c.products[0]!, quantity: "3" }]);
    await flush(el);
    expect(c.store.total).toBe("4.50");

    emit(c, "confirm-payment", { method: "cash", amount: "4.50" });
    await flush(el);
    await flush(el);
    expect(said(el)).toContain("3,00 €");
    expect(banner(el)!.querySelector("[data-over-limit-full-invoice]")).not.toBeNull();
    expect(invoiceScreen(el)).toBeNull();
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it("asks for no recipient for a server that sends no limit", async () => {
    const { el } = await mountApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...limitedTill, simplifiedInvoiceLimit: null, fullInvoices: true }),
    });
    const c = await toCounter(el);
    c.store.loadFrom("large", [{ product: c.products[0]!, quantity: "2001" }]);
    await flush(el);
    expect(c.store.total).toBe("3001.50");

    emit(c, "confirm-payment", { method: "cash", amount: "3001.50" });
    await flush(el);
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
    expect(api.recordSale).toHaveBeenCalledTimes(1);
  });

  it("refuses nothing for a server that sends no limit", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "9");
    await el.updateComplete;
    expect(c.store.total).toBe("13.50");
    expect(banner(el)).toBeNull();
  });

  it("shows the server's refusal of a sale past the limit in its own words, naming the limit", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({
        code: "sale.total_exceeds_simplified_limit",
        total: "3010.01",
        limit: "3010.00",
        status: 409,
      }),
    });
    const c = await toCounter(el);
    for (let i = 0; i < 25; i++)
      c.store.addProduct({ ...c.products[0]!, id: `dish-${i}`, name: `Dish ${i}` }, "1");
    await flush(el);
    const pane = c.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
    const basket = pane.querySelector("till-basket")!;
    const last = basket.shadowRoot!.querySelectorAll("[data-draft-row]").item(24);
    const foot = c
      .shadowRoot!.querySelector("till-tender-pay")!
      .shadowRoot!.querySelector<HTMLElement>("[data-order-foot-bar]")!;
    const buttons = [...foot.querySelectorAll<HTMLElement>(":scope > wt-button")];
    expect(buttons.length).toBeGreaterThan(0);
    const buttonsAt = () => JSON.stringify(buttons.map((button) => button.getBoundingClientRect()));
    const before = { buttons: buttonsAt(), pane: pane.getBoundingClientRect().height };
    pane.scrollTop = pane.scrollHeight;
    await expect
      .poll(() => last.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(foot.getBoundingClientRect().top);

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(appRefusals(el).map((line) => line.textContent!.replace(/\s/g, " ").trim())).toEqual([
      "El pedido pasaría de 3010,00 €, el límite de una factura simplificada.",
    ]);
    const line = appRefusal(el)!;
    expect(line.parentElement).toBe(foot);
    expect(line.getAttribute("role")).toBe("alert");
    expect(line.querySelector("svg[data-danger-icon]")?.checkVisibility()).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-refusal-stack]")).toBeNull();
    expect(c.store.lines).toHaveLength(25);
    for (const button of buttons)
      expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        button.getBoundingClientRect().top,
      );
    expect(buttonsAt()).toBe(before.buttons);
    const height = line.getBoundingClientRect().height;
    expect(before.pane - pane.getBoundingClientRect().height).toBeGreaterThanOrEqual(height);
    await expect
      .poll(() => last.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(foot.getBoundingClientRect().top);

    await pressOrder(el);
    await flush(el);
    expect(appRefusal(el)).toBeNull();
    expect(buttonsAt()).toBe(before.buttons);
    expect(pane.getBoundingClientRect().height).toBe(before.pane);
  });

  it("leaves the order where the person scrolled it when the refusal shows", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({
        code: "sale.total_exceeds_simplified_limit",
        total: "3010.01",
        limit: "3010.00",
        status: 409,
      }),
    });
    const c = await toCounter(el);
    for (let i = 0; i < 25; i++)
      c.store.addProduct({ ...c.products[0]!, id: `dish-${i}`, name: `Dish ${i}` }, "1");
    await flush(el);
    const pane = c.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
    const first = pane
      .querySelector("till-basket")!
      .shadowRoot!.querySelectorAll("[data-draft-row]")
      .item(0);
    const frames = async (count: number) => {
      for (let at = 0; at < count; at++)
        await new Promise((resolve) => requestAnimationFrame(resolve));
    };
    await frames(10);
    pane.scrollTop = 0;
    await frames(10);
    expect(pane.scrollTop).toBe(0);
    const top = first.getBoundingClientRect().top;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(appRefusal(el)).not.toBeNull();
    await frames(10);
    expect(pane.scrollTop).toBe(0);
    expect(first.getBoundingClientRect().top).toBe(top);
  });

  it("words the refusal without the amount when the server names no limit", async () => {
    const { el } = await mountApp({
      recordSale: vi
        .fn()
        .mockRejectedValue({ code: "sale.total_exceeds_simplified_limit", status: 409 }),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(banner(el)!.textContent).toBe(
      codeMessage("sale.total_exceeds_simplified_limit", "es-ES"),
    );
  });

  it.each([
    ["en-GB", "This payment cannot issue a full invoice."],
    ["es-ES", "Este cobro no puede emitir una factura completa."],
  ])("explains the counter F1 refusal in %s and keeps its basket", async (locale, message) => {
    try {
      const { el } = await mountApp({
        recordSale: vi
          .fn()
          .mockRejectedValue({ code: "sale.full_invoice_unavailable", status: 409 }),
      });
      const c = await toCounter(el);
      setLocale(locale);
      c.store.addProduct(c.products[0]!, "1");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(banner(el)!.textContent!.trim()).toBe(message);
      expect(c.store.lines).toHaveLength(1);
    } finally {
      setLocale("es-ES");
    }
  });

  it.each([
    [
      "en-GB",
      "No department was found for this sale. This is a fault in Waitron; no setting changes it.",
    ],
    [
      "es-ES",
      "No se ha encontrado un departamento para esta venta. Es un fallo de Waitron; ningún ajuste lo cambia.",
    ],
  ])("explains a sale's missing department in %s and keeps its basket", async (locale, message) => {
    try {
      const { el } = await mountApp({
        recordSale: vi.fn().mockRejectedValue({ code: "sale.department_missing", status: 400 }),
      });
      const c = await toCounter(el);
      setLocale(locale);
      c.store.addProduct(c.products[0]!, "1");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(banner(el)!.textContent!.trim()).toBe(message);
      expect(c.store.lines).toHaveLength(1);
    } finally {
      setLocale("es-ES");
    }
  });

  it.each([
    ["en-GB", "A dish's station has stopped taking orders."],
    ["es-ES", codeMessage("menu_period.ended", "es-ES")],
  ])(
    "says a dish's station has stopped taking orders in %s and keeps its basket",
    async (locale, message) => {
      try {
        const { el } = await mountApp({
          recordSale: vi.fn().mockRejectedValue({ code: "menu_period.ended", status: 409 }),
        });
        const c = await toCounter(el);
        setLocale(locale);
        c.store.addProduct(c.products[0]!, "1");
        emit(c, "confirm-payment", { method: "cash", amount: "5" });
        await flush(el);
        expect(banner(el)!.textContent!.trim()).toBe(message);
        expect(c.store.lines).toHaveLength(1);
      } finally {
        setLocale("es-ES");
      }
    },
  );

  it.each([
    [
      "en-GB",
      "Payment not recorded: this invoice could not be emailed. Any charge made on the card terminal still stands.",
    ],
    [
      "es-ES",
      "Pago no registrado: esta factura no se pudo enviar por correo. Si ya se hizo un cobro en el datáfono, no se ha anulado.",
    ],
  ])(
    "explains in %s that the sale was refused because the invoice cannot be emailed",
    async (locale, message) => {
      try {
        const { el } = await mountApp({
          recordSale: vi
            .fn()
            .mockRejectedValue({ code: "invoice_delivery.email_unavailable", status: 409 }),
        });
        const c = await toCounter(el);
        setLocale(locale);
        c.store.addProduct(c.products[0]!, "1");
        emit(c, "confirm-payment", { method: "cash", amount: "5" });
        await flush(el);
        expect(banner(el)!.textContent!.trim()).toBe(message);
        expect(c.store.lines).toHaveLength(1);
      } finally {
        setLocale("es-ES");
      }
    },
  );

  it("says the department needs a tax-agency description when the server refuses the sale for it", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({
        code: "department.operation_description_required",
        departmentId: "143d2fc1-2e8b-4a1f-8ca6-12cd8a1fd63c",
        status: 409,
      }),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    const text = banner(el)!.textContent!;
    expect(text).toContain(codeMessage("department.operation_description_required"));
    expect(text).not.toContain(t("sale.error"));
    expect(c.store.lines).toHaveLength(1);
  });
});

describe("till-app counter: what Pay sends", () => {
  type Pane = HTMLElement & { updateComplete: Promise<unknown> };
  const cashTill = {
    ...till,
    fullInvoices: true,
    capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[],
  };
  const pane = (el: TillApp) => deepFind(el, "till-tender-pay") as Pane;
  const guests = (el: TillApp) =>
    pane(el).shadowRoot!.querySelector<Pane & { value: string }>('[name="guests"]');

  async function payCash(el: TillApp): Promise<void> {
    emit(el.shadowRoot!.querySelector("till-counter-screen")!, "confirm-payment", {
      method: "cash",
      amount: "5",
    });
    await flush(el);
  }

  async function counterWithCoffee(reader = false) {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(
        reader
          ? {
              ...cashTill,
              cardProvider: "stripe_terminal",
              capabilities: [...cashTill.capabilities, "integrated-card-payment"],
            }
          : cashTill,
      ),
      collectOrder: vi.fn().mockResolvedValue(saleResult),
    });
    const c = await toCounter(el);
    c.store.addProduct({ ...c.products[0]!, unitPrice: "0.00" }, "1");
    await flush(el);
    return { el, c };
  }

  it.each([false, true])(
    "saves a collection name before completing a free order (reader %s)",
    async (reader) => {
      const { el, c } = await counterWithCoffee(reader);
      api.askSaleDeadEnds = vi.fn().mockResolvedValue({
        sends: true,
        needsPreparation: true,
        numbered: false,
        stations: [],
        deadEnds: [],
      });
      const park = vi.fn().mockResolvedValue({ id: c.store.id, orderNumber: 1 });
      api.parkOrder = park;
      pane(el)
        .shadowRoot!.querySelector<HTMLElement>(reader ? ".pay-card" : ".pay")!
        .click();
      await flush(el);
      const sheet = el.shadowRoot!.querySelector("till-late-send-dialog")?.shadowRoot;
      expect(sheet?.querySelector("wt-input")).toBeTruthy();
      emit(sheet!.querySelector("wt-input")!, "wt-change", { value: "Sam" });
      await flush(el);
      sheet!.querySelector<HTMLElement>("[data-confirm]")!.click();
      if (!reader) {
        await vi.waitFor(() =>
          expect(pane(el).shadowRoot!.querySelector(".confirm")).not.toBeNull(),
        );
        pane(el).shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      }
      await flush(el);
      const payment = reader ? api.pay : api.recordSale;
      expect(park).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: c.store.id, label: "Sam" }),
      );
      expect(payment).toHaveBeenCalledOnce();
      expect(park.mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(payment).mock.invocationCallOrder[0]!,
      );
    },
  );

  it("a zero-total completion draws no guests field and sends no guests beside a bare tender", async () => {
    const { el, c } = await counterWithCoffee();
    expect(guests(el)).toBeNull();

    pane(el).shadowRoot!.querySelector<HTMLElement>(".pay")!.click();
    await vi.waitFor(() => expect(pane(el).shadowRoot!.querySelector(".confirm")).not.toBeNull());
    pane(el).shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
    await flush(el);

    const call = vi.mocked(api.recordSale).mock.calls[0]!;
    expect(call[1]).toStrictEqual({ method: "cash", amount: "0" });
    expect(call[2]).toBe(c.store.id);
    expect(call.slice(10)).toStrictEqual([undefined, undefined]);
  });

  it("identifies a zero-total Counter completion as having no table editor", async () => {
    const { el } = await counterWithCoffee();
    await payCash(el);
    expect(vi.mocked(api.recordSale).mock.calls[0]!.slice(10)).toStrictEqual([
      undefined,
      undefined,
    ]);
    expect(vi.mocked(api.recordSale).mock.calls[0]![7]).toBeNull();
  });

  it("identifies a counter collection as having no table editor", async () => {
    const { el, c } = await counterWithCoffee();
    emit(c, "collect-order", { method: "cash", amount: "5" });
    await flush(el);
    expect(vi.mocked(api.collectOrder).mock.calls[0]).toHaveLength(5);
    expect(vi.mocked(api.collectOrder).mock.calls[0]![3]).toBeNull();
  });

  it("collecting a placed counter order sends a bare tender", async () => {
    const { el, c } = await counterWithCoffee();

    emit(c, "collect-order", { method: "cash", amount: "5" });
    await flush(el);

    expect(vi.mocked(api.collectOrder).mock.calls).toStrictEqual([
      [c.store.id, { method: "cash", amount: "5" }, undefined, null, null],
    ]);
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
  });

  it("a zero-total completion with a full invoice chosen pays with a receipt", async () => {
    const { el, c } = await counterWithCoffee();
    emit(c, "choose-invoice");
    await flush(el);
    const invoice = {
      invoiceType: "F1" as const,
      recipient: {
        taxId: "12345678Z",
        legalName: "Ana Smith",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES" as const,
      },
    };
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", invoice);
    await flush(el);

    await payCash(el);

    expect(api.recordSale).toHaveBeenCalledWith(
      expect.any(Array),
      { method: "cash", amount: "5" },
      c.store.id,
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
  });

  describe("reopening the counter's Full invoice before payment", () => {
    const invoice = {
      invoiceType: "F1" as const,
      recipient: {
        taxId: "12345678Z",
        legalName: "Ana Smith",
        address: "2 Rue du Port, Bâtiment B, Paris",
        countryCode: "FR",
      },
    };
    const form = (el: TillApp) => invoiceScreen(el)!;
    const control = (el: TillApp, name: string) =>
      form(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[name=${name}]`)!;
    async function type(el: TillApp, name: string, value: string) {
      const input = control(el, name);
      await input.updateComplete;
      await userEvent.fill(page.elementLocator(input.shadowRoot!.querySelector("input")!), value);
      await form(el).updateComplete;
    }

    /** A walk-up holding one coffee at its price, whose Pay saves it as order 7 before the choice. */
    async function counterWithPricedCoffee() {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue(cashTill),
        parkOrder: vi.fn(async (request: { id: string }) => ({ id: request.id, orderNumber: 7 })),
        retrieveWorkingOrder: vi.fn(async (orderId: string) => ({
          zoneId: null,
          id: orderId,
          orderNumber: 7,
          revision: 0,
          label: null,
          expectedEdit: null,
          kitchenNote: {
            scope: { workingOrderId: orderId },
            note: null,
            revision: 0,
            ownerRevision: 0,
          },
          discounts: [],
          lines: [
            {
              workingOrderLineId: "dish-1",
              menuItemId: "menu-item-cafe-0",
              quantity: "1.000",
              product: coffee,
            },
          ],
        })),
        getTabLines: vi.fn().mockResolvedValue({
          revision: 0,
          lines: [
            {
              id: "dish-1",
              lineNo: 1,
              stationId: null,
              changesAfterSending: null,
              movable: true,
              name: "Coffee",
              productId: "cafe",
              parentProductId: null,
              quantity: "1.000",
              unitPrecision: 0,
              unitPriceGross: "1.50",
              servedAt: null,
              courseId: null,
              sentAt: null,
              firedAt: null,
              state: null,
              groupId: null,
              note: null,
              listId: null,
              menuItemId: "menu-item-cafe-0",
            },
          ],
        }),
        setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 1 }),
      });
      const c = await toCounter(el);
      c.store.addProduct(c.products[0]!, "1");
      await flush(el);
      return { el, c };
    }

    async function tapPay(el: TillApp): Promise<void> {
      const tender = pane(el);
      await tender.updateComplete;
      await userEvent.click(tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!);
      await vi.waitFor(() => expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce());
    }

    async function chosenAndReopened() {
      const opened = await counterWithPricedCoffee();
      emit(opened.c, "choose-invoice");
      await flush(opened.el);
      await form(opened.el).updateComplete;
      emit(control(opened.el, "countryCode"), "wt-change", { value: "FR" });
      await type(opened.el, "taxId", "12345678Z");
      await type(opened.el, "legalName", "Ana Smith");
      await type(opened.el, "address", "2 Rue du Port, Bâtiment B");
      await type(opened.el, "locality", "Paris");
      form(opened.el).shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
      await flush(opened.el);
      expect(form(opened.el)).toBeNull();
      emit(opened.c, "choose-invoice");
      await flush(opened.el);
      await form(opened.el).updateComplete;
      return opened;
    }

    it("shows the recipient already chosen for the basket, as it was typed", async () => {
      const { el } = await chosenAndReopened();
      expect(
        Object.fromEntries(
          ["identifierType", "taxId", "legalName", "address", "postalCode", "locality"]
            .concat(["province", "countryCode"])
            .map((name) => [name, control(el, name).value]),
        ),
      ).toEqual({
        identifierType: "tax-number",
        taxId: "12345678Z",
        legalName: "Ana Smith",
        address: "2 Rue du Port, Bâtiment B",
        postalCode: "",
        locality: "Paris",
        province: "",
        countryCode: "FR",
      });
    });

    it("saves the choice with the edit made in the reopened window when Pay is tapped", async () => {
      const { el, c } = await chosenAndReopened();
      await type(el, "legalName", "Ana Smith Jones");
      form(el).shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
      await flush(el);
      expect(form(el)).toBeNull();

      await tapPay(el);

      expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
        [
          c.store.id,
          expect.objectContaining({
            invoiceType: "F1",
            recipient: { ...invoice.recipient, legalName: "Ana Smith Jones" },
          }),
        ],
      ]);
      expect(api.recordSale).not.toHaveBeenCalled();
    });

    it("saves the choice with the original recipient after leaving the reopened screen by Back", async () => {
      const { el, c } = await chosenAndReopened();
      invoiceBack(form(el)).click();
      await vi.waitFor(() => expect(form(el)).toBeNull());

      await tapPay(el);

      expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
        [c.store.id, expect.objectContaining(invoice)],
      ]);
      expect(api.recordSale).not.toHaveBeenCalled();
    });
  });
});

describe("till-app integrated card collection", () => {
  it("identifies a counter reader payment as having no table editor", async () => {
    const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "simulator",
        capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
      }),
      pay,
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    await el.updateComplete;
    emit(c, "collect-card", { readerId: "reader-2" });
    await flush(el);
    expect(pay.mock.calls[0]![0]).toHaveProperty("expectedEdit", null);
  });

  it("sends the reader the operator picked", async () => {
    const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "simulator",
        capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
      }),
      pay,
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    await el.updateComplete;

    emit(c, "collect-card", { readerId: "reader-2" });
    await flush(el);

    expect(pay).toHaveBeenCalledWith(expect.objectContaining({ readerId: "reader-2" }));
  });
});

describe("till-app retrieving a held order", () => {
  it("resolves a line's selling id to the FIRST live offer carrying it", async () => {
    const menu = zoneOffers(
      {
        menus: [defaultMenu],
        products: [
          { ...coffee, id: "first", name: "First", unitPrice: "1.00", menuItemId: "mi-dup" },
          { ...coffee, id: "second", name: "Second", unitPrice: "2.00", menuItemId: "mi-dup" },
        ],
      },
      "zone-counter",
    );
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(menu)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-1",
        orderNumber: 5,
        label: null,
        discounts: [],
        lines: [{ menuItemId: "mi-dup", quantity: "1.000" }],
      }),
    });
    const c = await toCounter(el);

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    expect(c.store.lines.map((line) => line.product.name)).toEqual(["First"]);
  });

  it("keeps a line that names no product or selling id from its stored snapshot", async () => {
    const snapshot: TillProduct = { ...coffee, id: "retired", name: "Retired", unitPrice: "4.00" };
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-1",
        orderNumber: 5,
        label: null,
        discounts: [],
        lines: [{ quantity: "1.000", product: snapshot }],
      }),
    });
    const c = await toCounter(el);

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    expect(c.store.lines).toHaveLength(1);
    expect(c.store.lines[0]!.product).toMatchObject({ id: "retired", name: "Retired" });
    expect(c.store.lines[0]!.quantity).toBe("1");
    expect(banner(el)).toBeNull();
  });
});

describe("till-app sends the way the counter order sells (A1522)", () => {
  const cashTill = { ...till, capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[] };
  const offersSelling = (dining: ZoneOffers["context"]["dining"]): ZoneOffers => {
    const body = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter");
    return { ...body, context: { ...body.context, dining } };
  };

  async function payCash(el: TillApp): Promise<void> {
    emit(el.shadowRoot!.querySelector("till-counter-screen")!, "confirm-payment", {
      method: "cash",
      amount: "5",
    });
    await flush(el);
  }

  it.each([
    [{ policy: "takeaway", startsAs: "takeaway" }, "takeaway"],
    [{ policy: "till_choice", startsAs: "takeaway" }, "takeaway"],
    [{ policy: "eat_in", startsAs: "eat_in" }, "eat_in"],
    [null, "eat_in"],
  ] as const)("a new draft in a zone selling %j is sold %s", async (dining, sold) => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(cashTill),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(offersSelling(dining)),
    });
    const c = await toCounter(el);
    expect(c.store.dining).toBe(sold);
    c.store.addProduct(c.products[0]!, "1");
    await flush(el);

    await payCash(el);

    expect(vi.mocked(api.recordSale).mock.calls[0]![8]).toBe(sold);
  });

  const takeawayZone = () =>
    vi.fn().mockResolvedValue(offersSelling({ policy: "takeaway", startsAs: "takeaway" }));

  it.each([undefined, "Sam"])(
    "a declined card keeps dining open for the check on the saved order (%s)",
    async (label) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "simulator",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        }),
        listDefaultZoneOffers: vi
          .fn()
          .mockResolvedValue(offersSelling({ policy: "till_choice", startsAs: "eat_in" })),
        pay: vi.fn().mockResolvedValue({ outcome: "declined" }),
      });
      const c = await toCounter(el);
      c.store.addProduct(c.products[0]!, "1");
      c.store.label = label;
      const park = vi.fn().mockResolvedValue({ id: c.store.id, orderNumber: 1 });
      api.parkOrder = park;
      await el.updateComplete;
      emit(c, "collect-card", { readerId: "reader-2" });
      await flush(el);
      expect(park).toHaveBeenCalledTimes(label ? 1 : 0);
      expect(c.store.persisted).toBe(true);
      expect(c.diningChoice).toBe("open");
      expect(c.shadowRoot!.querySelector("wt-segmented-control[name='dining']")).toBeNull();
    },
  );

  it.each([
    [
      "a declined card in a takeaway-only department",
      "takeaway",
      "declined",
      "none",
      "dining.takeaway",
    ],
    [
      "a card timeout in a department that leaves the way to the till",
      "till_choice",
      "timeout",
      "locked",
      "dining.eat_in",
    ],
  ] as const)(
    "%s keeps the saved dining choice without a label or switch",
    async (_case, policy, outcome, choice, words) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "simulator",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        }),
        listDefaultZoneOffers: vi
          .fn()
          .mockResolvedValue(
            offersSelling({ policy, startsAs: policy === "takeaway" ? "takeaway" : "eat_in" }),
          ),
        pay: vi.fn().mockResolvedValue({ outcome }),
      });
      const c = await toCounter(el);
      c.store.addProduct(c.products[0]!, "1");
      await el.updateComplete;
      emit(c, "collect-card", { readerId: "reader-2" });
      await flush(el);
      expect(c.store.persisted).toBe(true);
      expect(c.diningChoice).toBe(choice);
      expect(c.shadowRoot!.querySelector("wt-segmented-control[name='dining']")).toBeNull();
      expect(c.store.dining).toBe(words === "dining.takeaway" ? "takeaway" : "eat_in");
      expect(c.shadowRoot!.querySelector("[data-dining-label]")).toBeNull();
    },
  );

  it("a card payment of a takeaway draft sends takeaway", async () => {
    const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "simulator",
        capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
      }),
      listDefaultZoneOffers: takeawayZone(),
      pay,
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    await el.updateComplete;
    emit(c, "collect-card", { readerId: "reader-2" });
    await flush(el);
    expect(pay.mock.calls[0]![0].dining).toBe("takeaway");
  });

  it.each([
    ["park-order", { label: "Later" }],
    ["place-order", undefined],
    ["counter-bill-pay", {}],
  ] as const)("%s parks a takeaway draft as takeaway", async (event, detail) => {
    const parkOrder = vi.fn().mockResolvedValue({ id: "wo-new", orderNumber: 1 });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(cashTill),
      listDefaultZoneOffers: takeawayZone(),
      parkOrder,
      placeOrder: vi.fn().mockResolvedValue({ id: "wo-new", status: "placed" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    await flush(el);
    emit(c, event, detail);
    await flush(el);
    expect(parkOrder.mock.calls[0]![0].dining).toBe("takeaway");
  });

  it("paying an edited retrieved takeaway order sends takeaway and its revision", async () => {
    const recordSale = vi.fn().mockResolvedValue(saleResult);
    const { el } = await mountApp({
      updateWorkingOrder: vi.fn(),
      getTill: vi.fn().mockResolvedValue(cashTill),
      recordSale,
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-1",
        orderNumber: 5,
        label: null,
        revision: 2,
        expectedEdit: null,
        invoiceType: "F2",
        dining: "takeaway",
        diningChoice: "none",
        discounts: [],
        lines: [{ menuItemId: coffee.menuItemId, quantity: "1.000" }],
      }),
    });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    c.store.addProduct(c.products[0]!, "1");
    await flush(el);

    await payCash(el);

    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
    expect(recordSale.mock.calls[0]!.slice(8)).toEqual([
      "takeaway",
      null,
      undefined,
      { revision: 2, label: undefined },
    ]);
  });

  it("a retrieved takeaway order in a department since set to eat in holds and sends takeaway", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(cashTill),
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(offersSelling({ policy: "eat_in", startsAs: "eat_in" })),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-1",
        orderNumber: 5,
        label: null,
        revision: 2,
        expectedEdit: null,
        invoiceType: "F2",
        dining: "takeaway",
        diningChoice: "none",
        discounts: [],
        lines: [{ menuItemId: coffee.menuItemId, quantity: "1.000" }],
      }),
    });
    const c = await toCounter(el);

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(c.store.dining).toBe("takeaway");

    await payCash(el);

    const call = vi.mocked(api.recordSale).mock.calls[0]!;
    expect(call[2]).toBe("wo-1");
    expect(call[8]).toBe("takeaway");
  });
  it.each(["open", "locked"] as const)(
    "hands the counter screen a retrieved order's %s switch, and none once the basket is a new draft",
    async (choice) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue(cashTill),
        listDefaultZoneOffers: vi
          .fn()
          .mockResolvedValue(offersSelling({ policy: "till_choice", startsAs: "eat_in" })),
        retrieveWorkingOrder: vi.fn().mockResolvedValue({
          zoneId: null,
          kitchenNote: {
            scope: { workingOrderId: "wo-1" },
            note: null,
            revision: 0,
            ownerRevision: 0,
          },
          id: "wo-1",
          orderNumber: 5,
          label: null,
          revision: 2,
          expectedEdit: null,
          invoiceType: "F2",
          dining: "takeaway",
          diningChoice: choice,
          discounts: [],
          lines: [{ menuItemId: coffee.menuItemId, quantity: "1.000" }],
        }),
      });
      const c = await toCounter(el);
      expect(c.diningChoice).toBeNull();

      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      expect(c.diningChoice).toBe(choice);

      c.store.clear();
      await flush(el);
      expect(c.diningChoice).toBeNull();
    },
  );
});

describe("till-app shell navigation", () => {
  it("ignores a selection outside the fixed primary screens", async () => {
    const { el } = await mountApp();
    await toCounter(el);
    const path = location.pathname;

    emit(shell(el)!, "screen-select", { screen: "reports" });
    await flush(el);

    expect(shell(el)!.activeScreen).toBe("counter");
    expect(counter(el)).not.toBeNull();
    expect(location.pathname).toBe(path);
  });

  it("renders fixed Counter without any authored tabs", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
    });
    await toCounter(el);

    expect(shell(el)).not.toBeNull();
    expect(counter(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-card-grid")).toBeNull();
  });

  it("opens Schedule and Expo as overlays over the fixed primary screen", async () => {
    const { el } = await mountApp({
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
        kitchenScreens: [kitchenScreen("pass")],
      }),
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
    });
    await toCounter(el);

    emit(shell(el)!, "show-schedule");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-schedule-screen")).not.toBeNull();
    expect(location.pathname).toContain("schedule");

    emit(shell(el)!, "show-expo");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-pass-screen")).not.toBeNull();
  });

  it("hands the shell's language chooser the till's list of interface languages", async () => {
    const { el } = await mountApp();
    await toCounter(el);

    await expect(shell(el)!.loadLocales!()).resolves.toEqual([
      { code: "es-ES", label: "Spanish" },
      { code: "en-GB", label: "English" },
    ]);
    expect(api.getLocales).toHaveBeenCalledOnce();
  });

  it("probes the servers again when the lock screen asks to check again", async () => {
    const router = new ServerRouter({
      origin: "https://box.deli.test",
      fetchImpl: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) as typeof fetch,
      storage: { getItem: () => null, setItem: () => undefined },
    });
    const probeNow = vi.spyOn(router, "probeNow").mockResolvedValue(undefined);
    const { el } = await mountApp({}, { router });
    await flush(el);

    emit(lock(el)!, "check-again");

    expect(probeNow).toHaveBeenCalledOnce();
  });
});

/** The bottom edges of the till and the screen it shows, and the box of that screen's language button. */
function edgesOf(el: TillApp, screen: Element) {
  const chooser = screen.shadowRoot!.querySelector(
    screen.matches("till-lock-screen") ? "wt-row-actions" : "wt-language-chooser",
  )!;
  return {
    app: el.getBoundingClientRect().bottom,
    screen: screen.getBoundingClientRect().bottom,
    chooser: chooser.getBoundingClientRect(),
  };
}

/** The language button is drawn, and lies vertically inside the page: neither above its top nor below its bottom. */
function expectChooserOnPage(chooser: DOMRect, pageBox: DOMRect): void {
  expect(chooser.height).toBeGreaterThan(0);
  expect(chooser.top).toBeGreaterThanOrEqual(pageBox.top);
  expect(chooser.bottom).toBeLessThanOrEqual(pageBox.bottom);
}

// The container stands in for the page: `index.html` gives the till one screen's height, less its own
// padding, so the till must fill that box and no more.
describe("till-app fits the page it is given", () => {
  const PAGE_HEIGHT = 500;
  /** A counter whose products fill far more than the page, as a real menu does, so the shell must
   * shrink below its content rather than to it. */
  const fullMenu = zoneOffers(
    {
      menus: [defaultMenu],
      products: Array.from({ length: 40 }, (_, i) => ({
        ...coffee,
        id: `cafe-${i}`,
        name: `Coffee ${i}`,
      })),
    },
    "zone-counter",
  );

  it("keeps the tab shell's More and Language choices on the page while a refusal banner shows", async () => {
    const { el, host } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(fullMenu)),
      listDefaultZoneOffers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    host.style.height = `${PAGE_HEIGHT}px`;
    const c = await toCounter(el);
    expect(c.counterFloor).toBe(false);
    expect(banner(el)).not.toBeNull();
    const pageBox = host.getBoundingClientRect();
    const pageBottom = pageBox.bottom;
    const more =
      shell(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        '[data-test="more-menu"]',
      )!;
    await more.updateComplete;
    expectChooserOnPage(more.shadowRoot!.querySelector("button")!.getBoundingClientRect(), pageBox);
    await openTillMore(shell(el)!, "you");
    await page.getByRole("button", { name: new RegExp(`^${t("shell.language")}`) }).click();
    const chooser = page.getByRole("button", {
      name: new RegExp(`^${t("shell.language")} `),
      expanded: false,
    });
    await expect.element(chooser).toBeVisible();
    expect(el.getBoundingClientRect().bottom).toBe(pageBottom);
    expect(shell(el)!.getBoundingClientRect().bottom).toBe(pageBottom);
    expectChooserOnPage(chooser.element().getBoundingClientRect(), pageBox);
  });

  it("keeps the whole page within the screen, its padding included, while a refusal banner shows", async () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    await page.viewport(1024, 768);
    const style = document.createElement("style");
    style.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)![1]!;
    document.head.append(style);
    applyTokens(document.documentElement);
    const app = document.createElement("div");
    app.id = "app";
    document.body.append(app);
    try {
      api = stubApi({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "simulator",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        }),
        pay: vi.fn().mockRejectedValue({ code: "device.forbidden_action", status: 403 }),
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(fullMenu)),
        listDefaultZoneOffers: vi.fn().mockResolvedValue(fullMenu),
      });
      const el = Object.assign(document.createElement("till-app"), { api });
      app.append(el);
      const c = await toCounter(el);
      c.store.addProduct(c.products[0]!, "1");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      expect(banner(el)).not.toBeNull();
      expect(document.documentElement.scrollHeight).toBe(window.innerHeight);
    } finally {
      app.remove();
      style.remove();
      document.documentElement.removeAttribute("data-wt-theme-root");
      await page.viewport(width, height);
    }
  });

  it("keeps the lock screen's menu button on the page", async () => {
    const { el, host } = await mountApp();
    host.style.height = `${PAGE_HEIGHT}px`;
    await flush(el);

    const pageBox = host.getBoundingClientRect();
    const pageBottom = pageBox.bottom;
    const edges = edgesOf(el, lock(el)!);
    expect(edges.app).toBe(pageBottom);
    expect(edges.screen).toBe(pageBottom);
    expectChooserOnPage(edges.chooser, pageBox);
  });

  it("keeps the lock screen's menu button on the unscrolled screen while its staff list runs past the bottom", async () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const style = document.createElement("style");
    style.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)![1]!;
    document.head.append(style);
    applyTokens(document.documentElement);
    const app = document.createElement("div");
    app.id = "app";
    document.body.append(app);
    try {
      api = stubApi({
        listStaff: vi.fn().mockResolvedValue(
          Array.from({ length: 40 }, (_, i) => ({
            personId: `p${i}`,
            displayName: `Waiter ${i}`,
          })),
        ),
      });
      const el = Object.assign(document.createElement("till-app"), { api });
      app.append(el);
      await flush(el);

      for (const [viewWidth, viewHeight] of [
        [390, 844],
        [1024, 768],
      ] as const) {
        await page.viewport(viewWidth, viewHeight);
        const staff = await vi.waitFor(() => {
          const buttons = lock(el)!.shadowRoot!.querySelectorAll(".operator-button");
          expect(buttons).toHaveLength(40);
          return buttons;
        });
        expect(window.innerHeight).toBe(viewHeight);

        expect(staff[staff.length - 1]!.getBoundingClientRect().bottom).toBeGreaterThan(
          window.innerHeight,
        );
        expect(window.scrollY).toBe(0);
        const { chooser } = edgesOf(el, lock(el)!);
        expectChooserOnPage(chooser, new DOMRect(0, 0, window.innerWidth, window.innerHeight));
        expect(chooser.left).toBeGreaterThanOrEqual(0);
        expect(chooser.right).toBeLessThanOrEqual(window.innerWidth);
      }
    } finally {
      app.remove();
      style.remove();
      document.documentElement.removeAttribute("data-wt-theme-root");
      await page.viewport(width, height);
    }
  });

  it("keeps the join screen's language button on the page", async () => {
    const { el, host } = await mountApp({
      getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    });
    host.style.height = `${PAGE_HEIGHT}px`;
    await flush(el);

    const join = el.shadowRoot!.querySelector("till-enrol-screen")!;
    const pageBox = host.getBoundingClientRect();
    const pageBottom = pageBox.bottom;
    const edges = edgesOf(el, join);
    expect(edges.app).toBe(pageBottom);
    expect(edges.screen).toBe(pageBottom);
    expectChooserOnPage(edges.chooser, pageBox);
  });

  it("shows the venue display name from startup when a fresh till pairs", async () => {
    const { el } = await mountApp({
      getTill: async () => ({ ...till, venueDisplayName: "Garden Bar" }),
      getDeviceIdentity: vi
        .fn()
        .mockRejectedValueOnce({ code: "device.unauthorized" })
        .mockResolvedValue({
          deviceId: "paired-till",
          name: "Patio",
          formFactor: "pos",
          kitchenScreens: [],
        }),
      join: async () => ({ joinId: "paired-till", verificationNumber: "47" }),
      joinStatus: async () => ({ status: "approved" }),
    });
    await flush(el);
    const screen = el.shadowRoot!.querySelector("till-enrol-screen")!;
    const field = screen.shadowRoot!.querySelector("wt-input")!;
    await userEvent.fill(field.shadowRoot!.querySelector("input")!, "Patio");
    await screen.updateComplete;
    vi.useFakeTimers();
    try {
      screen.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(screen.shadowRoot!.querySelector("#paired-venue")?.textContent).toContain(
        "Garden Bar",
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("till-app battery report", () => {
  let battery: EventTarget & { level: number; charging: boolean };
  beforeEach(() => {
    battery = Object.assign(new EventTarget(), { level: 0.82, charging: false });
    Object.defineProperty(navigator, "getBattery", {
      configurable: true,
      value: () => Promise.resolve(battery),
    });
  });
  afterEach(() => {
    delete (navigator as { getBattery?: unknown }).getBattery;
  });

  it("reports the battery once booted as a paired device, and again when it changes", async () => {
    const reportBattery = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountApp({ reportBattery });
    await flush(el);
    expect(reportBattery).toHaveBeenCalledWith(
      { level: 82, charging: false },
      { signal: expect.any(AbortSignal) },
    );

    battery.charging = true;
    battery.dispatchEvent(new Event("chargingchange"));
    expect(reportBattery).toHaveBeenLastCalledWith(
      { level: 82, charging: true },
      { signal: expect.any(AbortSignal) },
    );
    expect(reportBattery).toHaveBeenCalledTimes(2);
  });

  it("cancels the report in flight when the app is removed from the page", async () => {
    const reportBattery = vi.fn(() => new Promise<void>(() => undefined));
    const { el, host } = await mountApp({ reportBattery });
    await flush(el);
    const [, options] = reportBattery.mock.calls[0] as unknown as [
      unknown,
      { signal: AbortSignal },
    ];
    expect(options.signal.aborted).toBe(false);

    host.removeChild(el);
    expect(options.signal.aborted).toBe(true);
  });

  it("reports nothing from a browser that is not a paired device", async () => {
    const reportBattery = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountApp({
      reportBattery,
      getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    });
    await flush(el);
    expect(reportBattery).not.toHaveBeenCalled();
  });

  it("stops reporting when the app is removed from the page", async () => {
    const reportBattery = vi.fn().mockResolvedValue(undefined);
    const { el, host } = await mountApp({ reportBattery });
    await flush(el);
    reportBattery.mockClear();

    host.removeChild(el);
    battery.dispatchEvent(new Event("levelchange"));
    expect(reportBattery).not.toHaveBeenCalled();
  });

  it("does not start reporting when the device identity arrives after removal", async () => {
    const reportBattery = vi.fn().mockResolvedValue(undefined);
    let resolveIdentity!: (identity: unknown) => void;
    const { el, host } = await mountApp({
      reportBattery,
      getDeviceIdentity: vi.fn(() => new Promise((resolve) => (resolveIdentity = resolve))),
    });
    await flush(el);

    host.removeChild(el);
    resolveIdentity({ deviceId: "till-dev", name: "Till 1", formFactor: "pos" });
    await flush(el);
    battery.dispatchEvent(new Event("levelchange"));
    expect(reportBattery).not.toHaveBeenCalled();
  });

  it("stops the previous report when a re-boot finds the device no longer paired", async () => {
    const reportBattery = vi.fn().mockResolvedValue(undefined);
    const getDeviceIdentity = vi
      .fn()
      .mockResolvedValueOnce({
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
      })
      .mockRejectedValue({ code: "device.unauthorized" });
    const { el } = await mountApp({ reportBattery, getDeviceIdentity });
    await flush(el);
    reportBattery.mockClear();

    emit(lock(el)!, "device-unauthorized");
    await flush(el);
    expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
    battery.dispatchEvent(new Event("levelchange"));
    expect(reportBattery).not.toHaveBeenCalled();
  });

  it("does not start reporting when a boot's identity arrives after a later boot found the device unpaired", async () => {
    const reportBattery = vi.fn().mockResolvedValue(undefined);
    let resolveFirstIdentity!: (identity: unknown) => void;
    const getDeviceIdentity = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirstIdentity = resolve)))
      .mockRejectedValue({ code: "device.unauthorized" });
    const { el } = await mountApp({ reportBattery, getDeviceIdentity });
    await flush(el);

    emit(lock(el)!, "device-unauthorized");
    await flush(el);
    expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
    resolveFirstIdentity({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
    });
    await flush(el);
    battery.dispatchEvent(new Event("levelchange"));
    await flush(el);
    expect(reportBattery).not.toHaveBeenCalled();
  });

  it("keeps the later boot's report running when an earlier boot's identity arrives late", async () => {
    const reportBattery = vi.fn().mockResolvedValue(undefined);
    const identity = { deviceId: "till-dev", name: "Till 1", formFactor: "pos" };
    let resolveFirstIdentity!: (identity: unknown) => void;
    const getDeviceIdentity = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirstIdentity = resolve)))
      .mockResolvedValue(identity);
    const { el } = await mountApp({ reportBattery, getDeviceIdentity });
    await flush(el);

    emit(lock(el)!, "device-unauthorized");
    await flush(el);
    expect(reportBattery).toHaveBeenCalledTimes(1);
    resolveFirstIdentity(identity);
    await flush(el);
    reportBattery.mockClear();

    battery.level = 0.81;
    battery.dispatchEvent(new Event("levelchange"));
    expect(reportBattery.mock.calls).toEqual([
      [{ level: 81, charging: false }, { signal: expect.any(AbortSignal) }],
    ]);
  });
});

describe("till-app logout while a request is waiting for the server", () => {
  it("does not start a sale after sign-out overtakes its first await", async () => {
    const recordSale = vi.fn();
    const { el } = await mountApp({ recordSale });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    emit(shell(el)!, "logout");
    await flush(el);

    expect(recordSale).not.toHaveBeenCalled();
  });

  it("does not place an order after its park answers for a signed-out operator", async () => {
    let answerPark!: () => void;
    const placeOrder = vi.fn();
    const { el } = await mountApp({
      parkOrder: vi.fn(() => new Promise<void>((resolve) => (answerPark = resolve))),
      placeOrder,
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "place-order");
    await flush(el);
    expect(api.parkOrder).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    answerPark();
    await flush(el);

    expect(placeOrder).not.toHaveBeenCalled();
  });

  it("does not start the waiting-list read when a hand-over's answer outlives sign-out", async () => {
    let answerHandOver!: () => void;
    const { el } = await mountApp({
      markCollected: vi.fn(() => new Promise<void>((resolve) => (answerHandOver = resolve))),
    });
    const c = await toCounter(el);
    emit(c, "hand-over-order", { id: "wo-1" });
    await flush(el);
    expect(api.markCollected).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    answerHandOver();
    await flush(el);

    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
  });

  it("does not load a retrieved order into the next operator's basket", async () => {
    let answer!: (order: {
      id: string;
      orderNumber: number;
      label: null;
      discounts: [];
      lines: [];
      kitchenNote: import("./api/order-types.js").KitchenNoteSnapshot;
      zoneId: null;
    }) => void;
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn(() => new Promise((resolve) => (answer = resolve))),
    });
    const c = await toCounter(el);
    const basketId = c.store.id;
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    answer({
      zoneId: null,
      kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 0 },
      id: "wo-1",
      orderNumber: 1,
      label: null,
      discounts: [],
      lines: [],
    });
    await flush(el);

    expect(c.store.id).toBe(basketId);
  });

  it("does not reload held orders for a cash payment refused after sign-out", async () => {
    let refuse!: (reason: unknown) => void;
    const { el } = await mountApp({
      recordSale: vi.fn(() => new Promise((_, reject) => (refuse = reject))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(api.recordSale).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    refuse({ code: "bill.payments_received" });
    await flush(el);

    expect(api.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
  });

  it("does not start later list reads when a cash sale's held-list read outlives sign-out", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    let answerHeld!: (rows: []) => void;
    vi.mocked(api.listWorkingOrders).mockImplementationOnce(
      () => new Promise((resolve) => (answerHeld = resolve)),
    );
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(answerHeld).toBeTypeOf("function");

    emit(shell(el)!, "logout");
    await flush(el);
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    answerHeld([]);
    await flush(el);

    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
  });

  it("does not read waiting orders when a card capture's held-orders read outlives sign-out", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn().mockResolvedValue({
        ...zoneOffers(
          { menus: [defaultMenu], products: [coffee] },
          "zone-counter",
          "ticket_then_pay",
        ),
        zones: [zone("zone-counter", "ticket_then_pay")],
      }),
    });
    const c = await toCounter(el);
    let answerHeld!: (rows: []) => void;
    vi.mocked(api.listWorkingOrders).mockImplementationOnce(
      () => new Promise((resolve) => (answerHeld = resolve)),
    );
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "collect-card", {});
    await flush(el);
    expect(answerHeld).toBeTypeOf("function");

    emit(shell(el)!, "logout");
    await flush(el);
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    answerHeld([]);
    await flush(el);

    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
  });

  it("does not reload stations for a zone choice answered after sign-out", async () => {
    const menu = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter");
    menu.zones = [zone("zone-counter", "prepay"), zone("zone-deli", "prepay")];
    let answer!: (menu: ZoneOffers) => void;
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(menu)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
      listZoneOffers: vi.fn(() => new Promise<ZoneOffers>((resolve) => (answer = resolve))),
    });
    const c = await toCounter(el);
    emit(c, "counter-zone-selected", { zoneId: "zone-deli" });
    await flush(el);
    expect(api.listZoneOffers).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    const stationReads = vi.mocked(api.listStations).mock.calls.length;
    answer(zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-deli"));
    await flush(el);

    expect(api.listStations).toHaveBeenCalledTimes(stationReads);
  });

  it("does not reload held orders for a retrieve refused after sign-out", async () => {
    let refuse!: (reason: unknown) => void;
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn(() => new Promise((_, reject) => (refuse = reject))),
    });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    refuse({ code: "working_order.not_found" });
    await flush(el);

    expect(api.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
  });

  it("does not reload held orders for a discard answered after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      abandonWorkingOrder: vi.fn(() => new Promise<void>((resolve) => (answer = resolve))),
    });
    const c = await toCounter(el);
    emit(c, "discard-order", { id: "wo-1" });
    await flush(el);
    expect(api.abandonWorkingOrder).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    answer();
    await flush(el);

    expect(api.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
  });

  it("does not replace a discard refusal after its held-list read outlives sign-out", async () => {
    const { el } = await mountApp({
      abandonWorkingOrder: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const c = await toCounter(el);
    let answerHeld!: (rows: []) => void;
    vi.mocked(api.listWorkingOrders).mockImplementationOnce(
      () => new Promise((resolve) => (answerHeld = resolve)),
    );
    emit(c, "discard-order", { id: "wo-1" });
    await flush(el);
    expect(answerHeld).toBeTypeOf("function");

    emit(shell(el)!, "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    const before = banner(el)?.textContent;
    answerHeld([]);
    await flush(el);

    expect(banner(el)?.textContent).toBe(before);
  });

  it("does not reload the waiting list for a found bill payment answered after sign-out", async () => {
    let answer!: (result: ReturnType<typeof receivedCash>) => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[],
      }),
      ...cashCollection("5.00"),
      takeBillPayment: vi.fn(
        () => new Promise<ReturnType<typeof receivedCash>>((resolve) => (answer = resolve)),
      ),
    });
    await toCounter(el);
    const found = billRow({
      workingOrderId: "wo-debt",
      orderStatus: "placed",
      state: "unpaid",
      paid: "0.00",
      total: "5.00",
      stillOwed: "5.00",
      collectionStatus: "waiting_for_payment",
    });
    vi.mocked(api.getFindBill).mockResolvedValue({ ...found, edit: null } as never);
    emit(shell(el)!, "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: found });
    await flush(el);
    await collectFindBillCashExact(el.shadowRoot!.querySelector("till-find-bill-dialog")!);
    await flush(el);
    expect(api.takeBillPayment).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await discardUnsavedLeave(el);
    expect(lock(el)).not.toBeNull();
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    answer(receivedCash("5.00"));
    await flush(el);

    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
  });

  it("does not reload counter lists for a card capture answered after sign-out", async () => {
    let answer!: (result: { outcome: "captured"; ticket: TillSaleResult }) => void;
    const { el } = await mountApp({
      pay: vi.fn(() => new Promise((resolve) => (answer = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "collect-card", {});
    await flush(el);
    expect(api.pay).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    answer({ outcome: "captured", ticket: saleResult });
    await flush(el);

    expect(api.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
  });

  it("does not show a card refusal to the next operator", async () => {
    let refuse!: (reason: unknown) => void;
    const { el } = await mountApp({
      listZoneOffers: vi
        .fn()
        .mockResolvedValue(
          zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter"),
        ),
      pay: vi.fn(() => new Promise((_, reject) => (refuse = reject))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "collect-card", {});
    await flush(el);
    expect(api.pay).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    refuse({ code: "sale.refused" });
    await flush(el);

    expect(banner(el)).toBeNull();
  });

  it("does not retry a cash sale after its version refresh outlives sign-out", async () => {
    const menu = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter");
    let answerOffers!: (offers: ZoneOffers) => void;
    const recordSale = vi
      .fn()
      .mockRejectedValueOnce({ code: "menu.version_changed" })
      .mockResolvedValue(saleResult);
    const { el } = await mountApp({
      recordSale,
      listZoneOffers: vi.fn(() => new Promise((resolve) => (answerOffers = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(answerOffers).toBeTypeOf("function");

    emit(shell(el)!, "logout");
    await flush(el);
    answerOffers(menu);
    await flush(el);

    expect(recordSale).toHaveBeenCalledOnce();
  });

  it("does not retry a card sale after its version refresh outlives sign-out", async () => {
    const menu = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter");
    let answerOffers!: (offers: ZoneOffers) => void;
    const pay = vi
      .fn()
      .mockRejectedValueOnce({ code: "menu.version_changed" })
      .mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const { el } = await mountApp({
      pay,
      listZoneOffers: vi.fn(() => new Promise((resolve) => (answerOffers = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "collect-card", {});
    await flush(el);
    expect(answerOffers).toBeTypeOf("function");

    emit(shell(el)!, "logout");
    await flush(el);
    answerOffers(menu);
    await flush(el);

    expect(pay).toHaveBeenCalledOnce();
  });

  it("does not retry a place after its version refresh outlives sign-out", async () => {
    const menu = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter");
    let answerOffers!: (offers: ZoneOffers) => void;
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "menu.version_changed" })
      .mockResolvedValue(undefined);
    const { el } = await mountApp({
      placeOrder,
      parkOrder: vi.fn().mockResolvedValue(undefined),
      listZoneOffers: vi.fn(() => new Promise((resolve) => (answerOffers = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "place-order");
    await flush(el);
    expect(answerOffers).toBeTypeOf("function");

    emit(shell(el)!, "logout");
    await flush(el);
    answerOffers(menu);
    await flush(el);

    expect(placeOrder).toHaveBeenCalledOnce();
  });

  it("does not retry a park after its version refresh outlives sign-out", async () => {
    const menu = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter");
    let answerOffers!: (offers: ZoneOffers) => void;
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "menu.version_changed" })
      .mockResolvedValue(undefined);
    const { el } = await mountApp({
      parkOrder,
      listZoneOffers: vi.fn(() => new Promise((resolve) => (answerOffers = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "park-order", { label: "Later" });
    await flush(el);
    expect(answerOffers).toBeTypeOf("function");

    emit(shell(el)!, "logout");
    await flush(el);
    answerOffers(menu);
    await flush(el);

    expect(parkOrder).toHaveBeenCalledOnce();
  });

  it("rechecks a new takeaway park's dead ends with its way of selling, as the park sends it", async () => {
    const askSaleDeadEnds = vi.fn().mockResolvedValue({ sends: false, deadEnds: [], stations: [] });
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue(undefined);
    const { el } = await mountApp({ parkOrder, askSaleDeadEnds });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    c.store.setDining("takeaway");
    emit(c, "park-order", { label: "Later" });
    await vi.waitFor(() => expect(parkOrder).toHaveBeenCalledTimes(2));

    expect(askSaleDeadEnds).toHaveBeenCalledWith(
      expect.objectContaining({ step: "place", dining: "takeaway" }),
    );
    expect(parkOrder).toHaveBeenCalledWith(expect.objectContaining({ dining: "takeaway" }));
  });

  it("does not retry a park after its dead-end recheck outlives sign-out", async () => {
    let answerDeadEnds!: (result: { sends: false; deadEnds: [] }) => void;
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue({ id: "wo-1", orderNumber: 5 });
    const { el } = await mountApp({
      placeOrder: vi.fn(),
      parkOrder,
      askSaleDeadEnds: vi.fn(() => new Promise((resolve) => (answerDeadEnds = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "park-order", { label: "Later" });
    await flush(el);
    expect(answerDeadEnds).toBeTypeOf("function");

    expect(parkOrder).toHaveBeenCalledOnce();
    emit(shell(el)!, "logout");
    await flush(el);
    expect(parkOrder).toHaveBeenCalledTimes(2);
    expect(parkOrder.mock.calls[0]![0]).toMatchObject({ label: "Later" });
    expect(parkOrder.mock.calls[1]![0].label).toBeUndefined();
    answerDeadEnds({ sends: false, deadEnds: [] });
    await flush(el);

    expect(parkOrder).toHaveBeenCalledTimes(2);
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(api.pay).not.toHaveBeenCalled();
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it("an edit that settles a counter bill opens documents without taking another payment", async () => {
    const { el } = await mountApp({
      updateWorkingOrder: vi.fn(),
      recordSale: vi.fn().mockResolvedValue(saleResult),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    c.store.markPersisted();
    c.store.setLineQuantity(0, "2");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
  });

  it("recovers a held save's invoice after its reply was lost and the retry is refused", async () => {
    const { el } = await mountApp({
      updateWorkingOrder: vi
        .fn()
        .mockRejectedValue({ code: "working_order.not_open", status: 409 }),
      getBillBalance: vi.fn().mockResolvedValue({
        status: "settled",
        outstanding: "0.00",
        received: "3.00",
        total: "3.00",
        reserved: "0.00",
        tips: "0.00",
        payments: [],
      }),
      getFiledTicket: vi.fn().mockResolvedValue(saleResult),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    c.store.markPersisted();
    c.store.setLineQuantity(0, "2");
    const billId = c.store.id;
    emit(c, "park-order", { label: "Later" });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull(),
    );
    expect(api.getFiledTicket).toHaveBeenCalledWith(billId);
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(
      el.shadowRoot!.querySelector("till-settlement-document-dialog")!.result.invoiceNumber,
    ).toBe("F-0001");
  });

  it("a retrieved order's save refused because a discount on it no longer applies asks Check the discount", async () => {
    const updateWorkingOrder = vi.fn(async (id: string) => {
      throw {
        code: "adjustment.no_longer_applies",
        status: 409,
        workingOrderId: id,
        discounts: [
          {
            discountId: "d-50",
            why: "set_menu_gone",
            on: { kind: "set_menu", targetName: "Set lunch" },
            action: "discount_percent",
            percentBp: 5000,
            amount: null,
          },
        ],
      };
    });
    const parkOrder = vi.fn();
    let sold = "";
    const retrieveWorkingOrder = vi.fn(async (id: string) => ({
      zoneId: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      id,
      orderNumber: 5,
      label: null,
      revision: 1,
      expectedEdit: null,
      invoiceType: "F2",
      dining: "takeaway",
      diningChoice: "none",
      discounts: [],
      lines: [{ menuItemId: sold, quantity: "2.000" }],
    }));
    const { el } = await mountApp({
      updateWorkingOrder,
      parkOrder,
      retrieveWorkingOrder,
      getTabLines: vi.fn().mockResolvedValue({ revision: 1, lines: [] }),
    });
    const c = await toCounter(el);
    sold = c.products[0]!.menuItemId!;
    c.store.addProduct(c.products[0]!, "1");
    c.store.markPersisted();
    c.store.setLineQuantity(0, "2");
    const sheet = () => el.shadowRoot!.querySelector("till-discounts-check-dialog");

    emit(c, "park-order", { label: "Later" });
    await vi.waitFor(() => expect(updateWorkingOrder).toHaveBeenCalled());
    await vi.waitFor(() => expect(sheet()).not.toBeNull());
    await sheet()!.updateComplete;

    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    expect(sheet()!.shadowRoot!.querySelector("[data-check-sentence]")!.textContent).toContain(
      "Set lunch ya no se aplica: ese menú ya no está en la cuenta.",
    );
    expect(banner(el), "the sheet alone says what went wrong").toBeNull();
    expect(parkOrder).not.toHaveBeenCalled();
  });

  it.each(["en-GB", "es-ES"])(
    "a retrieved order's save refused for too many portions at once says so when parked or paid (%s)",
    async (locale) => {
      const refusal = { code: "tab.portions_too_many", status: 400, limit: 99 };
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, locale }),
        updateWorkingOrder: vi.fn().mockRejectedValue(refusal),
        recordSale: vi.fn().mockRejectedValue(refusal),
      });
      const c = await toCounter(el);
      c.store.addProduct(c.products[0]!, "1");
      c.store.markPersisted();
      c.store.setLineQuantity(0, "100");
      const shown = () => {
        expect(banner(el)!.getAttribute("role")).toBe("alert");
        return banner(el)!.textContent!.trim();
      };

      emit(c, "park-order", { label: "Later" });
      await flush(el);
      expect(shown()).toBe(codeMessage("tab.portions_too_many", locale));

      emit(c, "confirm-payment", { method: "cash", amount: "500" });
      await flush(el);
      expect(shown()).toBe(codeMessage("tab.portions_too_many", locale));
    },
  );

  it.each(
    (["en-GB", "es-ES"] as const).flatMap((locale) =>
      (
        [
          ["paid in cash", "recordSale", "confirm-payment", { method: "cash", amount: "500" }],
          ["paid by card", "pay", "collect-card", {}],
          ["parked", "parkOrder", "park-order", { label: "Later" }],
        ] as const
      ).map(([how, call, event, detail]) => ({ locale, how, call, event, detail })),
    ),
  )(
    "A1208 a walk-up refused for more than 99 of one dish says so when $how ($locale)",
    async ({ locale, call, event, detail }) => {
      const refused = vi
        .fn()
        .mockRejectedValue({ code: "tab.portions_too_many", status: 400, limit: 99 });
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          locale,
          cardProvider: "stripe_terminal",
          capabilities: ["print-receipt", "integrated-card-payment"],
        }),
        [call]: refused,
      });
      const c = await toCounter(el);
      c.store.addProduct(c.products[0]!, "100");

      emit(c, event, detail);
      await flush(el);

      expect(refused).toHaveBeenCalledOnce();
      expect(banner(el)!.getAttribute("role")).toBe("alert");
      expect(banner(el)!.textContent!.trim()).toBe(codeMessage("tab.portions_too_many", locale));
      expect(c.store.lines.map((line) => line.quantity)).toEqual(["100"]);
    },
  );

  it("does not retry a cash sale after its save-refusal recheck outlives sign-out", async () => {
    let answerDeadEnds!: (result: { sends: false; deadEnds: [] }) => void;
    const recordSale = vi.fn().mockRejectedValue({ code: "station.no_replacement" });
    const { el } = await mountApp({
      placeOrder: vi.fn(),
      updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 2 }),
      recordSale,
      askSaleDeadEnds: vi.fn(() => new Promise((resolve) => (answerDeadEnds = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    const id = c.store.id;
    c.store.markPersisted();
    c.store.setLineQuantity(0, "2");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(answerDeadEnds).toBeTypeOf("function");

    emit(shell(el)!, "logout");
    await flush(el);
    expect(api.updateWorkingOrder).toHaveBeenCalledExactlyOnceWith(
      id,
      expect.objectContaining({ lines: [expect.objectContaining({ quantity: "2" })] }),
    );
    answerDeadEnds({ sends: false, deadEnds: [] });
    await flush(el);

    expect(recordSale).toHaveBeenCalledOnce();
    expect(api.updateWorkingOrder).toHaveBeenCalledOnce();
    expect(api.pay).not.toHaveBeenCalled();
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it("does not retry a card sale after its save-refusal recheck outlives sign-out", async () => {
    let answerDeadEnds!: (result: { sends: false; deadEnds: [] }) => void;
    const pay = vi.fn().mockRejectedValue({ code: "station.no_replacement" });
    const { el } = await mountApp({
      placeOrder: vi.fn(),
      updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 2 }),
      pay,
      askSaleDeadEnds: vi.fn(() => new Promise((resolve) => (answerDeadEnds = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    const id = c.store.id;
    c.store.markPersisted();
    c.store.setLineQuantity(0, "2");
    emit(c, "collect-card", {});
    await flush(el);
    expect(answerDeadEnds).toBeTypeOf("function");

    emit(shell(el)!, "logout");
    await flush(el);
    expect(api.updateWorkingOrder).toHaveBeenCalledExactlyOnceWith(
      id,
      expect.objectContaining({ lines: [expect.objectContaining({ quantity: "2" })] }),
    );
    answerDeadEnds({ sends: false, deadEnds: [] });
    await flush(el);

    expect(pay).toHaveBeenCalledOnce();
    expect(api.updateWorkingOrder).toHaveBeenCalledOnce();
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it("does not show a place refusal to the next operator", async () => {
    let refuse!: (reason: unknown) => void;
    const { el } = await mountApp({
      listZoneOffers: vi
        .fn()
        .mockResolvedValue(
          zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter"),
        ),
      parkOrder: vi.fn().mockResolvedValue(undefined),
      placeOrder: vi.fn(() => new Promise((_, reject) => (refuse = reject))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "place-order");
    await flush(el);
    expect(api.placeOrder).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    refuse({ code: "sale.refused" });
    await flush(el);

    expect(banner(el)).toBeNull();
  });

  it("does not reload waiting orders for a collect answered after sign-out", async () => {
    let answer!: (result: TillSaleResult) => void;
    const { el } = await mountApp({
      collectOrder: vi.fn(() => new Promise<TillSaleResult>((resolve) => (answer = resolve))),
    });
    const c = await toCounter(el);
    emit(c, "collect-order", { method: "cash", amount: "5" });
    await flush(el);
    expect(api.collectOrder).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    answer(saleResult);
    await flush(el);

    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
  });

  it("reopens and pays a sent pay-first order from the counter list", async () => {
    let answer!: () => void;
    const waiting = vi.fn().mockResolvedValue([]);
    const { el } = await mountApp({
      listCounterWaiting: waiting,
      retrievePlacedOrder: vi.fn(counterOrderAfterCard),
      listZoneOffers: vi.fn(async () =>
        zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter"),
      ),
      collectOrder: vi.fn().mockResolvedValue(saleResult),
      parkOrder: vi.fn().mockResolvedValue({ serviceMode: "prepay" }),
      placeOrder: vi.fn(() => new Promise<void>((resolve) => (answer = resolve))),
    });
    const c = await toCounter(el);
    const id = c.store.id;
    c.store.addProduct(c.products[0]!, "2");
    emit(c, "place-order");
    await flush(el);
    expect(api.parkOrder).toHaveBeenCalledOnce();
    expect(api.placeOrder).toHaveBeenCalledOnce();
    const foot = c.shadowRoot!.querySelector("till-tender-pay")!.shadowRoot!;
    expect(
      foot.querySelector('[data-foot="send"]')!.shadowRoot!.querySelector("wt-spinner"),
    ).toBeVisible();
    waiting.mockResolvedValue([
      {
        id,
        zoneId: "zone-counter",
        orderNumber: 5,
        label: "Pat",
        total: "3.00",
        openedAt: parkedAtCounter.openedAt,
        movableDishes: [],
        items: [],
        status: "placed",
        serviceMode: "prepay",
        collectedAt: null,
        counts: { ...parkedAtCounter.counts, waiting: 2 },
      },
    ]);
    answer();
    await flush(el);
    await page.getByRole("button", { name: /Pat/ }).click({ timeout: 2000 });
    await flush(el);
    expect(c.orderFlow).toBe("ticket_then_pay");
    expect(c.stage).toBe("collect");
    emit(c, "collect-order", { method: "cash", amount: "3" });
    await flush(el);
    expect(api.collectOrder).toHaveBeenCalledWith(
      id,
      { method: "cash", amount: "3" },
      undefined,
      null,
      null,
    );
    expect(ticket(el)?.result).toBe(saleResult);
  });

  it("does not reload the waiting list for a place answered after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      parkOrder: vi.fn().mockResolvedValue(undefined),
      placeOrder: vi.fn(() => new Promise<void>((resolve) => (answer = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "place-order");
    await flush(el);
    expect(api.placeOrder).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    answer();
    await flush(el);

    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
  });

  it("does not reload held orders for a park answered after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      parkOrder: vi.fn(() => new Promise<void>((resolve) => (answer = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "park-order", { label: "Later" });
    await flush(el);
    expect(api.parkOrder).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    answer();
    await flush(el);

    expect(api.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
  });

  it("stays on the lock screen when a cash sale's answer arrives after the operator logged out", async () => {
    let answerSale!: (result: TillSaleResult) => void;
    const { el } = await mountApp({
      recordSale: vi.fn(() => new Promise<TillSaleResult>((resolve) => (answerSale = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(api.recordSale).toHaveBeenCalledOnce();

    emit(shell(el)!, "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;

    answerSale(saleResult);
    await flush(el);

    expect(lock(el)).not.toBeNull();
    expect(shell(el)).toBeNull();
    expect(privateState<string>(el, "operatorName")).toBe("");
    expect(api.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
  });

  it("does not retain the earlier operator's sale result after the next operator signs in", async () => {
    let answerSale!: (result: TillSaleResult) => void;
    const { el } = await mountApp({
      recordSale: vi.fn(() => new Promise<TillSaleResult>((resolve) => (answerSale = resolve))),
    });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    emit(shell(el)!, "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    expect(privateState<TillSaleResult | undefined>(el, "result")).toBeUndefined();
    answerSale(saleResult);
    await flush(el);

    expect(privateState<TillSaleResult | undefined>(el, "result")).toBeUndefined();
  });
});

describe("department transfers across operator lifetimes", () => {
  usePressClock();
  const transferToast = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
      "[data-transfer-confirmation][open]",
    );
  function dismissToast(el: TillApp) {
    pastEarlyPress(400);
    transferToast(el)!.shadowRoot!.querySelector<HTMLButtonElement>(".close")!.click();
  }
  const request = {
    id: "request-1",
    tabId: "tab-1",
    sourceDepartmentId: "deli",
    destinationDepartmentId: "restaurant",
    senderId: "sender",
    resolvedBy: null,
    destinationZoneId: null,
    status: "pending" as const,
    reason: null,
    createdAt: "2026-10-07T09:00:00.000Z",
    resolvedAt: null,
    revision: 0,
  };
  function transfers() {
    const signals: AbortSignal[] = [];
    let change: (() => void) | undefined;
    let types: readonly string[] = [];
    let incoming = [request];
    const calls = {
      listIncomingDepartmentTransfers: vi.fn(async () => ({
        receiving: true,
        count: incoming.length,
        requests: incoming,
      })),
      listDepartmentSentTransfers: vi.fn(async () => ({
        requests: [{ ...request, id: "sent-1", status: "declined", reason: "Closing" }],
      })),
      readLiveEvents: vi.fn(
        (
          interests: readonly string[],
          onEvent: (name: string, data: string) => void,
          { signal }: { signal: AbortSignal },
        ) => {
          types = interests;
          signals.push(signal);
          change = () => onEvent("change", '[{"type":"department_transfer_requests"}]');
          return new Promise<void>((resolve) =>
            signal.addEventListener("abort", () => resolve(), { once: true }),
          );
        },
      ),
    };
    return {
      calls,
      signals,
      types: () => types,
      refresh() {
        change?.();
      },
      empty() {
        incoming = [];
        change?.();
      },
    };
  }
  async function signIn(el: TillApp, permissions = ["payment.take"], displayName = "Ana") {
    emit(lock(el)!, "logged-in", { personId: "p1", displayName, permissions });
    await vi.waitFor(() => expect(shell(el)).not.toBeNull());
    await flush(el);
  }
  const pendingCount = (el: TillApp) =>
    shell(el)?.shadowRoot?.querySelector<HTMLElement>(
      "[data-test=department-transfers-status]:not(:empty)",
    );

  const transferPanel = (el: TillApp) =>
    el.shadowRoot?.querySelector<HTMLElement>("till-department-transfers");
  const transferRoot = (el: TillApp) => transferPanel(el)?.shadowRoot;
  const currentDetail = {
    request,
    tab: {
      id: "tab-1",
      revision: 9,
      status: "placed",
      label: "Lunch",
      orderNumber: 12,
      deliveryTableId: null,
    },
    lines: [
      {
        id: "line-1",
        name: "Soup",
        variantName: null,
        quantity: "0.500",
        unitPriceGross: "2.80",
        note: "No salt",
        parentLineId: null,
      },
    ],
    outstandingWork: [
      {
        id: "work-1",
        lineId: "line-1",
        stationId: "kitchen",
        stationName: "Hot kitchen",
        state: "queued",
        note: "No salt",
        firedAt: null,
        courseId: null,
        requestedAt: null,
      },
    ],
  };
  const transferAction = (c: TillCounterScreen) =>
    counterTicketMenu(c).querySelector<HTMLButtonElement>('[data-action="transfers"]');

  async function openBillTransfers(c: TillCounterScreen) {
    const menu = counterTicketMenu(c);
    await menu.updateComplete;
    await userEvent.click(menu.shadowRoot!.querySelector('button[part="trigger"]')!);
    expect(transferAction(c)).toBeVisible();
    await userEvent.click(transferAction(c)!);
  }

  async function askRestaurant(el: TillApp) {
    const row = () =>
      transferRoot(el)?.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
        "wt-step-sheet [data-ask=restaurant]",
      );
    await vi.waitFor(() => expect(row()).toBeVisible());
    await new Promise((resolve) => setTimeout(resolve, 410));
    await userEvent.click(row()!.shadowRoot!.querySelector("button")!);
  }

  async function openTransfers(el: TillApp) {
    const menu = await openTillMore(shell(el)!);
    const button = menu.querySelector<HTMLElement>("[data-open-transfers]");
    expect(button).not.toBeNull();
    await userEvent.click(button!.shadowRoot?.querySelector("button") ?? button!);
    await vi.waitFor(() => expect(transferRoot(el)?.querySelector("wt-step-sheet")).not.toBeNull());
  }

  const namedCounterTab = (billName: string) =>
    vi.fn().mockResolvedValue({
      id: "counter-tab",
      orderNumber: 12,
      revision: 7,
      label: "Former table",
      billName,
      expectedEdit: null,
      zoneId: null,
      serviceMode: "prepay",
      invoiceType: "F2",
      dining: "eat_in",
      diningChoice: "none",
      discounts: [],
      lines: [],
      kitchenNote: {
        scope: { workingOrderId: "counter-tab" },
        note: null,
        revision: 0,
        ownerRevision: 7,
      },
    });
  async function openNamedCounter(el: TillApp) {
    const c = counter(el)!;
    emit(c, "retrieve-order", { id: "counter-tab" });
    await vi.waitFor(() => expect(c.store.id).toBe("counter-tab"));
    return c;
  }

  it("keeps a transfer above kitchen Undo and lets the last card scroll clear over the Counter", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(390, 844);
    const queuedAt = new Date().toISOString();
    const queue = Array.from({ length: 7 }, (_, i) => ({
      orderId: String(i),
      orderNumber: i + 1,
      label: String(i),
      dining: "eat_in",
      kitchenNote: null,
      queuedAt,
      status: "settled",
      bumpMode: "line",
      thresholds: { warmAfterMinutes: 5, overdueAfterMinutes: 10, forgottenAfterMinutes: 15 },
      items: [
        {
          id: String(i),
          workingOrderLineId: String(i),
          state: "queued",
          name: "Coffee",
          quantity: "2.000",
          course: null,
          allergy: null,
          firedAt: queuedAt,
          phase: "waiting",
          requestedAt: queuedAt,
          readyAt: null,
          passControlled: false,
          queuedAt,
        },
      ],
    }));
    const station = {
      id: "st-1",
      name: "Kitchen",
      open: true,
      isDefault: true,
      active: true,
      byHand: null,
      sendsTo: null,
      why: "default",
    };
    const { el } = await mountApp({
      getDepartmentTransfer: async () => currentDetail,
      ...transfers().calls,
      listIncomingDepartmentTransfers: async () => ({
        receiving: true,
        count: 1,
        requests: [
          {
            ...request,
            summary: {
              ...transferSummary,
              sourceDepartmentName: "Poolside terrace",
              tabLabel: "Marta and the wedding party",
            },
          },
        ],
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
        kitchenScreens: [
          {
            ...kitchenScreen("station"),
            stations: [{ id: "st-1", name: "Kitchen", available: true }],
          },
        ],
      }),
      listStations: vi.fn().mockResolvedValue([station]),
      getStationQueue: vi.fn().mockResolvedValue({ items: queue, notices: [], printersDown: [] }),
      moveStationCardItem: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce({ code: "storage.disk_full" }),
    });
    await signIn(el);
    expect(await counterTransferRows(el)).toHaveLength(1);
    emit(counter(el)!, "show-station");
    await flush(el);
    const board = el.shadowRoot!.querySelector("till-station-screen")!.shadowRoot!;
    const cards = () =>
      board.querySelector("till-station-queue")?.shadowRoot?.querySelectorAll("[data-card-step]");
    await expect.poll(() => cards()?.length).toBe(7);
    const notice = () => transferToast(el)!.getBoundingClientRect();
    const controls = shell(el)!.shadowRoot!.querySelector(".floor-controls")!;
    await expect.poll(() => controls.getBoundingClientRect().top - notice().bottom).toBe(8);
    emit(board.querySelector(".screen")!, "advance-dishes", {
      itemIds: ["0", "1"],
      stationId: "st-1",
      to: "preparing",
      card: "Table 1",
    });
    await flush(el);
    const undo = board.querySelector("[data-undo-bar]")!;
    const refusal = board.querySelector("[data-local-refusals]")!;
    await expect
      .poll(() => undo.getBoundingClientRect().bottom)
      .toBeLessThan(refusal.getBoundingClientRect().top);
    await expect.poll(() => undo.getBoundingClientRect().top - notice().bottom).toBe(8);
    const action = transferToast(el)!.querySelector("wt-button")!.getBoundingClientRect();
    expect(
      el
        .shadowRoot!.elementFromPoint(action.x + 10, action.y + 10)
        ?.closest("[data-transfer-confirmation]"),
    ).toBe(transferToast(el));
    const last = [...cards()!].at(-1)!.closest("article")!;
    expect(last.getBoundingClientRect().bottom).toBeGreaterThan(innerHeight);
    last.scrollIntoView({ block: "start", behavior: "instant" });
    expect(last.getBoundingClientRect().bottom).toBeLessThan(notice().top);
    emit(undo, "wt-close");
    await expect.poll(() => refusal.getBoundingClientRect().top - notice().bottom).toBe(8);
    pastEarlyPress(400);
    await userEvent.click(transferToast(el)!.querySelector("wt-button")!);
    await expect
      .poll(() => transferRoot(el)?.querySelector("[data-decline]")?.checkVisibility())
      .toBe(true);
  });

  it("dismisses a notice without removing its durable pending request or accepting it", async () => {
    const desk = transfers();
    const accept = vi.fn();
    const { el } = await mountApp({ ...desk.calls, acceptDepartmentTransfer: accept });
    desk.calls.listDepartmentSentTransfers.mockResolvedValueOnce({ requests: [] });
    await signIn(el);
    expect(transferToast(el)?.message ?? "").not.toContain("Closing");
    desk.refresh();
    counter(el)!.openBasket("basket");
    await vi.waitFor(() =>
      expect(transferToast(el)?.textContent).toContain(t("department_transfer.more_transfers_one")),
    );
    expect(transferToast(el)?.message).toContain(t("department_transfer.title"));
    dismissToast(el);
    await vi.waitFor(() => expect(transferToast(el)?.message).toContain("Closing"));
    expect(pendingCount(el)?.textContent).toContain("1");
    await openTransfers(el);
    expect(transferRoot(el)?.querySelectorAll("[data-incoming]").length).toBe(1);
    expect(accept).not.toHaveBeenCalled();
    emit(shell(el)!, "logout");
    await vi.waitFor(() => expect(transferPanel(el)).toBeNull());
    await signIn(el);
    counter(el)!.openBasket("basket");
    await vi.waitFor(() =>
      expect(transferToast(el)?.message).toContain(t("department_transfer.title")),
    );
  });

  it("More shows both directions without offering the open Counter order for transfer", async () => {
    const { el } = await mountApp({
      ...transfers().calls,
      retrieveWorkingOrder: namedCounterTab("Pablo's lunch"),
    });
    await signIn(el);
    const c = await openNamedCounter(el);
    expect(transferAction(c)).not.toBeNull();
    await openTransfers(el);
    const root = transferRoot(el)!;
    expect(root.querySelector("[data-incoming=request-1]")).not.toBeNull();
    expect(root.querySelector("[data-sent=sent-1]")).not.toBeNull();
    expect(root.textContent).not.toContain("Pablo's lunch");
    expect(root.querySelector("[data-ask]")).toBeNull();
  });

  it("keeps declined sender status and reason in history after dismissing its notification", async () => {
    const desk = transfers();
    const { el } = await mountApp(desk.calls);
    desk.calls.listDepartmentSentTransfers.mockResolvedValueOnce({ requests: [] });
    await signIn(el);
    expect(transferToast(el)?.message ?? "").not.toContain("Closing");
    desk.refresh();
    await vi.waitFor(() => expect(transferToast(el)?.message).toContain("Closing"));
    dismissToast(el);
    await openTransfers(el);
    expect(transferRoot(el)?.querySelector("[data-sent=sent-1]")?.textContent).toContain("Closing");
    expect(transferToast(el)?.message ?? "").not.toContain("Closing");
  });

  it("opening an incoming request reads current lines and outstanding kitchen work without accepting", async () => {
    const desk = transfers();
    const read = vi.fn().mockResolvedValue(currentDetail);
    const accept = vi.fn();
    const decline = vi.fn();
    const { el } = await mountApp({
      ...desk.calls,
      getDepartmentTransfer: read,
      acceptDepartmentTransfer: accept,
      declineDepartmentTransfer: decline,
    });
    await signIn(el);
    await openTransfers(el);
    transferRoot(el)!.querySelector<HTMLElement>("[data-incoming=request-1] [data-view]")!.click();
    await vi.waitFor(() =>
      expect(transferRoot(el)?.querySelector("[data-current-tab]")?.textContent).toContain("Lunch"),
    );
    expect(read).toHaveBeenCalledWith("request-1", { signal: expect.any(AbortSignal) });
    expect(transferRoot(el)?.querySelector("[data-current-lines]")?.textContent).toContain("Soup");
    expect(
      transferRoot(el)?.querySelector("[data-current-lines] li:has([data-station])")?.textContent,
    ).toContain("Soup");
    expect(
      transferRoot(el)?.querySelector("[data-current-lines] li:has([data-station])")?.textContent,
    ).toContain("No salt");
    expect(accept).not.toHaveBeenCalled();
    expect(decline).not.toHaveBeenCalled();
    desk.empty();
    await vi.waitFor(() =>
      expect(transferRoot(el)?.querySelector("[data-current-tab]")).toBeNull(),
    );
    expect(pendingCount(el)?.textContent).toContain("0");
  });

  async function openPhoneAcceptance() {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(390, 844);
    const listed = {
      ...request,
      summary: {
        orderNumber: 12,
        tabLabel: "Lunch",
        counter: true as const,
        sourceDepartmentName: "Deli",
        destinationDepartmentName: "Restaurant",
      },
      counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
    };
    const desk = transfers();
    let accepted = false;
    const menu = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "terrace", "table_tab");
    menu.zones = [
      {
        id: "terrace",
        name: "Terrace",
        departmentId: "restaurant",
        departmentName: "Restaurant",
        serviceMode: "table_tab",
      },
    ];
    const accept = vi.fn(async () => {
      accepted = true;
      return { ...request, status: "accepted" };
    });
    const { el } = await mountApp({
      ...desk.calls,
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(menu)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
      listIncomingDepartmentTransfers: vi.fn(async () => ({
        receiving: true,
        count: accepted ? 0 : 1,
        requests: accepted ? [] : [listed],
      })),
      getDepartmentTransfer: vi.fn().mockResolvedValue({ ...currentDetail, request: listed }),
      acceptDepartmentTransfer: accept,
    });
    await signIn(el);
    const status = () =>
      shell(el)?.shadowRoot?.querySelector('[data-test="department-transfers-status"]')
        ?.textContent;
    await vi.waitFor(() =>
      expect(status()).toBe(t("department_transfer.open").replace("{count}", "1")),
    );
    await openTransfers(el);
    transferRoot(el)!.querySelector<HTMLElement>("[data-view]")!.click();
    await vi.waitFor(() =>
      expect(transferRoot(el)?.querySelector("[data-current-tab]")).not.toBeNull(),
    );
    await vi.waitFor(() =>
      expect(
        transferRoot(el)?.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
          ?.disabled,
      ).toBe(false),
    );
    const field = transferRoot(el)!.querySelector<
      HTMLElement & { options: { value: string; label: string }[] }
    >("[name=destination]")!;
    expect(field.options).toContainEqual({
      value: "zone:terrace",
      label: t("department_transfer.zone_no_table").replace("{zone}", "Terrace"),
      group: "Terrace",
    });
    emit(field, "wt-change", { value: "zone:terrace" });
    await vi.waitFor(() =>
      expect(field.getAttribute("value") ?? (field as unknown as { value: string }).value).toBe(
        "zone:terrace",
      ),
    );
    return { el, accept, status };
  }

  it("keeps the Spanish table refusal above the phone buttons", async () => {
    const { el, accept } = await openPhoneAcceptance();
    const root = transferRoot(el)!;
    const code = "department_transfer.table_required";
    accept.mockRejectedValueOnce({ code, field: "tableId" });
    const save = root.querySelector("[data-save-transfer]")!;
    await userEvent.click(save.shadowRoot!.querySelector("button")!);
    const table = root.querySelector("[name=destination]")!;
    await expect.poll(() => table.shadowRoot!.textContent).toContain(codeMessage(code));
    const rect = (el: Element) => el.getBoundingClientRect();
    await expect.poll(() => rect(table).bottom <= rect(save.parentElement!).top).toBe(true);
  });

  it("accepts from the actual shell with a menu zone and reloads its durable pending count", async () => {
    const { el, accept, status } = await openPhoneAcceptance();
    transferRoot(el)!.querySelector<HTMLElement>("[data-save-transfer]")!.click();
    await vi.waitFor(() =>
      expect(accept).toHaveBeenCalledWith(
        "request-1",
        { revision: 9, zoneId: "terrace", tableId: null },
        { signal: expect.any(AbortSignal) },
      ),
    );
    await vi.waitFor(() =>
      expect(status()).toBe(t("department_transfer.open").replace("{count}", "0")),
    );
    expect(transferRoot(el)?.querySelector("[data-current-tab]")).toBeNull();
    const toast = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
      "[data-transfer-confirmation]",
    )!;
    expect(toast.open).toBe(true);
    expect(toast.message).toBe(
      fill(t("department_transfer.now_in"), {
        order:
          fill(t("find_page.order_number"), { number: "12" }).replaceAll(" ", "\u00a0") +
          " · Lunch",
        place: fill(t("department_transfer.zone_no_table"), { zone: "Terrace" }),
      }),
    );
    expect(transferPanel(el)).toHaveProperty("open", false);
  });

  const transferSummary = {
    orderNumber: 11,
    tabLabel: "Lunch",
    sourceDepartmentName: "Bar",
    destinationDepartmentName: "Restaurant",
  };
  it.each([false, true])(
    "shows the waiting department only with payment permission (%s)",
    async (allowed) => {
      const desk = transfers();
      let pending = !allowed;
      const row = {
        ...request,
        id: "sent-1",
        tabId: "counter-tab",
        createdAt: new Date().toISOString(),
        summary: transferSummary,
      };
      const { el } = await mountApp({
        ...desk.calls,
        listDepartmentTransferDestinations: async () => ({
          destinations: [{ id: "restaurant", name: "Restaurant" }],
        }),
        listDepartmentSentTransfers: async () => ({ requests: pending ? [row] : [] }),
        retrieveWorkingOrder: namedCounterTab("Lunch"),
      });
      await signIn(el, allowed ? ["payment.take"] : []);
      const c = await openNamedCounter(el);
      await flush(el);
      if (!allowed) expect(transferAction(c)).toBeNull();
      else {
        await openBillTransfers(c);
        await vi.waitFor(() => expect(transferRoot(el)?.querySelector("[data-ask]")).toBeVisible());
        pending = true;
        desk.refresh();
        await vi.waitFor(() =>
          expect(transferRoot(el)?.querySelector("[data-withdraw-transfer]")).toBeVisible(),
        );
        pending = false;
        desk.refresh();
        await vi.waitFor(() => expect(transferPanel(el)).toHaveProperty("open", false));
        pending = true;
        desk.refresh();
        await vi.waitFor(() =>
          expect(transferAction(c)?.querySelector("wt-menu-row")?.label).toContain("Restaurant"),
        );
        await openBillTransfers(c);
        transferRoot(el)!.querySelector<HTMLElement>("wt-button.heading-back")!.click();
        await flush(el);
        const title = t("department_transfer.waiting_for").replace("{department}", "Restaurant");
        expect(transferAction(c)?.querySelector("wt-menu-row")?.label).toBe(title);
        await openBillTransfers(c);
        await flush(el);
        const sheet = transferRoot(el)?.querySelector("wt-step-sheet");
        expect(sheet?.querySelector("h2")?.textContent).toBe(title);
        expect(sheet?.modal).toBe(false);
        const { start, end } = c.orderSheetInsets;
        expect(sheet?.style.getPropertyValue("--wt-row-actions-sheet-inline-inset")).toBe(
          `${start}px ${end}px`,
        );
        expect(sheet?.querySelector("[data-withdraw-transfer]")).toBeVisible();
        const back = sheet?.querySelector<HTMLElement>("wt-button.heading-back");
        expect(back).toBeVisible();
        const arrow = back!.querySelector("wt-icon")!.getBoundingClientRect();
        const undo = sheet!.querySelector('wt-icon[slot="leading"]')!.getBoundingClientRect();
        expect(Math.abs(arrow.left + arrow.width / 2 - undo.left - undo.width / 2)).toBeLessThan(3);
        back!.click();
        await flush(el);
        expect(transferRoot(el)?.querySelector("wt-step-sheet")).toBeNull();
      }
    },
  );

  it("transfers the displayed paid Counter bill and refreshes pickup after acceptance", async () => {
    const desk = transfers();
    const paid = {
      id: "paid-tab",
      label: "Ana's lunch",
      items: [],
      orderNumber: 11,
      zoneId: "zone-counter",
      status: "settled",
      collectedAt: null,
      total: "7.80",
      openedAt: request.createdAt,
      settledAt: request.createdAt,
      readyAt: null,
      counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
      canHandOver: false,
      serviceMode: null,
      movableDishes: [],
    };
    const waiting = vi.fn().mockResolvedValue([paid]);
    const sent = vi.fn().mockResolvedValue({ requests: [] });
    const row = {
      ...request,
      id: "sent-1",
      tabId: paid.id,
      summary: transferSummary,
      createdAt: new Date(Date.now() - 180_000).toISOString(),
    };
    let reply!: () => void;
    const saved = new Promise<void>((resolve) => (reply = resolve));
    const send = vi.fn(async () => {
      sent.mockResolvedValue({ requests: [row] });
      desk.refresh();
      await saved;
      return row;
    });
    const { el } = await mountApp({
      ...desk.calls,
      listCounterWaiting: waiting,
      getTabLines: vi.fn().mockResolvedValue({ settled: true, transferableFood: true, lines: [] }),
      listDepartmentSentTransfers: sent,
      listDepartmentTransferDestinations: vi
        .fn()
        .mockResolvedValue({ destinations: [{ id: "restaurant", name: "Restaurant" }] }),
      requestDepartmentTransfer: send,
    });
    await signIn(el);
    const previousLocale = currentLocale();
    onTestFinished(() => setLocale(previousLocale));
    setLocale("en-GB");
    await flush(el);
    const c = counter(el)!;
    await vi.waitFor(() => expect(c.counterWaiting).toHaveLength(1));
    emit(c, "open-paid-order", { id: paid.id });
    await flush(el);
    const action = () => c.shadowRoot!.querySelector<HTMLElement>('[data-action="transfers"]');
    await vi.waitFor(() => expect(action()).not.toBeNull());
    const menu = action()!.closest("wt-row-actions")!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await userEvent.click(action()!);
    await flush(el);
    expect(transferRoot(el)?.textContent).toContain(paid.label);
    await askRestaurant(el);
    await vi.waitFor(() =>
      expect(send).toHaveBeenCalledWith(paid.id, "restaurant", { signal: expect.any(AbortSignal) }),
    );
    await vi.waitFor(() =>
      expect(action()?.querySelector("wt-menu-row")?.label).toBe(
        t("department_transfer.unanswered").replace("{department}", "Restaurant"),
      ),
    );
    const confirmation = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
        "wt-toast[data-transfer-confirmation]",
      );
    expect(confirmation()?.message).toBe(t("department_transfer.title"));
    expect(
      transferRoot(el)?.querySelector<HTMLElementTagNameMap["wt-menu-row"]>("wt-menu-row[data-ask]")
        ?.busy,
    ).toBe(true);
    reply();
    await vi.waitFor(() => expect(confirmation()?.message).toContain("Request sent"));
    expect(confirmation()?.open).toBe(true);
    expect(confirmation()?.message).toBe("Request sent to Restaurant: No. 11 · Ana's lunch");
    expect(transferPanel(el)).toHaveProperty("open", false);
    waiting.mockResolvedValue([]);
    sent.mockResolvedValue({
      requests: [
        {
          ...row,
          status: "accepted",
          currentDepartmentId: "restaurant",
          resolvedAt: new Date().toISOString(),
          summary: { ...transferSummary, tableLabel: "Table 3" },
        },
      ],
    });
    desk.refresh();
    await vi.waitFor(() => expect(c.counterWaiting).toHaveLength(0));
    expect(transferRoot(el)?.querySelector("[data-ask]")).toBeNull();
    expect(confirmation()?.message.replaceAll("\u00a0", " ")).toBe(
      "Restaurant accepted No. 11 · Lunch: Table 3",
    );
  });

  it("requests the selected source tab from the actual shell and reloads its durable sender status", async () => {
    await pageAt(1280, 800);
    onTestFinished(resetPage);
    const desk = transfers();
    const row = { ...request, tabId: "selected-tab" };
    const read = vi.fn().mockResolvedValue({ requests: [] });
    const send = vi.fn(async () => {
      read.mockRejectedValue(new TypeError("Offline"));
      return row;
    });
    const { el } = await mountApp({
      ...desk.calls,
      listDepartmentSentTransfers: read,
      listDepartmentTransferDestinations: vi
        .fn()
        .mockResolvedValue({ destinations: [{ id: "restaurant", name: "Restaurant" }] }),
      requestDepartmentTransfer: send,
    });
    await signIn(el);
    const c = counter(el)!;
    c.store.loadFrom("selected-tab", [{ product: c.products[0]!, quantity: "1" }], "Lunch", 1);
    el.requestUpdate();
    await flush(el);
    expect(transferAction(c)?.querySelector("wt-menu-row")?.label).toBe(
      t("department_transfer.move"),
    );
    expect(transferAction(c)?.previousElementSibling?.getAttribute("data-action")).toBe("move");
    expect(transferAction(c)?.querySelector("wt-icon")?.getAttribute("name")).toBe("menu-open");
    await openBillTransfers(c);
    await flush(el);
    asPage(el.parentElement!, el);
    await askRestaurant(el);
    await vi.waitFor(() =>
      expect(send).toHaveBeenCalledWith("selected-tab", "restaurant", {
        signal: expect.any(AbortSignal),
      }),
    );
    await vi.waitFor(() => expect(transferPanel(el)).toHaveProperty("open", false));
    await vi.waitFor(() => {
      const toast = el
        .shadowRoot!.querySelector("[data-transfer-confirmation]")!
        .getBoundingClientRect();
      const dock = c.shadowRoot!.querySelector(".order-dock")!.getBoundingClientRect();
      expect(toast.height).toBeGreaterThan(0);
      expect(toast.bottom).toBeLessThanOrEqual(dock.top - 9);
      expect(toast.left).toBeGreaterThan(dock.left);
    });
    expect(transferAction(c)?.querySelector("wt-menu-row")?.label).toContain("Restaurant");
    await openBillTransfers(c);
    await vi.waitFor(() =>
      expect(transferRoot(el)?.querySelector("[data-withdraw-transfer]")).toBeVisible(),
    );
    expect(transferRoot(el)?.querySelector("h2")?.textContent).toContain("Restaurant");
    expect(transferRoot(el)?.querySelector("small")?.textContent).toContain(t("counter.floor_new"));
    transferRoot(el)!.querySelector<HTMLElement>("wt-button.heading-back")!.click();
    read.mockResolvedValue({ requests: [row] });
    desk.refresh();
    await flush(el);
    await openTransfers(el);
    await vi.waitFor(() =>
      expect(transferRoot(el)?.querySelector("[data-sent=request-1]")).not.toBeNull(),
    );
    expect(transferRoot(el)?.querySelector("[data-ask]")).toBeNull();
  });

  it.each(["table-order", "Counter"] as const)(
    "does not offer a party bill from %s while keeping incoming transfers available",
    async (source) => {
      const desk = transfers();
      const { el } = await mountApp(desk.calls);
      await signIn(el);
      await openTransfers(el);
      if (source === "table-order") {
        Object.assign(el, {
          activeTabId: "party-tab",
          drill: { kind: "table-order" },
          orderParty: {
            id: "party-1",
            revision: 1,
            guestCount: 2,
            state: "open",
            name: null,
            displayName: "Table 4",
            openingBillId: "party-tab",
            outstanding: "0.00",
            billCount: 1,
            tableIds: [],
            unsentDrafts: [],
            reminder: null,
            kitchenNote: {
              scope: { partyId: "party-1" },
              note: null,
              revision: 0,
              ownerRevision: 1,
            },
          } satisfies TableParty,
        });
      } else {
        const c = counter(el)!;
        c.store.loadFrom("party-tab", [{ product: c.products[0]!, quantity: "1" }], "Table 4", 1, {
          note: null,
          revision: 0,
          scopeKey: "party:party-1",
        });
      }
      el.requestUpdate();
      await flush(el);
      expect(
        el.shadowRoot!.querySelector(
          source === "table-order" ? "till-table-order-screen" : "till-counter-screen",
        ),
      ).not.toBeNull();
      if (source === "Counter") expect(transferAction(counter(el)!)).toBeNull();
      else
        expect(
          shell(el)!.shadowRoot!.querySelector('[data-floor-bar] [data-test="more-menu"]'),
        ).not.toBeNull();
      expect(transferRoot(el)?.querySelector("[data-ask]")).toBeNull();
      expect(
        transferRoot(el)?.querySelector("[data-incoming=request-1] [data-view]"),
      ).not.toBeNull();
    },
  );

  it("does not offer a request for a previously selected tab while another surface is showing", async () => {
    const desk = transfers();
    const { el } = await mountApp(desk.calls);
    await signIn(el);
    Object.assign(el, { activeTabId: "previous-tab" });
    el.requestUpdate();
    await flush(el);
    await openTransfers(el);
    expect(transferRoot(el)?.querySelector("[data-ask]")).toBeNull();
  });

  it("starts a fresh detail read after close and ignores the previous opening's late reply", async () => {
    const desk = transfers();
    let oldReply!: (value: typeof currentDetail) => void;
    const read = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            oldReply = resolve;
          }),
      )
      .mockResolvedValue({
        ...currentDetail,
        tab: { ...currentDetail.tab, label: "Latest lunch" },
      });
    const { el } = await mountApp({ ...desk.calls, getDepartmentTransfer: read });
    await signIn(el);
    await openTransfers(el);
    transferRoot(el)!.querySelector<HTMLElement>("[data-incoming=request-1] [data-view]")!.click();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    await transferRoot(el)!.querySelector("wt-step-sheet")!.requestClose("navigation");
    await vi.waitFor(() => expect(transferRoot(el)?.querySelector("[data-view]")).not.toBeNull());
    expect(read.mock.calls[0]![1].signal.aborted).toBe(true);
    await transferRoot(el)!.querySelector("wt-step-sheet")!.requestClose("navigation");
    await vi.waitFor(() => expect(transferRoot(el)?.querySelector("wt-step-sheet")).toBeNull());
    expect(read.mock.calls[0]![1].signal.aborted).toBe(true);
    await openTransfers(el);
    transferRoot(el)!.querySelector<HTMLElement>("[data-incoming=request-1] [data-view]")!.click();
    await vi.waitFor(() =>
      expect(transferRoot(el)?.querySelector("[data-current-tab]")?.textContent).toContain(
        "Latest lunch",
      ),
    );
    oldReply(currentDetail);
    await flush(el);
    expect(transferRoot(el)?.querySelector("[data-current-tab]")?.textContent).toContain(
      "Latest lunch",
    );
  });

  it("starts only after authorised sign-in and shows a live persistent pending count", async () => {
    const desk = transfers();
    const { el } = await mountApp(desk.calls);
    await flush(el);
    expect(desk.calls.listIncomingDepartmentTransfers).not.toHaveBeenCalled();
    await signIn(el);
    await vi.waitFor(() => expect(pendingCount(el)?.textContent).toContain("1"));
    expect(desk.calls.listDepartmentSentTransfers).toHaveBeenCalled();
    desk.empty();
    await vi.waitFor(() => expect(pendingCount(el)?.textContent).toContain("0"));
    expect(desk.types()).toContain("department_transfer_requests");
  });

  it("does not read or show transfer controls without the person's permission", async () => {
    const desk = transfers();
    const { el } = await mountApp(desk.calls);
    await signIn(el, []);
    expect(pendingCount(el)).toBeNull();
    expect(desk.calls.listDepartmentSentTransfers).not.toHaveBeenCalled();
    expect(desk.types()).not.toContain("department_transfer_requests");
  });

  it("removes transfer interests on logout and restores them on sign-in", async () => {
    const desk = transfers();
    const { el } = await mountApp(desk.calls);
    await signIn(el);
    emit(shell(el)!, "logout");
    expect(desk.signals[0]?.aborted).toBe(true);
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    await signIn(el);
    await vi.waitFor(() => expect(desk.types()).toContain("department_transfer_requests"));
    expect(desk.signals.at(-1)?.aborted).toBe(false);
  });

  it("aborts its stream when detached", async () => {
    const desk = transfers();
    const { el, host } = await mountApp(desk.calls);
    await signIn(el);
    host.remove();
    expect(desk.signals[0]?.aborted).toBe(true);
  });

  it("a failed transfer list read shows the shared failed-load panel and its Retry reads the list again", async () => {
    const desk = transfers();
    const { el } = await mountApp(desk.calls);
    await signIn(el);
    await openTransfers(el);
    await vi.waitFor(() =>
      expect(transferRoot(el)?.querySelector("[data-incoming=request-1]")).not.toBeNull(),
    );
    const panel = () =>
      transferRoot(el)?.querySelector<HTMLElement>(".first-read-notice[data-first-read-failed]");
    desk.calls.listIncomingDepartmentTransfers
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValueOnce({
        receiving: true,
        count: 1,
        requests: [{ ...request, id: "request-2" }],
      });
    desk.refresh();
    await vi.waitFor(() =>
      expect(panel()?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        t("department_transfer.read_failed"),
      ),
    );
    const reads = desk.calls.listIncomingDepartmentTransfers.mock.calls.length;
    panel()!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() =>
      expect(transferRoot(el)?.querySelector("[data-incoming=request-2]")).not.toBeNull(),
    );
    expect(panel()).toBeNull();
    expect(desk.calls.listIncomingDepartmentTransfers.mock.calls.length).toBe(reads + 1);
  });

  it("locks locally when a transfer read reports a revoked session", async () => {
    const desk = transfers();
    const { el } = await mountApp(desk.calls);
    await signIn(el);
    desk.calls.listIncomingDepartmentTransfers.mockRejectedValueOnce({
      code: "session.expired",
      status: 401,
    });
    desk.refresh();
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    expect(shell(el)).toBeNull();
    expect(desk.types()).not.toContain("department_transfer_requests");
    expect(desk.signals.at(-1)?.aborted).toBe(false);
  });

  it("clears the old server's stream and count when the router changes server", async () => {
    const desk = transfers();
    const router = new ServerRouter({
      origin: "https://box.deli.test",
      fetchImpl: vi.fn().mockRejectedValue(new TypeError("Offline")) as typeof fetch,
      storage: { getItem: () => null, setItem: () => undefined },
    });
    const { el } = await mountApp(desk.calls, { router });
    await signIn(el);
    await vi.waitFor(() => expect(pendingCount(el)?.textContent).toContain("1"));
    router.dispatchEvent(new CustomEvent("server-changed", { detail: { from: "a", to: "b" } }));
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    expect(desk.signals[0]?.aborted).toBe(true);
    expect(pendingCount(el)).toBeUndefined();
  });

  it.each([true, false])(
    "a profile switch replaces the transfer interests only if it succeeds (%s)",
    async (succeeds) => {
      const desk = transfers();
      const identity = {
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
        profileId: "counter",
        approvedProfiles: [
          { id: "counter", name: "Counter" },
          { id: "bar", name: "Bar" },
        ],
      };
      const { el } = await mountApp({
        ...desk.calls,
        getDeviceIdentity: vi.fn().mockResolvedValue(identity),
        switchDeviceProfile: succeeds
          ? vi.fn().mockResolvedValue({ activeProfileId: "bar" })
          : vi.fn().mockRejectedValue({ code: "device_profile.not_admitted" }),
      });
      await signIn(el);
      emit(shell(el)!, "open-profile");
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-profile-dialog")).not.toBeNull(),
      );
      const dialog = el.shadowRoot!.querySelector("till-profile-dialog")!;
      emit(dialog, "profile-switch", { profileId: "bar" });
      if (succeeds) {
        await vi.waitFor(() => expect(desk.types()).toContain("department_transfer_requests"));
        expect(desk.signals[0]?.aborted).toBe(true);
        expect(desk.signals.at(-1)?.aborted).toBe(false);
      } else {
        await vi.waitFor(() =>
          expect((dialog as HTMLElement & { notice: unknown }).notice).toEqual({
            code: "device_profile.not_admitted",
          }),
        );
        expect(desk.types()).toContain("department_transfer_requests");
        expect(desk.signals.at(-1)?.aborted).toBe(false);
        expect(pendingCount(el)?.textContent).toContain("1");
      }
    },
  );

  it.each([
    "department_transfer.not_allowed",
    "device.forbidden_action",
    "authorization.not_permitted",
  ])("a %s transfer-access refusal keeps its operator signed in", async (code) => {
    const desk = transfers();
    desk.calls.listIncomingDepartmentTransfers.mockRejectedValue({ code, status: 403 });
    const { el } = await mountApp(desk.calls);
    await signIn(el);
    expect(shell(el)).not.toBeNull();
    expect(lock(el)).toBeNull();
    expect(pendingCount(el)).toBeNull();
  });

  it("removes the old profile's transfer interests before the new profile setup answers", async () => {
    const desk = transfers();
    let setup!: (value: typeof till) => void;
    const getTill = vi
      .fn()
      .mockResolvedValueOnce(till)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            setup = resolve;
          }),
      );
    const { el } = await mountApp({
      ...desk.calls,
      getTill,
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
        profileId: "counter",
        approvedProfiles: [
          { id: "counter", name: "Counter" },
          { id: "bar", name: "Bar" },
        ],
      }),
      switchDeviceProfile: vi.fn().mockResolvedValue({ activeProfileId: "bar" }),
    });
    await signIn(el);
    emit(shell(el)!, "open-profile");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-profile-dialog")).not.toBeNull(),
    );
    emit(el.shadowRoot!.querySelector("till-profile-dialog")!, "profile-switch", {
      profileId: "bar",
    });
    await vi.waitFor(() => expect(getTill).toHaveBeenCalledTimes(2));
    expect(desk.types()).not.toContain("department_transfer_requests");
    expect(desk.signals[0]?.aborted).toBe(true);
    expect(pendingCount(el)).toBeNull();
    setup(till);
    await vi.waitFor(() => expect(desk.types()).toContain("department_transfer_requests"));
    expect(desk.signals.at(-1)?.aborted).toBe(false);
  });

  it("replaces private transfer state when another sign-in begins without a prior logout", async () => {
    const desk = transfers();
    const { el } = await mountApp(desk.calls);
    await signIn(el);
    emit(shell(el)!, "logged-in", {
      personId: "p2",
      displayName: "Bea",
      permissions: ["payment.take"],
    });
    await vi.waitFor(() => expect(desk.types()).toContain("department_transfer_requests"));
    expect(desk.signals[0]?.aborted).toBe(true);
    expect(desk.signals.at(-1)?.aborted).toBe(false);
    expect(shell(el)?.shadowRoot?.textContent).toContain("Bea");
  });

  for (const locale of ["en-GB", "es-ES"]) {
    for (const theme of ["light", "dark"]) {
      for (const width of [390, 1280]) {
        it(`shows the pending count accessibly: ${locale}, ${theme}, ${width}`, async () => {
          const desk = transfers();
          await page.viewport(width, 800);
          try {
            const { el, host } = await mountApp({
              ...desk.calls,
              listDefaultZoneOffers: vi.fn().mockResolvedValue(
                zoneOffers(
                  {
                    menus: [defaultMenu],
                    products: [
                      {
                        ...coffee,
                        unit: {
                          staffName: "Staff unit",
                          staffAbbreviation: "su",
                          id: "00000000-0000-0000-0000-000000000001",
                          name: { en: "each", es: "unidad" },
                          abbreviation: { en: "ea", es: "ud" },
                          precision: 0,
                          hardwareUnit: null,
                        },
                      },
                    ],
                  },
                  "zone-counter",
                ),
              ),
            });
            host.setAttribute("data-theme", theme);
            await signIn(el);
            setLocale(locale);
            await flush(el);
            const pending =
              locale === "en-GB" ? "Transfers (1 pending)" : "Traspasos (pendientes: 1)";
            const root = shell(el)!.shadowRoot!;
            expect(pendingCount(el)?.textContent).toBe(pending);
            expect(pendingCount(el)?.checkVisibility()).toBe(true);
            const menu = root.querySelector<HTMLElement>('[data-test="more-menu"]')!;
            const badge = menu.querySelector<HTMLElement>('wt-count-badge[slot="badge"]')!;
            expect(badge.shadowRoot!.textContent?.trim()).toBe("1");
            expect(badge.checkVisibility()).toBe(true);
            expect(badge.getBoundingClientRect().right).toBeLessThanOrEqual(width);
            await expectNoA11yViolations(host);
            await page.screenshot({
              path: `../__screenshots__/w101-app-count/${locale}-${theme}-${width}.png`,
            });
          } finally {
            setLocale("es-ES");
            await page.viewport(1280, 768);
          }
        });
      }
    }
  }

  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  for (const locale of ["en-GB", "es-ES"]) {
    for (const theme of ["light", "dark"]) {
      for (const width of [1024, 1280]) {
        it(`keeps the Counter bar to one row and draws its More icon: ${locale}, ${theme}, ${width}`, async () => {
          const desk = transfers();
          await page.viewport(width, 800);
          try {
            const { el, host } = await mountApp({
              ...desk.calls,
              listDefaultZoneOffers: vi
                .fn()
                .mockResolvedValue(
                  zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter"),
                ),
            });
            host.setAttribute("data-theme", theme);
            await signIn(el, ["payment.take"], "Ana Isabel Smith Jones");
            setLocale(locale);
            await flush(el);
            await vi.waitFor(() => expect(pendingCount(el)).not.toBeNull());
            await frame();
            await frame();
            const root = shell(el)!.shadowRoot!;
            const bar = root.querySelector("[data-floor-bar]")!;
            const box = bar.getBoundingClientRect();
            const parts = [...bar.children]
              .map((part) => part.getBoundingClientRect())
              .filter((r) => r.width > 0 && r.height > 0);
            const centres = parts.map((r) => r.top + r.height / 2);
            expect(Math.max(...centres) - Math.min(...centres)).toBeLessThanOrEqual(2);
            for (const r of parts) {
              expect(r.top).toBeGreaterThanOrEqual(box.top);
              expect(r.bottom).toBeLessThanOrEqual(box.bottom);
              expect(r.right).toBeLessThanOrEqual(box.right);
            }
            expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
            const menu = root.querySelector<HTMLElement>('[data-test="more-menu"]')!;
            expect(menu.getAttribute("icon")).toBe("hamburger");
            const path = menu
              .querySelector('wt-icon[slot="trigger"]')!
              .shadowRoot!.querySelector("svg path");
            expect(path?.getAttribute("d")).toBe(
              "M2 3.5H14V4.8H2ZM2 7.35H14V8.65H2ZM2 11.2H14V12.5H2Z",
            );
            expect(path!.getBoundingClientRect().width).toBeGreaterThan(0);
          } finally {
            setLocale("es-ES");
            await page.viewport(1280, 768);
          }
        });
      }
    }
  }

  it("does not publish a pending count on a profile that is not the receiving desk", async () => {
    const desk = transfers();
    desk.calls.listIncomingDepartmentTransfers.mockResolvedValue({
      receiving: false,
      count: 0,
      requests: [],
    });
    const { el } = await mountApp(desk.calls);
    await signIn(el);
    expect(pendingCount(el)).toBeNull();
    expect(await counterTransferRows(el)).toHaveLength(0);
    expect(desk.signals.at(-1)?.aborted).toBe(false);
    expect(desk.calls.listDepartmentSentTransfers).toHaveBeenCalled();
  });

  it("does not publish zero while the first durable incoming read has not answered", async () => {
    const desk = transfers();
    desk.calls.listIncomingDepartmentTransfers.mockImplementation(() => new Promise(() => {}));
    const { el } = await mountApp(desk.calls);
    await signIn(el);
    expect(pendingCount(el)).toBeNull();
    expect(await counterTransferRows(el)).toHaveLength(0);
    expect(desk.signals.at(-1)?.aborted).toBe(false);
  });

  async function counterTransferRows(el: TillApp) {
    emit(shell(el)!, "screen-select", { screen: "counter", counterFloor: true });
    const queue = await vi.waitFor(() => {
      const mounted = counter(el)?.shadowRoot?.querySelector("till-counter-floor");
      expect(mounted).not.toBeNull();
      expect(mounted).toBeDefined();
      return mounted!;
    });
    await queue.updateComplete;
    return [...queue.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-transfer-job] button")];
  }

  it("hides the incoming notice only while the Counter shows its transfer row", async () => {
    const { el } = await mountApp(transfers().calls);
    await signIn(el);
    await counterTransferRows(el);
    const notice = () => transferToast(el);
    await vi.waitFor(() => expect(notice()).toBeNull());
    counter(el)!.openBasket("basket");
    await vi.waitFor(() => expect(notice()).not.toBeNull());
  });

  it("opens the transfer tapped in Counter and removes only that request after acceptance", async () => {
    const desk = transfers();
    const second = { ...request, id: "request-2", tabId: "tab-2" };
    const zones: ServiceZoneSummary[] = [
      { ...zone("zone-counter", "prepay"), departmentId: "restaurant" },
    ];
    const menu = {
      ...zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter"),
      zones,
    };
    let requests = [request, second];
    const accept = vi.fn(async (id: string) => {
      requests = requests.filter((row) => row.id !== id);
      return { ...second, status: "accepted" };
    });
    const read = vi.fn(async (id: string) => ({
      ...currentDetail,
      request: id === second.id ? second : request,
    }));
    const { el } = await mountApp({
      ...desk.calls,
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(menu)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
      listIncomingDepartmentTransfers: vi.fn(async () => ({
        receiving: true,
        count: requests.length,
        requests,
      })),
      getDepartmentTransfer: read,
      acceptDepartmentTransfer: accept,
    });
    await signIn(el);
    const rows = await counterTransferRows(el);
    expect(rows).toHaveLength(2);
    await userEvent.click(rows[1]!);
    await vi.waitFor(() =>
      expect(transferRoot(el)?.querySelector("[data-current-tab]")).not.toBeNull(),
    );
    expect(read).toHaveBeenCalledExactlyOnceWith(second.id, { signal: expect.any(AbortSignal) });
    await vi.waitFor(() =>
      expect(
        transferRoot(el)?.querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
          ?.disabled,
      ).toBe(false),
    );
    transferRoot(el)!.querySelector<HTMLElement>("[data-save-transfer]")!.click();
    await vi.waitFor(() => expect(transferPanel(el)).toHaveProperty("open", false));
    await vi.waitFor(async () => expect(await counterTransferRows(el)).toHaveLength(1));
    const [remaining] = await counterTransferRows(el);
    expect(remaining?.closest("[data-transfer-job]")?.getAttribute("data-transfer-job")).toBe(
      request.id,
    );
    expect(remaining?.closest("ul")?.querySelectorAll("[data-transfer-job]")).toHaveLength(1);
    const toast = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
      "[data-transfer-confirmation]",
    )!;
    expect(toast.open).toBe(true);
    expect(toast.message).toBe(
      fill(t("department_transfer.now_at"), {
        order:
          fill(t("find_page.order_number"), { number: "12" }).replaceAll(" ", "\u00a0") +
          " · Lunch",
        place: zones[0]!.name,
      }),
    );
    requests.push({ ...request, id: "request-3", tabId: "tab-3" });
    desk.refresh();
    await vi.waitFor(async () => expect(await counterTransferRows(el)).toHaveLength(2));
    expect(transferToast(el)?.message).toBe(toast.message);
    expect(transferPanel(el)).toHaveProperty("open", false);
  });

  it("clears a delayed old-session answer before a new operator signs in", async () => {
    const desk = transfers();
    let answer!: (value: {
      receiving: boolean;
      count: number;
      requests: (typeof request)[];
    }) => void;
    desk.calls.listIncomingDepartmentTransfers.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountApp(desk.calls);
    await signIn(el);
    emit(shell(el)!, "logout");
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    desk.empty();
    await signIn(el);
    expect(desk.calls.listIncomingDepartmentTransfers).toHaveBeenCalledTimes(2);
    answer({ receiving: true, count: 1, requests: [request] });
    await flush(el);
    await vi.waitFor(() => expect(pendingCount(el)?.textContent).toContain("0"));
  });

  it("removes an accepted source tab and refreshes held and floor lists without clearing a different basket", async () => {
    const desk = transfers();
    let accepted = false;
    const held = {
      zoneId: null,
      items: [],
      id: "tab-1",
      orderNumber: 12,
      label: "Lunch",
      counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
      total: "1.50",
      outstanding: "1.50",
      hasPayments: false,
      partyId: null,
      openedAt: "2026-10-07T09:00:00Z",
      signals: [],
    };
    const list = vi.fn(async () => (accepted ? [] : [held]));
    const floor = vi.fn(async () => []);
    const { el } = await mountApp({
      ...desk.calls,
      listDepartmentSentTransfers: vi.fn(async () => ({
        requests: [
          { ...request, status: accepted ? "accepted" : "pending", revision: accepted ? 1 : 0 },
        ],
      })),
      listWorkingOrders: list,
      getTablesState: floor,
    });
    await signIn(el);
    const c = counter(el)!;
    await openTransfers(el);
    c.store.addProduct(c.products[0]!, "2");
    Object.assign(el, { activeTabId: "tab-1", drill: { kind: "table-order" } });
    el.requestUpdate();
    await flush(el);
    const beforeLists = list.mock.calls.length;
    const beforeFloor = floor.mock.calls.length;
    accepted = true;
    desk.refresh();
    await vi.waitFor(() =>
      expect(transferRoot(el)?.querySelector("[data-sent=request-1]")?.textContent).toContain(
        "Traspaso aceptado",
      ),
    );
    expect((el as unknown as { activeTabId?: string }).activeTabId).toBeUndefined();
    expect(transferRoot(el)?.querySelector("[data-ask]")).toBeNull();
    await vi.waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(beforeLists));
    await vi.waitFor(() => expect(floor.mock.calls.length).toBeGreaterThan(beforeFloor));
    expect(c.store.lines).toHaveLength(1);
    expect(c.store.lines[0]!.quantity).toBe("2");
    expect(c.store.total).toBe("3.00");
    expect(c.heldOrders).toEqual([]);
  });

  it("offers a transfer of a retrieved named counter tab and removes only that accepted basket", async () => {
    const desk = transfers();
    let accepted = false;
    const send = vi.fn(async () => ({ ...request, tabId: "counter-tab" }));
    const { el } = await mountApp({
      ...desk.calls,
      listDepartmentSentTransfers: vi.fn(async () => ({
        requests: accepted
          ? [{ ...request, tabId: "counter-tab", status: "accepted", revision: 1 }]
          : [],
      })),
      listDepartmentTransferDestinations: vi.fn(async () => ({
        destinations: [{ id: "restaurant", name: "Restaurant" }],
      })),
      requestDepartmentTransfer: send,
      retrieveWorkingOrder: namedCounterTab("Pablo's lunch"),
    });
    await signIn(el);
    const c = await openNamedCounter(el);
    await openBillTransfers(c);
    await flush(el);
    expect(transferRoot(el)?.textContent).toContain(
      t("find_page.order_number").replace("{number}", "12") + " · Pablo's lunch",
    );
    await askRestaurant(el);
    await vi.waitFor(() =>
      expect(send).toHaveBeenCalledWith("counter-tab", "restaurant", {
        signal: expect.any(AbortSignal),
      }),
    );
    c.store.kitchenNote = "Pack separately";
    expect(c.store.dirty).toBe(false);
    accepted = true;
    desk.refresh();
    await vi.waitFor(() => expect(c.store.persisted).toBe(false));
    expect(c.store.lines).toEqual([]);
    expect(c.store.id).not.toBe("counter-tab");
    expect(transferRoot(el)?.querySelector("[data-ask]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-transfer-local-copy]")?.textContent).toContain(
      "Pablo's lunch",
    );
  });

  it("retires an open source basket after sign-in even when its acceptance is outside recent department history", async () => {
    const desk = transfers();
    const { el } = await mountApp({
      ...desk.calls,
      listDepartmentSentTransfers: vi.fn(async () => ({ requests: [] })),
      listSentDepartmentTransfers: vi.fn(async () => ({
        requests: [
          {
            ...request,
            tabId: "counter-tab",
            status: "accepted",
            resolvedAt: "2026-10-07T10:00:00.000Z",
            revision: 1,
            currentDepartmentId: "restaurant",
          },
        ],
      })),
    });
    await signIn(el);
    const c = counter(el)!;
    c.store.loadFrom("counter-tab", [{ product: c.products[0]!, quantity: "2" }], "Lunch", 7);
    await flush(el);
    emit(shell(el)!, "logout");
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    await signIn(el);
    expect(c.store.persisted).toBe(false);
    expect(c.store.lines).toEqual([]);
    expect(c.store.id).not.toBe("counter-tab");
    expect(privateState<{ sent: unknown[] }>(el, "transferSnapshot").sent).toEqual([]);
  });

  it("keeps a returned source basket when monitor restart reads its old acceptance", async () => {
    const desk = transfers();
    let historical = false;
    const { el } = await mountApp({
      ...desk.calls,
      listDepartmentSentTransfers: vi.fn(async () => ({
        requests: historical
          ? [
              {
                ...request,
                tabId: "counter-tab",
                status: "accepted",
                revision: 1,
                currentDepartmentId: "deli",
              },
            ]
          : [],
      })),
    });
    await signIn(el);
    const c = counter(el)!;
    c.store.loadFrom(
      "counter-tab",
      [{ product: c.products[0]!, quantity: "2" }],
      "Returned lunch",
      9,
    );
    emit(shell(el)!, "logout");
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    historical = true;
    await signIn(el);
    await vi.waitFor(() =>
      expect(privateState<{ sent: unknown[] }>(el, "transferSnapshot").sent).toHaveLength(1),
    );
    expect(c.store.persisted).toBe(true);
    expect(c.store.id).toBe("counter-tab");
    expect(c.store.lines[0]?.quantity).toBe("2");
  });

  it.each([
    ["en-GB", "light", 390],
    ["en-GB", "light", 1280],
    ["en-GB", "dark", 390],
    ["en-GB", "dark", 1280],
    ["es-ES", "light", 390],
    ["es-ES", "light", 1280],
    ["es-ES", "dark", 390],
    ["es-ES", "dark", 1280],
  ] as const)(
    "keeps unsent counter edits as a read-only local copy in %s %s at %s until explicitly dismissed after transfer",
    async (locale, theme, width) => {
      const desk = transfers();
      let accepted = false;
      const { el, host } = await mountApp({
        ...desk.calls,
        retrieveWorkingOrder: namedCounterTab("Lunch"),
        listDepartmentSentTransfers: vi.fn(async () => ({
          requests: [
            {
              ...request,
              summary: { ...transferSummary, tableLabel: accepted ? "Table 3" : undefined },
              tabId: "counter-tab",
              status: accepted ? "accepted" : "pending",
              revision: accepted ? 1 : 0,
              currentDepartmentId: accepted ? "restaurant" : "deli",
            },
          ],
        })),
      });
      await signIn(el);
      setLocale(locale);
      host.dataset.theme = theme;
      await page.viewport(width, 900);
      host.style.width = `${width}px`;
      await flush(el);
      const c = await openNamedCounter(el);
      c.store.appendLines([
        {
          product: {
            ...c.products[0]!,
            id: "beans",
            name: "Coffee beans",
            pricingUnit: "weight",
            unit: productUnit({ pricingUnit: "weight" }),
          },
          quantity: "2.500",
        },
      ]);
      c.store.addProduct(c.products[0]!, "1", {
        note: "No sugar",
        extras: [
          { listId: "milk-list", productId: "milk", name: "Milk", price: "0.50", quantity: 1 },
        ],
        optionSnapshots: [
          {
            listName: { "en-GB": "Blend", "es-ES": "Blend" },
            listCustomerName: null,
            listKitchenName: null,
            labelName: { "en-GB": "Decaf", "es-ES": "Decaf" },
            labelCustomerName: null,
            labelKitchenName: null,
          },
        ],
      });
      expect(c.store.dirty).toBe(true);
      accepted = true;
      desk.refresh();
      await vi.waitFor(() => expect(c.store.persisted).toBe(false));
      const copy = () => el.shadowRoot!.querySelector<HTMLElement>("[data-transfer-local-copy]");
      expect(copy()).not.toBeNull();
      if (locale === "en-GB") {
        expect(copy()?.textContent?.replaceAll("\u00a0", " ")).toContain(
          "No. 11 · Lunch was transferred to Restaurant before these changes were sent.",
        );
        expect(copy()).toHaveProperty("heading", "Changes not sent");
        expect(copy()?.querySelector("[data-dismiss-local-copy]")?.textContent?.trim()).toBe(
          "Discard changes",
        );
      }
      expect(copy()?.textContent).toContain("Lunch");
      expect(copy()?.textContent).toContain("No sugar");
      expect(copy()?.textContent).toContain("Milk");
      expect(copy()?.textContent).toContain("Decaf");
      expect(copy()?.querySelectorAll("[data-local-line]")).toHaveLength(2);
      expect(copy()?.querySelector("[data-local-line]")?.textContent).toContain(
        locale === "es-ES" ? "Coffee beans\u00a02,5\u00a0kg" : "Coffee beans\u00a02.5\u00a0kg",
      );
      const single = copy()?.querySelectorAll("[data-local-line]")[1]?.textContent;
      expect(single).toContain(coffee.name);
      expect(single).not.toContain("×");
      const native = copy()?.shadowRoot?.querySelector("dialog");
      expect(native?.open).toBe(true);
      await expectNoA11yViolations(copy()!);
      await page.screenshot({
        path: `../__screenshots__/w101-local-copy/${locale}-${theme}-${width}.png`,
      });
      await userEvent.keyboard("{Escape}");
      expect(copy()).not.toBeNull();
      if (locale === "en-GB" && theme === "light" && width === 390) {
        emit(shell(el)!, "logout");
        await vi.waitFor(() => expect(lock(el)).not.toBeNull());
        await signIn(el);
        await flush(el);
        expect(copy()?.textContent).toContain("No sugar");
      }
      const dismiss = copy()!.querySelector<HTMLElement>("[data-dismiss-local-copy]")!;
      const bounds = dismiss.shadowRoot!.querySelector("button")!.getBoundingClientRect();
      expect(bounds.width).toBeGreaterThanOrEqual(44);
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      await userEvent.click(dismiss);
      await flush(el);
      expect(copy()).toBeNull();
      expect(c.store.id).not.toBe("counter-tab");
      expect(c.store.lines).toEqual([]);
      setLocale("es-ES");
      await page.viewport(1280, 900);
    },
  );

  it.each(["today", "overnight"])("copies the name and extras (%s)", async (when) => {
    const desk = transfers();
    let accepted = false;
    const history = () => ({
      requests: [
        {
          ...request,
          tabId: "counter-tab",
          status: accepted ? "accepted" : "pending",
          resolvedAt: accepted ? "2026-10-07T10:00:00.000Z" : null,
          revision: accepted ? 1 : 0,
          currentDepartmentId: accepted ? "restaurant" : "deli",
        },
      ],
    });
    const { el } = await mountApp({
      ...desk.calls,
      retrieveWorkingOrder: namedCounterTab("Lunch for Ana"),
      listDepartmentSentTransfers: async () =>
        when === "overnight" && accepted ? { requests: [] } : history(),
      listSentDepartmentTransfers: async () =>
        when === "overnight" ? history() : { requests: [] },
    });
    await signIn(el);
    const c = await openNamedCounter(el);
    c.store.appendLines([
      {
        product: c.products[0]!,
        quantity: "2",
        notOfferedExtras: [
          {
            productId: "cream",
            listId: "list-cream",
            name: "Retired cream",
            price: "0.50",
            quantity: 1,
          },
        ],
      },
    ]);
    expect(c.store.dirty).toBe(true);
    accepted = true;
    desk.refresh();
    await vi.waitFor(() => expect(c.store.persisted).toBe(false));
    const copy = el.shadowRoot!.querySelector("[data-transfer-local-copy]");
    expect(copy).not.toBeNull();
    expect(copy?.textContent).toContain("Lunch for Ana");
    expect(copy?.textContent).not.toContain("Former table");
    expect(copy?.textContent).toContain("Retired cream");
  });

  it("shows the update bar on the lock screen, not reloading, while a transfer's local copy waits to be dismissed", async () => {
    const desk = transfers();
    let accepted = false;
    const reload = vi.fn();
    const { el } = await mountApp(
      {
        ...desk.calls,
        listDepartmentSentTransfers: vi.fn(async () => ({
          requests: [
            {
              ...request,
              tabId: "counter-tab",
              status: accepted ? "accepted" : "pending",
              revision: accepted ? 1 : 0,
              currentDepartmentId: accepted ? "restaurant" : "deli",
            },
          ],
        })),
      },
      { reload },
    );
    await signIn(el);
    const c = counter(el)!;
    c.store.loadFrom("counter-tab", [{ product: c.products[0]!, quantity: "2" }], "Lunch", 7);
    c.store.addProduct(c.products[0]!, "1");
    accepted = true;
    desk.refresh();
    await vi.waitFor(() => expect(c.store.persisted).toBe(false));
    expect(el.shadowRoot!.querySelector("[data-transfer-local-copy]")).not.toBeNull();
    emit(shell(el)!, "logout");
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    await flush(el);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]")).not.toBeNull();
  });

  it("retains an unsent standalone table draft for review when its tab is transferred", async () => {
    const desk = transfers();
    let accepted = false;
    const { el } = await mountApp({
      ...desk.calls,
      listDepartmentSentTransfers: vi.fn(async () => ({
        requests: [
          {
            ...request,
            status: accepted ? "accepted" : "pending",
            revision: accepted ? 1 : 0,
            currentDepartmentId: accepted ? "restaurant" : "deli",
          },
        ],
      })),
    });
    await signIn(el);
    const product = counter(el)!.products[0]!;
    Object.assign(el, { activeTabId: "tab-1", drill: { kind: "table-order" } });
    el.requestUpdate();
    await flush(el);
    const table = el.shadowRoot!.querySelector<
      HTMLElement & { draftStore: import("./state/working-order.js").WorkingOrderStore }
    >("till-table-order-screen")!;
    expect(table).not.toBeNull();
    Object.assign(table, { menus: counter(el)!.menus, orderingAllowed: true });
    await flush(el);
    table.draftStore.addProduct(product, "1", { note: "Table unsent edit" });
    accepted = true;
    desk.refresh();
    await vi.waitFor(() =>
      expect(privateState<string | undefined>(el, "activeTabId")).toBeUndefined(),
    );
    const copy = el.shadowRoot!.querySelector("[data-transfer-local-copy]");
    expect(copy).not.toBeNull();
    expect(copy?.textContent).toContain("Table unsent edit");
    expect(table.draftStore.lines).toEqual([]);
  });

  it("refreshes the receiving ordinary lists when a durable request leaves the queue", async () => {
    const desk = transfers();
    let received = false;
    const row = {
      zoneId: null,
      items: [],
      id: "tab-1",
      orderNumber: 12,
      label: "Lunch",
      counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
      total: "1.50",
      outstanding: "1.50",
      hasPayments: false,
      partyId: null,
      openedAt: "2026-10-07T09:00:00Z",
      signals: [],
    };
    const list = vi.fn(async () => (received ? [row] : []));
    const floor = vi.fn(async () => []);
    const { el } = await mountApp({
      ...desk.calls,
      listWorkingOrders: list,
      getTablesState: floor,
    });
    await signIn(el);
    await vi.waitFor(() => expect(pendingCount(el)?.textContent).toContain("1"));
    const beforeLists = list.mock.calls.length;
    const beforeFloor = floor.mock.calls.length;
    received = true;
    desk.empty();
    await vi.waitFor(() => expect(pendingCount(el)?.textContent).toContain("0"));
    await vi.waitFor(() => expect(counter(el)?.heldOrders).toEqual([row]));
    expect(list.mock.calls.length).toBeGreaterThan(beforeLists);
    await vi.waitFor(() => expect(floor.mock.calls.length).toBeGreaterThan(beforeFloor));
  });

  it("ignores a transfer list refresh from the API client that has been replaced", async () => {
    const desk = transfers();
    let received = false;
    let answer!: (rows: unknown[]) => void;
    const list = vi.fn(async () => {
      if (!received) return [];
      return new Promise<unknown[]>((resolve) => {
        answer = resolve;
      });
    });
    const { el } = await mountApp({ ...desk.calls, listWorkingOrders: list });
    await signIn(el);
    await vi.waitFor(() => expect(pendingCount(el)?.textContent).toContain("1"));
    received = true;
    desk.empty();
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
    el.api = stubApi({
      listIncomingDepartmentTransfers: vi.fn(async () => ({
        receiving: true,
        count: 0,
        requests: [],
      })),
      listDepartmentSentTransfers: vi.fn(async () => ({ requests: [] })),
      readLiveEvents: desk.calls.readLiveEvents,
    });
    await flush(el);
    answer([
      {
        zoneId: null,
        items: [],
        id: "old-tab",
        orderNumber: 12,
        label: "Old client",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
        total: "1.50",
        outstanding: "1.50",
        hasPayments: false,
        partyId: null,
        openedAt: "2026-10-07T09:00:00Z",
        signals: [],
      },
    ]);
    await flush(el);
    expect(counter(el)?.heldOrders).toEqual([]);
  });

  it("does not reopen a transferred source tab from a retrieval already in flight", async () => {
    const desk = transfers();
    let accepted = false;
    let answer!: (value: unknown) => void;
    const retrieve = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountApp({
      ...desk.calls,
      listDepartmentSentTransfers: vi.fn(async () => ({
        requests: [
          { ...request, status: accepted ? "accepted" : "pending", revision: accepted ? 1 : 0 },
        ],
      })),
      retrieveWorkingOrder: retrieve,
    });
    await signIn(el);
    const c = counter(el)!;
    emit(c, "retrieve-order", { id: "tab-1" });
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
    accepted = true;
    desk.refresh();
    await vi.waitFor(() =>
      expect(
        transferPanel(el) as unknown as { snapshot: { sent: { status: string }[] } },
      ).toHaveProperty("snapshot.sent.0.status", "accepted"),
    );
    answer({
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "tab-1" },
        note: null,
        revision: 0,
        ownerRevision: 7,
      },
      id: "tab-1",
      orderNumber: 12,
      label: "Moved lunch",
      revision: 7,
      discounts: [],
      lines: [{ productId: "cafe", quantity: "1.000", product: coffee }],
    });
    await flush(el);
    expect(c.store.persisted).toBe(false);
    expect(c.store.id).not.toBe("tab-1");
    expect(c.store.lines).toEqual([]);
  });

  it("keeps a different tab's retrieval usable when a source transfer is accepted", async () => {
    const desk = transfers();
    let accepted = false;
    let answer!: (value: unknown) => void;
    const { el } = await mountApp({
      ...desk.calls,
      listDepartmentSentTransfers: vi.fn(async () => ({
        requests: [
          { ...request, status: accepted ? "accepted" : "pending", revision: accepted ? 1 : 0 },
        ],
      })),
      retrieveWorkingOrder: vi.fn(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      ),
    });
    await signIn(el);
    const c = counter(el)!;
    emit(c, "retrieve-order", { id: "different-tab" });
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
    accepted = true;
    desk.refresh();
    await vi.waitFor(() =>
      expect(
        transferPanel(el) as unknown as { snapshot: { sent: { status: string }[] } },
      ).toHaveProperty("snapshot.sent.0.status", "accepted"),
    );
    answer({
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "different-tab" },
        note: null,
        revision: 0,
        ownerRevision: 7,
      },
      id: "different-tab",
      orderNumber: 13,
      label: "Different lunch",
      revision: 7,
      discounts: [],
      lines: [{ productId: "cafe", quantity: "2.000", product: coffee }],
    });
    await flush(el);
    expect(c.store.persisted).toBe(true);
    expect(c.store.id).toBe("different-tab");
    expect(c.store.lines).toHaveLength(1);
    expect(c.store.total).toBe("3.00");
  });
});

describe("hierarchy deletion service choices", () => {
  it("starts at the surviving permitted zone after the remembered zone is deleted", async () => {
    const initial = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "removed");
    initial.zones = [zone("removed", "prepay"), zone("survivor", "prepay")];
    const survivor = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "survivor");
    survivor.zones = [zone("survivor", "prepay")];
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn().mockResolvedValueOnce(initial).mockResolvedValue(survivor),
    });
    await toCounter(el);
    emit(shell(el)!, "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    expect(counter(el)!.selectedServiceZoneId).toBe("survivor");
    expect(counter(el)!.products.map((product) => product.id)).toEqual(["cafe"]);
    expect(api.listZoneOffers).not.toHaveBeenCalled();
  });

  it.each(["service_zone.default_missing", "device_profile.no_service_zone"])(
    "an explicit empty service bound leaves no unscoped counter fallback after %s",
    async (code) => {
      const { el } = await mountApp({ listDefaultZoneOffers: vi.fn().mockRejectedValue({ code }) });
      await toCounter(el);
      expect(counter(el)).toBeNull();
      expect(shell(el)!.showCounter).toBe(false);
      expect(shell(el)!.counterZones).toEqual([]);
      expect(el.shadowRoot!.querySelector("[data-device-zones-empty]")).not.toBeNull();
      expect(banner(el)!.textContent).toContain(
        code === "device_profile.no_service_zone"
          ? codeMessage(code)
          : t("service_zone.load_error"),
      );
      expect(api.listZoneOffers).not.toHaveBeenCalled();
      expect(api.recordSale).not.toHaveBeenCalled();
    },
  );
});

describe("till-app when the server reports another build", () => {
  type Banner = HTMLElement & { message: string; actionLabel: string };
  const updateBar = (el: TillApp) =>
    el.shadowRoot!.querySelector<Banner>("wt-banner[data-test=update-bar]");
  const updated = () => window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
  function unloadGuarded(): boolean {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it("reloads by itself on the lock screen with nobody signed in and nothing open", async () => {
    const reload = vi.fn();
    const { el } = await mountApp({}, { reload });
    await flush(el);
    expect(lock(el)).not.toBeNull();
    updated();
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
    expect(updateBar(el)).toBeNull();
  });

  it("shows the bar instead of reloading while someone is signed in", async () => {
    const reload = vi.fn();
    const { el } = await mountApp({}, { reload });
    await toCounter(el);
    updated();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)!.message).toBe("Waitron se ha actualizado.");
    expect(updateBar(el)!.actionLabel).toBe("Recargar");
  });

  it("words the bar in English for an English till", async () => {
    const { el } = await mountApp({}, { reload: vi.fn() });
    await toCounter(el);
    setLocale("en-GB");
    updated();
    await flush(el);
    expect(updateBar(el)!.message).toBe("Waitron was updated.");
    expect(updateBar(el)!.actionLabel).toBe("Reload");
  });

  it("shows the bar while a sign-in is still loading", async () => {
    const reload = vi.fn();
    const { el } = await mountApp(
      { listDefaultZoneOffers: vi.fn(() => new Promise(() => {})) },
      { reload },
    );
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    updated();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });

  it("shows the bar on the lock screen while a retrieved order is still in the basket", async () => {
    const reload = vi.fn();
    const { el } = await mountApp(
      {
        retrieveWorkingOrder: vi.fn().mockResolvedValue({
          zoneId: null,
          kitchenNote: {
            scope: { workingOrderId: "wo-1" },
            note: null,
            revision: 0,
            ownerRevision: 0,
          },
          id: "wo-1",
          orderNumber: 5,
          label: null,
          discounts: [],
          lines: [{ quantity: "1.000", product: coffee }],
        }),
      },
      { reload },
    );
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(c.store.lines).toHaveLength(1);
    emit(shell(el)!, "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    // A retrieved order is saved, so no draft guards the page: only its lines make the till busy.
    expect(unloadGuarded()).toBe(false);
    updated();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });

  it("shows the bar on the lock screen while the basket holds an unsaved change but no line", async () => {
    const reload = vi.fn();
    const { el } = await mountApp({}, { reload });
    const c = await toCounter(el);
    c.store.label = "Table 4";
    await flush(el);
    emit(shell(el)!, "logout");
    await flush(el);
    expect(c.store.lines).toHaveLength(0);
    expect(unloadGuarded()).toBe(true);
    updated();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });

  it("shows the bar while a payment still waits for the server after sign-out emptied the screen", async () => {
    const reload = vi.fn();
    const { el } = await mountApp({ recordSale: vi.fn(() => new Promise(() => {})) }, { reload });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(api.recordSale).toHaveBeenCalledOnce();
    emit(shell(el)!, "logout");
    await flush(el);
    c.store.clear();
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(unloadGuarded()).toBe(false);
    updated();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });

  function signOutIdle(activity: ReturnType<typeof fakeSessionActivity>): void {
    (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
  }

  it("shows the bar instead of reloading while a hand-over still waits for the server after an idle sign-out", async () => {
    const activity = fakeSessionActivity();
    const reload = vi.fn();
    const markCollected = vi.fn(() => new Promise(() => {}));
    const { el } = await mountApp(
      { markCollected },
      { reload, sessionActivity: activity as never },
    );
    emit(await toCounter(el), "hand-over-order", { id: "wo-1" });
    await flush(el);
    expect(markCollected).toHaveBeenCalledOnce();
    signOutIdle(activity);
    await flush(el);
    expect(lock(el)).not.toBeNull();
    updated();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });

  it("waits for an unanswered park before a pressed Reload reloads, then reloads once it is answered", async () => {
    const reload = vi.fn();
    let answer!: () => void;
    const parkOrder = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const { el } = await mountApp({ parkOrder }, { reload });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "park-order", {});
    await flush(el);
    expect(parkOrder).toHaveBeenCalledOnce();
    updated();
    await flush(el);
    await userEvent.click(
      updateBar(el)!.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!,
    );
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    answer();
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("waits for an unanswered place before a pressed Reload reloads, then reloads once it is answered", async () => {
    const reload = vi.fn();
    let answer!: () => void;
    const placeOrder = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const offers = zoneOffers(
      { menus: [defaultMenu], products: [coffee] },
      "zone-counter",
      "ticket_then_pay",
    );
    const { el } = await mountApp(
      {
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(offers)),
        listDefaultZoneOffers: vi.fn().mockResolvedValue(offers),
        parkOrder: vi.fn().mockResolvedValue(undefined),
        placeOrder,
      },
      { reload },
    );
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "2");
    await flush(el);
    const send = deepFind(c, '[data-foot="send"]')! as HTMLElement;
    expect(send.textContent?.trim()).toBe("Enviar 2");
    await userEvent.click(send);
    await flush(el);
    expect(placeOrder).toHaveBeenCalledOnce();
    updated();
    await flush(el);
    await userEvent.click(
      updateBar(el)!.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!,
    );
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    answer();
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("does not reload a till taken off the page while a pressed Reload waited for a request", async () => {
    const reload = vi.fn();
    let answer!: () => void;
    const markCollected = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const { el } = await mountApp({ markCollected }, { reload });
    emit(await toCounter(el), "hand-over-order", { id: "wo-1" });
    await flush(el);
    updated();
    await flush(el);
    await userEvent.click(
      updateBar(el)!.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!,
    );
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    el.remove();
    answer();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads an idle till once a hand-over that was out has been answered", async () => {
    const activity = fakeSessionActivity();
    const reload = vi.fn();
    let answer!: () => void;
    const markCollected = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const { el } = await mountApp(
      { markCollected },
      { reload, sessionActivity: activity as never },
    );
    emit(await toCounter(el), "hand-over-order", { id: "wo-1" });
    await flush(el);
    signOutIdle(activity);
    await flush(el);
    answer();
    await flush(el);
    updated();
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
    expect(updateBar(el)).toBeNull();
  });

  it("reloads only once a payment that was out is answered, when Reload was pressed while it was out", async () => {
    const reload = vi.fn();
    let answer!: (value: unknown) => void;
    const recordSale = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { el } = await mountApp({ recordSale }, { reload });
    const c = await toCounter(el);
    c.store.addProduct(c.products[0]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(recordSale).toHaveBeenCalledOnce();
    updated();
    await flush(el);
    await userEvent.click(
      updateBar(el)!.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!,
    );
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    answer(saleResult);
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("drops a pressed Reload when the till is used before the request it waited for is answered", async () => {
    const reload = vi.fn();
    let answer!: () => void;
    const markCollected = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const { el } = await mountApp({ markCollected }, { reload });
    const c = await toCounter(el);
    emit(c, "hand-over-order", { id: "wo-1" });
    await flush(el);
    updated();
    await flush(el);
    await userEvent.click(
      updateBar(el)!.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!,
    );
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    await userEvent.click(c);
    c.store.addProduct(c.products[0]!, "1");
    answer();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });

  it("reloads when Reload on the bar is pressed", async () => {
    const reload = vi.fn();
    const { el } = await mountApp({}, { reload });
    await toCounter(el);
    updated();
    await flush(el);
    await userEvent.click(
      updateBar(el)!.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!,
    );
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe("till-app when a box update meets a box reset or a refused device", () => {
  const updateBar = (el: TillApp) =>
    el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]");
  const enrol = (el: TillApp) => el.shadowRoot!.querySelector("till-enrol-screen");

  /** A box whose answers go through the build watcher `main.ts` installs. In setup mode it answers
   * every request with the setup page, as a reset box does. */
  function fakeBox() {
    const box = { build: "old", setup: false, down: false, deviceRefused: false };
    const answer = async (input: RequestInfo | URL): Promise<Response> => {
      if (box.down) throw new TypeError("Failed to fetch");
      const headers = { "x-waitron-build": box.build };
      if (box.setup)
        return new Response("<html>Set up Waitron</html>", {
          headers: { ...headers, "content-type": "text/html" },
        });
      const path = new URL(String(input instanceof Request ? input.url : input), location.origin)
        .pathname;
      if (path === "/api/device/me")
        return box.deviceRefused
          ? Response.json({ error: { code: "device.unauthorized" } }, { status: 401, headers })
          : Response.json({ deviceId: "till-dev", name: "Till 1", formFactor: "pos" }, { headers });
      return Response.json({ acceptingSales: true, term: 1 }, { headers });
    };
    const watched = watchBuild(answer as typeof fetch, {
      origin: location.origin,
      onChange: () => window.dispatchEvent(new Event(BUILD_CHANGED_EVENT)),
    });
    const router = new ServerRouter({
      origin: location.origin,
      fetchImpl: watched,
      storage: { getItem: () => null, setItem: () => {} },
    });
    const client = new TillClient("", watched);
    return { box, router, client };
  }

  async function mountOnBox(
    box: ReturnType<typeof fakeBox>,
    reload: () => void,
    overrides: Record<string, unknown> = {},
  ) {
    await box.router.probeNow();
    const { el } = await mountApp(
      { getDeviceIdentity: () => box.client.getDeviceIdentity(), ...overrides },
      { reload, router: box.router },
    );
    await flush(el);
    return el;
  }

  it("neither reloads nor throws once the till has left the page before its server check answered", async () => {
    const router = new ServerRouter({
      origin: location.origin,
      fetchImpl: fetch,
      storage: { getItem: () => null, setItem: () => {} },
    });
    let answer!: () => void;
    vi.spyOn(router, "probeNow").mockReturnValue(
      new Promise<void>((resolve) => (answer = resolve)),
    );
    const reload = vi.fn();
    const { el } = await mountApp({}, { reload, router });
    await flush(el);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    el.remove();
    answer();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reload).not.toHaveBeenCalled();
  });

  it("shows no bar to a signed-in till when the box answers its probe in setup mode with a new build", async () => {
    const fake = fakeBox();
    const reload = vi.fn();
    const el = await mountOnBox(fake, reload);
    await toCounter(el);
    fake.box.setup = true;
    fake.box.build = "new";
    await fake.router.probeNow();
    await flush(el);
    expect(fake.router.waiting).toBe(true);
    expect(updateBar(el)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it("hides the bar a signed-in till showed once the box answers its probe in setup mode", async () => {
    const fake = fakeBox();
    const reload = vi.fn();
    const el = await mountOnBox(fake, reload);
    await toCounter(el);
    fake.box.build = "new";
    await fake.router.probeNow();
    await flush(el);
    expect(updateBar(el)).not.toBeNull();
    fake.box.setup = true;
    await fake.router.probeNow();
    await flush(el);
    expect(fake.router.waiting).toBe(true);
    expect(updateBar(el)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not reload an idle till onto a box in setup mode, whichever request saw the new build", async () => {
    const fake = fakeBox();
    const reload = vi.fn();
    const el = await mountOnBox(fake, reload);
    expect(lock(el)).not.toBeNull();
    fake.box.setup = true;
    fake.box.build = "new";
    await fake.client.getDeviceIdentity().catch(() => undefined);
    await flush(el);
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(fake.router.waiting).toBe(true);
    expect(updateBar(el)).toBeNull();
  });

  it("reloads an idle till held by a box in setup mode once the box answers as a box again", async () => {
    const fake = fakeBox();
    const reload = vi.fn();
    const el = await mountOnBox(fake, reload);
    fake.box.setup = true;
    fake.box.build = "new";
    await fake.router.probeNow();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    fake.box.setup = false;
    await fake.router.probeNow();
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("reloads an idle till when the box it could not reach while it restarted answers with the new build", async () => {
    const fake = fakeBox();
    const reload = vi.fn();
    const el = await mountOnBox(fake, reload);
    fake.box.down = true;
    await fake.router.probeNow();
    await flush(el);
    expect(fake.router.waiting).toBe(true);
    fake.box.down = false;
    fake.box.build = "new";
    await fake.router.probeNow();
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("shows no bar over the join screen when the refusal of a signed-in till's device names the new build", async () => {
    const fake = fakeBox();
    const reload = vi.fn();
    const el = await mountOnBox(fake, reload);
    const c = await toCounter(el);
    fake.box.deviceRefused = true;
    fake.box.build = "new";
    emit(c, "device-unauthorized");
    await vi.waitFor(() => expect(enrol(el)).not.toBeNull());
    await flush(el);
    expect(updateBar(el)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  /** A signed-in till on `fake` with a hand-over out, the bar showing for a new build, and Reload
   * pressed; `answer` answers the hand-over. */
  async function reloadPressedWithHandOverOut(fake: ReturnType<typeof fakeBox>) {
    const reload = vi.fn();
    let answer!: () => void;
    const markCollected = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const el = await mountOnBox(fake, reload, { markCollected });
    const c = await toCounter(el);
    emit(c, "hand-over-order", { id: "wo-1" });
    await flush(el);
    fake.box.build = "new";
    await fake.router.probeNow();
    await flush(el);
    await userEvent.click(
      updateBar(el)!.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!,
    );
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    return { el, c, reload, answer };
  }

  it("drops a pressed Reload when the box is reset before the request it waited for is answered", async () => {
    const fake = fakeBox();
    const { el, reload, answer } = await reloadPressedWithHandOverOut(fake);
    fake.box.setup = true;
    await fake.router.probeNow();
    await flush(el);
    expect(updateBar(el)).toBeNull();
    answer();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    fake.box.setup = false;
    await fake.router.probeNow();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });

  it("drops a pressed Reload when the device is refused before the request it waited for is answered", async () => {
    const fake = fakeBox();
    const { el, c, reload, answer } = await reloadPressedWithHandOverOut(fake);
    fake.box.deviceRefused = true;
    emit(c, "device-unauthorized");
    await vi.waitFor(() => expect(enrol(el)).not.toBeNull());
    answer();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads an idle till held by the join screen once its device has joined", async () => {
    const fake = fakeBox();
    fake.box.deviceRefused = true;
    const reload = vi.fn();
    const el = await mountOnBox(fake, reload);
    await vi.waitFor(() => expect(enrol(el)).not.toBeNull());
    fake.box.build = "new";
    await fake.router.probeNow();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).toBeNull();
    fake.box.deviceRefused = false;
    emit(enrol(el)!, "enrolled");
    await vi.waitFor(() => expect(enrol(el)).toBeNull());
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("takes the bar a signed-in till showed off the screen when its device is then refused", async () => {
    const fake = fakeBox();
    const reload = vi.fn();
    const el = await mountOnBox(fake, reload);
    const c = await toCounter(el);
    fake.box.build = "new";
    await fake.router.probeNow();
    await flush(el);
    expect(updateBar(el)).not.toBeNull();
    fake.box.deviceRefused = true;
    emit(c, "device-unauthorized");
    await vi.waitFor(() => expect(enrol(el)).not.toBeNull());
    await flush(el);
    expect(updateBar(el)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("own card payment and idle sign-out (A532)", () => {
  afterEach(() => vi.useRealTimers());

  async function waiting(pay: unknown, overrides: Record<string, unknown> = {}) {
    const { el } = await mountApp(
      {
        getTill: vi.fn().mockResolvedValue({
          ...till,
          inactivityTimeoutSeconds: 300,
          cardProvider: "simulator",
          activeReaders: [],
        }),
        pay,
        ...overrides,
      },
      { sessionActivity: new SessionActivity() },
    );
    const c = await toCounter(el);
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    emit(c, "pointerdown");
    c.store.addProduct(c.products[0]!, "1");
    await el.updateComplete;
    emit(c, "collect-card", { simulationOutcome: "captured" });
    await vi.advanceTimersByTimeAsync(0);
    return { el, c };
  }

  it.each(["declined", "network_unavailable", "timeout"])(
    "restarts the full idle time after %s",
    async (outcome) => {
      let answer!: (value: unknown) => void;
      const { el } = await waiting(
        vi.fn(
          () =>
            new Promise((resolve) => {
              answer = resolve;
            }),
        ),
      );
      await vi.advanceTimersByTimeAsync(300_001);
      expect(privateState<string>(el, "operatorName")).toBe("Ana");
      answer({ outcome });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(299_999);
      expect(privateState<string>(el, "operatorName")).toBe("Ana");
      await vi.advanceTimersByTimeAsync(1);
      expect(privateState<string>(el, "operatorName")).toBe("");
    },
  );

  it("locks after ten minutes of a stuck own reader request and ignores its late capture", async () => {
    let answer!: (value: unknown) => void;
    const { el } = await waiting(
      vi.fn(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      ),
    );
    await vi.advanceTimersByTimeAsync(599_999);
    expect(privateState<string>(el, "operatorName")).toBe("Ana");
    await vi.advanceTimersByTimeAsync(1);
    expect(privateState<string>(el, "operatorName")).toBe("");
    answer({
      outcome: "captured",
      ticket: {
        ...saleResult,
        tender: { method: "card", charged: "3.00", tip: "0.00", reference: null },
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(ticket(el)).toBeNull();
    expect(lock(el)).not.toBeNull();
  });

  it("does not reset a new operator's idle time when the departed operator's card answer arrives", async () => {
    let answer!: (value: unknown) => void;
    const { el } = await waiting(
      vi.fn(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      ),
    );
    await vi.advanceTimersByTimeAsync(600_000);
    expect(privateState<string>(el, "operatorName")).toBe("");
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(privateState<string>(el, "operatorName")).toBe("Bea");
    await vi.advanceTimersByTimeAsync(200_000);
    answer({
      outcome: "captured",
      ticket: {
        ...saleResult,
        tender: { method: "card", charged: "3.00", tip: "0.00", reference: null },
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(ticket(el)).toBeNull();
    await vi.advanceTimersByTimeAsync(100_000);
    expect(privateState<string>(el, "operatorName")).toBe("");
  });

  it("restarts idle sign-out when the reader request throws", async () => {
    let refuse!: (error: unknown) => void;
    const { el } = await waiting(
      vi.fn(
        () =>
          new Promise((_resolve, reject) => {
            refuse = reject;
          }),
      ),
    );
    await vi.advanceTimersByTimeAsync(300_001);
    expect(privateState<string>(el, "operatorName")).toBe("Ana");
    refuse({ code: "device.forbidden_action", status: 403 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(privateState<string>(el, "operatorName")).toBe("");
  });

  it("locks normally while no card request is running", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 300 }),
    });
    const c = await toCounter(el);
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    emit(c, "pointerdown");
    await vi.advanceTimersByTimeAsync(300_000);
    expect(privateState<string>(el, "operatorName")).toBe("");
    expect(lock(el)).not.toBeNull();
  });

  it("retains the signed-in operator and shows the captured receipt after the idle time passes at the reader", async () => {
    let answer!: (result: unknown) => void;
    const pay = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountApp(
      {
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, inactivityTimeoutSeconds: 300, cardProvider: "simulator" }),
        pay,
      },
      { sessionActivity: new SessionActivity() },
    );
    const c = await toCounter(el);
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    // Start a fresh idle period on the same clock that the reader wait advances.
    emit(c, "pointerdown");
    c.store.addProduct(c.products[0]!, "1");
    await el.updateComplete;
    emit(c, "collect-card", {});
    await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(300_001);
    expect(privateState<string>(el, "operatorName")).toBe("Ana");
    expect(lock(el)).toBeNull();
    answer({
      outcome: "captured",
      ticket: {
        ...saleResult,
        tender: { method: "card", charged: "3.00", tip: "0.00", reference: null },
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
    await vi.advanceTimersByTimeAsync(299_999);
    expect(privateState<string>(el, "operatorName")).toBe("Ana");
    await vi.advanceTimersByTimeAsync(1);
    expect(privateState<string>(el, "operatorName")).toBe("");
  });
});

it.each([
  ["till", "till-counter-screen"],
  ["phone-portrait", "till-floor-screen"],
] as const)(
  "boots the %s POS presentation without canvas configuration",
  async (formFactor, screen) => {
    const { el } = await mountApp(
      {
        getTill: vi.fn().mockResolvedValue(till),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: "fixed-device", name: "Fixed", formFactor: "pos" }),
      },
      { smallScreen: formFactor === "phone-portrait" },
    );
    await flush(el);
    expect(lock(el)).not.toBeNull();
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    expect(el.shadowRoot!.querySelector(screen)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-shell")).not.toBeNull();
  },
);

it.each([["till", "floor", "till-floor-screen"]] as const)(
  "navigates the fixed %s primary screen to %s",
  async (_formFactor, destination, tag) => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      listZones: vi.fn().mockResolvedValue([{ ...floorZone, id: "look-zone" }]),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "fixed-device", name: "Fixed", formFactor: "pos" }),
    });
    await toCounter(el);
    const fixedShell = el.shadowRoot!.querySelector("till-shell")!;
    await openAllZones(fixedShell);
    const rooms = () =>
      el
        .shadowRoot!.querySelector("till-floor-screen")!
        .shadowRoot!.querySelectorAll<HTMLElement>("[data-floor-overview-zone]");
    await vi.waitFor(() => expect(rooms()).toHaveLength(1));
    await userEvent.click(rooms()[0]!);
    await flush(el);
    const screen = el.shadowRoot!.querySelector(tag);
    expect(screen).not.toBeNull();
    expect(location.pathname).toBe(`/app/tabs/${destination}/zone/look-zone`);
  },
);

it.each(["phone-portrait"] as const)(
  "puts the narrow Floor controls at the bottom on a %s",
  async (formFactor) => {
    const priorViewport = [innerWidth, innerHeight] as const;
    await page.viewport(390, 844);
    try {
      const { el } = await mountApp(
        {
          getTill: vi.fn().mockResolvedValue(till),
          getDeviceIdentity: vi
            .fn()
            .mockResolvedValue({ deviceId: "fixed-device", name: "Fixed", formFactor: "pos" }),
        },
        { smallScreen: formFactor === "phone-portrait" },
      );
      await toCounter(el);
      const fixedShell = el.shadowRoot!.querySelector("till-shell")!;
      await vi.waitFor(() =>
        expect(fixedShell.shadowRoot!.querySelector("[data-floor-bar] > button")).not.toBeNull(),
      );
      expect(fixedShell.shadowRoot!.querySelectorAll<HTMLButtonElement>(".tab")).toHaveLength(0);
      openTestTable(el);
      await flush(el);
      const screen = el.shadowRoot!.querySelector("till-table-order-screen") as HTMLElement & {
        embedded: boolean;
      };
      expect(screen).not.toBeNull();
      expect(screen.embedded).toBe(true);
      expect(location.pathname).toBe("/app/tabs/floor");
    } finally {
      await page.viewport(...priorViewport);
    }
  },
);

it.each(["phone-portrait"] as const)(
  "signs in on the Floor, not a table-less order page, after a reload on a %s's order",
  async (formFactor) => {
    history.replaceState(null, "", "/app/tabs/order");
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    try {
      const { el } = await mountApp(
        {
          getTill: vi.fn().mockResolvedValue(till),
          getDeviceIdentity: vi
            .fn()
            .mockResolvedValue({ deviceId: "fixed-device", name: "Fixed", formFactor: "pos" }),
        },
        { smallScreen: formFactor === "phone-portrait" },
      );
      await toCounter(el);
      expect(el.shadowRoot!.querySelector("till-table-order-screen")).toBeNull();
      expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
      expect(location.pathname).toBe("/app/tabs/floor");
      expect(push).not.toHaveBeenCalled();
      expect(replace).toHaveBeenCalled();
    } finally {
      push.mockRestore();
      replace.mockRestore();
    }
  },
);

it("opens the till frame after the PIN is accepted while the menu read waits", async () => {
  const session = { personId: "p1", permissions: [], locale: null };
  let acceptPin!: (value: typeof session) => void;
  let answerOffers!: (value: ZoneOffers) => void;
  const { el } = await mountApp({
    listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]),
    login: vi.fn(() => new Promise<typeof session>((resolve) => (acceptPin = resolve))),
    listDefaultZoneOffers: vi.fn(
      () => new Promise<ZoneOffers>((resolve) => (answerOffers = resolve)),
    ),
  });
  await flush(el);
  const screen = lock(el)!;
  screen
    .shadowRoot!.querySelector<HTMLElement>('wt-button.operator-button[data-person="p1"]')!
    .click();
  await screen.updateComplete;
  const pad = screen.shadowRoot!.querySelector("till-numeric-pad")!;
  await (pad as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  await userEvent.keyboard("1234");
  await screen.updateComplete;
  screen.shadowRoot!.querySelector<HTMLElement>(".submit")!.click();
  await flush(el);
  expect(lock(el)).toBe(screen);
  expect(screen.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim()).toBe(
    t("login.signing_in"),
  );

  acceptPin(session);
  await flush(el);
  expect(api.listDefaultZoneOffers).toHaveBeenCalledOnce();
  expect(lock(el)).toBeNull();
  expect(shell(el)).not.toBeNull();
  expect(counter(el)).toBeNull();

  answerOffers(zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-counter"));
  await flush(el);
  expect(lock(el)).toBeNull();
  expect(counter(el)).not.toBeNull();
});

it.each([
  ["till", "order", "floor", "till-floor-screen"],
  ["till", "retired-custom", "counter", "till-counter-screen"],
  ["phone-portrait", "counter", "floor", "till-floor-screen"],
  ["phone-portrait", "kitchen", "floor", "till-floor-screen"],
] as const)(
  "replaces an unavailable %s URL screen %s with %s",
  async (formFactor, stale, home, tag) => {
    history.replaceState(null, "", `/app/tabs/${stale}`);
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    try {
      const { el } = await mountApp(
        {
          getTill: vi.fn().mockResolvedValue(till),
          getDeviceIdentity: vi
            .fn()
            .mockResolvedValue({ deviceId: "fixed-device", name: "Fixed", formFactor: "pos" }),
        },
        { smallScreen: formFactor === "phone-portrait" },
      );
      await toCounter(el);
      expect(el.shadowRoot!.querySelector(tag)).not.toBeNull();
      expect(location.pathname).toBe(`/app/tabs/${home}`);
      expect(push).not.toHaveBeenCalled();
      expect(replace).toHaveBeenCalled();
    } finally {
      push.mockRestore();
      replace.mockRestore();
    }
  },
);

it("direct Kitchen mounts the configured station and omits the sign-in header", async () => {
  const board = { stations: [] };
  const getDeviceStationScreen = vi.fn().mockResolvedValue(board);
  const { el } = await mountApp({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      formFactor: "kds",
      capabilities: [],
    }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "fixed-kds",
      name: "Kitchen",
      formFactor: "kds",
      kitchenScreens: [kitchenScreen("station")],
    }),
    getDeviceStationScreen,
  });
  await flush(el);
  expect(lock(el)).toBeNull();
  const fixedShell = el.shadowRoot!.querySelector("till-shell")!;
  expect(fixedShell).not.toBeNull();
  expect(fixedShell.shadowRoot!.querySelector("header")).toBeNull();
  expect(el.shadowRoot!.querySelector("till-station-screen")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("till-kitchen-screen-notice")).toBeNull();
  expect(el.shadowRoot!.querySelectorAll("till-lock-screen")).toHaveLength(0);
  expect(getDeviceStationScreen).toHaveBeenCalledTimes(1);
});

it("a kitchen station screen offers no Log in even when staff are listed", async () => {
  const identity = {
    deviceId: "staff-kitchen",
    name: "Kitchen",
    formFactor: "kds",
    profileId: "original-kitchen",
    kitchenScreens: [kitchenScreen("station")],
  };
  const getDeviceIdentity = vi.fn().mockResolvedValue(identity);
  const getDeviceStationScreen = vi.fn().mockResolvedValue({ stations: [] });
  const listStaff = vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]);
  const { el } = await mountApp({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      formFactor: "kds",
      capabilities: [],
    }),
    getDeviceIdentity,
    getDeviceStationScreen,
    listStaff,
  });
  await flush(el);
  const rosterReads = () =>
    listStaff.mock.calls.flatMap(([options], index) =>
      (options as { everyone?: boolean } | undefined)?.everyone === true
        ? []
        : [listStaff.mock.invocationCallOrder[index]!],
    );
  const noSignIn = () => {
    expect(el.shadowRoot!.querySelector("till-station-screen")).not.toBeNull();
    expect(el.shadowRoot!.querySelectorAll("till-lock-screen")).toHaveLength(0);
    const boardRead = getDeviceStationScreen.mock.invocationCallOrder.at(-1)!;
    expect(rosterReads().filter((order) => order > boardRead)).toEqual([]);
  };
  noSignIn();

  getDeviceIdentity.mockResolvedValue({ ...identity, profileId: "other-kitchen" });
  emit(el.shadowRoot!.querySelector("till-station-screen")!, "kitchen-screen-changed", {
    from: "station",
  });
  await vi.waitFor(() => expect(getDeviceIdentity).toHaveBeenCalledTimes(2));
  await flush(el);
  noSignIn();
});

it("keeps a kitchen pass as a device board when its profile admits staff", async () => {
  const { el } = await mountApp({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      formFactor: "kds",
      capabilities: [],
    }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "staff-pass",
      name: "Pass",
      formFactor: "kds",
      profileId: "pass-profile",
      kitchenScreens: [kitchenScreen("pass")],
    }),
    listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ana" }]),
  });
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-pass-screen")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("till-lock-screen")).toBeNull();
});

it("opens the profile starting screen in the sign-in history entry", async () => {
  history.replaceState(null, "", "/");
  const push = vi.spyOn(history, "pushState");
  try {
    const { el } = await mountApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, formFactor: "pos", startingScreen: "show-schedule" }),
      listMyShifts: vi.fn().mockResolvedValue([]),
      listMySwaps: vi.fn().mockResolvedValue([]),
    });
    await toCounter(el);
    expect(counter(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-schedule-screen")).not.toBeNull();
    expect(location.pathname).toBe("/app/tabs/counter/view/schedule");
    expect(push).not.toHaveBeenCalled();
  } finally {
    push.mockRestore();
  }
});

it.each([
  [["take-cash"], false],
  [["take-cash", "take-orders"], true],
] as const)(
  "fixed Floor lets today's plan change only with take-orders (%j)",
  async (capabilities, can) => {
    const { el } = await mountApp(
      {
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos", capabilities }),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: "floor-device", formFactor: "pos" }),
      },
      { smallScreen: true },
    );
    await toCounter(el);
    const floor = el.shadowRoot!.querySelector<HTMLElement & { canChangeToday: boolean }>(
      "till-floor-screen",
    )!;
    expect(floor).not.toBeNull();
    expect(floor.canChangeToday).toBe(can);
  },
);

it.each(["phone-portrait"] as const)(
  "fixed embedded Order on %s keeps its note, groups, stations, diet and receipt languages",
  async (formFactor) => {
    const receiptLanguages = ["es-ES", "ca-ES"];
    const groups = [
      {
        courseIds: [],
        id: "g-1",
        position: 1,
        state: "held",
        firedAt: null,
        remindAt: null,
        lineIds: [],
        summary: "",
      },
    ];
    const stations = [
      {
        id: "bar",
        name: "Bar",
        displayOrder: 0,
        isDefault: true,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "default",
      },
      {
        id: "grill",
        name: "Grill",
        displayOrder: 1,
        isDefault: false,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "open",
      },
    ];
    const { el } = await mountApp(
      {
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos", receiptLanguages }),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: "order-device", formFactor: "pos" }),
        getDeviceZones: vi
          .fn()
          .mockResolvedValue(deviceZonesFixture(undefined, ["look-zone"], null)),
      },
      { smallScreen: formFactor === "phone-portrait" },
    );
    await toCounter(el, ["payment.take"]);
    const party = {
      id: "v-1",
      revision: 3,
      guestCount: 2,
      state: "open",
      name: null,
      displayName: "Table 4",
      openingBillId: "wo-1",
      outstanding: "0.00",
      billCount: 1,
      tableIds: [],
      unsentDrafts: [],
      reminder: null,
      kitchenNote: { scope: { partyId: "v-1" }, note: "No peanuts", revision: 4, ownerRevision: 3 },
    } satisfies TableParty;
    openTestTable(el);
    await flush(el);
    Object.assign(el, {
      tabGroups: groups,
      stations,
      selectedFilters: { diets: ["vegetarian"], exclude: {} },
      orderParty: party,
      activeTabId: "wo-1",
    });
    await flush(el);
    const order = el.shadowRoot!.querySelector<
      HTMLElement & {
        embedded: boolean;
        canSettle: boolean;
        groups: unknown;
        stations: unknown;
        selectedFilters: { diets: string[]; exclude: object };
        receiptLanguages: string[];
        kitchenNote: string | null;
        kitchenNoteRevision: number;
        counterZoneId: string;
      }
    >("till-table-order-screen")!;
    expect(order).not.toBeNull();
    expect(order.embedded).toBe(true);
    expect(order.canSettle).toBe(true);
    expect(order.selectedFilters).toEqual({ diets: ["vegetarian"], exclude: {} });
    expect(order.groups).toBe(groups);
    expect(order.stations).toBe(stations);
    expect(order.receiptLanguages).toBe(receiptLanguages);
    expect(order.kitchenNote).toBe("No peanuts");
    expect(order.kitchenNoteRevision).toBe(4);
    expect(order.counterZoneId).toBe("zone-counter");
  },
);

const retirementLookScreens = [
  { name: "till-order", formFactor: "pos", screen: "floor", tag: "till-table-order-screen" },
  { name: "counter", formFactor: "pos", screen: "counter", tag: "till-counter-screen" },
  { name: "counter-long", formFactor: "pos", screen: "counter", tag: "till-counter-screen" },
  { name: "counter-waiting", formFactor: "pos", screen: "counter", tag: "till-counter-screen" },
  { name: "till-floor", formFactor: "pos", screen: "floor", tag: "till-floor-screen" },
  {
    name: "phone-floor",
    formFactor: "pos",
    smallScreen: true,
    screen: "floor",
    tag: "till-floor-screen",
  },
  {
    name: "phone-order",
    formFactor: "pos",
    smallScreen: true,
    screen: "order",
    tag: "till-table-order-screen",
  },
  {
    name: "kitchen-station",
    formFactor: "kds",
    screen: "kitchen",
    tag: "till-station-screen",
    kind: "station",
  },
  {
    name: "kitchen-pass",
    formFactor: "kds",
    screen: "kitchen",
    tag: "till-pass-screen",
    kind: "pass",
  },
  {
    name: "kitchen-monitor",
    formFactor: "kds",
    screen: "kitchen",
    tag: "till-pass-screen",
    kind: "pass_monitor",
  },
  {
    name: "kitchen-unselected",
    formFactor: "kds",
    screen: "kitchen",
    tag: "till-kitchen-screen-notice",
  },
] as const;

for (const locale of ["en-GB", "es-ES"] as const)
  for (const theme of ["light", "dark"] as const)
    for (const width of [390, 1280] as const)
      it.each(retirementLookScreens)(
        `A182 LOOK primary $name (${locale}, ${theme}, ${width})`,
        async (view) => {
          const previousLocale = currentLocale();
          try {
            await page.viewport(width, 844);
            const kind = "kind" in view ? view.kind : undefined;
            const dish: TillProduct = {
              ...coffee,
              customerName: { en: "Coffee for the guest", es: "House coffee" },
              kitchenName: "COFFEE KITCHEN",
            };
            const api = stubApi({
              getTill: vi.fn().mockResolvedValue({
                ...till,
                locale,
                formFactor: view.formFactor,
                capabilities: [
                  ...till.capabilities,
                  "take-cash",
                  "take-orders",
                  "hand-over-orders",
                ],
              }),
              getDeviceIdentity: vi.fn().mockResolvedValue({
                deviceId: "a182-look",
                name: "Kitchen",
                formFactor: view.formFactor,
                kitchenScreens: kind === undefined ? [] : [kitchenScreen(kind)],
              }),
              listDefaultZoneOffers: vi
                .fn()
                .mockResolvedValue(
                  zoneOffers({ menus: [defaultMenu], products: [dish] }, "zone-counter"),
                ),
              getFloorPlan: vi
                .fn()
                .mockResolvedValue({ zoneId: "look-zone", revision: 0, savedAt: null, tables: [] }),
              listCounterWaiting: vi.fn().mockResolvedValue(
                view.name === "counter-waiting"
                  ? [
                      {
                        items: [],
                        id: "waiting",
                        orderNumber: 11,
                        label: "Ana",
                        zoneId: "zone-counter",
                        status: "settled",
                        openedAt: "2026-10-16T10:00:00Z",
                        readyAt: null,
                        settledAt: "2026-10-16T10:01:00Z",
                        collectedAt: null,
                        total: "7.80",
                        counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
                        canHandOver: true,
                        serviceMode: null,
                        movableDishes: [],
                      },
                    ]
                  : [],
              ),
              getDeviceStationScreen: vi.fn().mockResolvedValue({
                stations: [
                  {
                    id: "st-1",
                    name: "Kitchen",
                    available: true,
                    today: {
                      open: true,
                      isDefault: true,
                      byHand: null,
                      sendsTo: null,
                      why: "open",
                    },
                    queue: [],
                    notices: [],
                    printersDown: [],
                  },
                ],
              }),
              getDevicePassBoard: vi
                .fn()
                .mockResolvedValue({ board: passBoard(), stations: [], zones: null }),
              getDevicePassMonitorBoard: vi
                .fn()
                .mockResolvedValue({ board: passBoard(), stations: [], zones: null }),
              listIncomingDepartmentTransfers: vi.fn(async () => ({
                receiving: false,
                count: 0,
                requests: [],
              })),
              listDepartmentSentTransfers: vi.fn(async () => ({ requests: [] })),
              readLiveEvents: vi.fn(
                (
                  _types: readonly string[],
                  _onEvent: unknown,
                  { signal }: { signal?: AbortSignal },
                ) =>
                  new Promise<void>((resolve) => {
                    if (signal?.aborted) resolve();
                    else signal?.addEventListener("abort", () => resolve(), { once: true });
                  }),
              ),
            });
            const { el, host } = await mountWidget<TillApp>(
              "till-app",
              { api, smallScreen: "smallScreen" in view },
              theme,
            );
            await flush(el);
            if (view.formFactor !== "kds") {
              expect(lock(el)).not.toBeNull();
              emit(lock(el)!, "logged-in", {
                personId: "p1",
                displayName: "Ana",
                permissions: ["payment.take"],
              });
              await flush(el);
              if (view.screen === "order") openTestTable(el, "look-table");
              else emit(shell(el)!, "screen-select", { screen: view.screen });
              await flush(el);
            }
            Object.assign(el, {
              zones: [
                {
                  id: "look-zone",
                  name: "Terrace",
                  displayOrder: 0,
                  active: true,
                  hasPlan: false,
                  layoutSetName: null,
                  layoutDue: null,
                  serviceMode: "table_tab",
                  closesAt: null,
                  closed: false,
                },
              ],
              tables: [
                {
                  id: "look-table",
                  label: "Table 4",
                  shortName: "Table 4",
                  zoneId: "look-zone",
                  state: "free",
                  hasOpenTab: false,
                  condition: "free",
                  pendingDeliveries: 0,
                  pendingToServe: 0,
                  readyToServe: 0,
                  timingBand: "fresh",
                  nextReservation: null,
                  today: null,
                  party: null,
                  signals: [],
                },
              ],
            });
            if (view.screen === "order" || view.name === "till-order")
              Object.assign(el, {
                orderParty: {
                  id: "look-party",
                  revision: 3,
                  guestCount: 2,
                  state: "open",
                  name: null,
                  displayName: "Table 4",
                  openingBillId: "look-bill",
                  outstanding: "0.00",
                  billCount: 1,
                  tableIds: ["look-table"],
                  unsentDrafts: [],
                  reminder: null,
                  kitchenNote: {
                    scope: { partyId: "look-party" },
                    note: "No peanuts / No nuts",
                    revision: 4,
                    ownerRevision: 3,
                  },
                },
                ...(view.name === "till-order" ? { drill: { kind: "table-order" } } : {}),
                activeTabId: "look-bill",
                tableProducts: [dish],
                tableMenus: servedMenus([defaultMenu], []),
                tableService: {
                  open: true,
                  zoneOpen: true,
                  periodName: null,
                  periodOccurrenceKey: null,
                  keepOpen: null,
                  closedZoneName: null,
                },
              });
            setLocale(locale);
            await flush(el);
            const screen = el.shadowRoot!.querySelector<
              HTMLElement & { updateComplete: Promise<unknown> }
            >(view.tag);
            expect(screen).not.toBeNull();
            await screen!.updateComplete;
            if (view.name === "counter-long") {
              for (let index = 0; index < 18; index++)
                counter(el)!.store.addProduct(
                  { ...dish, id: `dish-${index}`, name: `Coffee ${index + 1}` },
                  "1",
                );
              await counter(el)!.updateComplete;
              expect(counter(el)!.store.lines).toHaveLength(18);
            }
            if (view.name === "counter-waiting") {
              const floor = counter(el)!.shadowRoot!.querySelector("till-counter-floor")!;
              await floor.updateComplete;
              expect(floor.shadowRoot!.querySelector("till-counter-waiting")).not.toBeNull();
            }
            const shellRoot = shell(el)!.shadowRoot!;
            if (view.name === "counter-long") {
              expect(shellRoot.querySelector("[data-floor-bar][data-with-menu]")).not.toBeNull();
              expect(shellRoot.querySelector("[data-floor-zone-chooser]")).toBeNull();
              expect(shellRoot.querySelector("[data-view-toggle]")).toBeNull();
              expect(shellRoot.querySelectorAll(".tab")).toHaveLength(0);
              const basket = counter(el)!.shadowRoot!.querySelector("till-basket")!;
              await basket.updateComplete;
              const top = basket.shadowRoot!.querySelector("wt-top-bar")!;
              await top.updateComplete;
              expect(top.shadowRoot!.querySelector('wt-icon[name="home"]')).toBeNull();
            } else if (view.screen === "order" || view.name === "till-order") {
              expect(shellRoot.querySelector("header")).toBeNull();
              expect(screen!.shadowRoot!.querySelector("[data-order-top-bar]")).not.toBeNull();
            } else if (view.formFactor === "kds") {
              expect(shellRoot.querySelector("header")).toBeNull();
            } else {
              expect(shellRoot.querySelector("[data-floor-bar][data-with-menu]")).not.toBeNull();
              expect(shellRoot.querySelectorAll(".tab")).toHaveLength(0);
              expect(shell(el)!.counterZones).toHaveLength(1);
              if (view.screen === "counter")
                expect(shellRoot.querySelector("[data-view-toggle]")).toBeNull();
            }
            if (view.name === "kitchen-monitor")
              expect((screen as unknown as { monitor: boolean }).monitor).toBe(true);
            await new Promise((resolve) => requestAnimationFrame(resolve));
            expect(window.innerWidth).toBe(width);
            expect(host.getAttribute("data-theme")).toBe(theme);
            const paint = getComputedStyle(host);
            console.info(
              "A182 LOOK",
              JSON.stringify({
                screen: view.name,
                locale,
                theme,
                width: window.innerWidth,
                background: paint.backgroundColor,
                text: paint.getPropertyValue("--wt-color-text").trim(),
              }),
            );
            expect(paint.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
            expect(paint.getPropertyValue("--wt-color-text").trim()).not.toBe("");
            if (view.screen === "order" || view.name === "till-order")
              expect((screen as unknown as { kitchenNote: string }).kitchenNote).toBe(
                "No peanuts / No nuts",
              );
            if (view.screen === "floor" && view.name !== "till-order")
              expect(screen!.shadowRoot!.textContent).toContain("Table 4");
            await page.screenshot({
              path: `../__screenshots__/a182-primary/${view.name}-${locale}-${theme}-${width}.png`,
            });
            if (view.name === "counter-long") {
              screen!.shadowRoot!.querySelector("till-tender-pay")!.scrollIntoView();
              await page.screenshot({
                path: `../__screenshots__/a182-primary/${view.name}-${locale}-${theme}-${width}-bottom.png`,
              });
            }
          } finally {
            setLocale(previousLocale);
            await page.viewport(1280, 768);
          }
        },
      );

const retirementActionLooks = (["en-GB", "es-ES"] as const).flatMap((locale) =>
  (["light", "dark"] as const).flatMap((theme) =>
    [390, 1280].map((width) => ({ locale, theme, width })),
  ),
);
it.each(retirementActionLooks)(
  "A182 LOOK Find bill receipt and Back $locale $theme $width",
  async ({ locale, theme, width }) => {
    const previous = currentLocale();
    try {
      await page.viewport(width, 844);
      const client = stubApi({
        getTill: vi.fn().mockResolvedValue({ ...till, locale }),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage()),
        listTransactions: vi
          .fn()
          .mockResolvedValue({ ...listPage([transactionRow()]), dates: resolvedDates }),
        getTransactionReceipt: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
        getBillBalance: vi
          .fn()
          .mockResolvedValue(balanceOf({ status: "settled", outstanding: "0.00", total: "0.00" })),
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
        getDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
      });
      const { el, host } = await mountWidget<TillApp>("till-app", { api: client }, theme);
      await toCounter(el);
      setLocale(locale);
      await flush(el);
      await navigate(el, "Bills");
      await flush(el);
      const screen =
        el.shadowRoot!.querySelector<
          import("./screens/till-find-bill-screen.js").TillFindBillScreen
        >("till-find-bill-screen")!;
      expect(screen).not.toBeNull();
      await screen.updateComplete;
      expect(window.innerWidth).toBe(width);
      expect(getComputedStyle(host).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      await page.screenshot({
        path: `../__screenshots__/a182-find/${locale}-${theme}-${width}-find.png`,
      });
      emit(screen, "find-transaction-open", {
        row: transactionRow({ saleId: "sale-filed", workingOrderId: "wo-filed" }),
      });
      await flush(el);
      await ticket(el)!.updateComplete;
      expect(ticket(el)!.result.invoiceNumber).toBe("F-0001");
      await userEvent.click(
        ticket(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=reprint]")!,
      );
      await flush(el);
      expect(ticket(el)!.shadowRoot!.querySelector("[data-print-again]")).not.toBeNull();
      await page.screenshot({
        path: `../__screenshots__/a182-find/${locale}-${theme}-${width}-receipt.png`,
      });
      await userEvent.keyboard("{Escape}");
      const back = panelBackButton(
        ticket(el)!.shadowRoot!.querySelector<HTMLElement>("[data-back-to-find-bill]")!,
      );
      expect(back).not.toBeNull();
      await userEvent.click(back);
      await flush(el);
      expect(ticket(el)).toBeNull();
      expect(screen.active).toBe(true);
      await page.screenshot({
        path: `../__screenshots__/a182-find/${locale}-${theme}-${width}-back.png`,
      });
    } finally {
      setLocale(previous);
      await page.viewport(1280, 768);
    }
  },
);

describe("Counter kitchen views", () => {
  it.each([true, false])(
    "gates direct and restored till Kitchen on the profile (%s)",
    async (allowed) => {
      history.replaceState(null, "", "/app/tabs/counter/view/station");
      const { el } = await mountApp({
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: allowed ? [kitchenScreen("station")] : [],
        }),
      });
      const c = await toCounter(el);
      expect(el.shadowRoot!.querySelector("till-station-screen") !== null).toBe(allowed);
      emit(c, "show-station");
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-station-screen") !== null).toBe(allowed);
    },
  );
});

describe("A1208 a retrieved counter order's portions", () => {
  const toast: TillProduct = { ...coffee, id: "tostada", name: "Toast", unitPrice: "2.50" };
  const menu = zoneOffers({ menus: [defaultMenu], products: [coffee, toast] }, "zone-counter");
  const coffeeOffer = "menu-item-cafe-0";
  const ids = ["l1", "l2", "l3"];
  const held = (revision = 4) => ({
    zoneId: null,
    kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 0 },
    id: "wo-1",
    expectedEdit: null,
    orderNumber: 5,
    label: null,
    revision,
    discounts: [],
    lines: ids.map((id) => ({
      workingOrderLineId: id,
      menuItemId: coffeeOffer,
      quantity: "1.000",
    })),
  });
  const listedLine = (id: string, lineNo: number) => ({
    id,
    lineNo,
    stationId: "bar",
    changesAfterSending: null,
    movable: true,
    name: "Coffee",
    productId: "cafe",
    parentProductId: null,
    parentLineNo: null,
    quantity: "1.000",
    priceQuantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "1.50",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: null,
    groupId: null,
    note: null,
    listId: null,
    menuItemId: coffeeOffer,
    portion: true,
  });
  const summary = (hasPayments: boolean) => ({
    zoneId: null,
    items: [],
    id: "wo-1",
    orderNumber: 5,
    label: null,
    counts: {},
    total: "4.50",
    outstanding: hasPayments ? "3.00" : "4.50",
    hasPayments,
    partyId: null,
    openedAt: "2026-10-29T12:00:00.000Z",
    signals: [],
  });

  async function retrieved(overrides: Record<string, unknown> = {}, placed = false) {
    const updateWorkingOrder = vi.fn(async (_id: string, request: { revision: number }) => ({
      revision: request.revision + 1,
    }));
    const mounted = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(menu)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(held()),
      retrievePlacedOrder: vi.fn().mockResolvedValue(held()),
      getBillBalance: vi.fn(async (workingOrderId: string) => ({
        workingOrderId,
        status: "open",
        total: "4.50",
        received: "1.50",
        reserved: "0.00",
        outstanding: "3.00",
        overpaid: "0.00",
        tips: "0.00",
        payments: [],
      })),
      getTabLines: vi
        .fn()
        .mockResolvedValue({ revision: 4, lines: ids.map((id, i) => listedLine(id, i + 1)) }),
      updateWorkingOrder,
      ...overrides,
    });
    const c = await toCounter(mounted.el);
    emit(c, placed ? "pay-waiting-order" : "retrieve-order", { id: "wo-1" });
    await flush(mounted.el);
    return { el: mounted.el, c, updateWorkingOrder };
  }
  /** What the tender panel asks before it takes a payment: the counter's dead-end question. */
  const askBeforeTender = (c: TillCounterScreen) =>
    emit(c.shadowRoot!.querySelector("till-tender-pay")!, "check-before-tender", {
      resolve: () => undefined,
    });
  const sentLines = (update: ReturnType<typeof vi.fn>) =>
    (
      update.mock.calls[0]![1] as { lines: { workingOrderLineId?: string; quantity: string }[] }
    ).lines.map((line) => [line.workingOrderLineId, line.quantity]);

  it("shows three identical stored portions as one row of three", async () => {
    const { c } = await retrieved();
    expect(c.store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
      ["Coffee", "3"],
    ]);
  });

  it.each([false, true])(
    "shows a retrieved sent dish's recorded declaration (placed: %s)",
    async (placed) => {
      const { c } = await retrieved(
        {
          getTabLines: vi.fn().mockResolvedValue({
            revision: 4,
            lines: ids.map((id, i) => ({
              ...listedLine(id, i + 1),
              sentAt: "2026-11-12T08:00:00Z",
              nutrition: { allergens: { milk: {} }, dietaryDeclarations: ["halal"] },
            })),
          }),
        },
        placed,
      );
      expect(c.stage).toBe(placed ? "collect" : "order");
      const basket =
        c.shadowRoot!.querySelector<import("./widgets/basket.js").TillBasket>("till-basket")!;
      if (placed) {
        expect(c.storedLines).toBeNull();
        expect(basket.readOnly).toBe(true);
        expect(basket.shadowRoot!.querySelector("[data-comp-line]")).toBeNull();
      }
      basket.openLineDetails(c.store.lines[0]!);
      await basket.updateComplete;
      const picker =
        basket.shadowRoot!.querySelector<import("./widgets/modifier-picker.js").TillModifierPicker>(
          "till-modifier-picker",
        )!;
      await picker.updateComplete;
      expect(picker.shadowRoot!.textContent).toContain(t("allergens.recorded_when_sent"));
      expect(picker.shadowRoot!.textContent).toContain(t("allergens.contains"));
    },
  );

  it.each([undefined, "Later"])("parks without saving lines when the name is %s", async (label) => {
    const rename = vi.fn().mockResolvedValue({ revision: 5 });
    const { el, c, updateWorkingOrder } = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValue({ ...held(), label: "Later", billName: "Riley" }),
      setWorkingOrderLabel: rename,
    });
    emit(c, "park-order", { label });
    await flush(el);
    expect(updateWorkingOrder).not.toHaveBeenCalled();
    expect(rename).toHaveBeenCalledTimes(label === undefined ? 0 : 1);
  });

  it("saves a row raised to four as its three portions, the last carrying the added dish", async () => {
    const rename = vi.fn().mockResolvedValue({ revision: 6 });
    const { el, c, updateWorkingOrder } = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce({ ...held(), label: "Later", billName: "Riley" })
        .mockResolvedValue({ ...held(5), label: "Later", billName: "Riley" }),
      setWorkingOrderLabel: rename,
    });
    c.store.setLineQuantity(0, "4");
    emit(c, "park-order", { label: "Later" });
    await flush(el);
    expect(sentLines(updateWorkingOrder)).toEqual([
      ["l1", "1"],
      ["l2", "1"],
      ["l3", "2"],
    ]);
    expect(rename).toHaveBeenCalledWith("wo-1", {
      expectedEdit: null,
      label: "Later",
      revision: 5,
    });
  });

  it("saves a row lowered to two as its first two portions, leaving the last out", async () => {
    const { el, c, updateWorkingOrder } = await retrieved();
    c.store.setLineQuantity(0, "2");
    emit(c, "park-order", { label: "Later" });
    await flush(el);
    expect(sentLines(updateWorkingOrder)).toEqual([
      ["l1", "1"],
      ["l2", "1"],
    ]);
  });

  it("shows each portion as its own row on an order the held list says holds money", async () => {
    const { c } = await retrieved({
      listWorkingOrders: vi.fn().mockResolvedValue([summary(true)]),
    });
    expect(c.store.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
      ["l1", "1"],
      ["l2", "1"],
      ["l3", "1"],
    ]);
  });

  it("still folds an order when only another order on the held list holds money", async () => {
    const { c } = await retrieved({
      listWorkingOrders: vi.fn().mockResolvedValue([{ ...summary(true), id: "wo-2" }]),
    });
    expect(c.store.lines.map((line) => line.quantity)).toEqual(["3"]);
  });

  it("places what is left after a dead-end answer removes the row, saving no member of it", async () => {
    const placing = zoneOffers(
      { menus: [defaultMenu], products: [coffee, toast] },
      "zone-counter",
      "ticket_then_pay",
    );
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Coffee",
          quantity: "3",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [],
    });
    const { el, c, updateWorkingOrder } = await retrieved({
      getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(placing)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(placing),
      askSaleDeadEnds,
      placeOrder: vi.fn(() => new Promise(() => {})),
    });
    c.store.addProduct(
      c.products.find((product) => product.id === "tostada")!,
      "1",
    );
    emit(c, "place-order");
    await flush(el);
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("remove", { detail: { key: "0" } }));
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);

    expect(sentLines(updateWorkingOrder)).toEqual([[undefined, "1"]]);
  });

  it("asks about dead ends with the row as one line, and applies each answer to its own row", async () => {
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "1",
          name: "Toast",
          quantity: "1",
          stationId: "grill",
          stationName: "Grill",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const { el, c } = await retrieved({
      askSaleDeadEnds,
      recordSale: vi.fn(() => new Promise(() => {})),
    });
    c.store.addProduct(
      c.products.find((product) => product.id === "tostada")!,
      "1",
    );
    askBeforeTender(c);
    await flush(el);

    const asked = askSaleDeadEnds.mock.calls[0]![0] as {
      lines: { workingOrderLineId?: string; quantity: string }[];
    };
    expect(asked.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
      ["l1", "3"],
      [undefined, "1"],
    ]);
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "1", stationId: "kitchen" } }));
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(c.store.lines.map((line) => [line.product.name, line.quantity, line.makeAt])).toEqual([
      ["Coffee", "3", undefined],
      ["Toast", "1", "kitchen"],
    ]);
  });

  it("removes the dish a dead-end answer names, never the row before it", async () => {
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "1",
          name: "Toast",
          quantity: "1",
          stationId: "grill",
          stationName: "Grill",
          why: "closed",
        },
      ],
      stations: [],
    });
    const { el, c } = await retrieved({
      askSaleDeadEnds,
      recordSale: vi.fn(() => new Promise(() => {})),
    });
    c.store.addProduct(
      c.products.find((product) => product.id === "tostada")!,
      "1",
    );
    askBeforeTender(c);
    await flush(el);

    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("remove", { detail: { key: "1" } }));
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(c.store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
      ["Coffee", "3"],
    ]);
  });

  describe("after a save that keeps the basket", () => {
    const four = ["l1", "l2", "l3", "l4"];
    /** The first reads answer three portions; every later one the four the save left stored. */
    const reads = (later: () => Promise<unknown> = async () => undefined) => ({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(held())
        .mockImplementation(async () => {
          await later();
          return {
            ...held(5),
            lines: four.map((id) => ({
              workingOrderLineId: id,
              menuItemId: coffeeOffer,
              quantity: "1.000",
            })),
          };
        }),
      getTabLines: vi
        .fn()
        .mockResolvedValueOnce({ revision: 4, lines: ids.map((id, i) => listedLine(id, i + 1)) })
        .mockResolvedValue({ revision: 5, lines: four.map((id, i) => listedLine(id, i + 1)) }),
    });
    const lastSent = (update: ReturnType<typeof vi.fn>) =>
      (
        update.mock.calls.at(-1)![1] as {
          lines: { workingOrderLineId?: string; quantity: string }[];
        }
      ).lines.map((line) => [line.workingOrderLineId, line.quantity]);
    const refusedPlace = (el: TillApp, c: TillCounterScreen) => {
      emit(c, "place-order");
      return flush(el);
    };
    const twoBaskets = () => {
      const savedReads = reads();
      return {
        ...savedReads,
        listWorkingOrders: vi.fn().mockResolvedValue([{ ...summary(false), id: "wo-2" }]),
        retrieveWorkingOrder: vi.fn((id: string) =>
          id === "wo-2"
            ? Promise.resolve({
                ...held(1),
                id: "wo-2",
                kitchenNote: { ...held(1).kitchenNote, scope: { workingOrderId: "wo-2" } },
                discounts: [],
                lines: [
                  {
                    workingOrderLineId: "t1",
                    menuItemId: "menu-item-tostada-0",
                    quantity: "1.000",
                    product: toast,
                  },
                ],
              })
            : savedReads.retrieveWorkingOrder(),
        ),
      };
    };
    async function moveToOtherBasket(el: TillApp, c: TillCounterScreen) {
      emit(c, "retrieve-order", { id: "wo-2" });
      await flush(el);
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      expect(question.open).toBe(true);
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await flush(el);
      expect(c.store.id).toBe("wo-2");
      expect(c.store.revision).toBe(1);
      expect(c.store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
        ["Toast", "1"],
      ]);
    }

    it("leaves a newer basket alone when a save sent from an earlier one answers late", async () => {
      let answerSave!: (value: { revision: number }) => void;
      const updateWorkingOrder = vi.fn(
        () =>
          new Promise<{ revision: number }>((resolve) => {
            answerSave = resolve;
          }),
      );
      const { el, c } = await retrieved({
        ...twoBaskets(),
        updateWorkingOrder,
        placeOrder: vi.fn().mockRejectedValue({ code: "place.refused" }),
      });
      c.store.setLineQuantity(0, "4");
      emit(c, "place-order");
      await vi.waitFor(() => expect(answerSave).toBeTypeOf("function"));
      await moveToOtherBasket(el, c);
      answerSave({ revision: 5 });
      await flush(el);
      expect(c.store.id).toBe("wo-2");
      expect(c.store.revision).toBe(1);
      expect(c.store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
        ["Toast", "1"],
      ]);
    });

    it.each(["placement", "payment"])(
      "leaves a newer basket alone when a %s save is refused late",
      async (action) => {
        let rejectSave!: (error: { code: string }) => void;
        const refuseLate = vi.fn(
          () =>
            new Promise<{ revision: number }>((_resolve, reject) => {
              rejectSave = reject;
            }),
        );
        const { el, c } = await retrieved({
          ...twoBaskets(),
          ...(action === "placement"
            ? { updateWorkingOrder: refuseLate }
            : { recordSale: refuseLate }),
        });
        c.store.setLineQuantity(0, "4");
        if (action === "placement") emit(c, "place-order");
        else emit(c, "confirm-payment", { method: "cash", amount: "10" });
        await vi.waitFor(() => expect(rejectSave).toBeTypeOf("function"));
        await moveToOtherBasket(el, c);
        rejectSave({ code: "working_order.out_of_date" });
        await flush(el);
        expect(c.store.id).toBe("wo-2");
        expect(c.store.revision).toBe(1);
        expect(c.store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
          ["Toast", "1"],
        ]);
        expect(banner(el)?.textContent ?? "").not.toContain(t("held.changed_elsewhere"));
      },
    );

    it.each(["cash", "reader"])(
      "shows the earlier basket's receipt when its %s payment completes after switching baskets",
      async (method) => {
        let finish!: () => void;
        const payment = new Promise<void>((resolve) => (finish = resolve));
        const recordSale = vi.fn<TillApi["recordSale"]>(async () => {
          await payment;
          return saleResult;
        });
        const pay = vi.fn<TillApi["pay"]>(async () => {
          await payment;
          return { outcome: "captured", ticket: saleResult };
        });
        const { el, c } = await retrieved({ ...twoBaskets(), recordSale, pay });
        c.store.setLineQuantity(0, "4");
        if (method === "cash") emit(c, "confirm-payment", { method: "cash", amount: "10" });
        else emit(c, "collect-card", {});
        await vi.waitFor(() => expect(method === "cash" ? recordSale : pay).toHaveBeenCalledOnce());
        const lines =
          method === "cash" ? recordSale.mock.calls[0]![0] : pay.mock.calls[0]![0].lines;
        expect(lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
          ["l1", "1"],
          ["l2", "1"],
          ["l3", "2"],
        ]);
        await moveToOtherBasket(el, c);

        finish();
        await flush(el);

        expect(ticket(el)?.result).toEqual(saleResult);
        expect(c.store.id).toBe("wo-2");
        expect(c.store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
          ["Toast", "1"],
        ]);
      },
    );

    it.each(["cash", "reader"])(
      "shows the filed receipt when a closed order refuses a %s payment edit",
      async (method) => {
        const closed = vi.fn().mockRejectedValue({ code: "working_order.not_open" });
        const getBillBalance = vi.fn().mockResolvedValue({ status: "settled" });
        const getFiledTicket = vi.fn().mockResolvedValue(saleResult);
        const { el, c } = await retrieved({
          recordSale: closed,
          pay: closed,
          getBillBalance,
          getFiledTicket,
        });
        c.store.setLineQuantity(0, "4");
        if (method === "cash") emit(c, "confirm-payment", { method: "cash", amount: "10" });
        else emit(c, "collect-card", {});
        await flush(el);

        expect(closed).toHaveBeenCalledOnce();
        expect(getFiledTicket).toHaveBeenCalledWith("wo-1");
        expect(ticket(el)?.result).toEqual(saleResult);
      },
    );

    it("names every stored portion in the next save, the ones the first save added included", async () => {
      const { el, c, updateWorkingOrder } = await retrieved({
        ...reads(),
        placeOrder: vi.fn().mockRejectedValue({ code: "place.refused" }),
      });
      c.store.setLineQuantity(0, "4");
      await refusedPlace(el, c);
      expect(updateWorkingOrder).toHaveBeenCalledOnce();
      expect(c.store.lines.map((line) => line.quantity)).toEqual(["4"]);

      c.store.setLineQuantity(0, "5");
      emit(c, "park-order", { label: "Later" });
      await flush(el);
      expect(updateWorkingOrder).toHaveBeenCalledTimes(2);
      expect(updateWorkingOrder.mock.calls[1]![1]).toMatchObject({ revision: 5 });
      expect(lastSent(updateWorkingOrder)).toEqual([
        ["l1", "1"],
        ["l2", "1"],
        ["l3", "1"],
        ["l4", "2"],
      ]);
    });

    it("holds the basket when the order cannot be read back, and saves nothing more from it", async () => {
      const placeOrder = vi.fn();
      const { el, c, updateWorkingOrder } = await retrieved({
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(held())
          .mockRejectedValue(new TypeError("Failed to fetch")),
        placeOrder,
      });
      c.store.setLineQuantity(0, "4");
      await refusedPlace(el, c);
      expect(banner(el)!.textContent).toBe(t("held.reread_failed"));
      expect(placeOrder).not.toHaveBeenCalled();
      expect(c.store.editsLocked).toBe(true);

      emit(c, "park-order", { label: "Later" });
      await flush(el);
      expect(updateWorkingOrder).toHaveBeenCalledOnce();
    });

    /** The order parked on the terrace, which alone offers the coffee; the counter offers only the
     * tostada. The terrace's offer cannot be read once `terraceUnreadable` is set. */
    let terraceUnreadable = false;
    const inTerrace = () => {
      terraceUnreadable = false;
      const counterOnly = zoneOffers({ menus: [defaultMenu], products: [toast] }, "zone-counter");
      const terrace = zoneOffers({ menus: [defaultMenu], products: [coffee] }, "zone-terrace");
      const saved = reads();
      return {
        ...saved,
        retrieveWorkingOrder: vi.fn(async () => ({
          ...(await saved.retrieveWorkingOrder()),
          zoneId: "zone-terrace",
        })),
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(counterOnly)),
        listDefaultZoneOffers: vi.fn().mockResolvedValue(counterOnly),
        listZoneOffers: vi.fn(async (zoneId: string) => {
          if (zoneId !== "zone-terrace") return counterOnly;
          if (terraceUnreadable) throw new TypeError("Failed to fetch");
          return terrace;
        }),
        placeOrder: vi.fn().mockRejectedValue({ code: "place.refused" }),
      };
    };

    it("judges the order read back against the offer of the area it is in, not the counter's", async () => {
      const { el, c } = await retrieved(inTerrace());
      expect(c.store.lines.map((line) => [line.quantity, line.notOffered])).toEqual([
        ["3", undefined],
      ]);
      c.store.setLineQuantity(0, "4");
      await refusedPlace(el, c);
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
      expect(c.store.lines.map((line) => [line.portionLineIds, line.notOffered])).toEqual([
        [four, undefined],
      ]);
      expect(c.store.editsLocked).toBe(false);
    });

    it("holds the basket as it was when the offer of the order's area cannot be read back", async () => {
      const { el, c, updateWorkingOrder } = await retrieved(inTerrace());
      terraceUnreadable = true;
      c.store.setLineQuantity(0, "4");
      await refusedPlace(el, c);
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
      expect(banner(el)!.textContent).toBe(t("held.reread_failed"));
      expect(c.store.lines.map((line) => [line.quantity, line.notOffered])).toEqual([
        ["4", undefined],
      ]);
      expect(c.store.editsLocked).toBe(true);

      emit(c, "park-order", { label: "Later" });
      await flush(el);
      expect(updateWorkingOrder).toHaveBeenCalledOnce();
    });

    it("takes the order unfolded and goes on when only its lines cannot be read back", async () => {
      const placeOrder = vi.fn().mockRejectedValue({ code: "place.refused" });
      const { el, c } = await retrieved({
        ...reads(),
        getTabLines: vi
          .fn()
          .mockResolvedValueOnce({ revision: 4, lines: ids.map((id, i) => listedLine(id, i + 1)) })
          .mockRejectedValue(new TypeError("Failed to fetch")),
        placeOrder,
      });
      c.store.setLineQuantity(0, "4");
      await refusedPlace(el, c);
      expect(placeOrder).toHaveBeenCalledOnce();
      expect(c.store.editsLocked).toBe(false);
      expect(c.store.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual(
        four.map((id) => [id, "1"]),
      );
    });

    it("reads nothing back after a save that only left a portion out", async () => {
      const retrieveWorkingOrder = vi.fn().mockResolvedValue(held());
      // Unlisted lines are not folded, so each portion is its own row.
      const { el, c, updateWorkingOrder } = await retrieved({
        retrieveWorkingOrder,
        getTabLines: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        placeOrder: vi.fn().mockRejectedValue({ code: "place.refused" }),
      });
      expect(c.store.lines.map((line) => line.quantity)).toEqual(["1", "1", "1"]);
      c.store.removeLine(2);
      await refusedPlace(el, c);
      expect(lastSent(updateWorkingOrder)).toEqual([
        ["l1", "1"],
        ["l2", "1"],
      ]);
      expect(retrieveWorkingOrder).toHaveBeenCalledOnce();
    });

    it("keeps an edit locked out while the order is read back", async () => {
      let answer!: () => void;
      const { el, c } = await retrieved({
        ...reads(() => new Promise<void>((resolve) => (answer = resolve))),
        placeOrder: vi.fn().mockRejectedValue({ code: "place.refused" }),
      });
      c.store.setLineQuantity(0, "4");
      const placing = refusedPlace(el, c);
      await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
      expect(c.store.editsLocked).toBe(true);
      c.store.setLineQuantity(0, "9");
      expect(c.store.lines.map((line) => line.quantity)).toEqual(["4"]);
      answer();
      await placing;
      await flush(el);
      expect(c.store.editsLocked).toBe(false);
      expect(c.store.lines.map((line) => line.portionLineIds)).toEqual([four]);
    });
  });
});
