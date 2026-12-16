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
        { code: "es-ES", label: "Español" },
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
      { id: "z1", name: "Comedor", displayOrder: 0, active: true, serviceMode: "table_tab" },
      { id: "z2", name: "Terraza", displayOrder: 1, active: true, serviceMode: "table_tab" },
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

/** Table shortcuts use brackets for the table on screen and ✎ for unsent dishes. */
function bar(el: TillApp): string[] {
  return [...shell(el).shadowRoot!.querySelectorAll<HTMLElement>("[data-bar-table]")].map((tab) => {
    const icon = tab.querySelector('wt-icon[name="floor-unsent"]') === null ? "" : "✎ ";
    const label = `${icon}${tab.textContent!.trim()}`;
    return tab.getAttribute("aria-current") === "true" ? `[${label}]` : label;
  });
}

const shortcuts = (el: TillApp) =>
  shell(el).barTables.map(({ name, unsent, current }) => {
    const label = unsent ? `✎ ${name}` : name;
    return current ? `[${label}]` : label;
  });

const selected = (el: TillApp) =>
  shell(el)
    .barTables.filter((table) => table.current)
    .map((table) => table.name);

function barButton(el: TillApp, tableId: string): HTMLElement {
  return shell(el).shadowRoot!.querySelector<HTMLElement>(`[data-bar-table="${tableId}"]`)!;
}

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
  if (tableOrder(el) !== null) await toFloor(el);
  shell(el).shadowRoot!.querySelector<HTMLElement>(`[data-floor-zone="${zoneId}"]`)!.click();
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

beforeEach(() => {
  setLocale("en");
  server = draftServer();
});
afterEach(async () => {
  await cleanupWidgets();
  await resetPage();
  history.replaceState(null, "", "/");
});

