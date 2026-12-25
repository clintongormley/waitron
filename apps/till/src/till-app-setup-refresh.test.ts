import { payInvoiceLine } from "../test/invoice-choice-requests-app.js";
import { handBackGuestBill, invoiceOf } from "../test/bill-pay-app.js";
import { deviceZonesFixture, deviceZonesFor } from "../test/device-zones.js";
import { clockState, deferred } from "../test/clock-app.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  floorPartyBills,
  cleanupWidgets,
  draftServer,
  mountWidget,
  startCounterBasket,
  type DraftServer,
  openAllZones,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { SessionActivity } from "./session-activity.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillFloorScreen } from "./screens/till-floor-screen.js";
import type { TillStationScreen } from "./screens/till-station-screen.js";
import type { WireFormFactor, CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { TableState, TableParty } from "./api/floor-api.js";
import type { TillInfo } from "./api/device-session-api.js";
import type { MenuStateAnswer, TillMenuOffer, ZoneOffers } from "./api/menu-api.js";
import { DEFAULT_HOME_ORDER } from "@waitron/shared";
import { ServerRouter } from "./api/server-router.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { applyTokens, startVenueTheme, VENUE_THEME_STORAGE_KEY } from "@waitron/ui";
import {
  uploadedTheme,
  UPLOADED_FAMILY,
  currentTypeface,
  FIXTURE_ANSWER,
  FIXTURE_LIGHT_BG,
  bg,
} from "@waitron/ui/test/venue-theme-fixture.js";
import { png } from "@waitron/ui/test/venue-logo-fixture.js";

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

function state(version: string, liveFields = "lf-1", setupRevision?: string): MenuStateAnswer {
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
    ...(setupRevision === undefined ? {} : { setupRevision }),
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
    setupRevision: "s1",
  };
}

let server: DraftServer;
let api: Record<string, ReturnType<typeof vi.fn>>;

function stubApi(overrides: Record<string, unknown> = {}) {
  for (const id of ["wo-7", "wo-9"]) server.bills.add(id);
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
        { id: "z1", name: "Dining room", displayOrder: 0, active: true, serviceMode: "table_tab" },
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
  } as Record<string, ReturnType<typeof vi.fn>>;
}

async function mountApp(
  overrides: Record<string, unknown> = {},
  sessionActivity?: TillApp["sessionActivity"],
  theme?: "light" | "dark",
) {
  const { smallScreen = false, ...apiOverrides } = overrides;
  api = stubApi(apiOverrides);
  return mountWidget<TillApp>(
    "till-app",
    {
      api: api as unknown as TillApi,
      smallScreen: smallScreen === true,
      ...(sessionActivity ? { sessionActivity } : {}),
    },
    theme,
  );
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
  emit(lock(el), "logged-in", { personId, displayName, permissions: ["payment.take"] });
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

async function mountWithRouter(
  overrides: Record<string, unknown> = {},
): Promise<{ el: TillApp; switchServer: () => Promise<void> }> {
  const data = new Map<string, string>();
  const router = new ServerRouter({
    origin: "https://box.deli.test",
    fetchImpl: vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch,
    storage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) },
  });
  api = stubApi(overrides);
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

const venue = (el: TillApp) =>
  el as unknown as { courses: { id: string }[]; cloudEmergency?: TillInfo["cloudEmergency"] };

const courseIds = (list: { id: string }[]) => list.map((each) => each.id);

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

const rows = (el: TillApp) =>
  tableOrder(el)!.draftStore?.lines.map((line) => `${line.product.name} ×${line.quantity}`) ?? null;

