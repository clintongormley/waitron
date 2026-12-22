import { asPage } from "../test/page-layout.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { chooseRoom, navigate } from "../test/floor-navigation.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { appRefusal } from "../test/order-refusal.js";
import { answeredPartyAllergy } from "../test/answered-party-allergy.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { loadedAs } from "../test/page-load.js";
import { special } from "../test/set-menu-widgets.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  floorPartyBills,
  partyBillOf,
  cleanupWidgets,
  draftServer,
  mountWidget,
  notingPersonRefusals,
  type DraftServer,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillFloorScreen } from "./screens/till-floor-screen.js";
import type { WireFormFactor, CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { PartyBill, TableState, TableParty } from "./api/floor-api.js";
import type { TabLine, TabLines } from "./api/kitchen-api.js";
import type { MenuStateAnswer, TillMenuOffer, ZoneOffers } from "./api/menu-api.js";
import { DEFAULT_HOME_ORDER } from "@waitron/shared";
import { openModalsInside } from "@waitron/ui";
import { ServerRouter } from "./api/server-router.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import { setLocale, t } from "./i18n/t.js";
import { DRAFT_SAVE_DELAY_MS } from "./state/draft-sync.js";
import { toDraftLineInput } from "./state/draft-lines.js";
import { current } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import {
  beer,
  orderBackButton,
  leaveMenuSheet,
  resized,
  shownView,
  showView,
  tap as tapMenuDish,
} from "./screens/till-table-order-screen.test-helpers.js";

const unit = {
  id: "unit-each",
  staffName: "Staff unit",
  staffAbbreviation: "su",
  name: { es: "unidad", en: "unit" },
  abbreviation: { es: "ud", en: "ea" },
  precision: 0,
  hardwareUnit: null,
};

function offer(id: string, name: string, courseId: string | null = null): TillMenuOffer {
  return {
    id,
    menuId: "lunch",
    productId: `product-${id}`,
    grossPrice: null,
    unitPrice: "5.00",
    available: true,
    image: null,
    description: null,
    menuName: "Lunch",
    placements: [[]],
    name,
    customerName: null,
    kitchenName: null,
    unit,
    category: null,
    allergens: null,
    diet: null,
    dietOverride: null,
    dietaryDeclarations: [],
    courseId,
    offeredModifiers: [],
    variants: [],
  } satisfies TillMenuOffer;
}

function menu(
  version: string,
  prices: Record<string, string> = {},
  liveFields = "lf-1",
): ZoneOffers {
  const offers = [
    offer("offer-beer", "Beer", "drinks"),
    offer("offer-steak", "Steak", "mains"),
    offer("offer-flan", "Flan", "desserts"),
  ].map((each) => ({ ...each, unitPrice: prices[each.name] ?? each.unitPrice }));
  return {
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
      zoneId: "z1",
      departmentId: "department-bar",
      serviceMode: "table_tab",
    },
    defaultMenuId: "lunch",
    menus: [
      {
        id: "lunch",
        name: "Lunch",
        isDefault: true,
        orderable: true,
        endedPeriodName: null,
        audience: "customer",
        versionId: version,
        structure: {
          members: offers.map((each) => ({
            kind: "product" as const,
            menuItemId: each.id,
            productId: each.productId,
          })),
        },
        home: {
          shortcuts: [],
          order: DEFAULT_HOME_ORDER,
        },
      },
    ],
    offers,
    liveFields,
  };
}

function state(version: string, liveFields = "lf-1"): MenuStateAnswer {
  return {
    service: {
      open: true,
      zoneOpen: true,
      periodName: null,
      periodOccurrenceKey: null,
      keepOpen: null,
      closedZoneName: null,
    },
    menus: [{ menuId: "lunch", versionId: version, orderable: true, endedPeriodName: null }],
    unavailable: { products: [], optionLabels: [] },
    defaultMenuId: "lunch",
    liveFields,
  };
}

const courses = [
  { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] },
  { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
  { id: "desserts", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
];

function party(over: Partial<TableParty> = {}): TableParty {
  return {
    kitchenNote: {
      scope: { partyId: over.id ?? "v1" },
      note: null,
      revision: 0,
      ownerRevision: over.revision ?? 3,
    },
    id: "v1",
    revision: 3,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: "4",
    openingBillId: "wo-4",
    outstanding: "0.00",
    billCount: 1,
    tableIds: ["t4"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function table(id: string, label: string, tableParty: TableParty | null): TableState {
  return {
    id,
    label,
    shortName: label,
    zoneId: "z1",
    state: tableParty === null ? "free" : "open-tab",
    condition: tableParty === null ? "free" : "held",
    hasOpenTab: tableParty !== null,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: tableParty,
  };
}

const table4 = table("t4", "4", party());
const table7 = table(
  "t7",
  "7",
  party({ id: "v7", revision: 9, openingBillId: "wo-7", tableIds: ["t7"] }),
);

const table9 = {
  ...table("t9", "9", party({ id: "v9", openingBillId: "wo-9", tableIds: ["t9"] })),
  zoneId: "z2",
};

/** The till's limit on a floor read, `FLOOR_POLL_LIMIT_MS`. */
const FLOOR_READ_LIMIT_MS = 25_000;

const drillFormFactor = "pos" as const;

function till(formFactor: WireFormFactor) {
  return {
    locale: "en",
    invoiceLocale: "es-ES",
    venueName: "Bar Pepe",
    nif: "B12345678",
    orderFlow: "prepay" as const,
    courses,
    cardProvider: "none" as const,
    tipsEnabled: false,
    tipRates: ["5", "10", "15"],
    formFactor: formFactor,
    capabilities: ["print-receipt"] as CapabilityFlag[],
    inactivityTimeoutSeconds: null,
    nodeId: "n1",
    servers: [],
  };
}

let server: DraftServer;
let api: Record<string, ReturnType<typeof vi.fn>>;

function stubApi(overrides: Record<string, unknown> = {}) {
  for (const id of ["wo-7", "wo-9", "wo-new"]) server.bills.add(id);
  return notingPersonRefusals({
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"])),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: "Spanish" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "en",
      loginDefault: "en",
    }),
    getTill: vi.fn().mockResolvedValue(till(drillFormFactor)),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
    }),
    getDeviceStationScreen: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    listStaff: vi.fn().mockResolvedValue([]),
    listDefaultZoneOffers: vi.fn().mockResolvedValue({
      ...menu("v1"),
      context: { ...menu("v1").context, zoneId: "zc" },
    }),
    listZoneOffers: vi.fn().mockResolvedValue(menu("v1")),
    menuState: vi.fn(async () => state("v1")),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
    listZones: vi
      .fn()
      .mockResolvedValue([
        { id: "z1", name: "Comedor", displayOrder: 0, active: true, serviceMode: "table_tab" },
      ]),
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
    getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
    listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [], printProblems: [] }),
    submitGroups: vi.fn().mockRejectedValue(new Error("the table no longer sends groups inline")),
    listDrafts: server.listDrafts,
    saveDraft: server.saveDraft,
    submitDraft: server.submitDraft,
    takeOverDraft: server.takeOverDraft,
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }) as Record<string, ReturnType<typeof vi.fn>>;
}

async function mountApp(
  overrides: Record<string, unknown> = {},
  sessionActivity?: TillApp["sessionActivity"],
  theme?: "light" | "dark",
) {
  const { smallScreen = false, ...apiOverrides } = overrides;
  api = stubApi(apiOverrides);
  const mounted = await mountWidget<TillApp>(
    "till-app",
    {
      api: api as unknown as TillApi,
      smallScreen: smallScreen === true,
      ...(sessionActivity ? { sessionActivity } : {}),
    },
    theme,
  );
  Object.assign(api, answeredPartyAllergy(mounted.el));
  return mounted;
}

async function flush(el: TillApp, rounds = 3): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

function emit(source: Element, type: string, detail?: unknown): void {
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const lock = (el: TillApp) => el.shadowRoot!.querySelector<TillLockScreen>("till-lock-screen")!;
const shell = (el: TillApp) => el.shadowRoot!.querySelector<HTMLElement>("till-shell")!;
const cardGrid = (el: TillApp) => el;
const floor = (el: TillApp) =>
  cardGrid(el)?.shadowRoot?.querySelector<TillFloorScreen>("till-floor-screen") ?? null;
const tableOrder = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
  cardGrid(el)?.shadowRoot?.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
  null;

async function signIn(el: TillApp, personId = "p1", displayName = "Ana"): Promise<void> {
  server.personId = personId;
  server.personName = displayName;
  emit(lock(el), "logged-in", { personId, displayName, permissions: [] });
  await flush(el);
}

async function openTable(el: TillApp, tableId = "t4"): Promise<TillTableOrderScreen> {
  await flush(el);
  await signIn(el);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el)!, "open-table", { tableId, seated: true });
  await flush(el);
  return tableOrder(el)!;
}

async function back(el: TillApp): Promise<void> {
  orderBackButton(tableOrder(el)!).click();
  await waitForTableExit(el);
  await flush(el);
}

async function reopen(el: TillApp, tableId: string): Promise<TillTableOrderScreen> {
  emit(floor(el)!, "open-table", { tableId, seated: true });
  await flush(el);
  return tableOrder(el)!;
}

async function mountWithRouter(): Promise<{ el: TillApp; switchServer: () => Promise<void> }> {
  const data = new Map<string, string>();
  const router = new ServerRouter({
    origin: "https://box.deli.test",
    fetchImpl: vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch,
    storage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) },
  });
  api = stubApi();
  const { el } = await mountWidget<TillApp>("till-app", {
    api: api as unknown as TillApi,
    router,
  });
  const switchServer = async () => {
    router.dispatchEvent(
      new CustomEvent("server-changed", {
        detail: { from: "https://box.deli.test", to: "https://cloud.deli.test" },
      }),
    );
    await flush(el);
  };
  return { el, switchServer };
}

usePressClock();

describe("A768 a moved course or category is read again", () => {
  beforeEach(() => {
    server = draftServer();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanupWidgets();
  });

  async function poll(el: TillApp): Promise<void> {
    vi.advanceTimersByTime(15_000);
    await flush(el);
  }

  const zoneReads = () =>
    api.listZoneOffers.mock.calls.filter(([zoneId]) => zoneId === "z1").length;

  it("an open table reads its offers again when a poll names new live fields", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const before = zoneReads();
    const moved = menu("v1", {}, "lf-2");
    moved.offers = moved.offers.map((each) =>
      each.name === "Beer" ? { ...each, courseId: "mains" } : each,
    );
    api.listZoneOffers.mockResolvedValue(moved);
    api.menuState.mockImplementation(async () => state("v1", "lf-2"));
    await poll(el);
    expect(zoneReads()).toBe(before + 1);
    expect(tableOrder(el)!.products.find((p) => p.name === "Beer")!.courseId).toBe("mains");
  });

  it("an open table reads nothing more when a poll names the same live fields", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const before = api.listZoneOffers.mock.calls.length;
    const checks = api.menuState.mock.calls.length;
    api.menuState.mockImplementation(async () => state("v1", "lf-1"));
    await poll(el);
    expect(api.menuState.mock.calls.slice(checks).map(([zoneId]) => zoneId)).toContain("z1");
    expect(api.listZoneOffers.mock.calls.length).toBe(before);
  });
});