describe("till-app: a handheld's bar buttons for this person's tables", () => {
  it("shows ✎ T4 on the Floor for this person’s unsent order in a room off screen", async () => {
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z2"])),
      getTablesState: vi.fn().mockResolvedValue([table4With("p1"), { ...table9, zoneId: "z2" }]),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    expect(bar(el)).toEqual(["✎ T4"]);

    await userEvent.keyboard("{Tab}");
    expect(shell(el).shadowRoot!.activeElement).toBe(barButton(el, "t4"));
    await userEvent.keyboard("{Enter}");
    await flush(el, 6);
    expect(tableOrder(el)?.checkVisibility()).toBe(true);
    expect(tableOrder(el)?.party?.id).toBe("v1");
    expect(selected(el)).toEqual(["T4"]);
  });

  /** Wait for the successful Send to empty the draft before reading the floor shortcut. */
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
    order.shadowRoot!.querySelector<HTMLElement>(sendAll)!.click();
    await vi.waitFor(() => expect(store.lineCount).toBe(0));
    await flush(el);
    return el;
  }
  const activeScreen = (el: TillApp) =>
    (shell(el) as HTMLElement & { activeScreen?: string }).activeScreen;

  it("stays on T9 after sending everything from Order, with no unsent shortcut", async () => {
    try {
      const el = await sendAllFromT9(phone, 390, 844, '[data-draft-action="send-all"]');
      expect(api.submitDraft).toHaveBeenCalledTimes(1);
      expect(activeScreen(el)).toBe("order");
      expect(tableOrder(el)?.checkVisibility()).toBe(true);
      expect(shownView(tableOrder(el)!)).toBe("order");
      expect(shortcuts(el)).toEqual(["[T9]"]);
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

  it("shows no button for another person's unsent order", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4With("p2"), table9]),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    expect(bar(el)).toEqual([]);
  });

  it("marks the open table as unsent from the first dish added until it is removed", async () => {
    const { el } = await mountApp();
    await openTable(el);
    expect(shortcuts(el)).toEqual(["[T4]"]);
    await tap(el, "Beer");
    expect(shortcuts(el)).toEqual(["[✎ T4]"]);
    draft(el).removeLine(0);
    await flush(el);
    expect(shortcuts(el)).toEqual(["[T4]"]);
    expect(tableOrder(el)?.checkVisibility()).toBe(true);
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

    const reads = api.getTablesState!.mock.calls.length;
    await unsentRow("T4").click({ timeout: 1500 });
    await flush(el);
    expect(tableOrder(el)?.checkVisibility()).toBe(true);
    expect(draft(el)).toBe(store);
    expect(api.getTablesState).toHaveBeenCalledTimes(reads);
  });

  it("leaves no Floor shortcut when the order has nothing of this person’s unsent", async () => {
    const { el } = await mountApp();
    await openTable(el);
    expect(shortcuts(el)).toEqual(["[T4]"]);
    await toFloor(el);
    expect(bar(el)).toEqual([]);
  });

  it("opens another table's button as a Floor tap does, closing an open overlay", async () => {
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
    await page.elementLocator(controls).getByRole("button", { name: /T9/ }).click();
    await flush(el, 6);
    expect(el.shadowRoot!.querySelector("till-find-bill-screen")?.checkVisibility() ?? false).toBe(
      false,
    );
    expect(tableOrder(el)?.party?.id).toBe("v9");
    expect(api.listZoneOffers!.mock.calls.length).toBeGreaterThan(offerReads);
    expect(selected(el)).toEqual(["T9"]);
    const order = tableOrder(el)!;
    await showView(order, "order", { ifShown: true });
    expect(
      order.shadowRoot!.querySelector<HTMLElement & { backLabel: string }>(
        "wt-top-bar[data-order-top-bar]",
      )!.backLabel,
    ).toBe("Tables");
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
    await page.elementLocator(controls).getByRole("button", { name: /T9/ }).click();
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

  it("clears the unsent mark at once when another device takes the open bill", async () => {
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
    expect(shortcuts(el)).toEqual(["[✎ T4]"]);

    await tap(el, "Flan");
    await waitForSave();
    await flush(el);
    expect(draft(el).editsLocked).toBe(true);
    expect(shortcuts(el)).toEqual(["[T4]"]);
  });

  it("shows T4 as Not sent on Floor after a failed save", async () => {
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
    expect(shortcuts(el)).toEqual(["[✎ T4]"]);
    await toFloor(el);
    await flush(el);
    await expect.element(unsentRow("T4")).toBeVisible();
  });

  it("hands the shell the same array when a redraw changes no button", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const shown = shell(el).barTables;
    expect(shown).toHaveLength(1);
    const updated = vi.spyOn(
      shell(el) as unknown as { updated(changed: Map<string, unknown>): void },
      "updated",
    );
    await tap(el, "Flan");
    expect(draft(el).lines).toHaveLength(2);
    expect(updated).toHaveBeenCalled();
    expect(shell(el).barTables).toBe(shown);
    expect(updated.mock.calls.filter(([changed]) => changed.has("barTables"))).toEqual([]);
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
    expect(shortcuts(el)).toEqual(["[✎ T4]", "✎ T9"]);

    await openRoomDraft(el, "z2", "T9");
    await flush(el);
    expect(api.listZoneOffers).toHaveBeenLastCalledWith("z2", { signal: expect.any(AbortSignal) });
    expect(selected(el)).toEqual(["T9"]);

    await openRoomDraft(el, "z1", "T4");
    await flush(el, 6);
    expect(tableOrder(el)?.party?.id).toBe("v1");
    expect(selected(el)).toEqual(["T4"]);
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
    expect(shortcuts(el)).toEqual(["✎ T4", "✎ T9"]);

    const offerReads = api.listZoneOffers!.mock.calls.length;
    await openRoomDraft(el, "z1", "T4");
    await flush(el, 6);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(offerReads);
    expect(shortcuts(el)).toEqual(["[✎ T4]", "✎ T9"]);
  });

  it("keeps ✎ T9 while T9's draft loads after its Not sent row is tapped", async () => {
    const { el } = await mountApp();
    await openTable(el, "t9");
    await tap(el, "Beer");
    await waitForSave();
    api.getTablesState!.mockResolvedValue([table4, table9WithAnas]);
    await toFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    await toFloor(el);
    expect(bar(el)).toEqual([]);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const read = api.listDrafts!.getMockImplementation() as (...args: unknown[]) => unknown;
    api.listDrafts!.mockImplementation(async (partyId: string, ...rest: unknown[]) => {
      if (partyId === "v9") await gate;
      return read(partyId, ...rest);
    });
    await unsentRow("T9").click();
    const shown: string[][] = [];
    const arrays = new Set<unknown>();
    for (let i = 0; i < 8; i++) {
      await flush(el, 1);
      shown.push(shortcuts(el));
      arrays.add(shell(el).barTables);
    }
    expect(api.listDrafts).toHaveBeenCalledWith("v9", expect.anything());
    expect(shown).toEqual(shown.map(() => ["[✎ T9]"]));
    expect(arrays.size).toBe(1);

    release();
    await flush(el, 6);
    expect(draft(el).lines).toHaveLength(1);
    expect(shortcuts(el)).toEqual(["[✎ T9]"]);
    expect(arrays.has(shell(el).barTables)).toBe(true);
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

  it("rebuilds the buttons for the next person", async () => {
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z2"])),
      getTablesState: vi.fn().mockResolvedValue([table4With("p1"), { ...table9, zoneId: "z2" }]),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    expect(bar(el)).toEqual(["✎ T4"]);
    emit(shell(el), "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    await toFloor(el);
    expect(bar(el)).toEqual([]);
  });

  it("keeps a hidden zone's table's ✎ button", async () => {
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z2"])),
      getTablesState: vi.fn().mockResolvedValue([table4With("p1"), table("t5", "T5", null, "z2")]),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    expect(bar(el)).toEqual(["✎ T4"]);
  });

  it("keeps ✎ T9 when a later floor read fails", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table("t5", "T5", null), table9WithAnas]),
      seatTable: vi.fn().mockResolvedValue({ tabId: "wo-5", partyId: "v5", revision: 1 }),
    });
    await flush(el);
    await signIn(el);
    await toFloor(el);
    expect(bar(el)).toEqual([]);
    api.getTablesState!.mockRejectedValue(new TypeError("Failed to fetch"));

    // Seating re-reads the floor through `#reloadTables`, which empties `tables` when it fails.
    emit(floor(el)!, "open-table", { tableId: "t5", seated: false, guestCount: 2 });
    await flush(el, 6);
    expect(api.seatTable).toHaveBeenCalledOnce();
    expect(api.getTablesState!.mock.settledResults.at(-1)?.type).toBe("rejected");
    expect(shortcuts(el)).toEqual(["[T5]", "✎ T9"]);
    await toFloor(el);
    expect(bar(el)).toEqual(["✎ T9"]);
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
    expect(bar(el)).toEqual([]);
    expect(shell(el).barTables.map((button) => button.tableId)).toEqual(["t9"]);

    await unsentRow("T9").click();
    await flush(el, 6);
    expect(selected(el)).toEqual(["T9"]);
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
    expect(bar(el)).toEqual([]);

    await unsentRow("T4").click();
    await flush(el, 6);
    expect(selected(el)).toEqual(["T4"]);
    expect(tableOrder(el)?.party?.id).toBe("v-new");
  });

  it("gives a party seated at T4 since no ✎ for the dishes Ana added to the party that left", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    expect(shortcuts(el)).toEqual(["[✎ T4]"]);
    const since = party({ id: "v-new", openingBillId: "wo-new", unsentDrafts: [] });
    api.getTablesState!.mockResolvedValue([table("t4", "T4", since)]);
    await toFloor(el);
    expect(floor(el)?.tables[0]?.party?.id).toBe("v-new");
    expect(bar(el)).toEqual([]);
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
    expect(bar(el)).toEqual([]);
    await page.getByRole("button", { name: "Tables", exact: true }).click();
    await flush(el);
    expect(floor(el)).not.toBeNull();
    expect(tableOrder(el)).toBeNull();
    expect(location.pathname).toBe("/app/tabs/floor/zone/z1");
    await expect.element(unsentRow("T4")).toBeVisible();
  });
});

