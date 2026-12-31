import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { appRefusal } from "../test/order-refusal.js";
import { invoiceScreen, refusalFullInvoice } from "../test/invoice-screen.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  draftServer,
  expectSlidesAway,
  mountWidget,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { clockTime, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillMenuSwitcher } from "./widgets/menu-switcher.js";
import { menuBoxName, menuBoxRows, openMenuBox } from "./widgets/menu-switcher.test-helpers.js";
import type { CapabilityFlag } from "./layout.js";
import { menuOfferToTillProduct } from "./api/menu-api.js";
import type { MenuState, TillApi } from "./api/client.js";
import type { DraftSubmission } from "./api/drafts-api.js";
import type { TillSaleResult } from "./api/payments-api.js";
import type { TillMenuOffer, ZoneOffers } from "./api/menu-api.js";
import type { WorkingOrderStore } from "./state/working-order.js";
import { DRAFT_SAVE_DELAY_MS, TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { DEFAULT_HOME_ORDER } from "@waitron/shared";
import type { AllergySendTarget } from "@waitron/module";
import {
  addDish as addSteak,
  allergyView,
  api as allergyApi,
  menu as allergyMenu,
  dialog as allergyDialog,
  mountApp as mountAllergyApp,
  openTable as openAllergyTable,
  closeKitchen,
  resetAllergyFixture,
  server as allergyServer,
  tableOrder as allergyOrder,
} from "../test/allergy-app-fixture.js";
import { burger, showView } from "./screens/till-table-order-screen.test-helpers.js";
import { chooseApprover, shownRefusal } from "./widgets/approval-step.test-helpers.js";

interface Menu {
  id: string;
  name: string;
  products: string[];
}
/** Breakfast's menu; Lunch also sells its Coffee, so a Coffee taken from it is never marked. */
const BREAKFAST_MENU: Menu = {
  id: "breakfast-menu",
  name: "Breakfast menu",
  products: ["Omelette", "Coffee"],
};
const LUNCH: Menu = { id: "lunch", name: "Lunch", products: ["Steak", "Coffee"] };

const unit = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: "unit-each",
  name: { es: "unidad", en: "unit" },
  abbreviation: { es: "ud", en: "ea" },
  precision: 0,
  hardwareUnit: null,
};

const offerId = (menu: Menu, product: string) => `offer-${menu.id}-${product.toLowerCase()}`;

function offer(menu: Menu, product: string): TillMenuOffer {
  return {
    id: offerId(menu, product),
    menuId: menu.id,
    productId: product,
    grossPrice: null,
    unitPrice: "3.00",
    available: true,
    image: null,
    description: null,
    menuName: menu.name,
    placements: [[]],
    name: product,
    customerName: { en: product },
    kitchenName: product,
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

/** No period running, Breakfast and Lunch both ended earlier today. */
const noneRunning = {
  ...breakfastRunning,
  open: false,
  periodName: null,
  periodOccurrenceKey: null,
};

/** Breakfast running with the Breakfast menu orderable, Lunch running with Breakfast ended earlier
 * today, or both ended with no period running. */
function menu(
  phase: "breakfast" | "lunch" | "after",
  zoneId = "zone-dining-room",
  serviceMode: ZoneOffers["context"]["serviceMode"] = "table_tab",
): ZoneOffers {
  const running = { breakfast: BREAKFAST_MENU.id, lunch: LUNCH.id, after: null }[phase];
  return {
    service: { breakfast: breakfastRunning, lunch: lunchRunning, after: noneRunning }[phase],
    context: {
      dining: null,
      departmentName: "Restaurant",
      zoneId,
      departmentId: "department-restaurant",
      serviceMode,
    },
    defaultMenuId: running,
    menus: [BREAKFAST_MENU, LUNCH].map((menu) => ({
      id: menu.id,
      name: menu.name,
      isDefault: menu.id === running,
      orderable: menu.id === running,
      endedPeriodName:
        phase === "breakfast" || menu.id === running
          ? null
          : menu.id === BREAKFAST_MENU.id
            ? "Breakfast"
            : "Lunch",
      audience: "customer",
      versionId: "v1",
      structure: {
        members: menu.products.map((product) => ({
          kind: "product" as const,
          menuItemId: offerId(menu, product),
          productId: product,
        })),
      },
      home: {
        shortcuts: [],
        order: DEFAULT_HOME_ORDER,
      },
    })),
    offers: [BREAKFAST_MENU, LUNCH].flatMap((menu) => menu.products.map((p) => offer(menu, p))),
    zones: [
      {
        id: "zone-dining-room",
        name: "Dining room",
        departmentId: "department-restaurant",
        departmentName: "Restaurant",
        serviceMode: "table_tab",
      },
    ],
  };
}

function polled(current: ZoneOffers): MenuState & { defaultMenuId?: string } {
  return {
    service: current.service,
    menus: current.menus.map((menu) => ({
      menuId: menu.id,
      versionId: menu.versionId,
      orderable: menu.orderable,
      endedPeriodName: menu.endedPeriodName,
    })),
    unavailable: { products: [], optionLabels: [] },
    ...(current.defaultMenuId === null ? {} : { defaultMenuId: current.defaultMenuId }),
  };
}

/** The counter's zone, which stays on Breakfast's menus throughout. */
const BAR = menu("breakfast", "zone-bar", "prepay");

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
  formFactor: tableFormFactor,
  capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[],
  inactivityTimeoutSeconds: null,
  nodeId: "n1",
  servers: [],
};

const table = {
  id: "t2",
  label: "2",
  shortName: "2",
  zoneId: "zone-dining-room",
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

let drafts: ReturnType<typeof draftServer>;
let api: Record<string, ReturnType<typeof vi.fn>>;
let current: ZoneOffers;

function stubApi(overrides: Record<string, unknown> = {}) {
  return {
    getDeviceZones: vi
      .fn()
      .mockResolvedValue(deviceZonesFixture(["zone-bar"], ["z1", "zone-dining-room"])),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "en", languages: ["en", "es"] }),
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
    listDefaultZoneOffers: vi.fn(async () => BAR),
    listZoneOffers: vi.fn(async (zoneId: string) =>
      zoneId === "zone-dining-room" ? current : BAR,
    ),
    menuState: vi.fn(async (zoneId: string) =>
      polled(zoneId === "zone-dining-room" ? current : BAR),
    ),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    logout: vi.fn().mockResolvedValue(undefined),
    getTablesState: vi.fn().mockResolvedValue([table]),
    listZones: vi.fn().mockResolvedValue([
      {
        id: "zone-dining-room",
        name: "Dining room",
        displayOrder: 0,
        active: true,
        serviceMode: "table_tab",
      },
    ]),
    getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
    previewPartyAllergy: vi.fn(async (partyId: string) => ({
      partyId,
      snapshot: {
        answer: "none",
        guests: [],
        ticks: [],
        changedAt: null,
        changedBy: null,
        revision: table.party.revision,
      },
      dishes: [],
    })),
    listDrafts: drafts.listDrafts,
    saveDraft: drafts.saveDraft,
    submitDraft: drafts.submitDraft,
    ...overrides,
  } as Record<string, ReturnType<typeof vi.fn>>;
}

async function mountApp(overrides: Record<string, unknown> = {}, smallScreen = false) {
  api = stubApi(overrides);
  return mountWidget<TillApp>("till-app", { api: api as unknown as TillApi, smallScreen });
}

/** Settles awaited API promises (the real `setTimeout` is not faked) and Lit's render. */
async function flush(el: TillApp, rounds = 3): Promise<void> {
  for (let i = 0; i < rounds; i++) {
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
const screen = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!.shadowRoot!;
/** The draft's store, read from the menu browser before it gives way to the Order view. */
let store: WorkingOrderStore;
const windowOf = (el: TillApp) => el.shadowRoot!.querySelector("till-late-send-dialog");
const windowDishes = (el: TillApp) =>
  [...windowOf(el)!.shadowRoot!.querySelectorAll("li")].map((li) => li.textContent?.trim());
const buttonText = (
  el: TillApp,
  button: "data-late-remove" | "data-late-rest" | "data-late-agreed",
) => windowOf(el)!.shadowRoot!.querySelector(`[${button}]`)!.textContent?.trim();
const names = () => store.lines.map((line) => line.product.name);
const submissions = () => api.submitDraft!.mock.calls.map((call) => call[2] as DraftSubmission);

/** Seats table 2 under Breakfast and orders an Omelette and a Coffee from the Breakfast menu; no poll has
 * yet told the till that Breakfast ended, so nothing is marked. */
async function breakfastTable(
  overrides: Record<string, unknown> = {},
  smallScreen = false,
): Promise<TillApp> {
  current = menu("breakfast");
  const { el } = await mountApp(overrides, smallScreen);
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
    tableId: "t2",
    seated: true,
  });
  await flush(el);
  store = screen(el).querySelector<HTMLElement & { store: WorkingOrderStore }>(
    "till-menu-browser",
  )!.store;
  for (const product of ["Omelette", "Coffee"])
    store.addProduct(menuOfferToTillProduct(offer(BREAKFAST_MENU, product), "v1"), "1");
  await flush(el);
  return el;
}

/** As `breakfastTable`, then lets Lunch start: the Omelette is marked "Breakfast ended", the Coffee
 * is not, because Lunch sells it too. */
async function lateTable(
  overrides: Record<string, unknown> = {},
  smallScreen = false,
): Promise<TillApp> {
  const el = await breakfastTable(overrides, smallScreen);
  current = menu("lunch");
  await poll(el);
  expect(store.lines.map((line) => line.endedPeriod)).toEqual([
    { menuId: BREAKFAST_MENU.id, periodName: "Breakfast" },
    undefined,
  ]);
  return el;
}

async function act(el: TillApp, kind: "send-all" | "fire-selected"): Promise<void> {
  pastEarlyPress();
  screen(el).querySelector<HTMLElement>(`[data-draft-action="${kind}"]`)!.click();
  await flush(el, 6);
}

async function tick(el: TillApp, name: string): Promise<void> {
  await showView(
    el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!,
    "order",
    {
      ifShown: true,
      scripted: true,
    },
  );
  [...screen(el).querySelectorAll<HTMLElement>("[data-draft-select]")]
    .find((button) => button.getAttribute("aria-label")!.includes(name))!
    .click();
  await flush(el);
}

async function choose(
  el: TillApp,
  button: "data-late-remove" | "data-late-rest" | "data-late-agreed",
): Promise<void> {
  windowOf(el)!.shadowRoot!.querySelector<HTMLElement>(`[${button}]`)!.click();
  await flush(el, 6);
}

async function agreeAndSend(el: TillApp) {
  await choose(el, "data-late-agreed");
  windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.click();
  await flush(el, 8);
}

usePressClock();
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

describe("a table's send from the marks", () => {
  it("asks about the marked dish alone before the foot's Send sends anything", async () => {
    const el = await lateTable();

    await act(el, "send-all");

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(names()).toEqual(["Omelette", "Coffee"]);
  });

  it("uses a 52 px Send action above the Cancel link", async () => {
    const el = await lateTable();

    await act(el, "send-all");

    const buttons = [...windowOf(el)!.shadowRoot!.querySelectorAll("wt-foot-button-bar wt-button")];
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      const inner = button.shadowRoot!.querySelector("button")!;
      const link = button.slot === "link";
      expect(getComputedStyle(inner).fontSize).toBe(link ? "14px" : "18px");
      expect(inner.offsetHeight).toBe(link ? 44 : 52);
    }
  });

  it("sends both dishes once the kitchen agreed, carrying the ended menu, and does not ask again", async () => {
    const el = await lateTable();
    await act(el, "send-all");

    await agreeAndSend(el);

    expect(windowOf(el)).toBeNull();
    expect(submissions()).toHaveLength(1);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull(),
    );
    expect(submissions()[0]!.lateSend).toEqual({ menuIds: [BREAKFAST_MENU.id] });
    expect(
      drafts
        .sentGroups(submissions()[0]!)
        .flatMap((group) => group.lines.map((line) => line.menuItemId))
        .sort(),
    ).toEqual([offerId(BREAKFAST_MENU, "Coffee"), offerId(BREAKFAST_MENU, "Omelette")]);
  });

  it("keeps the confirmation on the send it repeats after a menu version change", async () => {
    const el = await lateTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: LUNCH.id, liveVersionId: "v1" }],
      }),
    });
    await act(el, "send-all");

    await agreeAndSend(el);

    expect(windowOf(el)).toBeNull();
    expect(submissions()).toHaveLength(2);
    expect(submissions().map((each) => each.lateSend)).toEqual([
      { menuIds: [BREAKFAST_MENU.id] },
      { menuIds: [BREAKFAST_MENU.id] },
    ]);
  });

  it("takes the marked dish out of the draft on Remove them and sends nothing", async () => {
    const el = await lateTable();
    await act(el, "send-all");

    await choose(el, "data-late-remove");

    expect(windowOf(el)).toBeNull();
    expect(names()).toEqual(["Coffee"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
    const saves = api.saveDraft!.mock.calls.length;
    await vi.waitFor(
      () => {
        expect(api.saveDraft!.mock.calls.length).toBeGreaterThan(saves);
        const saved = api.saveDraft!.mock.calls.at(-1)![1] as { lines: { menuItemId: string }[] };
        expect(saved.lines.map((line) => line.menuItemId)).toEqual([
          offerId(BREAKFAST_MENU, "Coffee"),
        ]);
      },
      { timeout: DRAFT_SAVE_DELAY_MS * 5 },
    );
  });

  it("keeps the whole draft and reports a recount when the closed dishes change before Remove", async () => {
    const el = await lateTable();
    await act(el, "send-all");
    store.setEndedPeriods([undefined, { menuId: "brunch", periodName: "Brunch" }], false);
    await choose(el, "data-late-remove");
    expect(names()).toEqual(["Omelette", "Coffee"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(appRefusal(el)?.textContent?.trim()).toBe(t("table.draft_recount"));
  });

  it("keeps every dish on Cancel and releases Send", async () => {
    const el = await lateTable();
    await act(el, "send-all");
    expect(screen(el).querySelector("[data-round-sending]")).toBeNull();
    await userEvent.click(
      windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=link]")!,
    );
    await flush(el, 6);
    expect(store.sending).toBe(false);
    expect(names()).toEqual(["Omelette", "Coffee"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("refuses to send and asks for a recount if the draft locks during confirmation", async () => {
    const el = await lateTable();
    await act(el, "send-all");
    const release = store.lockEdits();
    try {
      await agreeAndSend(el);
      expect(appRefusal(el)?.textContent?.trim()).toBe(t("table.draft_recount"));
      expect(windowOf(el)).toBeNull();
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(names()).toEqual(["Omelette", "Coffee"]);
    } finally {
      release();
    }
  });

  it("keeps the dish when the draft can no longer be edited, and closes the window", async () => {
    const el = await lateTable();
    await act(el, "send-all");
    store.lockEdits();

    await choose(el, "data-late-remove");

    expect(windowOf(el)).toBeNull();
    expect(names()).toEqual(["Omelette", "Coffee"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("asks again when a dish it sends was marked for a menu the confirmation does not name", async () => {
    const el = await lateTable();
    await act(el, "send-all");
    store.setEndedPeriods(
      [
        { menuId: BREAKFAST_MENU.id, periodName: "Breakfast" },
        { menuId: "brunch", periodName: "Brunch" },
      ],
      false,
    );

    await agreeAndSend(el);

    expect(api.submitDraft).not.toHaveBeenCalled();
    // The window lists the dishes in the order they are sent, the Coffee first.
    expect(windowDishes(el)).toEqual(["Coffee", "Omelette"]);
    expect(windowOf(el)!.shadowRoot!.querySelector("h3.closed")!.textContent).toContain(
      "Kitchen closed",
    );
    await agreeAndSend(el);
    expect(submissions().map((each) => each.lateSend)).toEqual([
      { menuIds: ["brunch", BREAKFAST_MENU.id] },
    ]);
  });

  it("closes on sign-out, and leaves nothing to send in the next session", async () => {
    const el = await lateTable();
    await act(el, "send-all");
    const order = el.shadowRoot!.querySelector("till-table-order-screen")!;

    emit(order, "logout");
    await flush(el, 6);

    expect(windowOf(el)).toBeNull();
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "t2",
      seated: true,
    });
    await flush(el, 6);
    expect(windowOf(el)).toBeNull();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("sends nothing and removes nothing on Escape", async () => {
    const el = await lateTable();
    await act(el, "send-all");
    await endSlideOf(windowOf(el)!.shadowRoot!.querySelector("wt-step-sheet")!);
    await userEvent.keyboard("{Escape}");
    await flush(el);

    expect(windowOf(el)).toBeNull();
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(names()).toEqual(["Omelette", "Coffee"]);
  });

  it("fires the selected unmarked dish without asking or carrying a confirmation", async () => {
    const el = await lateTable();
    await tick(el, "Coffee");

    await act(el, "fire-selected");

    expect(windowOf(el)).toBeNull();
    expect(submissions()).toHaveLength(1);
    expect(submissions()[0]).not.toHaveProperty("lateSend");
  });

  it("lists only the marked dish when both are selected for Fire selected", async () => {
    const el = await lateTable();
    await tick(el, "Omelette");
    await tick(el, "Coffee");

    await act(el, "fire-selected");

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });
});

// Tokyo keeps no summer time and is neither this machine's zone nor CI's, so a stop drawn in the
// till's own zone reads differently from the venue's 14:45.
const VENUE_ZONE = "Asia/Tokyo";
const VENUE_STOP = "2026-12-06T05:45:00.000Z";

/** The server's 409 for dishes it finds late that the till had not marked (D21's params). */
function refusal(periods: readonly { menuId: string; periodName: string }[], items: string[]) {
  return {
    code: "menu_period.ended",
    status: 409,
    departmentId: "department-restaurant",
    menus: periods,
    menuItemIds: items,
    needsManager: false,
    timeZone: VENUE_ZONE,
  };
}
const BREAKFAST_ENDED = refusal(
  [{ menuId: BREAKFAST_MENU.id, periodName: "Breakfast" }],
  [offerId(BREAKFAST_MENU, "Omelette")],
);

const heading = (el: TillApp) => windowOf(el)!.shadowRoot!.querySelector("wt-dialog")!.heading;

describe("a table's send into a closed zone", () => {
  it("asks once about the closure and ended period, then confirms both on the same submission", async () => {
    const { departmentId, menus, menuItemIds, needsManager } = BREAKFAST_ENDED;
    const lateSend = {
      departmentId,
      menus: menus.map(({ menuId, periodName }) => ({ menuId, closedMenuPeriodName: periodName })),
      menuItemIds,
      needsManager,
      timeZone: VENUE_ZONE,
    };
    const el = await lateTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce({
        code: "service_zone.closed",
        status: 409,
        zoneId: "zone-dining-room",
        closedZoneName: "Terrace",
        closesAt: "22:00",
        lateSend,
      }),
    });
    current = { ...current, service: { ...current.service, zoneOpen: false } };
    await poll(el);

    await act(el, "send-all");

    expect(submissions()).toHaveLength(1);
    expect(submissions()[0]).not.toHaveProperty("lateSend");
    expect(heading(el)).toBe("Terrace closed at 22:00");
    expect(windowOf(el)!.shadowRoot!.textContent).toContain("Breakfast has ended");
    expect(windowDishes(el)).toEqual(["Omelette"]);

    await choose(el, "data-late-agreed");

    expect(windowOf(el)).toBeNull();
    expect(submissions()).toEqual([
      expect.not.objectContaining({ closedZoneId: expect.anything() }),
      expect.objectContaining({
        submissionId: submissions()[0]!.submissionId,
        closedZoneId: "zone-dining-room",
        lateSend: { menuIds: ["breakfast-menu"] },
      }),
    ]);
  });
  it("asks the station the combined refusal names, and confirms it beside the zone", async () => {
    const { departmentId, menus, menuItemIds, needsManager } = BREAKFAST_ENDED;
    const stoppedAt = VENUE_STOP;
    const el = await lateTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce({
        code: "service_zone.closed",
        status: 409,
        zoneId: "zone-dining-room",
        closedZoneName: "Terrace",
        closesAt: "22:00",
        lateSend: {
          departmentId,
          menus: menus.map(({ menuId, periodName }) => ({
            menuId,
            closedMenuPeriodName: periodName,
          })),
          menuItemIds,
          needsManager,
          stations: [{ stationId: "st-kitchen", name: "Kitchen", stoppedAt, menuItemIds }],
          timeZone: VENUE_ZONE,
        },
      }),
    });
    current = { ...current, service: { ...current.service, zoneOpen: false } };
    await poll(el);

    await act(el, "send-all");

    expect(heading(el)).toBe("Terrace closed at 22:00");
    const sections = [...windowOf(el)!.shadowRoot!.querySelectorAll("section")].map((section) => ({
      heading: section.querySelector("h3")?.textContent?.trim(),
      dishes: [...section.querySelectorAll("li")].map((li) => li.textContent?.trim()),
    }));
    expect(sections).toEqual([{ heading: "Kitchen closed at 14:45", dishes: ["Omelette"] }]);

    await choose(el, "data-late-agreed");

    expect(windowOf(el)).toBeNull();
    expect(submissions()[1]).toMatchObject({
      submissionId: submissions()[0]!.submissionId,
      closedZoneId: "zone-dining-room",
      lateSend: { menuIds: [BREAKFAST_MENU.id], stationIds: ["st-kitchen"] },
    });
  });
  it("keeps the period answer when the later question names only the zone", async () => {
    const el = await lateTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce({
        code: "service_zone.closed",
        status: 409,
        zoneId: "zone-dining-room",
        closedZoneName: "Terrace",
        closesAt: "22:00",
      }),
    });
    await act(el, "send-all");
    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(submissions()).toEqual([]);
    await agreeAndSend(el);
    expect(heading(el)).toBe("Terrace closed at 22:00");
    expect(windowDishes(el)).toEqual([]);
    await choose(el, "data-late-agreed");

    const lateSend = { menuIds: ["breakfast-menu"] };
    expect(submissions()).toEqual([
      expect.objectContaining({ lateSend }),
      expect.objectContaining({
        submissionId: submissions()[0]!.submissionId,
        closedZoneId: "zone-dining-room",
        lateSend,
      }),
    ]);
  });
});

describe("a table's send from the refusal", () => {
  it("opens the window from a refusal the till had not marked, and Kitchen agreed sends the refused menu", async () => {
    const el = await breakfastTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce(BREAKFAST_ENDED),
    });
    expect(store.lines.map((line) => line.endedPeriod)).toEqual([undefined, undefined]);

    await act(el, "send-all");

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(heading(el)).toBe("Breakfast has ended");
    expect(submissions()).toHaveLength(1);
    expect(submissions()[0]).not.toHaveProperty("lateSend");
    expect(store.sending).toBe(false);

    await choose(el, "data-late-agreed");

    expect(windowOf(el)).toBeNull();
    expect(submissions()).toHaveLength(2);
    expect(submissions()[1]!.lateSend).toEqual({ menuIds: [BREAKFAST_MENU.id] });
  });

  it("opens the window again from a second refusal naming another period", async () => {
    const el = await breakfastTable({
      submitDraft: vi
        .fn(drafts.submitDraft)
        .mockRejectedValueOnce(BREAKFAST_ENDED)
        .mockRejectedValueOnce(
          refusal(
            [{ menuId: "brunch", periodName: "Brunch" }],
            [offerId(BREAKFAST_MENU, "Omelette")],
          ),
        ),
    });
    await act(el, "send-all");

    await choose(el, "data-late-agreed");

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(heading(el)).toBe("Brunch has ended");
    await choose(el, "data-late-agreed");
    expect(submissions().map((each) => each.lateSend)).toEqual([
      undefined,
      { menuIds: [BREAKFAST_MENU.id] },
      { menuIds: [BREAKFAST_MENU.id, "brunch"] },
    ]);
  });

  it("lists the refused fresh dish alone, and Remove keeps the Coffee", async () => {
    const el = await breakfastTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce(BREAKFAST_ENDED),
    });
    expect(store.lines.map((line) => line.product.name)).toEqual(["Omelette", "Coffee"]);
    await act(el, "send-all");
    expect(windowDishes(el)).toEqual(["Omelette"]);

    await choose(el, "data-late-remove");

    expect(windowOf(el)).toBeNull();
    expect(store.lines.map((line) => line.product.name)).toEqual(["Coffee"]);
    expect(submissions()).toHaveLength(1);
  });

  it("shows the code's sentence when the refusal names none of the sent dishes", async () => {
    const el = await breakfastTable({
      submitDraft: vi
        .fn(drafts.submitDraft)
        .mockRejectedValueOnce(
          refusal([{ menuId: BREAKFAST_MENU.id, periodName: "Breakfast" }], ["offer-elsewhere"]),
        ),
    });

    await act(el, "send-all");

    expect(windowOf(el)).toBeNull();
    expect(appRefusal(el)?.textContent?.trim()).toBe(codeMessage("menu_period.ended"));
    expect(names()).toEqual(["Omelette", "Coffee"]);
    expect(store.sending).toBe(false);
  });

  it("opens the same window on a handheld's Send", async () => {
    const handheld = { ...till, formFactor: "pos" as const };
    const el = await breakfastTable(
      {
        getTill: vi.fn().mockResolvedValue(handheld),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: "till-dev", name: "Mobile", formFactor: "pos" }),
        submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce(BREAKFAST_ENDED),
      },
      true,
    );
    expect(
      el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!.handheld,
    ).toBe(true);

    await act(el, "send-all");

    expect(windowDishes(el)).toEqual(["Omelette"]);
    await choose(el, "data-late-agreed");
    expect(submissions().map((each) => each.lateSend)).toEqual([
      undefined,
      { menuIds: [BREAKFAST_MENU.id] },
    ]);
  });
});