describe("A768 a held zone's menu", () => {
  beforeEach(() => {
    server = draftServer();
  });

  afterEach(() => {
    cleanupWidgets();
  });

  const beer = (el: TillApp) => tableOrder(el)!.products.find((p) => p.name === "Beer");

  it("a second open of a table in a zone already read sends no offers read and one menu-state read", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await back(el);
    api.listZoneOffers.mockClear();
    api.menuState.mockClear();
    const screen = await reopen(el, "t7");
    expect(api.listZoneOffers).not.toHaveBeenCalled();
    expect(api.menuState).toHaveBeenCalledTimes(1);
    expect(api.menuState.mock.calls[0]![0]).toBe("z1");
    expect(screen.draftStore).toBeTruthy();
    expect(beer(el)).toBeDefined();
  });

  it("a menu published while the zone was off screen is read again when the table opens", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await back(el);
    api.listZoneOffers.mockClear();
    api.listZoneOffers.mockResolvedValue(menu("v2", { Beer: "6.00" }));
    api.menuState.mockImplementation(async () => state("v2"));
    await reopen(el, "t7");
    await flush(el);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(1);
    expect(beer(el)!.unitPrice).toBe("6.00");
  });

  it("a table in a zone not yet read reads its offers", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await back(el);
    api.listZoneOffers.mockClear();
    await reopen(el, "t9");
    expect(api.listZoneOffers).toHaveBeenCalledWith("z2", { signal: expect.any(AbortSignal) });
  });

  it("a server switch forgets every held menu", async () => {
    const { el, switchServer } = await mountWithRouter();
    await openTable(el);
    await back(el);
    await switchServer();
    api.listZoneOffers.mockClear();
    await openTable(el, "t7");
    expect(api.listZoneOffers).toHaveBeenCalledWith("z1", { signal: expect.any(AbortSignal) });
  });

  it("a server switch forgets a menu the old server answers after it", async () => {
    const { el, switchServer } = await mountWithRouter();
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    let answerOld!: (value: ZoneOffers) => void;
    api.listZoneOffers.mockImplementationOnce(
      () => new Promise<ZoneOffers>((resolve) => (answerOld = resolve)),
    );
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    await switchServer();
    answerOld(menu("v1", { Beer: "9.99" }));
    await flush(el);
    api.listZoneOffers.mockClear();
    await openTable(el, "t7");
    expect(api.listZoneOffers).toHaveBeenCalledWith("z1", { signal: expect.any(AbortSignal) });
    expect(beer(el)!.unitPrice).toBe("5.00");
  });

  it("a new api forgets every held menu", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await back(el);
    const next = stubApi();
    el.api = next as unknown as TillApi;
    await flush(el);
    await reopen(el, "t7");
    expect(next.listZoneOffers).toHaveBeenCalledWith("z1", { signal: expect.any(AbortSignal) });
  });
});

describe("A768 a held zone's menu follows the server", () => {
  beforeEach(() => {
    server = draftServer();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanupWidgets();
  });

  async function poll(el: TillApp): Promise<void> {
    vi.advanceTimersByTime(15_000);
    await flush(el);
  }

  function later<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => (resolve = done));
    return { promise, resolve };
  }

  const beer = (el: TillApp) => tableOrder(el)!.products.find((p) => p.name === "Beer");

  function twoMenus(defaultMenuId: string): ZoneOffers {
    const base = menu("v1");
    const lunch = base.menus[0]!;
    return {
      ...base,
      defaultMenuId,
      menus: [
        { ...lunch, isDefault: defaultMenuId === "lunch" },
        { ...lunch, id: "dinner", name: "Dinner", isDefault: defaultMenuId === "dinner" },
      ],
    };
  }

  function twoMenuState(defaultMenuId: string): MenuStateAnswer {
    const base = state("v1");
    return {
      ...base,
      defaultMenuId,
      menus: [
        ...base.menus,
        { menuId: "dinner", versionId: "v1", orderable: true, endedPeriodName: null },
      ],
    };
  }

  it("a default menu changed while the zone was off screen is selected when the table opens again", async () => {
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue(twoMenus("lunch")),
      menuState: vi.fn(async () => twoMenuState("lunch")),
    });
    await openTable(el);
    expect(tableOrder(el)!.selectedMenuId).toBe("lunch");
    await back(el);
    api.menuState.mockImplementation(async () => twoMenuState("dinner"));
    await reopen(el, "t7");
    await poll(el);
    expect(tableOrder(el)!.selectedMenuId).toBe("dinner");
  });

  it("a check for the table just left loads nothing into the next table while it opens", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await back(el);
    const check = later<MenuStateAnswer>();
    api.menuState.mockImplementationOnce(() => check.promise);
    await reopen(el, "t7");
    await back(el);
    const z2 = later<ZoneOffers>();
    api.listZoneOffers.mockClear();
    api.listZoneOffers.mockImplementation((zoneId: string) =>
      zoneId === "z2" ? z2.promise : Promise.resolve(menu("v2", { Beer: "6.00" })),
    );
    emit(floor(el)!, "open-table", { tableId: "t9", seated: true });
    await flush(el);
    check.resolve(state("v2"));
    await flush(el);
    expect(api.listZoneOffers.mock.calls.map(([zoneId]) => zoneId)).toEqual(["z2"]);
    z2.resolve({
      ...menu("v1", { Beer: "8.00" }),
      context: { ...menu("v1").context, zoneId: "z2" },
    });
    await flush(el);
    expect(beer(el)!.unitPrice).toBe("8.00");
  });

  it("a poll after both held opens' checks have answered keeps the menu the table shows", async () => {
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue(twoMenus("lunch")),
      menuState: vi.fn(async () => twoMenuState("lunch")),
    });
    await openTable(el);
    await back(el);
    const first = later<MenuStateAnswer>();
    const second = later<MenuStateAnswer>();
    api.menuState.mockImplementationOnce(() => first.promise);
    api.menuState.mockImplementationOnce(() => second.promise);
    await reopen(el, "t7");
    await back(el);
    await reopen(el, "t4");
    first.resolve(twoMenuState("lunch"));
    await flush(el);
    second.resolve(twoMenuState("lunch"));
    await flush(el);
    api.menuState.mockImplementation(async () => twoMenuState("dinner"));
    await poll(el);
    expect(tableOrder(el)!.selectedMenuId).toBe("lunch");
  });

  it("an older menu read answering after a newer one does not replace it", async () => {
    const { el } = await mountApp();
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    const older = later<ZoneOffers>();
    const newer = later<ZoneOffers>();
    api.listZoneOffers.mockImplementationOnce(() => older.promise);
    api.listZoneOffers.mockImplementationOnce(() => newer.promise);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    newer.resolve(menu("v1", { Beer: "7.00" }));
    await flush(el);
    older.resolve(menu("v1", { Beer: "6.00" }));
    await flush(el);
    expect(beer(el)!.unitPrice).toBe("7.00");
    await back(el);
    api.listZoneOffers.mockClear();
    await reopen(el, "t4");
    expect(api.listZoneOffers).not.toHaveBeenCalled();
    expect(beer(el)!.unitPrice).toBe("7.00");
  });
});

