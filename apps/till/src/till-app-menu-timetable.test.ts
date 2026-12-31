import { answeredPartyAllergy } from "../test/answered-party-allergy.js";
import { appRefusals } from "../test/order-refusal.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  quantityButton,
  cleanupWidgets,
  draftServer,
  mountWidget,
  openTillMore,
  startCounterBasket,
  resizeTestWindow,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import { resized } from "./screens/till-table-order-screen.test-helpers.js";
import { menuBoxName } from "./widgets/menu-switcher.test-helpers.js";
import type { CapabilityFlag } from "./layout.js";
import { menuOfferToTillProduct } from "./api/menu-api.js";
import type { MenuState, TillApi } from "./api/client.js";
import type { TillSaleResult } from "./api/payments-api.js";
import type { ServiceZoneSummary, TillMenuOffer, ZoneOffers } from "./api/menu-api.js";
import { DEFAULT_HOME_ORDER } from "@waitron/shared";

interface Menu {
  id: string;
  name: string;
  product: string;
}
/** The refusal the app reads out as an alert: the red line in an order's foot, or its box. */
const alertShown = (el: Element) =>
  appRefusals(el).find((refusal) => refusal.matches('[role="alert"]')) ?? null;
const BREAKFAST: Menu = { id: "breakfast", name: "Morning menu", product: "Toast" };
const LUNCH: Menu = { id: "lunch", name: "Midday menu", product: "Lunch special" };
const DINNER: Menu = { id: "dinner", name: "Evening menu", product: "Croquettes" };

const unit = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: "unit-each",
  name: { es: "unidad", en: "unit" },
  abbreviation: { es: "ud", en: "ea" },
  precision: 0,
  hardwareUnit: null,
};

function offer(menu: Menu): TillMenuOffer {
  return {
    id: `offer-${menu.id}`,
    menuId: menu.id,
    productId: menu.product,
    grossPrice: null,
    unitPrice: "3.00",
    available: true,
    image: null,
    description: null,
    menuName: menu.name,
    placements: [[]],
    name: menu.product,
    customerName: { es: menu.product },
    kitchenName: menu.product,
    unit,
    category: null,
    allergens: null,
    diet: null,
    dietOverride: null,
    dietaryDeclarations: [],
    courseId: null,
    offeredModifiers: [],
    variants: [],
  } satisfies TillMenuOffer;
}

const zone = (id: string, name: string): ServiceZoneSummary => ({
  id,
  name,
  departmentId: "department-restaurant",
  departmentName: "Restaurant",
  serviceMode: "prepay",
});
const ZONES = [zone("zone-barra", "Bar"), zone("zone-terraza", "Terrace")];

function offers(
  zoneId: string,
  menus: Menu[],
  defaultMenuId: string,
  serviceMode: ZoneOffers["context"]["serviceMode"] = "prepay",
): ZoneOffers {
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
      zoneId,
      departmentId: "department-restaurant",
      serviceMode,
    },
    defaultMenuId,
    menus: menus.map((menu) => ({
      id: menu.id,
      name: menu.name,
      isDefault: menu.id === defaultMenuId,
      orderable: true,
      endedPeriodName: null,
      audience: "customer",
      versionId: "v1",
      structure: {
        members: [
          { kind: "product" as const, menuItemId: `offer-${menu.id}`, productId: menu.product },
        ],
      },
      home: {
        shortcuts: [],
        order: DEFAULT_HOME_ORDER,
      },
    })),
    offers: menus.map(offer),
    zones: ZONES,
  };
}

const BAR_OFFERS = offers("zone-barra", [BREAKFAST, LUNCH], "breakfast");
const TERRACE_OFFERS = offers("zone-terraza", [DINNER, LUNCH, BREAKFAST], "dinner");

function state(menus: Menu[], defaultMenuId?: string): MenuState & { defaultMenuId?: string } {
  return {
    service: {
      open: true,
      zoneOpen: true,
      periodName: null,
      periodOccurrenceKey: "fixture-period-1",
      keepOpen: null,
      closedZoneName: null,
    },
    menus: menus.map((menu) => ({
      menuId: menu.id,
      versionId: "v1",
      orderable: true,
      endedPeriodName: null,
    })),
    unavailable: { products: [], optionLabels: [] },
    ...(defaultMenuId === undefined ? {} : { defaultMenuId }),
  };
}

const saleResult: TillSaleResult = {
  receiptTrim: {},
  venueAddress: [],
  receiptSettings: { printAddress: false },
  orderLabel: null,
  orderNumber: 1,
  invoiceNumber: "F-0001",
  issuedAt: "2026-10-05T10:00:00.000Z",
  total: "3.00",
  vatBreakdown: [{ rate: "21", base: "2.48", tax: "0.52" }],
  lines: [{ descriptions: { "es-ES": "Toast" }, quantity: "1", gross: "3.00" }],
  tender: { method: "cash", change: "17.00" },
  qr: "https://example.test/vf",
};

const tableFormFactor = "pos" as const;

const till = {
  locale: "en-GB",
  invoiceLocale: "es-ES",
  venueName: "Casa Delgado",
  nif: "B12345678",
  orderFlow: "prepay" as const,
  courses: [],
  cardProvider: "none" as const,
  tipsEnabled: false,
  tipRates: ["5", "10", "15"],
  formFactor: "pos",
  capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[],
  inactivityTimeoutSeconds: null,
  nodeId: "n1",
  servers: [],
};

let drafts: ReturnType<typeof draftServer>;
let api: Record<string, ReturnType<typeof vi.fn>>;

function stubApi(overrides: Record<string, unknown> = {}) {
  return {
    getDeviceZones: vi
      .fn()
      .mockResolvedValue(
        deviceZonesFixture(["zone-barra", "zone-terraza"], ["z1", "zone-comedor"]),
      ),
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
    getLocales: vi.fn().mockResolvedValue({ locales: [], venueDefault: "es-ES" }),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
    }),
    listStaff: vi.fn().mockResolvedValue([]),
    listDefaultZoneOffers: vi.fn(async () => BAR_OFFERS),
    listZoneOffers: vi.fn(async (zoneId: string) =>
      zoneId === "zone-terraza" ? TERRACE_OFFERS : BAR_OFFERS,
    ),
    menuState: vi.fn(async (zoneId: string) =>
      zoneId === "zone-terraza" ? state([DINNER, LUNCH, BREAKFAST]) : state([BREAKFAST, LUNCH]),
    ),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    recordSale: vi.fn().mockResolvedValue(saleResult),
    parkOrder: vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 5 }),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as Record<string, ReturnType<typeof vi.fn>>;
}

async function mountApp(overrides: Record<string, unknown> = {}, smallScreen = false) {
  api = stubApi(overrides);
  return mountWidget<TillApp>("till-app", { api: api as unknown as TillApi, smallScreen });
}

/** Settles awaited API promises (the real `setTimeout` is not faked) and Lit's render. */
async function flush(el: TillApp): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

/** One poll tick: only `setInterval` is faked, so every other wait in the app keeps real time. */
async function poll(el: TillApp): Promise<void> {
  vi.advanceTimersByTime(15_000);
  await flush(el);
}

function emit(source: Element, type: string, detail?: unknown): void {
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const lock = (el: TillApp) => el.shadowRoot!.querySelector<TillLockScreen>("till-lock-screen")!;
const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
const selected = (el: TillApp) => counter(el).selectedMenuId;

async function signIn(
  el: TillApp,
  personId = "p1",
  permissions: string[] = [],
  dashboardEnrolled?: true,
): Promise<void> {
  await flush(el);
  emit(lock(el), "logged-in", { personId, displayName: "Ana", permissions, dashboardEnrolled });
  await flush(el);
  await startCounterBasket(el);
}

async function signInAgain(el: TillApp, personId = "p1"): Promise<void> {
  emit(counter(el), "logout");
  await flush(el);
  await signIn(el, personId);
}

/** Adds the counter's product from `menu`, as a tap on its tile would. */
function add(el: TillApp, menu: Menu): void {
  const c = counter(el);
  c.store.addProduct(
    c.products.find((product) => product.productId === menu.product)!,
    "1",
  );
}

async function park(el: TillApp): Promise<void> {
  emit(counter(el), "park-order", {});
  await flush(el);
  await startCounterBasket(el);
}

beforeEach(() => {
  for (const key of Object.keys(localStorage))
    if (key.startsWith("waitron.zoneMenu.")) localStorage.removeItem(key);
  setLocale("en-GB");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  drafts = draftServer(() => ({ tabId: "wo-7", revision: 2, groups: [] }));
  drafts.bills.add("wo-7");
});
afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
});