const KITCHEN_ID = "0193a5b4-0000-7000-8000-00000000000a";
/** As BREAKFAST_ENDED, naming the station each refused dish asks. */
function stationRefusal(items: string[]) {
  return {
    ...refusal([{ menuId: BREAKFAST_MENU.id, periodName: "Breakfast" }], items),
    stations: [
      {
        stationId: KITCHEN_ID,
        name: "Kitchen",
        stoppedAt: VENUE_STOP,
        menuItemIds: items,
      },
    ],
  };
}
const OMELETTE_ASKS_KITCHEN = stationRefusal([offerId(BREAKFAST_MENU, "Omelette")]);
const sentOffers = (submission: DraftSubmission) =>
  drafts.sentGroups(submission).flatMap((group) => group.lines.map((line) => line.menuItemId));

describe("a table's send asking a station", () => {
  it("names the station and its stop, and Kitchen agreed sends the station with the menu", async () => {
    const el = await breakfastTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce(OMELETTE_ASKS_KITCHEN),
    });
    await act(el, "send-all");

    expect(clockTime(Date.parse(VENUE_STOP))).not.toBe("14:45");
    expect(heading(el)).toBe("Kitchen closed at 14:45");
    expect(buttonText(el, "data-late-agreed")).toBe("Kitchen agreed — send all");
    await choose(el, "data-late-agreed");

    expect(windowOf(el)).toBeNull();
    expect(submissions().map((each) => each.lateSend)).toEqual([
      undefined,
      { menuIds: [BREAKFAST_MENU.id], stationIds: [KITCHEN_ID] },
    ]);
  });

  it("keeps the station on the send a manager's PIN repeats", async () => {
    const el = await breakfastTable({
      submitDraft: vi
        .fn(drafts.submitDraft)
        .mockRejectedValueOnce(OMELETTE_ASKS_KITCHEN)
        .mockRejectedValueOnce(MANAGER_NEEDED),
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
    });
    await act(el, "send-all");
    await choose(el, "data-late-agreed");
    await vi.waitFor(() => expect(approval(el)).not.toBeNull());

    await authorize(el, "0123");

    expect(submissions()[2]!.lateSend).toEqual({
      menuIds: [BREAKFAST_MENU.id],
      stationIds: [KITCHEN_ID],
      override: { personId: MARTA.personId, pin: "0123" },
    });
  });

  it("sends the Coffee alone on Send the rest and leaves the Omelette in the New order", async () => {
    const el = await breakfastTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce(OMELETTE_ASKS_KITCHEN),
    });
    await act(el, "send-all");
    expect(sentOffers(submissions()[0]!).sort()).toEqual([
      offerId(BREAKFAST_MENU, "Coffee"),
      offerId(BREAKFAST_MENU, "Omelette"),
    ]);

    await choose(el, "data-late-rest");

    expect(windowOf(el)).toBeNull();
    expect(submissions()).toHaveLength(2);
    expect(submissions()[1]).not.toHaveProperty("lateSend");
    expect(sentOffers(submissions()[1]!)).toEqual([offerId(BREAKFAST_MENU, "Coffee")]);
    expect(names()).toEqual(["Omelette"]);
  });

  it("offers Send the rest only when the New order holds a dish that does not ask", async () => {
    const el = await breakfastTable({
      submitDraft: vi
        .fn(drafts.submitDraft)
        .mockRejectedValueOnce(
          stationRefusal([offerId(BREAKFAST_MENU, "Omelette"), offerId(BREAKFAST_MENU, "Coffee")]),
        ),
    });
    await act(el, "send-all");

    expect(windowDishes(el).sort()).toEqual(["Coffee", "Omelette"]);
    expect(windowOf(el)!.shadowRoot!.querySelector("[data-late-rest]")).toBeNull();
  });
});

describe("an allergy party's send refused for an ended period", () => {
  beforeEach(() => resetAllergyFixture());

  it("closes the allergy dialog and opens the late-send window", async () => {
    const lunchEnded = refusal([{ menuId: "lunch", periodName: "Lunch" }], ["offer-steak"]);
    const { el } = await mountAllergyApp({
      submitDraft: vi
        .fn<TillApi["submitDraft"]>()
        .mockRejectedValueOnce(lunchEnded)
        .mockImplementation((id, did, packet) => allergyServer.submitDraft(id, did, packet)),
    });
    await openAllergyTable(el);
    await addSteak(el);
    pastEarlyPress();
    await userEvent.click(
      allergyOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(allergyDialog(el)).not.toBeNull());

    await userEvent.click(
      allergyDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!,
    );

    await vi.waitFor(() => expect(windowOf(el)).not.toBeNull());
    expect(allergyDialog(el)).toBeNull();
    expect(windowDishes(el)).toEqual(["Steak"]);
    expect(heading(el)).toBe("Lunch has ended");
  });

  it("sends the allergy answer already given on Kitchen agreed, without asking again", async () => {
    const lunchEnded = refusal([{ menuId: "lunch", periodName: "Lunch" }], ["offer-steak"]);
    const submitDraft = vi
      .fn<TillApi["submitDraft"]>()
      .mockRejectedValueOnce(lunchEnded)
      .mockImplementation((id, did, packet) => allergyServer.submitDraft(id, did, packet));
    const { el } = await mountAllergyApp({ submitDraft });
    await openAllergyTable(el);
    await addSteak(el);
    await sendWithAllergy(el, "Blue shirt");
    await vi.waitFor(() => expect(windowOf(el)).not.toBeNull());

    await choose(el, "data-late-agreed");

    await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledTimes(2));
    await flush(el, 6);
    expect(allergyDialog(el)).toBeNull();
    expect(windowOf(el)).toBeNull();
    const [first, rerun] = submitDraft.mock.calls.map((call) => call[2]);
    expect(first!.allergy?.party?.guests).toEqual([
      expect.objectContaining({ who: "Blue shirt", allergens: { milk: {} } }),
    ]);
    expect(rerun!.allergy).toEqual(first!.allergy);
    expect(rerun!.expectedPartyRevision).toBe(first!.expectedPartyRevision);
    expect(rerun!.lateSend).toEqual({ menuIds: ["lunch"] });
  });
});

describe("an allergy party's rerun reads the party again", () => {
  beforeEach(() => resetAllergyFixture());

  it("previews the party's allergy question again on Kitchen agreed, and sends without asking when it needs none", async () => {
    const lunchEnded = refusal([{ menuId: "lunch", periodName: "Lunch" }], ["offer-steak"]);
    const submitDraft = vi
      .fn<TillApi["submitDraft"]>()
      .mockRejectedValueOnce(lunchEnded)
      .mockImplementation((id, did, packet) => allergyServer.submitDraft(id, did, packet));
    const previewPartyAllergy = vi.fn(async (_id: string, target: AllergySendTarget) =>
      allergyView("none", target),
    );
    const { el } = await mountAllergyApp({ submitDraft, previewPartyAllergy });
    await openAllergyTable(el);
    await addSteak(el);
    pastEarlyPress();
    await userEvent.click(
      allergyOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(windowOf(el)).not.toBeNull());

    await choose(el, "data-late-agreed");

    await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledTimes(2));
    expect(previewPartyAllergy).toHaveBeenCalledTimes(2);
    expect(allergyDialog(el)).toBeNull();
    expect(submitDraft.mock.calls.map((call) => call[2].allergy)).toEqual([undefined, undefined]);
  });
});

/** Sends, and answers the allergy question with one guest, `who`, allergic to milk. */
async function sendWithAllergy(el: TillApp, who: string): Promise<void> {
  pastEarlyPress();
  await userEvent.click(
    allergyOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
  );
  await answerAllergy(el, who);
}

/** With `tickDish`, the first dish is ticked as the new guest's before the answer is sent. */
async function answerAllergy(el: TillApp, who: string, tickDish = false): Promise<void> {
  const sheet = windowOf(el)?.shadowRoot;
  if (sheet) await userEvent.click(sheet.querySelector<HTMLElement>("[data-allergy-add]")!);
  else await vi.waitFor(() => expect(allergyDialog(el)).not.toBeNull());
  const form = sheet?.querySelector("till-party-allergy-dialog") ?? allergyDialog(el)!;
  if (!sheet)
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-allergies]")!);
  await userEvent.fill(
    form
      .shadowRoot!.querySelector('wt-input[name="guest-0-who"]')!
      .shadowRoot!.querySelector("input")!,
    who,
  );
  await userEvent.click(form.shadowRoot!.querySelector<HTMLInputElement>('[data-code="milk"]')!);
  await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
  if (tickDish) {
    await vi.waitFor(() =>
      expect(form.shadowRoot!.querySelector('[data-tick="0:0"]')).not.toBeNull(),
    );
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>('[data-tick="0:0"]')!);
  }
  await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!);
  if (sheet) await userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
}

const MANAGER_NEEDED = {
  code: "authorization.not_permitted",
  status: 403,
  permission: "venue.configure",
};
const WRONG_PIN = { code: "pin.invalid", status: 401 };
const MARTA = { personId: "p-marta", displayName: "Marta" };
const approval = (el: TillApp) => el.shadowRoot!.querySelector("till-supervisor-override-dialog");
/** What Who approves shows: its placeholder while nobody is chosen, else the name. */
const approverShown = (el: TillApp) =>
  approval(el)!
    .shadowRoot!.querySelector("wt-combobox")!
    .shadowRoot!.querySelector(".trigger")!
    .textContent!.trim();

/** Chooses Marta, then types `digits` on the keypad. */
async function typePin(el: TillApp, digits: string): Promise<void> {
  const override = approval(el)!;
  await chooseApprover(override, MARTA.personId);
  for (const digit of digits) {
    override
      .shadowRoot!.querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!
      .click();
    await override.updateComplete;
  }
}

async function authorize(el: TillApp, digits: string): Promise<void> {
  await typePin(el, digits);
  approval(el)!.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
  await flush(el, 6);
}

/** A table whose Kitchen agreed was refused for want of a manager. */
async function managerAsked(...answers: unknown[]): Promise<TillApp> {
  const submitDraft = vi.fn(drafts.submitDraft).mockRejectedValueOnce(MANAGER_NEEDED);
  for (const answer of answers) submitDraft.mockRejectedValueOnce(answer);
  const el = await lateTable({
    submitDraft,
    serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
  });
  await act(el, "send-all");
  await agreeAndSend(el);
  await vi.waitFor(() => expect(approval(el)).not.toBeNull());
  return el;
}