describe("A768 the left draft saves in the background", () => {
  beforeEach(() => {
    setLocale("en");
    server = draftServer();
  });

  afterEach(() => {
    cleanupWidgets();
  });

  const banner = (el: TillApp) => appRefusal(el);
  const rows = (el: TillApp) =>
    tableOrder(el)!.draftStore?.lines.map((line) => `${line.product.name} ×${line.quantity}`) ??
    null;
  const savedLines = () =>
    server.drafts.flatMap((each) =>
      each.lines.map((line) => `${line.menuItemId} ×${Number(line.quantity)}`),
    );

  async function tap(el: TillApp, name: string): Promise<void> {
    [
      ...tableOrder(el)!
        .shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!
        .shadowRoot!.querySelectorAll<HTMLElement>("wt-button"),
    ]
      .find((button) => button.querySelector(".name")?.textContent === name)!
      .click();
    await flush(el);
  }

  /** Holds the next save until the returned function is called, then saves it as the person who
   * sent it, or fails it with `error`. */
  function holdNextSave(): (error?: unknown) => void {
    let answer!: (error?: unknown) => void;
    const held = new Promise<unknown>((resolve) => (answer = resolve));
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      const sentBy = server.personId;
      const error = await held;
      if (error !== undefined) throw error;
      const now = server.personId;
      server.personId = sentBy;
      const saved = server.save(partyId, save);
      server.personId = now;
      return server.snapshot(saved);
    });
    return answer;
  }

  it("another party's table shows its order before the left draft's save answers", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await back(el);
    await reopen(el, "t7");
    expect(tableOrder(el)!.draftStore).not.toBeNull();
    expect(tableOrder(el)!.party?.id).toBe("v7");
    release();
    await flush(el);
    expect(savedLines()).toContain("offer-beer ×1");
  });

  /** Opens Table 7 from Table 4's order screen, so the save of Table 4's draft is the release's own. */
  async function moveToTable7(el: TillApp): Promise<void> {
    emit(tableOrder(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
  }

  it("moving guests reloads the tables within the floor read's limit while a save has no answer", async () => {
    // A server answers a party's bills, and the editor state of each, for that party's bills only.
    const billsOf = (partyId: string) => [partyBillOf(partyId, partyId === "v1" ? "wo-4" : "wo-9")];
    const { el } = await mountApp({
      getPartyBills: vi.fn(async (partyId: string) => billsOf(partyId)),
      listDrafts: vi.fn(async (...args: Parameters<DraftServer["listDrafts"]>) => {
        const answer = await server.listDrafts(...args);
        const own = new Set(billsOf(args[0]).map((bill) => bill.workingOrderId));
        return { ...answer, billEdits: answer.billEdits.filter((edit) => own.has(edit.billId)) };
      }),
      moveGuests: vi.fn().mockResolvedValue({ partyId: "v1", billIds: ["wo-4"] }),
    });
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    expect(api.saveDraft).toHaveBeenCalledOnce();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const reloads = api.getTablesState.mock.calls.length;

      emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
      await vi.advanceTimersByTimeAsync(0);
      expect(api.moveGuests).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(FLOOR_READ_LIMIT_MS - 1);
      expect(api.getTablesState).toHaveBeenCalledTimes(reloads);
      await vi.advanceTimersByTimeAsync(1);

      expect(api.getTablesState).toHaveBeenCalledTimes(reloads + 1);
      release();
      await vi.advanceTimersByTimeAsync(0);
    } finally {
      vi.useRealTimers();
    }
    expect(savedLines()).toContain("offer-beer ×1");
  });

  it("a timed read slower than the floor read's limit still shows the order after a read failed", async () => {
    const SLOW_READ_MS = FLOOR_READ_LIMIT_MS + 5_000;
    let slow = false;
    const { el } = await mountApp({
      listDrafts: vi.fn(async (...args: Parameters<DraftServer["listDrafts"]>) => {
        if (slow) await new Promise((resolve) => setTimeout(resolve, SLOW_READ_MS));
        return server.listDrafts(...args);
      }),
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    api.listDrafts.mockRejectedValueOnce(new TypeError("offline"));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(tableOrder(el)!.draftStore).toBeNull();
      slow = true;

      await vi.advanceTimersByTimeAsync(15_000 + SLOW_READ_MS);
      await el.updateComplete;

      expect(tableOrder(el)!.draftStore).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a background save that fails is said on the next table", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(banner(el)).toBeNull();
    release(new TypeError("Failed to fetch"));
    await flush(el);
    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(banner(el)!.textContent).toContain(t("table.draft_save_failed"));
  });

  it("reopening a failed left draft reads the saved bill before offering its local candidate", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    await back(el);
    const reads = api.listDrafts.mock.calls.length;
    const saves = api.saveDraft.mock.calls.length;
    await reopen(el, "t4");
    await flush(el, 6);
    expect(api.listDrafts.mock.calls.slice(reads).map(([id]) => id)).toContain("v1");
    expect(rows(el)).toEqual([]);
    expect(
      tableOrder(el)!.retainedDraft?.lines.map((line) => `${line.product.name} ×${line.quantity}`),
    ).toEqual(["Beer ×1"]);
    expect(api.saveDraft.mock.calls.length).toBe(saves);
    expect(savedLines()).toEqual([]);
  });

  it("a background save refused for another reason says it on the next table", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release({ code: "draft.taken_over", status: 409, ownerName: "Bea" });
    await flush(el);
    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(banner(el)!.textContent).toContain("Bea");
  });

  it("a background save refused for an ended session says nothing", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release({ code: "session.required", status: 401 });
    await flush(el);
    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(banner(el)).toBeNull();
  });

  it("signing out fences unsent local edits while an earlier background save completes", async () => {
    const savedBy: string[] = [];
    const { el } = await mountApp({
      saveDraft: vi.fn(async (...args: Parameters<DraftServer["saveDraft"]>) => {
        savedBy.push(server.personId);
        return server.saveDraft(...args);
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await back(el);
    await reopen(el, "t7");
    expect(tableOrder(el)!.party?.id).toBe("v7");
    await tap(el, "Steak");
    emit(shell(el), "logout");
    await flush(el);
    expect(api.logout).not.toHaveBeenCalled();
    release();
    await flush(el);
    expect(api.logout).toHaveBeenCalledOnce();
    await signIn(el, "p2", "Bea");
    await flush(el);
    expect(savedBy).not.toContain("p2");
    expect(savedLines()).toEqual(["offer-beer ×1"]);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await reopen(el, "t7");
    expect(tableOrder(el)!.retainedDraft).toBeNull();
    expect(rows(el)).toEqual([]);
    emit(shell(el), "logout");
    await flush(el, 6);
    await signIn(el, "p1", "Ana");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await reopen(el, "t7");
    expect(rows(el)).toEqual([]);
    expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual([
      "Steak",
    ]);
    expect(savedBy).not.toContain("p2");
  });

  it("the same party's table still waits for its own save", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await back(el);
    await reopen(el, "t4");
    expect(tableOrder(el)?.draftStore ?? null).toBeNull();
    release();
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("A, B, then A again waits for A's own save", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await back(el);
    await reopen(el, "t7");
    await back(el);
    const reads = api.listDrafts.mock.calls.length;
    await reopen(el, "t4");
    expect(tableOrder(el)?.draftStore ?? null).toBeNull();
    expect(api.listDrafts.mock.calls.slice(reads).map(([partyId]) => partyId)).not.toContain("v1");
    release();
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×1"]);
    await tap(el, "Steak");
    await back(el);
    expect(banner(el)).toBeNull();
    expect(savedLines()).toEqual(["offer-beer ×1", "offer-steak ×1"]);
  });

  it("a server switch lets go of a left draft's save sent to the old server", async () => {
    const { el, switchServer } = await mountWithRouter();
    await openTable(el);
    await tap(el, "Beer");
    holdNextSave();
    await moveToTable7(el);
    await switchServer();
    await openTable(el, "t4");
    expect(tableOrder(el)?.party?.id).toBe("v1");
    expect(rows(el)).toEqual([]);
  });

  it("a background save that fails leaves the next table's own error showing", async () => {
    const { el } = await mountApp({
      listDrafts: vi.fn(async (...args: Parameters<DraftServer["listDrafts"]>) => {
        if (args[0] === "v7") throw new TypeError("Failed to fetch");
        return server.listDrafts(...args);
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    expect(banner(el)!.textContent).toContain(t("table.draft_read_failed"));
    release(new TypeError("Failed to fetch"));
    await flush(el);
    expect(banner(el)!.textContent).toContain(t("table.draft_read_failed"));
  });

  it("signing in again resumes the left party's draft only once its save answers", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    emit(shell(el), "logout");
    await flush(el);
    const reads = api.listDrafts.mock.calls.length;
    await signIn(el);
    expect(api.listDrafts.mock.calls.slice(reads).map(([partyId]) => partyId)).not.toContain("v1");
    release();
    await flush(el, 6);
    expect(api.listDrafts.mock.calls.slice(reads).map(([partyId]) => partyId)).toContain("v1");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await reopen(el, "t4");
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("a failed left draft is reviewed separately before the same person explicitly saves it", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    expect(tableOrder(el)!.party?.id).toBe("v7");
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    expect(banner(el)!.textContent).toContain(t("table.draft_save_failed"));
    await back(el);
    await reopen(el, "t4");
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(savedLines()).toEqual([]);
    expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(savedLines()).toEqual([]);
    await back(el);
    expect(savedLines()).toEqual(["offer-beer ×1"]);
  });

  it("a left draft whose save and the next table's menu both failed is shown when its table opens again", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, { ...table7, zoneId: "z2" }, table9]),
      listZoneOffers: vi
        .fn()
        .mockResolvedValueOnce(menu("v1"))
        .mockRejectedValueOnce(new TypeError("Failed to fetch menu"))
        .mockResolvedValue(menu("v1")),
    });
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release(new TypeError("Failed to fetch save"));
    await flush(el, 6);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el, 6);
    await reopen(el, "t4");
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Beer ×1"]);
    await back(el);
    expect(savedLines()).toEqual(["offer-beer ×1"]);
  });

  it("a left draft whose background save was refused is read afresh when its table opens again", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release({ code: "product.not_sold_separately", status: 409 });
    await flush(el, 6);
    await back(el);
    await reopen(el, "t4");
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
  });

  it("signing out retains an unanswered left draft privately without sending another save", async () => {
    const savedBy: string[] = [];
    const calls: string[] = [];
    const { el } = await mountApp({
      saveDraft: vi.fn(async (...args: Parameters<DraftServer["saveDraft"]>) => {
        savedBy.push(server.personId);
        calls.push("save");
        return server.saveDraft(...args);
      }),
      logout: vi.fn(async () => void calls.push("logout")),
    });
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    calls.length = 0;
    emit(shell(el), "logout");
    await flush(el, 6);
    expect(calls).toEqual(["logout"]);
    expect(savedLines()).toEqual([]);
    await signIn(el, "p2", "Bea");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await reopen(el, "t4");
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(savedBy).not.toContain("p2");
    expect(tableOrder(el)!.retainedDraft).toBeNull();
    emit(shell(el), "logout");
    await flush(el, 6);
    await signIn(el, "p1", "Ana");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await reopen(el, "t4");
    expect(rows(el)).toEqual([]);
    expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(savedBy).toEqual(["p1"]);
    expect(savedLines()).toEqual([]);
  });

  /** Records who each save was sent as, the held one included. */
  function mountRecordingSaves(): { savedBy: string[]; mounted: ReturnType<typeof mountApp> } {
    const savedBy: string[] = [];
    const mounted = mountApp({
      saveDraft: vi.fn(async (...args: Parameters<DraftServer["saveDraft"]>) => {
        savedBy.push(server.personId);
        return server.saveDraft(...args);
      }),
    });
    return { savedBy, mounted };
  }

  /** The device is refused and the till starts again on the lock screen, with no sign-out. */
  async function restartWithoutSignOut(el: TillApp): Promise<void> {
    emit(shell(el), "device-unauthorized");
    await flush(el, 6);
    expect(lock(el)).not.toBeNull();
  }

  it("after a restart with no sign-out, the next person never sees or saves the order kept for the one before", async () => {
    const { savedBy, mounted } = mountRecordingSaves();
    const { el } = await mounted;
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    await restartWithoutSignOut(el);
    await signIn(el, "p2", "Bea");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await reopen(el, "t4");
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(savedBy).toEqual(["p1"]);
  });

  it("after a restart with no sign-out, the next person's sign-out does not send the order kept for the one before", async () => {
    const { savedBy, mounted } = mountRecordingSaves();
    const { el } = await mounted;
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    await restartWithoutSignOut(el);
    await signIn(el, "p2", "Bea");
    emit(shell(el), "logout");
    await flush(el, 6);
    expect(api.logout).toHaveBeenCalledOnce();
    expect(savedBy).toEqual(["p1"]);
  });

  it("after a restart with no sign-out, a left order whose save fails once the next person is in is not theirs", async () => {
    const { savedBy, mounted } = mountRecordingSaves();
    const { el } = await mounted;
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    await restartWithoutSignOut(el);
    await signIn(el, "p2", "Bea");
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await reopen(el, "t4");
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    emit(shell(el), "logout");
    await flush(el, 6);
    expect(savedBy).toEqual(["p1"]);
  });

  it("after a restart with no sign-out, its author reviews a kept candidate before saving again", async () => {
    const { savedBy, mounted } = mountRecordingSaves();
    const { el } = await mounted;
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    await restartWithoutSignOut(el);
    await signIn(el, "p1", "Ana");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await reopen(el, "t4");
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(savedBy).toEqual(["p1"]);
    expect(savedLines()).toEqual([]);
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(savedBy).toEqual(["p1"]);
    await back(el);
    expect(savedBy).toEqual(["p1", "p1"]);
    expect(savedLines()).toEqual(["offer-beer ×1"]);
  });

  /** Holds the next sign-in's zone read until the returned function is called. */
  function holdNextZones(): () => void {
    let answer!: () => void;
    api.getDeviceZones!.mockImplementationOnce(
      () =>
        new Promise((resolve) => (answer = () => resolve(deviceZonesFixture(undefined, ["z1"])))),
    );
    return () => answer();
  }

  it("after a restart with no sign-out, a reopen waiting on a left order's save does not save it as the next person while their sign-in loads", async () => {
    const { savedBy, mounted } = mountRecordingSaves();
    const { el } = await mounted;
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    await back(el);
    await reopen(el, "t4");
    await restartWithoutSignOut(el);
    const zones = holdNextZones();
    await signIn(el, "p2", "Bea");
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    zones();
    await flush(el, 6);
    expect(savedBy).toEqual(["p1"]);
    expect(server.drafts).toEqual([]);
  });

  it("after a restart with no sign-out, a left order's save queued behind one still out is not sent as the next person", async () => {
    const { savedBy, mounted } = mountRecordingSaves();
    const { el } = await mounted;
    await openTable(el);
    const release = holdNextSave();
    await tap(el, "Beer");
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await tap(el, "Beer");
    await moveToTable7(el);
    await restartWithoutSignOut(el);
    await signIn(el, "p2", "Bea");
    await flush(el, 6);
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    expect(savedBy).toEqual(["p1"]);
    expect(server.drafts).toEqual([]);
    expect(banner(el)).toBeNull();
  });

  it("after a restart with no sign-out, the order on screen is not saved as the next person while their sign-in loads", async () => {
    const { savedBy, mounted } = mountRecordingSaves();
    const { el } = await mounted;
    await openTable(el);
    const release = holdNextSave();
    await tap(el, "Beer");
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await tap(el, "Beer");
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await restartWithoutSignOut(el);
    const zones = holdNextZones();
    await signIn(el, "p2", "Bea");
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    zones();
    await flush(el, 6);
    expect(savedBy).toEqual(["p1"]);
    expect(server.drafts).toEqual([]);
  });

  it("after a restart with no sign-out, an order kept for the one before is not saved as the next person by a reopen still reading its bills", async () => {
    const savedBy: string[] = [];
    const bills = [
      {
        workingOrderId: "wo-4",
        partyId: "v1",
        status: "open",
        revision: 0,
        invoiceType: "F2",
        recipient: null,
        label: null,
        billNumber: 1,
        billName: null,
        total: "0.00",
        outstanding: "0.00",
        hasPayments: false,
        receiptAvailable: false,
      },
    ];
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([table("t4", "4", party({ openingBillId: null })), table7, table9]),
      getPartyBills: vi.fn().mockResolvedValue(bills),
      saveDraft: vi.fn(async (...args: Parameters<DraftServer["saveDraft"]>) => {
        savedBy.push(server.personId);
        return server.saveDraft(...args);
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    await back(el);
    let answerBills!: () => void;
    api.getPartyBills!.mockImplementationOnce(
      () => new Promise((resolve) => (answerBills = () => resolve(bills))),
    );
    await reopen(el, "t4");
    await restartWithoutSignOut(el);
    const zones = holdNextZones();
    await signIn(el, "p2", "Bea");
    answerBills();
    await flush(el, 6);
    zones();
    await flush(el, 6);
    expect(savedBy).toEqual(["p1"]);
    expect(server.drafts).toEqual([]);
  });

  it("after a restart with no sign-out, the next person is not left loading a table behind a left order's save that never answers", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    holdNextSave();
    await moveToTable7(el);
    await back(el);
    await reopen(el, "t4");
    expect(tableOrder(el)?.draftStore ?? null).toBeNull();
    await restartWithoutSignOut(el);
    await signIn(el, "p2", "Bea");
    await flush(el, 6);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    await reopen(el, "t4");
    await flush(el, 6);
    expect(tableOrder(el)!.party?.id).toBe("v1");
    expect(rows(el)).toEqual([]);
  });

  /** Table 9 free, its seating held until `seat` is called, and who each save was sent as. */
  function mountHeldSeating(): {
    savedBy: string[];
    seat: () => void;
    mounted: ReturnType<typeof mountApp>;
  } {
    const savedBy: string[] = [];
    const free = table("t9", "9", null);
    const seated = table(
      "t9",
      "9",
      party({ id: "v-new", revision: 0, openingBillId: "wo-new", tableIds: ["t9"] }),
    );
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    const mounted = mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table7, free]),
      seatTable: vi.fn(async () => {
        await held;
        vi.mocked(api.getTablesState).mockResolvedValue([table4, table7, seated]);
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
      saveDraft: vi.fn(async (...args: Parameters<DraftServer["saveDraft"]>) => {
        savedBy.push(server.personId);
        return server.saveDraft(...args);
      }),
    });
    return { savedBy, seat: () => answer(), mounted };
  }

  async function seatTable9WithBeer(el: TillApp): Promise<void> {
    await openTable(el, "t9");
    await tap(el, "Beer");
    emit(tableOrder(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);
    expect(api.seatTable).toHaveBeenCalledOnce();
  }

  const pastSaveDelay = () =>
    new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
  const beersOwnedBy = (personId: string) =>
    server.drafts
      .filter((draft) => draft.ownerId === personId)
      .flatMap((draft) => draft.lines.map((line) => line.menuItemId));

  it("after a restart with no sign-out, lines carried to a table whose seating answers once the next person is in are not saved as them", async () => {
    const { savedBy, seat, mounted } = mountHeldSeating();
    const { el } = await mounted;
    await seatTable9WithBeer(el);
    await restartWithoutSignOut(el);
    await signIn(el, "p2", "Bea");
    await flush(el, 6);
    seat();
    await flush(el, 6);
    await pastSaveDelay();
    await flush(el, 6);
    expect(savedBy).not.toContain("p2");
    expect(beersOwnedBy("p2")).not.toContain("offer-beer");
  });

  it("after a restart with no sign-out, lines carried to a table whose seating answers while the next person's sign-in loads are not saved as them", async () => {
    const { savedBy, seat, mounted } = mountHeldSeating();
    const { el } = await mounted;
    await seatTable9WithBeer(el);
    await restartWithoutSignOut(el);
    const zones = holdNextZones();
    await signIn(el, "p2", "Bea");
    seat();
    await flush(el, 6);
    await pastSaveDelay();
    await flush(el, 6);
    zones();
    await flush(el, 6);
    await pastSaveDelay();
    await flush(el, 6);
    expect(savedBy).not.toContain("p2");
    expect(beersOwnedBy("p2")).not.toContain("offer-beer");
  });

  it("after a restart with no sign-out, lines carried to a table whose seating answers once the same person is back in are saved as them", async () => {
    const { savedBy, seat, mounted } = mountHeldSeating();
    const { el } = await mounted;
    await seatTable9WithBeer(el);
    await restartWithoutSignOut(el);
    await signIn(el, "p1", "Ana");
    await flush(el, 6);
    seat();
    await flush(el, 6);
    await pastSaveDelay();
    await flush(el, 6);
    expect(savedBy).toEqual(["p1"]);
    expect(beersOwnedBy("p1")).toEqual(["offer-beer"]);
  });

  it("after a restart with no sign-out, a left order's save refused for its person once the next person is in signs nobody out", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    await restartWithoutSignOut(el);
    await signIn(el, "p2", "Bea");

    release({ code: "session.person_not_signed_in", status: 409 });
    await flush(el, 6);

    expect(lock(el)).toBeNull();
    expect(shell(el)).not.toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
  });

  it("after a restart with no sign-out, the on-screen order's save refused for its person while the next person's sign-in loads does not stop that sign-in", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const release = holdNextSave();
    await tap(el, "Beer");
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await restartWithoutSignOut(el);
    const zones = holdNextZones();
    await signIn(el, "p2", "Bea");

    release({ code: "session.person_not_signed_in", status: 409 });
    await flush(el, 6);
    zones();
    await flush(el, 6);

    expect(lock(el)).toBeNull();
    expect(shell(el)).not.toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
  });

  it("after a restart with no sign-out, a draft opened for one person while their sign-in loads stops reading once another person starts signing in", async () => {
    const { mounted } = mountRecordingSaves();
    const { el } = await mounted;
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    await back(el);
    await reopen(el, "t4");
    await restartWithoutSignOut(el);
    holdNextZones();
    await signIn(el, "p2", "Bea");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const settleTimers = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        for (let i = 0; i < 3; i++) {
          await vi.advanceTimersByTimeAsync(0);
          await el.updateComplete;
        }
      };
      release(new TypeError("Failed to fetch"));
      await settleTimers(0);
      const reads = api.listDrafts!.mock.calls.length;
      holdNextZones();
      server.personId = "p1";
      server.personName = "Ana";
      emit(shell(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await settleTimers(15_000);
      expect(api.listDrafts!.mock.calls.length).toBe(reads);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a server switch lets go of a left draft whose background save got no answer", async () => {
    const { el, switchServer } = await mountWithRouter();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    release(new TypeError("Failed to fetch"));
    await flush(el, 6);
    await switchServer();
    const saves = api.saveDraft.mock.calls.length;
    await openTable(el, "t4");
    await flush(el, 6);
    expect(tableOrder(el)?.party?.id).toBe("v1");
    expect(rows(el)).toEqual([]);
    expect(api.saveDraft.mock.calls.length).toBe(saves);
  });

  it("leaving while a move waits for a background save never reads or moves the abandoned destination", async () => {
    const { el } = await mountApp({
      moveGuests: vi.fn().mockResolvedValue({ partyId: "v1", billIds: ["wo-4", "wo-7"] }),
    });
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    emit(tableOrder(el)!, "move-guests", { toTableId: "t4" });
    await flush(el, 6);
    await back(el);
    await reopen(el, "t9");
    expect(tableOrder(el)!.party?.id).toBe("v9");
    const reads = api.listDrafts.mock.calls.length;
    release();
    await flush(el, 6);
    expect(api.listDrafts.mock.calls.slice(reads).map(([partyId]) => partyId)).not.toContain("v1");
    expect(api.moveGuests).not.toHaveBeenCalled();
    expect(tableOrder(el)!.party?.id).toBe("v9");
    expect(rows(el)).toEqual([]);
    expect(savedLines()).toEqual(["offer-beer ×1"]);
  });

  it("moving guests onto the table just left waits for its own save", async () => {
    const moveGuests = vi.fn().mockResolvedValue({ partyId: "v1", billIds: ["wo-4", "wo-7"] });
    // A server answers a party's bills, and the editor state of each, for that party's bills only.
    const billsOf = (partyId: string) =>
      partyId === "v7"
        ? [partyBillOf("v7", "wo-7")]
        : [
            partyBillOf("v1", "wo-4"),
            ...(moveGuests.mock.calls.length > 0 ? [partyBillOf("v1", "wo-7", 2)] : []),
          ];
    const { el } = await mountApp({
      getPartyBills: vi.fn(async (partyId: string) => billsOf(partyId)),
      listDrafts: vi.fn(async (...args: Parameters<DraftServer["listDrafts"]>) => {
        const answer = await server.listDrafts(...args);
        const own = new Set(billsOf(args[0]).map((bill) => bill.workingOrderId));
        return { ...answer, billEdits: answer.billEdits.filter((edit) => own.has(edit.billId)) };
      }),
      moveGuests,
    });
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await moveToTable7(el);
    expect(tableOrder(el)!.party?.id).toBe("v7");
    api.getTablesState.mockResolvedValue([
      table("t4", "4", party({ revision: 4, tableIds: ["t4", "t7"] })),
      table("t7", "7", party({ revision: 4, tableIds: ["t4", "t7"] })),
      table9,
    ]);
    const reads = api.listDrafts.mock.calls.length;
    emit(tableOrder(el)!, "move-guests", { toTableId: "t4" });
    await flush(el, 6);
    expect(api.moveGuests).not.toHaveBeenCalled();
    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(api.listDrafts.mock.calls.slice(reads).map(([partyId]) => partyId)).not.toContain("v1");
    release();
    await flush(el, 6);
    expect(api.moveGuests).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.party?.id).toBe("v1");
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(rows(el)).toEqual([]);
    await tap(el, "Steak");
    await back(el);
    expect(banner(el)).toBeNull();
    expect(savedLines()).toEqual(["offer-beer ×1", "offer-steak ×1"]);
  });
});