describe("A768 the till follows the venue's setup revision", () => {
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

  const noCourses = { ...till(drillFormFactor), courses: [], setupRevision: "s1" };
  const moved = { ...till(drillFormFactor), courses, setupRevision: "s2" };

  const counterMenu = (serviceMode: "prepay" | "ticket_then_pay"): ZoneOffers => {
    const offers = menu("v1");
    return { ...offers, context: { ...offers.context, serviceMode } };
  };

  async function counterBasket(
    overrides: Record<string, unknown> = {},
    activity?: SessionActivity,
  ) {
    const collection = counterMenu("ticket_then_pay");
    const { el } = await mountApp(
      {
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(collection)),
        listDefaultZoneOffers: vi.fn().mockResolvedValue(collection),
        listZoneOffers: vi.fn().mockResolvedValue(collection),
        getKitchenNote: vi.fn(async (scope) => ({
          scope,
          note: null,
          revision: 0,
          ownerRevision: 0,
        })),
        ...overrides,
      },
      activity,
    );
    await flush(el);
    await signIn(el);
    await startCounterBasket(el);
    const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
    counter.store.addProduct(counter.products[0]!, "1");
    await flush(el);
    const send = () =>
      counter
        .shadowRoot!.querySelector("till-tender-pay")
        ?.shadowRoot?.querySelector('[data-foot="send"]') ?? null;
    return { el, counter, send };
  }

  function changeToPrepay(): void {
    const prepay = counterMenu("prepay");
    api.getDeviceZones.mockResolvedValue({ ...deviceZonesFor(prepay), snapshot: "prepay" });
    api.listZoneOffers.mockResolvedValue(prepay);
  }

  it("updates the payment controls without dropping the dishes in an unsaved counter basket", async () => {
    const { el, counter, send } = await counterBasket();
    expect(send()).toHaveAttribute("variant", "primary");
    expect(counter.store.lines.map((line) => line.product.name)).toEqual(["Beer"]);

    changeToPrepay();
    await poll(el);

    expect(send()).toHaveAttribute("variant", "secondary");
    expect(counter.store.lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it("keeps the first save’s payment preference when Send is refused", async () => {
    const placeOrder = vi.fn().mockRejectedValue({ code: "place.refused" });
    const parkOrder = vi.fn(async ({ id }) => ({ id, orderNumber: 1, serviceMode: "prepay" }));
    const { el, counter, send } = await counterBasket({
      parkOrder,
      placeOrder,
      getTill: vi.fn().mockResolvedValue({ ...till("pos"), receiptLanguages: ["es-ES", "en-GB"] }),
      setOrderReceiptLanguage: vi.fn().mockResolvedValue({ revision: 1 }),
      askSaleDeadEnds: vi.fn().mockResolvedValue({ sends: true, deadEnds: [], stations: [] }),
    });
    expect(send()).toHaveAttribute("variant", "primary");

    emit(counter, "choose-receipt-language");
    await flush(el);
    emit(
      el.shadowRoot!.querySelector("till-reprint-language-dialog")!,
      "reprint-language-confirm",
      {
        language: "en-GB",
      },
    );
    emit(counter, "place-order");
    await flush(el);

    expect(parkOrder).toHaveBeenCalledOnce();
    expect(placeOrder).toHaveBeenCalledExactlyOnceWith(counter.store.id, null);
    expect(send()).toHaveAttribute("variant", "secondary");
    expect(counter.store.persisted).toBe(true);
    expect(api.setOrderReceiptLanguage).toHaveBeenCalledWith(counter.store.id, {
      expectedEdit: null,
      revision: 0,
      language: "en-GB",
    });
    expect(counter.store.lines.map((line) => line.product.name)).toEqual(["Beer"]);

    emit(counter, "park-order", {});
    await flush(el);
    expect(counter.store.lines).toHaveLength(0);
    await startCounterBasket(el);
    counter.store.addProduct(counter.products[0]!, "1");
    await flush(el);
    expect(send()).toHaveAttribute("variant", "primary");
  });

  it("applies the polled flow after a refused tender finishes", async () => {
    let refuse!: (error: unknown) => void;
    const recordSale = vi.fn(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    );
    const prepay = counterMenu("prepay");
    const { el, counter, send } = await counterBasket({
      recordSale,
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(prepay)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(prepay),
    });
    expect(send()).toHaveAttribute("variant", "secondary");
    emit(counter, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(recordSale).toHaveBeenCalledOnce();

    const collection = counterMenu("ticket_then_pay");
    api.getDeviceZones.mockResolvedValue({ ...deviceZonesFor(collection), snapshot: "collection" });
    await poll(el);
    expect(send()).toHaveAttribute("variant", "secondary");

    refuse({ code: "cash.insufficient" });
    await flush(el);
    expect(send()).toHaveAttribute("variant", "primary");
    expect(counter.store.lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it("uses the recorded flow after a declined card leaves a saved basket", async () => {
    let decline!: (reply: { outcome: "declined" }) => void;
    const pay = vi.fn(
      () =>
        new Promise((resolve) => {
          decline = resolve;
        }),
    );
    const retrieveWorkingOrder = vi.fn(async (id: string) => ({
      id,
      zoneId: "z1",
      serviceMode: "prepay",
      orderNumber: 1,
      label: null,
      revision: 0,
      expectedEdit: null,
      invoiceType: "F2",
      dining: "eat_in",
      diningChoice: "none",
      discounts: [],
      lines: [{ menuItemId: "offer-beer", productId: "product-offer-beer", quantity: "1.000" }],
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
    }));
    const { el, counter, send } = await counterBasket({
      pay,
      retrieveWorkingOrder,
      getTill: vi.fn().mockResolvedValue({
        ...till("pos"),
        cardProvider: "simulator",
        capabilities: ["integrated-card-payment"],
      }),
    });
    expect(send()).toHaveAttribute("variant", "primary");
    emit(counter, "collect-card", { readerId: "reader-2" });
    await flush(el);
    expect(pay).toHaveBeenCalledOnce();

    // The counter still shows collection while the order was saved under prepay.
    decline({ outcome: "declined" });
    await flush(el);
    counter
      .shadowRoot!.querySelector("till-tender-pay")!
      .shadowRoot!.querySelector<HTMLElement>(".switch-tender")!
      .click();
    await flush(el);

    expect(counter.store.persisted).toBe(true);
    expect(send()).toHaveAttribute("variant", "secondary");
    expect(counter.store.lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it("arms a changed idle timeout from a revision-only poll", async () => {
    let now = 0;
    let idle = () => {};
    const setTimer = vi.fn((callback: () => void) => {
      idle = callback;
      return 1;
    });
    const activity = new SessionActivity({ now: () => now, setTimer, clearTimer: vi.fn() });
    const { el } = await mountApp({}, activity);
    await flush(el);
    await signIn(el);
    expect(setTimer).not.toHaveBeenCalled();

    api.getTill.mockResolvedValue({
      ...noCourses,
      setupRevision: "s2",
      inactivityTimeoutSeconds: 45,
    });
    api.menuState.mockResolvedValue(state("v1", "lf-1", "s2"));
    await poll(el);

    expect(setTimer).toHaveBeenLastCalledWith(expect.any(Function), 45_000);
    now = 45_000;
    idle();
    await flush(el);
    expect(lock(el)).not.toBeNull();
  });

  it("uses a profile read that answers after sign-out at the next sign-in", async () => {
    const activity = new SessionActivity();
    const configure = vi.spyOn(activity, "configure");
    const { el } = await mountApp({}, activity);
    await flush(el);
    await signIn(el);

    const newProfile = { ...noCourses, setupRevision: "s2", inactivityTimeoutSeconds: 45 };
    const next = deferred<typeof newProfile>();
    api.getTill.mockReturnValueOnce(next.promise);
    api.menuState.mockResolvedValue(state("v1", "lf-1", "s2"));
    await poll(el);
    expect(api.getTill).toHaveBeenCalledTimes(2);

    emit(shell(el), "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    next.resolve(newProfile);
    await flush(el);

    await signIn(el);
    expect(configure).toHaveBeenLastCalledWith(
      expect.objectContaining({ loggedIn: true, timeoutSeconds: 45 }),
    );
  });

  it.each(["sign-out", "restart"])(
    "a profile setup waiting on the basket at a %s is in use once the next person signs in",
    async (leave) => {
      const activity = new SessionActivity();
      const configure = vi.spyOn(activity, "configure");
      const { el } = await counterBasket({}, activity);
      if (leave === "restart") {
        emit(shell(el), "device-unauthorized");
        await vi.waitFor(() => expect(lock(el)).not.toBeNull());
        await flush(el);
      }
      api.getTill.mockResolvedValue({
        ...noCourses,
        setupRevision: "s2",
        inactivityTimeoutSeconds: 45,
      });
      api.menuState.mockResolvedValue(state("v1", "lf-1", "s2"));
      await poll(el);
      expect(configure).not.toHaveBeenCalledWith(expect.objectContaining({ timeoutSeconds: 45 }));
      if (leave === "sign-out") emit(shell(el), "logout");
      await flush(el);
      await signIn(el, "p2", "Ben");
      expect(configure).toHaveBeenLastCalledWith(
        expect.objectContaining({ loggedIn: true, timeoutSeconds: 45 }),
      );
    },
  );

  it.each(["sign-out", "restart"])(
    "a profile switch still out at a %s lets the next person's till take a new profile setup",
    async (leave) => {
      const activity = new SessionActivity();
      const configure = vi.spyOn(activity, "configure");
      const { el } = await mountApp(
        {
          getDeviceIdentity: vi.fn().mockResolvedValue({
            deviceId: "till-dev",
            name: "Till 1",
            formFactor: "pos",
            profileId: "bar",
            approvedProfiles: [
              { id: "bar", name: "Bar" },
              { id: "shop", name: "Shop" },
            ],
          }),
          getTill: vi.fn().mockResolvedValue(noCourses),
        },
        activity,
      );
      await flush(el);
      await signIn(el);
      const switched = deferred<unknown>();
      api.switchDeviceProfile = vi.fn(() => switched.promise);
      emit(shell(el), "open-profile");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-profile-dialog")!, "profile-switch", {
        profileId: "shop",
      });
      await flush(el);
      expect(api.switchDeviceProfile).toHaveBeenCalledOnce();

      emit(shell(el), leave === "restart" ? "device-unauthorized" : "logout");
      await vi.waitFor(() => expect(lock(el)).not.toBeNull());
      await flush(el);
      await signIn(el, "p2", "Ben");
      switched.resolve({ activeProfileId: "shop" });
      await flush(el);
      api.getTill.mockResolvedValue({
        ...noCourses,
        setupRevision: "s2",
        inactivityTimeoutSeconds: 45,
      });
      api.menuState.mockResolvedValue(state("v1", "lf-1", "s2"));
      await poll(el);
      expect(configure).toHaveBeenLastCalledWith(
        expect.objectContaining({ loggedIn: true, timeoutSeconds: 45 }),
      );
    },
  );

  describe.each(["Counter sale", "table bill"])("a %s's Paid window open at a restart", (paid) => {
    const paidWindow = (el: TillApp) =>
      el.shadowRoot!.querySelector("till-settlement-document-dialog");

    async function paidThenRestarted() {
      let person: () => { personId: string } | null = () => null;
      const askedBy: (string | undefined)[] = [];
      const overrides = {
        recordSale: vi.fn().mockResolvedValue(invoiceOf("5.00")),
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
        namePersonFrom: (source: typeof person) => (person = source),
        printReceipt: vi.fn(async () => void askedBy.push(person()?.personId)),
      };
      let el: TillApp;
      let billId = "wo-4";
      if (paid === "Counter sale") {
        const basket = await counterBasket(overrides);
        el = basket.el;
        billId = basket.counter.store.id;
        emit(basket.counter, "confirm-payment", { method: "cash", amount: "5" });
      } else {
        ({ el } = await mountApp(overrides));
        emit(await openTable(el), "pay-tab", { method: "cash", amount: "5.00" });
      }
      await flush(el);
      expect(paidWindow(el)).not.toBeNull();
      emit(shell(el), "device-unauthorized");
      await vi.waitFor(() => expect(lock(el)).not.toBeNull());
      await flush(el);
      expect(api.printReceipt).not.toHaveBeenCalled();
      return { el, billId, askedBy };
    }

    it("asks once for the receipt still owed, as the next person, when they sign in", async () => {
      const { el, billId, askedBy } = await paidThenRestarted();
      await signIn(el, "p2", "Ben");
      expect(paidWindow(el)).toBeNull();
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith(billId, {
        ifOwed: true,
        signal: expect.any(AbortSignal),
      });
      expect(askedBy).toEqual(["p2"]);
    });

    it("stays open and asks for nothing when the same person signs back in", async () => {
      const { el } = await paidThenRestarted();
      await signIn(el);
      expect(paidWindow(el)).not.toBeNull();
      expect(api.printReceipt).not.toHaveBeenCalled();
    });
  });

  it("starts the clock controls after clearing the basket and removes them when disabled", async () => {
    const getClockState = vi.fn().mockResolvedValue(clockState());
    const { el, counter } = await counterBasket({
      getClockState,
      getAttendanceInbox: vi.fn().mockResolvedValue({
        personId: "p1",
        revision: "revision",
        prompts: [],
        items: [],
        timeZone: "Europe/Madrid",
      }),
    });
    const clockIn = () => shell(el).shadowRoot!.querySelector('[data-clock-action="in"]');
    const base = till("pos");
    const enabled = {
      ...base,
      setupRevision: "s2",
      clockingAvailable: true,
      capabilities: ["print-receipt", "clock-in"],
    };

    api.getTill.mockResolvedValue(enabled);
    api.menuState.mockResolvedValue(state("v1", "lf-1", "s2"));
    await poll(el);
    expect(clockIn()).toBeNull();

    counter.store.clear();
    counter.backToCounter();
    await flush(el);
    expect(clockIn()).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-clock-in-screen")).toBeNull();

    api.getTill.mockResolvedValue({ ...base, setupRevision: "s3", clockingAvailable: false });
    api.menuState.mockResolvedValue(state("v1", "lf-1", "s3"));
    await poll(el);
    expect(clockIn()).toBeNull();
  });

  it("applies the new POS profile timeout once the counter basket clears", async () => {
    const activity = new SessionActivity();
    const configure = vi.spyOn(activity, "configure");
    const { el, counter } = await counterBasket({}, activity);
    const currentShell = () => el.shadowRoot!.querySelector("till-shell")!;
    expect(currentShell().activeScreen).toBe("counter");

    api.getTill.mockResolvedValue({
      ...noCourses,
      setupRevision: "s2",
      inactivityTimeoutSeconds: 45,
    });
    api.menuState.mockResolvedValue(state("v1", "lf-1", "s2"));
    await poll(el);
    expect(api.getTill).toHaveBeenCalledTimes(2);
    expect(configure).toHaveBeenLastCalledWith(
      expect.objectContaining({ loggedIn: true, timeoutSeconds: null }),
    );

    counter.store.clear();
    await flush(el);
    expect(currentShell().formFactor).toBe("till");
    expect(currentShell().activeScreen).toBe("counter");
    expect(configure).toHaveBeenLastCalledWith(
      expect.objectContaining({ loggedIn: true, timeoutSeconds: 45 }),
    );
  });

  it("refreshes screen navigation when the profile's screen changes", async () => {
    const info = { ...noCourses, capabilities: ["show-station", "show-expo"] };
    const identity = (kind: "station" | "pass") => ({
      deviceId: "till-dev",
      name: "Till",
      formFactor: "pos",
      kitchenScreens: [{ kind, available: true, stations: [], zones: null }],
    });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(info),
      getDeviceIdentity: vi.fn().mockResolvedValue(identity("pass")),
    });
    await signIn(el);
    await openAllZones(shell(el));
    const choice = () =>
      shell(el)
        .querySelector("till-floor-screen")
        ?.shadowRoot?.querySelector("[data-floor-kitchen-row]");
    await vi.waitFor(() => expect(choice()).toBeTruthy());
    api.getTill.mockResolvedValue({ ...info, setupRevision: "s1" });
    api.getDeviceIdentity.mockResolvedValue(identity("station"));
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s1"));
    await poll(el);
    expect(choice()).toBeNull();
  });

  it("a device profile's Run the pass switch reaches a signed-in till without a restart", async () => {
    const info = { ...noCourses, capabilities: ["show-expo"] as CapabilityFlag[] };
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(info),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        name: "Till",
        formFactor: "pos",
        kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
      }),
    });
    await signIn(el);
    emit(shell(el), "show-expo");
    await flush(el);
    const pass = () => el.shadowRoot!.querySelector("till-pass-screen")!;
    expect(pass().runsPass).toBe(false);

    const withPass = [...info.capabilities, "run-the-pass"] as CapabilityFlag[];
    api.getTill.mockResolvedValue({ ...info, setupRevision: "s2", capabilities: withPass });
    api.menuState.mockResolvedValue(state("v1", "lf-1", "s2"));
    await poll(el);
    expect(pass().runsPass).toBe(true);

    api.getTill.mockResolvedValue({ ...info, setupRevision: "s3" });
    api.menuState.mockResolvedValue(state("v1", "lf-1", "s3"));
    await poll(el);
    expect(pass().runsPass).toBe(false);
    expect(lock(el)).toBeNull();
  });

  it("keeps a newer profile read when an older poll answers afterwards", async () => {
    const info = { ...noCourses, capabilities: ["show-station", "show-expo"] };
    const identity = (kind: "station" | "pass") => ({
      deviceId: "till-dev",
      name: "Till",
      formFactor: "pos",
      kitchenScreens: [{ kind, available: true, stations: [], zones: null }],
    });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(info),
      getDeviceIdentity: vi.fn().mockResolvedValue(identity("pass")),
    });
    await openTable(el);
    let answer!: (value: ReturnType<typeof identity>) => void;
    const old = new Promise<ReturnType<typeof identity>>((resolve) => {
      answer = resolve;
    });
    const reads = api.getDeviceIdentity.mock.calls.length;
    api.getDeviceIdentity.mockImplementationOnce(() => old);
    await poll(el);
    expect(api.getDeviceIdentity.mock.calls.length).toBe(reads + 1);
    api.getDeviceIdentity.mockResolvedValue(identity("station"));
    emit(shell(el), "open-profile", {});
    await flush(el);
    expect(shell(el).shadowRoot!.querySelector("wt-button.expo")).toBeNull();
    answer(identity("pass"));
    await flush(el);
    expect(shell(el).shadowRoot!.querySelector("wt-button.expo")).toBeNull();
  });

  it("A1188 retains entrance facts on a failed refresh and removes them when settings close it", async () => {
    const cloudEmergency = { address: "https://emergency.example.test/" };
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...noCourses, cloudEmergency }),
    });
    await openTable(el);
    expect(venue(el).cloudEmergency).toEqual(cloudEmergency);
    api.getTill.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    expect(venue(el).cloudEmergency).toEqual(cloudEmergency);
    api.getTill.mockResolvedValue({ ...noCourses, setupRevision: "s2" });
    await poll(el);
    expect(venue(el).cloudEmergency).toBeUndefined();
  });

  it("A1188 entrance facts belong to the server, surviving sign-out but not a server change", async () => {
    const cloudEmergency = { address: "https://emergency.example.test/" };
    const { el, switchServer } = await mountWithRouter({
      getTill: vi.fn().mockResolvedValue({ ...noCourses, cloudEmergency }),
    });
    await openTable(el);
    expect(venue(el).cloudEmergency).toEqual(cloudEmergency);
    emit(shell(el), "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(venue(el).cloudEmergency).toEqual(cloudEmergency);
    api.getTill.mockRejectedValue(new TypeError("Failed to fetch"));
    await switchServer();
    expect(venue(el).cloudEmergency).toBeUndefined();
  });

  it("new courses reach an open table without a reload", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValueOnce(noCourses).mockResolvedValue(moved),
    });
    await openTable(el);
    await tap(el, "Beer");
    expect(tableOrder(el)!.courses).toEqual([]);
    const reads = api.getTill.mock.calls.length;
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    expect(courseIds(tableOrder(el)!.courses)).toEqual(["drinks", "mains", "desserts"]);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(api.getTill.mock.calls.length).toBe(reads + 1);
  });

  it("new takeaway VAT rates reach the Counter without a reload", async () => {
    const { el, counter } = await counterBasket({
      getTill: vi.fn().mockResolvedValue({ ...till(drillFormFactor), takeawayVatRates: ["10.00"] }),
    });
    expect(counter.takeawayVatRates).toEqual(["10.00"]);
    api.getTill.mockResolvedValue({
      ...till(drillFormFactor),
      takeawayVatRates: ["10.00", "21.00"],
      setupRevision: "s2",
    });
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    expect(counter.takeawayVatRates).toEqual(["10.00", "21.00"]);
    expect(counter.store.lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it("the same revision reads nothing", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const reads = api.getTill.mock.calls.length;
    const checks = api.menuState.mock.calls.length;
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s1"));
    await poll(el);
    expect(api.menuState.mock.calls.length).toBeGreaterThan(checks);
    expect(api.getTill.mock.calls.length).toBe(reads);
  });

  it("a failed settings read keeps the old values and asks again on the next poll", async () => {
    const { el } = await mountApp({
      getTill: vi
        .fn()
        .mockResolvedValueOnce(noCourses)
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(moved),
    });
    await openTable(el);
    const reads = api.getTill.mock.calls.length;
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    expect(api.getTill.mock.calls.length).toBe(reads + 1);
    expect(venue(el).courses).toEqual([]);
    expect(tableOrder(el)).not.toBeNull();
    await poll(el);
    expect(api.getTill.mock.calls.length).toBe(reads + 2);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
  });

  it("reads tables on each setup poll while a phone is on Counter", async () => {
    const { el } = await counterBasket({ smallScreen: true });
    api.getTablesState.mockClear();
    await poll(el);
    expect(api.getTablesState).toHaveBeenCalledExactlyOnceWith({ signal: expect.any(AbortSignal) });
    await poll(el);
    expect(api.getTablesState).toHaveBeenCalledTimes(2);
    expect(api.getTablesState).toHaveBeenLastCalledWith({ signal: expect.any(AbortSignal) });
  });

  it("a settings read that answers after a server switch applies nothing", async () => {
    const { el, switchServer } = await mountWithRouter();
    await openTable(el);
    let answerLate!: (value: unknown) => void;
    api.getTill.mockImplementationOnce(() => new Promise((resolve) => (answerLate = resolve)));
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    const reads = api.getTill.mock.calls.length;
    await poll(el);
    expect(api.getTill.mock.calls.length).toBe(reads + 1);
    await switchServer();
    answerLate({
      ...till(drillFormFactor),
      courses: [{ id: "late", name: "Late", displayOrder: 0, fireNowZoneIds: [] }],
      setupRevision: "s2",
    });
    await flush(el);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
  });

  it("a profile switch takes the venue's new courses too", async () => {
    const { el } = await mountApp({
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
        profileId: "pr-counter",
        approvedProfiles: [
          { id: "pr-counter", name: "Counter till" },
          { id: "pr-bar", name: "Bar till" },
        ],
      }),
      switchDeviceProfile: vi.fn().mockResolvedValue({ activeProfileId: "pr-bar" }),
      getTill: vi.fn().mockResolvedValueOnce(noCourses).mockResolvedValue(moved),
    });
    await signIn(el);
    const more =
      shell(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        '[data-test="more-menu"]',
      )!;
    await more.updateComplete;
    await userEvent.click(more.shadowRoot!.querySelector("button")!);
    await slidIn(actionSheetPart(more.shadowRoot!));
    await userEvent.click(more.querySelector<HTMLElement>('[data-floor-layer-link="phone"]')!);
    await userEvent.click(more.querySelector<HTMLElement>("wt-menu-row.profile")!);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-profile-dialog")!, "profile-switch", {
      profileId: "pr-bar",
    });
    await flush(el, 6);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
    const reads = api.getTill.mock.calls.length;
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    expect(api.getTill.mock.calls.length).toBe(reads);
  });

  function held<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => (resolve = done));
    return { promise, resolve };
  }

  const switched = { ...till(drillFormFactor), courses, setupRevision: "s3" };
  const profileApi = {
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
      profileId: "pr-counter",
      approvedProfiles: [
        { id: "pr-counter", name: "Counter till" },
        { id: "pr-bar", name: "Bar till" },
      ],
    }),
    switchDeviceProfile: vi.fn().mockResolvedValue({ activeProfileId: "pr-bar" }),
  };

  async function switchProfile(el: TillApp): Promise<void> {
    const more =
      shell(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        '[data-test="more-menu"]',
      )!;
    await more.updateComplete;
    await userEvent.click(more.shadowRoot!.querySelector("button")!);
    await slidIn(actionSheetPart(more.shadowRoot!));
    await userEvent.click(more.querySelector<HTMLElement>('[data-floor-layer-link="phone"]')!);
    await userEvent.click(more.querySelector<HTMLElement>("wt-menu-row.profile")!);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-profile-dialog")!, "profile-switch", {
      profileId: "pr-bar",
    });
    await flush(el, 6);
  }

  it("a settings read sent before a profile switch does not undo the switch's settings", async () => {
    const { el } = await mountApp({
      ...profileApi,
      getTill: vi.fn().mockResolvedValue(noCourses),
    });
    await signIn(el);
    const stale = held<unknown>();
    api.getTill.mockImplementationOnce(() => stale.promise);
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    api.getTill.mockResolvedValue({ ...switched, defaultReaderId: "reader-new" });
    await switchProfile(el);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
    stale.resolve({ ...noCourses, setupRevision: "s2" });
    await flush(el);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
    expect((el as unknown as { defaultReaderId?: string }).defaultReaderId).toBe("reader-new");
  });

  it("a profile switch's settings read answering after a newer poll's read does not undo it", async () => {
    const { el } = await mountApp({
      ...profileApi,
      getTill: vi.fn().mockResolvedValue(noCourses),
    });
    await signIn(el);
    const stale = held<unknown>();
    api.getTill.mockImplementationOnce(() => stale.promise);
    api.getTill.mockResolvedValue(switched);
    await switchProfile(el);
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s3"));
    await poll(el);
    await flush(el, 3);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
    stale.resolve({ ...noCourses, setupRevision: "s2" });
    await flush(el, 6);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
  });

  it("a change of the device's zones applies the venue's new settings", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(noCourses) });
    await openTable(el);
    api.getTill.mockResolvedValue(switched);
    api.getDeviceZones.mockResolvedValue({
      ...deviceZonesFixture(undefined, ["z1"]),
      snapshot: "moved",
    });
    await poll(el);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
  });

  it("a settings read sent before a change of the device's zones does not undo its settings", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(noCourses) });
    await openTable(el);
    const stale = held<unknown>();
    api.getTill.mockImplementationOnce(() => stale.promise);
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    api.getTill.mockResolvedValue(switched);
    api.getDeviceZones.mockResolvedValue({
      ...deviceZonesFixture(undefined, ["z1"]),
      snapshot: "moved",
    });
    await poll(el);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
    stale.resolve({ ...noCourses, setupRevision: "s2" });
    await flush(el);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
  });

  it("a settings read left out across a server switch does not stop the next one", async () => {
    const { el, switchServer } = await mountWithRouter();
    await openTable(el);
    api.getTill.mockImplementationOnce(() => new Promise(() => undefined));
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    await switchServer();
    await openTable(el);
    const reads = api.getTill.mock.calls.length;
    api.getTill.mockResolvedValue(moved);
    await poll(el);
    expect(api.getTill.mock.calls.length).toBe(reads + 1);
  });

  it("a settings read from before a server switch applies nothing while the new start read is out", async () => {
    const { el, switchServer } = await mountWithRouter();
    await openTable(el);
    const late = held<unknown>();
    const start = held<unknown>();
    api.getTill.mockImplementationOnce(() => late.promise);
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    api.getTill.mockImplementationOnce(() => start.promise);
    await switchServer();
    late.resolve({
      ...till(drillFormFactor),
      courses: [{ id: "late", name: "Late", displayOrder: 0, fireNowZoneIds: [] }],
      setupRevision: "s2",
    });
    await flush(el);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
    start.resolve(till(drillFormFactor));
    await flush(el, 6);
  });

  it("a draft line keeps a course a refresh deleted, and still shows its name", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    tableOrder(el)!.draftStore!.setLineCourse(
      0,
      "mains",
      courses.find(({ id }) => id === "mains"),
    );
    await flush(el);
    const mainsHeading = () =>
      tableOrder(el)!
        .shadowRoot!.querySelector('[data-draft-group="new:1"]')
        ?.getAttribute("aria-label");
    expect(mainsHeading()).toBe("Mains");
    api.getTill.mockResolvedValue({
      ...till(drillFormFactor),
      courses: courses.filter((course) => course.id !== "mains"),
      setupRevision: "s2",
    });
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    expect(courseIds(tableOrder(el)!.courses)).toEqual(["drinks", "desserts"]);
    expect(tableOrder(el)!.draftStore!.lines.map((line) => line.courseId)).toEqual(["mains"]);
    expect(mainsHeading()).toBe("Mains");
  });

  it("a new fallback receipt language reaches an open table's bill without a reload", async () => {
    const before = {
      ...till(drillFormFactor),
      capabilities: [...till(drillFormFactor).capabilities, "take-orders"],
      invoiceLocale: "es-ES",
      receiptLanguages: ["es-ES", "en-GB"],
    };
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(before),
      getTablesState: vi.fn().mockResolvedValue([table("t4", "4", party({ outstanding: "3.00" }))]),
    });
    const order = await openTable(el);
    const pay = () => order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]");
    await expect.poll(pay).not.toBeNull();
    pay()!.click();
    await handBackGuestBill(el);
    const language = () =>
      payInvoiceLine(el)
        ?.shadowRoot?.querySelector("[data-pay-receipt-language]")
        ?.textContent?.replace(/\s+/g, " ")
        .trim();
    await expect.poll(language).toBe("Receipt in Spanish · Change");
    api.getTill.mockResolvedValue({
      ...before,
      invoiceLocale: "ca-ES",
      receiptLanguages: ["ca-ES", "es-ES"],
      setupRevision: "s2",
    });
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    await expect.poll(language).toBe("Receipt in Catalan · Change");
  });
});