describe("a manager's PIN", () => {
  it("asks for a manager when the department needs one, and sends again with their PIN", async () => {
    const el = await managerAsked();

    expect(api.serviceDayAuthorizers).toHaveBeenCalledTimes(1);
    expect(approverShown(el)).toBe("Choose who approves");
    expect(windowOf(el)).toBeNull();
    await authorize(el, "0123");

    expect(submissions().map((each) => each.lateSend)).toEqual([
      { menuIds: [BREAKFAST_MENU.id] },
      { menuIds: [BREAKFAST_MENU.id], override: { personId: MARTA.personId, pin: "0123" } },
    ]);
    expect(approval(el)).toBeNull();
    expect(windowOf(el)).toBeNull();
  });

  it("keeps Send busy while the managers are read, so a second Send opens no window under the PIN dialog", async () => {
    let answer!: (managers: (typeof MARTA)[]) => void;
    const el = await lateTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce(MANAGER_NEEDED),
      serviceDayAuthorizers: vi.fn(() => new Promise((resolve) => (answer = resolve))),
    });
    await act(el, "send-all");
    await agreeAndSend(el);
    expect(api.serviceDayAuthorizers).toHaveBeenCalledOnce();
    await showView(allergyOrder(el)!, "order");
    await flush(el);

    const send = screen(el).querySelector<HTMLElement>('[data-draft-action="send-all"]')!;
    expect(send.hasAttribute("disabled")).toBe(true);
    await userEvent.click(send, { force: true });
    await flush(el, 6);
    expect(windowOf(el)).toBeNull();

    answer([MARTA]);
    await flush(el, 6);
    expect(approval(el)).not.toBeNull();
    expect(windowOf(el)).toBeNull();
    expect(submissions()).toHaveLength(1);
  });

  it("keeps the dialog open on a wrong PIN, and closes it once a right one sends", async () => {
    const el = await managerAsked(WRONG_PIN);
    await authorize(el, "0123");

    expect(approval(el)).not.toBeNull();
    expect(shownRefusal(approval(el)!)).toBe("Wrong PIN.");
    expect(appRefusal(el)).toBeNull();
    await authorize(el, "4567");

    expect(submissions().map((each) => each.lateSend?.override)).toEqual([
      undefined,
      { personId: MARTA.personId, pin: "0123" },
      { personId: MARTA.personId, pin: "4567" },
    ]);
    expect(approval(el)).toBeNull();
    expect(windowOf(el)).toBeNull();
  });

  it("sends nothing more on Cancel", async () => {
    const el = await managerAsked();
    const closed = new Promise<void>((resolve) =>
      approval(el)!
        .shadowRoot!.querySelector("wt-dialog")!
        .addEventListener("wt-close", () => resolve(), { once: true }),
    );

    approval(el)!.shadowRoot!.querySelector<HTMLElement>(".cancel")!.click();
    await closed;
    await flush(el, 6);

    expect(approval(el)).toBeNull();
    expect(submissions()).toHaveLength(1);
    expect(names()).toEqual(["Omelette", "Coffee"]);
  });

  it("asks Keep or Discard on Escape once digits are typed", async () => {
    const el = await managerAsked();
    await typePin(el, "01");

    await userEvent.keyboard("{Escape}");
    await flush(el);

    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await question.updateComplete;
    expect(question.open).toBe(true);
    expect(approval(el)).not.toBeNull();
    expect(submissions()).toHaveLength(1);
  });

  it("shows the read's refusal and opens no dialog when the managers cannot be read", async () => {
    const el = await lateTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce(MANAGER_NEEDED),
      serviceDayAuthorizers: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    await act(el, "send-all");
    await agreeAndSend(el);

    expect(approval(el)).toBeNull();
    expect(appRefusal(el)?.textContent?.trim()).toBe(codeMessage("connection.failed"));
    expect(submissions()).toHaveLength(1);
  });

  it("gives up reading the managers at the time limit, frees Send and shows the refusal", async () => {
    const el = await lateTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce(MANAGER_NEEDED),
      serviceDayAuthorizers: vi.fn(
        (options?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      ),
    });
    await act(el, "send-all");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-late-agreed]")!.click();
      await windowOf(el)!.updateComplete;
      windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.click();
      await vi.advanceTimersByTimeAsync(0);
      await showView(allergyOrder(el)!, "order", { scripted: true });
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await el.updateComplete;
      expect(api.serviceDayAuthorizers).toHaveBeenCalledOnce();
      const send = () => screen(el).querySelector<HTMLElement>('[data-draft-action="send-all"]')!;
      expect(send().hasAttribute("disabled")).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;
      await allergyOrder(el)!.updateComplete;

      expect(send().hasAttribute("disabled")).toBe(false);
      expect(approval(el)).toBeNull();
      expect(appRefusal(el)?.textContent?.trim()).toBe(codeMessage("server.internal"));
      expect(submissions()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens no dialog for a refusal naming another permission", async () => {
    const el = await lateTable({
      submitDraft: vi
        .fn(drafts.submitDraft)
        .mockRejectedValueOnce({ ...MANAGER_NEEDED, permission: "payment.take" }),
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
    });
    await act(el, "send-all");
    await agreeAndSend(el);

    expect(approval(el)).toBeNull();
    expect(api.serviceDayAuthorizers).not.toHaveBeenCalled();
    expect(appRefusal(el)?.textContent?.trim()).toBe(t("table.error"));
  });

  it("keeps the dialog open with the lock-out sentence on a throttled PIN", async () => {
    const el = await managerAsked({ code: "pin.throttled", status: 429 });
    await authorize(el, "0123");

    expect(shownRefusal(approval(el)!)).toBe(t("override.pin_throttled"));
    expect(appRefusal(el)).toBeNull();
    expect(submissions()).toHaveLength(2);
  });

  it("says in the dialog when the person who approved may not, and keeps it open", async () => {
    const el = await managerAsked(MANAGER_NEEDED);
    await authorize(el, "0123");

    expect(approval(el)!.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
    expect(shownRefusal(approval(el)!)).toBe(t("override.not_permitted"));
    expect(api.serviceDayAuthorizers).toHaveBeenCalledTimes(1);
    expect(submissions()).toHaveLength(2);
  });

  it.each([
    ["a refused approver", MANAGER_NEEDED, () => t("override.not_permitted")],
    [
      "too many wrong PINs",
      { code: "pin.throttled", status: 429 },
      () => t("override.pin_throttled"),
    ],
  ])(
    "shows %s on the app's line when the dialog was closed while it was sent",
    async (_what, refusal, said) => {
      let answer!: (refused: unknown) => void;
      const held = new Promise<never>((_, reject) => (answer = reject));
      const el = await managerAsked();
      api.submitDraft!.mockImplementationOnce(() => held);
      await authorize(el, "0123");

      const closed = new Promise<void>((resolve) =>
        approval(el)!
          .shadowRoot!.querySelector("wt-dialog")!
          .addEventListener("wt-close", () => resolve(), { once: true }),
      );
      await userEvent.keyboard("{Escape}");
      await closed;
      await flush(el);
      answer(refusal);
      await flush(el, 6);

      expect(approval(el)).toBeNull();
      expect(appRefusal(el)?.textContent?.trim()).toBe(said());
    },
  );

  it("shows a wrong PIN on the app's line when the dialog was closed while it was sent, and asks afresh next time", async () => {
    let answer!: (refused: unknown) => void;
    const held = new Promise<never>((_, reject) => (answer = reject));
    const el = await managerAsked();
    api.submitDraft!.mockImplementationOnce(() => held).mockRejectedValueOnce(MANAGER_NEEDED);
    await authorize(el, "0123");

    const closed = new Promise<void>((resolve) =>
      approval(el)!
        .shadowRoot!.querySelector("wt-dialog")!
        .addEventListener("wt-close", () => resolve(), { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await flush(el);
    answer(WRONG_PIN);
    await flush(el, 6);

    expect(approval(el)).toBeNull();
    expect(appRefusal(el)?.textContent?.trim()).toBe(t("override.pin_invalid"));
    await act(el, "send-all");
    await agreeAndSend(el);
    expect(approval(el)!.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
    expect(approverShown(el)).toBe("Choose who approves");
    expect(submissions()).toHaveLength(3);
  });
});

describe("an allergy party's send that needs a manager's PIN", () => {
  beforeEach(() => resetAllergyFixture());

  it("closes the allergy dialog for the PIN, reruns with the answer already given, and shows a wrong PIN in the PIN's dialog", async () => {
    const lunchEnded = refusal([{ menuId: "lunch", periodName: "Lunch" }], ["offer-steak"]);
    const submitDraft = vi
      .fn<TillApi["submitDraft"]>()
      .mockRejectedValueOnce(lunchEnded)
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockRejectedValueOnce(WRONG_PIN)
      .mockImplementation((id, did, packet) => allergyServer.submitDraft(id, did, packet));
    const { el } = await mountAllergyApp({
      submitDraft,
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
    });
    await openAllergyTable(el);
    await addSteak(el);
    await sendWithAllergy(el, "Blue shirt");
    await vi.waitFor(() => expect(windowOf(el)).not.toBeNull());
    expect(allergyDialog(el)).toBeNull();

    await choose(el, "data-late-agreed");

    await vi.waitFor(() => expect(approval(el)).not.toBeNull());
    expect(allergyDialog(el)).toBeNull();
    expect(submitDraft.mock.calls[1]![2].lateSend).toEqual({ menuIds: ["lunch"] });
    await authorize(el, "0123");

    await vi.waitFor(async () => expect(shownRefusal(approval(el)!)).toBe("Wrong PIN."));
    expect(allergyDialog(el)).toBeNull();
    expect(submitDraft.mock.calls[2]![2].lateSend).toEqual({
      menuIds: ["lunch"],
      override: { personId: MARTA.personId, pin: "0123" },
    });
    await authorize(el, "4567");

    await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledTimes(4));
    await flush(el, 6);
    expect(approval(el)).toBeNull();
    expect(allergyDialog(el)).toBeNull();
    const packets = submitDraft.mock.calls.map((call) => call[2]);
    expect(packets[0]!.allergy?.party?.guests).toEqual([
      expect.objectContaining({ who: "Blue shirt", allergens: { milk: {} } }),
    ]);
    for (const rerun of packets.slice(1)) {
      expect(rerun.allergy).toEqual(packets[0]!.allergy);
      expect(rerun.expectedPartyRevision).toBe(packets[0]!.expectedPartyRevision);
    }
  });
});

describe("an allergy party's PIN rerun", () => {
  beforeEach(() => resetAllergyFixture());

  async function pinAsked(
    submitDraft: ReturnType<typeof vi.fn<TillApi["submitDraft"]>>,
    overrides: Record<string, unknown> = {},
  ): Promise<TillApp> {
    const { el } = await mountAllergyApp({
      submitDraft,
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
      ...overrides,
    });
    await openAllergyTable(el);
    await addSteak(el);
    await sendWithAllergy(el, "Blue shirt");
    await vi.waitFor(() => expect(windowOf(el)).not.toBeNull());
    await choose(el, "data-late-agreed");
    await vi.waitFor(() => expect(approval(el)).not.toBeNull());
    return el;
  }

  it("keeps the answer through a silent menu version change, and shows a wrong PIN in the PIN's dialog", async () => {
    const lunchEnded = refusal([{ menuId: "lunch", periodName: "Lunch" }], ["offer-steak"]);
    const submitDraft = vi
      .fn<TillApi["submitDraft"]>()
      .mockRejectedValueOnce(lunchEnded)
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockRejectedValueOnce({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: "lunch", liveVersionId: "v2" }],
      })
      .mockRejectedValueOnce(WRONG_PIN)
      .mockImplementation((id, did, packet) => allergyServer.submitDraft(id, did, packet));
    const el = await pinAsked(submitDraft);
    allergyApi.listZoneOffers!.mockResolvedValue(allergyMenu("v2"));

    await authorize(el, "0123");

    await vi.waitFor(async () => expect(shownRefusal(approval(el)!)).toBe("Wrong PIN."));
    expect(allergyDialog(el)).toBeNull();
    expect(submitDraft).toHaveBeenCalledTimes(4);
    const packets = submitDraft.mock.calls.map((call) => call[2]);
    for (const rerun of packets.slice(2)) {
      expect(rerun.lateSend).toEqual({
        menuIds: ["lunch"],
        override: { personId: MARTA.personId, pin: "0123" },
      });
      expect(rerun.allergy).toEqual(packets[0]!.allergy);
      expect(rerun.expectedPartyRevision).toBe(packets[0]!.expectedPartyRevision);
    }
  });

  it("asks again with the PIN's dialog closed when the dishes changed, and shows a wrong PIN on the app's line", async () => {
    const lunchEnded = refusal([{ menuId: "lunch", periodName: "Lunch" }], ["offer-steak"]);
    const submitDraft = vi
      .fn<TillApi["submitDraft"]>()
      .mockRejectedValueOnce(lunchEnded)
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockRejectedValueOnce(WRONG_PIN)
      .mockImplementation((id, did, packet) => allergyServer.submitDraft(id, did, packet));
    let reads = 0;
    const previewPartyAllergy = vi.fn(async (_id: string, target: AllergySendTarget) => {
      const view = allergyView(null, target);
      if (++reads >= 3)
        view.dishes = view.dishes.map((dish) => ({ ...dish, allergens: { milk: {} } }));
      return view;
    });
    const el = await pinAsked(submitDraft, { previewPartyAllergy });

    await authorize(el, "0123");

    await vi.waitFor(() => expect(allergyDialog(el)).not.toBeNull());
    expect(approval(el)).toBeNull();
    await answerAllergy(el, "Blue shirt");

    expect(submitDraft).toHaveBeenCalledTimes(2);
    await page.getByRole("button", { name: t("allergy.anyway"), exact: true }).click();
    await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledTimes(3));
    await flush(el, 6);
    expect(allergyDialog(el)).toBeNull();
    expect(approval(el)).toBeNull();
    expect(appRefusal(el)?.textContent?.trim()).toBe(t("override.pin_invalid"));
    expect(submitDraft.mock.calls[2]![2].lateSend).toEqual({
      menuIds: ["lunch"],
      override: { personId: MARTA.personId, pin: "0123" },
    });
  });
});

describe("an allergy party's send the till marked, that needs a manager's PIN", () => {
  beforeEach(() => resetAllergyFixture());

  it("one sheet asks about allergies and closed dishes before Send", async () => {
    const submitDraft = vi.fn<TillApi["submitDraft"]>((id, did, packet) =>
      allergyServer.submitDraft(id, did, packet),
    );
    const { el } = await mountAllergyApp({ submitDraft });
    await openAllergyTable(el);
    await addSteak(el);
    closeKitchen(el);
    await act(el, "send-all");
    await vi.waitFor(() => expect(windowOf(el)).not.toBeNull());
    const sheet = windowOf(el)!.shadowRoot!;
    expect(sheet.querySelector("[data-allergy-none]")).not.toBeNull();
    expect(windowDishes(el)).toEqual(["Steak"]);
    expect(screen(el).textContent).not.toContain("Sending…");
    await userEvent.click(sheet.querySelector<HTMLElement>("[data-late-agreed]")!);
    expect(
      sheet.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[data-confirm]")!.disabled,
    ).toBe(true);
    await userEvent.click(sheet.querySelector<HTMLElement>("[data-allergy-none]")!);
    expect(submitDraft).not.toHaveBeenCalled();
    await userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
    await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledOnce());
    expect(submitDraft.mock.calls[0]![2]).toMatchObject({
      lateSend: { menuIds: ["lunch"], stationIds: ["st-kitchen"] },
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    });
  });

  it("asks once before approval and retries with both answers", async () => {
    const submitDraft = vi
      .fn<TillApi["submitDraft"]>()
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockImplementation((id, did, packet) => allergyServer.submitDraft(id, did, packet));
    const { el } = await mountAllergyApp({
      submitDraft,
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
    });
    await openAllergyTable(el);
    await addSteak(el);
    closeKitchen(el);
    pastEarlyPress();
    await userEvent.click(
      allergyOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(windowOf(el)).not.toBeNull());
    expect(allergyDialog(el)).toBeNull();

    await choose(el, "data-late-agreed");
    await answerAllergy(el, "Blue shirt");

    await vi.waitFor(() => expect(approval(el)).not.toBeNull());
    expect(allergyDialog(el)).toBeNull();
    expect(submitDraft.mock.calls[0]![2].lateSend).toEqual({
      menuIds: ["lunch"],
      stationIds: ["st-kitchen"],
    });
    await authorize(el, "0123");

    await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledTimes(2));
    await flush(el, 6);
    expect(approval(el)).toBeNull();
    expect(allergyDialog(el)).toBeNull();
    const [first, rerun] = submitDraft.mock.calls.map((call) => call[2]);
    expect(first!.allergy?.party?.guests).toEqual([
      expect.objectContaining({ who: "Blue shirt", allergens: { milk: {} } }),
    ]);
    expect(rerun!.allergy).toEqual(first!.allergy);
    expect(rerun!.expectedPartyRevision).toBe(first!.expectedPartyRevision);
    expect(rerun!.lateSend).toEqual({
      menuIds: ["lunch"],
      stationIds: ["st-kitchen"],
      override: { personId: MARTA.personId, pin: "0123" },
    });
  });
});

describe("an allergy party's send the till marked, refused for a menu version change", () => {
  beforeEach(() => resetAllergyFixture());

  /** Sends a Steak marked "Lunch ended", answers both questions, and has
   * that send refused for a menu version change whose new version keeps every price. */
  async function answeredThenVersionChanged(
    submitDraft: ReturnType<typeof vi.fn<TillApi["submitDraft"]>>,
    previewPartyAllergy: (id: string, target: AllergySendTarget) => Promise<unknown>,
    tickDish = false,
  ): Promise<TillApp> {
    const { el } = await mountAllergyApp({ submitDraft, previewPartyAllergy });
    await openAllergyTable(el);
    await addSteak(el);
    closeKitchen(el);
    pastEarlyPress();
    await userEvent.click(
      allergyOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await vi.waitFor(() => expect(windowOf(el)).not.toBeNull());
    await choose(el, "data-late-agreed");
    allergyApi.listZoneOffers!.mockResolvedValue(allergyMenu("v2"));
    await answerAllergy(el, "Blue shirt", tickDish);
    await vi.waitFor(() => expect(submitDraft).toHaveBeenCalled());
    await flush(el, 15);
    return el;
  }

  const versionChanged = {
    code: "menu.version_changed",
    status: 409,
    menus: [{ menuId: "lunch", liveVersionId: "v2" }],
  };

  it("sends again with the answer just given when the party and its dishes are unchanged", async () => {
    const submitDraft = vi
      .fn<TillApi["submitDraft"]>()
      .mockRejectedValueOnce(versionChanged)
      .mockImplementation((id, did, packet) => allergyServer.submitDraft(id, did, packet));
    const previewPartyAllergy = vi.fn(async (_id: string, target: AllergySendTarget) =>
      allergyView(null, target),
    );
    const el = await answeredThenVersionChanged(submitDraft, previewPartyAllergy);

    await vi.waitFor(() => expect(submitDraft).toHaveBeenCalledTimes(2));
    await flush(el, 6);
    expect(allergyDialog(el)).toBeNull();
    expect(previewPartyAllergy).toHaveBeenCalledTimes(2);
    const [first, rerun] = submitDraft.mock.calls.map((call) => call[2]);
    expect(first!.allergy?.party?.guests).toEqual([
      expect.objectContaining({ who: "Blue shirt", allergens: { milk: {} } }),
    ]);
    expect(rerun!.allergy).toEqual(first!.allergy);
    expect(rerun!.expectedPartyRevision).toBe(first!.expectedPartyRevision);
    expect(rerun!.lateSend).toEqual({ menuIds: ["lunch"], stationIds: ["st-kitchen"] });
  });

  it("asks again when the answer ticked a dish, though the party and its dishes are unchanged", async () => {
    const submitDraft = vi
      .fn<TillApi["submitDraft"]>()
      .mockRejectedValueOnce(versionChanged)
      .mockImplementation((id, did, packet) => allergyServer.submitDraft(id, did, packet));
    const previewPartyAllergy = vi.fn(async (_id: string, target: AllergySendTarget) =>
      allergyView(null, target),
    );
    const el = await answeredThenVersionChanged(submitDraft, previewPartyAllergy, true);

    await vi.waitFor(() => expect(allergyDialog(el)).not.toBeNull());
    expect(previewPartyAllergy).toHaveBeenCalledTimes(2);
    expect(submitDraft).toHaveBeenCalledOnce();
    const first = submitDraft.mock.calls[0]![2];
    expect(first.allergy?.ticks).toEqual([
      { line: { kind: "draft", id: first.groups[0]!.lineIds[0] }, guestIndex: 0 },
    ]);
  });

  it("asks again when the party read after the refusal names other dishes", async () => {
    const submitDraft = vi
      .fn<TillApi["submitDraft"]>()
      .mockRejectedValueOnce(versionChanged)
      .mockImplementation((id, did, packet) => allergyServer.submitDraft(id, did, packet));
    let reads = 0;
    const previewPartyAllergy = vi.fn(async (_id: string, target: AllergySendTarget) => {
      const view = allergyView(null, target);
      if (++reads >= 2)
        view.dishes = view.dishes.map((dish) => ({ ...dish, allergens: { milk: {} } }));
      return view;
    });
    const el = await answeredThenVersionChanged(submitDraft, previewPartyAllergy);

    await vi.waitFor(() => expect(allergyDialog(el)).not.toBeNull());
    expect(submitDraft).toHaveBeenCalledOnce();
  });
});

const saleResult: TillSaleResult = {
  receiptTrim: {},
  venueAddress: [],
  receiptSettings: { printAddress: false },
  orderLabel: null,
  orderNumber: 1,
  invoiceNumber: "F-0001",
  issuedAt: "2026-10-12T13:00:00.000Z",
  total: "6.00",
  vatBreakdown: [{ rate: "10", base: "5.45", tax: "0.55" }],
  lines: [{ descriptions: { en: "Omelette" }, quantity: "1", gross: "3.00" }],
  tender: { method: "cash", change: "4.00" },
  qr: "https://example.test/vf?nif=B1&num=F-0001&date=12-10-2026&total=6.00",
};
const CASH = { method: "cash", amount: "10" };
const BREAKFAST_CONFIRMED = { menuIds: [BREAKFAST_MENU.id] };

/** The counter's menus, which a counter case moves from Breakfast to Lunch. */
let counterMenus: ZoneOffers;
let counterFlow: "prepay" | "ticket_then_pay";
const counterScreen = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
const counterNames = (el: TillApp) =>
  counterScreen(el).store.lines.map((line) => line.product.name);
const lateSendOf = (fn: ReturnType<typeof vi.fn>, call: number) => fn.mock.calls[call]![10];

/** An order held earlier with one Omelette of the Breakfast menu already stored on it. */
const heldOmelette = {
  zoneId: null,
  kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 0 },
  id: "wo-1",
  orderNumber: 5,
  label: null,
  revision: 3,
  discounts: [],
  lines: [
    {
      menuItemId: offerId(BREAKFAST_MENU, "Omelette"),
      quantity: "1.000",
      workingOrderLineId: "wol-omelette",
    },
  ],
};

function numberedCheck(snapshot: unknown, dishes: unknown[] = []) {
  return vi.fn().mockResolvedValue({
    sends: true,
    needsPreparation: true,
    numbered: true,
    stations: [],
    deadEnds: [],
    allergy: { snapshot, dishes },
  });
}

/** Signs in at the counter under Breakfast; `held` retrieves `heldOmelette` first. Then adds
 * `products` from the Breakfast menu; nothing is marked yet. */
async function counterBasket(
  overrides: Record<string, unknown> = {},
  {
    products = ["Omelette", "Coffee"],
    held = false,
    flow = "prepay",
  }: { products?: string[]; held?: boolean; flow?: "prepay" | "ticket_then_pay" } = {},
): Promise<TillApp> {
  current = menu("breakfast");
  counterFlow = flow;
  counterMenus = menu("breakfast", "zone-bar", flow);
  const { el } = await mountApp({
    listDefaultZoneOffers: vi.fn(async () => counterMenus),
    listZoneOffers: vi.fn(async (zoneId: string) =>
      zoneId === "zone-dining-room" ? current : counterMenus,
    ),
    menuState: vi.fn(async (zoneId: string) =>
      polled(zoneId === "zone-dining-room" ? current : counterMenus),
    ),
    recordSale: vi.fn().mockResolvedValue(saleResult),
    retrieveWorkingOrder: vi.fn().mockResolvedValue(heldOmelette),
    updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 4 }),
    ...overrides,
  });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
  await flush(el);
  if (held) {
    emit(counterScreen(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
  }
  for (const product of products)
    counterScreen(el).store.addProduct(
      menuOfferToTillProduct(offer(BREAKFAST_MENU, product), "v1"),
      "1",
    );
  await flush(el);
  return el;
}

/** As `counterBasket`, then lets Lunch start at the counter: the new Omelette is marked. */
async function lateCounter(
  overrides: Record<string, unknown> = {},
  options: { products?: string[]; held?: boolean; flow?: "prepay" | "ticket_then_pay" } = {},
): Promise<TillApp> {
  const el = await counterBasket(overrides, options);
  counterMenus = menu("lunch", "zone-bar", counterFlow);
  await poll(el);
  expect(
    counterScreen(el)
      .store.lines.filter((line) => line.endedPeriod !== undefined)
      .map((line) => line.endedPeriod),
  ).toEqual([{ menuId: BREAKFAST_MENU.id, periodName: "Breakfast" }]);
  return el;
}

const integratedCard = () => ({
  getTill: vi.fn().mockResolvedValue({
    ...till,
    cardProvider: "simulator",
    capabilities: [...till.capabilities, "integrated-card-payment"] as CapabilityFlag[],
  }),
  pay: vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult }),
});