describe("A768 the order screen shows at once", () => {
  beforeEach(() => {
    setLocale("en");
    server = draftServer();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanupWidgets();
  });

  const banner = (el: TillApp) => appRefusal(el);
  const loadingLine = (el: TillApp) =>
    tableOrder(el)?.shadowRoot?.querySelector<HTMLElement>("[data-loading]") ?? null;
  const opening = (el: TillApp) => (el as unknown as { tableOpening: boolean }).tableOpening;
  const orderTabFormFactor = "pos" as const;

  function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => (resolve = done));
    return { promise, resolve };
  }

  const savedBeers = () =>
    server.drafts.flatMap((each) =>
      each.lines.map((line) => `${line.menuItemId} ×${Number(line.quantity)}`),
    );

  async function onFloor(el: TillApp): Promise<void> {
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
  }

  async function tap(el: TillApp, name: string): Promise<void> {
    [
      ...tableOrder(el)!
        .shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!
        .shadowRoot!.querySelectorAll<HTMLElement>("wt-button"),
    ]
      .find((button) => button.querySelector(".name")?.textContent === name)!
      .click();
    await flush(el);
  }

  function holdNextSave(): () => void {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      const sentBy = server.personId;
      await held;
      const now = server.personId;
      server.personId = sentBy;
      const saved = server.save(partyId, save);
      server.personId = now;
      return server.snapshot(saved);
    });
    return answer;
  }

  const orderPushes = () =>
    vi
      .mocked(history.pushState)
      .mock.calls.filter(([, , url]) => String(url).includes("/table/t4/bill/wo-4"));
  const orderReplaces = () =>
    vi
      .mocked(history.replaceState)
      .mock.calls.filter(([, , url]) => String(url).includes("/table/t4/bill/wo-4"));

  it("the order screen names the table and guests before the table's reads answer", async () => {
    const lines = deferred<{ lines: never[]; revision: number }>();
    const drafts = deferred<void>();
    const { el } = await mountApp({
      getTabLines: vi.fn(() => lines.promise),
      listDrafts: vi.fn(async (...args: Parameters<DraftServer["listDrafts"]>) => {
        await drafts.promise;
        return server.listDrafts(...args);
      }),
    });
    await onFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 1);
    expect(tableOrder(el)!.loading).toBe(true);
    expect(loadingLine(el)).not.toBeNull();
    const bar = tableOrder(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-top-bar"]>(
      "wt-top-bar[data-order-top-bar]",
    );
    expect(bar?.heading).toBe("4");
    expect(bar?.subtitle).toBe("2 guests");
    lines.resolve({ lines: [], revision: 0 });
    drafts.resolve();
    await flush(el);
    expect(tableOrder(el)!.loading).toBe(false);
    expect(tableOrder(el)!.draftStore).toBeTruthy();
  });

  it("retries the first menu read on the order screen before opening the table", async () => {
    const previous = [innerWidth, innerHeight] as const;
    await page.viewport(1280, 844);
    onTestFinished(() => page.viewport(...previous));
    const silent = deferred<ZoneOffers>();
    const { el } = await mountApp();
    await onFloor(el);
    const offers = menu("v1", { Beer: "7.00" });
    const next = { ...offers, context: { ...offers.context, zoneId: "z2" } };
    api.listZoneOffers.mockImplementationOnce(() => silent.promise).mockResolvedValue(next);
    const browser = () => tableOrder(el)?.shadowRoot?.querySelector("till-menu-browser");
    const retry = () =>
      browser()?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-retry]");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(floor(el)!, "open-table", { tableId: "t9", seated: true });
      await vi.advanceTimersByTimeAsync(15_000);
      expect(retry()).toBeTruthy();
      expect(tableOrder(el)?.wide).toBe(true);
      retry()!.focus();
      expect(browser()?.shadowRoot?.activeElement).toBe(retry());
      retry()!.click();
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    expect(tableOrder(el)?.products.find((product) => product.name === "Beer")?.unitPrice).toBe(
      "7.00",
    );
    const bar = tableOrder(el)!.shadowRoot!.querySelector("wt-top-bar")!;
    expect(bar.shadowRoot!.activeElement?.localName).toBe("h2");
    const old = menu("old", { Beer: "2.00" });
    silent.resolve({ ...old, context: { ...old.context, zoneId: "z2" } });
    await flush(el);
    expect(tableOrder(el)?.products.find((product) => product.name === "Beer")?.unitPrice).toBe(
      "7.00",
    );
  });

  it("a second open during the first's loading shows only the second table", async () => {
    const table4Lines = deferred<{ lines: never[]; revision: number }>();
    const z2Offers = deferred<ZoneOffers>();
    const { el } = await mountApp();
    await openTable(el, "t7");
    await back(el);
    api.getTabLines.mockImplementation(async (tabId: string) =>
      tabId === "wo-4" ? table4Lines.promise : { lines: [], revision: 0 },
    );
    api.listZoneOffers.mockImplementation(async (zoneId: string) =>
      zoneId === "z2" ? z2Offers.promise : menu("v1"),
    );
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    emit(tableOrder(el)!, "open-table", { tableId: "t9", seated: true });
    await flush(el);
    const z2 = menu("v1", { Beer: "7.00" });
    z2Offers.resolve({ ...z2, context: { ...z2.context, zoneId: "z2" } });
    await flush(el);
    table4Lines.resolve({ lines: [], revision: 0 });
    await flush(el);
    expect(tableOrder(el)!.party?.id).toBe("v9");
    expect(tableOrder(el)!.products.find((p) => p.name === "Beer")!.unitPrice).toBe("7.00");
    expect(tableOrder(el)!.loading).toBe(false);
  });

  it("a first open's reads answering while a second table's menu is read keep the second loading", async () => {
    const table4Lines = deferred<{ lines: never[]; revision: number }>();
    const z2Offers = deferred<ZoneOffers>();
    const { el } = await mountApp();
    await openTable(el, "t7");
    await back(el);
    api.getTabLines.mockImplementation(async (tabId: string) =>
      tabId === "wo-4" ? table4Lines.promise : { lines: [], revision: 0 },
    );
    api.listZoneOffers.mockImplementation(async (zoneId: string) =>
      zoneId === "z2" ? z2Offers.promise : menu("v1"),
    );
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(tableOrder(el)!.loading).toBe(true);
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: true });
    await flush(el);
    table4Lines.resolve({ lines: [], revision: 0 });
    await flush(el, 6);
    expect(tableOrder(el)!.loading).toBe(true);
    expect(loadingLine(el)).not.toBeNull();
    const z2 = menu("v1", { Beer: "7.00" });
    z2Offers.resolve({ ...z2, context: { ...z2.context, zoneId: "z2" } });
    await flush(el, 6);
    expect(tableOrder(el)!.loading).toBe(false);
    expect(tableOrder(el)!.party?.id).toBe("v9");
    expect(tableOrder(el)!.products.find((p) => p.name === "Beer")!.unitPrice).toBe("7.00");
    expect(api.listDrafts).toHaveBeenLastCalledWith("v9", expect.anything());
  });

  it("a refused seat of an open already left keeps the next table loading", async () => {
    const free = table("t5", "5", null);
    let refuse!: () => void;
    const lines = deferred<{ lines: never[]; revision: number }>();
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table7, free]),
      seatTable: vi.fn(
        () =>
          new Promise(
            (_, reject) => (refuse = () => reject({ code: "table.occupied", status: 409 })),
          ),
      ),
    });
    await openTable(el, "t7");
    await back(el);
    api.getTabLines.mockImplementation(async (tabId: string) =>
      tabId === "wo-4" ? lines.promise : { lines: [], revision: 0 },
    );
    emit(floor(el)!, "open-table", { tableId: "t5", seated: false, guestCount: 2 });
    await flush(el);
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    refuse();
    await flush(el, 6);
    expect(tableOrder(el)!.loading).toBe(true);
    lines.resolve({ lines: [], revision: 0 });
    await flush(el, 6);
    expect(tableOrder(el)!.party?.id).toBe("v1");
    expect(tableOrder(el)!.loading).toBe(false);
  });

  it("the table resumed at sign-in shows its loading line", async () => {
    const { el } = await mountApp();
    await openTable(el);
    emit(shell(el), "logout");
    await flush(el);
    const lines = deferred<{ lines: never[]; revision: number }>();
    api.getTabLines.mockImplementation(() => lines.promise);
    await signIn(el);
    await flush(el, 6);
    expect(tableOrder(el)!.loading).toBe(true);
    expect(loadingLine(el)).not.toBeNull();
    lines.resolve({ lines: [], revision: 0 });
    await flush(el, 6);
    expect(tableOrder(el)!.party?.id).toBe("v1");
    expect(tableOrder(el)!.loading).toBe(false);
  });

  it("returns to the same table after retrying the sign-in read", async () => {
    const { el } = await mountApp();
    await openTable(el);
    emit(shell(el), "logout");
    await flush(el);
    api.getDeviceZones.mockImplementationOnce(() => new Promise(() => {}));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await vi.advanceTimersByTimeAsync(15_000);
      const retry =
        el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]") ??
        floor(el)?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-retry]");
      expect(retry).toBeTruthy();
      retry!.click();
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(tableOrder(el)?.party?.id).toBe("v1"));
  });

  it("an order tab left for the floor while loading is never written to history", async () => {
    const lines = deferred<{ lines: never[]; revision: number }>();
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till(orderTabFormFactor)),
      getTabLines: vi.fn(() => lines.promise),
      smallScreen: true,
    });
    await onFloor(el);
    vi.spyOn(history, "pushState");
    vi.spyOn(history, "replaceState");
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    lines.resolve({ lines: [], revision: 0 });
    await flush(el, 6);
    expect(floor(el)).not.toBeNull();
    expect(tableOrder(el)).toBeNull();
    expect(orderPushes()).toEqual([]);
    expect(orderReplaces()).toEqual([]);
  });

  it("a table whose menu cannot be read goes back to the floor with the error", async () => {
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await onFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("a menu read that fails after a server switch leaves the switch's message", async () => {
    const { el, switchServer } = await mountWithRouter();
    let fail!: () => void;
    api.listZoneOffers.mockImplementation(async (zoneId: string) =>
      zoneId === "z2"
        ? new Promise((_, reject) => (fail = () => reject(new TypeError("Failed to fetch"))))
        : menu("v1"),
    );
    await onFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: true });
    await flush(el);
    expect(fail).toBeDefined();
    await switchServer();
    expect(banner(el)!.textContent).toContain(t("server.switched"));
    const floorReads = api.getTablesState.mock.calls.length;
    fail();
    await flush(el, 6);
    expect(lock(el)).not.toBeNull();
    expect(banner(el)!.textContent).toContain(t("server.switched"));
    expect(api.getTablesState.mock.calls.length).toBe(floorReads);
  });

  it("a seating that fails after a server switch leaves the switch's message", async () => {
    const { el, switchServer } = await mountWithRouter();
    let refuse!: () => void;
    api.getTablesState.mockResolvedValue([table4, table7, table("t5", "5", null)]);
    api.seatTable = vi.fn(
      () =>
        new Promise(
          (_, reject) => (refuse = () => reject({ code: "table.occupied", status: 409 })),
        ),
    );
    await onFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t5", seated: false, guestCount: 2 });
    await flush(el);
    expect(refuse).toBeDefined();
    await switchServer();
    expect(banner(el)!.textContent).toContain(t("server.switched"));
    const floorReads = api.getTablesState.mock.calls.length;
    refuse();
    await flush(el, 6);
    expect(lock(el)).not.toBeNull();
    expect(banner(el)!.textContent).toContain(t("server.switched"));
    expect(api.getTablesState.mock.calls.length).toBe(floorReads);
  });

  it("a free table whose seating is refused goes back to the floor with the error", async () => {
    const free = table("t5", "5", null);
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table7, free]),
      seatTable: vi.fn().mockRejectedValue({ code: "table.occupied", status: 409 }),
    });
    await onFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t5", seated: false, guestCount: 2 });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("a same-party open shows its loading line while the left save is out", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await back(el);
    await reopen(el, "t4");
    expect(loadingLine(el)).not.toBeNull();
    release();
    await flush(el);
    expect(loadingLine(el)).toBeNull();
  });

  it("an open abandoned during its flush leaves no loading line", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const release = holdNextSave();
    await back(el);
    await reopen(el, "t4");
    expect(loadingLine(el)).not.toBeNull();
    emit(shell(el), "logout");
    await flush(el);
    release();
    await flush(el);
    await signIn(el);
    expect(opening(el)).toBe(false);
    expect(loadingLine(el)).toBeNull();
  });

  it("signing out while a table loads does not resume it at the next sign-in", async () => {
    const lines = deferred<{ lines: never[]; revision: number }>();
    const { el } = await mountApp({ getTabLines: vi.fn(() => lines.promise) });
    await onFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(loadingLine(el)).not.toBeNull();
    emit(shell(el), "logout");
    await flush(el);
    lines.resolve({ lines: [], revision: 0 });
    await flush(el);
    api.getTabLines.mockClear();
    await signIn(el);
    await flush(el, 6);
    expect(api.getTabLines).not.toHaveBeenCalled();
    expect(tableOrder(el)).toBeNull();
  });

  it("the order tab shows at once and is written to history once it has loaded", async () => {
    const lines = deferred<{ lines: never[]; revision: number }>();
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till(orderTabFormFactor)),
      getTabLines: vi.fn(() => lines.promise),
      smallScreen: true,
    });
    await onFloor(el);
    vi.spyOn(history, "pushState");
    vi.spyOn(history, "replaceState");
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(tableOrder(el)!.loading).toBe(true);
    expect(orderPushes()).toEqual([]);
    expect(orderReplaces()).toEqual([]);
    lines.resolve({ lines: [], revision: 0 });
    await flush(el);
    expect(tableOrder(el)!.loading).toBe(false);
    expect(orderPushes().map(([, , url]) => new URL(String(url)).pathname)).toEqual([
      "/app/tabs/floor/table/t4/bill/wo-4",
      "/app/tabs/floor/table/t4/bill/wo-4/pane/menu",
    ]);
    expect(orderReplaces()).toEqual([]);
  });

  it("a failed open on the card mount returns to the floor tab with no history entry", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till(orderTabFormFactor)),
      listZoneOffers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      smallScreen: true,
    });
    await onFloor(el);
    vi.spyOn(history, "pushState");
    vi.spyOn(history, "replaceState");
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
    expect(banner(el)!.textContent).toContain(t("table.error"));
    expect(vi.mocked(history.pushState)).not.toHaveBeenCalled();
    expect(orderReplaces()).toEqual([]);
  });

  it("Back while loading returns to the floor and the late answers do not bring the order back", async () => {
    const offers = deferred<ZoneOffers>();
    const { el } = await mountApp({ listZoneOffers: vi.fn(() => offers.promise) });
    await onFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(loadingLine(el)).not.toBeNull();
    await back(el);
    expect(tableOrder(el)).toBeNull();
    offers.resolve(menu("v1"));
    await flush(el, 6);
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
    expect(api.getTabLines).not.toHaveBeenCalled();
    expect(api.listDrafts).not.toHaveBeenCalled();
    expect(opening(el)).toBe(false);
  });

  it.each([
    [390, 844, true],
    [844, 390, true],
    [844, 390, false],
    [768, 1024, false],
    [1280, 800, false],
  ] as const)(
    "Tables can be tapped while loading at %i × %i (handheld %s)",
    async (width, height, smallScreen) => {
      const priorViewport = [innerWidth, innerHeight] as const;
      try {
        await page.viewport(width, height);
        const offers = deferred<ZoneOffers>();
        const { el, host } = await mountApp({
          getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
          getTill: vi.fn().mockResolvedValue(till(orderTabFormFactor)),
          listZoneOffers: vi.fn(() => offers.promise),
          smallScreen,
        });
        asPage(host, el);
        await onFloor(el);
        emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
        await flush(el);
        expect(tableOrder(el)!.loading).toBe(true);
        const screen = tableOrder(el)!.shadowRoot!;
        await expect
          .poll(
            () =>
              screen.querySelector("wt-placeholder") ??
              screen
                .querySelector("till-menu-browser")
                ?.shadowRoot?.querySelector("wt-placeholder"),
          )
          .toBeTruthy();
        const bar = shell(el).shadowRoot!.querySelector("[data-floor-bar]")!;
        const pane = screen.querySelector(".draft-pane");
        if (width === 1280) expect(pane).not.toBeNull();
        if (pane) {
          const title = screen.querySelector("[data-order-top-bar]")!;
          const { top, bottom } = pane.getBoundingClientRect();
          expect.soft(top).toBeCloseTo(title.getBoundingClientRect().bottom, 0);
          expect(bottom).toBeCloseTo(bar.getBoundingClientRect().top, 0);
        }
        await navigate(el, "Tables");
        await waitForTableExit(el);
        expect(floor(el)).not.toBeNull();
      } finally {
        await page.viewport(...priorViewport);
      }
    },
  );

  it("leaving the loading order tab for another tab abandons the open", async () => {
    const offers = deferred<ZoneOffers>();
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
      getTill: vi.fn().mockResolvedValue(till(orderTabFormFactor)),
      listZoneOffers: vi.fn(() => offers.promise),
      smallScreen: true,
    });
    await onFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(tableOrder(el)!.loading).toBe(true);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    offers.resolve(menu("v1"));
    await flush(el, 6);
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
    expect(api.getTabLines).not.toHaveBeenCalled();
    expect(opening(el)).toBe(false);
  });

  it("Back during seating keeps the carried lines", async () => {
    const free = table("t9", "9", null);
    const seated = table(
      "t9",
      "9",
      party({ id: "v-new", revision: 0, openingBillId: "wo-new", tableIds: ["t9"] }),
    );
    const seat = deferred<void>();
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table7, free]),
      seatTable: vi.fn(async () => {
        await seat.promise;
        vi.mocked(api.getTablesState).mockResolvedValue([table4, table7, seated]);
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
    });
    await openTable(el, "t9");
    await tap(el, "Beer");
    emit(tableOrder(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);
    expect(api.seatTable).toHaveBeenCalledTimes(1);
    await back(el);
    expect(tableOrder(el)).toBeNull();
    seat.resolve();
    await flush(el, 6);
    expect(tableOrder(el)).toBeNull();
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el, 6);
    await reopen(el, "t9");
    await flush(el, 6);
    expect(
      tableOrder(el)!.draftStore?.lines.map((line) => `${line.product.name} ×${line.quantity}`),
    ).toEqual(["Beer ×1"]);
    expect(savedBeers()).toEqual(["offer-beer ×1"]);
  });

  it("lines carried to a newly seated table are saved, and are there when it is reopened", async () => {
    const free = table("t9", "9", null);
    const seated = table(
      "t9",
      "9",
      party({ id: "v-new", revision: 0, openingBillId: "wo-new", tableIds: ["t9"] }),
    );
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table7, free]),
      seatTable: vi.fn(async () => {
        vi.mocked(api.getTablesState).mockResolvedValue([table4, table7, seated]);
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
    });
    await openTable(el, "t9");
    await tap(el, "Beer");
    emit(tableOrder(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el, 6);
    await vi.waitFor(() => expect(savedBeers()).toEqual(["offer-beer ×1"]));
    expect(server.saveDraft).toHaveBeenCalledWith(
      "v-new",
      expect.objectContaining({ lines: [expect.objectContaining({ menuItemId: "offer-beer" })] }),
      expect.anything(),
    );
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el, 6);
    await reopen(el, "t9");
    await flush(el, 6);
    expect(
      tableOrder(el)!.draftStore?.lines.map((line) => `${line.product.name} ×${line.quantity}`),
    ).toEqual(["Beer ×1"]);
  });

  it("lines carried to a newly seated table are sent when the waiter sends at once", async () => {
    const free = table("t9", "9", null);
    const seated = table(
      "t9",
      "9",
      party({ id: "v-new", revision: 0, openingBillId: "wo-new", tableIds: ["t9"] }),
    );
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table7, free]),
      seatTable: vi.fn(async () => {
        vi.mocked(api.getTablesState).mockResolvedValue([table4, table7, seated]);
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
    });
    await openTable(el, "t9");
    await tap(el, "Beer");
    emit(tableOrder(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el, 6);
    pastEarlyPress();
    tableOrder(el)!
      .shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!
      .click();
    await flush(el);
    await flush(el, 6);
    expect(server.submitDraft).toHaveBeenCalledOnce();
    const [partyId, draftId] = server.submitDraft.mock.calls[0]!;
    expect(partyId).toBe("v-new");
    expect(server.saveDraft.mock.calls.at(-1)![1].lines).toEqual([
      expect.objectContaining({ menuItemId: "offer-beer" }),
    ]);
    expect(await server.saveDraft.mock.results.at(-1)!.value).toMatchObject({
      draft: { id: draftId, billId: "wo-new" },
      edit: { billId: "wo-new", draftId },
    });
  });

  it("Take away chosen before the table is seated is switched on its new bill, and the round sends it (A1522)", async () => {
    const free = table("t9", "9", null);
    const seated = table(
      "t9",
      "9",
      party({ id: "v-new", revision: 0, openingBillId: "wo-new", tableIds: ["t9"] }),
    );
    let newBill = partyBillOf("v-new", "wo-new", 1, { diningChoice: "open", revision: 0 });
    const tillChoice = {
      ...menu("v1"),
      context: { ...menu("v1").context, dining: { policy: "till_choice", startsAs: "eat_in" } },
    };
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue(tillChoice),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, free]),
      seatTable: vi.fn(async () => {
        vi.mocked(api.getTablesState).mockResolvedValue([table4, table7, seated]);
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
      getPartyBills: vi.fn(async (partyId: string) => (partyId === "v-new" ? [newBill] : [])),
      switchDining: vi.fn(async (_id: string, dining: "eat_in" | "takeaway", revision: number) => {
        newBill = { ...newBill, dining, revision: revision + 1 };
        return { revision: revision + 1 };
      }),
    });
    await openTable(el, "t9");
    await tap(el, "Beer");
    await leaveMenuSheet(tableOrder(el)!);
    const control = tableOrder(el)!.shadowRoot!.querySelector<
      HTMLElementTagNameMap["wt-segmented-control"]
    >("wt-segmented-control[name='dining']")!;
    await control.updateComplete;
    await userEvent.click(
      [...control.shadowRoot!.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Take away",
      )!,
    );
    await flush(el);
    expect(tableOrder(el)!.dining).toBe("takeaway");
    expect(api.switchDining).not.toHaveBeenCalled();

    emit(tableOrder(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el, 6);

    expect(api.switchDining).toHaveBeenCalledExactlyOnceWith(
      "wo-new",
      "takeaway",
      0,
      expect.objectContaining({ billId: "wo-new" }),
    );
    pastEarlyPress();
    tableOrder(el)!
      .shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!
      .click();
    await flush(el);
    await flush(el, 6);
    expect(server.submitDraft).toHaveBeenCalledOnce();
    expect(server.submitDraft.mock.calls[0]![2].dining).toBe("takeaway");
  });

  it("leaving while Take away is being switched on the new bill stays on the floor (A1522)", async () => {
    const free = table("t9", "9", null);
    const seated = table(
      "t9",
      "9",
      party({ id: "v-new", revision: 0, openingBillId: "wo-new", tableIds: ["t9"] }),
    );
    const newBill = partyBillOf("v-new", "wo-new", 1, { diningChoice: "open", revision: 0 });
    const switched = deferred<{ revision: number }>();
    const tillChoice = {
      ...menu("v1"),
      context: { ...menu("v1").context, dining: { policy: "till_choice", startsAs: "eat_in" } },
    };
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue(tillChoice),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, free]),
      seatTable: vi.fn(async () => {
        vi.mocked(api.getTablesState).mockResolvedValue([table4, table7, seated]);
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
      getPartyBills: vi.fn(async (partyId: string) => (partyId === "v-new" ? [newBill] : [])),
      switchDining: vi.fn(() => switched.promise),
      listStations: vi.fn().mockResolvedValue([]),
    });
    await openTable(el, "t9");
    emit(tableOrder(el)!, "dining-change", { dining: "takeaway" });
    await flush(el);
    emit(tableOrder(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el, 6);
    expect(api.switchDining).toHaveBeenCalledOnce();

    await back(el);
    const stationReads = vi.mocked(api.listStations).mock.calls.length;
    switched.resolve({ revision: 1 });
    await flush(el, 6);

    expect(api.listStations).toHaveBeenCalledTimes(stationReads);
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
  });

  it("a server switch while Take away is being switched on the new bill reads no stations and stays locked (A1522)", async () => {
    const { el, switchServer } = await mountWithRouter();
    const free = table("t9", "9", null);
    const seated = table(
      "t9",
      "9",
      party({ id: "v-new", revision: 0, openingBillId: "wo-new", tableIds: ["t9"] }),
    );
    const newBill = partyBillOf("v-new", "wo-new", 1, { diningChoice: "open", revision: 0 });
    const switched = deferred<{ revision: number }>();
    api.listZoneOffers.mockResolvedValue({
      ...menu("v1"),
      context: { ...menu("v1").context, dining: { policy: "till_choice", startsAs: "eat_in" } },
    });
    api.getTablesState.mockResolvedValue([table4, table7, free]);
    api.seatTable = vi.fn(async () => {
      api.getTablesState.mockResolvedValue([table4, table7, seated]);
      return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
    });
    api.getPartyBills = vi.fn(async (partyId: string) => (partyId === "v-new" ? [newBill] : []));
    api.switchDining = vi.fn(() => switched.promise);
    api.listStations = vi.fn().mockResolvedValue([]);
    await openTable(el, "t9");
    emit(tableOrder(el)!, "dining-change", { dining: "takeaway" });
    await flush(el);
    emit(tableOrder(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el, 6);
    expect(api.switchDining).toHaveBeenCalledOnce();

    await switchServer();
    await flush(el, 6);
    expect(lock(el)).not.toBeNull();
    const stationReads = api.listStations.mock.calls.length;
    switched.resolve({ revision: 1 });
    await flush(el, 6);

    expect(api.listStations).toHaveBeenCalledTimes(stationReads);
    expect(lock(el)).not.toBeNull();
  });
});