describe("A768 a settings read that gets no answer", () => {
  // Fake timers from mount on, so the till's request limit can be passed.
  beforeEach(() => {
    server = draftServer();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanupWidgets();
  });

  async function settle(el: TillApp, rounds = 3): Promise<void> {
    for (let i = 0; i < rounds; i++) {
      await vi.advanceTimersByTimeAsync(20);
      await el.updateComplete;
    }
  }

  async function tick(el: TillApp, ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    await settle(el);
  }

  /** A read that answers only by failing once its signal aborts, as a fetch does. */
  const unanswered = (options?: { signal?: AbortSignal }) =>
    new Promise((_, reject) =>
      options?.signal?.addEventListener("abort", () =>
        reject(new DOMException("The operation was aborted.", "AbortError")),
      ),
    );

  it("is cut off at the till's request limit, and the next poll reads the settings again", async () => {
    const noCourses = { ...till(drillFormFactor), courses: [], setupRevision: "s1" };
    const moved = { ...till(drillFormFactor), courses, setupRevision: "s2" };
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(noCourses) });
    await settle(el);
    server.personId = "p1";
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await settle(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await settle(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await settle(el, 6);
    expect(tableOrder(el)).not.toBeNull();
    const reads = api.getTill.mock.calls.length;
    let sentAt = 0;
    api.getTill.mockImplementationOnce((options?: { signal?: AbortSignal }) => {
      sentAt = Date.now();
      return unanswered(options);
    });
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await tick(el, 15_000);
    expect(api.getTill.mock.calls.length).toBe(reads + 1);
    const [options] = api.getTill.mock.lastCall as [{ signal?: AbortSignal }?];
    api.getTill.mockResolvedValue(moved);
    // TABLE_REQUEST_LIMIT_MS in state/draft-sync.ts.
    await vi.advanceTimersByTimeAsync(sentAt + 149_999 - Date.now());
    expect(options?.signal?.aborted).toBe(false);
    expect(api.getTill.mock.calls.length).toBe(reads + 1);
    await vi.advanceTimersByTimeAsync(1);
    expect(options?.signal?.aborted).toBe(true);
    await tick(el, 15_000);
    expect(api.getTill.mock.calls.length).toBe(reads + 2);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
  });
});