describe("device and zone period memory", () => {
  const running = (menu: ZoneOffers, occurrence = "lunch-day-1") => ({
    ...menu,
    service: { ...menu.service, periodName: "Lunch", periodOccurrenceKey: occurrence },
  });
  /** The menu's own tiles: the Counter's custom item tile is no dish. */
  const names = (el: TillApp) =>
    [
      ...(counter(el)
        .shadowRoot!.querySelector("till-menu-browser")
        ?.shadowRoot!.querySelectorAll('.name:not([data-kind="custom_item"] *)') ?? []),
    ].map((node) => node.textContent?.trim());
  async function selectZone(el: TillApp, zoneId: string) {
    emit(counter(el), "counter-zone-selected", { zoneId });
    await flush(el);
  }
  async function pick(el: TillApp, id: string) {
    emit(counter(el), "menu-selected", { id });
    await flush(el);
  }
  const menuApi = () => ({
    listDefaultZoneOffers: vi.fn(async () => running(BAR_OFFERS)),
    listZoneOffers: vi.fn(async (id: string) =>
      running(id === "zone-terraza" ? TERRACE_OFFERS : BAR_OFFERS),
    ),
    menuState: vi.fn(async (id: string) => ({
      ...state(id === "zone-terraza" ? [DINNER, LUNCH, BREAKFAST] : [BREAKFAST, LUNCH]),
      service: running(BAR_OFFERS).service,
    })),
  });

  beforeEach(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("waitron.zoneMenu.")) localStorage.removeItem(key);
  });
  afterEach(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("waitron.zoneMenu.")) localStorage.removeItem(key);
  });

  it("restores a manual menu independently on each zone return", async () => {
    const { el } = await mountApp(menuApi());
    await signIn(el);
    await pick(el, "lunch");
    expect(names(el)).toEqual(["Lunch special"]);
    await selectZone(el, "zone-terraza");
    await pick(el, "breakfast");
    await selectZone(el, "zone-barra");
    expect(selected(el)).toBe("lunch");
    expect(names(el)).toEqual(["Lunch special"]);
    await selectZone(el, "zone-terraza");
    expect(selected(el)).toBe("breakfast");
    expect(names(el)).toEqual(["Toast"]);
  });

  it("starts every empty-order sign-in at the saved starting zone and shares its menu across operators", async () => {
    const { el } = await mountApp(menuApi());
    await signIn(el);
    await pick(el, "lunch");
    await selectZone(el, "zone-terraza");
    await pick(el, "breakfast");
    await signInAgain(el);
    expect(counter(el).selectedServiceZoneId).toBe("zone-barra");
    expect(names(el)).toEqual(["Lunch special"]);
    await signInAgain(el, "p2");
    expect(counter(el).selectedServiceZoneId).toBe("zone-barra");
    expect(names(el)).toEqual(["Lunch special"]);
  });

  it("restores the device menu after the app restarts without inheriting another device or profile", async () => {
    const { el } = await mountApp(menuApi());
    await signIn(el);
    await pick(el, "lunch");
    el.remove();
    const { el: reloaded } = await mountApp(menuApi());
    await signIn(reloaded, "p2");
    expect(names(reloaded)).toEqual(["Lunch special"]);
    reloaded.remove();
    const { el: other } = await mountApp({
      ...menuApi(),
      getDeviceIdentity: vi.fn(async () => ({
        deviceId: "other",
        name: "Other",
        formFactor: "pos",
      })),
    });
    await signIn(other);
    expect(names(other)).toEqual(["Toast"]);
    other.remove();
    const { el: profile } = await mountApp({
      ...menuApi(),
      getDeviceZones: vi.fn(async () => ({
        ...deviceZonesFixture(["zone-barra", "zone-terraza"]),
        profileId: "other-profile",
      })),
    });
    await signIn(profile);
    expect(names(profile)).toEqual(["Toast"]);
  });

  it("expires a manual menu on a new occurrence even with the same name, versions and default", async () => {
    let current = running(BAR_OFFERS);
    const { el } = await mountApp({
      ...menuApi(),
      listZoneOffers: vi.fn(async () => current),
      menuState: vi.fn(async () => ({
        ...state([BREAKFAST, LUNCH], "breakfast"),
        service: current.service,
      })),
    });
    await signIn(el);
    await pick(el, "lunch");
    current = running(BAR_OFFERS, "lunch-day-2");
    await poll(el);
    expect(api.listZoneOffers).toHaveBeenCalledWith("zone-barra");
    expect(selected(el)).toBe("breakfast");
    expect(names(el)).toEqual(["Toast"]);
  });

  it("defers the new occurrence selection until the basket clears while retaining its original price", async () => {
    let current = running(BAR_OFFERS);
    const { el } = await mountApp({
      ...menuApi(),
      listZoneOffers: vi.fn(async () => current),
      menuState: vi.fn(async () => ({
        ...state([BREAKFAST, LUNCH], "breakfast"),
        service: current.service,
      })),
    });
    await signIn(el);
    await pick(el, "lunch");
    add(el, LUNCH);
    current = running(BAR_OFFERS, "lunch-day-2");
    await poll(el);
    expect(selected(el)).toBe("lunch");
    expect(
      counter(el).store.lines.map((line) => [
        line.product.productId,
        line.quantity,
        line.product.unitPrice,
      ]),
    ).toEqual([["Lunch special", "1", "3.00"]]);
    await park(el);
    expect(counter(el).store.lineCount).toBe(0);
    expect(selected(el)).toBe("breakfast");
    expect(names(el)).toEqual(["Toast"]);
  });

  it.each([false, true])(
    "keeps an existing basket's zone across operators even when its new scope refuses offers: %s",
    async (refused) => {
      const { el } = await mountApp(menuApi());
      await signIn(el);
      await selectZone(el, "zone-terraza");
      add(el, DINNER);
      const before = counter(el).store.lines.map((line) => [
        line.product.productId,
        line.quantity,
        line.product.unitPrice,
      ]);
      if (refused) {
        api.getDeviceZones.mockResolvedValue(deviceZonesFixture(["zone-barra"]));
        api.listZoneOffers.mockRejectedValue({ code: "service_zone.not_allowed" });
      }
      api.parkOrder.mockRejectedValueOnce({ code: "service_zone.closed" });
      await signInAgain(el, "p2");
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(counter(el).selectedServiceZoneId).toBe("zone-terraza");
      expect(
        counter(el).store.lines.map((line) => [
          line.product.productId,
          line.quantity,
          line.product.unitPrice,
        ]),
      ).toEqual(before);
      expect(api.setServiceZone).toHaveBeenLastCalledWith("zone-terraza");
      expect(api.recordSale).not.toHaveBeenCalled();
      if (refused) {
        counter(el).store.addProduct(menuOfferToTillProduct(offer(DINNER), "v1"), "1");
        expect(
          counter(el).store.lines.map((line) => [
            line.product.productId,
            line.quantity,
            line.product.unitPrice,
          ]),
        ).toEqual(before);
        expect(names(el)).toEqual([]);
      }
    },
  );

  it("keeps the visible grid and menu list through a boundary until the basket is held", async () => {
    let current = running(BAR_OFFERS);
    const { el } = await mountApp({
      ...menuApi(),
      listZoneOffers: vi.fn(async () => current),
      menuState: vi.fn(async () => ({
        ...state(current.menus.map((menu) => ({ id: menu.id, name: menu.name, product: "" }))),
        defaultMenuId: current.defaultMenuId,
        service: current.service,
      })),
    });
    await signIn(el);
    await pick(el, "lunch");
    add(el, LUNCH);
    const store = counter(el).store;
    const orderId = store.id;
    const laterLunch = { ...LUNCH, product: "Afternoon sandwich" };
    current = running(offers("zone-barra", [DINNER, laterLunch], "dinner"), "afternoon");
    await poll(el);
    expect(names(el)).toEqual(["Lunch special"]);
    expect(counter(el).menus.map((menu) => menu.id)).toEqual(["breakfast", "lunch"]);
    expect(store.id).toBe(orderId);
    expect(
      store.lines.map((line) => [line.product.productId, line.quantity, line.product.unitPrice]),
    ).toEqual([["Lunch special", "1", "3.00"]]);
    await park(el);
    expect(store.lineCount).toBe(0);
    expect(selected(el)).toBe("dinner");
    expect(names(el)).toEqual(["Croquettes"]);
    expect(counter(el).menus.map((menu) => menu.id)).toEqual(["dinner", "lunch"]);
  });

  it("loads a boundary skipped during a real card request before the next empty order", async () => {
    let current = running(BAR_OFFERS);
    let answer!: (value: { outcome: "captured"; ticket: TillSaleResult }) => void;
    const payment = new Promise<{ outcome: "captured"; ticket: TillSaleResult }>((resolve) => {
      answer = resolve;
    });
    const pay = vi.fn<TillApi["pay"]>(() => payment);
    const cancelCardPayment = vi.fn();
    const { el } = await mountApp({
      ...menuApi(),
      pay,
      cancelCardPayment,
      listZoneOffers: vi.fn(async () => current),
      menuState: vi.fn(async () => ({
        ...state(current.menus.map((menu) => ({ id: menu.id, name: menu.name, product: "" }))),
        defaultMenuId: current.defaultMenuId,
        service: current.service,
      })),
    });
    await signIn(el);
    await pick(el, "lunch");
    add(el, LUNCH);
    const store = counter(el).store;
    const orderId = store.id;
    emit(counter(el), "collect-card", { readerId: "reader-1" });
    await flush(el);
    expect(pay).toHaveBeenCalledOnce();
    const submitted = structuredClone(pay.mock.calls[0]);
    current = running(offers("zone-barra", [DINNER], "dinner"), "afternoon");
    await poll(el);
    expect(names(el)).toEqual(["Lunch special"]);
    expect(store.id).toBe(orderId);
    expect(
      store.lines.map((line) => [line.product.productId, line.quantity, line.product.unitPrice]),
    ).toEqual([["Lunch special", "1", "3.00"]]);
    expect(pay.mock.calls).toEqual([submitted]);
    expect(submitted?.[0]).toMatchObject({ id: orderId, readerId: "reader-1" });
    expect(cancelCardPayment).not.toHaveBeenCalled();
    answer({ outcome: "captured", ticket: saleResult });
    await payment;
    await flush(el);
    emit(counter(el), "new-sale");
    await flush(el);
    expect(store.lineCount).toBe(0);
    await startCounterBasket(el);
    expect(selected(el)).toBe("dinner");
    expect(names(el)).toEqual(["Croquettes"]);
    expect(pay).toHaveBeenCalledOnce();
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(cancelCardPayment).not.toHaveBeenCalled();
  });

  it("keeps old grid prices and live unavailability until an unchanged default is safe to show", async () => {
    let current = running(BAR_OFFERS);
    let unavailable: string[] = [];
    const { el } = await mountApp({
      ...menuApi(),
      listZoneOffers: vi.fn(async () => current),
      menuState: vi.fn(async () => ({
        service: current.service,
        defaultMenuId: current.defaultMenuId,
        menus: current.menus.map((menu) => ({
          menuId: menu.id,
          versionId: menu.versionId,
          orderable: menu.orderable,
          endedPeriodName: menu.endedPeriodName,
        })),
        unavailable: { products: unavailable, optionLabels: [] },
      })),
    });
    await signIn(el);
    add(el, BREAKFAST);
    const store = counter(el).store;
    const refusals: unknown[] = [];
    store.on("refused", (value) => refusals.push(value));
    current = {
      ...running(BAR_OFFERS, "afternoon"),
      menus: BAR_OFFERS.menus.map((menu) => ({ ...menu, versionId: "v2" })),
      offers: BAR_OFFERS.offers.map((item) => ({ ...item, unitPrice: "4.00" })),
    };
    await poll(el);
    expect(counter(el).products.map((product) => product.unitPrice)).toEqual(["3.00", "3.00"]);
    expect(el.shadowRoot!.querySelector("till-basket-refresh-dialog")).not.toBeNull();
    store.setLineQuantity(0, "2");
    expect(store.lines.map((line) => [line.quantity, line.product.unitPrice])).toEqual([
      ["1", "3.00"],
    ]);
    expect(refusals).toEqual([{ code: "menu_period.not_running" }]);
    unavailable = ["Toast"];
    await poll(el);
    expect(counter(el).products.find((product) => product.productId === "Toast")?.available).toBe(
      false,
    );
    expect(store.lines[0]?.blocked).toBe("unavailable");
    await park(el);
    expect(selected(el)).toBe("breakfast");
    expect(counter(el).products.map((product) => product.unitPrice)).toEqual(["4.00", "4.00"]);
  });

  it("recovers a deferred boundary offers read after its first safe-order read fails", async () => {
    let current = running(BAR_OFFERS);
    const { el } = await mountApp({
      ...menuApi(),
      listZoneOffers: vi.fn(async () => current),
      menuState: vi.fn(async () => ({
        ...state(current.menus.map((menu) => ({ id: menu.id, name: menu.name, product: "" }))),
        defaultMenuId: current.defaultMenuId,
        service: current.service,
      })),
    });
    await signIn(el);
    Object.assign(el, { submitting: true });
    current = running(offers("zone-barra", [DINNER], "dinner"), "afternoon");
    await poll(el);
    api.listZoneOffers.mockRejectedValueOnce(new TypeError("offline"));
    Object.assign(el, { submitting: false });
    await flush(el);
    expect(names(el)).toEqual(["Toast"]);
    await poll(el);
    expect(selected(el)).toBe("dinner");
    expect(names(el)).toEqual(["Croquettes"]);
    expect(counter(el).store.lineCount).toBe(0);
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(api.parkOrder).not.toHaveBeenCalled();
  });

  it("respects an explicit null default after memory expires instead of selecting the first menu", async () => {
    let current: ZoneOffers = running(BAR_OFFERS);
    const { el } = await mountApp({
      ...menuApi(),
      listZoneOffers: vi.fn(async () => current),
      menuState: vi.fn(async () => ({
        ...state([BREAKFAST, LUNCH]),
        defaultMenuId: current.defaultMenuId,
        service: current.service,
      })),
    });
    await signIn(el);
    await pick(el, "lunch");
    current = {
      ...running(BAR_OFFERS, "lunch-day-2"),
      defaultMenuId: null,
      menus: BAR_OFFERS.menus.map((menu) => ({ ...menu, isDefault: false })),
    };
    await poll(el);
    expect(selected(el)).toBe("");
    expect(names(el)).toEqual([]);
  });
});

