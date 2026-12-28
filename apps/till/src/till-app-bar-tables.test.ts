import { billOptions, billRow, openPage } from "../test/find-bill-fixtures.js";
import { balanceOf, line } from "../test/bill-pay-app.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { chooseRoom, navigate } from "../test/floor-navigation.js";
import { openTestTable } from "../test/open-test-table.js";
import { appRefusal } from "../test/order-refusal.js";
import { answeredPartyAllergy } from "../test/answered-party-allergy.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  floorPartyBills,
  partyBillOf,
  cleanupWidgets,
  draftServer,
  mountWidget,
  pageAt,
  resetPage,
  type DraftServer,
} from "./widgets/test-helpers.js";
import { orderBackButton, shownView } from "./screens/till-table-order-screen.test-helpers.js";
import { TillApp } from "./till-app.js";
import { setLocale } from "./i18n/t.js";
import { spanishLocaleLabel } from "../test/i18n/till-app-text.js";
import { DRAFT_SAVE_DELAY_MS } from "./state/draft-sync.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import { showView } from "./screens/till-table-order-screen.test-helpers.js";
import type { TillFloorScreen } from "./screens/till-floor-screen.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import type { TillShell } from "./widgets/till-shell.js";
import type { FormFactor, CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { TableState, TableParty } from "./api/floor-api.js";
import type { UnsentDraft } from "./api/drafts-api.js";
import type { TillMenuOffer, ZoneOffers } from "./api/menu-api.js";
import { DEFAULT_HOME_ORDER } from "@waitron/shared";
import { ServerRouter } from "./api/server-router.js";

const unit = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: "unit-each",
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

function menu(version: string, prices: Record<string, string> = {}): ZoneOffers {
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
    displayName: "T4",
    openingBillId: "wo-4",
    outstanding: "0.00",
    billCount: 1,
    tableIds: ["t4"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function table(
  id: string,
  label: string,
  tableParty: TableParty | null,
  zoneId = "z1",
): TableState {
  return {
    id,
    label,
    shortName: label,
    zoneId,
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

function unsent(billId: string, ownerId: string): UnsentDraft {
  return {
    billId,
    billNumber: 1,
    ownerId,
    ownerName: ownerId === "p1" ? "Ana" : "Sam",
    lineCount: 2,
    savedAt: "2026-10-26T12:00:00.000Z",
  };
}

const table4 = table("t4", "T4", party());
const table9 = table(
  "t9",
  "T9",
  party({ id: "v9", revision: 9, displayName: "T9", openingBillId: "wo-9", tableIds: ["t9"] }),
);
/** The floor read with a New order of `ownerId`'s saved on T4's bill. */
const table4With = (ownerId: string) =>
  table("t4", "T4", party({ unsentDrafts: [unsent("wo-4", ownerId)] }));
const table9WithAnas = table(
  "t9",
  "T9",
  party({
    id: "v9",
    revision: 9,
    displayName: "T9",
    openingBillId: "wo-9",
    tableIds: ["t9"],
    unsentDrafts: [unsent("wo-9", "p1")],
  }),
);

const phone: FormFactor = "phone-portrait";

function till() {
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
    formFactor: "pos",
    capabilities: ["print-receipt"] as CapabilityFlag[],
    inactivityTimeoutSeconds: null,
    nodeId: "n1",
    servers: [],
  };
}

let server: DraftServer;
let api: Record<string, ReturnType<typeof vi.fn>>;

function stubApi(overrides: Record<string, unknown> = {}) {
  server.bills.add("wo-9");
  return {
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"])),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: spanishLocaleLabel },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "en",
      loginDefault: "en",
    }),
    getTill: vi.fn().mockResolvedValue(till()),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "device-1",
      name: "Device 1",
      formFactor: "pos",
    }),
    getDeviceStationScreen: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    listStaff: vi.fn().mockResolvedValue([]),
    listDefaultZoneOffers: vi.fn().mockResolvedValue({
      ...menu("v1"),
      context: { ...menu("v1").context, zoneId: "zc" },
    }),
    listZoneOffers: vi.fn(async (zoneId: string) => ({
      ...menu("v1"),
      context: { ...menu("v1").context, zoneId },
    })),
    menuState: vi.fn(() => new Promise(() => {})),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    getTablesState: vi.fn().mockResolvedValue([table4, table9]),
    listZones: vi.fn().mockResolvedValue([
      { id: "z1", name: "Dining room", displayOrder: 0, active: true, serviceMode: "table_tab" },
      { id: "z2", name: "Terrace", displayOrder: 1, active: true, serviceMode: "table_tab" },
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
    readCurrentOrders: vi.fn().mockResolvedValue({
      revision: 3,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    }),
    listDrafts: server.listDrafts,
    saveDraft: server.saveDraft,
    submitDraft: server.submitDraft,
    takeOverDraft: server.takeOverDraft,
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as Record<string, ReturnType<typeof vi.fn>>;
}

async function mountApp(overrides: Record<string, unknown> = {}, formFactor: FormFactor = phone) {
  api = stubApi(overrides);
  return mountWidget<TillApp>("till-app", {
    api: api as unknown as TillApi,
    smallScreen: formFactor === phone,
  });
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
const shell = (el: TillApp) => el.shadowRoot!.querySelector<TillShell>("till-shell")!;
const floor = (el: TillApp) => el.shadowRoot!.querySelector<TillFloorScreen>("till-floor-screen");
const tableOrder = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen");
const browser = (el: TillApp) =>
  tableOrder(el)!.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser");
const draft = (el: TillApp) => tableOrder(el)!.draftStore!;
const unsentRow = (tableName: string) =>
  page.getByRole("button", { name: new RegExp(`^${tableName}\\b.*Not sent`) });

async function signIn(el: TillApp, personId = "p1", displayName = "Ana"): Promise<void> {
  server.personId = personId;
  server.personName = displayName;
  emit(lock(el), "logged-in", { personId, displayName, permissions: [] });
  await flush(el);
}

async function toFloor(el: TillApp): Promise<void> {
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  if (floor(el) && shell(el).clientWidth < 800) {
    await vi.waitFor(() =>
      expect(shell(el).shadowRoot!.querySelector("[data-floor-bar]")).not.toBeNull(),
    );
  }
}

async function openRoomDraft(el: TillApp, zoneId: string, name: string): Promise<void> {
  await chooseRoom(el, zoneId);
  await unsentRow(name).click({ timeout: 1500 });
}

async function openTable(el: TillApp, tableId = "t4"): Promise<TillTableOrderScreen> {
  await flush(el);
  await signIn(el);
  await toFloor(el);
  emit(floor(el)!, "open-table", { tableId, seated: true });
  await flush(el);
  return tableOrder(el)!;
}

async function tap(el: TillApp, name: string): Promise<void> {
  [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")]
    .find((button) => button.querySelector(".name")?.textContent === name)!
    .click();
  await flush(el);
}

const waitForSave = () => new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));

usePressClock();
beforeEach(() => {
  setLocale("en");
  server = draftServer();
});
afterEach(async () => {
  await cleanupWidgets();
  await resetPage();
  history.replaceState(null, "", "/");
});

describe("till-app: reopening tables on a handheld", () => {
  async function withoutBill() {
    await pageAt(390, 844);
    const { el } = await mountApp({
      getTill: async () => ({ ...till(), capabilities: ["take-orders", "take-cash"] }),
      getTabLines: async () => ({
        lines: [line({ lineNo: 1, unitPriceGross: "8.70" })],
        revision: 1,
      }),
      getBillBalance: async () =>
        balanceOf({ revision: 1, total: "8.70", received: "3.00", outstanding: "5.70" }),
      getTablesState: vi
        .fn()
        .mockResolvedValue([table("t4", "T4", party({ openingBillId: null }))]),
      getPartyBills: vi.fn().mockResolvedValue([]),
    });
    await flush(el);
    const staff = { personId: "p1", displayName: "Ana", permissions: ["payment.take"] };
    emit(lock(el), "logged-in", staff);
    await flush(el);
    await toFloor(el);
    openTestTable(el);
    await flush(el);
    expect(tableOrder(el)!.orderId).toBeUndefined();
    return el;
  }

  it("has no bill selected when another device frees the table", async () => {
    const el = await withoutBill();
    api.getTablesState!.mockResolvedValue([table("t4", "T4", null)]);
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => floor(el)?.checkVisibility()).toBe(true);
    expect(tableOrder(el)?.checkVisibility()).toBeFalsy();
  });

  it("opens the part-paid bill when the phone has no selected bill to resume", async () => {
    const el = await withoutBill();
    api.getTablesState!.mockResolvedValue([table("t4", "T4", party({ outstanding: "5.70" }))]);
    api.getPartyBills!.mockResolvedValue([
      partyBillOf("v1", "wo-4", 1, {
        reopenedFrom: "old",
        total: "8.70",
        outstanding: "5.70",
        hasPayments: true,
      }),
    ]);
    await toFloor(el);
    openTestTable(el);
    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-4");
    await flush(el);
    await showView(tableOrder(el)!, "order", { ifShown: true });
    const order = tableOrder(el)!.shadowRoot!;
    const amount = () => order.querySelector("[data-pay-sheet] .foot-amount")?.textContent;
    await expect.poll(amount).toContain("5.70");
  });

  async function sendAllFromT9(
    formFactor: FormFactor,
    width: number,
    height: number,
    sendAll: string,
    beforeSend: () => void = () => {},
    overrides: Record<string, unknown> = {},
  ) {
    await pageAt(width, height);
    server = draftServer(() => ({ tabId: "wo-9", revision: 4, groups: [] }));
    const { el } = await mountApp(overrides, formFactor);
    Object.assign(api, answeredPartyAllergy(el));
    await openTable(el, "t9");
    await tap(el, "Beer");
    await waitForSave();
    beforeSend();
    await showView(tableOrder(el)!, "order", { ifShown: true, scripted: true });
    const order = tableOrder(el)!;
    const store = order.draftStore!;
    pastEarlyPress();
    order.shadowRoot!.querySelector<HTMLElement>(sendAll)!.click();
    await vi.waitFor(() => expect(store.lineCount).toBe(0));
    await flush(el);
    return el;
  }
  const activeScreen = (el: TillApp) =>
    (shell(el) as HTMLElement & { activeScreen?: string }).activeScreen;

  it("stays on T9 after sending everything from Order, with an empty draft", async () => {
    try {
      const el = await sendAllFromT9(phone, 390, 844, '[data-draft-action="send-all"]');
      expect(api.submitDraft).toHaveBeenCalledTimes(1);
      expect(activeScreen(el)).toBe("order");
      expect(tableOrder(el)?.checkVisibility()).toBe(true);
      expect(shownView(tableOrder(el)!)).toBe("order");
      expect(tableOrder(el)?.activeTableId).toBe("t9");
      expect(draft(el).lines).toHaveLength(0);
    } finally {
      await resetPage();
    }
  });

  it("after sending everything, a phone's Still to pay at this table shows the bills' new figure", async () => {
    try {
      // Two other bills owe money, so Still to pay shows.
      const billsOwing = (second: string) => async (partyId: string) => [
        partyBillOf(partyId, "wo-9", 1),
        partyBillOf(partyId, "wo-10", 2, { outstanding: second }),
        partyBillOf(partyId, "wo-11", 3, { outstanding: "5.00" }),
      ];
      const el = await sendAllFromT9(
        phone,
        390,
        844,
        '[data-draft-action="send-all"]',
        () => {
          const sent = { ...table9.party!, revision: 12, outstanding: "84.20" };
          api.getTablesState!.mockResolvedValue([table4, table("t9", "T9", sent)]);
          api.getPartyBills!.mockImplementation(billsOwing("79.20"));
        },
        { getPartyBills: vi.fn(billsOwing("5.00")) },
      );
      const outstanding = () =>
        tableOrder(el)!.shadowRoot!.querySelector("[data-party-outstanding]")!.textContent!.trim();
      await vi.waitFor(() => expect(outstanding()).toBe("€84.20"));
    } finally {
      await resetPage();
    }
  });

  it("after sending everything, a phone whose floor read then fails stays on Order and says the amounts could not be read", async () => {
    try {
      const el = await sendAllFromT9(phone, 390, 844, '[data-draft-action="send-all"]', () => {
        api.getTablesState!.mockRejectedValue(new Error("offline after send"));
      });
      await flush(el, 10);
      expect(api.submitDraft).toHaveBeenCalledTimes(1);
      expect(activeScreen(el)).toBe("order");
      expect(appRefusal(el)?.textContent?.trim()).toBe(
        "The order was updated, but the table could not be read again.",
      );
    } finally {
      await resetPage();
    }
  });

  it("after sending everything, a phone whose floor read fails once the waiter has gone to the Floor says nothing there", async () => {
    try {
      let failRead: (error: Error) => void = () => {};
      const held = new Promise<TableState[]>((_resolve, reject) => {
        failRead = reject;
      });
      const el = await sendAllFromT9(phone, 390, 844, '[data-draft-action="send-all"]', () => {
        api.getTablesState!.mockReturnValue(held);
      });
      await toFloor(el);
      expect(activeScreen(el)).toBe("floor");
      failRead(new Error("offline after send"));
      await flush(el, 10);
      expect(activeScreen(el)).toBe("floor");
      expect(appRefusal(el)?.textContent?.trim() ?? "").toBe("");
    } finally {
      await resetPage();
    }
  });

  it("a narrow POS presentation stays on its table when shown side by side", async () => {
    try {
      const el = await sendAllFromT9(phone, 1024, 768, '[data-draft-action="send-all"]');
      expect(api.submitDraft).toHaveBeenCalledTimes(1);
      expect(activeScreen(el)).toBe("order");
      expect(tableOrder(el)?.checkVisibility()).toBe(true);
    } finally {
      await resetPage();
    }
  });

  it("shows my new order immediately and another person's only after a minute", async () => {
    const other = table4With("p2");
    const mine = structuredClone(table9WithAnas);
    const saved = Date.now();
    for (const row of [other, mine])
      row.party!.unsentDrafts[0]!.savedAt = new Date(saved).toISOString();
    const { el } = await mountApp({ getTablesState: vi.fn().mockResolvedValue([other, mine]) });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    const screen = floor(el)!;
    screen.now = saved + 59_000;
    await screen.updateComplete;
    await expect.element(unsentRow("T9")).toBeVisible();
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
    screen.now = saved + 61_000;
    await expect.element(unsentRow("T4")).toBeVisible();
  });

  it("marks another person’s unsent order without treating it as mine", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4With("p2"), table9]),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    await expect.element(unsentRow("T4")).toBeVisible();
    expect(floor(el)!.hasFloorDraft!(floor(el)!.tables[0]!.party!)).toBe(false);
  });

  it("marks the open table as unsent from the first dish added until it is removed", async () => {
    const { el } = await mountApp();
    await openTable(el);
    expect(draft(el).lines).toHaveLength(0);
    await tap(el, "Beer");
    await toFloor(el);
    await expect.element(unsentRow("T4")).toBeVisible();
    await unsentRow("T4").click();
    await flush(el);
    draft(el).removeLine(0);
    await flush(el);
    expect(draft(el).lines).toHaveLength(0);
    await toFloor(el);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
  });

  it("reopens the same draft when the floor has not caught up with seating T4", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table("t4", "T4", null)]),
      seatTable: vi.fn().mockResolvedValue({ tabId: "wo-4", partyId: "v1", revision: 1 }),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: false, guestCount: 2 });
    await flush(el, 6);
    await tap(el, "Beer");
    const store = draft(el);
    await toFloor(el);
    await unsentRow("T4").click({ timeout: 1500 });
    await flush(el);
    expect(draft(el)).toBe(store);
    expect(api.seatTable).toHaveBeenCalledOnce();
  });

  it("tapping T4 on the floor returns to the same draft without a re-read", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const store = draft(el);
    await toFloor(el);

    const shown = floor(el)!.tables;
    el.requestUpdate();
    await el.updateComplete;
    expect(floor(el)!.tables).toBe(shown);
    const reads = api.getTablesState!.mock.calls.length;
    await unsentRow("T4").click({ timeout: 1500 });
    await flush(el);
    expect(tableOrder(el)?.checkVisibility()).toBe(true);
    expect(draft(el)).toBe(store);
    expect(api.getTablesState).toHaveBeenCalledTimes(reads);
  });

  it("shows no Not sent row when the order has nothing of this person’s unsent", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await toFloor(el);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
  });

  it("opens another table as a Floor tap does, closing an open overlay", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table9WithAnas]),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    emit(shell(el), "find-bill");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-find-bill-screen")?.checkVisibility()).toBe(true);
    const offerReads = api.listZoneOffers!.mock.calls.length;

    const controls = shell(el).shadowRoot!.querySelector("[data-drill-controls]")!;
    expect(controls.querySelector("[data-bar-table]")).toBeNull();
    expect(controls.querySelector(".floor-bar > wt-row-actions")).toBeVisible();
    expect(
      [...controls.querySelectorAll(".floor-bar > button")].map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual(["Tables", "Menu", "Bills"]);
    emit(shell(el), "open-table", { tableId: "t9", seated: true, draft: true });
    await flush(el, 6);
    expect(el.shadowRoot!.querySelector("till-find-bill-screen")?.checkVisibility() ?? false).toBe(
      false,
    );
    expect(tableOrder(el)?.party?.id).toBe("v9");
    expect(api.listZoneOffers!.mock.calls.length).toBeGreaterThan(offerReads);
    expect(tableOrder(el)?.activeTableId).toBe("t9");
    const order = tableOrder(el)!;
    await showView(order, "order", { ifShown: true });
    expect(orderBackButton(order).textContent!.trim()).toBe("Tables");
    await userEvent.click(orderBackButton(order));
    await expect.poll(() => floor(el)?.checkVisibility() ?? false).toBe(true);
    expect(location.pathname).not.toContain("/view/find-bill");
    expect(tableOrder(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-find-bill-screen")?.checkVisibility() ?? false).toBe(
      false,
    );
  });

  it("after Tables leaves a bill opened over Find a bill, each floor bill's Tables goes back to that floor, and Back reaches Find a bill", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table9WithAnas]),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    emit(shell(el), "find-bill");
    await flush(el);
    const findBillPath = location.pathname;
    expect(findBillPath).toContain("/view/find-bill");
    const controls = shell(el).shadowRoot!.querySelector("[data-drill-controls]")!;
    expect(controls.querySelector("[data-bar-table]")).toBeNull();
    expect(controls.querySelector(".floor-bar > wt-row-actions")).toBeVisible();
    expect(
      [...controls.querySelectorAll(".floor-bar > button")].map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual(["Tables", "Menu", "Bills"]);
    emit(shell(el), "open-table", { tableId: "t9", seated: true, draft: true });
    await flush(el, 6);
    await showView(tableOrder(el)!, "order", { ifShown: true });
    await userEvent.click(orderBackButton(tableOrder(el)!));
    await expect.poll(() => floor(el)?.checkVisibility() ?? false).toBe(true);
    const floorPath = location.pathname;

    const pushes = vi.spyOn(history, "pushState");
    const goes = vi.spyOn(history, "go");
    const trips: { pushed: number; went: unknown[][] }[] = [];
    try {
      for (let trip = 0; trip < 3; trip++) {
        pushes.mockClear();
        goes.mockClear();
        emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
        await expect.poll(() => tableOrder(el)?.party?.id).toBe("v1");
        await flush(el);
        await showView(tableOrder(el)!, "order", { ifShown: true });
        await userEvent.click(orderBackButton(tableOrder(el)!));
        await expect.poll(() => floor(el)?.checkVisibility() ?? false).toBe(true);
        await expect.poll(() => location.pathname).toBe(floorPath);
        expect(floor(el)!.allZones).toBe(true);
        trips.push({ pushed: pushes.mock.calls.length, went: [...goes.mock.calls] });
      }
    } finally {
      pushes.mockRestore();
      goes.mockRestore();
    }
    const pushed = trips[0]!.pushed;
    expect(pushed).toBeGreaterThan(0);
    expect(trips).toEqual(Array.from({ length: 3 }, () => ({ pushed, went: [[-pushed]] })));

    history.back();
    await expect.poll(() => location.pathname).toBe(findBillPath);
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-find-bill-screen")?.checkVisibility() ?? false)
      .toBe(true);
    expect(tableOrder(el)).toBeNull();
  });

  it("locks edits when another device takes the open bill", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await waitForSave();
    const anas = structuredClone(server.drafts[0]!);
    server.personId = "p2";
    server.personName = "Sam";
    server.takeOver("v1", anas.id, anas.revision);
    server.personId = "p1";
    server.personName = "Ana";

    await tap(el, "Flan");
    await waitForSave();
    await flush(el);
    expect(draft(el).editsLocked).toBe(true);
    await toFloor(el);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
  });

  async function failedSave() {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");
    await waitForSave();
    await flush(el);
    expect(api.saveDraft).toHaveBeenCalled();
    expect(draft(el).editsLocked).toBe(true);
    expect(draft(el).lines).toHaveLength(0);
    expect(tableOrder(el)!.retainedDraft?.lines).toHaveLength(1);
    return el;
  }

  it("keeps the unsaved dish until discarded, then leaves on the next floor answer", async () => {
    const el = await failedSave();
    api.getTablesState!.mockResolvedValue([table("t4", "T4", null)]);
    api.getPartyBills!.mockResolvedValue([partyBillOf("v1", "wo-4", 1, { status: "settled" })]);
    window.dispatchEvent(new Event("focus"));
    await flush(el, 10);
    const candidate = tableOrder(el)!.retainedDraft!;
    expect(candidate.lines).toHaveLength(1);
    expect(tableOrder(el)?.checkVisibility()).toBe(true);
    emit(tableOrder(el)!, "resolve-draft-candidate", { candidate, apply: false });
    await flush(el, 6);
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => tableOrder(el)?.checkVisibility()).toBeFalsy();
  });

  it("shows T4 as Not sent on Floor after a failed save", async () => {
    const el = await failedSave();
    await toFloor(el);
    await flush(el);
    await expect.element(unsentRow("T4")).toBeVisible();
  });

  it("selects the table being opened while it loads", async () => {
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([table4With("p1"), table("t9", "T9", table9WithAnas.party, "z2")]),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1", "z2"])),
      listZoneOffers: vi.fn(async (zoneId: string) =>
        zoneId === "z2"
          ? new Promise(() => {})
          : { ...menu("v1"), context: { ...menu("v1").context, zoneId } },
      ),
    });
    await openTable(el);
    await tap(el, "Beer");

    await openRoomDraft(el, "z2", "T9");
    await flush(el);
    expect(api.listZoneOffers).toHaveBeenLastCalledWith("z2", { signal: expect.any(AbortSignal) });
    expect(tableOrder(el)?.openingTable?.id).toBe("t9");

    await openRoomDraft(el, "z1", "T4");
    await flush(el, 6);
    expect(tableOrder(el)?.party?.id).toBe("v1");
    expect(tableOrder(el)?.activeTableId).toBe("t4");
  });

  it("returns to Floor after T9 fails to open and can still reopen T4 without a menu read", async () => {
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([table4With("p1"), table("t9", "T9", table9WithAnas.party, "z2")]),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1", "z2"])),
      listZoneOffers: vi.fn(async (zoneId: string) => {
        if (zoneId === "z2") throw new TypeError("Failed to fetch");
        return { ...menu("v1"), context: { ...menu("v1").context, zoneId } };
      }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await openRoomDraft(el, "z2", "T9");
    await flush(el, 6);
    expect(api.listZoneOffers).toHaveBeenLastCalledWith("z2", { signal: expect.any(AbortSignal) });
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();

    const offerReads = api.listZoneOffers!.mock.calls.length;
    await openRoomDraft(el, "z1", "T4");
    await flush(el, 6);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(offerReads);
  });

  it("loads the saved dishes after tapping T9’s Not sent row", async () => {
    const { el } = await mountApp();
    await openTable(el, "t9");
    await tap(el, "Beer");
    await waitForSave();
    api.getTablesState!.mockResolvedValue([table4, table9WithAnas]);
    await toFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    await toFloor(el);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const read = api.listDrafts!.getMockImplementation() as (...args: unknown[]) => unknown;
    api.listDrafts!.mockImplementation(async (partyId: string, ...rest: unknown[]) => {
      if (partyId === "v9") await gate;
      return read(partyId, ...rest);
    });
    await unsentRow("T9").click();
    await flush(el, 8);
    expect(api.listDrafts).toHaveBeenCalledWith("v9", expect.anything());
    release();
    await flush(el, 6);
    expect(draft(el).lines).toHaveLength(1);
  });

  it.each([
    ["unsaved", vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))],
    ["saved", undefined],
  ])(
    "shows T4 as Not sent for the same person after signing in again (%s draft)",
    async (_, saveDraft) => {
      const { el } = await mountApp(saveDraft === undefined ? {} : { saveDraft });
      await openTable(el);
      await tap(el, "Beer");
      await waitForSave();
      await flush(el);
      await toFloor(el);
      await expect.element(unsentRow("T4")).toBeVisible();
      emit(shell(el), "logout");
      await flush(el);
      await signIn(el);
      await toFloor(el);
      await expect.element(unsentRow("T4")).toBeVisible();
    },
  );

  it("refreshes Not sent for the next person", async () => {
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"])),
      getTablesState: vi.fn().mockResolvedValue([table4With("p1"), { ...table9, zoneId: "z2" }]),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    await expect.element(unsentRow("T4")).toBeVisible();
    expect(floor(el)!.hasFloorDraft!(floor(el)!.tables[0]!.party!)).toBe(true);
    emit(shell(el), "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    await toFloor(el);
    await expect.element(unsentRow("T4")).toBeVisible();
    expect(floor(el)!.hasFloorDraft!(floor(el)!.tables[0]!.party!)).toBe(false);
  });

  it("keeps hidden tables out of both the floor and its shortcuts", async () => {
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z2"])),
      getTablesState: vi.fn().mockResolvedValue([table4With("p1"), table("t5", "T5", null, "z2")]),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    await page.getByRole("button", { name: /1 table free/ }).click({ timeout: 1500 });
    expect(floor(el)!.shadowRoot!.querySelector('[data-table="t5"]')).not.toBeNull();
    expect(floor(el)!.shadowRoot!.querySelector('[data-table="t4"]')).toBeNull();
    expect(shell(el).shadowRoot!.querySelector("[data-bar-table]")).toBeNull();
  });

  it("shows a stale floor when a later read fails", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table("t5", "T5", null), table9WithAnas]),
      seatTable: vi.fn().mockResolvedValue({ tabId: "wo-5", partyId: "v5", revision: 1 }),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    api.getTablesState!.mockRejectedValue(new TypeError("Failed to fetch"));

    emit(floor(el)!, "open-table", { tableId: "t5", seated: false, guestCount: 2 });
    await flush(el, 6);
    expect(api.seatTable).toHaveBeenCalledOnce();
    expect(api.getTablesState!.mock.settledResults.at(-1)?.type).toBe("rejected");
    await toFloor(el);
    expect(floor(el)?.offlineAt).toBeDefined();
  });

  it("names a party another device moved by its new table, and its Not sent row opens that table", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const moved = party({
      tableIds: ["t9"],
      displayName: "T9",
      unsentDrafts: [unsent("wo-4", "p1")],
    });
    api.getTablesState!.mockResolvedValue([table("t4", "T4", null), table("t9", "T9", moved)]);
    await toFloor(el);

    await unsentRow("T9").click();
    await flush(el, 6);
    expect(tableOrder(el)?.activeTableId).toBe("t9");
    expect(tableOrder(el)?.party?.id).toBe("v1");
    expect(draft(el).lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it("shows Not sent at T4 for a party seated at T4 since the held one left it", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const since = party({
      id: "v-new",
      openingBillId: "wo-new",
      unsentDrafts: [unsent("wo-new", "p1")],
    });
    api.getTablesState!.mockResolvedValue([table("t4", "T4", since)]);
    await toFloor(el);
    expect(floor(el)?.tables[0]?.party?.id).toBe("v-new");
    await expect.element(unsentRow("T4")).toBeVisible();
  });

  it("opens the party seated at T4 since the held one left it from its Not sent row", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const since = party({
      id: "v-new",
      openingBillId: "wo-new",
      unsentDrafts: [unsent("wo-new", "p1")],
    });
    api.getTablesState!.mockResolvedValue([table("t4", "T4", since)]);
    await toFloor(el);

    await unsentRow("T4").click();
    await flush(el, 6);
    expect(tableOrder(el)?.activeTableId).toBe("t4");
    expect(tableOrder(el)?.party?.id).toBe("v-new");
  });

  it("gives a party seated at T4 since no ✎ for the dishes Ana added to the party that left", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const since = party({ id: "v-new", openingBillId: "wo-new", unsentDrafts: [] });
    api.getTablesState!.mockResolvedValue([table("t4", "T4", since)]);
    await toFloor(el);
    expect(floor(el)?.tables[0]?.party?.id).toBe("v-new");
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
  });

  it("opens the Floor screen when Floor is tapped on an Order screen with no bill", async () => {
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([
          table4With("p1"),
          table9,
          table(
            "t-free",
            "Free",
            party({ id: "v-free", openingBillId: null, tableIds: ["t-free"] }),
          ),
        ]),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    openTestTable(el, "t-free");
    await flush(el);
    expect(tableOrder(el)?.orderId).toBeUndefined();
    expect(floor(el)).toBeNull();
    const bar = shell(el).shadowRoot!.querySelector("[data-floor-bar]")!;
    await page.elementLocator(bar).getByRole("button", { name: "Tables", exact: true }).click();
    await flush(el);
    expect(floor(el)).not.toBeNull();
    expect(tableOrder(el)).toBeNull();
    await userEvent.click(
      floor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-floor-overview-zone="z1"]')!,
    );
    await flush(el);
    expect(location.pathname).toBe("/app/tabs/floor/zone/z1");
    await expect.element(unsentRow("T4")).toBeVisible();
  });
});