describe("counter pay", () => {
  const party = {
    answer: "allergies",
    guests: [{ who: "May", allergens: { milk: {} }, note: null }],
  };
  it.each([".pay", ".pay-card"])(
    "saves None before a zero-due Counter payment via %s",
    async (button) => {
      const parkOrder = vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 5 });
      const el = await counterBasket(
        { parkOrder, askSaleDeadEnds: numberedCheck(null) },
        { products: [] },
      );
      const screen = counterScreen(el);
      const dish = menuOfferToTillProduct(offer(BREAKFAST_MENU, "Omelette"), "v1");
      screen.store.addProduct({ ...dish, unitPrice: "0.00" }, "1");
      await flush(el, 6);
      const tender = screen.shadowRoot!.querySelector("till-tender-pay")!.shadowRoot!;
      tender.querySelector<HTMLElement>(button)!.click();
      await flush(el, 6);
      const sheet = windowOf(el)!.shadowRoot!;
      sheet.querySelector<HTMLElement>("[data-allergy-none]")!.click();
      await flush(el, 3);
      sheet.querySelector<HTMLElement>("[data-confirm]")!.click();
      await flush(el, 6);
      expect(parkOrder.mock.calls[0]?.[0].allergy).toEqual({
        party: { answer: "none", guests: [] },
        ticks: [],
      });
      expect(tender.querySelector(".confirm")).toBeTruthy();
      tender.querySelector<HTMLElement>(".confirm")!.click();
      await flush(el, 10);
      expect(api.recordSale).toHaveBeenCalledOnce();
      expect(api.recordSale!.mock.calls[0]![2]).toBe(parkOrder.mock.calls[0]![0].id);
    },
  );

  it("opens no payment when the allergy answer given at Pay is not saved", async () => {
    const el = await counterBasket(
      {
        parkOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        askSaleDeadEnds: numberedCheck(null),
      },
      { products: [] },
    );
    const dish = menuOfferToTillProduct(offer(BREAKFAST_MENU, "Omelette"), "v1");
    counterScreen(el).store.addProduct({ ...dish, unitPrice: "0.00" }, "1");
    await flush(el, 6);
    const tender = counterScreen(el).shadowRoot!.querySelector("till-tender-pay")!.shadowRoot!;
    tender.querySelector<HTMLElement>(".pay")!.click();
    await flush(el, 6);
    windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-allergy-none]")!.click();
    await flush(el, 3);
    windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.click();
    await flush(el, 6);
    expect(appRefusal(el)?.textContent).toContain(t("held.park_error"));
    expect(tender.querySelector(".confirm")).toBeNull();
    expect(counterNames(el)).toEqual(["Omelette"]);
  });

  it("keeps the assigned guest on both folded portions and the new dish after them", async () => {
    const el = await counterBasket({}, { products: ["Coffee"], held: true });
    const screen = counterScreen(el);
    const row = screen.store.lines[0]!;
    row.portionLineIds = ["wol-omelette", "second"];
    row.quantity = "2";
    const ticks = [
      {
        line: { kind: "working", id: "wol-omelette" },
        guestIndex: 0,
        acceptedClashes: { milk: {} },
      },
      {
        line: { kind: "submitted", groupIndex: 0, lineIndex: 1 },
        guestIndex: 0,
        acceptedClashes: { milk: {} },
      },
    ];
    emit(screen, "counter-bill-pay", { allergy: { party, ticks } });
    await flush(el, 10);
    const saved = api.updateWorkingOrder!.mock.calls[0]![1];
    expect(
      saved.lines.map((line: { workingOrderLineId?: string }) => line.workingOrderLineId),
    ).toEqual(["wol-omelette", "second", undefined]);
    expect(saved.allergy?.ticks).toEqual([
      ticks[0],
      { line: { kind: "working", id: "second" }, guestIndex: 0, acceptedClashes: { milk: {} } },
      {
        line: { kind: "submitted", groupIndex: 0, lineIndex: 2 },
        guestIndex: 0,
        acceptedClashes: { milk: {} },
      },
    ]);
  });

  it("keeps Pay in the order column and cancels the allergy check on Escape", async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1280, 800);
    const parkOrder = vi.fn();
    const el = await counterBasket({ parkOrder, askSaleDeadEnds: numberedCheck(null) });
    const tender = counterScreen(el).shadowRoot!.querySelector("till-tender-pay")!;
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el, 6);
    const editor = windowOf(el)!.shadowRoot!.querySelector("till-party-allergy-dialog")!;
    const sheet = editor.shadowRoot!.querySelector("wt-step-sheet")!;
    await endSlideOf(sheet);
    const { start, end } = counterScreen(el).orderSheetInsets;
    expect(start).toBeGreaterThan(0);
    expect
      .soft(sheet.style.getPropertyValue("--wt-row-actions-sheet-inline-inset"))
      .toBe(`${start}px ${end}px`);
    await userEvent.keyboard("{Escape}");
    await flush(el, 6);
    expect(windowOf(el)).toBeNull();
    expect(parkOrder).not.toHaveBeenCalled();
  });

  it("saves the assigned guest on a numbered Counter order before opening Pay", async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 900);
    const parkOrder = vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 5 });
    const line = { kind: "submitted", groupIndex: 0, lineIndex: 0 };
    const dish = { name: "Omelette", quantity: "1", allergens: null, extras: [], line };
    const el = await counterBasket({ parkOrder, askSaleDeadEnds: numberedCheck(null, [dish]) });
    const tender = counterScreen(el).shadowRoot!.querySelector("till-tender-pay")!;
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el, 6);
    const sheet = windowOf(el)!.shadowRoot!;
    const editor = sheet.querySelector("till-party-allergy-dialog")!.shadowRoot!;
    const modal = editor.querySelector("wt-step-sheet")!;
    const rows = modal.shadowRoot!.querySelector('[part="rows"]')!;
    const title = sheet.querySelector("h2")!;
    expect.soft(sheet.querySelector<HTMLElement>("[data-confirm]")!.offsetHeight).toBe(52);
    const titleSize = getComputedStyle(title).fontSize;
    await document.fonts.ready;
    function addLabelLines() {
      const label = sheet
        .querySelector("[data-allergy-add]")!
        .shadowRoot!.querySelector('[part="label"]')!;
      const labelLines = document.createRange();
      labelLines.selectNodeContents(label);
      return labelLines.getClientRects().length;
    }
    expect.soft(addLabelLines()).toBe(1);
    expect(modal.open).toBe(true);
    expect(sheet.querySelector("wt-button[data-confirm]")!.hasAttribute("disabled")).toBe(true);
    sheet.querySelector<HTMLElement>("[data-allergy-add]")!.click();
    await flush(el, 3);
    expect(editor.querySelector("wt-step-sheet")).toBe(modal);
    expect
      .soft(
        editor.querySelector("wt-input")!.getBoundingClientRect().top -
          rows.getBoundingClientRect().top,
      )
      .toBeGreaterThanOrEqual(4);
    expect
      .soft(titleSize)
      .toBe(getComputedStyle(modal.shadowRoot!.querySelector('[part="heading"]')!).fontSize);
    expect(modal.backLabel).toBe(t("allergy.back"));
    emit(modal, "wt-step-sheet-back");
    await flush(el, 3);
    expect(sheet.activeElement).toBe(sheet.querySelector("[data-allergy-add]"));
    expect(sheet.querySelector("wt-button[data-confirm]")!.hasAttribute("disabled")).toBe(true);
    sheet.querySelector<HTMLElement>("[data-allergy-add]")!.click();
    await flush(el, 3);
    const patch = {
      party,
      ticks: [{ line, guestIndex: 0 }],
    };
    emit(editor.querySelector("wt-input")!, "wt-change", { value: "May" });
    editor.querySelector<HTMLElement>('[data-code="milk"]')!.click();
    await flush(el, 3);
    editor.querySelector<HTMLElement>("[data-primary]")!.click();
    await flush(el, 3);
    editor.querySelector<HTMLElement>("[data-tick]")!.click();
    await flush(el, 3);
    editor.querySelector<HTMLElement>("[data-primary]")!.click();
    await flush(el, 3);
    expect(sheet.activeElement).toBe(sheet.querySelector("[data-allergy-add]"));
    expect(editor.querySelector("wt-step-sheet")).toBe(modal);
    expect(
      sheet.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>("[data-allergy-add]")!.selected,
    ).toBe(true);
    expect(sheet.textContent).toContain("May: milk");
    expect.soft(addLabelLines()).toBe(1);
    const summary = sheet.querySelector(".summary")!;
    expect.soft(summary.getBoundingClientRect().height).toBeLessThan(25);
    expect(
      summary.querySelector("wt-button")!.getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
    await userEvent.click(page.getByRole("button", { name: t("allergy.change"), exact: true }));
    await flush(el, 3);
    const reopened = sheet.querySelector("till-party-allergy-dialog")!;
    expect(reopened.shadowRoot!.querySelector("wt-step-sheet")?.heading).toContain("May");
    expect(reopened.shadowRoot!.querySelector("wt-choice-tile")?.selected).toBe(true);
    reopened.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!.click();
    await flush(el, 3);
    expect(parkOrder).not.toHaveBeenCalled();
    sheet.querySelector<HTMLElement>("[data-confirm]")!.click();
    await flush(el, 10);
    expect(parkOrder.mock.calls[0]?.[0].allergy).toEqual(patch);
  });

  it("asks about the closure before saving an order for the bill payment window", async () => {
    const parkOrder = vi.fn().mockRejectedValue({
      code: "service_zone.closed",
      status: 409,
      zoneId: "zone-bar",
      closedZoneName: "Bar",
      closesAt: "22:00",
    });
    const el = await counterBasket({ parkOrder });

    emit(counterScreen(el), "counter-bill-pay", {});
    await flush(el, 6);

    expect(windowOf(el)?.shadowRoot?.querySelector("wt-dialog")?.heading).toBe(
      "Bar closed at 22:00",
    );
    expect(parkOrder).toHaveBeenCalledOnce();
    await choose(el, "data-late-agreed");

    expect(parkOrder.mock.calls[1]).toEqual([
      { ...parkOrder.mock.calls[0]![0], closedZoneId: "zone-bar" },
    ]);
  });

  it.each(["cash", "card"])(
    "asks once for closed-zone %s payment and the ended period",
    async (method) => {
      const payment = vi
        .fn()
        .mockRejectedValueOnce({
          code: "service_zone.closed",
          status: 409,
          zoneId: "zone-bar",
          closedZoneName: "Bar",
          closesAt: "22:00",
          lateSend: {
            ...BREAKFAST_ENDED,
            menus: [{ menuId: BREAKFAST_MENU.id, closedMenuPeriodName: "Breakfast" }],
          },
        })
        .mockResolvedValueOnce(
          method === "cash" ? saleResult : { outcome: "captured", ticket: saleResult },
        );
      const el = await lateCounter(
        method === "cash" ? { recordSale: payment } : { ...integratedCard(), pay: payment },
      );
      counterMenus = { ...counterMenus, service: { ...counterMenus.service, zoneOpen: false } };
      await poll(el);
      const orderId = counterScreen(el).store.id;
      if (method === "cash") emit(counterScreen(el), "confirm-payment", CASH);
      else emit(counterScreen(el), "collect-card", {});
      await flush(el, 6);

      expect(windowOf(el)?.shadowRoot?.querySelector("wt-dialog")?.heading).toBe(
        "Bar closed at 22:00",
      );
      expect(windowOf(el)!.shadowRoot!.textContent).toContain("Breakfast has ended");
      expect(payment).toHaveBeenCalledOnce();
      await choose(el, "data-late-agreed");

      expect(windowOf(el)).toBeNull();
      const calls =
        method === "cash"
          ? payment.mock.calls.map((call) => [call[2], call[12], call[10]])
          : payment.mock.calls.map(([request]) => [
              request.id,
              request.closedZoneId,
              request.lateSend,
            ]);
      expect(calls).toEqual([
        [orderId, undefined, undefined],
        [orderId, "zone-bar", BREAKFAST_CONFIRMED],
      ]);
    },
  );

  it("asks about the marked dish before cash Pay records anything", async () => {
    const el = await lateCounter();

    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it.each([{ en: "ml" }, {}] as Record<string, string>[])(
    "lists a late measured dish with its short unit label (%j)",
    async (abbreviation) => {
      const el = await counterBasket({}, { products: [] });
      const juice = menuOfferToTillProduct(
        {
          ...offer(BREAKFAST_MENU, "Omelette"),
          name: "Juice",
          unit: {
            ...unit,
            name: { en: "millilitre" },
            abbreviation,
            staffAbbreviation: "ml",
            measure: true,
          },
        },
        "v1",
      );
      counterScreen(el).store.addProduct(juice, "250");
      counterMenus = menu("lunch", "zone-bar", counterFlow);
      await poll(el);

      emit(counterScreen(el), "confirm-payment", CASH);
      await flush(el, 6);

      expect(windowDishes(el)).toEqual(["Juice\u00a0250\u00a0ml"]);
    },
  );

  it("records the sale once with the ended menu once the kitchen agreed, and does not ask again", async () => {
    const el = await lateCounter();
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    await choose(el, "data-late-agreed");

    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(lateSendOf(api.recordSale!, 0)).toEqual(BREAKFAST_CONFIRMED);
    expect(windowOf(el)).toBeNull();
  });

  it("takes the marked dish out of the basket on Remove them and records nothing", async () => {
    const el = await lateCounter();
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    await choose(el, "data-late-remove");

    expect(counterNames(el)).toEqual(["Coffee"]);
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it("keeps the confirmation on the pay it repeats after the dead-ends question", async () => {
    const el = await lateCounter(
      {
        recordSale: vi
          .fn()
          .mockRejectedValueOnce({ code: "route.station_inactive", status: 409 })
          .mockResolvedValue(saleResult),
        askSaleDeadEnds: vi.fn().mockResolvedValue({ sends: false, deadEnds: [], stations: [] }),
      },
      { products: ["Omelette"], held: true },
    );
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    await choose(el, "data-late-agreed");

    expect(api.askSaleDeadEnds).toHaveBeenCalledOnce();
    expect(api.recordSale!.mock.calls.map((args) => args[10])).toEqual([
      BREAKFAST_CONFIRMED,
      BREAKFAST_CONFIRMED,
    ]);
    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
    expect(windowOf(el)).toBeNull();
  });

  it("keeps the confirmation on the card payment it repeats after the dead-ends question", async () => {
    const el = await lateCounter(
      {
        ...integratedCard(),
        pay: vi
          .fn()
          .mockRejectedValueOnce({ code: "route.station_inactive", status: 409 })
          .mockResolvedValue({ outcome: "captured", ticket: saleResult }),
        askSaleDeadEnds: vi.fn().mockResolvedValue({ sends: false, deadEnds: [], stations: [] }),
      },
      { products: ["Omelette"], held: true },
    );
    emit(counterScreen(el), "collect-card", {});
    await flush(el, 6);

    await choose(el, "data-late-agreed");

    expect(api.askSaleDeadEnds).toHaveBeenCalledOnce();
    expect(api.pay!.mock.calls.map((args) => args[0].lateSend)).toEqual([
      BREAKFAST_CONFIRMED,
      BREAKFAST_CONFIRMED,
    ]);
    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
    expect(windowOf(el)).toBeNull();
  });

  const VERSION_CHANGED = {
    code: "menu.version_changed",
    status: 409,
    menus: [{ menuId: LUNCH.id, liveVersionId: "v1" }],
  };

  it("keeps the confirmation on the cash pay it repeats after a menu version change", async () => {
    const recordSale = vi.fn().mockRejectedValueOnce(VERSION_CHANGED).mockResolvedValue(saleResult);
    const el = await lateCounter({ recordSale });
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    await choose(el, "data-late-agreed");

    expect(windowOf(el)).toBeNull();
    expect(recordSale.mock.calls.map((call) => call[10])).toEqual([
      BREAKFAST_CONFIRMED,
      BREAKFAST_CONFIRMED,
    ]);
  });

  it("keeps the confirmation on the card payment it repeats after a menu version change", async () => {
    const pay = vi
      .fn()
      .mockRejectedValueOnce(VERSION_CHANGED)
      .mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const el = await lateCounter({ ...integratedCard(), pay });
    emit(counterScreen(el), "collect-card", {});
    await flush(el, 6);

    await choose(el, "data-late-agreed");

    expect(windowOf(el)).toBeNull();
    expect(pay.mock.calls.map(([request]) => request.lateSend)).toEqual([
      BREAKFAST_CONFIRMED,
      BREAKFAST_CONFIRMED,
    ]);
  });

  it("asks before the card reader takes a payment, and pays with the ended menu once agreed", async () => {
    const el = await lateCounter(integratedCard());
    emit(counterScreen(el), "collect-card", {});
    await flush(el, 6);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(api.pay).not.toHaveBeenCalled();

    await choose(el, "data-late-agreed");

    expect(api.pay).toHaveBeenCalledOnce();
    expect(api.pay!.mock.calls[0]![0].lateSend).toEqual(BREAKFAST_CONFIRMED);
    expect(windowOf(el)).toBeNull();
  });

  it("opens the window from the card reader's refusal of a dish the till had not marked", async () => {
    const pay = vi
      .fn()
      .mockRejectedValueOnce(BREAKFAST_ENDED)
      .mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const el = await counterBasket({ ...integratedCard(), pay });
    emit(counterScreen(el), "collect-card", {});
    await flush(el, 6);

    expect(windowDishes(el)).toEqual(["Omelette"]);

    await choose(el, "data-late-agreed");

    expect(pay).toHaveBeenCalledTimes(2);
    expect(pay.mock.calls[1]![0].lateSend).toEqual(BREAKFAST_CONFIRMED);
  });

  it("opens the window from cash Pay's refusal of a dish the till had not marked", async () => {
    const recordSale = vi.fn().mockRejectedValueOnce(BREAKFAST_ENDED).mockResolvedValue(saleResult);
    const el = await counterBasket({ recordSale });
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(lateSendOf(recordSale, 0)).toBeUndefined();

    await choose(el, "data-late-agreed");

    expect(recordSale).toHaveBeenCalledTimes(2);
    expect(lateSendOf(recordSale, 1)).toEqual(BREAKFAST_CONFIRMED);
  });

  it("saves and pays a retrieved order with the confirmation, listing only the new dish", async () => {
    const el = await lateCounter({}, { products: ["Omelette"], held: true });
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    expect(windowDishes(el)).toEqual(["Omelette"]);

    await choose(el, "data-late-agreed");

    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(lateSendOf(api.recordSale!, 0)).toEqual(BREAKFAST_CONFIRMED);
  });

  it("keeps a retrieved order's stored dish on Remove them", async () => {
    const el = await lateCounter({}, { products: ["Omelette"], held: true });
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    await choose(el, "data-late-remove");

    expect(
      counterScreen(el).store.lines.map((line) => [line.product.name, line.workingOrderLineId]),
    ).toEqual([["Omelette", "wol-omelette"]]);
    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
  });

  it("lists only the new dish from a refusal of a retrieved order's payment", async () => {
    const recordSale = vi.fn().mockRejectedValueOnce(BREAKFAST_ENDED).mockResolvedValue(saleResult);
    const el = await counterBasket({ recordSale }, { products: ["Omelette"], held: true });
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(recordSale).toHaveBeenCalledOnce();
    expect(api.updateWorkingOrder).not.toHaveBeenCalled();

    await choose(el, "data-late-remove");

    expect(counterScreen(el).store.lines.map((line) => line.workingOrderLineId)).toEqual([
      "wol-omelette",
    ]);
  });

  it("asks nothing and carries no confirmation when a stored dish's quantity is raised after its period", async () => {
    const el = await counterBasket({}, { products: [], held: true });
    counterMenus = menu("lunch", "zone-bar", "prepay");
    await poll(el);
    counterScreen(el).store.setLineQuantity(0, "2");
    await flush(el);
    expect(appRefusal(el)!.textContent!.trim()).toBe(t("menu.last_orders_ended"));
    expect(counterScreen(el).store.lines.map((line) => line.quantity)).toEqual(["1"]);

    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    expect(windowOf(el)).toBeNull();
    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(lateSendOf(api.recordSale!, 0)).toBeUndefined();
  });

  it("records a manual card payment with the ended menu once the kitchen agreed", async () => {
    const el = await lateCounter();
    emit(counterScreen(el), "confirm-payment", { method: "card", amount: "6.00" });
    await flush(el, 6);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(api.recordSale).not.toHaveBeenCalled();

    await choose(el, "data-late-agreed");

    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(api.recordSale!.mock.calls[0]![1]).toEqual({ method: "card", amount: "6.00" });
    expect(lateSendOf(api.recordSale!, 0)).toEqual(BREAKFAST_CONFIRMED);
  });

  it.each([
    {
      way: "cash Pay",
      event: "confirm-payment",
      detail: CASH,
      paid: () => api.recordSale!,
      sent: () => lateSendOf(api.recordSale!, 0),
      overrides: {},
    },
    {
      way: "the card reader",
      event: "collect-card",
      detail: {},
      paid: () => api.pay!,
      sent: () => api.pay!.mock.calls[0]![0].lateSend,
      overrides: integratedCard(),
    },
  ])(
    "refuses at $way on a bill over the simplified-invoice limit, and its Full invoice asks for the recipient before the window",
    async ({ event, detail, paid, sent, overrides }) => {
      const el = await counterBasket(
        {
          ...overrides,
          getTill: vi.fn().mockResolvedValue({
            ...till,
            ...(event === "collect-card"
              ? {
                  cardProvider: "simulator",
                  capabilities: [...till.capabilities, "integrated-card-payment"],
                }
              : {}),
            fullInvoices: true,
            simplifiedInvoiceLimit: "4.00",
          }),
          getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
            printers: [],
            emailAvailable: false,
            emailNeedsReceiptContact: false,
          }),
        },
        { products: [] },
      );
      counterScreen(el).store.loadFrom(
        "large",
        ["Omelette", "Coffee"].map((product) => ({
          product: menuOfferToTillProduct(offer(BREAKFAST_MENU, product), "v1"),
          quantity: "1",
        })),
      );
      counterMenus = menu("lunch", "zone-bar", "prepay");
      await poll(el);
      expect(counterScreen(el).store.lines.map((line) => line.endedPeriod?.menuId)).toEqual([
        BREAKFAST_MENU.id,
        undefined,
      ]);
      emit(counterScreen(el), event, detail);
      await flush(el, 6);
      expect(invoiceScreen(el)).toBeNull();
      expect(paid()).not.toHaveBeenCalled();
      refusalFullInvoice(el)!.click();
      await flush(el, 6);

      const recipient = invoiceScreen(el);
      expect(recipient).not.toBeNull();
      expect(windowOf(el)).toBeNull();
      emit(recipient!, "invoice-recipient-confirm", {
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Example Guest",
          address: "1 Main Street",
          countryCode: "ES",
        },
        delivery: { medium: "receipt" },
      });
      await flush(el);

      emit(counterScreen(el), event, detail);
      await flush(el, 6);
      expect(windowDishes(el)).toEqual(["Omelette"]);
      await choose(el, "data-late-agreed");

      expect(invoiceScreen(el)).toBeNull();
      expect(paid()).toHaveBeenCalledOnce();
      expect(sent()).toEqual(BREAKFAST_CONFIRMED);
    },
  );
});