describe("period service at the counter", () => {
  it("a poll that stops the running menu blocks its dish and holds Pay", async () => {
    const running = {
      ...BAR_OFFERS,
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Breakfast",
        periodOccurrenceKey: '["department","2026-10-12","Breakfast","08:00"]',
        keepOpen: null,
        closedZoneName: null,
      },
    };
    const { el } = await mountApp({ listDefaultZoneOffers: vi.fn(async () => running) });
    await signIn(el, "p1", ["order.custom_item"]);
    add(el, BREAKFAST);
    await flush(el);
    const expired = {
      ...running,
      defaultMenuId: null,
      menus: running.menus.map((menu) => ({
        ...menu,
        orderable: false,
        endedPeriodName: null,
        isDefault: false,
      })),
    };
    api.listZoneOffers.mockResolvedValue(expired);
    api.menuState.mockResolvedValue({
      ...state([BREAKFAST, LUNCH]),
      service: running.service,
      menus: state([BREAKFAST, LUNCH]).menus.map((menu) => ({
        ...menu,
        orderable: false,
        endedPeriodName: null,
      })),
    });
    await poll(el);
    const screen = counter(el);
    const grid = screen;
    expect(grid.shadowRoot!.querySelector("till-menu-browser")).toBeNull();
    expect(screen.shadowRoot!.querySelector("[data-last-orders-ended]")?.textContent?.trim()).toBe(
      "Nothing can be ordered now.",
    );
    expect(screen.store.lines[0]?.blocked).toBe("period_ended");
    const basket = grid.shadowRoot!.querySelector("till-basket")!;
    expect(basket.shadowRoot!.textContent).toContain("Not on sale now");
    emit(screen, "confirm-payment", { method: "cash", amount: "20" });
    await flush(el);
    expect(api.recordSale).not.toHaveBeenCalled();
    const tiles = screen.shadowRoot!.querySelectorAll<HTMLElement>('[data-kind="custom_item"]');
    expect(tiles).toHaveLength(1);
    tiles[0]!.click();
    await flush(el);
    expect(screen.shadowRoot!.querySelector("till-custom-item-dialog")).not.toBeNull();
  });

  it.each([
    [true, "venue.configure", true, "/opening-hours/view/year"],
    [false, "menu.manage", true, "/menus"],
    [true, "menu.manage", true, null],
    [false, "venue.configure", true, null],
    [true, "venue.configure", undefined, null],
    [false, "menu.manage", undefined, null],
  ] as const)(
    "closed with publication %s, permission %s, enrolled %s",
    async (published, permission, enrolled, path) => {
      const empty = offers("zone-barra", [], "");
      const closed = {
        ...empty,
        service: { ...empty.service, open: false, hasPublishedMenu: published },
      };
      const { el } = await mountApp({
        listDefaultZoneOffers: vi.fn(async () => closed),
        listZoneOffers: vi.fn(async () => closed),
      });
      await signIn(el, "p1", [permission], enrolled);
      const reason = counter(el).shadowRoot!.querySelector(".menu-reason")!;
      expect(reason.querySelector("p")?.textContent).toBe(
        published ? "Restaurant: closed." : "No menu is published.",
      );
      const link = reason.querySelector("wt-button")?.shadowRoot?.querySelector("a");
      if (path) {
        expect(link?.href).toBe(new URL(path, location.origin).href);
        expect(link?.target).toBe("_blank");
      } else expect(reason.querySelector("wt-button")).toBeNull();
    },
  );

  it("updates the empty zone when the first menu is published elsewhere", async () => {
    const empty = offers("zone-barra", [], "");
    const read = (hasPublishedMenu: boolean) => ({
      ...empty,
      service: { ...empty.service, hasPublishedMenu },
    });
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn(async () => read(false)),
      listZoneOffers: vi.fn(async () => read(false)),
    });
    await signIn(el, "p1", ["venue.configure", "menu.manage"], true);
    const reason = () => counter(el).shadowRoot!.querySelector(".empty-read-message")?.textContent;
    expect(reason()).toBe("No menu is published.");
    expect(
      counter(el)
        .shadowRoot!.querySelector(".menu-reason wt-button")
        ?.shadowRoot?.querySelector("a")?.pathname,
    ).toBe("/menus");
    api.listZoneOffers.mockResolvedValue(read(true));
    api.menuState.mockResolvedValue({ ...state([]), service: read(true).service });
    await poll(el);
    expect(reason()).toBe("No menu for this zone.");
    expect(counter(el).shadowRoot!.querySelector(".menu-reason wt-button")).toBeNull();
  });

  it("names the newly selected counter department when it is closed", async () => {
    const closed = {
      ...TERRACE_OFFERS,
      context: {
        ...TERRACE_OFFERS.context,
        departmentId: "department-deli",
        departmentName: "Deli",
      },
      service: {
        open: false,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      menus: TERRACE_OFFERS.menus.map((menu) => ({ ...menu, orderable: false })),
    };
    const { el } = await mountApp({ listZoneOffers: vi.fn(async () => closed) });
    await signIn(el);
    emit(counter(el), "counter-zone-selected", { zoneId: "zone-terraza" });
    await flush(el);
    expect(menuBoxName(counter(el).shadowRoot!.querySelector("till-menu-switcher")!)).toBe(
      "No menu on",
    );
    expect(counter(el).shadowRoot!.querySelector(".empty-read-message")?.textContent).toBe(
      "Deli: closed.",
    );
  });

  it("shows a failed offers read without claiming the department is closed", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    await signIn(el);
    expect(alertShown(el)).not.toBeNull();
    expect(counter(el).shadowRoot!.querySelector("[data-service-closed]")).toBeNull();
    expect(counter(el).shadowRoot!.querySelector("[data-service-period]")).toBeNull();
  });

  it.each(["en-GB", "es-ES"] as const)(
    "names a refused menu in one sentence (%s)",
    async (locale) => {
      const previousLocale = currentLocale();
      try {
        const { el } = await mountApp({
          recordSale: vi
            .fn()
            .mockRejectedValue({ code: "menu_period.not_running", menuId: "breakfast" }),
        });
        await signIn(el);
        setLocale(locale);
        add(el, BREAKFAST);
        await flush(el);
        emit(counter(el), "confirm-payment", { method: "cash", amount: "20" });
        await flush(el);
        expect(alertShown(el)?.textContent?.trim()).toBe(
          locale === "en-GB"
            ? "Morning menu is not available in the current period."
            : "Morning menu no está disponible en el periodo actual.",
        );
        expect(counter(el).store.lineCount).toBe(1);
      } finally {
        setLocale(previousLocale);
      }
    },
  );

  it("shows the initial closed department and refuses additions while retaining offers", async () => {
    await resizeTestWindow(390);
    const closed = {
      ...BAR_OFFERS,
      service: {
        open: false,
        closedOrder: { occurrenceKey: "dinner", mainMenuId: "lunch", menuIds: ["lunch"] },
        nextPeriod: { name: "Dinner", startsAt: "20:00", endsAt: "23:00" },
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      defaultMenuId: null,
      menus: BAR_OFFERS.menus.map((menu) => ({ ...menu, orderable: false, isDefault: false })),
    };
    const { el } = await mountApp({ listDefaultZoneOffers: vi.fn(async () => closed) });
    await signIn(el);
    expect(
      counter(el).shadowRoot!.querySelector("[data-draft-pane] .empty-read-message")?.textContent,
    ).toBe("Restaurant: closed, opens at 20:00.");
    expect(counter(el).shadowRoot!.querySelector(".menu-reason wt-button")).toBeNull();
    add(el, BREAKFAST);
    await flush(el);
    const screen = counter(el);
    expect(menuBoxName(screen.shadowRoot!.querySelector("till-menu-switcher")!)).toBe("No menu on");
    const grid = screen;
    expect(grid.shadowRoot!.querySelector("till-menu-browser")).toBeNull();
    expect(grid.shadowRoot!.querySelector("till-basket")).not.toBeNull();
    expect(screen.store.lines.map((line) => line.product.productId)).toEqual([]);
    expect(screen.products.map((product) => product.productId)).toEqual(["Toast", "Lunch special"]);
  });

  it("closes and reopens at a poll without losing the pending basket", async () => {
    await resizeTestWindow(390);
    const { el } = await mountApp();
    await signIn(el);
    add(el, BREAKFAST);
    await flush(el);
    const closed = {
      ...BAR_OFFERS,
      service: {
        open: false,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      defaultMenuId: null,
      menus: BAR_OFFERS.menus.map((menu) => ({ ...menu, isDefault: false, orderable: false })),
    };
    api.listZoneOffers.mockResolvedValue(closed);
    api.menuState.mockResolvedValue({
      ...state([BREAKFAST, LUNCH]),
      service: closed.service,
      defaultMenuId: null,
    });
    await poll(el);
    expect(counter(el).service?.open).toBe(false);
    expect(counter(el).store.lineCount).toBe(1);
    expect(counter(el).shadowRoot!.querySelector("[data-menu-sheet] .menu-reason")).not.toBeNull();
    expect(counter(el).shadowRoot!.querySelector("[data-draft-pane] .menu-reason")).toBeNull();
    expect(selected(el)).toBe("breakfast");
    api.listZoneOffers.mockResolvedValue(BAR_OFFERS);
    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH], "breakfast"));
    await poll(el);
    expect(counter(el).service?.open).toBe(true);
    expect(selected(el)).toBe("breakfast");
    expect(counter(el).store.lines.map((line) => [line.product.productId, line.quantity])).toEqual([
      ["Toast", "1"],
    ]);
  });

  it.each(["clear", "park", "place", "cash", "reader"])(
    "ends the phone exception on %s",
    async (end) => {
      await resizeTestWindow(390);
      const closed = {
        ...BAR_OFFERS,
        service: {
          ...BAR_OFFERS.service,
          open: false,
          periodOccurrenceKey: null,
          closedOrder: { occurrenceKey: "today", mainMenuId: "breakfast", menuIds: ["breakfast"] },
        },
        defaultMenuId: null,
        menus: BAR_OFFERS.menus.map((menu) => ({ ...menu, orderable: false, isDefault: false })),
      };
      const { el } = await mountApp({
        pay: vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult }),
        placeOrder: vi.fn().mockResolvedValue({ id: "wo-1", status: "placed" }),
        getTill: async () => ({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
        listDefaultZoneOffers: vi.fn(async () => closed),
      });
      await signIn(el);
      const screen = counter(el);
      const root = screen.shadowRoot!;
      const action = root.querySelector<HTMLElement>("[data-draft-pane] .menu-reason wt-button");
      expect(action?.textContent?.trim()).toBe("Continue anyway");
      action!.click();
      await flush(el);
      expect(
        root.querySelector<HTMLElement>("[data-menu-sheet] till-menu-browser")?.checkVisibility(),
      ).toBe(true);
      expect(screen.service?.open).toBe(false);
      expect(screen.menus.filter((m) => m.orderable).map((m) => m.id)).toEqual(["breakfast"]);
      expect(closed.menus.every((m) => !m.orderable)).toBe(true);
      add(el, LUNCH);
      add(el, BREAKFAST);
      await flush(el);
      expect(screen.store.lines.map((line) => line.product.productId)).toEqual(["Toast"]);
      if (end === "place") {
        emit(screen, "place-order");
        await flush(el);
        expect(api.askSaleDeadEnds).toHaveBeenCalledWith(
          expect.objectContaining({
            closedOrder: { zoneId: "zone-barra", occurrenceKey: "today" },
          }),
        );
        expect(api.placeOrder).toHaveBeenCalledWith(expect.any(String), null, undefined, {
          zoneId: "zone-barra",
          occurrenceKey: "today",
        });
      } else if (end === "park") {
        api.parkOrder.mockRejectedValueOnce({ code: "service_zone.closed" });
        emit(screen, "place-order");
        await flush(el);
        expect(api.parkOrder.mock.calls[0]?.[0]).toMatchObject({
          closedOrder: { zoneId: "zone-barra", occurrenceKey: "today" },
        });
        await park(el);
        const request = api.parkOrder.mock.calls[1]?.[0];
        expect(request).toMatchObject({
          closedOrder: { zoneId: "zone-barra", occurrenceKey: "today" },
        });
        expect(request).not.toHaveProperty("closedZoneId");
      } else if (end === "cash" || end === "reader") {
        const closedOrder = { zoneId: "zone-barra", occurrenceKey: "today" };
        if (end === "cash") emit(screen, "confirm-payment", { method: "cash", amount: "20" });
        else emit(screen, "collect-card", { readerId: "reader" });
        await flush(el);
        if (end === "cash") expect(api.recordSale.mock.calls[0]?.[14]).toEqual(closedOrder);
        else expect(api.pay.mock.calls[0]?.[0]).toMatchObject({ closedOrder });
        expect(screen.menus.some((m) => m.orderable)).toBe(false);
        emit(screen, "new-sale");
      } else screen.store.clear();
      await flush(el);
      expect(screen.menus.some((m) => m.orderable)).toBe(false);
      add(el, BREAKFAST);
      expect(screen.store.lines).toHaveLength(0);
    },
  );

  it("rechecks the unsent Counter dish after signing back in and continuing", async () => {
    const read = async () => ({
      ...BAR_OFFERS,
      defaultMenuId: null,
      service: {
        ...BAR_OFFERS.service,
        open: false,
        periodOccurrenceKey: null,
        closedOrder: { occurrenceKey: "today", mainMenuId: "breakfast", menuIds: ["breakfast"] },
      },
      menus: BAR_OFFERS.menus.map((menu) => ({ ...menu, orderable: false, isDefault: false })),
    });
    const { el } = await mountApp({
      getTill: async () => ({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
      listDefaultZoneOffers: read,
      listZoneOffers: read,
      parkOrder: vi.fn().mockRejectedValue({ code: "service_zone.closed" }),
    });
    await signIn(el);
    const proceed = () =>
      counter(el).shadowRoot!.querySelector<HTMLElement>(".menu-reason wt-button")!.click();
    proceed();
    await flush(el);
    add(el, BREAKFAST);
    await flush(el);
    await signInAgain(el);
    await flush(el);
    proceed();
    await flush(el);
    const { lines } = counter(el).store;
    expect(lines.map((line) => line.product.productId)).toEqual(["Toast"]);
    expect(lines[0]!.blocked).toBeUndefined();
  });

  it("refreshes closed-order choices even when the published versions stay the same", async () => {
    await resizeTestWindow(1280);
    const choice = { occurrenceKey: "today", mainMenuId: "breakfast", menuIds: ["breakfast"] };
    const closed = (closedOrder?: typeof choice) => ({
      ...BAR_OFFERS.service,
      open: false,
      periodOccurrenceKey: null,
      ...(closedOrder && { closedOrder }),
    });
    let service = closed(choice);
    const read = async () => ({
      ...BAR_OFFERS,
      service,
      defaultMenuId: null,
      menus: BAR_OFFERS.menus.map((menu) => ({ ...menu, orderable: false, isDefault: false })),
    });
    const base = state([BREAKFAST, LUNCH]);
    const { el } = await mountApp({
      getTill: async () => ({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
      listDefaultZoneOffers: read,
      listZoneOffers: vi.fn(read),
      menuState: async () => ({
        ...base,
        defaultMenuId: null,
        service,
        menus: base.menus.map((menu) => ({ ...menu, orderable: false })),
      }),
    });
    await signIn(el, "p1", ["take-orders", "venue.configure"], true);
    const root = counter(el).shadowRoot!;
    const buttons = root.querySelectorAll<HTMLElement>(".menu-reason wt-button");
    const first = buttons[0]!.getBoundingClientRect();
    const second = buttons[1]!.getBoundingClientRect();
    expect.soft(second.top - first.bottom).toBe(8);
    expect.soft(second.left + second.right).toBeCloseTo(first.left + first.right, 0);
    buttons[0]!.click();
    await flush(el);
    expect(selected(el)).toBe("breakfast");
    expect.soft(root.querySelector("till-menu-switcher:focus-within")).not.toBeNull();
    const before = api.listZoneOffers.mock.calls.length;
    service = closed({ ...choice, menuIds: ["breakfast"] });
    await poll(el);
    expect(selected(el)).toBe("breakfast");
    expect(api.listZoneOffers).toHaveBeenCalledTimes(before);
    for (const next of [
      { ...choice, occurrenceKey: "tomorrow" },
      { ...choice, occurrenceKey: "tomorrow", menuIds: ["breakfast", "lunch"] },
      {
        ...choice,
        occurrenceKey: "tomorrow",
        mainMenuId: "dinner",
        menuIds: ["breakfast", "lunch"],
      },
      { occurrenceKey: "tomorrow", mainMenuId: "dinner", menuIds: ["lunch"] },
      { occurrenceKey: "tomorrow", mainMenuId: "dinner", menuIds: ["breakfast"] },
      undefined,
    ]) {
      service = closed(next);
      await poll(el);
      expect(counter(el).service?.closedOrder).toEqual(next);
    }
  });

  it("reads the offers again when a poll changes only which period ended", async () => {
    const service = {
      open: false,
      zoneOpen: true,
      periodName: null,
      periodOccurrenceKey: null,
      keepOpen: null,
      closedZoneName: null,
    };
    const endedAs = (name: string | null) => (menuId: string) =>
      menuId === "breakfast" ? name : null;
    const menu = (ended: (menuId: string) => string | null) => ({
      ...BAR_OFFERS,
      service,
      defaultMenuId: null,
      menus: BAR_OFFERS.menus.map((menu) => ({
        ...menu,
        isDefault: false,
        orderable: false,
        endedPeriodName: ended(menu.id),
      })),
    });
    const polled = (ended: (menuId: string) => string | null) => ({
      ...state([BREAKFAST, LUNCH]),
      service,
      menus: state([BREAKFAST, LUNCH]).menus.map((menu) => ({
        ...menu,
        orderable: false,
        endedPeriodName: ended(menu.menuId),
      })),
    });
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn(async () => menu(endedAs("Breakfast"))),
      listZoneOffers: vi.fn(async () => menu(endedAs("Breakfast"))),
      menuState: vi.fn(async () => polled(endedAs("Breakfast"))),
    });
    await signIn(el);
    await flush(el);
    const reads = () =>
      api.listDefaultZoneOffers.mock.calls.length + api.listZoneOffers.mock.calls.length;
    const before = reads();
    await poll(el);
    expect(reads()).toBe(before);
    api.listZoneOffers.mockResolvedValue(menu(endedAs(null)));
    api.menuState.mockResolvedValue(polled(endedAs(null)));
    await poll(el);
    expect(reads()).toBe(before + 1);
  });

  it("refreshes unchanged versions on a period change, chooses the running menu and keeps every basket line", async () => {
    const breakfast = {
      ...BAR_OFFERS,
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Breakfast",
        periodOccurrenceKey: '["department","2026-10-12","Breakfast","08:00"]',
        keepOpen: null,
        closedZoneName: null,
      },
      menus: BAR_OFFERS.menus.map((menu) => ({ ...menu, orderable: menu.id === "breakfast" })),
    };
    const lunch = {
      ...BAR_OFFERS,
      defaultMenuId: "lunch",
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Lunch",
        periodOccurrenceKey: '["department","2026-10-12","Lunch","08:00"]',
        keepOpen: null,
        closedZoneName: null,
      },
      menus: BAR_OFFERS.menus.map((menu) => ({
        ...menu,
        isDefault: menu.id === "lunch",
        orderable: menu.id === "lunch",
      })),
    };
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn(async () => breakfast),
      listZoneOffers: vi.fn(async () => lunch),
    });
    await signIn(el);
    emit(counter(el), "menu-selected", { id: "breakfast" });
    add(el, BREAKFAST);
    await flush(el);
    api.menuState.mockResolvedValue({
      ...state([BREAKFAST, LUNCH], "lunch"),
      service: lunch.service,
    });
    await poll(el);
    expect(api.listZoneOffers).toHaveBeenCalledWith("zone-barra");
    expect(selected(el)).toBe("breakfast");
    expect(
      counter(el).store.lines.map((line) => [
        line.product.productId,
        line.quantity,
        line.product.unitPrice,
      ]),
    ).toEqual([["Toast", "1", "3.00"]]);
    expect(el.shadowRoot!.querySelector("till-basket-refresh")).toBeNull();
    expect(counter(el).service?.open).toBe(true);
    expect(counter(el).shadowRoot!.querySelector("[data-service-period]")).toBeNull();
  });
});