describe("till-app: the bill a table opens", () => {
  /** T4's party with Bill 1 (`wo-4`, the floor's opening bill) and Bill 2 (`wo-5`). */
  const twoBills = {
    getPartyBills: floorPartyBills(undefined, (id) => (id === "v1" ? ["wo-5"] : [])),
  };
  const t4Unsent = (...drafts: UnsentDraft[]) =>
    table("t4", "T4", party({ billCount: 2, unsentDrafts: drafts }));
  const savedAt = (draft: UnsentDraft, at: string, billNumber = 1): UnsentDraft => ({
    ...draft,
    savedAt: at,
    billNumber,
  });

  it.each(["list", "map", "tray"])("opens the saved bill from the %s", async (view) => {
    await pageAt(390, 844);
    server.bills.add("wo-5");
    const t4 = t4Unsent(savedAt(unsent("wo-5", "p1"), "2026-10-26T12:05:00.000Z", 2));
    const today = {
      placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
    } as const;
    const bill = {
      ...billRow({
        workingOrderId: "wo-5",
        tables: ["T4"],
        label: null,
        partyId: "v1",
        zoneId: "z1",
      }),
      unsent: true,
    };
    const { el } = await mountApp({
      ...twoBills,
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listTransactions: vi.fn().mockResolvedValue(openPage([bill])),
      getFindBill: vi.fn().mockResolvedValue(bill),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: `floor-${view}`, formFactor: "pos" }),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1", "z2"])),
      getTablesState: vi.fn().mockResolvedValue([
        { ...t4, today: view === "tray" ? { ...today, placement: null } : today },
        { ...table9WithAnas, zoneId: view === "tray" ? "z1" : "z2", today },
      ]),
    });
    await signIn(el);
    await toFloor(el);

    if (view === "list") {
      await navigate(el, "Bills");
      await page.getByRole("button", { name: /T4 .*Not sent/ }).click({ timeout: 1_000 });
    } else if (view === "tray") {
      await chooseRoom(el, "z1");
      floor(el)!.shadowRoot!.querySelector<HTMLButtonElement>('[data-tray-table="t4"]')!.click();
    } else {
      await chooseRoom(el, "z1");
      const tableOnMap = () =>
        floor(el)
          ?.shadowRoot?.querySelector("wt-floor-map")
          ?.shadowRoot?.querySelector<HTMLElement>('[data-table-id="t4"]');
      await vi.waitFor(() => expect(tableOnMap()).toBeInstanceOf(HTMLElement));
      await userEvent.click(tableOnMap()!);
    }
    await vi.waitFor(() => expect(tableOrder(el)?.orderId).toBe("wo-5"));
    await toFloor(el);
    expect(shell(el).shadowRoot!.querySelector("[data-bar-table]")).toBeNull();
  });

  it.each(["clearing", "moving"])("still opens a draft on a table awaiting %s", async (job) => {
    server.bills.add("wo-5");
    const t4 = t4Unsent(savedAt(unsent("wo-5", "p1"), "2026-10-26T12:05:00.000Z", 2));
    if (job === "clearing") t4.condition = "needs_clearing";
    else
      t4.today = {
        placement: null,
        seats: 4,
        fixed: false,
        takenOff: false,
        joinId: null,
        joinSeats: null,
        zoneRevision: 0,
        needsMoving: true,
      };
    const { el } = await mountApp({ ...twoBills, getTablesState: vi.fn().mockResolvedValue([t4]) });
    await signIn(el);
    await toFloor(el);
    await page
      .elementLocator(floor(el)!)
      .getByRole("button", { name: /^T4\b/ })
      .click({ timeout: 1500 });
    await vi.waitFor(() => expect(tableOrder(el)?.orderId).toBe("wo-5"));
  });

  it("opens T4 from another table on the bill this person saved last, not the floor's opening bill", async () => {
    server.bills.add("wo-5");
    const t4 = t4Unsent(
      savedAt(unsent("wo-4", "p1"), "2026-10-26T12:00:00.000Z"),
      savedAt(unsent("wo-5", "p1"), "2026-10-26T12:05:00.000Z", 2),
    );
    const { el } = await mountApp({
      ...twoBills,
      getTablesState: vi.fn().mockResolvedValue([t4, table9WithAnas]),
    });
    await openTable(el, "t9");
    expect(tableOrder(el)?.orderId).toBe("wo-9");

    await toFloor(el);
    await unsentRow("T4").click({ timeout: 1500 });
    await flush(el, 6);
    expect(tableOrder(el)?.activeTableId).toBe("t4");
    expect(tableOrder(el)?.party?.id).toBe("v1");
    expect(tableOrder(el)?.orderId).toBe("wo-5");
  });

  it("goes back to the held table from the wide floor list and switches to the other bill holding this person's unsent dishes", async () => {
    await pageAt(900, 844);
    server.bills.add("wo-5");
    const t4 = t4Unsent(savedAt(unsent("wo-5", "p1"), "2026-10-26T12:05:00.000Z", 2));
    const { el } = await mountApp({
      ...twoBills,
      getTablesState: vi.fn().mockResolvedValue([t4]),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
    });
    await openTable(el);
    expect(tableOrder(el)?.orderId).toBe("wo-4");
    await toFloor(el);

    await unsentRow("T4").click({ timeout: 1500 });
    await flush(el, 6);
    expect(tableOrder(el)?.orderId).toBe("wo-5");
  });

  it("goes back to the held bill, with no switch, while it holds this person's unsent dishes", async () => {
    server.bills.add("wo-5");
    const t4 = t4Unsent(savedAt(unsent("wo-5", "p1"), "2026-10-26T12:05:00.000Z", 2));
    const { el } = await mountApp({ ...twoBills, getTablesState: vi.fn().mockResolvedValue([t4]) });
    await openTable(el);
    await tap(el, "Beer");
    const store = draft(el);
    await toFloor(el);

    await unsentRow("T4").click({ timeout: 1500 });
    await flush(el, 6);
    expect(tableOrder(el)?.orderId).toBe("wo-4");
    expect(draft(el)).toBe(store);
    expect(draft(el).lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });
});