/** The held order `wo-1` with a payment on it, so the counter takes the rest as a bill payment. */
const partlyPaid = {
  zoneId: null,
  items: [],
  id: "wo-1",
  orderNumber: 5,
  label: null,
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
  total: "6.00",
  outstanding: "3.00",
  hasPayments: true,
  partyId: null,
  openedAt: "2026-10-12T12:00:00.000Z",
  signals: [],
};
const partlyPaidBalance = {
  workingOrderId: "wo-1",
  status: "open",
  total: "6.00",
  received: "3.00",
  reserved: "0.00",
  outstanding: "3.00",
  tips: "0.00",
  payments: [],
};
const billPayDialog = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-pay-dialog");
const billPayment = (overrides: Record<string, unknown> = {}) => ({
  listWorkingOrders: vi.fn().mockResolvedValue([partlyPaid]),
  getBillBalance: vi.fn().mockResolvedValue(partlyPaidBalance),
  ...overrides,
});
const errorLine = (el: TillApp) => appRefusal(el)?.textContent?.trim() ?? "";
const savedLateSends = () =>
  api.updateWorkingOrder!.mock.calls.map(([, request]) => request.lateSend);

describe("counter pay of a partly paid order", () => {
  const parked = { kind: "working", id: "wol-omelette" };
  const added = { kind: "submitted", groupIndex: 0, lineIndex: 1 };

  async function payWithSavedGuest(addCoffee: boolean) {
    const omelette = { name: "Omelette", quantity: "1", allergens: {}, extras: [], line: parked };
    const coffee = { ...omelette, name: "Coffee", line: added };
    const snapshot = {
      answer: "allergies",
      guests: [{ id: "g", who: "May", allergens: { milk: {} }, note: null }],
      ticks: addCoffee ? [{ guestId: "g", workingLineId: parked.id, draftLineId: null }] : [],
      revision: 1,
    };
    const dishes = addCoffee ? [omelette, coffee] : [omelette];
    const el = await counterBasket(
      billPayment({ askSaleDeadEnds: numberedCheck(snapshot, dishes) }),
      { products: addCoffee ? ["Coffee"] : [], held: true },
    );
    const tender = counterScreen(el).shadowRoot!.querySelector("till-tender-pay")!;
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el, 6);
    const editor = windowOf(el)?.shadowRoot?.querySelector("till-party-allergy-dialog")?.shadowRoot;
    return { el, editor };
  }

  it("offers only the new dish to the saved guest on returning to Pay", async () => {
    const { el, editor } = await payWithSavedGuest(true);
    expect(editor?.querySelector("wt-step-sheet")?.heading).toContain("May");
    expect([...editor!.querySelectorAll("wt-choice-tile")].map((dish) => dish.label)).toEqual([
      "Coffee",
    ]);
    expect(editor?.querySelector("wt-step-sheet")?.backLabel).toBe("");
    await userEvent.click(editor!.querySelector("wt-choice-tile")!);
    await flush(el, 2);
    editor!.querySelector<HTMLElement>("[data-primary]")!.click();
    await flush(el, 10);
    expect(api.updateWorkingOrder!.mock.calls[0]![1].allergy).toEqual({
      ticks: [{ line: added, guestIndex: 0 }],
    });
    expect(billPayDialog(el)).not.toBeNull();
  });

  it("offers an unassigned parked dish to a saved guest", async () => {
    const { editor } = await payWithSavedGuest(false);
    expect(editor?.querySelector("wt-choice-tile")?.label).toBe("Omelette");
    expect(editor?.querySelector("wt-step-sheet")?.heading).toContain("May");
  });

  it("goes straight to bill payment when the numbered order already answered None", async () => {
    const el = await counterBasket(
      billPayment({
        askSaleDeadEnds: numberedCheck({ answer: "none", guests: [], ticks: [] }),
      }),
      { products: [], held: true },
    );
    const tender = counterScreen(el).shadowRoot!.querySelector("till-tender-pay")!;
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el, 10);
    expect(billPayDialog(el)).not.toBeNull();
    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
  });

  it("passes the collection name and agreement from Pay to a single save", async () => {
    const el = await lateCounter(
      billPayment({
        askSaleDeadEnds: vi.fn().mockResolvedValue({
          sends: true,
          needsPreparation: true,
          numbered: false,
          allergy: { snapshot: null, dishes: [] },
          stations: [],
          deadEnds: [],
        }),
      }),
      { products: ["Omelette"], held: true },
    );
    const tender = counterScreen(el).shadowRoot!.querySelector("till-tender-pay")!;
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el, 6);
    const first = windowOf(el)!.shadowRoot!;
    expect(first.querySelector("[data-allergy-add]")).toBeTruthy();
    first.querySelector<HTMLElement>("[data-allergy-add]")!.click();
    await flush(el, 3);
    const editor = first.querySelector("till-party-allergy-dialog")!;
    expect(editor.shadowRoot!.querySelector("wt-input")).toBeTruthy();
    emit(editor, "allergy-cancel", {});
    await flush(el, 3);
    expect(first.activeElement).toBe(first.querySelector("[data-allergy-add]"));
    first.querySelector<HTMLElement>("[data-allergy-none]")!.click();
    await flush(el, 3);
    first.querySelector<HTMLElement>("wt-button[slot=link]")!.click();
    await flush(el, 6);
    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el, 6);
    const sheet = windowOf(el)?.shadowRoot;
    expect(sheet?.querySelector("h2")?.textContent).toMatch(/^Pay /);
    emit(sheet!.querySelector("wt-input")!, "wt-change", { value: "May" });
    await choose(el, "data-late-agreed");
    expect(sheet!.querySelector("wt-button[data-confirm]")!.hasAttribute("disabled")).toBe(true);
    sheet!.querySelector<HTMLElement>("[data-allergy-none]")!.click();
    await flush(el, 3);
    sheet!.querySelector<HTMLElement>("[data-confirm]")!.click();
    await flush(el, 10);
    expect(windowOf(el)).toBeNull();
    expect(savedLateSends()).toEqual([BREAKFAST_CONFIRMED]);
    expect(api.updateWorkingOrder!.mock.calls[0]![1].label).toBe("May");
    expect(api.updateWorkingOrder!.mock.calls[0]![1].allergy).toEqual({
      party: { answer: "none", guests: [] },
      ticks: [],
    });
    expect(billPayDialog(el)).not.toBeNull();
  });

  it("asks about a new marked dish, and saves it with the ended menu before the bill payment opens", async () => {
    const el = await lateCounter(billPayment(), { products: ["Omelette"], held: true });
    emit(counterScreen(el), "counter-bill-pay", {});
    await flush(el, 6);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
    expect(billPayDialog(el)).toBeNull();

    await choose(el, "data-late-agreed");

    expect(savedLateSends()).toEqual([BREAKFAST_CONFIRMED]);
    const balances = api.getBillBalance!.mock;
    const openingRead = balances.calls.findIndex(([, options]) => options?.signal === undefined);
    expect(openingRead).toBeGreaterThanOrEqual(0);
    expect(api.updateWorkingOrder!.mock.invocationCallOrder[0]).toBeLessThan(
      balances.invocationCallOrder[openingRead]!,
    );
    expect(billPayDialog(el)).not.toBeNull();
    expect(windowOf(el)).toBeNull();
  });

  it("opens the window from the save's refusal of a dish the till had not marked", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(BREAKFAST_ENDED)
      .mockResolvedValue({ revision: 4 });
    const el = await counterBasket(billPayment({ updateWorkingOrder }), {
      products: ["Omelette"],
      held: true,
    });
    const notice = errorLine(el);
    emit(counterScreen(el), "counter-bill-pay", {});
    await flush(el, 6);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(errorLine(el)).toBe(notice);
    expect(billPayDialog(el)).toBeNull();

    await choose(el, "data-late-agreed");

    expect(savedLateSends()).toEqual([undefined, BREAKFAST_CONFIRMED]);
    expect(billPayDialog(el)).not.toBeNull();
  });

  it("keeps the confirmation on the save it repeats after the dead-ends question", async () => {
    const el = await lateCounter(
      billPayment({
        updateWorkingOrder: vi
          .fn()
          .mockRejectedValueOnce({ code: "route.station_inactive", status: 409 })
          .mockResolvedValue({ revision: 4 }),
        askSaleDeadEnds: vi.fn().mockResolvedValue({ sends: false, deadEnds: [], stations: [] }),
      }),
      { products: ["Omelette"], held: true },
    );
    emit(counterScreen(el), "counter-bill-pay", {});
    await flush(el, 6);

    await choose(el, "data-late-agreed");

    expect(api.askSaleDeadEnds).toHaveBeenCalledOnce();
    expect(savedLateSends()).toEqual([BREAKFAST_CONFIRMED, BREAKFAST_CONFIRMED]);
    expect(billPayDialog(el)).not.toBeNull();
  });

  it("asks for a manager's PIN when the save needs one, and saves again with it", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockResolvedValue({ revision: 4 });
    const el = await lateCounter(
      billPayment({
        updateWorkingOrder,
        serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
      }),
      { products: ["Omelette"], held: true },
    );
    const notice = errorLine(el);
    emit(counterScreen(el), "counter-bill-pay", {});
    await flush(el, 6);
    await choose(el, "data-late-agreed");

    expect(approval(el)).not.toBeNull();
    expect(errorLine(el)).toBe(notice);
    expect(billPayDialog(el)).toBeNull();
    await authorize(el, "0123");

    expect(savedLateSends()).toEqual([
      BREAKFAST_CONFIRMED,
      { ...BREAKFAST_CONFIRMED, override: { personId: MARTA.personId, pin: "0123" } },
    ]);
    expect(approval(el)).toBeNull();
    expect(billPayDialog(el)).not.toBeNull();
  });
  it("holds Pay while the managers are read, so a second Pay opens no window under the PIN dialog", async () => {
    let answer!: (managers: (typeof MARTA)[]) => void;
    const el = await lateCounter(
      billPayment({
        updateWorkingOrder: vi.fn().mockRejectedValueOnce(MANAGER_NEEDED),
        serviceDayAuthorizers: vi.fn(() => new Promise((resolve) => (answer = resolve))),
      }),
      { products: ["Omelette"], held: true },
    );
    emit(counterScreen(el), "counter-bill-pay", {});
    await flush(el, 6);
    await choose(el, "data-late-agreed");
    expect(api.serviceDayAuthorizers).toHaveBeenCalledOnce();
    const payRest = counterScreen(el)
      .shadowRoot!.querySelector("till-tender-pay")!
      .shadowRoot!.querySelector("[data-counter-pay]")!
      .shadowRoot!.querySelector("button")!;
    expect(payRest.disabled).toBe(true);

    emit(counterScreen(el), "counter-bill-pay", {});
    await flush(el, 6);
    expect(windowOf(el)).toBeNull();

    answer([MARTA]);
    await flush(el, 6);
    expect(approval(el)).not.toBeNull();
    expect(windowOf(el)).toBeNull();
    expect(payRest.disabled).toBe(false);
    expect(api.updateWorkingOrder).toHaveBeenCalledOnce();
  });

  it("keeps the dialog open on a wrong PIN on the save, and opens the bill payment once a right one saves", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockRejectedValueOnce(WRONG_PIN)
      .mockResolvedValue({ revision: 4 });
    const el = await lateCounter(
      billPayment({
        updateWorkingOrder,
        serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
      }),
      { products: ["Omelette"], held: true },
    );
    emit(counterScreen(el), "counter-bill-pay", {});
    await flush(el, 6);
    await choose(el, "data-late-agreed");
    await authorize(el, "0123");

    expect(approval(el)).not.toBeNull();
    expect(shownRefusal(approval(el)!)).toBe("Wrong PIN.");
    expect(billPayDialog(el)).toBeNull();
    await authorize(el, "4567");

    expect(savedLateSends()).toEqual([
      BREAKFAST_CONFIRMED,
      { ...BREAKFAST_CONFIRMED, override: { personId: MARTA.personId, pin: "0123" } },
      { ...BREAKFAST_CONFIRMED, override: { personId: MARTA.personId, pin: "4567" } },
    ]);
    expect(approval(el)).toBeNull();
    expect(billPayDialog(el)).not.toBeNull();
  });
});

describe("counter pay with a manager's PIN", () => {
  const MARTA_OVERRIDE = (pin: string) => ({
    ...BREAKFAST_CONFIRMED,
    override: { personId: MARTA.personId, pin },
  });

  it("asks for a manager on cash Pay, and records the sale again with their PIN", async () => {
    const recordSale = vi.fn().mockRejectedValueOnce(MANAGER_NEEDED).mockResolvedValue(saleResult);
    const el = await lateCounter({
      recordSale,
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
    });
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);
    await choose(el, "data-late-agreed");

    expect(approverShown(el)).toBe("Choose who approves");
    expect(appRefusal(el)).toBeNull();
    await authorize(el, "0123");

    expect(recordSale.mock.calls.map((call) => call[10])).toEqual([
      BREAKFAST_CONFIRMED,
      MARTA_OVERRIDE("0123"),
    ]);
    expect(approval(el)).toBeNull();
    expect(windowOf(el)).toBeNull();
  });

  it("keeps the dialog open on a wrong PIN at cash Pay, and closes it once a right one records", async () => {
    const recordSale = vi
      .fn()
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockRejectedValueOnce(WRONG_PIN)
      .mockResolvedValue(saleResult);
    const el = await lateCounter({
      recordSale,
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
    });
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);
    await choose(el, "data-late-agreed");
    await authorize(el, "0123");

    expect(approval(el)).not.toBeNull();
    expect(shownRefusal(approval(el)!)).toBe("Wrong PIN.");
    expect(appRefusal(el)).toBeNull();
    await authorize(el, "4567");

    expect(recordSale.mock.calls.map((call) => call[10])).toEqual([
      BREAKFAST_CONFIRMED,
      MARTA_OVERRIDE("0123"),
      MARTA_OVERRIDE("4567"),
    ]);
    expect(approval(el)).toBeNull();
  });

  it("opens no dialog for a refusal at cash Pay naming another permission, and says why", async () => {
    const el = await lateCounter({
      recordSale: vi.fn().mockRejectedValueOnce({ ...MANAGER_NEEDED, permission: "payment.take" }),
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
    });
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);
    await choose(el, "data-late-agreed");

    expect(approval(el)).toBeNull();
    expect(api.serviceDayAuthorizers).not.toHaveBeenCalled();
    expect(errorLine(el)).toBe(t("take_payment.not_permitted"));
  });

  it("ignores a second Pay tap while the managers are read, and opens no window under the PIN dialog", async () => {
    let answer!: (managers: (typeof MARTA)[]) => void;
    const el = await lateCounter({
      recordSale: vi.fn().mockRejectedValueOnce(MANAGER_NEEDED).mockResolvedValue(saleResult),
      serviceDayAuthorizers: vi.fn(() => new Promise((resolve) => (answer = resolve))),
    });
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);
    await choose(el, "data-late-agreed");
    expect(api.serviceDayAuthorizers).toHaveBeenCalledOnce();

    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);
    expect(windowOf(el)).toBeNull();

    answer([MARTA]);
    await flush(el, 6);
    expect(approval(el)).not.toBeNull();
    expect(windowOf(el)).toBeNull();
    expect(api.recordSale).toHaveBeenCalledOnce();
  });

  it("says in the dialog when the person who approved at cash Pay may not, and keeps it open", async () => {
    const recordSale = vi.fn().mockRejectedValue(MANAGER_NEEDED);
    const el = await lateCounter({
      recordSale,
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
    });
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);
    await choose(el, "data-late-agreed");
    await authorize(el, "0123");

    expect(approval(el)).not.toBeNull();
    expect(shownRefusal(approval(el)!)).toBe(t("override.not_permitted"));
    expect(recordSale).toHaveBeenCalledTimes(2);
  });

  it("asks for a manager on the card reader, and pays again with their PIN", async () => {
    const pay = vi
      .fn()
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const el = await lateCounter({
      ...integratedCard(),
      pay,
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
    });
    emit(counterScreen(el), "collect-card", {});
    await flush(el, 6);
    await choose(el, "data-late-agreed");

    expect(approverShown(el)).toBe("Choose who approves");
    await authorize(el, "0123");

    expect(pay.mock.calls.map(([request]) => request.lateSend)).toEqual([
      BREAKFAST_CONFIRMED,
      MARTA_OVERRIDE("0123"),
    ]);
    expect(approval(el)).toBeNull();
  });

  it("keeps the dialog open on a wrong PIN at the card reader", async () => {
    const pay = vi
      .fn()
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockRejectedValueOnce(WRONG_PIN)
      .mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const el = await lateCounter({
      ...integratedCard(),
      pay,
      serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
    });
    emit(counterScreen(el), "collect-card", {});
    await flush(el, 6);
    await choose(el, "data-late-agreed");
    await authorize(el, "0123");

    expect(approval(el)).not.toBeNull();
    expect(shownRefusal(approval(el)!)).toBe("Wrong PIN.");
    await authorize(el, "4567");

    expect(pay.mock.calls.map(([request]) => request.lateSend)).toEqual([
      BREAKFAST_CONFIRMED,
      MARTA_OVERRIDE("0123"),
      MARTA_OVERRIDE("4567"),
    ]);
    expect(approval(el)).toBeNull();
  });
});