describe("a counter following its zone's default menu", () => {
  it("moves to the polled default while the basket is empty", async () => {
    const { el } = await mountApp();
    await signIn(el);
    expect(selected(el)).toBe("breakfast");

    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH], "lunch"));
    await poll(el);
    expect(selected(el)).toBe("lunch");
  });

  it("stays put while the basket has lines, and moves as soon as the sale is over", async () => {
    const { el } = await mountApp();
    await signIn(el);
    add(el, BREAKFAST);
    await flush(el);

    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH], "lunch"));
    await poll(el);
    expect(selected(el)).toBe("breakfast");

    emit(counter(el), "confirm-payment", { method: "cash", amount: "20" });
    await flush(el);
    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(selected(el)).toBe("breakfast");
    const polls = api.menuState.mock.calls.length;
    emit(counter(el), "new-sale");
    await flush(el);
    expect(counter(el).store.lineCount).toBe(0);
    expect(selected(el)).toBe("lunch");
    expect(api.menuState).toHaveBeenCalledTimes(polls);
  });

  it("reloads the offers first when the polled default is a menu it has not loaded", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn(async () => offers("zone-barra", [BREAKFAST], "breakfast")),
      // The reload still names the morning menu: the poll is the newer word on the default.
      listZoneOffers: vi.fn(async () => BAR_OFFERS),
    });
    await signIn(el);
    expect(counter(el).menus.map((menu) => menu.id)).toEqual(["breakfast"]);

    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH], "lunch"));
    await poll(el);
    expect(api.listZoneOffers).toHaveBeenCalledWith("zone-barra");
    expect(counter(el).menus.map((menu) => menu.id)).toEqual(["breakfast", "lunch"]);
    expect(selected(el)).toBe("lunch");
  });

  it("changes nothing when the poll's answer carries no default", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn(async () => offers("zone-barra", [BREAKFAST, LUNCH], "lunch")),
    });
    await signIn(el);
    expect(selected(el)).toBe("lunch");

    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH]));
    await poll(el);
    expect(selected(el)).toBe("lunch");
    expect(api.listZoneOffers).not.toHaveBeenCalled();
  });
});

describe("a menu the person picked", () => {
  it("is kept through a poll and through signing in again", async () => {
    const { el } = await mountApp();
    await signIn(el);
    emit(counter(el), "menu-selected", { id: "breakfast" });
    await flush(el);

    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH], "lunch"));
    await poll(el);
    expect(selected(el)).toBe("breakfast");

    await signInAgain(el);
    expect(selected(el)).toBe("breakfast");
    await poll(el);
    expect(selected(el)).toBe("breakfast");
  });
});