describe("A803 opening bill", () => {
  beforeEach(() => {
    setLocale("en");
    server = draftServer();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanupWidgets();
  });

  const bill = (
    workingOrderId: string,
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
    partyId: "v1",
    label: null,
    billNumber,
    billName: null,
    status,
    total: "3.00",
    outstanding: status === "open" ? "3.00" : "0.00",
    hasPayments: false,
    receiptAvailable: false,
  });

  it("reopens a named bill from a joined party after sign-in without pushing another entry", async () => {
    const path = "/app/tabs/floor/zone/z1/table/t4/bill/wo-5";
    history.replaceState(null, "", path);
    const pushes = vi.spyOn(history, "pushState");
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          bill("wo-4", 1),
          { ...bill("wo-5", 2, "placed"), partyId: "v-merged" },
        ]),
    });
    await signIn(el);

    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-5");
    expect(api.getPartyBills).toHaveBeenCalledExactlyOnceWith("v1");
    expect(api.getTabLines.mock.calls).toEqual([["wo-5"]]);
    expect(location.pathname).toBe(path);
    expect(pushes).not.toHaveBeenCalled();
    await userEvent.click(orderBackButton(tableOrder(el)!));
    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/z1");
    expect(pushes).not.toHaveBeenCalled();
  });

  it("a reload comes back signed in on the same table and bill", async () => {
    const path = "/app/tabs/floor/table/t4/bill/wo-4";
    history.replaceState(null, "", path);
    const first = await mountApp();
    await signIn(first.el);
    await expect.poll(() => tableOrder(first.el)?.orderId).toBe("wo-4");
    first.host.remove();

    loadedAs("reload");
    const resume = vi
      .fn()
      .mockResolvedValue({ personId: "p1", displayName: "Ana", permissions: [], locale: null });
    const { el } = await mountApp({ resume });

    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-4");
    expect(resume).toHaveBeenCalledExactlyOnceWith("p1");
    expect(location.pathname).toBe(path);
    expect(el.shadowRoot!.querySelector("till-lock-screen")).toBeNull();
    // The lock screen's roster read; the signed-in till reads `{ everyone: true }` for itself.
    expect(api.listStaff!.mock.calls.filter(([options]) => options === undefined)).toEqual([]);
  });

  it("opens the bill under a Split address after sign-in", async () => {
    const billPath = "/app/tabs/floor/table/t4/bill/wo-4";
    history.replaceState(null, "", `${billPath}/payment/split`);
    const { el } = await mountApp();
    await signIn(el);

    await expect.poll(() => location.pathname).toBe(billPath);
    expect(tableOrder(el)?.orderId).toBe("wo-4");
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
  });

  it("replaces a stale bill link with Floor without reading that bill", async () => {
    history.replaceState(null, "", "/app/tabs/floor/zone/z1/table/t4/bill/wo-gone");
    const pushes = vi.spyOn(history, "pushState");
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([bill("wo-4", 1), bill("wo-gone", 2, "abandoned")]),
    });
    await signIn(el);

    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/z1");
    expect(floor(el)).not.toBeNull();
    expect(tableOrder(el)).toBeNull();
    expect(api.getTabLines).not.toHaveBeenCalled();
    expect(pushes).not.toHaveBeenCalled();
  });

  it("replaces a table link if its menu read is refused", async () => {
    history.replaceState(null, "", "/app/tabs/floor/table/t4/bill/wo-4");
    const { el } = await mountApp({
      listZoneOffers: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", status: 400 }),
    });
    await signIn(el);

    await expect.poll(() => location.pathname).toBe("/app/tabs/floor");
    expect(tableOrder(el)).toBeNull();
  });

  it("refuses a link outside the device's zones before reading its party's bills", async () => {
    history.replaceState(null, "", "/app/tabs/floor/table/t9/bill/wo-9");
    const { el } = await mountApp();
    await signIn(el);

    await expect.poll(() => location.pathname).toBe("/app/tabs/floor");
    expect(tableOrder(el)).toBeNull();
    expect(api.getPartyBills).not.toHaveBeenCalled();
    expect(api.getTabLines).not.toHaveBeenCalled();
  });

  it("an open wide till replaces the first bill's address when you choose the second", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([bill("wo-4", 1), bill("wo-5", 2)]),
    });
    const first = await openTable(el);
    expect(location.pathname).toBe("/app/tabs/floor/table/t4/bill/wo-4");
    const push = vi.spyOn(history, "pushState");
    emit(first, "switch-bill", { workingOrderId: "wo-5" });
    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-5");
    expect(location.pathname).toBe("/app/tabs/floor/table/t4/bill/wo-5");
    expect(push).not.toHaveBeenCalled();
    await userEvent.click(orderBackButton(tableOrder(el)!));
    await expect.poll(() => floor(el)).not.toBeNull();
    expect(location.pathname).toBe("/app/tabs/floor");
  });

  it("a linked bill read overtaken by Forward cannot load the earlier bill's lines", async () => {
    const four = "/app/tabs/floor/table/t4/bill/wo-4";
    const seven = "/app/tabs/floor/table/t7/bill/wo-7";
    history.replaceState(null, "", four);
    history.pushState(null, "", seven);
    let answerFour!: (bills: PartyBill[]) => void;
    const getPartyBills = vi.fn((partyId: string) =>
      partyId === "v1"
        ? new Promise<PartyBill[]>((resolve) => {
            answerFour = resolve;
          })
        : Promise.resolve([{ ...bill("wo-7", 1), partyId: "v7" }]),
    );
    const { el } = await mountApp({ getPartyBills });
    await signIn(el);
    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-7");
    api.getTabLines.mockClear();

    history.back();
    await expect.poll(() => getPartyBills.mock.calls.some(([id]) => id === "v1")).toBe(true);
    let answerFloor!: (tables: TableState[]) => void;
    api.getTablesState.mockImplementationOnce(
      () =>
        new Promise<TableState[]>((resolve) => {
          answerFloor = resolve;
        }),
    );
    history.forward();
    await expect.poll(() => typeof answerFloor).toBe("function");
    expect(location.pathname).toBe(seven);
    answerFour([bill("wo-4", 1)]);
    await flush(el);
    answerFloor([table4, table7, table9]);
    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-7");
    expect(api.getTabLines.mock.calls).toEqual([["wo-7"]]);
  });

  it("shows the bill the floor names, reading its lines alongside one bills read", async () => {
    let answer!: (bills: PartyBill[]) => void;
    const getPartyBills = vi.fn(() => new Promise<PartyBill[]>((resolve) => (answer = resolve)));
    const { el } = await mountApp({ getPartyBills });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    expect(getPartyBills).toHaveBeenCalledTimes(1);
    expect(api.getTabLines!.mock.calls).toEqual([["wo-4"]]);
    answer([bill("wo-4", 1), bill("wo-5", 2)]);
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(getPartyBills).toHaveBeenCalledTimes(1);
    expect(api.getTabLines!.mock.calls).toEqual([["wo-4"]]);
  });

  it("makes no bill and no draft for a party whose floor row names none and whose bills read is empty", async () => {
    const createPartyBill = vi.fn();
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([table("t4", "4", party({ openingBillId: null })), table7, table9]),
      getPartyBills: vi.fn().mockResolvedValue([]),
      createPartyBill,
    });

    const order = await openTable(el);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);

    expect(order.orderId).toBeUndefined();
    expect(createPartyBill).not.toHaveBeenCalled();
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(order.draftStore).toBeNull();
    expect(order.shadowRoot!.querySelector("#draft-title")).toBeNull();
  });

  it("never opens an abandoned bill when the floor names no bill", async () => {
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([table("t4", "4", party({ openingBillId: null })), table7, table9]),
      getPartyBills: vi.fn().mockResolvedValue([bill("wo-gone", 1, "abandoned")]),
    });

    const order = await openTable(el);

    expect(order.orderId).toBeUndefined();
    expect(api.getTabLines).not.toHaveBeenCalledWith("wo-gone");
    expect(order.draftStore).toBeNull();
  });
});