describe("counter place and park", () => {
  const PLACE = { flow: "ticket_then_pay" as const };
  const parking = (overrides: Record<string, unknown> = {}) => ({
    parkOrder: vi.fn().mockResolvedValue({ id: "wo-new", orderNumber: 7 }),
    placeOrder: vi.fn().mockResolvedValue({ id: "wo-new", status: "placed" }),
    askSaleDeadEnds: vi.fn().mockResolvedValue({ sends: false, deadEnds: [], stations: [] }),
    ...overrides,
  });
  const agreedText = (el: TillApp) =>
    windowOf(el)!.shadowRoot!.querySelector("[data-late-agreed]")!.textContent!.trim();
  const parkedLateSends = () => api.parkOrder!.mock.calls.map(([request]) => request.lateSend);
  const VERSION_CHANGED = {
    code: "menu.version_changed",
    status: 409,
    menus: [{ menuId: LUNCH.id, liveVersionId: "v1" }],
  };

  async function place(el: TillApp): Promise<void> {
    emit(counterScreen(el), "place-order");
    await flush(el, 6);
  }
  async function park(el: TillApp): Promise<void> {
    emit(counterScreen(el), "park-order", {});
    await flush(el, 6);
  }

  async function confirmLateSheet(el: TillApp) {
    await choose(el, "data-late-agreed");
    windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.click();
    await flush(el, 8);
  }

  it("requires a readable check and saves None before the first Send", async () => {
    const askSaleDeadEnds = numberedCheck(null).mockRejectedValueOnce(new TypeError("offline"));
    const el = await counterBasket(parking({ askSaleDeadEnds }), PLACE);
    await place(el);
    expect(api.parkOrder).not.toHaveBeenCalled();
    await place(el);
    const sheet = windowOf(el)!.shadowRoot!;
    expect(sheet.querySelector("h2")?.textContent).toBe("Send 2 dishes");
    sheet.querySelector<HTMLElement>("[data-allergy-none]")!.click();
    await flush(el);
    sheet.querySelector<HTMLElement>("[data-confirm]")!.click();
    await flush(el, 8);
    expect(api.parkOrder!.mock.calls[0]![0].allergy).toEqual({
      party: { answer: "none", guests: [] },
      ticks: [],
    });
    expect(api.placeOrder).toHaveBeenCalledOnce();
  });

  it("asks once for a name and a late agreement and saves both with Send", async () => {
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [],
      stations: [],
      needsPreparation: true,
      numbered: false,
    });
    const el = await lateCounter(parking({ askSaleDeadEnds }), PLACE);
    await place(el);
    const sheet = windowOf(el)!.shadowRoot!;
    expect(sheet.querySelector("h2")?.textContent).toBe("Send 2 dishes");
    emit(sheet.querySelector("wt-input")!, "wt-change", { value: "  Jo " });
    await confirmLateSheet(el);
    expect(askSaleDeadEnds).toHaveBeenCalledOnce();
    expect(api.parkOrder).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ label: "Jo", lateSend: BREAKFAST_CONFIRMED }),
    );
    expect(api.placeOrder).toHaveBeenCalledOnce();
  });

  it("counts all closed portions in the Counter check", async () => {
    const el = await counterBasket(parking(), { ...PLACE, products: [] });
    counterScreen(el).store.addProduct(
      menuOfferToTillProduct(offer(BREAKFAST_MENU, "Omelette"), "v1"),
      "3",
    );
    counterMenus = menu("lunch", "zone-bar", counterFlow);
    await poll(el);
    await place(el);
    expect(
      windowOf(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        "wt-choice-tile[data-late-remove]",
      )!.label,
    ).toBe("Remove these 3");
  });

  it("rechecks the remaining dish after Remove, keeps the typed name and cancels without saving", async () => {
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [],
      stations: [],
      needsPreparation: true,
      numbered: false,
    });
    const el = await lateCounter(parking({ askSaleDeadEnds }), PLACE);
    await place(el);
    emit(windowOf(el)!.shadowRoot!.querySelector("wt-input")!, "wt-change", { value: "Jo" });
    await choose(el, "data-late-remove");
    expect(counterNames(el)).toEqual(["Coffee"]);
    expect(askSaleDeadEnds).toHaveBeenCalledTimes(2);
    const sheet = windowOf(el)!.shadowRoot!;
    expect(sheet.querySelector("wt-input")?.value).toBe("Jo");
    expect(sheet.querySelector("h2")?.textContent).toBe("Send 1 dish");
    emit(sheet.querySelector("wt-step-sheet")!, "wt-step-sheet-dismiss");
    await flush(el, 6);
    expect(windowOf(el)).toBeNull();
    expect(counterScreen(el).store.label).toBeUndefined();
    expect(api.parkOrder).not.toHaveBeenCalled();
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it("asks about the marked dish before Place parks anything, offering to send", async () => {
    const el = await lateCounter(parking(), PLACE);
    await place(el);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(api.askSaleDeadEnds).toHaveBeenCalledOnce();
    expect(
      windowOf(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        "wt-choice-tile[data-late-agreed]",
      )?.label,
    ).toBe("Send anyway");
    expect(api.parkOrder).not.toHaveBeenCalled();
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it("closes the sheet at once on Escape, parking nothing, and the sheet then slides away", async () => {
    const el = await lateCounter(parking(), PLACE);
    await place(el);
    const window = windowOf(el)!;
    const sheet = window.shadowRoot!.querySelector("wt-step-sheet")!;
    await endSlideOf(sheet);
    el.style.setProperty("--wt-duration-move", "9s");

    await userEvent.keyboard("{Escape}");
    await flush(el);

    expect(sheet.open).toBe(false);
    await expectSlidesAway(window);
    expect(windowOf(el)).toBeNull();
    expect(api.parkOrder).not.toHaveBeenCalled();
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it("parks with the ended menu once the kitchen agreed, then places", async () => {
    const el = await lateCounter(parking(), PLACE);
    await place(el);

    await confirmLateSheet(el);

    expect(parkedLateSends()).toEqual([BREAKFAST_CONFIRMED]);
    expect(api.placeOrder).toHaveBeenCalledOnce();
    expect(api.parkOrder!.mock.invocationCallOrder[0]).toBeLessThan(
      api.placeOrder!.mock.invocationCallOrder[0]!,
    );
    expect(windowOf(el)).toBeNull();
  });

  it("saves a retrieved order with the ended menu before Place", async () => {
    const el = await lateCounter(parking(), { ...PLACE, products: ["Omelette"], held: true });
    await place(el);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    await confirmLateSheet(el);

    expect(savedLateSends()).toEqual([BREAKFAST_CONFIRMED]);
    expect(api.placeOrder).toHaveBeenCalledOnce();
  });

  it("opens the window from Place's refusal of a dish the till had not marked", async () => {
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce(BREAKFAST_ENDED)
      .mockResolvedValue({ id: "wo-new", orderNumber: 7 });
    const el = await counterBasket(parking({ parkOrder }), PLACE);
    await place(el);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(api.placeOrder).not.toHaveBeenCalled();

    await choose(el, "data-late-agreed");

    expect(parkedLateSends()).toEqual([undefined, BREAKFAST_CONFIRMED]);
    expect(api.placeOrder).toHaveBeenCalledOnce();
  });

  it.each([
    ["parks", "save", park, {}],
    ["places", "send", place, PLACE],
    ["places", null, place, PLACE],
  ] as const)(
    "%s the first Counter order after one closed-zone question (%s)",
    async (_, verb, act, options) => {
      const parkOrder = vi
        .fn()
        .mockRejectedValueOnce({
          code: "service_zone.closed",
          zoneId: "zone-bar",
          closedZoneName: "Bar",
          closesAt: "22:00",
          ...(verb === null
            ? {}
            : {
                lateSend: {
                  ...BREAKFAST_ENDED,
                  menus: [{ menuId: BREAKFAST_MENU.id, closedMenuPeriodName: "Breakfast" }],
                },
              }),
        })
        .mockResolvedValue({ id: "wo-new", orderNumber: 7, serviceMode: "ticket_then_pay" });
      const mountBasket = verb === null ? counterBasket : lateCounter;
      const el = await mountBasket(parking({ parkOrder }), options);
      counterMenus = { ...counterMenus, service: { ...counterMenus.service, zoneOpen: false } };
      await poll(el);
      await act(el);

      expect(heading(el)).toBe("Bar closed at 22:00");
      expect(windowOf(el)!.shadowRoot!.textContent!.includes("Breakfast has ended")).toBe(
        verb !== null,
      );
      expect(agreedText(el)).toBe(verb === null ? "Continue" : `Station agreed — ${verb}`);
      expect(parkOrder).toHaveBeenCalledOnce();
      expect(api.placeOrder).not.toHaveBeenCalled();
      await choose(el, "data-late-agreed");
      expect(parkOrder.mock.calls[1]).toEqual([
        {
          ...parkOrder.mock.calls[0]![0],
          closedZoneId: "zone-bar",
          ...(verb === null ? {} : { lateSend: BREAKFAST_CONFIRMED }),
        },
      ]);
      expect(api.placeOrder).toHaveBeenCalledTimes(act === place ? 1 : 0);
    },
  );

  it("keeps the confirmation on the Place it repeats after a menu version change", async () => {
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce(VERSION_CHANGED)
      .mockResolvedValue({ id: "wo-new", orderNumber: 7 });
    const el = await lateCounter(parking({ parkOrder }), PLACE);
    await place(el);

    await confirmLateSheet(el);

    expect(windowOf(el)).toBeNull();
    expect(parkedLateSends()).toEqual([BREAKFAST_CONFIRMED, BREAKFAST_CONFIRMED]);
    expect(api.placeOrder).toHaveBeenCalledOnce();
  });

  it("keeps the confirmation on the Place it repeats after the dead-ends question", async () => {
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "route.station_inactive", status: 409 })
      .mockResolvedValue({ id: "wo-new", orderNumber: 7 });
    const el = await lateCounter(parking({ parkOrder }), PLACE);
    await place(el);

    await confirmLateSheet(el);

    expect(parkedLateSends()).toEqual([BREAKFAST_CONFIRMED, BREAKFAST_CONFIRMED]);
    expect(api.placeOrder).toHaveBeenCalledOnce();
  });

  it("asks for a manager on Place, and parks again with their PIN", async () => {
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockResolvedValue({ id: "wo-new", orderNumber: 7 });
    const el = await lateCounter(
      parking({ parkOrder, serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]) }),
      PLACE,
    );
    await place(el);
    await confirmLateSheet(el);

    expect(approverShown(el)).toBe("Choose who approves");
    await authorize(el, "0123");

    expect(parkedLateSends()).toEqual([
      BREAKFAST_CONFIRMED,
      { ...BREAKFAST_CONFIRMED, override: { personId: MARTA.personId, pin: "0123" } },
    ]);
    expect(api.placeOrder).toHaveBeenCalledOnce();
    expect(approval(el)).toBeNull();
  });

  const STORED_OMELETTE_ENDED = { ...BREAKFAST_ENDED, workingOrderLineIds: ["wol-omelette"] };
  const placedLateSends = () => api.placeOrder!.mock.calls.map((call) => call[2]);
  const removeText = (el: TillApp) =>
    windowOf(el)!.shadowRoot!.querySelector("[data-late-remove]")!.textContent!.trim();
  const storedLines = (el: TillApp) =>
    counterScreen(el).store.lines.map((line) => [line.product.name, line.workingOrderLineId]);

  it("lists a parked dish Place's refusal names by its line, and places it once the station agreed", async () => {
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce(STORED_OMELETTE_ENDED)
      .mockResolvedValue({ id: "wo-1", status: "placed" });
    const el = await counterBasket(parking({ placeOrder }), { ...PLACE, products: [], held: true });
    await place(el);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(agreedText(el)).toBe("Station agreed — send");
    expect(removeText(el)).toBe("Don't send them");

    await choose(el, "data-late-agreed");

    expect(placedLateSends()).toEqual([undefined, BREAKFAST_CONFIRMED]);
    expect(windowOf(el)).toBeNull();
    expect(errorLine(el)).toBe("");
  });

  it("removes a new marked dish on Remove them, then leaves the parked dish on the order unsent on Don't send them", async () => {
    const placeOrder = vi.fn().mockRejectedValue(STORED_OMELETTE_ENDED);
    const el = await lateCounter(parking({ placeOrder }), {
      ...PLACE,
      products: ["Omelette"],
      held: true,
    });
    await place(el);
    expect(
      windowOf(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        "wt-choice-tile[data-late-remove]",
      )?.label,
    ).toBe("Remove it");
    await choose(el, "data-late-remove");

    expect(storedLines(el)).toEqual([["Omelette", "wol-omelette"]]);
    expect(placeOrder).not.toHaveBeenCalled();

    await place(el);
    expect(windowDishes(el)).toEqual(["Omelette"]);
    await choose(el, "data-late-remove");

    expect(windowOf(el)).toBeNull();
    expect(storedLines(el)).toEqual([["Omelette", "wol-omelette"]]);
    expect(placedLateSends()).toEqual([undefined]);
    expect(errorLine(el)).toBe("");
  });

  it("asks for a manager when Place's refusal of a parked dish needs one, and places again with their PIN", async () => {
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce(STORED_OMELETTE_ENDED)
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockResolvedValue({ id: "wo-1", status: "placed" });
    const el = await counterBasket(
      parking({ placeOrder, serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]) }),
      { ...PLACE, products: [], held: true },
    );
    await place(el);
    await choose(el, "data-late-agreed");

    expect(approverShown(el)).toBe("Choose who approves");
    await authorize(el, "0123");

    expect(placedLateSends()).toEqual([
      undefined,
      BREAKFAST_CONFIRMED,
      { ...BREAKFAST_CONFIRMED, override: { personId: MARTA.personId, pin: "0123" } },
    ]);
    expect(approval(el)).toBeNull();
  });

  it("asks about the marked dish before saving anything, offering to save", async () => {
    const el = await lateCounter(parking());
    await park(el);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(agreedText(el)).toBe("Station agreed — save");
    expect(api.parkOrder).not.toHaveBeenCalled();
  });

  it("parks with the ended menu once the kitchen agreed", async () => {
    const el = await lateCounter(parking());
    await park(el);

    await choose(el, "data-late-agreed");

    expect(parkedLateSends()).toEqual([BREAKFAST_CONFIRMED]);
    expect(windowOf(el)).toBeNull();
    expect(counterNames(el)).toEqual([]);
  });

  it("saves a retrieved order with the ended menu when leaving", async () => {
    const el = await lateCounter(parking(), { products: ["Omelette"], held: true });
    await park(el);

    expect(agreedText(el)).toBe("Station agreed — save");
    await choose(el, "data-late-agreed");

    expect(savedLateSends()).toEqual([BREAKFAST_CONFIRMED]);
  });

  it("keeps the confirmation when it saves again after a menu version change", async () => {
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce(VERSION_CHANGED)
      .mockResolvedValue({ id: "wo-new", orderNumber: 7 });
    const el = await lateCounter(parking({ parkOrder }));
    await park(el);

    await choose(el, "data-late-agreed");

    expect(windowOf(el)).toBeNull();
    expect(parkedLateSends()).toEqual([BREAKFAST_CONFIRMED, BREAKFAST_CONFIRMED]);
  });

  it("keeps the confirmation when it saves again after the dead-ends question", async () => {
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "route.station_inactive", status: 409 })
      .mockResolvedValue({ id: "wo-new", orderNumber: 7 });
    const el = await lateCounter(parking({ parkOrder }));
    await park(el);

    await choose(el, "data-late-agreed");

    expect(parkedLateSends()).toEqual([BREAKFAST_CONFIRMED, BREAKFAST_CONFIRMED]);
  });

  it("opens the window when saving fails because of a dish the till had not marked", async () => {
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce(BREAKFAST_ENDED)
      .mockResolvedValue({ id: "wo-new", orderNumber: 7 });
    const el = await counterBasket(parking({ parkOrder }));
    await park(el);

    expect(windowDishes(el)).toEqual(["Omelette"]);
    expect(agreedText(el)).toBe("Station agreed — save");

    await choose(el, "data-late-agreed");

    expect(parkedLateSends()).toEqual([undefined, BREAKFAST_CONFIRMED]);
  });

  it("takes the marked dish out of the basket on Remove them and parks nothing", async () => {
    const el = await lateCounter(parking());
    await park(el);

    await choose(el, "data-late-remove");

    expect(counterNames(el)).toEqual(["Coffee"]);
    expect(api.parkOrder).not.toHaveBeenCalled();
  });

  it("asks for a manager when saving, and tries again with their PIN", async () => {
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockResolvedValue({ id: "wo-new", orderNumber: 7 });
    const el = await lateCounter(
      parking({ parkOrder, serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]) }),
    );
    await park(el);
    await choose(el, "data-late-agreed");

    expect(approverShown(el)).toBe("Choose who approves");
    await authorize(el, "0123");

    expect(parkedLateSends()).toEqual([
      BREAKFAST_CONFIRMED,
      { ...BREAKFAST_CONFIRMED, override: { personId: MARTA.personId, pin: "0123" } },
    ]);
    expect(approval(el)).toBeNull();
    expect(counterNames(el)).toEqual([]);
  });

  it("keeps the dialog open on a wrong PIN when saving", async () => {
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockRejectedValueOnce(WRONG_PIN)
      .mockResolvedValue({ id: "wo-new", orderNumber: 7 });
    const el = await lateCounter(
      parking({ parkOrder, serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]) }),
    );
    await park(el);
    await choose(el, "data-late-agreed");
    await authorize(el, "0123");

    expect(approval(el)).not.toBeNull();
    expect(shownRefusal(approval(el)!)).toBe("Wrong PIN.");
    expect(parkOrder).toHaveBeenCalledTimes(2);
  });
});

describe("late-send prompts belong to the table visit", () => {
  async function leave(el: TillApp) {
    emit(el.shadowRoot!.querySelector("till-table-order-screen")!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el, 6);
    expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  }

  it("closes the late-send window when leaving the table", async () => {
    const el = await lateTable();
    await act(el, "send-all");
    expect(windowOf(el)).not.toBeNull();
    await leave(el);
    expect(windowOf(el)).toBeNull();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("closes the manager PIN when leaving the table", async () => {
    const el = await managerAsked();
    await leave(el);
    expect(approval(el)).toBeNull();
    expect(submissions()).toHaveLength(1);
  });

  it("does not open a late refusal after leaving the table", async () => {
    let refuse!: (error: unknown) => void;
    const held = new Promise<never>((_resolve, reject) => (refuse = reject));
    const el = await breakfastTable({ submitDraft: vi.fn(() => held) });
    await act(el, "send-all");
    expect(api.submitDraft).toHaveBeenCalledOnce();
    await leave(el);
    refuse(
      refusal(
        [{ menuId: BREAKFAST_MENU.id, periodName: "Breakfast" }],
        [offerId(BREAKFAST_MENU, "Omelette")],
      ),
    );
    await flush(el, 6);
    expect(windowOf(el)).toBeNull();
    expect(approval(el)).toBeNull();
  });

  it("does not open a manager PIN whose people read outlives the table", async () => {
    let answer!: (people: (typeof MARTA)[]) => void;
    const held = new Promise<(typeof MARTA)[]>((resolve) => (answer = resolve));
    const el = await lateTable({
      submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce(MANAGER_NEEDED),
      serviceDayAuthorizers: vi.fn(() => held),
    });
    await act(el, "send-all");
    await agreeAndSend(el);
    expect(api.serviceDayAuthorizers).toHaveBeenCalledOnce();
    await leave(el);
    answer([MARTA]);
    await flush(el, 6);
    expect(approval(el)).toBeNull();
    expect(windowOf(el)).toBeNull();
  });
});

it.each(["late-send window", "manager PIN"])(
  "closes the %s when a handheld switches away from its table",
  async (kind) => {
    const el = await lateTable(
      {
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Handheld",
          formFactor: "pos",
        }),
        submitDraft: vi.fn(drafts.submitDraft).mockRejectedValueOnce(MANAGER_NEEDED),
        serviceDayAuthorizers: vi.fn().mockResolvedValue([MARTA]),
      },
      true,
    );
    expect(
      el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!.handheld,
    ).toBe(true);
    await act(el, "send-all");
    if (kind === "manager PIN") {
      await agreeAndSend(el);
      expect(approval(el)).not.toBeNull();
    } else expect(windowOf(el)).not.toBeNull();
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el, 6);
    expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
    expect(windowOf(el)).toBeNull();
    expect(approval(el)).toBeNull();
  },
);