describe("the remembered default", () => {
  it("belongs to its zone, and is dropped when the counter leaves the zone", async () => {
    const { el } = await mountApp();
    await signIn(el);
    add(el, BREAKFAST);
    await flush(el);
    const terraceSelection: { defaultMenuId?: string } = {};
    api.menuState.mockImplementation(async (zoneId: string) =>
      zoneId === "zone-terraza"
        ? state([DINNER, LUNCH, BREAKFAST], terraceSelection.defaultMenuId)
        : state([BREAKFAST, LUNCH], "lunch"),
    );
    await poll(el);
    expect(selected(el)).toBe("breakfast");

    counter(el).store.removeLine(0);
    emit(counter(el), "counter-zone-selected", { zoneId: "zone-terraza" });
    await flush(el);
    expect(selected(el)).toBe("dinner");
    add(el, DINNER);
    await park(el);
    expect(counter(el).store.lineCount).toBe(0);
    expect(selected(el)).toBe("dinner");

    add(el, DINNER);
    terraceSelection.defaultMenuId = "breakfast";
    await poll(el);
    expect(selected(el)).toBe("dinner");
    await park(el);
    expect(selected(el)).toBe("breakfast");

    emit(counter(el), "counter-zone-selected", { zoneId: "zone-barra" });
    await flush(el);
    emit(counter(el), "counter-zone-selected", { zoneId: "zone-terraza" });
    await flush(el);
    expect(selected(el)).toBe("dinner");
    add(el, DINNER);
    await park(el);
    expect(selected(el)).toBe("dinner");
  });

  it("is forgotten by signing out and in again before the basket is cleared", async () => {
    const { el } = await mountApp();
    await signIn(el);
    add(el, BREAKFAST);
    await flush(el);
    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH], "lunch"));
    await poll(el);
    expect(selected(el)).toBe("breakfast");

    api.parkOrder.mockRejectedValueOnce({ code: "service_zone.closed" });
    await signInAgain(el);
    expect(api.parkOrder).toHaveBeenCalledOnce();
    expect(counter(el).store.lineCount).toBe(1);
    expect(selected(el)).toBe("breakfast");
    await park(el);
    expect(counter(el).store.lineCount).toBe(0);
    expect(selected(el)).toBe("breakfast");

    add(el, BREAKFAST);
    await poll(el);
    expect(selected(el)).toBe("breakfast");
    await park(el);
    expect(selected(el)).toBe("lunch");
  });
});

describe("the remembered default and the session", () => {
  it("is not applied by an offers reload that finishes after the sign-out", async () => {
    let reload!: (value: ZoneOffers) => void;
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn(async () => offers("zone-barra", [BREAKFAST], "breakfast")),
      listZoneOffers: vi.fn(() => new Promise<ZoneOffers>((resolve) => (reload = resolve))),
    });
    await signIn(el);
    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH], "lunch"));
    await poll(el);
    expect(api.listZoneOffers).toHaveBeenCalledWith("zone-barra");

    emit(counter(el), "logout");
    await flush(el);
    await signIn(el, "p2");
    emit(counter(el), "menu-selected", { id: "breakfast" });
    await flush(el);
    reload(TERRACE_OFFERS);
    await flush(el);
    expect(selected(el)).toBe("breakfast");
    expect(counter(el).selectedServiceZoneId).toBe("zone-barra");
    expect(counter(el).menus.map((menu) => menu.id)).toEqual(["breakfast"]);
  });

  it("does not let a previous session's pending offers block a new session's refresh", async () => {
    let answer!: (value: ZoneOffers) => void;
    const listZoneOffers = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<ZoneOffers>((resolve) => {
            answer = resolve;
          }),
      )
      .mockResolvedValue(BAR_OFFERS);
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn(async () => offers("zone-barra", [BREAKFAST], "breakfast")),
      listZoneOffers,
    });
    await signIn(el);
    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH], "lunch"));
    await poll(el);
    expect(listZoneOffers).toHaveBeenCalledTimes(1);
    emit(counter(el), "logout");
    await flush(el);
    await signIn(el, "p2");
    await poll(el);
    expect(listZoneOffers).toHaveBeenCalledTimes(2);
    expect(selected(el)).toBe("lunch");
    answer(TERRACE_OFFERS);
    await flush(el);
    expect(counter(el).menus.map((menu) => menu.id)).toEqual(["breakfast", "lunch"]);
    expect(selected(el)).toBe("lunch");
  });

  it("is forgotten when the device switches profile, which signs in again without signing out", async () => {
    const identity = {
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
      receiptPrinterId: null,
      paymentSlipPrinterId: null,
      printerChoices: { receipt: [], paymentSlip: [] },
      profileId: "pr-counter",
      approvedProfiles: [
        { id: "pr-counter", name: "Counter till" },
        { id: "pr-bar", name: "Bar till" },
      ],
    };
    const { el } = await mountApp({
      getDeviceIdentity: vi.fn().mockResolvedValue(identity),
      switchDeviceProfile: vi.fn().mockResolvedValue({
        activeProfileId: "pr-bar",
        receiptPrinterId: null,
        paymentSlipPrinterId: null,
      }),
    });
    await signIn(el);
    add(el, BREAKFAST);
    await flush(el);
    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH], "lunch"));
    await poll(el);
    expect(selected(el)).toBe("breakfast");
    api.menuState.mockResolvedValue(state([BREAKFAST, LUNCH]));

    counter(el).store.removeLine(0);
    counter(el).backToCounter();
    await flush(el);
    const menu = await openTillMore(el.shadowRoot!.querySelector("till-shell")!, "phone");
    await userEvent.click(menu.querySelector<HTMLElement>(".profile")!);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-profile-dialog")!, "profile-switch", {
      profileId: "pr-bar",
    });
    await flush(el);
    await flush(el);
    expect(api.switchDeviceProfile).toHaveBeenCalledOnce();
    expect(selected(el)).toBe("breakfast");
    add(el, BREAKFAST);
    await park(el);
    expect(counter(el).store.lineCount).toBe(0);
    expect(selected(el)).toBe("breakfast");
  });
});