describe("till-app: a till's bar", () => {
  it("has no table buttons", async () => {
    const { el } = await mountApp(
      { getTablesState: vi.fn().mockResolvedValue([table4With("p1"), table9WithAnas]) },
      "till",
    );
    await openTable(el);
    await tap(el, "Beer");
    expect(shell(el).shadowRoot!.querySelectorAll("[data-bar-table]")).toHaveLength(0);
  });
});

type SaveAnswer = "saved" | "failed" | { code: string; ownerName?: string };

/** Holds the next draft save until the returned function answers it as saved, failed or refused. */
function holdNextSave(): (answer?: SaveAnswer) => void {
  let release!: (answer: SaveAnswer) => void;
  const held = new Promise<SaveAnswer>((resolve) => (release = resolve));
  server.saveDraft.mockImplementationOnce(async (partyId, save) => {
    const sentBy = server.personId;
    const answer = await held;
    if (answer === "failed") throw new TypeError("Failed to fetch");
    if (answer !== "saved") throw answer;
    const now = server.personId;
    server.personId = sentBy;
    const saved = server.save(partyId, save);
    server.personId = now;
    return server.snapshot(saved);
  });
  return (answer = "saved") => release(answer);
}

/** Holds floor reads until the returned function lets them answer `tables`. */
function holdNextTablesRead(tables: TableState[], count = 1): () => void {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const read = async () => {
    await held;
    return tables;
  };
  for (let i = 0; i < count; i += 1) api.getTablesState!.mockImplementationOnce(read);
  return release;
}