describe("extras added to a sent dish after its period", () => {
  /** Table 2's Omelette, sent at Breakfast; Lunch is running now. */
  const sentOmelette = {
    id: "line-omelette",
    groupId: null,
    lineNo: 1,
    productId: "Omelette",
    name: "Omelette",
    quantity: "1",
    unitPriceGross: "3.00",
    servedAt: null,
    courseId: null,
    sentAt: "2026-10-12T09:00:00.000Z",
    firedAt: null,
    state: null,
    note: null,
    listId: null,
    menuItemId: offerId(BREAKFAST_MENU, "Omelette"),
    parentProductId: null,
  };
  const bacon = [{ listId: "list-extras", picks: [{ productId: "p-bacon", quantity: 1 }] }];
  const SAVED = { revision: 3, party: { id: "party-a", revision: 1 } };

  /** The Omelette's offer, which lists Bacon among its extras. */
  const extrasOffered: TillMenuOffer["offeredModifiers"] = burger
    .offeredModifiers!.filter((list) => list.kind === "extras")
    .map((list) => ({
      ...list,
      items: list.items.map((item) => ({
        ...item,
        image: null,
        available: true,
        maxQuantity: 1,
        preselected: false,
      })),
    }));

  /** The same extras list with Cheese after Bacon. */
  const withCheese: TillMenuOffer["offeredModifiers"] = extrasOffered.map((list) =>
    list.kind === "extras"
      ? {
          ...list,
          items: [
            ...list.items,
            {
              ...list.items[0]!,
              presentation: { ...list.items[0]!.presentation, name: "Cheese" },
              productId: "p-cheese",
              name: "Cheese",
              preselected: false,
            },
          ],
        }
      : list,
  );

  async function sentTable(
    updateOrderLine: ReturnType<typeof vi.fn>,
    rows: unknown[] = [sentOmelette],
    {
      omeletteOffered = true,
      lists = extrasOffered,
    }: { omeletteOffered?: boolean; lists?: TillMenuOffer["offeredModifiers"] } = {},
  ): Promise<TillApp> {
    current = menu("lunch");
    current.offers = current.offers.flatMap((each) =>
      each.id !== offerId(BREAKFAST_MENU, "Omelette")
        ? [each]
        : omeletteOffered
          ? [{ ...each, offeredModifiers: lists }]
          : [],
    );
    const { el } = await mountApp({
      updateOrderLine,
      getTabLines: vi.fn().mockResolvedValue({ lines: rows, revision: 2 }),
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "t2",
      seated: true,
    });
    await flush(el, 6);
    return el;
  }

  /** Change dish on the sent Omelette, adding bacon. */
  async function addBacon(el: TillApp): Promise<void> {
    const order = el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!;
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Omelette",
      patch: { note: null, portionLineNos: [], extras: bacon },
      revision: 2,
      expectedEdit: order.billEdit,
      saleLine: {
        menuItemId: offerId(BREAKFAST_MENU, "Omelette"),
        quantity: "1",
        options: [],
        extras: bacon,
      },
    });
    await flush(el, 6);
  }

  it("retries a higher quantity only after staff confirm the closed zone", async () => {
    const updateOrderLine = vi
      .fn()
      .mockRejectedValueOnce({
        code: "service_zone.closed",
        zoneId: "zone-dining-room",
        closedZoneName: "Terrace",
        closesAt: "22:00",
      })
      .mockResolvedValueOnce(SAVED);
    const el = await sentTable(updateOrderLine);
    const order = el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!;
    const patch = { portionLineNos: [], quantity: "2" };
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Omelette",
      patch,
      revision: 2,
      expectedEdit: order.billEdit,
    });
    await flush(el, 6);
    expect(heading(el)).toBe("Terrace closed at 22:00");
    expect(updateOrderLine).toHaveBeenCalledOnce();
    await choose(el, "data-late-agreed");
    expect(updateOrderLine.mock.calls[1]).toEqual([
      ...updateOrderLine.mock.calls[0]!,
      "zone-dining-room",
    ]);
  });

  it("opens the window naming the period, and Kitchen agreed saves the extra with the refused menu", async () => {
    const updateOrderLine = vi
      .fn()
      .mockRejectedValueOnce(BREAKFAST_ENDED)
      .mockResolvedValueOnce(SAVED);
    const el = await sentTable(updateOrderLine);

    await addBacon(el);

    expect(windowDishes(el)).toEqual(["Omelette + Bacon"]);
    expect(heading(el)).toBe("Breakfast has ended");
    expect(buttonText(el, "data-late-remove")).toBe("Don't add them");
    expect(buttonText(el, "data-late-agreed")).toBe("Station agreed — send");
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
    expect(updateOrderLine.mock.calls[0]![5]).toBeUndefined();

    await choose(el, "data-late-agreed");

    expect(windowOf(el)).toBeNull();
    expect(updateOrderLine).toHaveBeenCalledTimes(2);
    expect(updateOrderLine.mock.calls[1]![2]).toEqual({
      note: null,
      portionLineNos: [],
      extras: bacon,
    });
    expect(updateOrderLine.mock.calls[1]![5]).toEqual({ menuIds: [BREAKFAST_MENU.id] });
    expect(appRefusal(el)?.textContent?.trim()).not.toBe(codeMessage("menu_period.ended"));
  });

  it("asks for a manager's PIN on the retry when the department needs one", async () => {
    const updateOrderLine = vi
      .fn()
      .mockRejectedValueOnce(BREAKFAST_ENDED)
      .mockRejectedValueOnce(MANAGER_NEEDED)
      .mockResolvedValueOnce(SAVED);
    const el = await sentTable(updateOrderLine);
    api.serviceDayAuthorizers = vi.fn().mockResolvedValue([MARTA]);
    await addBacon(el);
    await choose(el, "data-late-agreed");
    await vi.waitFor(() => expect(approval(el)).not.toBeNull());

    await authorize(el, "0123");

    expect(updateOrderLine.mock.calls.map((call) => call[5])).toEqual([
      undefined,
      { menuIds: [BREAKFAST_MENU.id] },
      { menuIds: [BREAKFAST_MENU.id], override: { personId: MARTA.personId, pin: "0123" } },
    ]);
    expect(approval(el)).toBeNull();
  });

  it("names the dish and its extras and offers both choices in Spanish", async () => {
    const el = await sentTable(vi.fn().mockRejectedValueOnce(BREAKFAST_ENDED));
    setLocale("es-ES");
    await addBacon(el);

    expect(windowDishes(el)).toEqual(["Omelette + Bacon"]);
    expect(buttonText(el, "data-late-remove")).toBe("No añadirlos");
    expect(buttonText(el, "data-late-agreed")).toBe("La estación acepta — enviar");
  });

  const sentCheese = {
    ...sentOmelette,
    id: "line-cheese",
    lineNo: 2,
    productId: "p-cheese",
    name: "Cheese",
    unitPriceGross: "1.00",
    listId: "list-extras",
    menuItemId: null,
    parentLineNo: 1,
    parentProductId: "Omelette",
  };

  async function pickExtras(el: TillApp, productIds: string[]): Promise<void> {
    const order = el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!;
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Omelette",
      patch: {
        note: null,
        portionLineNos: [],
        options: [],
        extras: [
          {
            listId: "list-extras",
            picks: productIds.map((productId) => ({ productId, quantity: 1 })),
          },
        ],
      },
      revision: 2,
      expectedEdit: order.billEdit,
    });
    await flush(el, 6);
  }

  it("lists only the extra the dish does not already carry", async () => {
    const el = await sentTable(
      vi.fn().mockRejectedValueOnce(BREAKFAST_ENDED),
      [sentOmelette, sentCheese],
      { lists: withCheese },
    );

    await pickExtras(el, ["p-cheese", "p-bacon"]);

    expect(windowDishes(el)).toEqual(["Omelette + Bacon"]);
  });

  it("takes back only the extra on Don't add them: the sent dish stays and nothing is sent again", async () => {
    const updateOrderLine = vi.fn().mockRejectedValueOnce(BREAKFAST_ENDED);
    const el = await sentTable(updateOrderLine);
    await addBacon(el);
    const reads = api.getTabLines!.mock.calls.length;

    await choose(el, "data-late-remove");

    expect(windowOf(el)).toBeNull();
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
    expect(api.getTabLines!.mock.calls.length).toBeGreaterThan(reads);
    expect(screen(el).textContent).toContain("Omelette");
    expect(screen(el).textContent).not.toContain("bacon");
    expect(appRefusal(el)?.textContent?.trim() ?? "").toBe("");
  });
});

/** Mounts the till under `phase` and signs in, and returns how to open table 2: its menu browser,
 * once drawn. */
async function signedIn(phase: "lunch" | "after", overrides: Record<string, unknown>) {
  current = menu(phase);
  const { el } = await mountApp(overrides);
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
  const openTable = async () => {
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "t2",
      seated: true,
    });
    await flush(el, 6);
    return screen(el).querySelector<HTMLElement & { store: WorkingOrderStore }>(
      "till-menu-browser",
    )!;
  };
  return { el, openTable };
}