describe("an open table's order", () => {
  const table = {
    id: "t2",
    label: "2",
    shortName: "2",
    zoneId: "zone-comedor",
    state: "open-tab",
    hasOpenTab: true,
    tabLineCount: 0,
    tabTotal: "0.00",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: {
      kitchenNote: { scope: { partyId: "party-a" }, note: null, revision: 0, ownerRevision: 1 },
      id: "party-a",
      revision: 1,
      guestCount: 2,
      state: "open" as const,
      openingBillId: "wo-7",
      outstanding: "0.00",
      billCount: 1,
      tableIds: ["t2"],
      unsentDrafts: [],
      reminder: null,
    },
  };
  const DINING_ROOM_OFFERS = offers("zone-comedor", [BREAKFAST, LUNCH], "breakfast", "table_tab");
  const shellGrid = (el: TillApp) => el;
  const tableScreen = (el: TillApp) =>
    shellGrid(el).shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!;

  async function openRememberedTable(
    current: () => ZoneOffers,
    overrides: Record<string, unknown> = {},
    editor?: { smallScreen: boolean },
    permissions: string[] = [],
  ) {
    const apiOverrides = {
      listZoneOffers: vi.fn(async (id: string) => (id === "zone-comedor" ? current() : BAR_OFFERS)),
      getTablesState: vi.fn(async () => [table]),
      listZones: vi.fn(async () => [
        {
          id: "zone-comedor",
          name: "Dining room",
          active: true,
          displayOrder: 0,
          serviceMode: "table_tab",
        },
      ]),
      getTabLines: vi.fn(async () => ({ lines: [], revision: 0 })),
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
      menuState: vi.fn(async (id: string) =>
        id === "zone-comedor"
          ? {
              ...state([BREAKFAST, LUNCH]),
              defaultMenuId: current().defaultMenuId,
              service: current().service,
              liveFields: current().liveFields,
            }
          : state([BREAKFAST, LUNCH]),
      ),
      ...overrides,
    };
    const { el } = await mountApp(apiOverrides, editor?.smallScreen);
    if (editor) await signIn(el, "p1", ["venue.configure"], true);
    else await signIn(el, "p1", permissions);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "t2",
      seated: true,
    });
    await flush(el);
    return el;
  }

  it.each([true, false])(
    "names the closed zone once and links its editor to hours with order tab %s",
    async (smallScreen) => {
      await resizeTestWindow(390);
      const zone = offers("zone-comedor", [], "", "table_tab");
      zone.service = {
        ...zone.service,
        zoneOpen: false,
        closedZoneName: "Terrace",
        hasPublishedMenu: true,
      };
      const el = await openRememberedTable(() => zone, {}, { smallScreen });
      expect(tableScreen(el).embedded).toBe(smallScreen);
      const sheet = tableScreen(el).shadowRoot!.querySelector("[data-menu-sheet]")!;
      expect(sheet.querySelector(".menu-reason p")?.textContent).toBe("Terrace is closed.");
      expect(sheet.querySelector("[data-zone-closed]")).toBeNull();
      const link = sheet.querySelector(".menu-reason wt-button")?.shadowRoot?.querySelector("a");
      expect(link?.pathname).toBe("/opening-hours/view/year");
    },
  );

  const runningTable = (occurrence = "table-lunch-1"): ZoneOffers => ({
    ...DINING_ROOM_OFFERS,
    service: {
      ...DINING_ROOM_OFFERS.service,
      periodName: "Lunch",
      periodOccurrenceKey: occurrence,
    },
  });

  const closedRoom = {
    ...DINING_ROOM_OFFERS,
    defaultMenuId: null,
    service: {
      ...DINING_ROOM_OFFERS.service,
      open: false,
      periodOccurrenceKey: null,
      closedOrder: { occurrenceKey: "today", mainMenuId: "breakfast", menuIds: ["breakfast"] },
    },
    menus: DINING_ROOM_OFFERS.menus.map((menu) => ({
      ...menu,
      orderable: false,
      isDefault: false,
    })),
  };

  it("locks the late tile and explains a lock arriving during entry", async () => {
    const ended = { ...closedRoom, service: runningTable().service };
    const el = await openRememberedTable(() => ended, {}, undefined, ["order.custom_item"]);
    const screen = tableScreen(el);
    const root = screen.shadowRoot!;
    const tile = () => root.querySelector<HTMLElement>('[data-kind="custom_item"]')!;
    tile().click();
    await flush(el);
    const dialog = root.querySelector("till-custom-item-dialog")!;
    const unlock = screen.draftStore!.lockEdits();
    try {
      await flush(el);
      expect(tile()).toMatchObject({ disabled: true });
      emit(dialog, "custom-item-add", {
        name: "Flowers",
        unitPriceGross: "5.00",
        makeAt: null,
        takeawayRateBp: null,
      });
      await flush(el);
      expect(dialog.refusal).toBe("This order can't be changed right now");
    } finally {
      unlock();
    }
    const snapshot = await drafts.listDrafts("party-a");
    const edit = snapshot.billEdits.find((bill) => bill.billId === "wo-7")!;
    Object.assign(edit, {
      editorId: "p2",
      editorName: "Luis",
      editorVersion: edit.editorVersion + 1,
    });
    drafts.listDrafts.mockResolvedValue(snapshot);
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(screen.draftStore!.editsLocked).toBe(true));
    emit(dialog, "custom-item-add", {
      name: "Flowers",
      unitPriceGross: "5.00",
      makeAt: null,
      takeawayRateBp: null,
    });
    await flush(el);
    expect(dialog.refusal).toBe("This order belongs to someone else.");
  });

  it.each([
    { lost: 1, code: undefined },
    { lost: 3, code: undefined },
    { lost: 2, code: "server.waiting_sales" },
    { lost: 2, code: "authorization.not_permitted" },
  ])(
    "retries one table Add after last orders with $lost missing replies ($code) and sends the saved item",
    async ({ lost, code }) => {
      const ended = { ...closedRoom, service: runningTable().service };
      const custom = { name: "Minimum spend as agreed", unitPriceGross: "20.00" };
      const addDraftCustomItem = vi
        .fn()
        .mockImplementationOnce(async () => {
          await drafts.saveDraft("party-a", {
            billId: "wo-7",
            draftId: null,
            revision: 0,
            expectedEdit: drafts.edit("wo-7"),
            lines: [
              {
                custom,
                menuItemId: "",
                quantity: "1",
                options: [],
                extras: [],
                variantId: null,
                menuVersionId: null,
                note: null,
                makeAt: null,
                courseId: null,
                noMerge: true,
                slot: 0,
                joinGroupId: null,
                afterGroupId: null,
              },
            ],
          });
          throw new TypeError("Failed to fetch");
        })
        .mockImplementation(async () => {
          if (code && addDraftCustomItem.mock.calls.length === 2)
            throw { code, status: code === "server.waiting_sales" ? 503 : 403 };
          if (addDraftCustomItem.mock.calls.length <= lost) throw new TypeError("Failed to fetch");
          return drafts.snapshot(drafts.drafts[0]!);
        });
      const el = await openRememberedTable(() => ended, { addDraftCustomItem }, undefined, [
        "order.custom_item",
      ]);
      Object.assign(api, answeredPartyAllergy(el));
      const screen = tableScreen(el);
      const root = screen.shadowRoot!;
      root.querySelector<HTMLElement>('[data-kind="custom_item"]')!.click();
      await flush(el);
      const dialog = root.querySelector("till-custom-item-dialog")!;
      emit(dialog, "custom-item-add", { ...custom, makeAt: null, takeawayRateBp: null });
      await flush(el);
      expect(root.querySelector("till-custom-item-dialog")).toBe(dialog);
      if (lost > 1) {
        await vi.waitFor(() => expect(dialog.refusal).not.toBe(""), { timeout: 3500 });
        expect(screen.draftStore!.lines).toHaveLength(1);
        expect(dialog.shadowRoot!.querySelector(".layout")).toMatchObject({ inert: true });
        expect(dialog.shadowRoot!.querySelector("[data-custom-cancel]")).toMatchObject({
          disabled: false,
        });
        emit(dialog, "custom-item-edit", {});
        emit(dialog, "custom-item-add", { ...custom, makeAt: null, takeawayRateBp: null });
      }
      await vi.waitFor(() => expect(root.querySelector("till-custom-item-dialog")).toBeNull(), {
        timeout: 3000,
      });
      expect(addDraftCustomItem).toHaveBeenCalledTimes(lost + 1);
      const [first, second] = addDraftCustomItem.mock.calls;
      expect(first![1].submissionId).toBeTruthy();
      expect(second![1]).toEqual(first![1]);
      expect(addDraftCustomItem.mock.calls.at(-1)![1]).toEqual(first![1]);
      const store = screen.draftStore!;
      expect(store.lastAdded?.product.name).toBe(custom.name);
      await flush(el);
      const stepper = root
        .querySelector("till-last-added")!
        .shadowRoot!.querySelector("wt-stepper")!;
      const increase = quantityButton(stepper);
      expect(increase.disabled).toBe(false);
      if (lost === 1) {
        increase.click();
        await flush(el);
        expect(store.lines[0]!.quantity).toBe("2");
        screen.orderingAllowed = false;
        await screen.updateComplete;
        store.setLineQuantity(0, "3");
        expect(store.lines[0]!.quantity).toBe("2");
      }
      expect(store.lines).toMatchObject([{ product: { name: custom.name, unitPrice: "20.00" } }]);
      emit(screen, "submit-draft", {
        groups: [{ release: "fire", lineIndexes: [0] }],
        store,
        sent: [...store.lines],
      });
      await vi.waitFor(() => expect(drafts.submitDraft).toHaveBeenCalledOnce());
    },
  );

  it("keeps the early order with its dishes when seating a free table", async () => {
    let seated = false;
    const el = await openRememberedTable(() => closedRoom, {
      getTill: async () => ({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
      getTablesState: async () => [
        seated ? table : { ...table, state: "free", hasOpenTab: false, party: null },
      ],
      seatTable: async () => {
        seated = true;
        return { partyId: "party-a", tabId: "wo-7", revision: 1, orderNumber: 12 };
      },
    });
    tableScreen(el).shadowRoot!.querySelector<HTMLElement>(".menu-reason wt-button")!.click();
    await flush(el);
    const browser = () =>
      tableScreen(el).shadowRoot!.querySelector<
        import("./widgets/menu-browser.js").TillMenuBrowser
      >("till-menu-browser")!;
    browser().store.addProduct(menuOfferToTillProduct(offer(BREAKFAST), "v1"), "1");
    await flush(el);
    emit(tableScreen(el), "open-table", { tableId: "t2", seated: false, guestCount: 2 });
    await flush(el);
    expect(seated).toBe(true);
    expect(tableScreen(el).closedOrder).toEqual({ zoneId: "zone-comedor", occurrenceKey: "today" });
    expect(browser().store.lines).toHaveLength(1);
    expect(browser().store.lines[0]!.blocked).toBeUndefined();
    Object.assign(api, answeredPartyAllergy(el));
    const { store } = browser();
    emit(tableScreen(el), "submit-draft", {
      groups: [{ release: "fire", lineIndexes: [0] }],
      store,
      sent: [...store.lines],
    });
    await vi.waitFor(() => expect(drafts.submitDraft).toHaveBeenCalledOnce());
    await flush(el);
    expect(tableScreen(el).closedOrder).toBeUndefined();
    expect(tableScreen(el).menus.some((menu) => menu.orderable)).toBe(false);
  });

  it("shows the early main price on the staff tile shared with an ended service", async () => {
    const zone = structuredClone(closedRoom);
    Object.assign(zone.menus[1]!.structure.members[0]!, { productId: "Toast" });
    zone.service.closedOrder.menuIds.push("lunch");
    Object.assign(zone.menus[1]!, { audience: "staff", endedPeriodName: "Earlier" });
    Object.assign(zone.offers[1]!, { productId: "Toast", name: "Toast", unitPrice: "1.50" });
    const el = await openRememberedTable(() => zone, {
      getTill: async () => ({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
    });
    const root = tableScreen(el).shadowRoot!;
    root.querySelector<HTMLElement>(".menu-reason wt-button")!.click();
    await flush(el);
    emit(tableScreen(el), "menu-selected", { id: "lunch" });
    await flush(el);
    expect(tableScreen(el).selectedMenuId).toBe("lunch");
    const tile = root.querySelector("till-menu-browser")?.shadowRoot?.querySelector(".tile");
    expect(tile?.textContent).toContain("3.00");
  });

  it("starts on a published staff menu when the main menu is unpublished", async () => {
    const zone = structuredClone(closedRoom);
    zone.service.closedOrder.mainMenuId = "unpublished";
    const el = await openRememberedTable(() => zone, {
      getTill: async () => ({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
    });
    tableScreen(el).shadowRoot!.querySelector<HTMLElement>(".menu-reason wt-button")!.click();
    await flush(el);
    expect(tableScreen(el).selectedMenuId).toBe("breakfast");
  });

  it("offers Breakfast for one closed table visit and asks again on reopening", async () => {
    const zone = closedRoom;
    const el = await openRememberedTable(() => zone, {
      getTill: async () => ({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
    });
    const action = () =>
      tableScreen(el).shadowRoot!.querySelector<HTMLElement>(".menu-reason wt-button");
    expect(action()?.textContent?.trim()).toBe("Continue anyway");
    action()!.click();
    await flush(el);
    expect(tableScreen(el).selectedMenuId).toBe("breakfast");
    expect(
      tableScreen(el)
        .menus.filter((m) => m.orderable)
        .map((m) => m.id),
    ).toEqual(["breakfast"]);
    expect(
      tableScreen(el)
        .shadowRoot!.querySelector("till-menu-browser")
        ?.shadowRoot?.querySelector(".name")
        ?.textContent?.trim(),
    ).toBe("Toast");
    expect(zone.menus.some((m) => m.orderable)).toBe(false);
    const basket = () =>
      tableScreen(el).shadowRoot!.querySelector<
        import("./widgets/menu-browser.js").TillMenuBrowser
      >("till-menu-browser")!.store;
    basket().addProduct(menuOfferToTillProduct(offer(BREAKFAST), "v1"), "1");
    await flush(el);
    emit(tableScreen(el), "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "t2",
      seated: true,
    });
    await flush(el);
    expect(action()?.textContent?.trim()).toBe("Continue anyway");
    expect(tableScreen(el).menus.some((m) => m.orderable)).toBe(false);
    tableScreen(el).openOrderMenu();
    await flush(el);
    expect(action()!.checkVisibility()).toBe(true);
    action()!.click();
    await flush(el);
    Object.assign(api, answeredPartyAllergy(el));
    const screen = tableScreen(el);
    expect(screen.closedOrder).toEqual({ zoneId: "zone-comedor", occurrenceKey: "today" });
    expect.soft(screen.shadowRoot!.querySelector("till-menu-switcher:focus-within")).not.toBeNull();
    const store = basket();
    expect(store.lines.map((line) => line.product.productId)).toEqual(["Toast"]);
    expect(store.lines[0]!.blocked).toBeUndefined();
    emit(screen, "submit-draft", {
      groups: [{ release: "fire", lineIndexes: [0] }],
      store,
      sent: [...store.lines],
    });
    await vi.waitFor(() => expect(drafts.submitDraft).toHaveBeenCalledOnce());
    const choice = { zoneId: "zone-comedor", occurrenceKey: "today" };
    expect(drafts.submitDraft.mock.calls[0]![2]).toMatchObject({ closedOrder: choice });
    await flush(el);
    expect(action()?.textContent?.trim()).toBe("Continue anyway");
  });

  it("keeps the table grid through a boundary until its draft clears", async () => {
    let current = runningTable();
    const el = await openRememberedTable(() => current);
    emit(tableScreen(el), "menu-selected", { id: "lunch" });
    await flush(el);
    const browser =
      tableScreen(el).shadowRoot!.querySelector<
        import("./widgets/menu-browser.js").TillMenuBrowser
      >("till-menu-browser")!;
    browser.store.addProduct(menuOfferToTillProduct(offer(LUNCH), "v1"), "1");
    await flush(el);
    const id = browser.store.id;
    const names = () =>
      [
        ...tableScreen(el)
          .shadowRoot!.querySelector("till-menu-browser")!
          .shadowRoot!.querySelectorAll(".name"),
      ].map((node) => node.textContent?.trim());
    current = {
      ...offers(
        "zone-comedor",
        [DINNER, { ...LUNCH, product: "Afternoon sandwich" }],
        "dinner",
        "table_tab",
      ),
      service: runningTable("afternoon").service,
    };
    await poll(el);
    expect(names()).toEqual(["Lunch special", "Custom item"]);
    expect(browser.store.id).toBe(id);
    expect(
      browser.store.lines.map((line) => [
        line.product.productId,
        line.quantity,
        line.product.unitPrice,
      ]),
    ).toEqual([["Lunch special", "1", "3.00"]]);
    browser.store.clear();
    await flush(el);
    expect(tableScreen(el).selectedMenuId).toBe("dinner");
    expect(names()).toEqual(["Croquettes", "Custom item"]);
  });

  it("keeps the menu picked after a reload and draft clear when device identity cannot be read", async () => {
    let current = { ...runningTable(), liveFields: "initial" };
    const el = await openRememberedTable(() => current, {
      getDeviceIdentity: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    Object.assign(api, answeredPartyAllergy(el));
    const screen = tableScreen(el);
    const { store } = screen.shadowRoot!.querySelector("till-menu-browser")!;
    store.addProduct(menuOfferToTillProduct(offer(BREAKFAST), "v1"), "1");
    await flush(el);
    expect(store.lineCount).toBe(1);

    api.listZoneOffers.mockClear();
    current = { ...current, liveFields: "course-updated" };
    await poll(el);
    expect(api.listZoneOffers).toHaveBeenCalledWith("zone-comedor", { signal: expect.anything() });

    emit(screen, "menu-selected", { id: "lunch" });
    await flush(el);
    expect(screen.selectedMenuId).toBe("lunch");
    store.clear();
    await flush(el);

    expect(screen.selectedMenuId).toBe("lunch");
  });

  it("waits for dish information to close before asking to refresh a table draft", async () => {
    let current = runningTable();
    const el = await openRememberedTable(() => current);
    api.menuState.mockImplementation(async (zoneId: string) =>
      zoneId === "zone-comedor"
        ? {
            service: current.service,
            defaultMenuId: current.defaultMenuId,
            menus: current.menus.map((menu) => ({
              menuId: menu.id,
              versionId: menu.versionId,
              orderable: menu.orderable,
              endedPeriodName: menu.endedPeriodName,
            })),
            unavailable: { products: [], optionLabels: [] },
          }
        : state([BREAKFAST, LUNCH]),
    );
    const browser =
      tableScreen(el).shadowRoot!.querySelector<
        import("./widgets/menu-browser.js").TillMenuBrowser
      >("till-menu-browser")!;
    browser.store.addProduct(menuOfferToTillProduct(offer(BREAKFAST), "v1"), "1");
    await flush(el);
    const dish = browser.shadowRoot!.querySelector<HTMLElement>('[data-kind="product"]')!;
    expect(dish).not.toBeNull();
    dish.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true }));
    await flush(el);
    const info = browser.shadowRoot!.querySelector("till-product-info")!;
    const dialog = info.shadowRoot!.querySelector("wt-dialog")!;
    expect(dialog.open).toBe(true);
    current = {
      ...runningTable(),
      menus: DINING_ROOM_OFFERS.menus.map((menu) => ({ ...menu, versionId: "v2" })),
      offers: DINING_ROOM_OFFERS.offers.map((item) => ({ ...item, unitPrice: "4.00" })),
    };
    await poll(el);
    expect(el.shadowRoot!.querySelector("till-basket-refresh-dialog")).toBeNull();
    await userEvent.click(info.shadowRoot!.querySelector<HTMLElement>("[data-close]")!);
    await vi.waitFor(() =>
      expect(browser.shadowRoot!.querySelector("till-product-info")).toBeNull(),
    );
    await poll(el);
    expect(el.shadowRoot!.querySelector("till-basket-refresh-dialog")).not.toBeNull();
    expect(browser.store.lines.map((line) => [line.quantity, line.product.unitPrice])).toEqual([
      ["1", "3.00"],
    ]);
  });

  it("refuses an increased table quantity from a grid retained under an obsolete version", async () => {
    let current = runningTable();
    const el = await openRememberedTable(() => current);
    const browser =
      tableScreen(el).shadowRoot!.querySelector<
        import("./widgets/menu-browser.js").TillMenuBrowser
      >("till-menu-browser")!;
    browser.store.addProduct(menuOfferToTillProduct(offer(BREAKFAST), "v1"), "1");
    await flush(el);
    current = {
      ...runningTable("afternoon"),
      menus: DINING_ROOM_OFFERS.menus.map((menu) => ({ ...menu, versionId: "v2" })),
      offers: DINING_ROOM_OFFERS.offers.map((item) => ({ ...item, unitPrice: "4.00" })),
    };
    await poll(el);
    const refusals: unknown[] = [];
    browser.store.on("refused", (value) => refusals.push(value));
    browser.store.setLineQuantity(0, "2");
    expect(
      browser.store.lines.map((line) => [
        line.quantity,
        line.product.unitPrice,
        line.product.menuVersionId,
      ]),
    ).toEqual([["1", "3.00", "v1"]]);
    expect(refusals).toEqual([{ code: "menu_period.not_running" }]);
    browser.store.clear();
    await flush(el);
    const fresh =
      tableScreen(el).shadowRoot!.querySelector<
        import("./widgets/menu-browser.js").TillMenuBrowser
      >("till-menu-browser")!;
    expect(fresh.products.map((product) => [product.unitPrice, product.menuVersionId])).toEqual([
      ["4.00", "v2"],
    ]);
  });

  it("shows no implicit first menu when a new table occurrence has no default", async () => {
    let current = runningTable();
    const el = await openRememberedTable(() => current);
    emit(tableScreen(el), "menu-selected", { id: "lunch" });
    await flush(el);
    const menu = tableScreen(el).shadowRoot!.querySelector("till-menu-browser")!;
    const dish = menu.shadowRoot!.querySelector("wt-button.tile")!;
    dish.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true }));
    await flush(el);
    expect(menu.shadowRoot!.querySelector("till-product-info")).not.toBeNull();

    current = {
      ...runningTable("table-lunch-2"),
      defaultMenuId: null,
      menus: DINING_ROOM_OFFERS.menus.map((menu) => ({ ...menu, isDefault: false })),
    };
    await poll(el);
    expect(tableScreen(el).selectedMenuId).toBe("");
    const browser = tableScreen(el).shadowRoot!.querySelector("till-menu-browser")!;
    expect(browser.shadowRoot!.querySelector("wt-input")).toBeNull();
    expect(browser.querySelector("till-diet-filter")).toBeNull();
    expect(browser.shadowRoot!.querySelector(".tile")).toBeNull();
    expect(browser.shadowRoot!.querySelector("till-product-info")).toBeNull();
  });

  it("restores the table-zone menu when the table is reopened within its occurrence", async () => {
    const el = await openRememberedTable(() => runningTable());
    emit(tableScreen(el), "menu-selected", { id: "lunch" });
    await flush(el);
    expect(tableScreen(el).selectedMenuId).toBe("lunch");
    emit(tableScreen(el), "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "t2",
      seated: true,
    });
    await flush(el);
    expect(tableScreen(el).selectedMenuId).toBe("lunch");
    const browser = tableScreen(el).shadowRoot!.querySelector("till-menu-browser")!;
    expect(
      [...browser.shadowRoot!.querySelectorAll(".name")].map((node) => node.textContent?.trim()),
    ).toEqual(["Lunch special", "Custom item"]);
  });

  it.each([false, true])(
    "expires the table-zone manual menu on a same-name boundary, deferring for a draft: %s",
    async (hasDraft) => {
      let current = runningTable();
      const el = await openRememberedTable(() => current);
      emit(tableScreen(el), "menu-selected", { id: "lunch" });
      await flush(el);
      const browser = tableScreen(el).shadowRoot!.querySelector<
        HTMLElement & { store: import("./state/working-order.js").WorkingOrderStore }
      >("till-menu-browser")!;
      if (hasDraft) browser.store.addProduct(menuOfferToTillProduct(offer(LUNCH), "v1"), "1");
      await flush(el);
      current = runningTable("table-lunch-2");
      await poll(el);
      expect(tableScreen(el).selectedMenuId).toBe(hasDraft ? "lunch" : "breakfast");
      expect(api.listZoneOffers).toHaveBeenLastCalledWith(
        "zone-comedor",
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      if (hasDraft) {
        expect(
          browser.store.lines.map((line) => [
            line.product.productId,
            line.quantity,
            line.product.unitPrice,
          ]),
        ).toEqual([["Lunch special", "1", "3.00"]]);
        browser.store.removeLine(0);
        await flush(el);
        expect(tableScreen(el).selectedMenuId).toBe("breakfast");
      }
    },
  );

  it("names the table's department independently of the counter when it is closed", async () => {
    const closed = {
      ...DINING_ROOM_OFFERS,
      context: {
        ...DINING_ROOM_OFFERS.context,
        departmentId: "department-deli",
        departmentName: "Deli",
      },
      service: {
        open: false,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      menus: DINING_ROOM_OFFERS.menus.map((menu) => ({ ...menu, orderable: false })),
    };
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: tableFormFactor }),
      listZoneOffers: vi.fn(async () => closed),
      getTablesState: vi.fn().mockResolvedValue([table]),
      listZones: vi.fn().mockResolvedValue([
        {
          id: "zone-comedor",
          name: "Dining room",
          displayOrder: 0,
          active: true,
          serviceMode: "table_tab",
        },
      ]),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
    });
    await signIn(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el);
    emit(shellGrid(el).shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "t2",
      seated: true,
    });
    await flush(el);
    expect(tableScreen(el).departmentName).toBe("Deli");
    expect(tableScreen(el).shadowRoot!.querySelector(".empty-read-message")?.textContent).toBe(
      "Deli: closed.",
    );
    const switcher = tableScreen(el).shadowRoot!.querySelector("till-menu-switcher")!;
    await switcher.updateComplete;
    expect(menuBoxName(switcher)).toBe("No menu on");
    expect(switcher.shadowRoot!.querySelector("dd")!.textContent!.replace(/\s+/g, " ").trim()).toBe(
      "Closed no period on",
    );
  });

  it("moves a table off an ended menu while retaining its draft and the counter's selection", async () => {
    const breakfast = {
      ...DINING_ROOM_OFFERS,
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Breakfast",
        periodOccurrenceKey: '["department","2026-10-12","Breakfast","08:00"]',
        keepOpen: null,
        closedZoneName: null,
      },
      menus: DINING_ROOM_OFFERS.menus.map((menu) => ({
        ...menu,
        orderable: menu.id === "breakfast",
      })),
    };
    const lunch = {
      ...DINING_ROOM_OFFERS,
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Lunch",
        periodOccurrenceKey: '["department","2026-10-12","Lunch","08:00"]',
        keepOpen: null,
        closedZoneName: null,
      },
      defaultMenuId: "lunch",
      menus: DINING_ROOM_OFFERS.menus.map((menu) => ({
        ...menu,
        orderable: menu.id === "lunch",
        isDefault: menu.id === "lunch",
      })),
    };
    let current = breakfast;
    const { el, host } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: tableFormFactor }),
      listZoneOffers: vi.fn(async (zoneId: string) =>
        zoneId === "zone-comedor" ? current : BAR_OFFERS,
      ),
      getTablesState: vi.fn().mockResolvedValue([table]),
      listZones: vi.fn().mockResolvedValue([
        {
          id: "zone-comedor",
          name: "Dining room",
          displayOrder: 0,
          active: true,
          serviceMode: "table_tab",
        },
      ]),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
      menuState: vi.fn(async (zoneId: string) =>
        zoneId === "zone-comedor"
          ? {
              ...state([BREAKFAST, LUNCH], current.defaultMenuId ?? undefined),
              service: current.service,
            }
          : state([BREAKFAST, LUNCH], "breakfast"),
      ),
    });
    await signIn(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el);
    emit(shellGrid(el).shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "t2",
      seated: true,
    });
    await flush(el);
    const screen = tableScreen(el);
    const browser = screen.shadowRoot!.querySelector<
      HTMLElement & { store: import("./state/working-order.js").WorkingOrderStore }
    >("till-menu-browser")!;
    browser.store.addProduct({ ...menuOfferToTillProduct(offer(BREAKFAST), "v1") }, "1");
    await flush(el);
    current = lunch;
    await poll(el);
    expect(tableScreen(el).selectedMenuId).toBe("breakfast");
    expect(
      browser.store.lines.map((line) => [
        line.product.productId,
        line.quantity,
        line.product.unitPrice,
      ]),
    ).toEqual([["Toast", "1", "3.00"]]);
    const opened = tableScreen(el);
    expect(opened.service).toEqual(lunch.service);
    // A narrow table's menu sheet draws no open period; side by side draws it.
    expect(opened.shadowRoot!.querySelector("[data-menu-sheet]")).not.toBeNull();
    expect(opened.shadowRoot!.querySelector("[data-service-open]")).toBeNull();
    await resizeTestWindow(1280);
    host.style.width = "1280px";
    await resized(opened);
    expect(opened.shadowRoot!.querySelector("[data-service-open]")?.textContent?.trim()).toBe(
      "Open",
    );
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "counter" });
    await flush(el);
    expect(selected(el)).toBe("breakfast");
  });

  it("a table poll that stops the running menu blocks its dish and leaves nothing to send", async () => {
    const breakfast = {
      ...DINING_ROOM_OFFERS,
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Breakfast",
        periodOccurrenceKey: '["department","2026-10-12","Breakfast","08:00"]',
        keepOpen: null,
        closedZoneName: null,
      },
      menus: DINING_ROOM_OFFERS.menus.map((menu) => ({
        ...menu,
        orderable: menu.id === "breakfast",
      })),
    };
    const ended = {
      ...breakfast,
      defaultMenuId: null,
      menus: DINING_ROOM_OFFERS.menus.map((menu) => ({
        ...menu,
        orderable: false,
        endedPeriodName: null,
        isDefault: false,
      })),
    };
    let current: ZoneOffers = breakfast;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: tableFormFactor }),
      listZoneOffers: vi.fn(async (zoneId: string) =>
        zoneId === "zone-comedor" ? current : BAR_OFFERS,
      ),
      getTablesState: vi.fn().mockResolvedValue([table]),
      listZones: vi.fn().mockResolvedValue([
        {
          id: "zone-comedor",
          name: "Dining room",
          displayOrder: 0,
          active: true,
          serviceMode: "table_tab",
        },
      ]),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
      menuState: vi.fn(async (zoneId: string) =>
        zoneId === "zone-comedor"
          ? {
              ...state([BREAKFAST, LUNCH], current.defaultMenuId ?? undefined),
              service: current.service,
              menus: current.menus.map((menu) => ({
                menuId: menu.id,
                versionId: menu.versionId,
                orderable: menu.orderable,
                endedPeriodName: menu.endedPeriodName,
              })),
            }
          : state([BREAKFAST, LUNCH], "breakfast"),
      ),
    });
    await signIn(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el);
    emit(shellGrid(el).shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "t2",
      seated: true,
    });
    await flush(el);
    const screen = tableScreen(el);
    const browser = screen.shadowRoot!.querySelector<
      HTMLElement & { store: import("./state/working-order.js").WorkingOrderStore }
    >("till-menu-browser")!;
    browser.store.addProduct({ ...menuOfferToTillProduct(offer(BREAKFAST), "v1") }, "1");
    await flush(el);
    current = ended;
    await poll(el);
    expect(tableScreen(el).shadowRoot!.querySelector("till-menu-browser")).toBeNull();
    expect(
      tableScreen(el).shadowRoot!.querySelector("[data-last-orders-ended]")?.textContent?.trim(),
    ).toBe("Nothing can be ordered now.");
    expect(screen.shadowRoot!.querySelectorAll('[data-kind="custom_item"]')).toHaveLength(1);
    browser.store.addProduct(menuOfferToTillProduct(offer(BREAKFAST), "v1"), "1");
    browser.store.setLineQuantity(0, "2");
    expect(browser.store.lines.map((line) => [line.product.productId, line.quantity])).toEqual([
      ["Toast", "1"],
    ]);
    expect(browser.store.lines[0]?.blocked).toBe("period_ended");
    const order = tableScreen(el).shadowRoot!;
    const send = order.querySelector('[data-draft-action="send-all"]');
    expect(send).toHaveProperty("disabled", true);
    expect(send).toHaveProperty("variant", "secondary");
    expect(order.querySelector('[data-draft-action="fire-selected"]')).toBeNull();
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "counter" });
    await flush(el);
    expect(selected(el)).toBe("breakfast");
  });

  it("keeps the menu the table shows whatever the poll names for the table's zone", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: tableFormFactor }),
      listZoneOffers: vi.fn(async (zoneId: string) =>
        zoneId === "zone-comedor" ? DINING_ROOM_OFFERS : BAR_OFFERS,
      ),
      getTablesState: vi.fn().mockResolvedValue([table]),
      listZones: vi.fn().mockResolvedValue([
        {
          id: "zone-comedor",
          name: "Dining room",
          displayOrder: 0,
          active: true,
          serviceMode: "table_tab",
        },
      ]),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
      // Both zones name a default other than the table's menu, so a counter that follows its own
      // default cannot leave the table on the morning menu by coincidence.
      menuState: vi.fn(async () => state([BREAKFAST, LUNCH], "lunch")),
    });
    await signIn(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el);
    emit(shellGrid(el).shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "t2",
      seated: true,
    });
    await flush(el);
    expect(tableScreen(el).selectedMenuId).toBe("breakfast");

    await poll(el);
    expect(api.menuState.mock.calls.map((call) => call[0])).toContain("zone-comedor");
    expect(tableScreen(el).selectedMenuId).toBe("breakfast");
  });
});