describe("till-app: Not sent after leaving a table", () => {
  /** Ana at T4 with Beer added, T9 with a saved draft, and T4's save held open. */
  async function leaveT4ForT9(formFactor: FormFactor = phone, overrides = {}) {
    const { el } = await mountApp(
      { getTablesState: vi.fn().mockResolvedValue([table4, table9WithAnas]), ...overrides },
      formFactor,
    );
    await openTable(el);
    const answer = holdNextSave();
    await tap(el, "Beer");
    return { el, answer };
  }

  it("reads Bills after the dish just added to the table has been saved", async () => {
    const listTransactions = vi.fn().mockResolvedValue(openPage([]));
    const { el, answer } = await leaveT4ForT9(phone, {
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listTransactions,
    });
    try {
      await navigate(el, "Bills");
      await vi.waitFor(() => expect(api.saveDraft).toHaveBeenCalledOnce());
      expect(listTransactions).not.toHaveBeenCalled();
    } finally {
      answer();
    }
    await vi.waitFor(() => expect(listTransactions).toHaveBeenCalled());
  });

  it("still opens Bills after a failed save and retains the unsent dish", async () => {
    const listTransactions = vi.fn().mockResolvedValue(openPage([]));
    const { el, answer } = await leaveT4ForT9(phone, {
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listTransactions,
    });
    await navigate(el, "Bills");
    answer("failed");
    await vi.waitFor(() => expect(listTransactions).toHaveBeenCalled());
    await toFloor(el);
    await expect.element(unsentRow("T4")).toBeVisible();
  });

  async function openT9(el: TillApp): Promise<void> {
    await toFloor(el);
    await unsentRow("T9").click({ timeout: 1500 });
    await flush(el, 1);
  }

  it("keeps T4 marked unsent while its save is out after T9 opens", async () => {
    const { el, answer } = await leaveT4ForT9();
    await openT9(el);
    await flush(el, 6);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(tableOrder(el)?.party?.id).toBe("v9");
    expect(tableOrder(el)?.activeTableId).toBe("t9");
    await toFloor(el);
    await expect.element(unsentRow("T4")).toBeVisible();
    answer();
    await flush(el, 6);
  });

  it("shows T4 as Not sent after the save answers, until a floor read started later says so", async () => {
    const { el, answer } = await leaveT4ForT9();
    await openT9(el);
    await flush(el, 6);
    const reads = api.getTablesState!.mock.calls.length;
    const saved = [table4With("p1"), table9WithAnas];
    api.getTablesState!.mockResolvedValue(saved);
    const answerRead = holdNextTablesRead(saved, 2);
    answer();
    await flush(el, 6);
    expect(api.getTablesState!.mock.calls.length).toBeGreaterThan(reads);
    await toFloor(el);
    answerRead();
    await flush(el, 6);
    expect(unsentRow("T4").query()).not.toBeNull();

    api.getTablesState!.mockResolvedValue([table4, table9WithAnas]);
    emit(floor(el)!, "floor-refresh", { poll: true });
    await flush(el, 6);
    expect(unsentRow("T4").query()).toBeNull();
  });

  it("drops T4's Not sent row at once when its last dish was removed before leaving, and the later read keeps it gone", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table9WithAnas]),
    });
    await openTable(el);
    await tap(el, "Beer");
    await waitForSave();
    api.getTablesState!.mockResolvedValue([table4With("p1"), table9WithAnas]);
    await toFloor(el);
    await unsentRow("T4").click();
    await flush(el);

    const answer = holdNextSave();
    draft(el).removeLine(0);
    await flush(el, 1);
    await openT9(el);
    await toFloor(el);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
    api.getTablesState!.mockResolvedValue([table4, table9WithAnas]);
    const reads = api.getTablesState!.mock.calls.length;
    answer();
    await flush(el, 6);
    expect(api.getTablesState!.mock.calls.length).toBeGreaterThan(reads);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
  });

  it("shows T4 as Not sent while T4's save has failed", async () => {
    const { el, answer } = await leaveT4ForT9();
    await openT9(el);
    await flush(el, 6);
    answer("failed");
    await flush(el, 6);

    await toFloor(el);
    await unsentRow("T4").click({ timeout: 1500 });
    await flush(el, 6);
    expect(tableOrder(el)?.party?.id).toBe("v1");
    expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it("a till starts no extra floor read when a draft is released", async () => {
    const { el, answer } = await leaveT4ForT9("till");
    // A till's Floor waits for the save before it reads, so T9 is opened from T4's screen.
    emit(tableOrder(el)!, "open-table", { tableId: "t9", seated: true });
    await flush(el, 6);
    expect(tableOrder(el)?.party?.id).toBe("v9");
    const reads = api.getTablesState!.mock.calls.length;
    answer();
    await flush(el, 6);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.getTablesState).toHaveBeenCalledTimes(reads);
  });

  it("drops T4's Not sent row and re-reads the floor when T4's save is refused", async () => {
    const { el, answer } = await leaveT4ForT9();
    await openT9(el);
    await flush(el, 6);
    const reads = api.getTablesState!.mock.calls.length;
    const answerRead = holdNextTablesRead([table4With("p2"), table9WithAnas], 2);
    // The recovery read sees the takeover that caused the refusal.
    const [partyId, save] = server.saveDraft.mock.calls.at(-1)!;
    server.personId = "p2";
    server.personName = "Sam";
    server.save(partyId, save);
    server.personId = "p1";
    server.personName = "Ana";
    answer({ code: "draft.taken_over", ownerName: "Sam" });
    await flush(el, 6);
    expect(api.getTablesState!.mock.calls.length).toBeGreaterThan(reads);
    await toFloor(el);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
    answerRead();
    await flush(el, 6);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
  });

  it.each<[string, SaveAnswer]>([
    ["saved", "saved"],
    ["refused", { code: "draft.taken_over", ownerName: "Sam" }],
  ])(
    "starts no floor read when the person signs out before the save answers (%s)",
    async (_, saved) => {
      const { el, answer } = await leaveT4ForT9();
      await openT9(el);
      await flush(el, 6);
      emit(shell(el), "logout");
      await flush(el);
      expect(lock(el)).not.toBeNull();
      const reads = api.getTablesState!.mock.calls.length;
      answer(saved);
      await flush(el, 6);
      expect(api.getTablesState).toHaveBeenCalledTimes(reads);

      await signIn(el);
      await toFloor(el);
      await expect.element(unsentRow("T4")).not.toBeInTheDocument();
    },
  );

  it("shows T4 as Not sent when T4's save had already failed before leaving", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table9WithAnas]),
      saveDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");
    await waitForSave();
    await flush(el);
    expect(draft(el).lines).toHaveLength(0);
    expect(tableOrder(el)!.retainedDraft?.lines).toHaveLength(1);
    await openT9(el);
    await flush(el, 6);
    await toFloor(el);
    await expect.element(unsentRow("T4")).toBeVisible();
  });

  /** T4 left for T9 with Beer unsaved: T4's save fails. */
  async function failT4Save(el: TillApp, answer: (answer?: SaveAnswer) => void): Promise<void> {
    await openT9(el);
    await flush(el, 6);
    answer("failed");
    await flush(el, 6);
  }

  it("keeps the Not sent mark for dishes held locally offline", async () => {
    const { el, answer } = await leaveT4ForT9();
    await failT4Save(el, answer);
    await toFloor(el);
    await expect.element(unsentRow("T4")).toBeVisible();
    api.getTablesState!.mockRejectedValue(new TypeError("Failed to fetch"));
    emit(floor(el)!, "floor-refresh", { poll: true });
    await vi.waitFor(() => expect(floor(el)?.offlineAt).toBeDefined());
    await expect.element(unsentRow("T4")).toBeVisible();
  });

  it("drops T4's Not sent row once T4 is reopened, its kept copy discarded and T4 left again", async () => {
    const { el, answer } = await leaveT4ForT9();
    await failT4Save(el, answer);
    await toFloor(el);
    await unsentRow("T4").click({ timeout: 1500 });
    await flush(el, 6);
    const candidate = tableOrder(el)!.retainedDraft!;
    expect(candidate.lines).toHaveLength(1);
    emit(tableOrder(el)!, "resolve-draft-candidate", { candidate, apply: false });
    await flush(el, 6);
    expect(tableOrder(el)!.retainedDraft ?? null).toBeNull();

    const reads = api.getTablesState!.mock.calls.length;
    emit(tableOrder(el)!, "open-table", { tableId: "t9", seated: true });
    await flush(el, 6);
    expect(tableOrder(el)?.party?.id).toBe("v9");
    expect(api.getTablesState!.mock.calls.length).toBeGreaterThan(reads);
    await toFloor(el);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
  });

  it("shows the next person no Not sent row for the last person's kept table after a restart with no sign-out", async () => {
    const { el, answer } = await leaveT4ForT9();
    await failT4Save(el, answer);
    emit(shell(el), "device-unauthorized");
    await flush(el, 6);
    expect(lock(el)).not.toBeNull();
    await signIn(el, "p2", "Sam");
    await toFloor(el);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
  });

  it("drops the Not sent row when the server changes", async () => {
    const data = new Map<string, string>();
    const router = new ServerRouter({
      origin: "https://box.deli.test",
      fetchImpl: vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }) as unknown as typeof fetch,
      storage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) },
    });
    api = stubApi({ getTablesState: vi.fn().mockResolvedValue([table4, table9WithAnas]) });
    const { el } = await mountWidget<TillApp>("till-app", {
      api: api as unknown as TillApi,
      smallScreen: true,
      router,
    });
    await openTable(el);
    const answer = holdNextSave();
    await tap(el, "Beer");
    await failT4Save(el, answer);
    router.dispatchEvent(
      new CustomEvent("server-changed", {
        detail: { from: "https://box.deli.test", to: "https://cloud.deli.test" },
      }),
    );
    await flush(el, 6);
    await signIn(el);
    await toFloor(el);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
  });

  it("lets only a floor read started after the save answered drop the Not sent row", async () => {
    const { el, answer } = await leaveT4ForT9();
    await openT9(el);
    await flush(el, 6);
    const answerBefore = holdNextTablesRead([table4, table9WithAnas]);
    const answerAfter = holdNextTablesRead([table4, table9WithAnas], 2);
    const reads = api.getTablesState!.mock.calls.length;
    await toFloor(el);
    expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
    answer();
    await flush(el, 6);
    expect(api.getTablesState!.mock.calls.length).toBeGreaterThan(reads + 1);

    answerBefore();
    await flush(el, 6);
    await expect.element(unsentRow("T4")).toBeVisible();
    answerAfter();
    await flush(el, 6);
    await expect.element(unsentRow("T4")).not.toBeInTheDocument();
  });

  it("shows the floor offline when the read after saving fails", async () => {
    const { el, answer } = await leaveT4ForT9(phone, {
      getTablesState: vi.fn().mockResolvedValue([table4, table("t5", "T5", null), table9WithAnas]),
      seatTable: vi.fn().mockResolvedValue({ tabId: "wo-5", partyId: "v5", revision: 1 }),
    });
    await openT9(el);
    await flush(el, 6);
    api.getTablesState!.mockRejectedValue(new TypeError("Failed to fetch"));
    answer();
    await flush(el, 6);

    await toFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t5", seated: false, guestCount: 2 });
    await flush(el, 6);
    expect(api.seatTable).toHaveBeenCalledOnce();
    expect(api.getTablesState!.mock.settledResults.at(-1)?.type).toBe("rejected");
    await toFloor(el);
    expect(floor(el)?.offlineAt).toBeDefined();
  });

  it("opens T4's saved dishes after retrying a refused floor read", async () => {
    const { el, answer } = await leaveT4ForT9(phone, {
      getTablesState: vi.fn().mockResolvedValue([table4, table("t5", "T5", null), table9WithAnas]),
      seatTable: vi.fn().mockResolvedValue({ tabId: "wo-5", partyId: "v5", revision: 1 }),
    });
    await openT9(el);
    await flush(el, 6);
    api.getTablesState!.mockRejectedValue({ code: "server.internal", status: 500 });
    answer();
    await flush(el, 6);
    await toFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t5", seated: false, guestCount: 2 });
    await flush(el, 6);
    expect(api.getTablesState!.mock.settledResults.at(-1)?.type).toBe("rejected");
    await toFloor(el);
    const retry = page.getByRole("button", { name: "Try again" });
    await expect.element(retry).toBeVisible();
    api.getTablesState!.mockResolvedValue([table4With("p1"), table9WithAnas]);
    await retry.click();
    await unsentRow("T4").click({ timeout: 1500 });
    await flush(el, 6);
    expect(tableOrder(el)?.party?.id).toBe("v1");
    expect(draft(el).lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });
});