describe("A841 the till follows the theme in use", () => {
  let themeAnswer: unknown;
  const themeFetch = vi.fn(async () => {
    if (themeAnswer instanceof Error) throw themeAnswer;
    return new Response(JSON.stringify(themeAnswer));
  });
  const never = () => new Promise<Response>(() => {});

  beforeEach(() => {
    server = draftServer();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    applyTokens(document.documentElement);
    localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
    themeFetch.mockClear();
    themeAnswer = { hash: "h1", css: "", logo: null };
    startVenueTheme(document.documentElement, { fetchImpl: themeFetch as typeof fetch });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanupWidgets();
    localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
    startVenueTheme(document.documentElement, { fetchImpl: never });
  });

  async function poll(el: TillApp): Promise<void> {
    vi.advanceTimersByTime(15_000);
    await flush(el);
  }

  const first = { ...till(drillFormFactor), themeHash: "h1", setupRevision: "s1" };
  const moved = { ...till(drillFormFactor), themeHash: "h2", setupRevision: "s2" };
  const fixture = { ...FIXTURE_ANSWER, hash: "h2" };

  async function openTill(next: typeof first) {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValueOnce(first).mockResolvedValue(next),
    });
    await openTable(el);
    expect(themeFetch).toHaveBeenCalledTimes(1);
    return el;
  }

  it("a moved theme hash repaints an open till without a reload", async () => {
    const el = await openTill(moved);
    themeAnswer = fixture;
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    await vi.waitFor(() => expect(bg()).toBe(FIXTURE_LIGHT_BG));
    expect(themeFetch).toHaveBeenCalledTimes(2);
  });

  it("switches to an uploaded face and back on an open till", async () => {
    const el = await openTill(moved);
    themeAnswer = { ...(await uploadedTheme()), hash: "h2" };
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    await vi.waitFor(() => expect(currentTypeface()).toContain(UPLOADED_FAMILY));
    themeAnswer = { ...fixture, hash: "h3" };
    api.getTill.mockResolvedValue({ ...moved, themeHash: "h3", setupRevision: "s3" });
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s3"));
    await poll(el);
    await vi.waitFor(() => expect(currentTypeface()).not.toContain(UPLOADED_FAMILY));
  });

  it("a moved theme hash repaints a cash register with no counter zone on the floor plan", async () => {
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
      getTill: vi.fn().mockResolvedValue(first),
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(floor(el)).not.toBeNull();
    expect(themeFetch).toHaveBeenCalledTimes(1);
    themeAnswer = fixture;
    api.getTill.mockResolvedValue(moved);
    await poll(el);
    await vi.waitFor(() => expect(bg()).toBe(FIXTURE_LIGHT_BG));
    expect(themeFetch).toHaveBeenCalledTimes(2);
  });

  const kds = { ...first, formFactor: "kds" as WireFormFactor, capabilities: [] };

  async function openKitchen(): Promise<TillApp> {
    const device = {
      getTill: vi.fn().mockResolvedValue(kds),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "dev-1",
        formFactor: "kds",
        kitchenScreens: [
          {
            kind: "station",
            available: true,
            stations: [],
            zones: null,
            showNonPassStations: true,
          },
        ],
      }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({ stations: [] }),
    };
    const { el } = await mountApp(device);
    await flush(el);
    expect(el.shadowRoot!.querySelector<TillStationScreen>("till-station-screen")?.deviceMode).toBe(
      true,
    );
    expect(themeFetch).toHaveBeenCalledTimes(1);
    return el;
  }

  it("a moved theme hash repaints a kitchen screen in device mode", async () => {
    const el = await openKitchen();
    themeAnswer = fixture;
    api.getTill.mockResolvedValue({ ...kds, themeHash: "h2", setupRevision: "s2" });
    await poll(el);
    await vi.waitFor(() => expect(bg()).toBe(FIXTURE_LIGHT_BG));
    expect(themeFetch).toHaveBeenCalledTimes(2);
  });

  it("a kitchen display retries an unanswered setup read and stops when the box refuses the device", async () => {
    const el = await openKitchen();
    const reads = api.getTill.mock.calls.length;
    api.getTill
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce({ code: "device.unauthorized", status: 401 });
    await poll(el);
    expect(api.getTill).toHaveBeenCalledTimes(reads + 1);
    await poll(el);
    expect(api.getTill).toHaveBeenCalledTimes(reads + 2);
    await poll(el);
    expect(api.getTill).toHaveBeenCalledTimes(reads + 2);
  });

  it("a phone on Floor retries a failed setup read and takes the newer venue settings", async () => {
    const before = { ...till("pos"), courses: [], setupRevision: "s1" };
    const { el } = await mountApp({
      smallScreen: true,
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
      getTill: vi.fn().mockResolvedValue(before),
    });
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(floor(el)).not.toBeNull();
    const reads = api.getTill.mock.calls.length;
    api.getTill
      .mockRejectedValueOnce({ code: "session.required", status: 401 })
      .mockResolvedValue({ ...before, courses, setupRevision: "s2" });
    await poll(el);
    expect(api.getTill).toHaveBeenCalledTimes(reads + 1);
    expect(venue(el).courses).toEqual([]);
    await poll(el);
    expect(api.getTill).toHaveBeenCalledTimes(reads + 2);
    expect(courseIds(venue(el).courses)).toEqual(["drinks", "mains", "desserts"]);
    expect(floor(el)).not.toBeNull();
  });

  it("a kitchen screen in device mode tries a failed theme fetch again on its next tick", async () => {
    const el = await openKitchen();
    const before = bg();
    themeAnswer = new TypeError("Failed to fetch");
    api.getTill.mockResolvedValue({ ...kds, themeHash: "h2", setupRevision: "s2" });
    await poll(el);
    await vi.waitFor(() => expect(themeFetch).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(bg()).toBe(before);
    expect(before).not.toBe(FIXTURE_LIGHT_BG);
    themeAnswer = fixture;
    await poll(el);
    await vi.waitFor(() => expect(bg()).toBe(FIXTURE_LIGHT_BG));
    expect(themeFetch).toHaveBeenCalledTimes(3);
  });

  it("a kitchen screen taken off the page ignores a setup answer that arrives afterwards", async () => {
    const el = await openKitchen();
    const before = bg();
    let answer!: (value: unknown) => void;
    api.getTill.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const reads = api.getTill.mock.calls.length;
    await poll(el);
    expect(api.getTill.mock.calls.length).toBe(reads + 1);
    el.remove();
    themeAnswer = fixture;
    answer({ ...kds, themeHash: "h2", setupRevision: "s2" });
    await flush(el);
    expect(bg()).toBe(before);
    expect(themeFetch).toHaveBeenCalledTimes(1);
  });

  it("an older setup answer arriving after a newer unchanged one does not paint the older theme", async () => {
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
      getTill: vi.fn().mockResolvedValue(first),
    });
    await flush(el);
    await signIn(el);
    let older!: (value: unknown) => void;
    api.getTill.mockImplementationOnce(() => new Promise((resolve) => (older = resolve)));
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    const reads = api.getTill.mock.calls.length;
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(tableOrder(el)).not.toBeNull();
    await poll(el);
    expect(api.getTill.mock.calls.length).toBe(reads + 1);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    await poll(el);
    expect(api.getTill.mock.calls.length).toBe(reads + 2);
    const before = bg();
    themeAnswer = fixture;
    older(moved);
    await flush(el);
    expect(bg()).toBe(before);
    expect(themeFetch).toHaveBeenCalledTimes(1);
  });

  it("a moved theme hash adds Powered by to wide Floor More without a reload", async () => {
    const handheld = till("pos");
    const before = { width: innerWidth, height: innerHeight };
    await page.viewport(1280, 844);
    try {
      const { el } = await mountApp({
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
        getTill: vi
          .fn()
          .mockResolvedValueOnce({ ...handheld, themeHash: "h1", setupRevision: "s1" })
          .mockResolvedValue({ ...handheld, themeHash: "h2", setupRevision: "s2" }),
        smallScreen: true,
      });
      await flush(el);
      await signIn(el);
      const root = shell(el).shadowRoot!;
      const more = () => root.querySelector('[data-floor-bar] [data-test="more-menu"]');
      await vi.waitFor(() => expect(more()).not.toBeNull());
      expect(root.querySelector(".head")).toBeNull();
      expect(more()!.querySelector("wt-powered-by")).toBeNull();
      const light = png(120, 40);
      themeAnswer = { ...FIXTURE_ANSWER, hash: "h2", logo: { light, dark: null } };
      api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
      await poll(el);
      await vi.waitFor(() => expect(more()?.querySelector("wt-powered-by")).toBeTruthy());
      expect(root.querySelector(".head")).toBeNull();
      expect(themeFetch).toHaveBeenCalledTimes(2);
    } finally {
      await page.viewport(before.width, before.height);
    }
  });

  it("a moved theme hash brings a new logo into a cash register's bar without a reload", async () => {
    const counter = till("pos");
    const before = { width: innerWidth, height: innerHeight };
    await page.viewport(1280, 800);
    try {
      const { el } = await mountApp({
        getTill: vi
          .fn()
          .mockResolvedValueOnce({ ...counter, themeHash: "h1", setupRevision: "s1" })
          .mockResolvedValue({ ...counter, themeHash: "h2", setupRevision: "s2" }),
      });
      await flush(el);
      await signIn(el);
      const root = shell(el).shadowRoot!;
      expect(root.querySelector("[data-floor-bar]")).not.toBeNull();
      expect(root.querySelector(".head wt-venue-logo")).toBeNull();
      expect(root.querySelector(".head .brand")).toBeNull();
      const light = png(120, 40);
      themeAnswer = { ...FIXTURE_ANSWER, hash: "h2", logo: { light, dark: null } };
      api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
      await poll(el);
      await vi.waitFor(() => {
        const logo = root.querySelector(".head wt-venue-logo");
        expect(logo?.getAttribute("light")).toBe(light);
        expect(logo?.getAttribute("alt")).toBe("Bar Pepe");
        expect(logo?.getBoundingClientRect().width).toBeGreaterThan(0);
        expect(getComputedStyle(logo!).visibility).toBe("visible");
      });
      expect(root.querySelector(".head .brand")).toBeNull();
      expect(themeFetch).toHaveBeenCalledTimes(2);
    } finally {
      await page.viewport(before.width, before.height);
    }
  });

  it("a setup change that keeps the theme fetches nothing", async () => {
    const el = await openTill({ ...moved, themeHash: "h1" });
    const reads = api.getTill.mock.calls.length;
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    expect(api.getTill.mock.calls.length).toBe(reads + 1);
    await flush(el);
    expect(themeFetch).toHaveBeenCalledTimes(1);
  });

  it("the same revision fetches nothing", async () => {
    const el = await openTill(first);
    const checks = api.menuState.mock.calls.length;
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s1"));
    await poll(el);
    await poll(el);
    expect(api.menuState.mock.calls.length).toBeGreaterThan(checks);
    expect(themeFetch).toHaveBeenCalledTimes(1);
  });

  it("a failed theme fetch is tried again on the next poll", async () => {
    const el = await openTill(moved);
    const before = bg();
    themeAnswer = new TypeError("Failed to fetch");
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    await vi.waitFor(() => expect(themeFetch).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(bg()).toBe(before);
    expect(before).not.toBe(FIXTURE_LIGHT_BG);
    themeAnswer = fixture;
    await poll(el);
    await vi.waitFor(() => expect(bg()).toBe(FIXTURE_LIGHT_BG));
    expect(themeFetch).toHaveBeenCalledTimes(3);
  });

  it("a failing theme fetch is sent once per poll, however many zones the poll reads", async () => {
    const el = await openTill(moved);
    themeAnswer = new TypeError("Failed to fetch");
    api.menuState.mockImplementation(async () => state("v1", "lf-1", "s2"));
    await poll(el);
    await vi.waitFor(() => expect(themeFetch).toHaveBeenCalledTimes(2));
    for (const expected of [3, 4]) {
      const reads = api.menuState.mock.calls.length;
      await poll(el);
      await flush(el);
      expect(api.menuState.mock.calls.length - reads).toBe(2);
      expect(themeFetch).toHaveBeenCalledTimes(expected);
    }
  });
});