describe("a dish whose period ended earlier today", () => {
  const breakfastRunning = {
    open: true,
    zoneOpen: true,
    periodName: "Breakfast",
    periodOccurrenceKey: '["department","2026-10-12","Breakfast","08:00"]',
    keepOpen: null,
    closedZoneName: null,
  };
  const lunchRunning = {
    ...breakfastRunning,
    periodName: "Lunch",
    periodOccurrenceKey: '["department","2026-10-12","Lunch","12:00"]',
  };
  /** Breakfast running (Breakfast orderable alone), or Lunch running with Breakfast ended earlier
   * today; `endedName` null leaves Breakfast neither orderable nor ended. */
  function menu(
    base: ZoneOffers,
    phase: "breakfast" | "lunch",
    endedName: string | null = "Breakfast",
  ): ZoneOffers {
    return {
      ...base,
      service: phase === "breakfast" ? breakfastRunning : lunchRunning,
      defaultMenuId: phase === "breakfast" ? "breakfast" : "lunch",
      menus: base.menus.map((menu) => ({
        ...menu,
        isDefault: menu.id === (phase === "breakfast" ? "breakfast" : "lunch"),
        orderable: phase === "breakfast" ? menu.id === "breakfast" : menu.id === "lunch",
        endedPeriodName: phase === "lunch" && menu.id === "breakfast" ? endedName : null,
      })),
    };
  }
  const polled = (current: ZoneOffers) => ({
    ...state([BREAKFAST, LUNCH], current.defaultMenuId ?? undefined),
    service: current.service,
    menus: current.menus.map((menu) => ({
      menuId: menu.id,
      versionId: menu.versionId,
      orderable: menu.orderable,
      endedPeriodName: menu.endedPeriodName,
    })),
  });
  /** Both menus offer the same dish. */
  const sharedDish = (base: ZoneOffers): ZoneOffers => ({
    ...base,
    offers: [
      ...base.offers,
      { ...offer(LUNCH), id: "offer-lunch-toast", productId: BREAKFAST.product },
    ],
  });

  async function counterAt(base: ZoneOffers, endedName: string | null = "Breakfast") {
    let current = menu(base, "breakfast");
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn(async () => current),
      listZoneOffers: vi.fn(async () => current),
      menuState: vi.fn(async () => polled(current)),
    });
    await signIn(el);
    add(el, BREAKFAST);
    await flush(el);
    current = menu(base, "lunch", endedName);
    await poll(el);
    return el;
  }
  const basketRoot = (el: TillApp) =>
    counter(el).shadowRoot!.querySelector("till-basket")!.shadowRoot!;
  const payHeld = (el: TillApp) =>
    counter(el).shadowRoot!.querySelector<HTMLElement & { held: boolean }>("till-tender-pay")!.held;

  it.each(["en-GB", "es-ES"] as const)(
    "is marked at the counter and does not hold Pay (%s)",
    async (locale) => {
      const previousLocale = currentLocale();
      try {
        const el = await counterAt(BAR_OFFERS);
        setLocale(locale);
        counter(el).store.emit("changed");
        await flush(el);
        expect(counter(el).store.lines[0]?.blocked).toBeUndefined();
        expect(
          basketRoot(el)
            .querySelector("[data-period-ended]")
            ?.textContent?.replace(/\s+/g, " ")
            .trim(),
        ).toBe(locale === "en-GB" ? "⚠ Breakfast ended" : "⚠ Ha terminado Breakfast");
        expect(payHeld(el)).toBe(false);
      } finally {
        setLocale(previousLocale);
      }
    },
  );

  it("is not marked when the running menu also sells it", async () => {
    const el = await counterAt(sharedDish(BAR_OFFERS));
    expect(counter(el).store.lines[0]?.blocked).toBeUndefined();
    expect(basketRoot(el).querySelector("[data-period-ended]")).toBeNull();
    expect(payHeld(el)).toBe(false);
  });

  it("from a menu neither running nor ended today stays blocked and holds Pay", async () => {
    const el = await counterAt(BAR_OFFERS, null);
    expect(counter(el).store.lines[0]?.blocked).toBe("period_ended");
    expect(basketRoot(el).querySelector("[data-period-ended]")).toBeNull();
    expect(basketRoot(el).textContent).toContain("Not on sale now");
    const bar = basketRoot(el).querySelector("wt-top-bar")!;
    expect(bar.shadowRoot!.querySelector(".back wt-button")).toBeEnabled();
    expect(payHeld(el)).toBe(true);
  });

  describe("on a table", () => {
    const table = {
      id: "t2",
      label: "2",
      shortName: "2",
      zoneId: "zone-comedor",
      state: "open-tab",
      hasOpenTab: true,
      tabLineCount: 0,
      tabTotal: "0.00",
      pendingDeliveries: 0,
      pendingToServe: 0,
      readyToServe: 0,
      timingBand: "fresh",
      nextReservation: null,
      today: null,
      signals: [],
      party: {
        kitchenNote: { scope: { partyId: "party-a" }, note: null, revision: 0, ownerRevision: 1 },
        id: "party-a",
        revision: 1,
        guestCount: 2,
        state: "open" as const,
        openingBillId: "wo-7",
        outstanding: "0.00",
        billCount: 1,
        tableIds: ["t2"],
        unsentDrafts: [],
        reminder: null,
      },
    };
    const DINING_ROOM_OFFERS = offers("zone-comedor", [BREAKFAST, LUNCH], "breakfast", "table_tab");

    async function openTable() {
      let current = menu(DINING_ROOM_OFFERS, "breakfast");
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: tableFormFactor }),
        listZoneOffers: vi.fn(async (zoneId: string) =>
          zoneId === "zone-comedor" ? current : BAR_OFFERS,
        ),
        getTablesState: vi.fn().mockResolvedValue([table]),
        listZones: vi.fn().mockResolvedValue([
          {
            id: "zone-comedor",
            name: "Dining room",
            displayOrder: 0,
            active: true,
            serviceMode: "table_tab",
          },
        ]),
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
        listDrafts: drafts.listDrafts,
        saveDraft: drafts.saveDraft,
        submitDraft: drafts.submitDraft,
        menuState: vi.fn(async (zoneId: string) =>
          zoneId === "zone-comedor" ? polled(current) : state([BREAKFAST, LUNCH], "breakfast"),
        ),
      });
      await signIn(el);
      emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
        tableId: "t2",
        seated: true,
      });
      await flush(el);
      const screen = () =>
        el.shadowRoot!.querySelector<HTMLElement>("till-table-order-screen")!.shadowRoot!;
      const browser = screen().querySelector<
        HTMLElement & { store: import("./state/working-order.js").WorkingOrderStore }
      >("till-menu-browser")!;
      const lunch = async (endedName: string | null = "Breakfast") => {
        current = menu(DINING_ROOM_OFFERS, "lunch", endedName);
        await poll(el);
      };
      const marks = () =>
        [...screen().querySelectorAll("till-basket")].flatMap((basket) => [
          ...basket.shadowRoot!.querySelectorAll("[data-period-ended]"),
        ]);
      return { el, screen, browser, lunch, marks };
    }

    it("marks the draft line and leaves the foot's Send enabled", async () => {
      const { el, screen, browser, lunch, marks } = await openTable();
      browser.store.addProduct(menuOfferToTillProduct(offer(BREAKFAST), "v1"), "1");
      await flush(el);
      await lunch();
      expect(browser.store.lines[0]?.blocked).toBeUndefined();
      expect(marks().map((mark) => mark.textContent?.replace(/\s+/g, " ").trim())).toEqual([
        "⚠ Breakfast ended",
      ]);
      expect(screen().querySelector("[data-flag-remove]")).toBeNull();
      const sendAll = screen().querySelector<HTMLElement & { disabled: boolean; variant: string }>(
        '[data-draft-action="send-all"]',
      )!;
      expect(sendAll.disabled).toBe(false);
      expect(sendAll.variant).toBe("primary");
    });
  });
});