describe("till-app: the bill a bar button opens (slice 11, D5–D7)", () => {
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

  it.each(["list", "map", "tray"])(
    "opens the saved bill from the %s and keeps the shortcut for a room off screen",
    async (view) => {
      await pageAt(390, 844);
      server.bills.add("wo-5");
      const t4 = t4Unsent(savedAt(unsent("wo-5", "p1"), "2026-10-26T12:05:00.000Z", 2));
      const { el } = await mountApp({
        ...twoBills,
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: `floor-${view}`, formFactor: "pos" }),
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1", "z2"])),
        getTablesState: vi.fn().mockResolvedValue([
          {
            ...t4,
            today: {
              placement:
                view === "tray"
                  ? null
                  : { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
              seats: 4,
              fixed: false,
              takenOff: false,
              joinId: null,
              joinSeats: null,
              zoneRevision: 0,
            },
          },
          { ...table9WithAnas, zoneId: "z2" },
        ]),
      });
      await signIn(el);
      await toFloor(el);

      const changeView = page.getByRole("button", {
        name: view === "list" ? "List" : "Map",
        exact: true,
      });
      if (changeView.query() !== null) await changeView.click();
      await vi.waitFor(() => expect(barButton(el, "t4")).toBeNull());
      if (view === "list") {
        await page.getByRole("button", { name: /^T4\b.*Not sent/ }).click({ timeout: 1_000 });
      } else if (view === "tray") {
        floor(el)!.shadowRoot!.querySelector<HTMLButtonElement>('[data-tray-table="t4"]')!.click();
      } else {
        const tableOnMap = () =>
          floor(el)
            ?.shadowRoot?.querySelector("wt-floor-map")
            ?.shadowRoot?.querySelector<HTMLElement>('[data-table-id="t4"]');
        await vi.waitFor(() => expect(tableOnMap()).toBeInstanceOf(HTMLElement));
        await userEvent.click(tableOnMap()!);
      }
      await vi.waitFor(() => expect(tableOrder(el)?.orderId).toBe("wo-5"));
      expect(bar(el)).toEqual([]);
      await toFloor(el);
      await vi.waitFor(() => expect(barButton(el, "t4")).toBeNull());
      expect(barButton(el, "t9")).not.toBeNull();
    },
  );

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
    expect(selected(el)).toEqual(["T4"]);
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
    expect(shell(el).barTables).toEqual([]);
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

describe("till-app: a table left for another keeps its button", () => {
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

  async function openT9(el: TillApp): Promise<void> {
    await toFloor(el);
    await unsentRow("T9").click({ timeout: 1500 });
    await flush(el, 1);
  }

  it("keeps T4 marked unsent while its save is out after T9 opens", async () => {
    const { el, answer } = await leaveT4ForT9();
    expect(shortcuts(el)).toEqual(["[✎ T4]", "✎ T9"]);
    await openT9(el);
    expect(shortcuts(el)).toContain("✎ T4");
    await flush(el, 6);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(tableOrder(el)?.party?.id).toBe("v9");
    expect(selected(el)).toEqual(["T9"]);
    expect(shortcuts(el)).toContain("✎ T4");
    answer();
    await flush(el, 6);
  });

  it("keeps ✎ T4 after the save answers, until a floor read started later says so", async () => {
    const { el, answer } = await leaveT4ForT9();
    await openT9(el);
    await flush(el, 6);
    const reads = api.getTablesState!.mock.calls.length;
    // Both returning to Floor and releasing the draft can start a read after the save.
    const answerRead = holdNextTablesRead([table4With("p1"), table9WithAnas], 2);
    answer();
    await flush(el, 6);
    expect(api.getTablesState!.mock.calls.length).toBeGreaterThan(reads);
    expect(shortcuts(el)).toContain("✎ T4");
    answerRead();
    await flush(el, 6);
    expect(shortcuts(el)).toContain("✎ T4");

    // From here the floor read decides for T4.
    api.getTablesState!.mockResolvedValue([table4, table9WithAnas]);
    await toFloor(el);
    expect(bar(el)).not.toContain("✎ T4");
  });

  it("drops T4's button at once when its last dish was removed before leaving, and the later read keeps it gone", async () => {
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
    expect(shortcuts(el)).toEqual(["[✎ T4]", "✎ T9"]);

    const answer = holdNextSave();
    draft(el).removeLine(0);
    await flush(el, 1);
    await openT9(el);
    expect(shortcuts(el).some((tab) => tab.includes("T4"))).toBe(false);
    api.getTablesState!.mockResolvedValue([table4, table9WithAnas]);
    const reads = api.getTablesState!.mock.calls.length;
    answer();
    await flush(el, 6);
    expect(api.getTablesState!.mock.calls.length).toBeGreaterThan(reads);
    expect(shortcuts(el).some((tab) => tab.includes("T4"))).toBe(false);
  });

  it("keeps ✎ T4 while T4's save has failed", async () => {
    const { el, answer } = await leaveT4ForT9();
    await openT9(el);
    await flush(el, 6);
    answer("failed");
    await flush(el, 6);
    expect(shortcuts(el)).toContain("✎ T4");

    await toFloor(el);
    await unsentRow("T4").click({ timeout: 1500 });
    await flush(el, 6);
    expect(tableOrder(el)?.party?.id).toBe("v1");
    expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(shortcuts(el)).toContain("[✎ T4]");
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

  it("drops T4's kept button and re-reads the floor when T4's save is refused", async () => {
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
    expect(shortcuts(el).some((tab) => tab.includes("T4"))).toBe(false);
    answerRead();
    await flush(el, 6);
    expect(shortcuts(el).some((tab) => tab.includes("T4"))).toBe(false);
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
      expect(shell(el).shadowRoot!.querySelector("[data-bar-table]")).toBeNull();
    },
  );

  it("keeps ✎ T4 when T4's save had already failed before leaving", async () => {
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
    expect(shortcuts(el)).toContain("✎ T4");
    await flush(el, 6);
    expect(shortcuts(el)).toContain("✎ T4");
  });

  /** T4 left for T9 with Beer unsaved: T4's save fails and its button stays. */
  async function failT4Save(el: TillApp, answer: (answer?: SaveAnswer) => void): Promise<void> {
    await openT9(el);
    await flush(el, 6);
    answer("failed");
    await flush(el, 6);
    expect(shortcuts(el)).toContain("✎ T4");
  }

  it("drops T4's kept button once T4 is reopened, its kept copy discarded and T4 left again", async () => {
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
    expect(shortcuts(el).some((tab) => tab.includes("T4"))).toBe(false);
  });

  it("gives the next person no button for the last person's kept table after a restart with no sign-out", async () => {
    const { el, answer } = await leaveT4ForT9();
    await failT4Save(el, answer);
    emit(shell(el), "device-unauthorized");
    await flush(el, 6);
    expect(lock(el)).not.toBeNull();
    await signIn(el, "p2", "Sam");
    await toFloor(el);
    expect(bar(el)).toEqual([]);
  });

  it("drops the kept button when the server changes", async () => {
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
    expect(bar(el)).toEqual([]);
  });

  it("lets only a floor read started after the save answered drop the kept button", async () => {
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
    expect(shortcuts(el)).toContain("✎ T4");
    answerAfter();
    await flush(el, 6);
    expect(bar(el)).not.toContain("✎ T4");
  });

  it("keeps ✎ T4 when a floor read after its save fails", async () => {
    const { el, answer } = await leaveT4ForT9(phone, {
      getTablesState: vi.fn().mockResolvedValue([table4, table("t5", "T5", null), table9WithAnas]),
      seatTable: vi.fn().mockResolvedValue({ tabId: "wo-5", partyId: "v5", revision: 1 }),
    });
    await openT9(el);
    await flush(el, 6);
    api.getTablesState!.mockRejectedValue(new TypeError("Failed to fetch"));
    answer();
    await flush(el, 6);
    expect(shortcuts(el)).toContain("✎ T4");

    // Seating re-reads the floor through `#reloadTables`, which applies a failed read as no tables.
    await toFloor(el);
    emit(floor(el)!, "open-table", { tableId: "t5", seated: false, guestCount: 2 });
    await flush(el, 6);
    expect(api.seatTable).toHaveBeenCalledOnce();
    expect(api.getTablesState!.mock.settledResults.at(-1)?.type).toBe("rejected");
    expect(shortcuts(el)).toContain("✎ T4");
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