describe("a dish whose station has stopped taking orders", () => {
  /** Last orders in which `dish` of `of` stops at Kitchen `stopsIn` from the first read. */
  /** `now`: the box's time when it answers, in ms. `ownStop`: whether that is Kitchen's own stop. */
  function stopping(of: Menu, dish: string, stopsIn: number, now = Date.now(), ownStop = true) {
    const at = (ms: number) => new Date(now + ms).toISOString();
    const stopsAt = at(stopsIn);
    const menuItemId = offerId(of, dish);
    return vi.fn(async () => ({
      stations: [{ id: "st-kitchen", name: "Kitchen" }],
      menus: [{ menuId: of.id, periodName: of.name, ended: false, until: null }],
      dishes: [{ menuId: of.id, menuItemId, stopsAt, stationId: "st-kitchen" }].map((row) => ({
        ...row,
        ownStop,
        noPreparation: false,
      })),
      now: at(0),
      timeZone: VENUE_ZONE,
    }));
  }

  /** Mounts the till, its Steak stopping at Kitchen `stopsIn` from now (a minute ago by default),
   * and returns how to open table 2. */
  async function withSteakStopped(stopsIn = -60_000, now?: number, ownStop?: boolean) {
    return signedIn("lunch", { lastOrders: stopping(LUNCH, "Steak", stopsIn, now, ownStop) });
  }

  it("is added at a tap, and its row in the New order says the station closed", async () => {
    const { el, openTable } = await withSteakStopped();
    const browser = await openTable();
    store = browser.store;
    const steak = [...browser.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].find(
      (tile) => tile.querySelector(".name")?.textContent?.trim() === "Steak",
    )!;
    expect(steak.dataset.lastOrders).toBe("stopped");

    await userEvent.click(steak);
    await flush(el);

    expect(names()).toEqual(["Steak"]);
    await showView(
      el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!,
      "order",
      { ifShown: true, scripted: true },
    );
    const marks = [
      ...screen(el)
        .querySelector("till-basket")!
        .shadowRoot!.querySelectorAll<HTMLElement>("[data-period-ended]"),
    ];
    expect(marks.map((mark) => mark.textContent!.replace(/\s+/g, " ").trim())).toEqual([
      "⚠ Kitchen closed",
    ]);
  });

  it("keeps the row's warning when the table is opened again", async () => {
    const { openTable } = await withSteakStopped();
    (await openTable()).store.addProduct(menuOfferToTillProduct(offer(LUNCH, "Steak"), "v1"), "1");
    await vi.waitFor(() => expect(api.saveDraft).toHaveBeenCalled(), {
      timeout: DRAFT_SAVE_DELAY_MS * 5,
    });

    const reopened = (await openTable()).store;

    expect(reopened.lines.map((line) => line.endedPeriod)).toEqual([
      {
        menuId: LUNCH.id,
        periodName: "Lunch",
        station: "Kitchen",
        stationId: "st-kitchen",
        stopped: { at: expect.any(Number), timeZone: VENUE_ZONE },
      },
    ]);
  });

  it("shows the stopped dish before Send and carries the station in the agreement", async () => {
    const { el, openTable } = await withSteakStopped(-60_000, Date.parse(VENUE_STOP) + 60_000);
    store = (await openTable()).store;
    store.addProduct(menuOfferToTillProduct(offer(LUNCH, "Steak"), "v1"), "1");
    expect(clockTime(store.lines[0]!.endedPeriod!.stopped!.at)).not.toBe("14:45");
    await flush(el);

    await act(el, "send-all");

    expect(windowDishes(el)).toEqual(["Steak"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
    await agreeAndSend(el);
    expect(submissions().map((each) => each.lateSend)).toEqual([
      { menuIds: [LUNCH.id], stationIds: ["st-kitchen"] },
    ]);
  });

  it("asks Kitchen without a time when the Steak stopped for another reason than Kitchen's own last orders", async () => {
    const { el, openTable } = await withSteakStopped(-60_000, undefined, false);
    store = (await openTable()).store;
    store.addProduct(menuOfferToTillProduct(offer(LUNCH, "Steak"), "v1"), "1");
    await flush(el);

    await act(el, "send-all");

    expect(windowOf(el)!.shadowRoot!.querySelector("h3.closed")!.textContent).toContain(
      "Kitchen closed",
    );
    await agreeAndSend(el);
    expect(submissions().map((each) => each.lateSend)).toEqual([
      { menuIds: [LUNCH.id], stationIds: ["st-kitchen"] },
    ]);
  });

  it("marks a dish already in the New order when its stop passes", async () => {
    const { openTable } = await withSteakStopped(2_500);
    const draft = (await openTable()).store;
    draft.addProduct(menuOfferToTillProduct(offer(LUNCH, "Steak"), "v1"), "1");
    const stations = () => draft.lines.map((line) => line.endedPeriod?.station);
    expect(stations()).toEqual([undefined]);

    await vi.waitFor(() => expect(stations()).toEqual(["Kitchen"]), { timeout: 4_000 });
  });

  it("marks a dish already in the Counter's basket when its stop passes", async () => {
    const el = await counterBasket(
      { lastOrders: stopping(BREAKFAST_MENU, "Omelette", 2_500) },
      { products: ["Omelette"] },
    );
    const stations = () => counterScreen(el).store.lines.map((line) => line.endedPeriod?.station);
    expect(stations()).toEqual([undefined]);

    await vi.waitFor(() => expect(stations()).toEqual(["Kitchen"]), { timeout: 4_000 });
  });

  /** The box's refusal of `dish` of `of`, naming Bar where the till's read named Kitchen. */
  const barRefusal = (of: Menu, dish: string) => ({
    ...refusal([{ menuId: of.id, periodName: of.name }], [offerId(of, dish)]),
    stations: [
      {
        stationId: "st-bar",
        name: "Bar",
        stoppedAt: new Date().toISOString(),
        menuItemIds: [offerId(of, dish)],
      },
    ],
  });

  it("sends once the box names another station, keeping the till's agreed station, without asking it again", async () => {
    const { el, openTable } = await withSteakStopped();
    store = (await openTable()).store;
    store.addProduct(menuOfferToTillProduct(offer(LUNCH, "Steak"), "v1"), "1");
    await flush(el);
    api.submitDraft!.mockRejectedValueOnce(barRefusal(LUNCH, "Steak"));

    await act(el, "send-all");
    await agreeAndSend(el);
    expect(heading(el)).toMatch(/^Bar closed at /);
    await choose(el, "data-late-agreed");

    expect({
      prompt: windowOf(el) === null ? null : heading(el),
      lateSends: submissions().map((each) => each.lateSend),
    }).toEqual({
      prompt: null,
      lateSends: [
        { menuIds: [LUNCH.id], stationIds: ["st-kitchen"] },
        { menuIds: [LUNCH.id], stationIds: ["st-kitchen", "st-bar"] },
      ],
    });
  });

  it("pays at the Counter once the box names another station, without asking the till's again", async () => {
    const recordSale = vi
      .fn()
      .mockRejectedValueOnce(barRefusal(BREAKFAST_MENU, "Omelette"))
      .mockResolvedValue(saleResult);
    const el = await counterBasket(
      { lastOrders: stopping(BREAKFAST_MENU, "Omelette", -60_000), recordSale },
      { products: ["Omelette"] },
    );
    await vi.waitFor(() =>
      expect(counterScreen(el).store.lines.map((line) => line.endedPeriod?.station)).toEqual([
        "Kitchen",
      ]),
    );
    emit(counterScreen(el), "confirm-payment", CASH);
    await flush(el, 6);

    await choose(el, "data-late-agreed");
    await choose(el, "data-late-agreed");

    expect({
      prompt: windowOf(el) === null ? null : heading(el),
      lateSends: recordSale.mock.calls.map((call) => call[10]),
    }).toEqual({
      prompt: null,
      lateSends: [
        { menuIds: [BREAKFAST_MENU.id], stationIds: ["st-kitchen"] },
        { menuIds: [BREAKFAST_MENU.id], stationIds: ["st-kitchen", "st-bar"] },
      ],
    });
  });
});

describe("an ended menu still offered to a table that ordered during its period", () => {
  /** Last orders read in which `of` ended and offers its dishes until `until` from `from`; each of
   * `stops` stops at Kitchen that far from `from`. `running` is also answered, as still on. Without
   * `from`, times count from when the read is answered. */
  function endedRead(
    of: Menu,
    until: number,
    stops: Record<string, number>,
    running?: Menu,
    from?: number,
  ) {
    const at = (ms: number) => new Date((from ?? Date.now()) + ms).toISOString();
    return vi.fn(async () => ({
      stations: [{ id: "st-kitchen", name: "Kitchen" }],
      menus: [
        ...(running === undefined
          ? []
          : [{ menuId: running.id, periodName: running.name, ended: false, until: null }]),
        { menuId: of.id, periodName: of.name, ended: true, until: at(until) },
      ],
      dishes: Object.entries(stops).map(([dish, stopsIn]) => ({
        menuId: of.id,
        menuItemId: offerId(of, dish),
        stopsAt: at(stopsIn),
        stationId: "st-kitchen",
        noPreparation: false,
      })),
      now: at(0),
    }));
  }

  const switcherOf = (root: ParentNode) =>
    root.querySelector<TillMenuSwitcher>("till-menu-switcher")!;
  const rowNames = (switcher: TillMenuSwitcher) =>
    menuBoxRows(switcher).map((row) =>
      row.querySelector("[data-menu-row-name]")!.textContent!.trim(),
    );
  const tileNames = (browser: HTMLElement) =>
    [...browser.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].map((tile) =>
      tile.querySelector(".name")!.textContent!.trim(),
    );

  it("lists it after the running menu, and adds its dish still on sale to the New order", async () => {
    const from = Date.now();
    const lastOrders = endedRead(
      BREAKFAST_MENU,
      40 * 60_000,
      { Omelette: 40 * 60_000, Coffee: -5 * 60_000 },
      LUNCH,
      from,
    );
    const { el, openTable } = await signedIn("lunch", { lastOrders });
    const browser = await openTable();
    store = browser.store;
    const until = clockTime(from + 40 * 60_000);
    const switcher = switcherOf(screen(el));
    await openMenuBox(switcher);
    expect(rowNames(switcher)).toEqual(["Lunch", `Breakfast menu, until ${until}`]);

    await userEvent.click(menuBoxRows(switcher)[1]!);
    await flush(el);
    expect(menuBoxName(switcher)).toBe("Breakfast menu");
    expect(tileNames(browser)).toEqual(["Omelette", "Custom item"]);
    await userEvent.click(browser.shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!);
    await flush(el);

    expect(names()).toEqual(["Omelette"]);
  });

  /** Breakfast ended and offered until 2.5 seconds from now, its Omelette stopping then. */
  const endingSoon = () =>
    endedRead(BREAKFAST_MENU, 2_500, { Omelette: 2_500, Coffee: -5 * 60_000 }, LUNCH);

  const breakfastRow = (switcher: TillMenuSwitcher) =>
    menuBoxRows(switcher).find((row) =>
      row.querySelector("[data-menu-row-name]")!.textContent!.trim().startsWith("Breakfast menu"),
    )!;

  it("goes back to the running menu when the chosen ended menu stops being offered", async () => {
    const { el, openTable } = await signedIn("lunch", { lastOrders: endingSoon() });
    const browser = await openTable();
    const switcher = switcherOf(screen(el));
    await switcher.updateComplete;
    breakfastRow(switcher).click();
    await flush(el);
    expect(menuBoxName(switcher)).toBe("Breakfast menu");

    await vi.waitFor(() => expect(menuBoxName(switcher)).toBe("Lunch"), { timeout: 4_000 });
    await flush(el);
    expect(tileNames(browser)).toEqual(["Steak", "Coffee", "Custom item"]);
  });

  it("goes back to the running menu at the Counter when the chosen ended menu stops being offered", async () => {
    const el = await counterBasket(
      {
        lastOrders: endingSoon(),
        listDefaultZoneOffers: vi.fn(async () => menu("lunch", "zone-bar", "prepay")),
        listZoneOffers: vi.fn(async () => menu("lunch", "zone-bar", "prepay")),
        menuState: vi.fn(async () => polled(menu("lunch", "zone-bar", "prepay"))),
      },
      { products: [] },
    );
    const counter = counterScreen(el);
    emit(counter.shadowRoot!.querySelector("till-counter-floor")!, "counter-new-order");
    await flush(el);
    const switcher = switcherOf(counter.shadowRoot!);
    await switcher.updateComplete;
    breakfastRow(switcher).click();
    await flush(el);
    expect(menuBoxName(switcher)).toBe("Breakfast menu");

    await vi.waitFor(() => expect(menuBoxName(switcher)).toBe("Lunch"), { timeout: 4_000 });
  });

  it("is not listed to a table whose last orders name only the running menu", async () => {
    const { el, openTable } = await signedIn("lunch", {
      lastOrders: vi.fn(async () => ({
        stations: [],
        menus: [{ menuId: LUNCH.id, periodName: "Lunch", ended: false, until: null }],
        dishes: [],
        now: new Date().toISOString(),
      })),
    });
    await openTable();
    const switcher = switcherOf(screen(el));
    await openMenuBox(switcher);

    expect(rowNames(switcher)).toEqual(["Lunch"]);
  });

  it("is browsed with no period running: the only menu listed, its stopped dish gone", async () => {
    const from = Date.now();
    const lastOrders = endedRead(
      LUNCH,
      30 * 60_000,
      { Steak: 30 * 60_000, Coffee: -60_000 },
      undefined,
      from,
    );
    const { el, openTable } = await signedIn("after", { lastOrders });
    const browser = await openTable();
    const until = clockTime(from + 30 * 60_000);

    expect(lastOrders).toHaveBeenCalledWith("zone-dining-room", "wo-7", expect.anything());
    expect(tileNames(browser)).toEqual(["Steak", "Custom item"]);
    const switcher = switcherOf(screen(el));
    expect(menuBoxName(switcher)).toBe("Lunch");
    await openMenuBox(switcher);
    expect(rowNames(switcher)).toEqual([`Lunch, until ${until}`]);
  });

  it("is browsed at the Counter with no period running", async () => {
    const lastOrders = endedRead(LUNCH, 30 * 60_000, { Steak: 30 * 60_000, Coffee: -60_000 });
    const el = await counterBasket(
      {
        lastOrders,
        listDefaultZoneOffers: vi.fn(async () => menu("after", "zone-bar", "prepay")),
        listZoneOffers: vi.fn(async () => menu("after", "zone-bar", "prepay")),
        menuState: vi.fn(async () => polled(menu("after", "zone-bar", "prepay"))),
      },
      { products: [] },
    );
    const counter = counterScreen(el);
    emit(counter.shadowRoot!.querySelector("till-counter-floor")!, "counter-new-order");
    await flush(el);

    expect(lastOrders).toHaveBeenCalledWith("zone-bar", counter.store.id, expect.anything());
    const browser = counter.shadowRoot!.querySelector<HTMLElement>("till-menu-browser")!;
    expect(tileNames(browser)).toEqual(["Steak", "Custom item"]);
    expect(menuBoxName(switcherOf(counter.shadowRoot!))).toBe("Lunch");
  });

  /** Types `text` into the browser's search; each results heading with its tiles' names. */
  async function searched(el: TillApp, browser: HTMLElement, text: string) {
    const input = browser
      .shadowRoot!.querySelector("wt-input")!
      .shadowRoot!.querySelector("input")!;
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await flush(el);
    return [...browser.shadowRoot!.querySelectorAll('[data-region="results"] section > h3')].map(
      (heading) => [
        heading.textContent!.trim(),
        [...heading.parentElement!.querySelectorAll("wt-button.tile .name")].map((name) =>
          name.textContent!.trim(),
        ),
      ],
    );
  }
  const resultTile = (browser: HTMLElement, name: string) =>
    [
      ...browser.shadowRoot!.querySelectorAll<HTMLElement>(
        '[data-region="results"] wt-button.tile',
      ),
    ].find((tile) => tile.querySelector(".name")!.textContent!.trim() === name)!;
  /** Breakfast ended a minute ago with all its dishes, Lunch running. */
  const allStopped = () =>
    endedRead(BREAKFAST_MENU, -60_000, { Omelette: -60_000, Coffee: -5 * 60_000 }, LUNCH);

  it("finds a stopped dish of a period whose every dish has stopped, and adds it at a tap", async () => {
    const { el, openTable } = await signedIn("lunch", { lastOrders: allStopped() });
    const browser = await openTable();
    store = browser.store;

    expect(await searched(el, browser, "Omelette")).toEqual([
      ["Lunch (this menu)", []],
      ["Breakfast menu", ["Omelette"]],
    ]);
    expect(resultTile(browser, "Omelette").dataset.lastOrders).toBe("stopped");
    await userEvent.click(resultTile(browser, "Omelette"));
    await flush(el);

    expect(names()).toEqual(["Omelette"]);
    const switcher = switcherOf(screen(el));
    await openMenuBox(switcher);
    expect(rowNames(switcher)).toEqual(["Lunch"]);
  });

  it("finds and adds such a dish at the Counter", async () => {
    const lastOrders = allStopped();
    const el = await counterBasket(
      {
        lastOrders,
        listDefaultZoneOffers: vi.fn(async () => menu("lunch", "zone-bar", "prepay")),
        listZoneOffers: vi.fn(async () => menu("lunch", "zone-bar", "prepay")),
        menuState: vi.fn(async () => polled(menu("lunch", "zone-bar", "prepay"))),
      },
      { products: [] },
    );
    const counter = counterScreen(el);
    emit(counter.shadowRoot!.querySelector("till-counter-floor")!, "counter-new-order");
    await flush(el);
    const browser = counter.shadowRoot!.querySelector<HTMLElement>("till-menu-browser")!;

    expect(lastOrders).toHaveBeenCalledWith("zone-bar", counter.store.id, expect.anything());
    expect(await searched(el, browser, "Omelette")).toEqual([
      ["Lunch (this menu)", []],
      ["Breakfast menu", ["Omelette"]],
    ]);
    resultTile(browser, "Omelette").click();
    await flush(el);

    expect(counterNames(el)).toEqual(["Omelette"]);
  });

  it("keeps the closed view with no period running once every ended dish has stopped", async () => {
    const lastOrders = endedRead(LUNCH, -60_000, { Steak: -60_000, Coffee: -5 * 60_000 });
    const { el, openTable } = await signedIn("after", { lastOrders });
    await openTable();

    expect(lastOrders).toHaveBeenCalledWith("zone-dining-room", "wo-7", expect.anything());
    expect([
      switcherOf(screen(el)) !== null,
      screen(el).querySelector("till-menu-browser") !== null,
    ]).toEqual([true, false]);
  });

  describe("held when its period ends while the order is open", () => {
    /** Last orders read while `current` or the Counter's menus run a period: `of`'s Steak and
     * Coffee 20 minutes off; once no period runs, `after`'s answer, if any, else nothing. */
    function aroundTheEnd(of: Menu, after?: ReturnType<typeof endedRead>) {
      const at = (ms: number) => new Date(Date.now() + ms).toISOString();
      return vi.fn(async (zoneId: string) => {
        const running = (zoneId === "zone-bar" ? counterMenus : current).service.open;
        if (!running || (zoneId === "zone-bar" && counterMenus.service.periodName !== "Breakfast"))
          return after === undefined
            ? { stations: [], menus: [], dishes: [], now: at(0) }
            : after();
        return {
          stations: [{ id: "st-kitchen", name: "Kitchen" }],
          menus: [{ menuId: of.id, periodName: of.name, ended: false, until: null }],
          dishes: of.products.map((dish) => ({
            menuId: of.id,
            menuItemId: offerId(of, dish),
            stopsAt: at(20 * 60_000),
            stationId: "st-kitchen",
            noPreparation: false,
          })),
          now: at(0),
        };
      });
    }
    const line = (browser: HTMLElement) =>
      browser
        .shadowRoot!.querySelector('[data-last-orders-note="line"]')
        ?.textContent!.replace(/\s+/g, " ")
        .trim();
    const tile = (browser: HTMLElement, name: string) =>
      [...browser.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].find(
        (each) => each.querySelector(".name")!.textContent!.trim() === name,
      )!;
    const ordered = (from?: number) =>
      endedRead(LUNCH, 40 * 60_000, { Steak: -60_000, Coffee: 40 * 60_000 }, undefined, from);

    it("keeps a table's layout with its New order, says Lunch ended and marks the stopped dish", async () => {
      const { el, openTable } = await signedIn("lunch", {
        lastOrders: aroundTheEnd(LUNCH, ordered()),
      });
      const browser = await openTable();
      store = browser.store;
      store.addProduct(menuOfferToTillProduct(offer(LUNCH, "Coffee"), "v1"), "1");
      await flush(el);

      await poll(el);
      current = menu("after");
      await poll(el);
      await flush(el);

      const shown = screen(el).querySelector<HTMLElement>("till-menu-browser")!;
      expect(tileNames(shown)).toEqual(["Steak", "Coffee", "Custom item"]);
      expect(tile(shown, "Steak").dataset.lastOrders).toBe("stopped");
      expect(line(shown)).toBe("Lunch ended · Kitchen closed");
      expect(menuBoxName(switcherOf(screen(el)))).toBe("Lunch");
      expect(names()).toEqual(["Coffee"]);
    });

    it("keeps the open section and its stopped dish when the ended answer is read before the new menus", async () => {
      const mains = {
        kind: "section" as const,
        sectionId: "sec-mains",
        internalName: "mains",
        names: { en: "Mains" },
        image: null,
        color: null,
        members: [
          { kind: "product" as const, menuItemId: offerId(LUNCH, "Steak"), productId: "Steak" },
        ],
      };
      const withMains = (offers: ZoneOffers): ZoneOffers => ({
        ...offers,
        menus: offers.menus.map((each) =>
          each.id !== LUNCH.id
            ? each
            : {
                ...each,
                structure: {
                  members: [
                    mains,
                    { kind: "product", menuItemId: offerId(LUNCH, "Coffee"), productId: "Coffee" },
                  ],
                },
              },
        ),
      });
      let readNewMenus: (() => void) | undefined;
      const { el, openTable } = await signedIn("lunch", {
        lastOrders: aroundTheEnd(LUNCH, ordered()),
        listZoneOffers: vi.fn(async (zoneId: string) => {
          if (zoneId !== "zone-dining-room") return BAR;
          const read = current;
          if (!read.service.open) await new Promise<void>((resolve) => (readNewMenus = resolve));
          return read;
        }),
      });
      current = withMains(current);
      const browser = await openTable();
      store = browser.store;
      store.addProduct(menuOfferToTillProduct(offer(LUNCH, "Coffee"), "v1"), "1");
      await flush(el);
      const sectionTile = [
        ...browser.shadowRoot!.querySelectorAll<HTMLElement>('wt-button[data-kind="section"]'),
      ].find((each) => each.querySelector(".name")!.textContent!.trim() === "Mains")!;
      await userEvent.click(sectionTile);
      await flush(el);
      const opened = (shown: HTMLElement) => ({
        section: shown
          .shadowRoot!.querySelector("nav.breadcrumb [aria-current]")
          ?.textContent!.trim(),
        dishes: [...shown.shadowRoot!.querySelectorAll('[data-region="section"] .name')].map(
          (name) => name.textContent!.trim(),
        ),
        notFound: shown.shadowRoot!.querySelector('[role="alert"]')?.textContent!.trim(),
      });
      expect(opened(browser)).toEqual({ section: "Mains", dishes: ["Steak"], notFound: undefined });

      await poll(el);
      current = withMains(menu("after"));
      await poll(el);
      await flush(el);
      expect(opened(browser)).toEqual({ section: "Mains", dishes: ["Steak"], notFound: undefined });
      readNewMenus!();
      await flush(el);

      const shown = screen(el).querySelector<HTMLElement>("till-menu-browser")!;
      expect(opened(shown)).toEqual({ section: "Mains", dishes: ["Steak"], notFound: undefined });
      expect(line(shown)).toBe("Lunch ended · Kitchen closed");
      expect(menuBoxName(switcherOf(screen(el)))).toBe("Lunch");
    });

    it("keeps the layout of a table that ordered during Lunch, its New order empty", async () => {
      const { el, openTable } = await signedIn("lunch", {
        lastOrders: aroundTheEnd(LUNCH, ordered()),
      });
      await openTable();

      await poll(el);
      current = menu("after");
      await poll(el);
      await flush(el);

      const shown = screen(el).querySelector<HTMLElement>("till-menu-browser")!;
      expect(tileNames(shown)).toEqual(["Steak", "Coffee", "Custom item"]);
      expect(line(shown)).toBe("Lunch ended · Kitchen closed");
    });

    it("follows the new menus at once on a table that did not order during Lunch, its New order empty", async () => {
      const { el, openTable } = await signedIn("lunch", { lastOrders: aroundTheEnd(LUNCH) });
      await openTable();

      await poll(el);
      current = menu("after");
      await poll(el);
      await flush(el);

      expect(screen(el).querySelector("till-menu-browser")).toBeNull();
    });

    it("keeps the layout of a table that did not order during Lunch while its New order has a dish", async () => {
      const { el, openTable } = await signedIn("lunch", { lastOrders: aroundTheEnd(LUNCH) });
      const browser = await openTable();
      store = browser.store;
      store.addProduct(menuOfferToTillProduct(offer(LUNCH, "Coffee"), "v1"), "1");
      await flush(el);

      await poll(el);
      current = menu("after");
      await poll(el);
      await flush(el);

      const shown = screen(el).querySelector<HTMLElement>("till-menu-browser")!;
      expect(tileNames(shown)).toEqual(["Steak", "Coffee", "Custom item"]);
      expect(line(shown)).toBe("Lunch ended");
      expect(names()).toEqual(["Coffee"]);
    });

    it("follows the new menus without a last-orders answer, keeping the New order's dish", async () => {
      const { el, openTable } = await signedIn("lunch", {
        lastOrders: vi.fn(async () => {
          throw new Error("offline");
        }),
      });
      const browser = await openTable();
      store = browser.store;
      store.addProduct(menuOfferToTillProduct(offer(LUNCH, "Coffee"), "v1"), "1");
      await flush(el);

      await poll(el);
      current = menu("after");
      await poll(el);
      await flush(el);

      expect(screen(el).querySelector("till-menu-browser")).toBeNull();
      expect(names()).toEqual(["Coffee"]);
    });

    it("shows the new menus when the table is opened again", async () => {
      const from = Date.now();
      const { el, openTable } = await signedIn("lunch", {
        lastOrders: aroundTheEnd(LUNCH, ordered(from)),
      });
      await openTable();
      await poll(el);
      current = menu("after");
      await poll(el);
      await flush(el);

      const reopened = await openTable();

      expect(tileNames(reopened)).toEqual(["Coffee", "Custom item"]);
      const switcher = switcherOf(screen(el));
      await openMenuBox(switcher);
      expect(rowNames(switcher)).toEqual([`Lunch, until ${clockTime(from + 40 * 60_000)}`]);
    });

    it("shows the new menus when a menu is picked in the box", async () => {
      const { el, openTable } = await signedIn("lunch", {
        lastOrders: aroundTheEnd(LUNCH, ordered()),
      });
      await openTable();
      await poll(el);
      current = menu("after");
      await poll(el);
      await flush(el);

      const switcher = switcherOf(screen(el));
      await openMenuBox(switcher);
      await userEvent.click(menuBoxRows(switcher)[0]!);
      await flush(el);

      const shown = screen(el).querySelector<HTMLElement>("till-menu-browser")!;
      expect(tileNames(shown)).toEqual(["Coffee", "Custom item"]);
      expect(line(shown)).toBeUndefined();
    });

    it("keeps a Counter order's menu while it has lines, and follows once it is cleared", async () => {
      const el = await counterBasket(
        { lastOrders: aroundTheEnd(BREAKFAST_MENU) },
        { products: ["Omelette"] },
      );
      const counter = counterScreen(el);
      await poll(el);
      counterMenus = menu("lunch", "zone-bar", "prepay");
      await poll(el);
      await flush(el);

      const browser = () => counter.shadowRoot!.querySelector<HTMLElement>("till-menu-browser")!;
      expect(menuBoxName(switcherOf(counter.shadowRoot!))).toBe("Breakfast menu");
      expect(tileNames(browser())).toEqual(["Omelette", "Coffee", "Custom item"]);
      expect(line(browser())).toBe("Breakfast ended");

      counter.store.clear();
      await flush(el);
      emit(counter.shadowRoot!.querySelector("till-counter-floor")!, "counter-new-order");
      await flush(el);

      expect(menuBoxName(switcherOf(counter.shadowRoot!))).toBe("Lunch");
      expect(rowNames(switcherOf(counter.shadowRoot!))).toEqual(["Lunch"]);
    });

    /** A Counter basket holding a Coffee of the Breakfast menu (never marked: Lunch sells it
     * too), kept on that menu once Lunch starts. */
    async function heldCounter(
      overrides: Record<string, unknown> = {},
      flow: "prepay" | "ticket_then_pay" = "prepay",
    ) {
      const el = await counterBasket(
        { lastOrders: aroundTheEnd(BREAKFAST_MENU), ...overrides },
        { products: ["Coffee"], flow },
      );
      await poll(el);
      counterMenus = menu("lunch", "zone-bar", flow);
      await poll(el);
      await flush(el);
      expect(rowNames(switcherOf(counterScreen(el).shadowRoot!))).toEqual([
        "Lunch",
        "Breakfast menu",
      ]);
      return el;
    }

    it("adds a dish from a held staff menu at the ended main price on a new Counter order", async () => {
      const { innerWidth, innerHeight } = window;
      onTestFinished(() => page.viewport(innerWidth, innerHeight));
      await page.viewport(1280, 800);
      const main = { id: "morning", name: "Morning", products: ["Coffee"] };
      const coffee = { ...offer(main, "Coffee"), unitPrice: "1.50" };
      const read = async (): Promise<ZoneOffers> => {
        const breakfast = counterMenus.menus[0]!;
        return {
          ...counterMenus,
          menus: [
            { ...breakfast, audience: "staff", pricingMenuId: main.id },
            counterMenus.menus[1]!,
            {
              ...breakfast,
              id: main.id,
              name: main.name,
              isDefault: false,
              pricingMenuId: main.id,
              structure: {
                members: [{ kind: "product", menuItemId: coffee.id, productId: "Coffee" }],
              },
            },
          ],
          offers: [...counterMenus.offers, coffee],
        };
      };
      const el = await counterBasket(
        {
          lastOrders: aroundTheEnd(BREAKFAST_MENU),
          listDefaultZoneOffers: read,
          listZoneOffers: read,
          menuState: async () => polled(await read()),
        },
        { products: [] },
      );
      const counter = counterScreen(el);
      emit(counter.shadowRoot!.querySelector("till-counter-floor")!, "counter-new-order");
      await flush(el);
      counter.store.addProduct(
        menuOfferToTillProduct(offer(BREAKFAST_MENU, "Omelette"), "v1"),
        "1",
      );
      await poll(el);
      counterMenus = menu("lunch", "zone-bar", "prepay");
      await poll(el);
      await flush(el);
      const browser = counter.shadowRoot!.querySelector<HTMLElement>("till-menu-browser")!;
      const tiles = browser.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile");
      const tile = tiles[tileNames(browser).indexOf("Coffee")]!;
      expect(tile.textContent).toContain("1.50");
      await userEvent.click(tile);
      await flush(el);
      expect(counter.store.lines.map(({ product }) => product.menuItemId)).toContain(coffee.id);
      expect(
        counter.store.lines.find(({ product }) => product.menuItemId === coffee.id)!.product
          .unitPrice,
      ).toBe("1.50");
    });

    it("keeps a Counter order's menu until it is paid and the next sale starts", async () => {
      const el = await heldCounter();
      const counter = counterScreen(el);
      emit(counter, "confirm-payment", CASH);
      await flush(el, 6);
      expect(api.recordSale).toHaveBeenCalledOnce();
      expect(rowNames(switcherOf(counter.shadowRoot!))).toEqual(["Lunch", "Breakfast menu"]);

      emit(counter, "new-sale");
      await flush(el);
      emit(counter.shadowRoot!.querySelector("till-counter-floor")!, "counter-new-order");
      await flush(el);

      expect(menuBoxName(switcherOf(counter.shadowRoot!))).toBe("Lunch");
      expect(rowNames(switcherOf(counter.shadowRoot!))).toEqual(["Lunch"]);
    });

    it("keeps a Counter order's menu until it is sent and the next sale starts", async () => {
      let atSend: ReturnType<typeof rowNames> | undefined;
      const el = await heldCounter(
        {
          parkOrder: vi.fn().mockResolvedValue({ id: "wo-new", orderNumber: 7 }),
          placeOrder: vi.fn(async () => {
            atSend = rowNames(switcherOf(counterScreen(el).shadowRoot!));
            return { id: "wo-new", status: "placed" };
          }),
          askSaleDeadEnds: vi.fn().mockResolvedValue({ sends: false, deadEnds: [], stations: [] }),
        },
        "ticket_then_pay",
      );
      const counter = counterScreen(el);
      emit(counter, "place-order");
      await flush(el, 6);

      expect(api.placeOrder).toHaveBeenCalledOnce();
      expect(atSend).toEqual(["Lunch", "Breakfast menu"]);
      expect(counter.store.lines).toHaveLength(0);
      emit(counter.shadowRoot!.querySelector("till-counter-floor")!, "counter-new-order");
      await flush(el);

      expect(menuBoxName(switcherOf(counter.shadowRoot!))).toBe("Lunch");
      expect(rowNames(switcherOf(counter.shadowRoot!))).toEqual(["Lunch"]);
    });

    it("follows the new menus at once on an empty Counter order", async () => {
      const el = await counterBasket(
        { lastOrders: aroundTheEnd(BREAKFAST_MENU) },
        { products: [] },
      );
      const counter = counterScreen(el);
      emit(counter.shadowRoot!.querySelector("till-counter-floor")!, "counter-new-order");
      await flush(el);
      expect(menuBoxName(switcherOf(counter.shadowRoot!))).toBe("Breakfast menu");
      await poll(el);
      counterMenus = menu("lunch", "zone-bar", "prepay");
      await poll(el);
      await flush(el);

      expect(menuBoxName(switcherOf(counter.shadowRoot!))).toBe("Lunch");
      expect(rowNames(switcherOf(counter.shadowRoot!))).toEqual(["Lunch"]);
    });
  });
});