describe("A797 the view a handheld opens a table on", () => {
  beforeEach(() => {
    server = draftServer();
  });
  afterEach(cleanupWidgets);

  const served: TabLine = {
    customerName: "Customer name",
    changesAfterSending: null,
    stationId: null,
    movable: false,
    id: "line-1",
    groupId: null,
    lineNo: 1,
    productId: "cana",
    quantity: "1.000",
    unitPriceGross: "3.00",
    servedAt: "2026-11-09T12:00:00.000Z",
    courseId: null,
    sentAt: "2026-11-09T11:50:00.000Z",
    firedAt: "2026-11-09T11:50:00.000Z",
    state: "ready",
    note: null,
    listId: null,
    menuItemId: null,
    parentProductId: null,
  };

  it("A1981 opens a bill with only saved unsent dishes on Order", async () => {
    const { el } = await mountApp({ smallScreen: true });
    const first = await openTable(el);
    await resized(first);
    await tapMenuDish(first, "Beer");
    await leaveMenuSheet(first);
    await back(el);
    await chooseRoom(el, "z1");
    const returned = await reopen(el, "t4");
    await resized(returned);
    expect(returned.draftStore?.lines).toHaveLength(1);
    expect.soft(shownView(returned)).toBe("order");
    expect(location.pathname).toBe("/app/tabs/floor/zone/z1/table/t4/bill/wo-4");
  });

  const paidLines: TabLines = {
    lines: [served],
    revision: 1,
    receiptTradingName: null,
    settled: true,
  };

  it.each(["ready", "failed"] as const)(
    "A1981 opens a paid bill on Order with a %s lines read",
    async (result) => {
      const getTabLines = vi.fn(async () => {
        if (result === "failed") throw new TypeError("offline");
        return paidLines;
      });
      const { el } = await mountApp({
        smallScreen: true,
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            partyBillOf("v1", "wo-4", 1, { status: "settled", total: "3.00", hasPayments: true }),
          ]),
        getTabLines,
      });
      const order = await openTable(el);
      await resized(order);
      expect(order.bills.map(({ status }) => status)).toEqual(["settled"]);
      expect(order.billLinesState).toBe(result);
      expect(order.lines).toEqual(result === "ready" ? [served] : []);
      expect.soft(shownView(order)).toBe("order");
      expect(location.pathname).toBe("/app/tabs/floor/table/t4/bill/wo-4");
    },
  );

  it.each(["empty", "refused", "draft only"] as const)(
    "A1981 keeps Order while switching bills, then handles the %s answer",
    async (result) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      let switching = false;
      const listDrafts = vi.fn(async (id: string) => {
        if (switching && result === "draft only") await held;
        return server.listDrafts(id);
      });
      server.bills.add("wo-5");
      if (result === "draft only")
        server.save("v1", {
          billId: "wo-5",
          draftId: null,
          revision: 0,
          lines: [toDraftLineInput({ product: beer, quantity: "1" })],
        });
      const { el } = await mountApp({
        smallScreen: true,
        listDrafts,
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            partyBillOf("v1", "wo-4", 1, { outstanding: "3.00" }),
            partyBillOf("v1", "wo-5", 2),
          ]),
        getTabLines: vi.fn(async (id: string) => {
          if (id === "wo-4") return { lines: [served], revision: 1 };
          await held;
          if (result === "refused") throw new TypeError("offline");
          return { lines: [], revision: 1 };
        }),
      });
      const order = await openTable(el);
      await resized(order);
      switching = true;
      try {
        const draftReads = listDrafts.mock.calls.length;
        emit(order, "switch-bill", { workingOrderId: "wo-5" });
        if (result === "draft only")
          await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(draftReads);
        else await expect.poll(() => api.getTabLines).toHaveBeenCalledWith("wo-5");
        expect.soft(order.historyPane).toBe("order");
      } finally {
        release();
        await flush(el);
      }
      expect.soft(shownView(order)).toBe(result === "empty" ? "menu" : "order");
      expect(location.pathname).toBe(
        `/app/tabs/floor/table/t4/bill/wo-5${result === "empty" ? "/pane/menu" : ""}`,
      );
      if (result === "draft only") expect(order.draftStore?.lines).toHaveLength(1);
      if (result !== "empty") return;
      emit(order, "switch-bill", { workingOrderId: "wo-4" });
      await flush(el);
      expect(shownView(order)).toBe("order");
      expect(location.pathname).toBe("/app/tabs/floor/table/t4/bill/wo-4");
    },
  );

  it("A1981 restores an explicit Menu address on reload even when the bill has dishes", async () => {
    const phone = {
      smallScreen: true,
      getTabLines: vi.fn().mockResolvedValue({ lines: [served], revision: 0 }),
    };
    const first = await mountApp(phone);
    const order = await openTable(first.el);
    await resized(order);
    await showView(order, "menu");
    const path = location.pathname;
    expect(path).toBe("/app/tabs/floor/table/t4/bill/wo-4/pane/menu");
    first.host.remove();

    loadedAs("reload");
    const { el } = await mountApp({
      ...phone,
      resume: vi.fn().mockResolvedValue({ displayName: "Ana", personId: "p1", permissions: [] }),
    });
    await expect.poll(() => tableOrder(el) && shownView(tableOrder(el)!)).toBe("menu");
    expect(location.pathname).toBe(path);
  });

  it.each(["new", "existing", "still owing", "on a narrow till"] as const)(
    "A1981 Menu after payment (%s)",
    async (which) => {
      const newBill = vi.fn().mockResolvedValue({ billId: "wo-5", revision: 5 });
      const finishTable = vi.fn();
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      server.answer = () => ({ tabId: "wo-5", revision: 8, groups: [] });
      server.bills.add("wo-5");
      const paid = partyBillOf("v1", "wo-4", 1, {
        status: "settled",
        total: "3.00",
        hasPayments: true,
      });
      const other = partyBillOf("v1", "wo-5", 2, {
        outstanding: which === "still owing" ? "2.00" : "0.00",
      });
      const { el } = await mountApp({
        smallScreen: which !== "on a narrow till",
        createPartyBill: newBill,
        finishTable,
        requestBill: vi.fn().mockResolvedValue({ revision: 8 }),
        getPartyBills: vi.fn(async () =>
          which !== "new" || newBill.mock.calls.length > 0 ? [paid, other] : [paid],
        ),
        getTabLines: vi.fn(async (id: string): Promise<TabLines> => {
          if (id === "wo-4") return paidLines;
          if (which === "existing") await held;
          if (server.submitDraft.mock.calls.length > 0) {
            await held;
            return { lines: [served], revision: 1, receiptTradingName: null };
          }
          return { lines: [], revision: 0, receiptTradingName: null };
        }),
        readCurrentOrders: vi.fn().mockResolvedValue(current({ groups: [], ungrouped: [] })),
      });
      const order = await openTable(el);
      await resized(order);
      const foot = (name: string) =>
        order.shadowRoot!.querySelector<HTMLElement>(`[data-order-foot-bar] [data-foot="${name}"]`);
      expect(foot("finish")?.checkVisibility() ?? false).toBe(which !== "still owing");
      if (which === "existing") {
        emit(order, "request-bill", { requested: true });
        await expect.poll(() => order.party?.revision).toBe(8);
        expect(foot("finish")?.checkVisibility()).toBe(true);
      }
      const billId = which === "still owing" ? "wo-4" : "wo-5";
      const path = `/app/tabs/floor/table/t4/bill/${billId}`;
      if (which === "existing") {
        try {
          await userEvent.click(barMenu(el));
          await expect.poll(() => order.orderId).toBe(billId);
          await expect.poll(() => api.getTabLines).toHaveBeenCalledWith(billId);
          expect(order.billLinesState).toBe("pending");
          await expect.poll(() => shownView(order)).toBe("menu");
          expect(location.pathname).toBe(`${path}/pane/menu`);
          history.back();
          await expect.poll(() => shownView(order)).toBe("order");
          await expect.poll(() => order.billDraftReady).toBe(true);
          expect(order.billLinesState).toBe("pending");
          expect(foot("finish")?.checkVisibility()).toBe(true);
        } finally {
          release();
        }
        await expect.poll(() => order.billLinesState).toBe("ready");
      } else {
        await userEvent.click(barMenu(el));
      }
      if (which === "on a narrow till") {
        await expect.poll(() => order.orderId).toBe(billId);
        await expect.poll(() => shownView(order)).toBe("menu");
        expect(location.pathname).toBe(path);
        await leaveMenuSheet(order);
        expect(location.pathname).toBe(path);
        return;
      }
      if (which !== "existing")
        await expect.poll(() => location.pathname).toBe(`${path}/pane/menu`);
      expect(order.orderId).toBe(billId);
      expect(newBill).toHaveBeenCalledTimes(which === "new" ? 1 : 0);
      if (which === "still owing") return;

      if (which !== "existing") history.back();
      await expect.poll(() => location.pathname).toBe(path);
      await expect.poll(() => foot("finish")?.checkVisibility()).toBe(true);
      await userEvent.click(barMenu(el));
      await tapMenuDish(order, "Beer");
      await leaveMenuSheet(order);
      expect(order.orderId).toBe("wo-5");
      expect(foot("send")?.textContent?.trim()).toBe("Send 1");
      expect(foot("finish")).toBeNull();
      expect(finishTable).not.toHaveBeenCalled();
      if (which === "new") {
        try {
          pastEarlyPress();
          await userEvent.click(foot("send")!);
          await expect.poll(() => server.submitDraft).toHaveBeenCalledOnce();
          await expect.poll(() => order.draftStore?.lineCount).toBe(0);
          expect(foot("finish")).toBeNull();
        } finally {
          release();
          await flush(el);
        }
      }
    },
  );

  it.each(["new", "reuse", "set menu"] as const)(
    "A1981 takes the first wide-menu tap on an editable bill (%s)",
    async (which) => {
      const reuse = which === "reuse";
      const setMenu = which === "set menu";
      await page.viewport(1280, 844);
      try {
        const create = vi.fn().mockResolvedValue({ billId: "wo-5", revision: 5 });
        server.bills.add("wo-5");
        const paid = partyBillOf("v1", "wo-4", 1, {
          status: "settled",
          total: "3.00",
          hasPayments: true,
        });
        const empty = partyBillOf("v1", "wo-5", 2);
        const offers = menu("v1");
        if (setMenu) {
          offers.setMenus = [
            { ...special, versionIds: ["v1"], orderable: true, newestOnSale: true },
          ];
          offers.menus[0]!.structure!.members.push({
            kind: "set_menu",
            menuId: special.menuId,
            name: special.name,
          });
        }
        const { el } = await mountApp({
          createPartyBill: create,
          listZoneOffers: vi.fn().mockResolvedValue(offers),
          getPartyBills: vi.fn(async () =>
            reuse || create.mock.calls.length > 0 ? [paid, empty] : [paid],
          ),
          getTabLines: vi.fn(async (id: string): Promise<TabLines> => {
            if (id === "wo-4") return paidLines;
            return { lines: [], revision: 0, receiptTradingName: null };
          }),
          readCurrentOrders: vi.fn().mockResolvedValue(current({ groups: [], ungrouped: [] })),
        });
        const order = await openTable(el);
        await resized(order);
        expect(order.wide).toBe(true);
        const ready = order.shadowRoot!.querySelector("till-menu-browser")!;
        expect.soft(ready.locked).toBe(false);
        if (setMenu) {
          const tile = page.getByRole("button", { name: /Special menu/ });
          expect(tile.elements()).toHaveLength(1);
          await tile.click({ timeout: 2000 });
          await page.getByRole("button", { name: /Sirloin/ }).click({ timeout: 2000 });
        } else {
          await userEvent.click(
            ready.shadowRoot!.querySelector<HTMLElement>("[data-menu-content] wt-button")!,
          );
        }
        await expect.poll(() => order.orderId).toBe("wo-5");
        await expect
          .poll(() => order.draftStore?.lines.map(({ product }) => product.name))
          .toEqual([setMenu ? "Sirloin" : "Beer"]);
        if (setMenu) expect(order.draftStore?.lines[0]?.setMenuId).toBe(special.menuId);
        expect(order.shadowRoot!.querySelector('[data-foot="finish"]')).toBeNull();
        expect(order.shadowRoot!.querySelector('[data-foot="send"]')?.textContent?.trim()).toBe(
          "Send 1",
        );
        expect(create).toHaveBeenCalledTimes(reuse ? 0 : 1);
      } finally {
        await page.viewport(390, 844);
      }
    },
  );

  it("at 390 px, Back from New order returns to the same bill on Order and then to Floor", async () => {
    const priorViewport = [innerWidth, innerHeight] as const;
    await page.viewport(390, 844);
    try {
      history.replaceState(null, "", "/app/");
      const push = vi.spyOn(history, "pushState");
      const replace = vi.spyOn(history, "replaceState");
      const { el } = await mountApp({ smallScreen: true });
      const order = await openTable(el);
      await resized(order);
      const billPath = "/app/tabs/floor/table/t4/bill/wo-4";
      expect(shownView(order)).toBe("menu");
      expect(location.pathname).toBe(`${billPath}/pane/menu`);
      const paths = [push, replace]
        .flatMap((spy) =>
          spy.mock.calls.map(([, , url], at) => ({
            path: new URL(String(url), location.origin).pathname,
            step: spy.mock.invocationCallOrder[at]!,
          })),
        )
        .sort((a, b) => a.step - b.step)
        .map(({ path }) => path);
      expect(paths).not.toContain("/app/tabs");
      expect(paths).not.toContain("/app/tabs/");
      const firstTable = paths.indexOf(billPath);
      expect(firstTable).toBeGreaterThanOrEqual(0);
      expect(paths.slice(firstTable).every((path) => path.startsWith(billPath))).toBe(true);
      expect(push.mock.calls.map(([, , url]) => new URL(String(url)).pathname).slice(-2)).toEqual([
        billPath,
        `${billPath}/pane/menu`,
      ]);
      const pushes = push.mock.calls.length;
      history.back();
      await expect
        .poll(() => {
          const shown = tableOrder(el);
          return shown === null ? null : shownView(shown);
        })
        .toBe("order");
      expect(location.pathname).toBe(billPath);
      history.back();
      await expect.poll(() => floor(el)).not.toBeNull();
      expect(location.pathname).toBe("/app/tabs/floor/zone/z1");
      history.forward();
      await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-4");
      expect(location.pathname).toBe(billPath);
      expect(push).toHaveBeenCalledTimes(pushes);
      pastEarlyPress();
      await showView(tableOrder(el)!, "menu");
      expect(location.pathname).toBe(`${billPath}/pane/menu`);
      pastEarlyPress();
      await showView(tableOrder(el)!, "order");
      expect(location.pathname).toBe(billPath);
      expect(push).toHaveBeenCalledTimes(pushes + 2);
      await userEvent.click(orderBackButton(tableOrder(el)!));
      await expect.poll(() => floor(el)).not.toBeNull();
      expect(location.pathname).toBe("/app/tabs/floor/zone/z1");
      history.forward();
      await expect.poll(() => location.pathname).toBe(billPath);
      await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-4");
    } finally {
      vi.restoreAllMocks();
      await page.viewport(...priorViewport);
    }
  });

  it("at 390 px, after opening a recently added dish Back closes its Options, and the next Back leaves Order", async () => {
    const priorViewport = [innerWidth, innerHeight] as const;
    await page.viewport(390, 844);
    try {
      const { el } = await mountApp({ smallScreen: true });
      const order = await openTable(el);
      await resized(order);
      expect(location.pathname).toBe("/app/tabs/floor/table/t4/bill/wo-4/pane/menu");
      await tapMenuDish(order, "Beer");
      const details = order
        .shadowRoot!.querySelector("till-last-added")!
        .shadowRoot!.querySelector<HTMLButtonElement>("[data-last-added-detail]")!;
      await userEvent.click(details);
      await expect
        .poll(() => location.pathname)
        .toBe("/app/tabs/floor/table/t4/bill/wo-4/window/1");
      expect(shownView(order)).toBe("order");
      await expect.poll(() => openModalsInside(order)).toHaveLength(1);

      history.back();
      await expect.poll(() => openModalsInside(order)).toEqual([]);
      expect(shownView(order)).toBe("order");
      await expect.poll(() => location.pathname).toBe("/app/tabs/floor/table/t4/bill/wo-4");

      history.back();
      await expect.poll(() => floor(el)).not.toBeNull();
      expect(location.pathname).toBe("/app/tabs/floor/zone/z1");
    } finally {
      await page.viewport(...priorViewport);
    }
  });

  it("at 390 px, a refused party name stays through pane taps and asks on browser Back", async () => {
    const priorViewport = [innerWidth, innerHeight] as const;
    await page.viewport(390, 844);
    try {
      const { el } = await mountApp({
        smallScreen: true,
        setPartyName: vi
          .fn()
          .mockRejectedValue({ code: "management.request_invalid", field: "name" }),
      });
      const order = await openTable(el);
      await resized(order);
      await showView(order, "order");
      emit(order, "name-party", { name: "Ana" });
      await expect.poll(() => order.nameRefusal?.name).toBe("Ana");
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      const billPath = "/app/tabs/floor/table/t4/bill/wo-4";

      pastEarlyPress();
      barMenu(el).click();
      await flush(el);
      expect(question.open).toBe(false);
      expect(location.pathname).toBe(`${billPath}/pane/menu/window/1`);
      pastEarlyPress();
      await showView(order, "order", { scripted: true });
      expect(location.pathname).toBe(`${billPath}/window/1`);
      expect(order.nameRefusal?.name).toBe("Ana");
      expect(question.open).toBe(false);

      history.back();
      await expect.poll(() => question.open).toBe(true);
      emit(question, "wt-unsaved-choice", { decision: "keep" });
      await expect.poll(() => question.open).toBe(false);
      await expect.poll(() => location.pathname).toBe(`${billPath}/window/1`);
      expect(order.nameRefusal?.name).toBe("Ana");
    } finally {
      await page.viewport(...priorViewport);
    }
  });

  it("at 390 px, opening a recently added dish keeps a refused party name without a question", async () => {
    const priorViewport = [innerWidth, innerHeight] as const;
    await page.viewport(390, 844);
    try {
      const { el } = await mountApp({
        smallScreen: true,
        setPartyName: vi
          .fn()
          .mockRejectedValue({ code: "management.request_invalid", field: "name" }),
      });
      const order = await openTable(el);
      await resized(order);
      await showView(order, "order");
      emit(order, "name-party", { name: "Ana" });
      await expect.poll(() => order.nameRefusal?.name).toBe("Ana");
      barMenu(el).click();
      await flush(el);
      await tapMenuDish(order, "Beer");
      const details = order
        .shadowRoot!.querySelector("till-last-added")!
        .shadowRoot!.querySelector<HTMLButtonElement>("[data-last-added-detail]")!;
      details.click();
      await expect
        .poll(() => location.pathname)
        .toBe("/app/tabs/floor/table/t4/bill/wo-4/window/2");
      expect(shownView(order)).toBe("order");
      expect(order.nameRefusal?.name).toBe("Ana");
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    } finally {
      await page.viewport(...priorViewport);
    }
  });

  it("a handheld opens a table with only served dishes on Order, and a newly seated one on Menu", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till("pos")),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      getTabLines: vi.fn(async (billId: string) => ({
        lines: billId === "wo-4" ? [served] : [],
        revision: 0,
      })),
      smallScreen: true,
    });

    const four = await openTable(el, "t4");
    await resized(four);
    expect(four.orderId).toBe("wo-4");
    expect(shownView(four)).toBe("order");

    emit(four, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    const seven = tableOrder(el)!;
    await resized(seven);
    expect(seven.orderId).toBe("wo-7");
    expect(shownView(seven)).toBe("menu");
  });
});

function barMenu(el: TillApp) {
  return shell(el).shadowRoot!.querySelector<HTMLButtonElement>(
    "[data-floor-bar] button:nth-child(2)",
  )!;
}
