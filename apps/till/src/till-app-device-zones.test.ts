import { rowSettled } from "./screens/till-table-order-screen.test-helpers.js";
import { pendingTransfer } from "../test/department-transfer.js";
import { doneness } from "../test/dish-options.js";
import { bill as lunchBill, daily } from "../test/set-menu-widgets.js";
import { asPage } from "../test/page-layout.js";
import { TableDraftSend } from "./screens/table-draft-send.js";
import { TillCounterPlacement } from "./screens/till-counter-placement.js";
import { decimal, setMenuCopyOf } from "@waitron/shared";
import {
  holdPressClock,
  pastEarlyPress,
  usePressClock,
} from "./widgets/early-press.test-helpers.js";
import { allZones, chooseRoom, navigate } from "../test/floor-navigation.js";
import { appRefusal, appRefusals } from "../test/order-refusal.js";
import { actionSheetPart, slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi, type Mock } from "vitest";
import type { DeviceZoneSelection } from "@waitron/venue-service";
import { applyTokens, navigationGuardFor } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import {
  floorPartyBills,
  cleanupWidgets,
  distance,
  draftServer,
  expectLoneActionAtLeft,
  menuOpen,
  mountWidget,
  counterTicketMenu,
  openTillMore,
  pageAt,
  paintedAt,
  resetPage,
  rgb,
  servedMenus,
  usePhoneFont,
} from "./widgets/test-helpers.js";
import { saleResult, emit as emitOrder } from "../test/till-app-fixture.js";
import { balanceOf, invoiceOf, line } from "../test/bill-pay-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { deferred, holdNext } from "../test/clock-app.js";
import { billOptions, billRow, listPage, openPage } from "../test/find-bill-fixtures.js";
import { NFC_EQUIPMENT } from "../test/equipment-nfc.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { TillApi } from "./api/client.js";
import type { FloorZone } from "./api/floor-api.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "./api/orders-api.js";
import type { ZoneOffers } from "./api/menu-api.js";
import type { TillShell } from "./widgets/till-shell.js";

import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import { ServerRouter } from "./api/server-router.js";
import { SessionActivity } from "./session-activity.js";
import { TillApp } from "./till-app.js";
import { showView } from "./screens/till-table-order-screen.test-helpers.js";
import { FOOT_PRESS_GUARD_MS } from "@waitron/ui/src/busy-press.js";
import { pageEntry, pushedPaths, settledAt } from "../test/window-back.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

const zones: DeviceZoneSelection["zones"] = [
  {
    id: "bar",
    name: "Bar",
    departmentId: "department",
    departmentName: "Restaurant",
    serviceMode: "prepay",
  },
  {
    id: "shop",
    name: "Shop",
    departmentId: "department",
    departmentName: "Restaurant",
    serviceMode: "ticket_then_pay",
  },
  {
    id: "room",
    name: "Room",
    departmentId: "department",
    departmentName: "Restaurant",
    serviceMode: "table_tab",
  },
  {
    id: "garden",
    name: "Winter Garden",
    departmentId: "department",
    departmentName: "Restaurant",
    serviceMode: "table_tab",
  },
];
const selection = (
  ids: string[],
  start: string | null,
  saved = true,
  startingZoneFrom: DeviceZoneSelection["startingZoneFrom"] = start !== null && saved
    ? "device"
    : null,
): DeviceZoneSelection => ({
  profileId: "profile",
  snapshot: "scope",
  zones,
  selectedZoneIds: ids,
  startingZoneId: start,
  startingZoneFrom,
  adjusted: false,
  saved,
});
const floorZones: FloorZone[] = zones.map((zone) => ({
  ...zone,
  displayOrder: 0,
  active: true,
  closed: false,
  closesAt: null,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
}));
function coffeeLunch(version: string, price: string) {
  return {
    ...daily,
    menuId: "lunch",
    name: "Lunch",
    newestOnSale: true,
    orderable: true,
    versionIds: [version],
    offers: [
      {
        ...daily.offers[0]!,
        id: "coffee-offer",
        productId: "coffee",
        name: "Coffee",
        unitPrice: price,
      },
    ],
  };
}

function otherMenu(zone: string, price: string, versionId = "v2") {
  const offers = zoneOffers(zone);
  offers.menus = servedMenus(
    [{ id: "other", name: "Other", isDefault: true, versionId }],
    [{ id: "other-coffee", menuId: "other", productId: "coffee" }],
  );
  offers.defaultMenuId = "other";
  Object.assign(offers.offers[0]!, {
    id: "other-coffee",
    menuId: "other",
    menuName: "Other",
    unitPrice: price,
    grossPrice: price,
  });
  return offers;
}

const zoneOffers = (id: string): ZoneOffers => ({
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
    zoneId: id,
    serviceMode: zones.find((zone) => zone.id === id)!.serviceMode,
    departmentId: "department",
    departmentName: "Restaurant",
  },
  zones: zones.map((zone) => ({
    ...zone,
    departmentId: "department",
    departmentName: "Restaurant",
  })),
  defaultMenuId: "menu",
  menus: servedMenus(
    [{ id: "menu", name: "Drinks", isDefault: true, versionId: "version" }],
    [{ id: "coffee-offer", menuId: "menu", productId: "coffee" }],
  ),
  offers: [
    {
      id: "coffee-offer",
      menuId: "menu",
      productId: "coffee",
      grossPrice: "2.00",
      unitPrice: "2.00",
      available: true,
      image: null,
      description: null,
      menuName: "Drinks",
      placements: [[]],
      name: "Coffee",
      customerName: { en: "Customer coffee" },
      kitchenName: "Kitchen coffee",
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "each",
        name: { en: "each" },
        abbreviation: { en: "ea" },
        precision: 0,
        hardwareUnit: null,
      },
      category: null,
      allergens: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [],
      variants: [],
    },
  ],
});

/** A zones save refused by the server's envelope, thrown by the real client as a till would see it. */
const refusedSave = (status: number, code: string, params: Record<string, unknown>) =>
  vi.fn((input: Parameters<TillApi["setDeviceZones"]>[0]) =>
    new TillApi("", () =>
      Promise.resolve(Response.json({ error: { code, params } }, { status })),
    ).setDeviceZones(input),
  );

async function mount(
  chosen: DeviceZoneSelection,
  over: Record<string, unknown> = {},
  props: Partial<TillApp> = {},
  permissions: string[] = [],
) {
  setLocale("en-GB");
  const api = {
    getBillBalance: vi.fn(async (workingOrderId: string) =>
      balanceOf({ workingOrderId, total: "0.00", outstanding: "0.00" }),
    ),
    getDevDevices: vi.fn().mockRejectedValue({ status: 404 }),
    getLocales: vi
      .fn()
      .mockResolvedValue({ locales: [{ code: "en-GB", label: "English" }], venueDefault: "en-GB" }),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "en", languages: ["en", "es"] }),
    getTill: vi.fn().mockResolvedValue({
      locale: "en-GB",
      invoiceLocale: "en-GB",
      venueName: "Restaurant",
      nif: "B12345678",
      orderFlow: "prepay",
      courses: [],
      cardProvider: "none",
      tipsEnabled: false,
      tipRates: ["5", "10", "15"],
      formFactor: "pos",
      capabilities: ["take-orders"],
      inactivityTimeoutSeconds: null,
      nodeId: "node",
      servers: [],
    }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "device",
      name: "Till",
      formFactor: "pos",
      profileId: "profile",
    }),
    getDeviceZones: vi.fn().mockResolvedValue(chosen),
    setDeviceZones: vi.fn().mockResolvedValue(chosen),
    listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers(chosen.startingZoneId ?? "bar")),
    listZoneOffers: vi.fn(async (id: string) => zoneOffers(id)),
    setServiceZone: vi.fn(),
    listStaff: vi.fn().mockResolvedValue([]),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    listSentDepartmentTransfers: vi.fn().mockResolvedValue({ requests: [] }),
    getTablesState: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue(floorZones),
    logout: vi.fn().mockResolvedValue(undefined),
    putLocale: vi.fn().mockResolvedValue(undefined),
    ...over,
  };
  const { el } = await mountWidget<TillApp>("till-app", {
    api: api as unknown as TillApi,
    smallScreen: false,
    ...props,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  el.shadowRoot!.querySelector("till-lock-screen")!.dispatchEvent(
    new CustomEvent("logged-in", {
      detail: { personId: "person", displayName: "Ana", permissions, locale: "en-GB" },
      bubbles: true,
      composed: true,
    }),
  );
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-shell")).not.toBeNull());
  await el.updateComplete;
  return { el, api };
}
const shell = (el: TillApp) => el.shadowRoot!.querySelector<TillShell>("till-shell")!;
const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen");

async function browserBack(el: TillApp) {
  const moved = new Promise((done) => addEventListener("popstate", done, { once: true }));
  history.back();
  await moved;
  await expect.poll(() => navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
  await el.updateComplete;
}
async function reopenSam(el: TillApp) {
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeVisible());
  const overview = await allZones(el);
  await userEvent.click(
    overview.querySelector<HTMLElement>('[data-floor-overview-counter="shop"]')!,
  );
  await page.getByRole("button", { name: /Sam/ }).click({ timeout: 2000 });
}

describe("live device zones", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
  afterEach(() => vi.useRealTimers());
  async function tick(el: TillApp) {
    vi.advanceTimersByTime(15_000);
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
    }
  }
  const emit = (source: Element, type: string, detail?: unknown) =>
    source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));

  it.each(["floor-only", "empty"])(
    "recovers a %s device without needing a counter poll",
    async (kind) => {
      const chosen =
        kind === "empty" ? { ...selection([], null), zones: [] } : selection(["room"], "room");
      const { el, api } = await mount(chosen);
      api.getDeviceZones.mockResolvedValue({
        ...selection(["bar", "room"], "bar"),
        snapshot: "restored",
      });
      await tick(el);
      expect(shell(el).counterZones.map((zone) => zone.id)).toEqual(["bar"]);
      expect(api.getDeviceZones.mock.calls[1]?.[0]?.signal).toBeInstanceOf(AbortSignal);
      expect(api.setDeviceZones).not.toHaveBeenCalled();
      expect(api.listDefaultZoneOffers).not.toHaveBeenCalled();
    },
  );

  it("narrows an idle Counter to Floor and restores retained counters on a later snapshot", async () => {
    const { el, api } = await mount(selection(["bar", "room"], "bar"));
    api.getDeviceZones.mockResolvedValue({ ...selection(["room"], "room"), snapshot: "narrow" });
    await tick(el);
    expect(counter(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-floor-screen")!.zones.map((zone) => zone.id)).toEqual(
      ["room"],
    );
    api.getDeviceZones.mockResolvedValue({
      ...selection(["bar", "room"], "bar"),
      snapshot: "restored",
    });
    await tick(el);
    expect(shell(el).counterZones.map((zone) => zone.id)).toEqual(["bar"]);
    expect(api.setServiceZone).toHaveBeenCalledExactlyOnceWith("bar");
  });

  it("retains a narrowed basket's identity and prices, refuses new picks, and reconciles after clearing", async () => {
    const { el, api } = await mount(selection(["bar", "room"], "bar"));
    const store = counter(el)!.store;
    const product = counter(el)!.products[0]!;
    store.addProduct(product, "1");
    const id = store.id;
    api.getDeviceZones.mockResolvedValue({ ...selection(["room"], "room"), snapshot: "narrow" });
    await tick(el);
    expect(counter(el)?.store).toBe(store);
    expect(counter(el)?.selectedServiceZoneId).toBe("bar");
    expect(store.id).toBe(id);
    expect(
      el.shadowRoot!.querySelector("[data-device-zones-pending]")?.textContent ?? "",
    ).toContain("This zone can't be hidden while this order is in progress.");
    store.addProduct(product, "1");
    expect(
      store.lines.map((line) => [line.product.productId, line.quantity, line.product.unitPrice]),
    ).toEqual([["coffee", "1", "2.00"]]);
    expect(api.setServiceZone).toHaveBeenCalledExactlyOnceWith("bar");
    expect(api.setDeviceZones).not.toHaveBeenCalled();
    await el.updateComplete;
    expect(appRefusal(el)?.textContent ?? "").not.toContain("Nothing can be ordered now");
    store.clear();
    await el.updateComplete;
    expect(counter(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  });

  it("defers zone navigation while the payment submission flag is active", async () => {
    const cancelCardPayment = vi.fn();
    const recordSale = vi.fn();
    const { el, api } = await mount(selection(["bar", "room"], "bar"), {
      cancelCardPayment,
      recordSale,
    });
    const store = counter(el)!.store;
    Object.assign(el, { submitting: true });
    api.getDeviceZones.mockResolvedValue({ ...selection(["room"], "room"), snapshot: "narrow" });
    await tick(el);
    expect(counter(el)?.store).toBe(store);
    expect(counter(el)?.selectedServiceZoneId).toBe("bar");
    expect(api.setServiceZone).toHaveBeenCalledExactlyOnceWith("bar");
    expect(cancelCardPayment).not.toHaveBeenCalled();
    expect(recordSale).not.toHaveBeenCalled();
    Object.assign(el, { submitting: false });
    await tick(el);
    expect(counter(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  });

  it.each([false, true])("saves while submitting, card refusal %s", async (refused) => {
    const setDeviceZones = refused
      ? refusedSave(409, "device.payment_in_progress", {})
      : vi.fn().mockResolvedValue(selection(["bar"], "bar"));
    const { el } = await mount(selection(["bar", "shop"], "bar"), { setDeviceZones });
    counter(el)!.store.addProduct(counter(el)!.products[0]!, "1");
    const dialog = await openZones(el);
    await userEvent.click(
      dialog.shadowRoot!.querySelector<HTMLInputElement>('input[name="shown-zone"][value="shop"]')!,
    );
    Object.assign(el, { submitting: true });
    await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-zones-save]")!);
    expect(setDeviceZones).toHaveBeenCalledOnce();
    if (refused) {
      await vi.waitFor(() =>
        expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
          "A card payment on this device is still in progress.",
        ),
      );
    } else {
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).toBeNull(),
      );
    }
    const ids = () => shell(el).counterZones.map((zone) => zone.id);
    expect(ids()).toEqual(["bar", "shop"]);
    Object.assign(el, { submitting: false });
    await el.updateComplete;
    await vi.waitFor(() => expect(ids()).toEqual(refused ? ["bar", "shop"] : ["bar"]));
    expect(setDeviceZones).toHaveBeenCalledOnce();
    expect(counter(el)!.store.lines).toHaveLength(1);
  });

  it("drops the departed operator's pending scope before allowing the new operator's zone", async () => {
    const { el, api } = await mount(selection(["bar", "shop"], "bar"));
    const store = counter(el)!.store;
    const product = counter(el)!.products[0]!;
    store.addProduct(product, "1");
    api.getDeviceZones.mockResolvedValue({
      ...selection(["shop"], "shop"),
      snapshot: "old-pending",
    });
    await tick(el);
    expect(counter(el)!.selectedServiceZoneId).toBe("bar");
    store.setLineQuantity(0, "2");
    expect(store.lines[0]?.quantity).toBe("1");
    emit(counter(el)!, "logout");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
    api.getDeviceZones.mockResolvedValue({
      ...selection(["bar"], "bar"),
      profileId: "new-profile",
      snapshot: "new-session",
    });
    emit(el.shadowRoot!.querySelector("till-lock-screen")!, "logged-in", {
      personId: "other-person",
      displayName: "Diego",
      permissions: [],
      locale: "en-GB",
    });
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-shell")).not.toBeNull());
    await el.updateComplete;
    store.setLineQuantity(0, "2");
    expect(
      store.lines.map((line) => [line.product.productId, line.quantity, line.product.unitPrice]),
    ).toEqual([["coffee", "2", "2.00"]]);
    expect(shell(el).counterZones.map((zone) => zone.id)).toEqual(["bar"]);
    expect(counter(el)!.selectedServiceZoneId).toBe("bar");
    expect(api.setDeviceZones).not.toHaveBeenCalled();
  });

  it("retains a real card request and its decline through live narrowing until the order clears", async () => {
    let answer!: (outcome: { outcome: "declined"; failureReason: string }) => void;
    const pending = new Promise<{ outcome: "declined"; failureReason: string }>((resolve) => {
      answer = resolve;
    });
    const pay = vi.fn<TillApi["pay"]>(() => pending);
    const cancelCardPayment = vi.fn();
    const recordSale = vi.fn();
    const { el, api } = await mount(selection(["bar", "room"], "bar"), {
      pay,
      cancelCardPayment,
      recordSale,
    });
    const screen = counter(el)!;
    const store = screen.store;
    store.addProduct(screen.products[0]!, "1");
    const id = store.id;
    emit(screen, "collect-card", { readerId: "reader-original" });
    await tick(el);
    expect(pay).toHaveBeenCalledOnce();
    const submitted = structuredClone(pay.mock.calls[0]);
    expect(submitted?.[0]).toMatchObject({ id, readerId: "reader-original" });
    api.getDeviceZones.mockResolvedValue({ ...selection(["room"], "room"), snapshot: "narrow" });
    await tick(el);
    expect(counter(el)).toBe(screen);
    expect(store.id).toBe(id);
    expect(screen.selectedServiceZoneId).toBe("bar");
    expect(pay.mock.calls).toEqual([submitted]);
    expect(cancelCardPayment).not.toHaveBeenCalled();
    expect(api.setServiceZone).toHaveBeenCalledExactlyOnceWith("bar");
    answer({ outcome: "declined", failureReason: "insufficient_funds" });
    await pending;
    await tick(el);
    expect(counter(el)).toBe(screen);
    expect(store.id).toBe(id);
    expect(
      store.lines.map((line) => [line.product.productId, line.quantity, line.product.unitPrice]),
    ).toEqual([["coffee", "1", "2.00"]]);
    expect(screen.cardOutcome).toEqual({
      outcome: "declined",
      failureReason: "insufficient_funds",
    });
    expect(pay).toHaveBeenCalledOnce();
    expect(cancelCardPayment).not.toHaveBeenCalled();
    expect(recordSale).not.toHaveBeenCalled();
    store.clear();
    await el.updateComplete;
    expect(counter(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  });

  it("keeps the latest scope through a transient read failure and retries on the next tick", async () => {
    const { el, api } = await mount(selection(["bar", "room"], "bar"));
    api.getDeviceZones.mockRejectedValueOnce(new TypeError("offline"));
    await tick(el);
    expect(counter(el)!.selectedServiceZoneId).toBe("bar");
    api.getDeviceZones.mockResolvedValue({ ...selection(["room"], "room"), snapshot: "narrow" });
    await tick(el);
    expect(counter(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  });

  it("aborts a disconnected read and refuses its late scope after reconnecting", async () => {
    let answer!: (value: DeviceZoneSelection) => void;
    const { el, api } = await mount(selection(["bar", "room"], "bar"));
    api.getDeviceZones.mockImplementationOnce(
      () =>
        new Promise<DeviceZoneSelection>((resolve) => {
          answer = resolve;
        }),
    );
    await tick(el);
    expect(api.getDeviceZones).toHaveBeenCalledTimes(2);
    const signal = api.getDeviceZones.mock.calls[1]![0]!.signal as AbortSignal;
    const parent = el.parentElement!;
    el.remove();
    expect(signal.aborted).toBe(true);
    parent.append(el);
    answer({ ...selection(["room"], "room"), snapshot: "old" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(counter(el)!.selectedServiceZoneId).toBe("bar");
  });

  it("an old poll cannot overwrite a successful own save or repaint its newer editor", async () => {
    let answer!: (value: DeviceZoneSelection) => void;
    const chosen = selection(["bar", "room"], "bar");
    const { el, api } = await mount(chosen, {
      setDeviceZones: vi.fn().mockResolvedValue(selection(["bar", "room"], "room")),
    });
    api.getDeviceZones.mockImplementationOnce(
      () =>
        new Promise<DeviceZoneSelection>((resolve) => {
          answer = resolve;
        }),
    );
    await tick(el);
    expect(api.getDeviceZones).toHaveBeenCalledTimes(2);
    const dialog = await openZones(el);
    emit(dialog, "save-device-zones", {
      profileId: "profile",
      selectedZoneIds: ["bar", "room"],
      startingZoneId: "room",
    });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).toBeNull(),
    );
    answer({ ...selection(["shop"], "shop"), snapshot: "old" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(shell(el).counterZones.map((zone) => zone.id)).toEqual(["bar"]);
    expect(counter(el)!.selectedServiceZoneId).toBe("bar");
    expect(api.setDeviceZones).toHaveBeenCalledOnce();
  });

  it("reads changed profile capabilities before applying the matching navigation snapshot", async () => {
    const { el, api } = await mount(selection(["bar", "room"], "bar"));
    const setup = await api.getTill.mock.results[0]!.value;
    api.getTill.mockResolvedValue({ ...setup, capabilities: [] });
    api.getDeviceZones.mockResolvedValue({
      ...selection(["room"], "room"),
      snapshot: "capabilities-changed",
    });
    await tick(el);
    expect(api.getTill).toHaveBeenCalledTimes(2);
    expect(counter(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-floor-screen")!.canChangeToday).toBe(false);
  });

  it("blocks new picks while a changed profile setup is unavailable, and recovers without losing its basket", async () => {
    const { el, api } = await mount(selection(["bar", "room"], "bar"));
    const setup = await api.getTill.mock.results[0]!.value;
    const store = counter(el)!.store;
    const product = counter(el)!.products[0]!;
    store.addProduct(product, "1");
    api.getTill.mockRejectedValueOnce(new TypeError("offline"));
    api.getDeviceZones.mockResolvedValue({ ...selection(["room"], "room"), snapshot: "narrow" });
    await tick(el);
    store.addProduct(product, "1");
    expect(
      store.lines.map((line) => [line.product.productId, line.quantity, line.product.unitPrice]),
    ).toEqual([["coffee", "1", "2.00"]]);
    api.getTill.mockResolvedValue(setup);
    await tick(el);
    store.clear();
    await el.updateComplete;
    expect(counter(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  });

  it("does not reload unchanged profile setup and does not replace an action's refusal", async () => {
    const { el, api } = await mount(selection(["bar", "room"], "bar"));
    Object.assign(el, { errorKey: "service_zone.basket_active" });
    await tick(el);
    await tick(el);
    expect(api.getDeviceZones).toHaveBeenCalledTimes(3);
    expect(api.getTill).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      "Could not change zones because the basket has items.",
    );
  });

  it("applies a changed profile's inactivity limit when its scope can reconcile", async () => {
    const activity = new SessionActivity();
    const configure = vi.spyOn(activity, "configure");
    const { el, api } = await mount(
      selection(["bar", "room"], "bar"),
      {},
      { sessionActivity: activity },
    );
    const setup = await api.getTill.mock.results[0]!.value;
    api.getTill.mockResolvedValue({ ...setup, inactivityTimeoutSeconds: 45 });
    api.getDeviceZones.mockResolvedValue({
      ...selection(["room"], "room"),
      snapshot: "new-idle-limit",
    });
    await tick(el);
    expect(counter(el)).toBeNull();
    expect(configure.mock.calls.at(-1)![0]).toMatchObject({ loggedIn: true, timeoutSeconds: 45 });
  });

  it("a background scope change with an unchanged idle limit does not count as activity", async () => {
    const activity = new SessionActivity();
    const configure = vi.spyOn(activity, "configure");
    const { el, api } = await mount(
      selection(["bar", "room"], "bar"),
      {},
      { sessionActivity: activity },
    );
    const calls = configure.mock.calls.length;
    api.getDeviceZones.mockResolvedValue({ ...selection(["room"], "room"), snapshot: "narrow" });
    await tick(el);
    expect(counter(el)).toBeNull();
    expect(configure).toHaveBeenCalledTimes(calls);
  });

  it("a live snapshot invalidates the open editor's scope without changing its draft", async () => {
    const { el, api } = await mount(selection(["bar", "room"], "bar"));
    const dialog = await openZones(el);
    await userEvent.click(
      dialog.shadowRoot!.querySelector<HTMLInputElement>(
        'input[name="starting-zone"][value="room"]',
      )!,
    );
    const changed = { ...selection(["bar"], "bar"), zones: [zones[0]!], snapshot: "narrow" };
    api.getDeviceZones.mockResolvedValue(changed);
    await tick(el);
    expect(dialog.selection?.snapshot).toBe("narrow");
    expect(dialog.shadowRoot!.querySelector("[data-start-error]")!.textContent).toBe(
      t("device_zones.choose_start"),
    );
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    expect(
      dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-zones-save]")!
        .disabled,
    ).toBe(true);
    expect(api.setDeviceZones).not.toHaveBeenCalled();
  });

  it("a narrowed table keeps its real draft and bill while refusing new product picks", async () => {
    const drafts = draftServer(() => ({ tabId: "bill", revision: 1, groups: [] }));
    drafts.bills.add("bill");
    const table = {
      id: "table",
      label: "1",
      shortName: "1",
      zoneId: "room",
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
        kitchenNote: { scope: { partyId: "party" }, note: null, revision: 0, ownerRevision: 1 },
        id: "party",
        revision: 1,
        guestCount: 2,
        state: "open",
        openingBillId: "bill",
        outstanding: "0.00",
        billCount: 1,
        tableIds: ["table"],
        unsentDrafts: [],
        reminder: null,
      },
    };
    const { el, api } = await mount(selection(["bar", "room"], "room"), {
      listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("bar")),
      getTablesState: vi.fn().mockResolvedValue([table]),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
      getPartyBills: floorPartyBills(),
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
    });
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("till-floor-screen")!.tables.map((row) => row.id),
      ).toEqual(["table"]),
    );
    emit(el.shadowRoot!.querySelector("till-floor-screen")!, "open-table", {
      tableId: "table",
      seated: true,
    });
    const screen = () => el.shadowRoot!.querySelector("till-table-order-screen")!;
    await vi.waitFor(() => expect(screen()?.draftStore).toBeTruthy());
    const store = screen().draftStore!;
    const product = screen().products[0]!;
    store.addProduct(product, "1");
    await el.updateComplete;
    api.getDeviceZones.mockResolvedValue({ ...selection(["bar"], "bar"), snapshot: "narrow" });
    await tick(el);
    expect(screen().draftStore).toBe(store);
    expect(screen().orderId).toBe("bill");
    expect(screen().party?.id).toBe("party");
    expect(screen().zoneId).toBe("room");
    store.addProduct(product, "1");
    expect(
      store.lines.map((line) => [line.product.productId, line.quantity, line.product.unitPrice]),
    ).toEqual([["coffee", "1", "2.00"]]);
    expect(drafts.submitDraft).not.toHaveBeenCalled();
    expect(api.setDeviceZones).not.toHaveBeenCalled();
  });
});

it("a table-only device starts on Floor and never asks for an unrestricted counter", async () => {
  const { el, api } = await mount(selection(["room"], "room"));
  expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  expect(counter(el)).toBeNull();
  expect(api.getDeviceZones).toHaveBeenCalledOnce();
  expect(api.listDefaultZoneOffers).not.toHaveBeenCalled();
  expect(api.listZoneOffers).not.toHaveBeenCalled();

  expect(shell(el).shadowRoot!.querySelector('[role="tab"]')).toBeNull();
  await expect.element(page.getByRole("heading", { name: "Room", exact: true })).toBeVisible();
  const floor = el.shadowRoot!.querySelector("till-floor-screen")!;
  expect(floor.zones.map((zone) => zone.id)).toEqual(["room"]);
});

it("an empty scope mounts no selling screen and offers a recoverable explanation", async () => {
  const { el, api } = await mount({ ...selection([], null), zones: [] });
  expect(counter(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-device-zones-empty]")?.textContent).toContain(
    "no area",
  );
  expect(el.shadowRoot!.querySelector("[data-reload-empty-zones]")).not.toBeNull();
  expect(api.listDefaultZoneOffers).not.toHaveBeenCalled();
  expect(api.setServiceZone).not.toHaveBeenCalled();
});

it("shows the selected counters and filters Floor independently of transfer metadata", async () => {
  const { el, api } = await mount(selection(["bar", "shop", "garden"], "shop"));
  expect(counter(el)?.selectedServiceZoneId).toBe("shop");
  expect(shell(el).counterZones.map((zone) => zone.id)).toEqual(["bar", "shop"]);

  expect(counter(el)!.shadowRoot!.querySelector(".service-zone")).toBeNull();
  await chooseRoom(el, "garden");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull());
  const floor = el.shadowRoot!.querySelector("till-floor-screen")!;
  expect(floor.zones.map((zone) => zone.id)).toEqual(["garden"]);
  expect(api.listZones).toHaveBeenCalled();
});

it("a forged Counter selection cannot leave a table-only screen", async () => {
  const { el, api } = await mount(selection(["room"], "room"));
  shell(el).dispatchEvent(
    new CustomEvent("screen-select", {
      detail: { screen: "counter" },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(counter(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  expect(api.listDefaultZoneOffers).not.toHaveBeenCalled();
});

it("a click on another Counter zone is refused with basket lines and during a submitted action", async () => {
  const { el, api } = await mount(selection(["bar", "shop"], "bar"));
  const store = counter(el)!.store!;
  store.addProduct(counter(el)!.products[0]!, "1");
  shell(el).dispatchEvent(
    new CustomEvent("counter-zone-selected", {
      detail: { zoneId: "shop" },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(counter(el)!.selectedServiceZoneId).toBe("bar");
  expect(store.lines).toHaveLength(1);
  expect(api.listZoneOffers).not.toHaveBeenCalled();
  store.clear();
  Object.assign(el, { submitting: true });
  shell(el).dispatchEvent(
    new CustomEvent("counter-zone-selected", {
      detail: { zoneId: "shop" },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(counter(el)!.selectedServiceZoneId).toBe("bar");
  expect(api.listZoneOffers).not.toHaveBeenCalled();
});

it("choosing a Counter zone from wide All zones opens Counter once", async () => {
  await pageAt(1180, 820);
  try {
    const { el, api } = await mount(selection(["bar", "shop", "room"], "room"), {
      listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("bar")),
    });
    expect(counter(el)).toBeNull();
    const menu = await allZones(el);
    await userEvent.click(menu.querySelector<HTMLElement>('[data-floor-overview-counter="shop"]')!);
    await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("shop"));
    expect(api.listZoneOffers).toHaveBeenCalledExactlyOnceWith("shop");
    expect(counter(el)?.shadowRoot?.querySelector("till-menu-browser")).toBeNull();
    await page.getByRole("button", { name: "New order", exact: true }).click();
    await vi.waitFor(() =>
      expect(counter(el)?.shadowRoot?.querySelector("till-menu-browser")).toBeTruthy(),
    );
    expect(counter(el)?.selectedServiceZoneId).toBe("shop");
  } finally {
    await resetPage();
  }
});

it("opens the chosen narrow-floor counter after retrying a scoped offer read", async () => {
  await pageAt(390, 844);
  try {
    const chosen = selection(["room", "bar", "shop"], "room");
    const counterName = "Upstairs counter beside the terrace and the private dining room";
    const namedZones = chosen.zones.map((zone) =>
      zone.id === "shop" ? { ...zone, name: counterName } : zone,
    );
    const hidden = { ...zones[0]!, id: "patio", name: "Patio counter" };
    const { el, api } = await mount(
      { ...chosen, zones: [...namedZones, hidden] },
      {
        listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("bar")),
        listZoneOffers: vi
          .fn(async (id: string) => zoneOffers(id))
          .mockRejectedValueOnce(new Error("Offline")),
      },
    );
    el.parentElement!.id = "app";
    const moreEdge = () =>
      shell(el)
        .shadowRoot!.querySelector('[data-floor-bar] [data-test="more-menu"]')!
        .getBoundingClientRect().right;
    await allZones(el);
    const floorEdge = moreEdge();
    const shop = page.getByRole("button", { name: counterName, exact: true });
    expect(shop.query()).not.toBeNull();
    expect(shop.element().getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
    expect(page.getByRole("button", { name: "Patio counter" }).query()).toBeNull();
    shell(el).dispatchEvent(
      new CustomEvent("counter-zone-selected", {
        detail: { zoneId: "patio" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    expect(api.listZoneOffers).not.toHaveBeenCalled();

    await shop.click();
    await vi.waitFor(() =>
      expect(appRefusal(el)?.textContent).toContain("Could not load menus for this zone"),
    );
    expect(counter(el)).toBeNull();

    await shop.click();
    await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("shop"));
    expect(api.listZoneOffers.mock.calls).toEqual([["shop"], ["shop"]]);

    expect(moreEdge()).toBeCloseTo(floorEdge, 0);
    await chooseRoom(el, "room");
    await expect.element(page.getByRole("heading", { name: "Room", exact: true })).toBeVisible();
  } finally {
    await resetPage();
  }
});

it("opens a counter's floor and moves food to Ready as the kitchen finishes it", async () => {
  await pageAt(390, 844);
  try {
    const stream = liveReadFixture();
    const row = {
      id: "paid",
      zoneId: "bar",
      orderNumber: 41,
      label: "Pickup cake",
      status: "settled",
      items: [{ lineId: "cake", name: "Cake", quantity: "2", note: null, extras: [] }],
      counts: { ordered: 2, waiting: 1, ready: 1, held: 0, unsent: 0 },
      total: "4.00",
      openedAt: "2026-11-27T09:00:00.000Z",
      settledAt: "2026-11-27T09:01:00.000Z",
      readyAt: "2026-11-27T09:03:00.000Z",
      collectedAt: null,
      canHandOver: true,
      serviceMode: null,
      movableDishes: [],
    };
    const sent = {
      ...row,
      id: "sent",
      orderNumber: 42,
      label: "Sent soup",
      status: "placed",
      serviceMode: "ticket_then_pay",
      settledAt: null,
      counts: { ...row.counts, waiting: 0, ready: 2 },
    };
    const retrievePlacedOrder = vi.fn().mockResolvedValue({
      ...sent,
      revision: 0,
      kitchenNote: { scope: { workingOrderId: "sent" }, note: null, revision: 0, ownerRevision: 0 },
      discounts: [],
      lines: [],
    });
    const listCounterWaiting = vi.fn().mockResolvedValue([
      row,
      sent,
      {
        ...row,
        id: "other-counter",
        orderNumber: 17,
        label: "Other counter pie",
        zoneId: "shop",
      },
    ]);
    const parkOrder = vi.fn().mockResolvedValue({ orderNumber: 51 });
    const markCollected = vi.fn(async () => listCounterWaiting.mockResolvedValue([sent]));
    const { el } = await mount(selection(["room", "bar", "shop"], "room"), {
      listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("bar")),
      readLiveEvents: stream.read,
      listCounterWaiting,
      markCollected,
      getTabLines: vi.fn().mockResolvedValue({
        settled: true,
        revision: 1,
        lines: [line({ id: "cake", name: "Cake", quantity: "2.000", unitPriceGross: "2.00" })],
      }),
      parkOrder,
      retrievePlacedOrder,
    });
    await vi.waitFor(() => expect(stream.reads).not.toHaveLength(0));
    stream.event("ready");
    const chooser = await allZones(el);
    await userEvent.click(
      chooser.querySelector<HTMLElement>('[data-floor-overview-counter="bar"]')!,
    );
    await vi.waitFor(() =>
      expect(page.getByRole("button", { name: "New order" }).query()).not.toBeNull(),
    );
    await vi.waitFor(() =>
      expect(
        page.getByRole("button", { name: "Pay €4.00 #42 Sent soup", exact: true }).query(),
      ).not.toBeNull(),
    );
    await expect
      .element(page.getByRole("button", { name: /^No\. 41 · Pickup cake/ }))
      .toBeVisible();
    await page.getByRole("button", { name: /^No\. 41 · Pickup cake/ }).click();
    const dish = () => counter(el)!.shadowRoot!.querySelector('[data-order-id="paid"] .sent-row');
    await expect.poll(dish).not.toBeNull();
    const cake = page.elementLocator(dish()!);
    await expect.element(cake.getByText("Cake", { exact: true })).toBeVisible();
    await expect.element(cake.getByText("× 2", { exact: true })).toBeVisible();
    expect(dish()!.querySelector(".row-name")?.textContent?.trim()).toBe("Cake\u00a0×\u00a02");
    await page.getByRole("button", { name: "Back to Bar", exact: true }).click({ timeout: 2000 });
    await expect
      .element(page.getByRole("button", { name: /^No\. 41 · Pickup cake/ }))
      .toBeVisible();
    await page.getByRole("button", { name: /^No\. 41 · Pickup cake/ }).click();
    await expect.poll(dish).not.toBeNull();
    const returnToBar = async () => {
      const overview = await allZones(el);
      await userEvent.click(
        overview.querySelector<HTMLElement>('[data-floor-overview-counter="bar"]')!,
      );
    };
    await returnToBar();
    expect(page.getByText("Other counter pie").query()).toBeNull();
    await expect.element(page.getByRole("heading", { name: "Ready to hand over 1" })).toBeVisible();

    listCounterWaiting.mockResolvedValue([
      sent,
      {
        ...row,
        counts: { ...row.counts, waiting: 0, ready: 2 },
        readyAt: new Date().toISOString(),
      },
    ]);
    const readsBeforeChange = listCounterWaiting.mock.calls.length;
    stream.event("change", JSON.stringify([{ type: "ticket_items" }]));
    await vi.waitFor(() =>
      expect(listCounterWaiting.mock.calls.length).toBeGreaterThan(readsBeforeChange),
    );
    await expect.element(page.getByRole("heading", { name: "Ready to hand over 2" })).toBeVisible();
    const writeRead = deferred<(typeof sent)[]>();
    const liveRead = deferred<(typeof sent)[]>();
    listCounterWaiting
      .mockImplementationOnce(() => writeRead.promise)
      .mockImplementationOnce(() => liveRead.promise);
    const readsBeforeHandOver = listCounterWaiting.mock.calls.length;
    await page.getByRole("button", { name: "Handed over #41 Pickup cake", exact: true }).click();
    await vi.waitFor(() =>
      expect(markCollected).toHaveBeenCalledWith("paid", expect.any(String), expect.any(Object)),
    );
    await vi.waitFor(() =>
      expect(listCounterWaiting).toHaveBeenCalledTimes(readsBeforeHandOver + 1),
    );
    stream.event("change", JSON.stringify([{ type: "ticket_items" }]));
    await vi.waitFor(() =>
      expect(listCounterWaiting).toHaveBeenCalledTimes(readsBeforeHandOver + 2),
    );
    await page.getByRole("button", { name: "New order", exact: true }).click();
    await vi.waitFor(() =>
      expect(counter(el)?.shadowRoot?.querySelector("till-counter-floor")).toBeNull(),
    );
    writeRead.resolve([sent]);
    liveRead.resolve([sent]);
    await vi.waitFor(() =>
      expect(counter(el)?.counterWaiting.map(({ id }) => id)).toEqual(["sent"]),
    );
    await returnToBar();
    await expect.element(page.getByRole("heading", { name: "Ready to hand over 1" })).toBeVisible();

    await page.getByRole("button", { name: "Pay €4.00 #42 Sent soup", exact: true }).click();
    await vi.waitFor(() => expect(counter(el)?.stage).toBe("collect"));
    expect(counter(el)?.store.id).toBe("sent");
    await returnToBar();
    await page.getByRole("button", { name: "New order" }).click();
    await vi.waitFor(() =>
      expect(counter(el)?.shadowRoot?.querySelector("till-menu-browser")).not.toBeNull(),
    );
    const basket = counter(el)!;
    expect(basket.selectedServiceZoneId).toBe("bar");
    basket.store.addProduct(basket.products[0]!, "1");
    await el.updateComplete;
    expect(page.getByRole("button", { name: "Send", exact: true }).query()).toBeNull();
    await returnToBar();
    await expect.element(page.getByRole("button", { name: "New order" })).toBeVisible();
    expect(parkOrder).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBeFalsy();
    expect(basket.store.lines).toHaveLength(0);
    expect(shell(el).selectedCounterZoneId).toBe("bar");
  } finally {
    await resetPage();
  }
});

it.each([false, true])(
  "All zones follows ready orders and moved bills (handheld: %s)",
  async (smallScreen) => {
    await pageAt(smallScreen ? 390 : 1024, 844);
    try {
      const stream = liveReadFixture();
      const partial: CounterWaitingOrder = {
        id: "pickup",
        zoneId: "bar",
        orderNumber: 41,
        label: "Pickup cake",
        status: "settled",
        items: [],
        counts: { ordered: 2, waiting: 1, ready: 1, held: 0, unsent: 0 },
        total: "4.00",
        openedAt: "2026-11-27T09:00:00.000Z",
        settledAt: "2026-11-27T09:01:00.000Z",
        readyAt: "2026-11-27T09:03:00.000Z",
        collectedAt: null,
        canHandOver: true,
        serviceMode: null,
        movableDishes: [],
      };
      const ready = { ...partial, counts: { ...partial.counts, waiting: 0, ready: 2 } };
      const hidden = { ...ready, id: "elsewhere", zoneId: "shop" };
      const listCounterWaiting = vi.fn().mockResolvedValue([partial, hidden]);
      const moved: HeldOrderSummary = {
        ...parkedOrder,
        id: "moved",
        label: "Moved coffee",
        counts: ready.counts,
        sentAt: "2026-11-27T09:01:00.000Z",
        readyAt: ready.readyAt,
      };
      const listWorkingOrders = vi.fn().mockResolvedValue([
        moved,
        {
          ...parkedOrder,
          items: [
            {
              lineId: "cake",
              name: "Chocolate cake with strawberries and cream",
              quantity: "1",
              note: null,
              extras: [],
            },
          ],
        },
        { ...moved, id: partial.id },
      ]);
      const { el } = await mount(
        selection(["room", "bar"], "room"),
        { readLiveEvents: stream.read, listCounterWaiting, listWorkingOrders },
        { smallScreen },
      );
      await vi.waitFor(() => expect(stream.reads).not.toHaveLength(0));
      const overview = await allZones(el);
      expect(listCounterWaiting).toHaveBeenCalledTimes(1);
      const card = () => overview.querySelector('[data-floor-overview-counter="bar"]');
      await vi.waitFor(() => expect(card()).toHaveProperty("hint", "1 ready"));
      expect(overview.querySelectorAll("[data-parked]")).toHaveLength(1);
      const parked = overview.querySelector("[data-parked]")!;
      const box = (part: string) => parked.querySelector(`.${part}`)!.getBoundingClientRect();
      expect(box("meta").left).toBeGreaterThan(box("state").right);
      expect(box("counter-list-row").height).toBe(64);

      listCounterWaiting.mockResolvedValue([ready, hidden]);
      stream.event("ready");
      stream.event("change", JSON.stringify([{ type: "ticket_items" }]));

      const bar = page.getByRole("button", { name: /Bar.*1 ready/ });
      await vi.waitFor(() => expect(card()).toHaveProperty("hint", "2 ready"));
      expect(overview.querySelector('[data-floor-overview-counter="shop"]')).toBeNull();
      listWorkingOrders.mockResolvedValue([parkedOrder]);
      stream.event("change", JSON.stringify([{ type: "working_orders" }]));
      await expect.element(bar).toBeVisible();
      expect(page.getByRole("button", { name: /Shop.*ready to hand over/ }).query()).toBeNull();
      expect(card()?.textContent).not.toContain("Moved coffee");
      await bar.click();
      await expect.element(page.getByRole("heading", { name: "Ready to hand over" })).toBeVisible();
      await expect
        .element(page.getByRole("button", { name: "Handed over #41 Pickup cake", exact: true }))
        .toBeVisible();
    } finally {
      await resetPage();
    }
  },
);

async function destinationSlidIn(el: TillApp) {
  await vi.waitFor(() => expect(page.getByText("Where does it go?").query()).toBeTruthy());
  await slidIn(slideOf(el.shadowRoot!.querySelector("till-order-destination")!).sheet);
}

async function sendNewOrder(screen: TillCounterScreen) {
  await screen.updateComplete;
  const foot = screen.shadowRoot!.querySelector("[data-menu-foot]");
  if (foot?.checkVisibility()) await userEvent.click(foot);
  await pageEntry(/pane\/basket$/);
  await new Promise((resolve) => setTimeout(resolve, FOOT_PRESS_GUARD_MS));
  await page.getByRole("button", { name: /^Send/ }).click({ timeout: 2000 });
}

it.each([
  ["shop", "shop"],
  [null, "bar"],
] as const)(
  "opens Menu on the starting counter or first selected counter (start %s)",
  async (start, expected) => {
    const { el, api } = await mount(selection(["bar", "shop"], start));
    await navigate(el, "Menu");
    await vi.waitFor(() => expect(counter(el)?.store.unplaced).toBe(true));
    const screen = counter(el)!;
    expect(screen.selectedServiceZoneId).toBe(expected);
    await expect.poll(() => screen.shadowRoot?.querySelector("till-menu-browser")).toBeTruthy();
    if (start) {
      screen.store.addProduct(screen.products[0]!, "1");
      Object.assign(api, { previewSale: async () => ({ stations: [] }) });
      await sendNewOrder(screen);
      await destinationSlidIn(el);
      await page.getByText("A name", { exact: true }).click({ timeout: 1500 });
      await vi.waitFor(() => expect(page.getByText("Name for collection").query()).toBeTruthy());
      expect(page.getByText("Which counter?").query()).toBeNull();
    }
  },
);

it.each([390, 667])(
  "starts New order from Floor with Room’s menu even with a sole counter at %i",
  checkOrderMenu,
);
async function checkOrderMenu(width: number) {
  await pageAt(width, width === 390 ? 844 : 375);
  try {
    const room = zoneOffers("room");
    const lunch = { id: "soup-offer", menuId: "lunch", productId: "soup" };
    Object.assign(room, {
      defaultMenuId: "lunch",
      menus: servedMenus(
        [{ id: "lunch", name: "Lunch", isDefault: true, versionId: "lunch-version" }],
        [lunch],
      ),
      offers: [{ ...room.offers[0]!, ...lunch, menuName: "Lunch", name: "Soup" }],
    });
    const { el, api } = await mount(selection(["room", "shop"], "room"), {
      listZoneOffers: vi.fn(async (id: string) => (id === "room" ? room : zoneOffers(id))),
    });
    asPage(el.parentElement!, el);
    const bar = () =>
      shell(el).shadowRoot!.querySelector("[data-floor-bar]")!.getBoundingClientRect();
    const aboveBar = async (sheet: Element) => {
      await expect.poll(() => sheet.getBoundingClientRect().bottom).toBeCloseTo(bar().top, 0);
    };
    const checkStep = async (host: string) => {
      const root = el
        .shadowRoot!.querySelector(host)!
        .shadowRoot!.querySelector("wt-step-sheet")!.shadowRoot!;
      const sheet = root.querySelector('[part="sheet"]')!;
      await expect.poll(() => sheet.getBoundingClientRect().bottom).toBeCloseTo(innerHeight, 0);
      const { x, y, width, height } = bar();
      expect(el.shadowRoot!.elementFromPoint(x + width / 2, y + height / 2)).toBe(
        el.shadowRoot!.querySelector(host),
      );
      const dialog = root.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
      expect(getComputedStyle(dialog, "::backdrop").borderBottomWidth).toBe("0px");
    };
    expect(counter(el)).toBeNull();
    await navigate(el, "Menu");
    await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("room"));
    expect(api.listZoneOffers).toHaveBeenCalledWith("room");
    expect(counter(el)!.products[0]?.name).toBe("Soup");
    await expect
      .poll(() =>
        counter(el)
          ?.shadowRoot?.querySelector("[data-menu-sheet]:not([hidden])")
          ?.checkVisibility(),
      )
      .toBeTruthy();
    const screen = counter(el)!;
    await aboveBar(screen.shadowRoot!.querySelector("[data-menu-sheet]")!);
    screen.store.addProduct(screen.products[0]!, "1");
    Object.assign(api, {
      previewSale: vi.fn().mockResolvedValue({ numbered: true, needsPreparation: false }),
    });
    await sendNewOrder(screen);
    await expect.element(page.getByRole("button", { name: /A name.*Shop/ })).toBeVisible();
    await destinationSlidIn(el);
    await checkStep("till-order-destination");
    await page.getByText("A name", { exact: true }).click({ timeout: 2000 });
    await vi.waitFor(() => expect(page.getByText("Name for collection").query()).toBeTruthy());
    await checkStep("till-late-send-dialog");
    const title = document.createRange();
    title.selectNodeContents(page.getByRole("heading", { name: "Send 1 dish" }).element());
    const text = title.getBoundingClientRect();
    const back = page
      .getByRole("button", { name: "Back", exact: true })
      .element()
      .getBoundingClientRect();
    expect(Math.abs(text.top + text.height / 2 - back.top - back.height / 2)).toBeLessThan(2);
    expect(text.left - back.right).toBeLessThanOrEqual(12);
    await page.getByRole("button", { name: "Back", exact: true }).click({ timeout: 1500 });
    await vi.waitFor(() => expect(page.getByText("Where does it go?").query()).toBeTruthy());
    expect(screen.store.lines).toHaveLength(1);
  } finally {
    await resetPage();
  }
}

it("Menu starts an unplaced basket with two counters and no saved choice", async () => {
  const { el } = await mount(selection(["bar", "shop"], null));
  await navigate(el, "Menu");
  await vi.waitFor(() => expect(counter(el)?.store.unplaced).toBe(true));
  expect(counter(el)!.products.length).toBeGreaterThan(0);
});

it("offers only a collection name for Menu on a Counter-only till", async () => {
  const { el } = await mount(selection(["bar", "shop"], "bar"));
  el.startNewOrder();
  await vi.waitFor(() => expect(counter(el)?.store.unplaced).toBe(true));
  const screen = counter(el)!;
  await vi.waitFor(() => expect(screen.products.length).toBeGreaterThan(0));
  screen.store.addProduct(screen.products[0]!, "1");
  await sendNewOrder(screen);
  await vi.waitFor(() => expect(page.getByText("A name", { exact: true }).query()).toBeTruthy());
  expect(page.getByText("A table", { exact: true }).query()).toBeNull();
});

it.each([
  ["bar", "bar"],
  ["room", "room"],
  ["room", "bar"],
])("Menu starts a new order from %s with %s loaded", async (start, loaded) => {
  await pageAt(360, 800);
  try {
    const { el, api } = await mount(
      selection(start === "bar" ? ["bar"] : ["room", "bar"], start),
      { listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers(loaded)) },
      { smallScreen: true },
    );
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("till-floor-screen, [data-counter-floor]"),
      ).not.toBeNull(),
    );
    const reads = api.listZoneOffers.mock.calls.length;
    await navigate(el, "Menu");
    await expect
      .poll(() => counter(el)?.shadowRoot?.querySelector("till-menu-browser")?.checkVisibility())
      .toBe(true);
    expect(counter(el)?.selectedServiceZoneId).toBe(start);
    expect(counter(el)?.store.unplaced).toBe(start !== "bar");
    expect(api.listZoneOffers).toHaveBeenCalledTimes(reads + 1);
    expect(api.listZoneOffers).toHaveBeenLastCalledWith(start);
  } finally {
    await resetPage();
  }
});

it("starts on the Counter floor for a counter-only till and opens the basket from New order", async () => {
  const { el } = await mount(selection(["bar"], "bar"));
  const newOrder = page.getByRole("button", { name: "New order", exact: true });
  await vi.waitFor(() => expect(newOrder.query()).not.toBeNull());
  expect(counter(el)?.shadowRoot?.querySelector("till-menu-browser")).toBeNull();
  await newOrder.click();
  await vi.waitFor(() =>
    expect(counter(el)?.shadowRoot?.querySelector("till-menu-browser")).not.toBeNull(),
  );
});

it("loads the two Counter queues once at sign-in and reads no empty table map", async () => {
  const { api } = await mount(selection(["bar", "room"], "bar"));
  await vi.waitFor(() => {
    expect(page.getByRole("button", { name: "New order", exact: true }).query()).not.toBeNull();
    expect(api.listWorkingOrders).toHaveBeenCalled();
    expect(api.listCounterWaiting).toHaveBeenCalled();
  });
  expect(api.listWorkingOrders).toHaveBeenCalledTimes(1);
  expect(api.listCounterWaiting).toHaveBeenCalledTimes(1);
  expect(api.getTablesState).not.toHaveBeenCalled();
});

const parkedOrder: HeldOrderSummary = {
  id: "parked",
  orderNumber: 51,
  label: "Parked coffee",
  zoneId: "bar",
  partyId: null,
  billNumber: null,
  billName: null,
  items: [],
  signals: [],
  counts: { ordered: 1, unsent: 1, held: 0, waiting: 0, ready: 0 },
  total: "2.00",
  outstanding: "2.00",
  hasPayments: false,
  openedAt: "2026-11-27T09:00:00.000Z",
};

it.each(["number", "price"])(
  "retrieves a parked order from Counter by tapping its %s once",
  async (target) => {
    const retrieveWorkingOrder = vi.fn().mockResolvedValue({
      ...parkedOrder,
      revision: 0,
      expectedEdit: null,
      kitchenNote: {
        scope: { workingOrderId: "parked" },
        note: null,
        revision: 0,
        ownerRevision: 0,
      },
      discounts: [],
      lines: [{ menuItemId: "coffee-offer", quantity: "1.000" }],
    });
    const { el } = await mount(selection(["bar"], "bar"), {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedOrder]),
      retrieveWorkingOrder,
    });
    const row = page.getByRole("button", { name: /^No\. 51\b/ });
    await vi.waitFor(() => expect(row.query()).not.toBeNull());
    await (target === "price" ? page.getByText("€2.00", { exact: true }) : row).click();
    await vi.waitFor(() => {
      expect(counter(el)?.store.id).toBe("parked");
      expect(counter(el)?.shadowRoot?.querySelector("till-basket")).not.toBeNull();
    });
    expect(counter(el)?.store.lines.map((line) => line.product.productId)).toEqual(["coffee"]);
    expect(retrieveWorkingOrder).toHaveBeenCalledExactlyOnceWith("parked");
  },
);

it("shows the selected counter's sent and parked orders with no seated bills", async () => {
  const sent: CounterWaitingOrder = {
    id: "sent-here",
    zoneId: "bar",
    orderNumber: 53,
    label: "Sent here",
    status: "placed",
    items: [],
    counts: { ...parkedOrder.counts, unsent: 0, ready: 1 },
    total: "4.00",
    openedAt: parkedOrder.openedAt,
    settledAt: null,
    readyAt: null,
    collectedAt: null,
    canHandOver: true,
    serviceMode: "ticket_then_pay",
    movableDishes: [],
  };
  await mount(selection(["bar", "room"], "bar"), {
    listWorkingOrders: vi.fn().mockResolvedValue([
      parkedOrder,
      {
        ...parkedOrder,
        id: "seated",
        orderNumber: 52,
        partyId: "counter-party",
        tableLabel: "Seat 2",
        billNumber: 1,
        billName: "Counter seat",
        label: null,
      },
      {
        ...parkedOrder,
        id: "elsewhere",
        orderNumber: 54,
        zoneId: "shop",
        label: "Parked elsewhere",
      },
    ]),
    listCounterWaiting: vi
      .fn()
      .mockResolvedValue([
        sent,
        { ...sent, id: "unassigned", orderNumber: 55, zoneId: null, label: "Unassigned pie" },
      ]),
  });

  await expect.element(page.getByRole("button", { name: /^No\. 51\b/ })).toBeVisible();
  await expect.element(page.getByRole("button", { name: /^No\. 53 · Sent here/ })).toBeVisible();
  expect(
    page.getByRole("heading", { name: "Ready to hand over 1", exact: true }).query(),
  ).not.toBeNull();
  expect(page.getByRole("heading", { name: "Parked 1", exact: true }).query()).not.toBeNull();
  expect(
    page
      .getByRole("button", {
        name: /Counter seat|Parked coffee|Parked elsewhere|Unassigned pie|^No\. (52|54)\b/,
      })
      .query(),
  ).toBeNull();
});

it("opens a prepared counter from the narrow floor without the old queue shortcuts", async () => {
  await pageAt(390, 844);
  try {
    const { el, api } = await mount(selection(["room", "bar"], "room"), {
      listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("bar")),
    });
    await allZones(el);
    const bar = page.getByRole("button", { name: "Bar", exact: true });
    expect(bar.query()).not.toBeNull();
    expect(shell(el).shadowRoot!.querySelector("[data-counter-orders]")).toBeNull();
    const initialReads = api.listDefaultZoneOffers.mock.calls.length;
    await bar.click();
    await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("bar"));
    expect(api.listZoneOffers).not.toHaveBeenCalled();
    expect(api.listDefaultZoneOffers).toHaveBeenCalledTimes(initialReads);
    expect(shell(el).shadowRoot!.querySelector("[data-counter-orders]")).toBeNull();
  } finally {
    await resetPage();
  }
});

describe("picking a Counter zone while the basket has lines or an order is in flight", () => {
  const REFUSAL = "Could not change zones because the basket has items.";
  const heldOrder = {
    kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 0 },
    id: "wo-1",
    zoneId: "bar",
    revision: 0,
    orderNumber: 5,
    label: null,
    discounts: [],
    lines: [{ menuItemId: "coffee-offer", quantity: "1.000" }],
  };
  const emit = (source: Element, type: string, detail?: unknown) =>
    source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  const alert = (el: TillApp) =>
    appRefusals(el)
      .find((refusal) => refusal.matches('[role="alert"]'))
      ?.textContent?.trim() ?? null;
  async function requestZone(el: TillApp, zoneId: string) {
    emit(shell(el), "counter-zone-selected", { zoneId, counterFloor: true });
    await el.updateComplete;
  }

  async function retrieveFromParked(el: TillApp) {
    const store = counter(el)!.store!;
    emit(counter(el)!, "retrieve-order", { id: "wo-1" });
    await vi.waitFor(() => expect(store.lines).toHaveLength(1));
    await el.updateComplete;
    return store;
  }

  it("open bill picker can retry without hiding the other destinations", async () => {
    const { el, api } = await mount(selection(["room", "bar"], "room"));
    await navigate(el, "Menu");
    await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
    const screen = counter(el)!;
    screen.store.addProduct(screen.products[0]!, "1");
    api.listWorkingOrders.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await sendNewOrder(screen);
    await vi.waitFor(() => expect(page.getByText("A table", { exact: true }).query()).toBeTruthy());
    expect(page.getByText("A name", { exact: true }).query()).toBeTruthy();
    await destinationSlidIn(el);
    await page.getByRole("button", { name: "Try again" }).click({ timeout: 1500 });
    await vi.waitFor(() => expect(page.getByText("0 open", { exact: true }).query()).toBeTruthy());
  });

  it("open bill picker excludes tables outside the device areas", async () => {
    const { el } = await mount(selection(["bar", "shop"], "bar"), {
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([
          { ...parkedOrder, partyId: "party", tableLabel: "Terrace", zoneId: "room" },
        ]),
    });
    await navigate(el, "Menu");
    await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
    const screen = counter(el)!;
    screen.store.addProduct(screen.products[0]!, "1");
    await sendNewOrder(screen);
    await vi.waitFor(() => expect(page.getByText("0 open", { exact: true }).query()).toBeTruthy());
  });

  it("open bill picker searches sent names and separate table bills newest first", async () => {
    const table = { ...parkedOrder, partyId: "party", tableLabel: "Terrace", zoneId: "room" };
    const sam = {
      ...parkedOrder,
      id: "sam",
      label: "Sam",
      collectedAt: null,
      status: "placed",
      serviceMode: "ticket_then_pay",
      openedAt: "2026-11-27T09:05:00.000Z",
    };
    const { el } = await mount(selection(["room", "bar"], "room"), {
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([
          parkedOrder,
          { ...table, id: "one", billNumber: 1 },
          { ...table, id: "two", billNumber: 2, openedAt: "2026-11-27T09:10:00.000Z" },
        ]),
      listCounterWaiting: vi
        .fn()
        .mockResolvedValue([
          sam,
          { ...sam, id: "paid", status: "settled", label: "Paid" },
          { ...sam, id: "copy", fromCopy: true },
          { ...sam, id: "collected", collectedAt: sam.openedAt },
          { ...sam, id: "issued", invoiceNumber: "A/1" },
        ]),
    });
    await navigate(el, "Menu");
    await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
    const screen = counter(el)!;
    screen.store.addProduct(screen.products[0]!, "1");
    await sendNewOrder(screen);
    await destinationSlidIn(el);
    expect(page.getByText("3 open", { exact: true }).query()).toBeTruthy();
    await page.getByText("An open bill", { exact: true }).click();
    const sheet = el.shadowRoot!.querySelector("till-order-destination")!;
    const names = () =>
      [...sheet.shadowRoot!.querySelectorAll("wt-answer-row")].map((row) => row.label);
    await vi.waitFor(() =>
      expect(names()).toEqual(["Terrace · Bill 2", "Sam", "Terrace · Bill 1"]),
    );
    await page.elementLocator(sheet).getByRole("searchbox", { name: "Find a bill" }).fill("sam");
    await vi.waitFor(() => expect(names()).toEqual(["Sam"]));
    await page.elementLocator(sheet).getByRole("searchbox").fill("zzz");
    await expect
      .element(page.elementLocator(sheet).getByRole("status"))
      .toMatchTextContent("No results");
    await page.elementLocator(sheet).getByRole("button", { name: "Back" }).click();
    await vi.waitFor(() => expect(page.getByText("A table", { exact: true }).query()).toBeTruthy());
    expect(screen.store.unplaced).toBe(true);
    expect(screen.store.lines).toHaveLength(1);
  });

  const namedOrderPlacementCases = [
    "closed",
    "discount",
    "changed",
    "invoice",
    "lost",
    "allergy",
    "sold",
    "missing",
    "unpaid",
    "unread",
  ];
  it.each(namedOrderPlacementCases)(
    "open bill picker sends to a named order (%s)",
    async (kind) => {
      const sam = {
        id: "sam",
        label: "Sam",
        status: "placed",
        orderNumber: 52,
        movableDishes: [],
        serviceMode: "ticket_then_pay",
        zoneId: "shop",
        collectedAt: null,
        openedAt: parkedOrder.openedAt,
        total: "5.00",
        counts: parkedOrder.counts,
        items: [],
      };
      const moveBill = vi
        .fn()
        .mockRejectedValueOnce({ code: "menu.version_changed" })
        .mockResolvedValue({ partyId: null, billId: "sam" });
      const invoice = invoiceOf("7.00");
      if (kind === "discount")
        moveBill.mockReset().mockRejectedValue({ code: "line_recall.discounted" });
      if (kind === "allergy")
        moveBill.mockReset().mockRejectedValue({ code: "bill.allergy_answered" });
      if (kind === "invoice")
        moveBill.mockReset().mockResolvedValue({ partyId: null, billId: "sam", invoice });
      if (["lost", "unpaid", "unread"].includes(kind))
        moveBill.mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
      const getFiledTicket = vi.fn().mockResolvedValue(invoice);
      const edit = (billId: string) => ({
        billId,
        editorVersion: 0,
        draftId: null,
        draftRevision: null,
      });
      const read = deferred<void>();
      const getTabLines = vi.fn(async () => {
        if (kind === "changed") await read.promise;
        return {
          revision: 7,
          lines: [line({ id: "sent", name: "Coffee", quantity: "1", unitPriceGross: "2.00" })],
        };
      });
      const { el, api } = await mount(selection(["room", "shop"], "room"), {
        listCounterWaiting: vi.fn().mockResolvedValue([sam]),
        retrievePlacedOrder: vi.fn().mockResolvedValue({
          ...sam,
          revision: 7,
          canAddRound: kind !== "closed",
          discounts: [],
          kitchenNote: {
            scope: { workingOrderId: "sam" },
            note: null,
            revision: 0,
            ownerRevision: 7,
          },
          lines: [{ workingOrderLineId: "sent", menuItemId: "other-coffee", quantity: "1.000" }],
        }),
        getFindBill: async (id: string) => ({ workingOrderId: id, partyId: null, edit: edit(id) }),
        parkOrder: vi.fn().mockResolvedValue({ orderNumber: 51 }),
        getFiledTicket,
        getBillBalance: vi.fn().mockResolvedValue({ status: kind === "lost" ? "settled" : "open" }),
        retrieveWorkingOrder: vi
          .fn()
          .mockRejectedValue(
            kind === "unread"
              ? new TypeError("Failed to fetch")
              : { code: "working_order.not_found" },
          ),
        getTabLines,
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
        moveBill,
      });
      await navigate(el, "Menu");
      await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
      const screen = counter(el)!;
      const source = screen.store.id;
      screen.store.addProduct(screen.products[0]!, "1");
      await sendNewOrder(screen);
      await destinationSlidIn(el);
      await page.getByText("An open bill", { exact: true }).click();
      api.listZoneOffers.mockResolvedValue(otherMenu("shop", kind === "changed" ? "3.00" : "2.00"));
      if (kind === "missing")
        api.listZoneOffers.mockResolvedValue({ ...zoneOffers("shop"), offers: [] });
      if (kind === "sold") {
        const offers = zoneOffers("shop");
        offers.offers[0]!.available = false;
        api.listZoneOffers.mockResolvedValue(offers);
      }
      const sheet = page.elementLocator(el.shadowRoot!.querySelector("till-order-destination")!);
      await sheet.getByText("Sam", { exact: true }).click();
      if (kind === "closed" || kind === "discount") {
        const message =
          kind === "closed"
            ? "Sam — That bill is no longer open."
            : "Sam — Moving this order would lose a dish discount.";
        await vi.waitFor(() => expect(sheet.getByText(message).query()).toBeTruthy());
        if (kind === "closed") {
          expect(moveBill).not.toHaveBeenCalled();
          await sheet.getByRole("button", { name: "Back" }).click();
          await expect.element(sheet.getByText("A name", { exact: true })).toBeVisible();
        } else {
          await destinationSlidIn(el);
          await sheet.getByText("An open bill", { exact: true }).click();
          await expect.element(sheet.getByRole("searchbox")).toBeVisible();
        }
        expect(sheet.getByText(message).query()).toBeNull();
        return;
      }
      if (kind === "sold")
        return vi.waitFor(() =>
          expect(sheet.getByText("Coffee is not available").query()).toBeTruthy(),
        );
      if (kind === "unpaid") {
        await vi.waitFor(() => expect(screen.store.id).toBe("sam"));
        expect(moveBill).toHaveBeenCalledOnce();
        return;
      }
      if (kind === "missing" || kind === "unread") {
        const message =
          kind === "missing"
            ? "Coffee is not on this counter’s menu."
            : "Request unsuccessful, please try again.";
        await vi.waitFor(() => expect(sheet.getByText(message).query()).toBeTruthy());
        expect(screen.store.id).toBe(source);
        return;
      }
      if (kind === "allergy") {
        await vi.waitFor(() =>
          expect(
            sheet.getByText("Sam — This order already has an allergy answer.").query(),
          ).toBeTruthy(),
        );
        expect(screen.store.id).toBe(source);
        expect(sheet.getByText("A name", { exact: true }).query()).toBeTruthy();
        return;
      }
      if (kind !== "changed") {
        await vi.waitFor(() =>
          expect(
            el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result.invoiceNumber,
          ).toBe("F-0007"),
        );
        expect(moveBill).toHaveBeenCalledOnce();
        if (kind === "lost") expect(getFiledTicket).toHaveBeenCalledWith("sam");
        expect(screen.store.id).not.toBe(source);
        return;
      }
      await vi.waitFor(() =>
        expect(sheet.getByText("Order for Sam. Check before sending.").query()).toBeTruthy(),
      );
      await expect.element(sheet.getByRole("button", { name: "Pay", exact: true })).toBeDisabled();
      expect(sheet.getByText("€2.00", { exact: true }).query()).toBeTruthy();
      expect(sheet.getByText(/€3\.00/).query()).toBeTruthy();
      expect(moveBill).not.toHaveBeenCalled();
      api.listZoneOffers.mockResolvedValue(otherMenu("shop", "4.00", "v3"));
      const send = sheet.getByRole("button", { name: "Send 1" });
      await send.click();
      await vi.waitFor(() => expect(sheet.getByText(/€4\.00/).query()).toBeTruthy());
      expect(moveBill).toHaveBeenCalledOnce();
      expect(screen.store.total).toBe("2.00");
      await send.click();
      await vi.waitFor(() => expect(moveBill).toHaveBeenCalledTimes(2));
      await reopenSam(el);
      await vi.waitFor(() => expect(getTabLines).toHaveBeenCalled());
      const locked = screen.store.editsLocked;
      read.resolve();
      expect(locked).toBe(true);
      for (const [i, version] of ["v2", "v3"].entries()) {
        expect(moveBill.mock.calls[i]).toMatchObject([
          source,
          { counter: { zoneId: "shop" } },
          { expectedEdits: [source, "sam"].sort().map(edit) },
          {
            placement: {
              targetBillId: "sam",
              targetRevision: 7,
              lines: [{ menuItemId: "coffee-offer", menuVersionId: version }],
            },
          },
        ]);
      }
      await vi.waitFor(() => expect(screen.store.id).toBe("sam"));
      expect(screen.store.lines).toHaveLength(1);
    },
  );

  const collectionCases = [
    "set",
    "room",
    "garden",
    "missing",
    null,
    "pair",
    "equal",
    "double",
    "lost",
    "unplaced",
    "elsewhere",
  ] as const;
  it.each(collectionCases)(
    "starts Menu in a room with multiple counters (start %s)",
    async (scenario) => {
      const set = scenario === "set";
      const pair = scenario === "pair";
      const double = scenario === "double" || scenario === "equal";
      const send = pair || double ? "Send 2" : "Send 1";
      const price = scenario === "equal" ? "2.00" : "3.00";
      const placeOrder = vi.fn().mockResolvedValue(undefined);
      const refused = scenario === "unplaced" || scenario === "elsewhere";
      const start =
        scenario === "lost" || refused || pair || double || set
          ? null
          : scenario === "missing"
            ? "garden"
            : scenario;
      await pageAt(1180, 820);
      onTestFinished(resetPage);
      const parkOrder = vi.fn().mockResolvedValue({ orderNumber: 51 });
      const ids = start === "room" ? ["bar", "shop", "room"] : ["room", "garden", "bar", "shop"];
      const { el, api } = await mount(
        selection(ids, start),
        { parkOrder, listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("shop")) },
        {},
        ["payment.take"],
      );
      if (set) {
        const source = { ...zoneOffers("room"), setMenus: [coffeeLunch("version", "2.00")] };
        api.listZoneOffers.mockResolvedValue(source);
        api.listDefaultZoneOffers.mockResolvedValue(source);
      }
      if (pair) {
        const room = zoneOffers("room");
        room.offers.push({
          ...room.offers[0]!,
          id: "second",
          unitPrice: "4.00",
          grossPrice: "4.00",
        });
        api.listZoneOffers.mockResolvedValue(room);
      }
      await navigate(el, "Menu");
      await vi.waitFor(() => expect(counter(el)?.store.unplaced).toBe(true));
      expect(counter(el)!.selectedServiceZoneId).toBe(start ?? "room");
      expect(api.listZoneOffers).toHaveBeenCalledWith(start ?? "room");
      expect(api.setServiceZone.mock.lastCall).toEqual([start ?? "room"]);
      const screen = counter(el)!;
      await vi.waitFor(() => expect(screen.products.length).toBeGreaterThan(0));
      screen.store.addProduct(screen.products[0]!, double ? "2" : "1");
      if (pair)
        screen.store.addProduct(
          { ...screen.products[0]!, menuItemId: "second", unitPrice: decimal("4.00") },
          "1",
        );
      await vi.waitFor(() => {
        const foot = screen.shadowRoot!.querySelector("till-tender-pay")!.shadowRoot!;
        expect(foot.querySelector('[data-foot="pay"]')?.getAttribute("variant")).toBe("secondary");
        expect(foot.querySelector('[data-foot="send"]')?.getAttribute("variant")).toBe("primary");
      });
      if (set) screen.store.lines[0]!.setMenuId = "lunch";
      emit(screen, "place-order", {});
      await destinationSlidIn(el);
      await page.getByText("A name", { exact: true }).click({ timeout: 1500 });
      await vi.waitFor(() => expect(page.getByText("Which counter?").query()).toBeTruthy());
      const dialog = el.shadowRoot!.querySelector("till-late-send-dialog")!;
      await slidIn(slideOf(dialog).sheet);
      const button = (name: string) =>
        page.elementLocator(dialog).getByRole("button", { name, exact: true });
      if (start === "room") {
        for (const name of ["Bar", "Shop"]) expect(button(name).query()).toBeTruthy();
        await button("Back").click();
        await vi.waitFor(() => expect(page.getByText("Where does it go?").query()).toBeTruthy());
        await browserBack(el);
      } else {
        const id = screen.store.id;
        const edit = { billId: id, editorVersion: 0, draftId: null, draftRevision: null };
        const code = "service_zone.offer_not_allowed";
        const moveBill = vi.fn().mockRejectedValue({ code, menuItemId: "coffee-offer" });
        const moved = { ...heldOrder, id, revision: 1, zoneId: "shop", label: "Sam" };
        const rows = pair || double ? ["a", "b"] : [];
        Object.assign(api, {
          getFindBill: async () => ({ workingOrderId: id, partyId: null, edit }),
          retrieveWorkingOrder: async () => ({
            ...moved,
            unplaced: scenario === "unplaced",
            zoneId: scenario === "elsewhere" ? "bar" : "shop",
          }),
          getTabLines: async () => ({
            lines: rows.map((id, i) => ({
              id,
              lineNo: i + 1,
              firedAt: null,
              state: null,
              unitPrecision: 0,
              portion: true,
              quantity: "1",
              priceQuantity: "1",
              sentAt: null,
              menuItemId: "other-coffee",
              productId: "coffee",
              unitPriceGross: price,
            })),
            revision: 1,
          }),
          moveBill,
          placeOrder,
        });
        if (scenario === "garden") {
          screen.store.lines[0]!.extras = [
            { listId: "milk", productId: "oat", name: "Oat milk", price: "0.50", quantity: 1 },
          ];
          moveBill.mockRejectedValueOnce({
            code,
            menuItemId: "coffee-offer",
            reason: "extra",
            extraId: "oat",
          });
        }
        if (scenario === "lost" || refused)
          moveBill.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        else if (!start) {
          moveBill.mockResolvedValueOnce({ billId: id, partyId: null });
          const coffee = { menuItemId: "other-coffee", quantity: "1.000" };
          moved.lines = rows.length
            ? rows.map((workingOrderLineId) => ({ ...coffee, workingOrderLineId }))
            : [coffee];
          const shop = otherMenu("shop", price);
          shop.service.periodOccurrenceKey = "shop-lunch";
          if (set) {
            Object.assign(moved.lines[0]!, {
              menuItemId: "coffee-offer",
              menuVersionId: "v2",
              setMenuId: "lunch",
            });
            shop.setMenus = [coffeeLunch("v2", "3.00")];
          }
          api.listZoneOffers.mockResolvedValue(shop);
        }
        await page.getByRole("textbox", { name: /Name for collection/ }).fill("Sam");
        await expect.element(button(send)).toBeDisabled();
        await button("Shop").click();
        await button(send).click({ timeout: 1500 });
        await vi.waitFor(() => expect(moveBill).toHaveBeenCalledOnce());
        expect(moveBill.mock.calls[0]).toEqual([
          id,
          { counter: { zoneId: "shop" } },
          expect.objectContaining({ expectedEdits: [edit] }),
          expect.objectContaining({ placement: expect.objectContaining({ revision: 0 }) }),
        ]);
        if (scenario === "equal") {
          await vi.waitFor(() => expect(placeOrder).toHaveBeenCalledOnce());
          return;
        }
        if (refused) {
          await vi.waitFor(() => expect(alert(el)).toBe("Request unsuccessful, please try again."));
          expect(screen.store.unplaced).toBe(true);
          expect(screen.shadowRoot!.querySelector("wt-banner")).toBeNull();
        } else if (!start) {
          const warning = page.getByText("Placed at Shop. Check before sending.");
          await expect.element(warning).toBeVisible();
          if (set) {
            expect(page.getByText("+€2.00", { exact: true }).query()).toBeTruthy();
            expect(page.getByText(/\+€3\.00/).query()).toBeTruthy();
            expect(placeOrder).not.toHaveBeenCalled();
            return;
          }
          if (scenario === "lost") {
            expect(screen.store.lines[0]?.placementReview?.before).toBeUndefined();
          } else {
            expect(
              screen.store.lines.map((l) => l.placementReview?.before?.product.unitPrice),
            ).toEqual(pair ? ["2.00", "4.00"] : ["2.00"]);
          }
          if (double) expect(screen.store.lines[0]?.quantity).toBe("2");
          if (pair) expect(page.getByText("Shop price").all()).toHaveLength(2);
          const rect = (q: string) => screen.shadowRoot!.querySelector(q)!.getBoundingClientRect();
          expect(rect("#counter-title").bottom).toBeLessThanOrEqual(rect("wt-banner").top);
          expect(counter(el)?.selectedServiceZoneId).toBe("shop");
          expect(screen.selectedMenuId).toBe(scenario === "lost" ? "menu" : "other");
          const menu = screen.shadowRoot!.querySelector("till-menu-browser")!;
          await expect
            .element(page.elementLocator(menu).getByText("Coffee", { exact: true }))
            .toBeVisible();
          expect(screen.store.unplaced).toBe(false);
        } else {
          expect(
            page
              .getByText(
                scenario === "garden"
                  ? "Oat milk is not offered with Coffee on this counter’s menu."
                  : "Coffee is not on this counter’s menu.",
              )
              .query(),
          ).toBeTruthy();
          expect(screen.store.unplaced).toBe(true);
          await browserBack(el);
        }
      }
      emit(shell(el), "screen-select", { screen: "floor" });
      await vi.waitFor(() => expect(counter(el)).toBeNull());
      const unplaced = expect.objectContaining({ unplaced: true });
      expect(parkOrder).toHaveBeenCalledExactlyOnceWith(unplaced);
    },
  );

  it("parks a New order without a destination and clears that choice for Counter", async () => {
    const parkOrder = vi.fn().mockResolvedValue({ orderNumber: 51 });
    const { el } = await mount(selection(["room", "bar"], "room"), { parkOrder });
    el.startNewOrder();
    await vi.waitFor(() =>
      expect(counter(el)?.shadowRoot?.querySelector("till-menu-browser")).toBeTruthy(),
    );
    const screen = counter(el)!;
    screen.store.addProduct(screen.products[0]!, "1");
    emit(shell(el), "screen-select", { screen: "floor" });
    await vi.waitFor(() => expect(counter(el)).toBeNull());
    expect(parkOrder).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ unplaced: true }));
    expect(screen.store.unplaced).toBe(false);
  });

  it("keeps custom items out of a reopened order awaiting a destination", async () => {
    const { el } = await mount(selection(["bar"], "bar"), {
      retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...heldOrder, unplaced: true }),
    });
    const store = await retrieveFromParked(el);
    const menu = counter(el)!.shadowRoot!.querySelector("till-menu-browser")!;
    expect(menu.shadowRoot!.querySelector('[data-kind="custom_item"]')).toBeNull();
    expect(store.unplaced).toBe(true);
  });

  it("keeps a retrieved basket open when the same Counter zone is chosen", async () => {
    const { el, api } = await mount(selection(["bar", "shop"], "bar"), {
      retrieveWorkingOrder: vi.fn().mockResolvedValue(heldOrder),
    });
    const store = await retrieveFromParked(el);
    await requestZone(el, "bar");

    await vi.waitFor(() =>
      expect(counter(el)!.shadowRoot!.querySelector("till-menu-browser")).not.toBeNull(),
    );
    expect(store.lines.map((line) => line.product.productId)).toEqual(["coffee"]);
    expect(alert(el)).toBeNull();
    expect(api.listZoneOffers).not.toHaveBeenCalled();

    expect(counter(el)!.selectedServiceZoneId).toBe("bar");
  });

  it("parks once on leaving for Floor, returns to an empty counter, and one Back reaches the floor", async () => {
    const parkOrder = vi.fn().mockResolvedValue({ orderNumber: 51 });
    const { el, api } = await mount(selection(["bar", "shop", "room"], "bar"), { parkOrder });
    const store = counter(el)!.store!;
    store.addProduct(counter(el)!.products[0]!, "1");
    emit(shell(el), "screen-select", { screen: "floor" });
    await vi.waitFor(() => expect(counter(el)).toBeNull());
    expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
    await vi.waitFor(() => expect(location.pathname).toBe("/app/tabs/floor"));
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
    expect(parkOrder.mock.calls[0]![0]).not.toHaveProperty("unplaced");
    const floorIndex = navigationGuardFor(window)!.position.index;
    const push = vi.spyOn(history, "pushState");

    try {
      await allZones(el);
      await page.getByRole("button", { name: "Bar", exact: true }).click();

      await vi.waitFor(() => expect(counter(el)).not.toBeNull());
      expect(pushedPaths(push)).toEqual(["/app/tabs/counter/zone/bar"]);
    } finally {
      push.mockRestore();
    }
    expect(location.pathname).toBe("/app/tabs/counter/zone/bar");
    expect(counter(el)!.store).toBe(store);
    expect(store.lines).toHaveLength(0);
    expect(parkOrder).toHaveBeenCalledOnce();
    expect(alert(el)).toBeNull();
    expect(api.listZoneOffers).toHaveBeenCalledExactlyOnceWith("bar");
    expect(counter(el)?.selectedServiceZoneId).toBe("bar");

    await browserBack(el);
    expect(location.pathname).toBe("/app/tabs/floor");
    expect(counter(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
    await browserBack(el);
    await expect.poll(() => navigationGuardFor(window)!.position.index).toBe(floorIndex - 1);
    expect(location.pathname).toBe("/app/tabs/counter");
    await vi.waitFor(() => expect(counter(el)).not.toBeNull());
    expect(counter(el)!.store).toBe(store);
    expect(store.lines).toHaveLength(0);
    expect(parkOrder).toHaveBeenCalledOnce();
    expect(alert(el)).toBeNull();
    expect(api.listZoneOffers).toHaveBeenCalledExactlyOnceWith("bar");
    expect(counter(el)?.selectedServiceZoneId).toBe("bar");
  });

  it("leaves an unplaced order from Bills on All zones", async () => {
    const park = { ...parkedOrder, id: heldOrder.id, zoneId: "room", unplaced: true };
    const bill = billRow({
      workingOrderId: park.id,
      orderNumber: park.orderNumber,
      tables: [],
      zoneId: park.zoneId,
      label: park.label,
      state: "held",
      paid: "0.00",
      total: park.total,
      stillOwed: park.outstanding,
    });
    const { el } = await mount(selection(["room", "shop", "bar"], "room"), {
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listTransactions: vi.fn().mockResolvedValue(openPage([bill])),
      getFindBill: vi.fn().mockResolvedValue(bill),
      listWorkingOrders: vi.fn().mockResolvedValue([park]),
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValue({ ...heldOrder, zoneId: "room", unplaced: true }),
    });
    await navigate(el, "Bills");
    const floor = () => el.shadowRoot!.querySelector("till-floor-screen");
    await page.getByRole("button", { name: /51 · Parked coffee/ }).click({ timeout: 2000 });
    await expect.poll(() => counter(el)?.store.id).toBe(heldOrder.id);
    await page.getByRole("button", { name: "Back to All zones" }).click({ timeout: 2000 });
    await expect
      .poll(() => floor()?.shadowRoot?.querySelector("[data-floor-overview]"))
      .toBeTruthy();
    expect(floor()?.shadowRoot?.querySelector("[data-find-bill]")).toBeNull();
  });

  it.each([
    { smallScreen: true, ids: ["room", "garden"] },
    { smallScreen: false, ids: ["room", "garden"] },
    { smallScreen: false, ids: ["room", "shop"] },
    { smallScreen: false, ids: ["room", "shop", "bar"] },
  ])(
    "reopens only unplaced room parks (small screen $smallScreen, zones $ids)",
    async ({ smallScreen, ids }) => {
      const park = { ...parkedOrder, id: heldOrder.id, zoneId: "room", unplaced: true };
      const { el, api } = await mount(
        selection(ids, "room"),
        {
          listWorkingOrders: vi.fn().mockResolvedValue([
            park,
            { ...park, id: "ordinary", orderNumber: 52, unplaced: undefined },
            {
              ...park,
              id: "outside",
              orderNumber: 53,
              zoneId: ids.includes("bar") ? "garden" : "bar",
            },
          ]),
          retrieveWorkingOrder: vi
            .fn()
            .mockResolvedValue({ ...heldOrder, zoneId: "room", unplaced: true }),
        },
        { smallScreen },
      );
      await allZones(el);
      await vi.waitFor(() =>
        expect(page.getByRole("button", { name: /^No\. 51/ }).query()).not.toBeNull(),
      );
      expect(page.getByRole("button", { name: /^No\. (52|53)/ }).query()).toBeNull();
      await page.getByRole("button", { name: /^No\. 51/ }).click();
      await vi.waitFor(() => expect(counter(el)?.store.id).toBe(heldOrder.id));
      expect(counter(el)!.store.unplaced).toBe(true);
      expect(counter(el)!.selectedServiceZoneId).toBe("room");
      if (!ids.includes("shop")) return;
      const id = heldOrder.id;
      const edit = { billId: id, editorVersion: 0, draftId: null, draftRevision: null };
      const setWorkingOrderLabel = vi.fn().mockResolvedValue({ revision: 3 });
      const moveBill = vi.fn().mockRejectedValue({ code: "line_recall.discounted" });
      Object.assign(api, {
        setWorkingOrderLabel,
        getFindBill: async () => ({ workingOrderId: id, partyId: null, edit }),
        moveBill,
      });
      emit(counter(el)!, "place-order", {});
      await destinationSlidIn(el);
      await page.getByText("A name", { exact: true }).click({ timeout: 2000 });
      await page.getByRole("textbox", { name: /Name for collection/ }).fill("Sam");
      const shop = page.getByRole("button", { name: "Shop", exact: true });
      if (ids.includes("bar")) await shop.click();
      else expect(shop.query()).toBeNull();

      await page
        .elementLocator(el.shadowRoot!.querySelector("till-late-send-dialog")!)
        .getByRole("button", { name: "Send 1" })
        .click({ timeout: 2000 });
      await vi.waitFor(() => expect(moveBill).toHaveBeenCalledOnce());
      const saved = expect.objectContaining({ label: "Sam", revision: 0 });
      expect(setWorkingOrderLabel).toHaveBeenCalledWith(id, saved);
      expect(moveBill.mock.calls[0]![3].placement.revision).toBe(3);
    },
  );

  it("opens a parked order from All zones", async () => {
    const { el } = await mount(selection(["room", "bar"], "room"), {
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([{ ...parkedOrder, id: heldOrder.id, label: "Lunch" }]),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(heldOrder),
    });
    await allZones(el);
    expect(page.getByRole("button", { name: /Lunch/ }).query()).toBeNull();
    await page.getByRole("button", { name: /^No\. 51/ }).click({ timeout: 2000 });
    await vi.waitFor(() => expect(counter(el)?.store?.id).toBe(heldOrder.id));
    await page.getByRole("button", { name: "Back to Bar", exact: true }).click({ timeout: 2000 });
    await expect
      .poll(() => counter(el)?.shadowRoot?.querySelector("till-counter-floor"))
      .toBeTruthy();
    expect(counter(el)?.selectedServiceZoneId).toBe("bar");
  });

  it("returns a retrieved order to Parked on All zones once", async () => {
    const { el } = await mount(selection(["bar", "room"], "bar"), {
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([parkedOrder, { ...parkedOrder, id: heldOrder.id }]),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(heldOrder),
    });
    const store = await retrieveFromParked(el);
    expect(store.id).toBe(heldOrder.id);
    emit(shell(el), "screen-select", { screen: "floor" });
    await vi.waitFor(() => expect(counter(el)).toBeNull());
    await allZones(el);
    const floor = el.shadowRoot!.querySelector("till-floor-screen")!;
    await vi.waitFor(() =>
      expect(
        [...floor.shadowRoot!.querySelectorAll("[data-parked]")].map((row) =>
          row.getAttribute("data-parked"),
        ),
      ).toEqual([parkedOrder.id, heldOrder.id]),
    );
  });

  it("clears the basket refusal but leaves any other message", async () => {
    const { el } = await mount(selection(["bar", "shop"], "bar"));
    counter(el)!.store!.addProduct(counter(el)!.products[0]!, "1");

    await requestZone(el, "shop");
    await vi.waitFor(() => expect(alert(el)).toBe(REFUSAL));
    await requestZone(el, "bar");
    await vi.waitFor(() => expect(alert(el)).toBeNull());

    Object.assign(el, { errorKey: "held.stale" });
    await el.updateComplete;
    const shown = alert(el);
    expect(shown).not.toBeNull();
    expect(shown).not.toBe(REFUSAL);
    await requestZone(el, "bar");
    expect(alert(el)).toBe(shown);
  });

  it("still refuses another zone after a retrieve opens the basket", async () => {
    const { el, api } = await mount(selection(["bar", "shop"], "bar"), {
      retrieveWorkingOrder: vi.fn().mockResolvedValue(heldOrder),
    });
    const store = await retrieveFromParked(el);

    await requestZone(el, "shop");

    await vi.waitFor(() => expect(alert(el)).toBe(REFUSAL));
    expect(counter(el)!.selectedServiceZoneId).toBe("bar");
    expect(counter(el)!.shadowRoot!.querySelector("till-basket")).not.toBeNull();
    expect(store.lines).toHaveLength(1);
    expect(api.listZoneOffers).not.toHaveBeenCalled();
  });

  it("explains the pending order when a zone change is refused with an empty basket", async () => {
    const { el, api } = await mount(selection(["bar", "shop"], "bar"));
    expect(counter(el)!.store.lines).toHaveLength(0);
    Object.assign(el, { submitting: true });

    await requestZone(el, "bar");
    expect(counter(el)!.shadowRoot!.querySelector("till-basket")).not.toBeNull();
    expect(alert(el)).toBeNull();

    await requestZone(el, "shop");
    await vi.waitFor(() =>
      expect(alert(el)).toBe("Could not change zones while an order is in progress."),
    );
    expect(counter(el)!.selectedServiceZoneId).toBe("bar");
    expect(counter(el)!.shadowRoot!.querySelector("till-basket")).not.toBeNull();
    expect(api.listZoneOffers).not.toHaveBeenCalled();

    await requestZone(el, "bar");
    expect(alert(el)).toBeNull();
  });

  it("keeps history and stations unchanged on the edited order's own zone", async () => {
    const { el, api } = await mount(selection(["bar", "shop"], "bar"));
    expect(location.pathname).toBe("/app/tabs/counter");

    const stationReads = api.listStations.mock.calls.length;
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    try {
      expect(counter(el)!.shadowRoot!.querySelector("till-counter-floor")).not.toBeNull();
      await page.getByRole("button", { name: "New order", exact: true }).click();
      counter(el)!.store.addProduct(counter(el)!.products[0]!, "1");

      const edited = navigationGuardFor(window)!.position.index;
      push.mockClear();
      replace.mockClear();
      await requestZone(el, "bar");
      expect(push).not.toHaveBeenCalled();
      expect(replace).not.toHaveBeenCalled();
      expect(navigationGuardFor(window)!.position.index).toBe(edited);
      expect(api.listStations).toHaveBeenCalledTimes(stationReads);
      expect(alert(el)).toBeNull();
      expect(location.pathname).toBe("/app/tabs/counter/pane/basket");
      expect(counter(el)!.shadowRoot!.querySelector("till-menu-browser")).not.toBeNull();
    } finally {
      push.mockRestore();
      replace.mockRestore();
    }
  });
});

it("a line added while a zone read is pending keeps the original zone and price", async () => {
  let answer!: (value: ZoneOffers) => void;
  const pending = new Promise<ZoneOffers>((resolve) => {
    answer = resolve;
  });
  const { el, api } = await mount(selection(["bar", "shop"], "bar"), {
    listZoneOffers: vi.fn(() => pending),
  });
  shell(el).dispatchEvent(
    new CustomEvent("counter-zone-selected", {
      detail: { zoneId: "shop" },
      bubbles: true,
      composed: true,
    }),
  );
  expect(api.listZoneOffers).toHaveBeenCalledOnce();
  const store = counter(el)!.store!;
  store.addProduct(counter(el)!.products[0]!, "1");
  answer(zoneOffers("shop"));
  await pending;
  await el.updateComplete;
  expect(counter(el)!.selectedServiceZoneId).toBe("bar");
  expect(store.lines).toHaveLength(1);
  expect(store.lines[0]!.product.unitPrice).toBe("2.00");
  expect(api.setServiceZone).toHaveBeenCalledExactlyOnceWith("bar");
});

it("a hidden history destination resolves to the selected Floor rather than Counter", async () => {
  history.replaceState(null, "", "/app/tabs/counter");
  const { el, api } = await mount(selection(["garden"], "garden"));
  expect(counter(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  expect(api.setServiceZone).not.toHaveBeenCalled();
  expect(location.pathname).toBe("/app/tabs/floor");
});

it.each(["device_profile.no_service_zone", "service_zone.default_missing"])(
  "a scope lost before offers answer blocks new Counter work (%s)",
  async (code) => {
    const { el, api } = await mount(selection(["bar"], "bar"), {
      listDefaultZoneOffers: vi.fn().mockRejectedValue({ code }),
    });
    expect(counter(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-device-zones-empty]")).not.toBeNull();
    expect(api.setServiceZone).not.toHaveBeenCalled();
  },
);

async function openZones(el: TillApp) {
  shell(el).dispatchEvent(new CustomEvent("open-device-zones", { bubbles: true, composed: true }));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).not.toBeNull(),
  );
  const dialog = el.shadowRoot!.querySelector("till-device-zones-dialog")!;
  await vi.waitFor(() => expect(dialog.loading).toBe(false));
  return dialog;
}
it("a wide till can open Choose zones from More after its opening read fails", async () => {
  const chosen = selection(["bar"], "bar");
  const { el } = await mount(chosen, {
    getDeviceZones: vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(chosen),
  });
  const empty = el.shadowRoot!.querySelector("[data-device-zones-empty]")!;
  expect(empty.textContent).toContain(t("device_zones.read_failed"));
  expect(empty.querySelector('.first-read-notice [role="alert"]')?.textContent?.trim()).toBe(
    t("device_zones.read_failed"),
  );
  expect(empty.querySelector("[data-first-read-retry]")).not.toBeNull();
  const chooser = await openTillMore(shell(el), "phone");
  await userEvent.click(chooser.querySelector<HTMLElement>(".choose-zones")!);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).not.toBeNull(),
  );
});
it("empty-scope Settings reaches zones without a selling screen", async () => {
  const { el, api } = await mount({ ...selection([], null), zones: [] });
  const settings = el.shadowRoot!.querySelector<HTMLElement>("[data-open-device-settings]");
  expect(settings).not.toBeNull();
  await userEvent.click(settings!);
  await el.updateComplete;
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-settings-zones]")!);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).not.toBeNull(),
  );
  expect(api.getDeviceZones).toHaveBeenCalledTimes(2);
});
it("empty-scope Settings opens the device's equipment in its place", async () => {
  const { el } = await mount(
    { ...selection([], null), zones: [] },
    { getDeviceEquipment: vi.fn().mockResolvedValue(NFC_EQUIPMENT) },
  );
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-open-device-settings]")!);
  await el.updateComplete;
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-settings-equipment]")!);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-equipment-dialog")).not.toBeNull(),
  );
  expect(el.shadowRoot!.querySelector("[data-settings-equipment]")).toBeNull();
});
it("keeps the Spanish device Settings buttons apart at phone width", async () => {
  try {
    await pageAt(1280, 800);
    const { el } = await mount({ ...selection([], null), zones: [] });
    const row = el.shadowRoot!.querySelector(".zone-recovery-actions")!.getBoundingClientRect();
    expect(row.width).toBe(576);
    expect(row.left + row.right).toBeCloseTo(window.innerWidth, 0);
    await userEvent.click(
      el.shadowRoot!.querySelector<HTMLElement>("[data-open-device-settings]")!,
    );
    setLocale("es-ES");
    await el.updateComplete;
    await page.viewport(390, 844);
    expect(window.innerWidth).toBe(390);

    const hardware = el.shadowRoot!.querySelector("[data-settings-equipment]")!;
    const zones = el.shadowRoot!.querySelector("[data-settings-zones]")!;
    expect(zones.textContent?.trim()).toBe(t("device_zones.title", "es-ES"));
    const first = hardware.shadowRoot!.querySelector("button")!.getBoundingClientRect();
    const second = zones.shadowRoot!.querySelector("button")!.getBoundingClientRect();
    expect(second.right).toBeCloseTo(zones.parentElement!.getBoundingClientRect().right, 0);
    expect(Math.max(second.top - first.bottom, second.left - first.right)).toBeGreaterThanOrEqual(
      8,
    );
  } finally {
    await resetPage();
  }
});
it.each([390, 1024])(
  "puts the device Settings window's lone Cerrar at its left on the shared row, at %i px",
  async (width) => {
    onTestFinished(resetPage);
    await usePhoneFont();
    await pageAt(width, 844);
    const { el } = await mount({ ...selection([], null), zones: [] });
    await userEvent.click(
      el.shadowRoot!.querySelector<HTMLElement>("[data-open-device-settings]")!,
    );
    setLocale("es-ES");
    await el.updateComplete;
    const row = el
      .shadowRoot!.querySelector("[data-settings-zones]")!
      .closest("wt-dialog")!
      .querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(() => expectLoneActionAtLeft(row, t("equipment.close", "es-ES")), 5_000);
    expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("wt-button"));
  },
);
it("retrying a failed settings read preserves edits and an action refusal", async () => {
  const { el, api } = await mount(selection(["bar", "room"], "bar"), {
    setDeviceZones: refusedSave(409, "device_zones.changed", {}),
  });
  const dialog = await openZones(el);
  await userEvent.click(
    dialog.shadowRoot!.querySelector<HTMLInputElement>(
      'input[name="starting-zone"][value="room"]',
    )!,
  );
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-zones-save]")!);
  await vi.waitFor(() => expect(dialog.busy).toBe(false));
  expect(dialog.refusal?.code).toBe("device_zones.changed");
  api.getDeviceZones.mockRejectedValueOnce(new Error("offline"));
  await dialog.retryRead!();
  await vi.waitFor(() => expect(dialog.readError).toBeDefined());
  expect(
    dialog.shadowRoot!.querySelector("[data-first-read-failed] [data-danger-icon]"),
  ).not.toBeNull();
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await vi.waitFor(() => expect(dialog.readError).toBeUndefined());
  expect(
    dialog.shadowRoot!.querySelector<HTMLInputElement>('input[name="starting-zone"][value="room"]')!
      .checked,
  ).toBe(true);
  expect(dialog.refusal?.code).toBe("device_zones.changed");
  expect(
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-zones-save]")!
      .disabled,
  ).toBe(false);
});
it("a keyboard Try again on a failed opening read hands focus to the window's heading once it loads", async () => {
  const { el, api } = await mount(selection(["bar", "room"], "bar"));
  api.getDeviceZones.mockRejectedValueOnce(new Error("offline"));
  const dialog = await openZones(el);
  const retry = await vi.waitFor(() => {
    const button = dialog.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    expect(button).not.toBeNull();
    return button!;
  });
  retry.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(dialog.readError).toBeUndefined());
  const heading = dialog.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("h2");
  await vi.waitFor(() => expect(deepActiveElement()).toBe(heading));
});
it("a save refusal naming a field is shown beside that field", async () => {
  const { el } = await mount(selection(["bar", "room"], "bar"), {
    setDeviceZones: refusedSave(400, "device_zones.invalid", { field: "startingZoneId" }),
  });
  const dialog = await openZones(el);
  await userEvent.click(
    dialog.shadowRoot!.querySelector<HTMLInputElement>(
      'input[name="starting-zone"][value="room"]',
    )!,
  );
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-zones-save]")!);
  await vi.waitFor(() => expect(dialog.busy).toBe(false));
  expect(dialog.refusal).toEqual({ code: "device_zones.invalid", field: "startingZoneId" });
  const startError = dialog.shadowRoot!.querySelector<HTMLElement>("[data-start-error]")!;
  expect(startError.hidden).toBe(false);
  expect(startError.textContent).toBe(codeMessage("device_zones.invalid"));
  expect(dialog.shadowRoot!.querySelector<HTMLElement>("[data-zones-error]")!.hidden).toBe(true);
  await expect
    .poll(() => dialog.shadowRoot!.activeElement?.getAttribute("aria-describedby"))
    .toBe(startError.id);
  expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
});
it("opens Equipment from Counter More and device zones from This device", async () => {
  const { el } = await mount(selection(["bar", "room"], "bar"));
  const menu = shell(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    'wt-row-actions[data-test="more-menu"]',
  )!;
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  await slidIn(actionSheetPart(menu.shadowRoot!));
  await userEvent.click(menu.querySelector<HTMLElement>('[data-floor-layer-link="phone"]')!);
  await page.getByRole("button", { name: t("equipment.open"), exact: true }).click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-equipment-dialog")).not.toBeNull(),
  );
  expect(menuOpen(menu)).toBe(false);
  await userEvent.keyboard("{Escape}");
  await openTillMore(shell(el), "phone");
  await page.getByRole("button", { name: "Choose zones", exact: true }).click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).not.toBeNull(),
  );
});
it.each(["button", "backdrop"])(
  "closes Settings via the %s and leaves the zone recovery actions available",
  async (via) => {
    const { el } = await mount({ ...selection([], null), zones: [] });
    await userEvent.click(
      el.shadowRoot!.querySelector<HTMLElement>("[data-open-device-settings]")!,
    );
    const settings = page.getByRole("dialog", { name: "Settings" });
    const native = settings.element();
    const closed = new Promise((resolve) =>
      native.addEventListener("close", resolve, { once: true }),
    );
    if (via === "button") {
      await page.getByRole("button", { name: "Close", exact: true }).click({ timeout: 1_000 });
    } else {
      const outside = document.createElement("span");
      outside.style.cssText = "position:fixed;top:4px;left:4px;width:8px;height:8px";
      document.body.append(outside);
      try {
        await userEvent.click(outside, { force: true });
        expect((native as HTMLDialogElement).open).toBe(false);
      } finally {
        outside.remove();
      }
    }
    await closed;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-settings-zones]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-reload-empty-zones]")).not.toBeNull();
  },
);

it("opens Equipment from More without replacing the basket when its read fails", async () => {
  const read = deferred<never>();
  const getDeviceEquipment = vi.fn(() => read.promise);
  const { el, api } = await mount(selection(["bar", "room"], "bar"), {
    getDeviceEquipment,
  });
  const store = counter(el)!.store;
  const menu = await openTillMore(shell(el), "phone");
  await page.getByRole("button", { name: t("equipment.open"), exact: true }).click();
  await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalled());
  store.addProduct(counter(el)!.products[0]!, "1");
  const id = store.id;
  read.reject(new TypeError("offline"));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-equipment-dialog")?.open).toBe(true),
  );
  expect(menuOpen(menu)).toBe(false);
  expect(store.id).toBe(id);
  expect(
    store.lines.map((line) => [line.product.productId, line.quantity, line.product.unitPrice]),
  ).toEqual([["coffee", "1", "2.00"]]);
  expect(api.setDeviceZones).not.toHaveBeenCalled();
});
it("recovers empty device scope through the visible Retry action without changing operator", async () => {
  const { el, api } = await mount({ ...selection([], null), zones: [] });
  expect(counter(el)).toBeNull();
  api.getDeviceZones.mockResolvedValue({ ...selection(["bar"], "bar"), snapshot: "restored" });
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-reload-empty-zones]")!);
  await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("bar"));
  expect(counter(el)!.products.map((product) => product.productId)).toEqual(["coffee"]);
  expect(shell(el).operatorName).toBe("Ana");
  expect(api.logout).not.toHaveBeenCalled();
  expect(api.setDeviceZones).not.toHaveBeenCalled();
});
it("a basket created while settings save is out retains its zone and prices", async () => {
  let answer!: (value: DeviceZoneSelection) => void;
  const pending = new Promise<DeviceZoneSelection>((resolve) => {
    answer = resolve;
  });
  const { el, api } = await mount(selection(["bar", "room"], "bar"), {
    setDeviceZones: vi.fn(() => pending),
  });
  const dialog = await openZones(el);
  await userEvent.click(
    dialog.shadowRoot!.querySelector<HTMLInputElement>(
      'input[name="starting-zone"][value="room"]',
    )!,
  );
  await userEvent.click(
    dialog.shadowRoot!.querySelector<HTMLInputElement>('input[name="shown-zone"][value="bar"]')!,
  );
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-zones-save]")!);
  expect(api.setDeviceZones).toHaveBeenCalledOnce();
  const store = counter(el)!.store!;
  store.addProduct(counter(el)!.products[0]!, "1");
  answer(selection(["room"], "room"));
  await pending;
  await el.updateComplete;
  expect(counter(el)).not.toBeNull();
  expect(counter(el)!.store).toBe(store);
  expect(counter(el)!.selectedServiceZoneId).toBe("bar");
  expect(store.lines[0]!.product.unitPrice).toBe("2.00");
  expect(api.setServiceZone).toHaveBeenCalledExactlyOnceWith("bar");
  store.clear();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull());
  expect(counter(el)).toBeNull();
});
it("saves an exact selection and closes without another read", async () => {
  const chosen = selection(["bar", "room"], "bar");
  const saved = selection(["bar", "room"], "room");
  const { el, api } = await mount(chosen, { setDeviceZones: vi.fn().mockResolvedValue(saved) });
  const dialog = await openZones(el);
  await userEvent.click(
    dialog.shadowRoot!.querySelector<HTMLInputElement>(
      'input[name="starting-zone"][value="room"]',
    )!,
  );
  api.getDeviceZones.mockClear();
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-zones-save]")!);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).toBeNull(),
  );
  expect(api.setDeviceZones).toHaveBeenCalledExactlyOnceWith({
    profileId: "profile",
    selectedZoneIds: ["bar", "room"],
    startingZoneId: "room",
  });
  expect(counter(el)?.selectedServiceZoneId).toBe("bar");
  expect(api.getDeviceZones).not.toHaveBeenCalled();
  expect(el.shadowRoot!.textContent).not.toContain("The zones could not be loaded.");
});
it("refuses hiding a zone with basket lines, while allowing only the future start to change", async () => {
  const { el, api } = await mount(selection(["bar", "room"], "bar"), {
    setDeviceZones: vi.fn().mockResolvedValue(selection(["bar", "room"], "room")),
  });
  const store = counter(el)!.store!;
  store.addProduct(counter(el)!.products[0]!, "1");
  const dialog = await openZones(el);
  await userEvent.click(
    dialog.shadowRoot!.querySelector<HTMLInputElement>(
      'input[name="starting-zone"][value="room"]',
    )!,
  );
  await userEvent.click(
    dialog.shadowRoot!.querySelector<HTMLInputElement>('input[name="shown-zone"][value="bar"]')!,
  );
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-zones-save]")!);
  expect(api.setDeviceZones).not.toHaveBeenCalled();
  expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toContain(
    "This zone can't be hidden while this order is in progress.",
  );
  expect(store.lines).toHaveLength(1);
  await userEvent.click(
    dialog.shadowRoot!.querySelector<HTMLInputElement>('input[name="shown-zone"][value="bar"]')!,
  );
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-zones-save]")!);
  await vi.waitFor(() => expect(api.setDeviceZones).toHaveBeenCalledOnce());
  expect(store.lines[0]!.product.unitPrice).toBe("2.00");
  expect(counter(el)?.selectedServiceZoneId).toBe("bar");
});
it("an old opening's read cannot repaint a reopened settings draft", async () => {
  const chosen = selection(["bar", "room"], "bar");
  const { el, api } = await mount(chosen);
  let answer!: (value: DeviceZoneSelection) => void;
  const pending = new Promise<DeviceZoneSelection>((resolve) => {
    answer = resolve;
  });
  api.getDeviceZones.mockReturnValueOnce(pending);
  shell(el).dispatchEvent(new CustomEvent("open-device-zones", { bubbles: true, composed: true }));
  await el.updateComplete;
  const first = el.shadowRoot!.querySelector("till-device-zones-dialog")!;
  first.dispatchEvent(new CustomEvent("close-device-zones", { bubbles: true, composed: true }));
  await el.updateComplete;
  const second = await openZones(el);
  await userEvent.click(
    second.shadowRoot!.querySelector<HTMLInputElement>(
      'input[name="starting-zone"][value="room"]',
    )!,
  );
  answer(selection(["shop"], "shop"));
  await pending;
  await el.updateComplete;
  await second.updateComplete;
  expect(second.selection!.selectedZoneIds).toEqual(["bar", "room"]);
  expect(
    second.shadowRoot!.querySelector<HTMLInputElement>('input[name="starting-zone"][value="room"]')!
      .checked,
  ).toBe(true);
});
it("a security sign-out drops settings before the same element signs in again", async () => {
  const activity = new SessionActivity();
  const configure = vi.spyOn(activity, "configure");
  const { el } = await mount(selection(["bar", "room"], "bar"), {}, { sessionActivity: activity });
  await openZones(el);
  configure.mock.calls.at(-1)![0].onIdle();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  el.shadowRoot!.querySelector("till-lock-screen")!.dispatchEvent(
    new CustomEvent("logged-in", {
      detail: { personId: "person", displayName: "Ana", permissions: [], locale: "en-GB" },
      bubbles: true,
      composed: true,
    }),
  );
  await vi.waitFor(() => expect(counter(el)).not.toBeNull());
  expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).toBeNull();
});
it("a saved response from a signed-out operator cannot close the next opening", async () => {
  let answer!: (value: DeviceZoneSelection) => void;
  const pending = new Promise<DeviceZoneSelection>((resolve) => {
    answer = resolve;
  });
  const activity = new SessionActivity();
  const configure = vi.spyOn(activity, "configure");
  const { el } = await mount(
    selection(["bar", "room"], "bar"),
    { setDeviceZones: vi.fn(() => pending) },
    { sessionActivity: activity },
  );
  const first = await openZones(el);
  await userEvent.click(
    first.shadowRoot!.querySelector<HTMLInputElement>('input[name="starting-zone"][value="room"]')!,
  );
  await userEvent.click(first.shadowRoot!.querySelector<HTMLElement>("[data-zones-save]")!);
  configure.mock.calls.at(-1)![0].onIdle();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  el.shadowRoot!.querySelector("till-lock-screen")!.dispatchEvent(
    new CustomEvent("logged-in", {
      detail: { personId: "other", displayName: "Bea", permissions: [], locale: "en-GB" },
      bubbles: true,
      composed: true,
    }),
  );
  await vi.waitFor(() => expect(counter(el)).not.toBeNull());
  const second = await openZones(el);
  answer(selection(["room"], "room"));
  await pending;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).toBe(second);
  expect(second.busy).toBe(false);
  expect(second.selection!.startingZoneId).toBe("bar");
});

async function chooseUnsaved(el: TillApp, choice: "keep" | "discard") {
  const q = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(q.open).toBe(true));
  await q.updateComplete;
  await userEvent.click(q.shadowRoot!.querySelector<HTMLElement>(`[data-choice="${choice}"]`)!);
  await vi.waitFor(() => expect(q.open).toBe(false));
}
it("browser Back over Choose zones on the floor asks, keeps its step on Keep, and on Discard closes it and stays on the floor", async () => {
  const { el, api } = await mount(selection(["bar", "room"], "bar"));
  const push = vi.spyOn(history, "pushState");
  shell(el).dispatchEvent(
    new CustomEvent("screen-select", {
      detail: { screen: "floor" },
      bubbles: true,
      composed: true,
    }),
  );
  await vi.waitFor(() => expect(location.pathname).toBe("/app/tabs/floor"));
  expect(pushedPaths(push)).toEqual(["/app/tabs/floor"]);
  const floorIndex = navigationGuardFor(window)!.position.index;
  const dialog = await openZones(el);
  await vi.waitFor(() => expect(location.pathname).toBe("/app/tabs/floor/window/1"));
  expect(pushedPaths(push)).toEqual(["/app/tabs/floor", "/app/tabs/floor/window/1"]);
  await userEvent.click(
    dialog.shadowRoot!.querySelector<HTMLInputElement>(
      'input[name="starting-zone"][value="room"]',
    )!,
  );
  history.back();
  await chooseUnsaved(el, "keep");
  await vi.waitFor(() => expect(location.pathname).toBe("/app/tabs/floor/window/1"));
  expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).toBe(dialog);
  expect(
    dialog.shadowRoot!.querySelector<HTMLInputElement>('input[name="starting-zone"][value="room"]')!
      .checked,
  ).toBe(true);
  const startingAtClose: boolean[] = [];
  dialog.addEventListener(
    "close-device-zones",
    () =>
      startingAtClose.push(
        ...["bar", "room"].map(
          (zone) =>
            dialog.shadowRoot!.querySelector<HTMLInputElement>(
              `input[name="starting-zone"][value="${zone}"]`,
            )!.checked,
        ),
      ),
    { once: true },
  );
  history.back();
  await chooseUnsaved(el, "discard");
  await vi.waitFor(() => expect(startingAtClose).toEqual([true, false]));
  await vi.waitFor(() => expect(location.pathname).toBe("/app/tabs/floor"));
  await expect.poll(() => navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
  expect(navigationGuardFor(window)!.position.index).toBe(floorIndex);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).toBeNull(),
  );
  expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  expect(counter(el)).toBeNull();
  expect(api.setDeviceZones).not.toHaveBeenCalled();
  const reopened = await openZones(el);
  const starting = (zone: string) =>
    reopened.shadowRoot!.querySelector<HTMLInputElement>(
      `input[name="starting-zone"][value="${zone}"]`,
    )!.checked;
  expect(starting("bar")).toBe(true);
  expect(starting("room")).toBe(false);
  await vi.waitFor(() => expect(location.pathname).toBe("/app/tabs/floor/window/1"));
  await browserBack(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).toBeNull(),
  );
  await settledAt(floorIndex, "/app/tabs/floor");
  await browserBack(el);
  await expect.poll(() => navigationGuardFor(window)!.position.index).toBe(floorIndex - 1);
  expect(location.pathname).toBe("/app/tabs/counter");
  await vi.waitFor(() => expect(counter(el)).not.toBeNull());
  expect(api.setDeviceZones).not.toHaveBeenCalled();
  push.mockRestore();
});
it("locale navigation protects settings on Keep and discards before changing language", async () => {
  const { el, api } = await mount(selection(["bar", "room"], "bar"));
  const dialog = await openZones(el);
  await userEvent.click(
    dialog.shadowRoot!.querySelector<HTMLInputElement>(
      'input[name="starting-zone"][value="room"]',
    )!,
  );
  const change = () =>
    shell(el).dispatchEvent(
      new CustomEvent("wt-locale-selected", {
        detail: { code: "es-ES" },
        bubbles: true,
        composed: true,
      }),
    );
  change();
  await chooseUnsaved(el, "keep");
  expect(currentLocale()).toBe("en-GB");
  expect(api.putLocale).not.toHaveBeenCalled();
  expect(
    dialog.shadowRoot!.querySelector<HTMLInputElement>('input[name="starting-zone"][value="room"]')!
      .checked,
  ).toBe(true);
  change();
  await chooseUnsaved(el, "discard");
  await vi.waitFor(() => expect(currentLocale()).toBe("es-ES"));
  expect(api.putLocale).toHaveBeenCalledExactlyOnceWith("es-ES");
  expect(
    dialog.shadowRoot!.querySelector<HTMLInputElement>('input[name="starting-zone"][value="bar"]')!
      .checked,
  ).toBe(true);
  expect(api.setDeviceZones).not.toHaveBeenCalled();
});
it("disconnecting the application retires its editor before reconnecting and reopening", async () => {
  const { el, api } = await mount(selection(["bar", "room"], "bar"));
  const first = await openZones(el);
  await userEvent.click(
    first.shadowRoot!.querySelector<HTMLInputElement>('input[name="starting-zone"][value="room"]')!,
  );
  const parent = el.parentElement!;
  el.remove();
  parent.append(el);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).toBeNull();
  const second = await openZones(el);
  expect(second).not.toBe(first);
  expect(
    second.shadowRoot!.querySelector<HTMLInputElement>('input[name="starting-zone"][value="bar"]')!
      .checked,
  ).toBe(true);
  expect(api.getDeviceZones).toHaveBeenCalledTimes(3);
  expect(api.setDeviceZones).not.toHaveBeenCalled();
});

describe("a handheld's zones", () => {
  usePressClock();
  const handhelds = ["phone-portrait"] as const;
  const orderedFloorZones: FloorZone[] = floorZones.map((zone, index) => ({
    ...zone,
    displayOrder: index + 1,
  }));
  const allergyNone = {
    previewPartyAllergy: vi.fn(async (partyId: string) => ({
      partyId,
      snapshot: {
        answer: "none",
        guests: [],
        ticks: [],
        changedAt: null,
        changedBy: null,
        revision: 1,
      },
      dishes: [],
    })),
  };
  const tableIn = (id: string, zoneId: string) => ({
    id,
    label: id,
    shortName: id,
    zoneId,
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
      kitchenNote: { scope: { partyId: `party-${id}` }, note: null, revision: 0, ownerRevision: 1 },
      id: `party-${id}`,
      revision: 1,
      guestCount: 2,
      state: "open",
      openingBillId: `bill-${id}`,
      outstanding: "0.00",
      billCount: 1,
      tableIds: [id],
      unsentDrafts: [],
      reminder: null,
    },
  });
  afterEach(() => history.replaceState(null, "", "/"));

  async function mountHandheld(
    chosen: DeviceZoneSelection,
    formFactor: string = "phone-portrait",
    over: Record<string, unknown> = {},
    permissions: string[] = [],
  ) {
    const wireKind = formFactor === "kds" ? "kds" : "pos";
    return mount(
      chosen,
      {
        getTill: vi.fn().mockResolvedValue({
          locale: "en-GB",
          invoiceLocale: "en-GB",
          venueName: "Restaurant",
          nif: "B12345678",
          orderFlow: "prepay",
          bumpMode: "line",
          courses: [],
          cardProvider: "none",
          tipsEnabled: false,
          tipRates: ["5", "10", "15"],
          formFactor: wireKind,
          capabilities: ["take-orders"],
          inactivityTimeoutSeconds: null,
          nodeId: "node",
          servers: [],
        }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "device",
          name: "Phone",
          formFactor: wireKind,
          profileId: "profile",
        }),
        listZones: vi.fn().mockResolvedValue(orderedFloorZones),
        ...over,
      },
      { smallScreen: formFactor === "phone-portrait" },
      permissions,
    );
  }
  const floor = (el: TillApp) => el.shadowRoot!.querySelector("till-floor-screen")!;
  async function tapFloor(el: TillApp) {
    const order = el.shadowRoot!.querySelector("till-table-order-screen")!;
    pastEarlyPress();
    await showView(order, "order", { ifShown: true });
    order.dispatchEvent(new CustomEvent("back-to-floor", { bubbles: true, composed: true }));
    await waitForTableExit(el);
    await vi.waitFor(() => expect(floor(el)).not.toBeNull());
  }
  async function floorZoneIds(el: TillApp) {
    await vi.waitFor(() => expect(floor(el)).not.toBeNull());
    await vi.waitFor(() => expect(floor(el).zones.length).toBeGreaterThan(0));
    return floor(el).zones.map((zone) => zone.id);
  }
  async function activeTab(el: TillApp) {
    await floorZoneIds(el);
    await floor(el).updateComplete;
    await shell(el).updateComplete;
    const title = floor(el).shadowRoot!.querySelector("h1")?.textContent?.trim();
    return floor(el).zones.find((zone) => zone.name === title || zone.name + " · Closed" === title)
      ?.id;
  }

  async function showZone(el: TillApp, zoneId: string) {
    await chooseRoom(el, zoneId);
    await vi.waitFor(() => expect(activeTab(el)).resolves.toBe(zoneId));
  }

  function trackTableSend(el: TillApp) {
    const submit = vi.spyOn(TableDraftSend.prototype, "onSubmitDraft");
    onTestFinished(() => {
      submit.mockRestore();
    });
    return async () => {
      await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
      await submit.mock.results[0]!.value;
      await el.updateComplete;
    };
  }

  it.each([
    "cancel",
    "ok",
    "recorded lunch",
    "repriced lunch",
    "price",
    "paid",
    "sent",
    "draft",
    "stale",
    "missing",
    "lost",
    "discount",
  ])(
    "open bill picker takes over only on acceptance and sends just the new coffee (%s)",
    async (kind) => {
      const checkCourse = kind === "sent" || kind === "draft";
      const table = tableIn("T1", "room");
      const partyId = table.party.id;
      const billId = "second";
      const drafts = draftServer(() => ({ tabId: billId, revision: 2, groups: [] }));
      drafts.bills.add(table.party.openingBillId);
      const main = {
        id: "main",
        name: "Main",
        displayOrder: 2,
        fireAnyTime: false,
        fireNowZoneIds: [],
      };
      const repricedLunch = kind === "repriced lunch";
      const recorded = kind === "recorded lunch" || repricedLunch;
      const lunch = coffeeLunch("version", repricedLunch ? "3.00" : "2.00");
      if (repricedLunch) lunch.terms = { ...lunch.terms, price: "19.00" };
      const bills = floorPartyBills(undefined, () => [billId]);
      const { el, api } = await mount(selection(["room", "shop"], "room"), {
        getTablesState: vi.fn().mockResolvedValue([table]),
        listWorkingOrders: vi.fn().mockResolvedValue([
          {
            ...parkedOrder,
            id: billId,
            zoneId: "room",
            partyId,
            billNumber: 2,
            tableLabel: "T1",
          },
        ]),
        ...allergyNone,
        listDrafts: drafts.listDrafts,
        saveDraft: drafts.saveDraft,
        takeOverDraft: drafts.takeOverDraft,
        submitDraft: drafts.submitDraft,
        ...(recorded && {
          listZoneOffers: vi.fn(async () => ({
            ...zoneOffers("room"),
            setMenus: [coffeeLunch("version", "2.00")],
          })),
        }),
        getPartyBills: recorded
          ? vi.fn(async (id: string) => {
              const rows = await bills(id);
              Object.assign(
                rows.find((row: { workingOrderId: string }) => row.workingOrderId === billId),
                {
                  setMenuCopies: [lunch],
                  setMenus: {
                    recorded: { lunch: "version" },
                    copies: [setMenuCopyOf(lunch, "version")],
                    setMenus: [],
                    dishes: [],
                    exact: true,
                  },
                },
              );
              return rows;
            })
          : bills,
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
        listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
        readCurrentOrders: vi.fn().mockResolvedValue({
          revision: 1,
          hasGroups: false,
          nextDisplayNumber: 1,
          retainedCourses: checkCourse ? [main, { ...main, id: "starter", displayOrder: 1 }] : [],
          reminder: null,
          groups: [],
          ungrouped:
            kind === "sent" ? [{ courseId: "starter", quantity: "1", servedQuantity: "0" }] : [],
        }),
      });
      await navigate(el, "Menu");
      await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
      const screen = counter(el)!;
      const id = screen.store.id;
      screen.store.addProduct(screen.products[0]!, "1");
      if (recorded) {
        screen.store.lines[0]!.setMenuId = "lunch";
        Object.assign(api, {
          listZoneOffers: vi.fn(async () => ({
            ...zoneOffers("room"),
            setMenus: [coffeeLunch("later", "3.00")],
          })),
        });
      }
      if (checkCourse) Object.assign(screen.store.lines[0]!, { courseId: "main", course: main });
      if (kind === "lost") drafts.personId = "person";
      const earlier = drafts.save(partyId, {
        billId,
        draftId: null,
        revision: 0,
        lines: [
          {
            slot: kind === "draft" ? 1 : 0,
            joinGroupId: null,
            afterGroupId: null,
            menuItemId: "coffee-offer",
            variantId: null,
            menuVersionId: "version",
            options: [],
            extras: [],
            note: null,
            quantity: "1",
            courseId: kind === "draft" ? "starter" : null,
            noMerge: false,
          },
        ],
      });
      const old = structuredClone(earlier.lines);
      drafts.personId = "person";
      let added: string | undefined;
      const moveBill = vi.fn(async (_id, _to, _rev, { placement }) => {
        if (kind === "stale") {
          api.getTablesState.mockResolvedValue([
            { ...table, party: { ...table.party, revision: 2 } },
          ]);
          throw { code: "party.out_of_date" };
        }
        if (kind === "missing")
          throw { code: "service_zone.offer_not_allowed", menuItemId: "coffee-offer" };
        if (kind === "discount") throw { code: "line_recall.discounted" };
        if (kind === "paid") throw { code: "bill.unsent_dishes" };
        const edit = drafts.edit(billId);
        if (edit.editorId !== "person") throw { code: "draft.taken_over", conflicts: [edit] };
        const combined = drafts.save(partyId, {
          billId,
          draftId: earlier.id,
          revision: earlier.revision,
          lines: [...earlier.lines, { ...placement.lines[0], noMerge: true }],
        });
        added = combined.lines[1]!.id;
        if (kind === "lost") throw new TypeError("Failed to fetch");
        return { partyId, billId };
      });
      Object.assign(api, {
        moveBill,
        retrieveWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
        parkOrder: vi.fn().mockResolvedValue({ id, orderNumber: 1 }),
        getFindBill: async () => ({ workingOrderId: id, partyId: null, edit: drafts.edit(id) }),
      });
      if (kind === "price") {
        const offers = zoneOffers("room");
        Object.assign(offers.offers[0]!, { unitPrice: "3.00", grossPrice: "3.00" });
        api.listZoneOffers.mockResolvedValue(offers);
      }
      await sendNewOrder(screen);
      await destinationSlidIn(el);
      await page.getByText("An open bill", { exact: true }).click();
      await page.getByText("T1 · Bill 2", { exact: true }).click();
      await vi.waitFor(() => expect(moveBill).toHaveBeenCalledOnce());
      expect(moveBill.mock.calls[0]).toMatchObject([
        id,
        { tableId: "T1" },
        { otherPartyId: partyId, expectedOtherPartyRevision: 1 },
        { placement: { targetBillId: billId } },
      ]);
      if (kind === "missing") {
        await vi.waitFor(() =>
          expect(page.getByText("Coffee is not on this table’s menu.").query()).toBeTruthy(),
        );
        return;
      }
      if (kind === "discount")
        return vi.waitFor(() =>
          expect(
            page
              .getByText("T1 · Bill 2 — Moving this order to a table would lose a dish discount.")
              .query(),
          ).toBeTruthy(),
        );
      if (kind === "lost") {
        await vi.waitFor(() =>
          expect(
            el.shadowRoot!.querySelector("till-table-order-screen")?.draftStore?.lines,
          ).toHaveLength(2),
        );
        expect(moveBill).toHaveBeenCalledOnce();
        expect(drafts.submitDraft).not.toHaveBeenCalled();
        return;
      }
      if (checkCourse) {
        expect(moveBill.mock.calls[0]![3].placement.lines[0].slot).toBe(old[0]!.slot + 1);
      }
      if (kind === "stale") {
        await destinationSlidIn(el);
        await page.getByText("An open bill", { exact: true }).click();
        await page.getByText("T1 · Bill 2", { exact: true }).click();
        await vi.waitFor(() =>
          expect(moveBill.mock.calls[1]?.[2].expectedOtherPartyRevision).toBe(2),
        );
        return;
      }
      if (kind === "cancel" || kind === "paid") {
        if (kind === "paid") {
          await vi.waitFor(() =>
            expect(
              page.getByText("T1 · Bill 2 — This bill still has unsent dishes.").query(),
            ).toBeTruthy(),
          );
          expect(page.getByText("A table", { exact: true }).query()).toBeTruthy();
        } else
          await page.getByRole("button", { name: "Cancel", exact: true }).click({ timeout: 1500 });
        expect(drafts.takeOverDraft).not.toHaveBeenCalled();
        expect(earlier.lines).toEqual(old);
        expect(screen.store.id).toBe(id);
        expect(screen.store.lines).toHaveLength(1);
        return;
      }
      await page.getByRole("button", { name: /Take over draft/ }).click({ timeout: 1500 });
      await page.getByRole("button", { name: "Take over", exact: true }).click({ timeout: 1500 });
      await page.getByRole("button", { name: "Close", exact: true }).click({ timeout: 1500 });
      if (checkCourse) {
        await vi.waitFor(() =>
          expect(page.getByText("Placed at T1. Check before sending.").query()).toBeTruthy(),
        );
        expect(drafts.submitDraft).not.toHaveBeenCalled();
        return;
      }
      if (repricedLunch) {
        await vi.waitFor(() =>
          expect(page.getByText("+€2.00", { exact: true }).query()).toBeTruthy(),
        );
        expect(page.getByText(/\+€3\.00/).query()).toBeTruthy();
        expect(page.getByText("€14.00", { exact: true }).query()).toBeTruthy();
        expect(page.getByText(/€19\.00/).query()).toBeTruthy();
        expect(drafts.submitDraft).not.toHaveBeenCalled();
        return;
      }
      if (kind === "price") {
        await vi.waitFor(() =>
          expect(page.getByText("Placed at T1. Check before sending.").query()).toBeTruthy(),
        );
        expect(drafts.submitDraft).not.toHaveBeenCalled();
        await new Promise((resolve) => setTimeout(resolve, FOOT_PRESS_GUARD_MS));
        await page.getByRole("button", { name: "Send 1", exact: true }).click({ timeout: 1500 });
      }
      await vi.waitFor(() => expect(drafts.submitDraft).toHaveBeenCalledOnce());
      expect(drafts.submitDraft.mock.calls[0]![2].groups).toMatchObject([
        { release: "fire", lineIds: [added] },
      ]);
      expect(drafts.drafts[0]?.lines).toEqual(old);
      await vi.waitFor(() =>
        expect(page.getByRole("button", { name: "Send 1", exact: true }).query()).toBeTruthy(),
      );
      const seated = el.shadowRoot!.querySelector("till-table-order-screen")!;
      seated.draftStore!.addProduct(seated.products[0]!, "1", { note: "Decaf" });
      await vi.waitFor(() =>
        expect(page.getByRole("button", { name: "Send 2", exact: true }).query()).toBeTruthy(),
      );
    },
  );

  it("finds and pays a pay-first order sent from the default Menu", async () => {
    localStorage.removeItem(startKey);
    const waiting = vi.fn().mockResolvedValue([]);
    const collectOrder = vi.fn().mockResolvedValue({ ...saleResult, total: "2.00" });
    const placed = (id: string) => ({
      openedAt: parkedOrder.openedAt,
      counts: { ...parkedOrder.counts, unsent: 0, waiting: 1 },
      id,
      orderNumber: 51,
      label: "Pat",
      zoneId: "bar",
      serviceMode: "prepay",
      total: "2.00",
      status: "placed",
      collectedAt: null,
      movableDishes: [],
      items: [],
      revision: 0,
      discounts: [],
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      lines: [{ menuItemId: "coffee-offer", quantity: "1.000" }],
    });
    const placeOrder = vi.fn(async (id: string) => {
      waiting.mockResolvedValue([placed(id)]);
    });
    const { el } = await mount(selection(["room", "bar"], "room"), {
      ...allergyNone,
      listCounterWaiting: waiting,
      collectOrder,
      placeOrder,
      getKitchenNote: vi.fn(async (scope: unknown) => ({
        scope,
        note: null,
        revision: 0,
        ownerRevision: 0,
      })),
      parkOrder: vi.fn().mockResolvedValue({ orderNumber: 51, serviceMode: "prepay" }),
      getFindBill: vi.fn(async (id: string) => ({
        workingOrderId: id,
        partyId: null,
        edit: { billId: id, editorVersion: 0, draftId: null, draftRevision: null },
      })),
      moveBill: vi.fn(async (id: string) => ({ partyId: null, billId: id })),
      retrieveWorkingOrder: vi.fn(async (id: string) => placed(id)),
      retrievePlacedOrder: vi.fn(async (id: string) => placed(id)),
      previewSale: vi.fn().mockResolvedValue({ needsPreparation: false }),
    });
    await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
    const screen = counter(el)!;
    const id = screen.store.id;
    screen.store.addProduct(screen.products[0]!, "1");
    emitOrder(screen, "place-order");
    await destinationSlidIn(el);
    await page.getByText("A name", { exact: true }).click();
    await page.getByRole("textbox", { name: /Name for collection/ }).fill("Pat");
    await page
      .elementLocator(el.shadowRoot!.querySelector("till-late-send-dialog")!)
      .getByRole("button", { name: "Send 1", exact: true })
      .click();
    await vi.waitFor(() => expect(placeOrder).toHaveBeenCalledWith(id, null));
    await vi.waitFor(() => expect(screen.store.id).not.toBe(id));
    const overview = await allZones(el);
    await userEvent.click(
      overview.querySelector<HTMLElement>('[data-floor-overview-counter="bar"]')!,
    );
    await page.getByRole("button", { name: /Pat/ }).click({ timeout: 2000 });
    await vi.waitFor(() => expect(counter(el)?.stage).toBe("collect"));
    emitOrder(counter(el)!, "collect-order", { method: "cash", amount: "2" });
    await vi.waitFor(() =>
      expect(collectOrder).toHaveBeenCalledWith(
        id,
        { method: "cash", amount: "2" },
        undefined,
        null,
        null,
      ),
    );
  });

  type RoundTarget = "Sam" | "T1 · Bill 2" | "A name";
  async function readyForOpenBill(name: RoundTarget, over: Record<string, unknown> = {}) {
    const table = tableIn("T1", "room");
    const target = name === "Sam" ? "sam" : "second";
    const drafts = draftServer(() => ({ tabId: target, revision: 1, groups: [] }));
    drafts.bills.add(target);
    const sam = {
      orderNumber: 52,
      openedAt: parkedOrder.openedAt,
      total: "5.00",
      counts: parkedOrder.counts,
      items: [],
      id: "sam",
      label: "Sam",
      zoneId: "shop",
      status: "placed",
      movableDishes: [],
    };
    const kitchenNote = {
      scope: { workingOrderId: "sam" },
      note: null,
      revision: 0,
      ownerRevision: 7,
    };
    const placed = {
      ...sam,
      serviceMode: "ticket_then_pay",
      revision: 7,
      canAddRound: true,
      discounts: [],
      lines: [],
      kitchenNote,
    };
    const held = { ...parkedOrder, id: "second", zoneId: "room", billNumber: 2, tableLabel: "T1" };
    const { el, api } = await mount(selection(["room", "shop"], "room"), {
      getTablesState: vi.fn().mockResolvedValue([table]),
      listWorkingOrders: vi.fn().mockResolvedValue([{ ...held, partyId: table.party.id }]),
      listCounterWaiting: vi
        .fn()
        .mockResolvedValue([{ ...sam, collectedAt: null, serviceMode: "ticket_then_pay" }]),
      retrievePlacedOrder: vi.fn().mockResolvedValue(placed),
      listDrafts: drafts.listDrafts,
      readCurrentOrders: vi.fn().mockResolvedValue({ groups: [], ungrouped: [] }),
      listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
      parkOrder: vi.fn().mockResolvedValue({ orderNumber: 51 }),
      getFindBill: vi.fn(async (id: string) => ({
        workingOrderId: id,
        partyId: null,
        edit: drafts.edit(id),
      })),
      moveBill: vi.fn().mockResolvedValue({ partyId: null, billId: target }),
      retrieveWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
      getBillBalance: vi.fn().mockResolvedValue({ status: "open" }),
      ...over,
    });
    await navigate(el, "Menu");
    await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
    const screen = counter(el)!;
    screen.store.addProduct(screen.products[0]!, "1");
    emitOrder(screen, "place-order");
    await destinationSlidIn(el);
    const sheet = page.elementLocator(el.shadowRoot!.querySelector("till-order-destination")!);
    if (name !== "A name") await sheet.getByText("An open bill", { exact: true }).click();
    const pick = async () => {
      await sheet.getByText(name, { exact: true }).click();
      if (name !== "A name") return;
      await page.getByRole("textbox", { name: /Name for collection/ }).fill("Lee");
      const ask = page.elementLocator(el.shadowRoot!.querySelector("till-late-send-dialog")!);
      await ask.getByRole("button", { name: "Send 1", exact: true }).click();
    };
    return { el, api, screen, sheet, pick };
  }

  /** A basket whose move to `name` succeeds; `held` is the first call of `method` after it. */
  async function movedBasket(name: RoundTarget, method: string) {
    const { party } = tableIn("T1", "room");
    const drafts = draftServer(() => ({ tabId: "second", revision: 1, groups: [] }));
    drafts.personId = "person";
    drafts.bills.add("second");
    const ready = await readyForOpenBill(name, {
      ...allergyNone,
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
      placeOrder: vi.fn().mockResolvedValue(undefined),
      previewSale: vi.fn().mockResolvedValue({ needsPreparation: false }),
      getPartyBills: floorPartyBills(undefined, () => ["second"]),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 1,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [],
      }),
      retrieveWorkingOrder: vi.fn(async (id: string) => ({
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
        id,
        zoneId: "shop",
        revision: 0,
        orderNumber: 51,
        label: "Lee",
        discounts: [],
        lines: [{ menuItemId: "coffee-offer", quantity: "1.000" }],
      })),
    });
    const calls = ready.api as unknown as Record<string, Mock>;
    const asked = deferred<void>();
    let held!: ReturnType<typeof holdNext>;
    calls.moveBill!.mockImplementation(async (id, _to, _revision, { placement }) => {
      held = holdNext(calls[method]);
      void held.asked.then(asked.resolve);
      if (name === "A name") return { partyId: null, billId: id };
      if (name === "Sam") {
        calls.retrieveWorkingOrder!.mockRejectedValue({ code: "working_order.not_found" });
        throw new TypeError("Failed to fetch");
      }
      const lines = [{ ...placement.lines[0], noMerge: true }];
      drafts.save(party.id, { billId: "second", draftId: null, revision: 0, lines });
      return { partyId: party.id, billId: "second" };
    });
    return {
      ...ready,
      calls,
      drafts,
      held: { asked: asked.promise, release: () => held.release() },
    };
  }

  const destination = (el: TillApp) => el.shadowRoot!.querySelector("till-order-destination")!;
  /** The box refuses the device and the till starts again on the lock screen, with no sign-out. */
  async function restart(el: TillApp) {
    shell(el).dispatchEvent(
      new CustomEvent("device-unauthorized", { bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  }
  /** Lets every answer already released reach the screen. */
  async function settle(el: TillApp) {
    for (let turn = 0; turn < 10; turn++) {
      await new Promise((resolve) => setTimeout(resolve));
      await el.updateComplete;
    }
  }
  const leaveBy = { "sign-out": signOut, restart };
  const roundReads = [
    ["A name", "listZoneOffers", 0, "sign-out"],
    ["Sam", "parkOrder", 0, "sign-out"],
    ["Sam", "getFindBill", 0, "sign-out"],
    ["Sam", "getFindBill", 1, "sign-out"],
    ["Sam", "moveBill", 0, "sign-out"],
    ["Sam", "getBillBalance", 0, "sign-out"],
    ["T1 · Bill 2", "listDrafts", 0, "sign-out"],
    ["T1 · Bill 2", "listZoneOffers", 0, "sign-out"],
    ["A name", "moveBill", 0, "sign-out"],
    ["Sam", "parkOrder", 0, "restart"],
    ["Sam", "moveBill", 0, "restart"],
    ["T1 · Bill 2", "listDrafts", 0, "restart"],
    ["A name", "moveBill", 0, "restart"],
  ] as const;
  it.each(roundReads)(
    "sending the basket to %s stops when the next person signs in before %s (%i earlier) answers, after a %s",
    async (name, method, earlier, leave) => {
      const lost = method === "getBillBalance" || name === "A name";
      const { el, api, screen, pick } = await readyForOpenBill(name, {
        moveBill: lost
          ? vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))
          : vi.fn().mockResolvedValue({ billId: "sam", invoice: invoiceOf("2.00") }),
      });
      const calls = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
      const read = calls[method]!;
      if (earlier) read.mockImplementationOnce(read.getMockImplementation()!);
      const held = holdNext(read);
      await pick();
      await held.asked;
      await leaveBy[leave](el);
      await signIn(el, "ben", "Ben");
      const sent = () =>
        ["listZoneOffers", "parkOrder", "getFindBill", "moveBill", "retrieveWorkingOrder"].map(
          (each) => calls[each]!.mock.calls.length,
        );
      const before = sent();
      expect(screen.store.editLockHeld).toBe(true);
      held.release();
      await expect.poll(() => screen.store.editLockHeld).toBe(false);
      await el.updateComplete;
      expect(sent()).toEqual(before);
      expect(appRefusals(el)).toHaveLength(0);
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      expect(destination(el).options.placing()).toBe(false);
    },
  );

  const setMenu = (store: TillCounterScreen["store"]) => (store.lines[0]!.setMenuId = "lunch");
  it.each([
    ["the order is read", "sign-out", "retrievePlacedOrder"],
    ["the order's read fails", "sign-out", "retrievePlacedOrder", { code: "server.internal" }],
    ["its zone's prices are read", "sign-out", "listZoneOffers"],
    ["a refused dish's prices are read", "sign-out", "listZoneOffers", undefined, setMenu],
    ["the order is read", "restart", "retrievePlacedOrder"],
    ["the order's read fails", "restart", "retrievePlacedOrder", { code: "server.internal" }],
  ] as const)(
    "choosing a named order sends and says nothing when the next person signs in before %s, after a %s",
    async (_case, leave, method, failure?, change?) => {
      const { el, api, screen, sheet, pick } = await readyForOpenBill("Sam");
      change?.(screen.store);
      const calls = api as unknown as Record<string, Mock>;
      const held = holdNext(calls[method], failure);
      await pick();
      await held.asked;
      await leaveBy[leave](el);
      await signIn(el, "ben", "Ben");
      const sent = () =>
        ["retrievePlacedOrder", "listZoneOffers", "parkOrder", "moveBill"].map(
          (each) => calls[each]!.mock.calls.length,
        );
      const before = sent();
      const placing = () => destination(el).options.placing();
      expect(placing()).toBe(true);
      held.release();
      await expect.poll(placing).toBe(false);
      await el.updateComplete;
      expect(sent()).toEqual(before);
      expect(screen.store.lines).toHaveLength(1);
      expect(appRefusals(el)).toHaveLength(0);
      expect(sheet.element().shadowRoot!.querySelector(".form-message")).toBeNull();
    },
  );

  it("choosing a named order sends nothing once the person signs out, with nobody signed in since", async () => {
    const { el, api, screen, pick } = await readyForOpenBill("Sam");
    const calls = api as unknown as Record<string, Mock>;
    const held = holdNext(calls.retrievePlacedOrder);
    await pick();
    await held.asked;
    await signOut(el);
    calls.parkOrder!.mockClear();
    held.release();
    await settle(el);
    expect(calls.parkOrder).not.toHaveBeenCalled();
    expect(calls.moveBill).not.toHaveBeenCalled();
    expect(screen.store.lines).toHaveLength(1);
  });

  it("a recovered named order read late leaves the next person's own Send busy", async () => {
    const { el, api, screen, pick } = await readyForOpenBill("Sam", { moveBill: offline() });
    const calls = api as unknown as Record<string, Mock>;
    const read = calls.retrievePlacedOrder!;
    read.mockImplementationOnce(read.getMockImplementation()!);
    const reread = holdNext(read);
    await pick();
    await reread.asked;
    await signOut(el);
    await signIn(el, "ben", "Ben");
    el.startNewOrder();
    await vi.waitFor(() => expect(screen.store.unplaced).toBe(true));
    await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
    screen.store.addProduct(counter(el)!.products[0]!, "1");
    const destinationRead = holdNext(calls.listZones);
    emitOrder(counter(el)!, "place-order");
    await destinationRead.asked;
    reread.release();
    await read.mock.results.at(-1)!.value;
    await new Promise((resolve) => setTimeout(resolve));
    expect(destination(el).options.placing()).toBe(true);
    destinationRead.release();
    await expect.poll(() => destination(el).options.placing()).toBe(false);
  });

  it.each([
    ["answers", "sign-out", undefined],
    ["fails", "sign-out", { code: "server.internal" }],
    ["answers", "restart", undefined],
    ["fails", "restart", { code: "server.internal" }],
  ] as const)(
    "asking where the basket goes shows the next person nothing when the destination read %s late, after a %s",
    async (_case, leave, failure) => {
      const { el, api } = await mount(selection(["room", "shop"], "room"));
      await navigate(el, "Menu");
      await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
      const screen = counter(el)!;
      screen.store.addProduct(screen.products[0]!, "1");
      const held = holdNext(api.listZones, failure);
      emitOrder(screen, "place-order");
      await held.asked;
      await leaveBy[leave](el);
      await signIn(el, "ben", "Ben");
      const placing = () => destination(el).options.placing();
      expect(placing()).toBe(true);
      held.release();
      await expect.poll(placing).toBe(false);
      await el.updateComplete;
      expect(destination(el).shadowRoot!.querySelector("wt-step-sheet")).toBeNull();
      expect(appRefusals(el)).toHaveLength(0);
    },
  );

  it.each([
    ["T1 · Bill 2", "the floor", "getTablesState", "sign-out"],
    ["T1 · Bill 2", "the floor", "getTablesState", "restart"],
    ["A name", "the moved order", "retrieveWorkingOrder", "restart"],
    ["Sam", "Sam's order", "retrievePlacedOrder", "restart"],
  ] as const)(
    "a basket moved to %s sends and opens nothing when the next person signs in before %s is read (%s), after a %s",
    async (name, _case, method, leave) => {
      const { el, screen, pick, calls, drafts, held } = await movedBasket(name, method);
      await pick();
      await held.asked;
      await leaveBy[leave](el);
      drafts.personId = "ben";
      await signIn(el, "ben", "Ben");
      await settle(el);
      const { id } = screen.store;
      const { pathname } = location;
      held.release();
      await settle(el);
      expect(calls.submitDraft).not.toHaveBeenCalled();
      expect(calls.placeOrder).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-table-order-screen")).toBeNull();
      expect(screen.store.id).toBe(id);
      expect(location.pathname).toBe(pathname);
      expect(appRefusals(el)).toHaveLength(0);
    },
  );

  it.each([
    ["an ordinary Send", "previewSale"],
    ["an ordinary Send", "parkOrder"],
    ["an ordinary Send", "placeOrder"],
    ["A name", "previewSale"],
    ["A name", "parkOrder"],
    ["A name", "placeOrder"],
  ] as const)(
    "%s at the till's own counter stops when the next person signs in before %s answers, after a restart",
    async (route, method) => {
      const { el, api } = await mount(selection(["shop", "room"], "shop"), {
        ...allergyNone,
        previewSale: vi.fn().mockResolvedValue({ needsPreparation: false }),
        parkOrder: vi.fn().mockResolvedValue({ orderNumber: 51, serviceMode: "ticket_then_pay" }),
        getKitchenNote: vi.fn(async (scope: unknown) => ({
          scope,
          note: null,
          revision: 0,
          ownerRevision: 0,
        })),
        placeOrder: vi.fn().mockResolvedValue(undefined),
        updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 2 }),
        retrievePlacedOrder: vi.fn().mockResolvedValue({}),
      });
      const calls = api as unknown as Record<string, Mock>;
      await navigate(el, "Menu");
      await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
      const screen = counter(el)!;
      screen.store.addProduct(screen.products[0]!, "1");
      screen.store.unplaced = route === "A name";
      const nameWindow = () => el.shadowRoot!.querySelector("till-late-send-dialog");
      const held = holdNext(calls[method]);
      emitOrder(screen, "place-order");
      if (route === "A name") {
        await destinationSlidIn(el);
        const sheet = page.elementLocator(destination(el));
        await sheet.getByText("A name", { exact: true }).click();
        if (method !== "previewSale") {
          await page.getByRole("textbox", { name: /Name for collection/ }).fill("Lee");
          const ask = page.elementLocator(nameWindow()!);
          await ask.getByRole("button", { name: "Send 1", exact: true }).click();
        }
      }
      await held.asked;
      await restart(el);
      await signIn(el, "ben", "Ben");
      await settle(el);
      const sent = () =>
        ["parkOrder", "placeOrder", "updateWorkingOrder", "retrievePlacedOrder"].map(
          (each) => calls[each]!.mock.calls.length,
        );
      const before = sent();
      const { id } = screen.store;
      held.release();
      await settle(el);
      expect(sent()).toEqual(before);
      expect(nameWindow()).toBeNull();
      expect(location.pathname).not.toContain("/collect/");
      expect(appRefusals(el)).toHaveLength(0);
      expect(screen.store.id).toBe(id);
      expect(screen.store.editLockHeld).toBe(false);
      expect(destination(el).options.placing()).toBe(false);
      const { length } = calls.placeOrder!.mock.calls;
      screen.store.unplaced = false;
      emitOrder(counter(el)!, "place-order");
      await vi.waitFor(() => expect(calls.placeOrder).toHaveBeenCalledTimes(length + 1));
    },
  );

  it("a name window left open at a restart is closed for the next person, and stays for the same one", async () => {
    for (const [personId, name] of [
      ["person", "Ana"],
      ["ben", "Ben"],
    ] as const) {
      const { el, sheet } = await readyForOpenBill("A name");
      const nameWindow = () => el.shadowRoot!.querySelector("till-late-send-dialog");
      await sheet.getByText("A name", { exact: true }).click();
      await vi.waitFor(() => expect(nameWindow()).not.toBeNull());
      await restart(el);
      await signIn(el, personId, name);
      await settle(el);
      expect(nameWindow() === null).toBe(personId === "ben");
      cleanupWidgets();
    }
  });

  it("a basket's receipt language is not saved to Sam when the next person signs in before the basket is, after a restart", async () => {
    const setOrderReceiptLanguage = vi.fn().mockResolvedValue({ revision: 1 });
    const { el, api, screen, pick } = await readyForOpenBill("Sam", {
      setOrderReceiptLanguage,
    });
    screen.dispatchEvent(
      new CustomEvent("choose-receipt-language", { bubbles: true, composed: true }),
    );
    await el.updateComplete;
    el.shadowRoot!.querySelector("till-reprint-language-dialog")!.dispatchEvent(
      new CustomEvent("reprint-language-confirm", { detail: { language: "es-ES" } }),
    );
    await settle(el);
    const held = holdNext((api as unknown as Record<string, Mock>).parkOrder);
    await pick();
    await held.asked;
    await restart(el);
    await signIn(el, "ben", "Ben");
    held.release();
    await settle(el);
    expect(setOrderReceiptLanguage).not.toHaveBeenCalled();
    emitOrder(counter(el)!, "place-order");
    const reopened = page.elementLocator(destination(el));
    await expect.element(reopened.getByText("An open bill", { exact: true })).toBeInTheDocument();
  });

  it("choosing a table again after Back waits for the second booking read", async () => {
    const free = { party: null, condition: "free", state: "free", hasOpenTab: false };
    const getSeatBooking = vi.fn().mockResolvedValue({ booking: null, warnings: [] });
    const { el } = await mount(selection(["room"], "room"), {
      getTablesState: vi.fn().mockResolvedValue([{ ...tableIn("T1", "room"), ...free }]),
      getSeatBooking,
    });
    await navigate(el, "Menu");
    await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
    const screen = counter(el)!;
    screen.store.addProduct(screen.products[0]!, "1");
    emitOrder(screen, "place-order");
    const sheet = page.elementLocator(destination(el));
    await destinationSlidIn(el);
    await sheet.getByText("A table", { exact: true }).click();
    const choose = async () => {
      const read = holdNext(getSeatBooking);
      await sheet.getByText("T1", { exact: true }).click();
      await read.asked;
      return read;
    };
    const first = await choose();
    await sheet.getByRole("button", { name: "Back", exact: true }).click();
    const second = await choose();
    await sheet.getByRole("button", { name: "3", exact: true }).click();
    const skip = sheet.getByRole("button", { name: "No guests", exact: true });
    const confirm = sheet.getByRole("button", { name: /^(Seat|Send 1)$/ });
    first.release();
    await settle(el);
    expect(skip.element()).toBeDisabled();
    expect(confirm.element()).toBeDisabled();
    second.release();
    await expect.element(skip).toBeEnabled();
    await expect.element(confirm).toBeEnabled();
    expect(getSeatBooking).toHaveBeenCalledTimes(2);
  });

  it("counts the saved set and its supplement when choosing a place", async () => {
    const { el, screen } = await readyForOpenBill("A name");
    Object.assign(screen.store.lines[0]!, {
      setMenuId: "daily",
      workingOrderLineId: "sent-sirloin",
    });
    const panel = destination(el);
    vi.spyOn(panel.options.menuOffers, "currentCounterSetMenuBill", "get").mockReturnValue({
      id: screen.store.id,
      setMenus: { ...lunchBill, setMenus: lunchBill.setMenus.slice(0, 1) },
    });
    panel.requestUpdate();
    await panel.updateComplete;
    expect(panel.shadowRoot!.querySelector("p")!.textContent).toMatch(/1 dish\s*·\s*€19\.00/);
  });

  it.each(["same", "changed", "whole", "both", "missing", "sold out", "withdrawn"] as const)(
    "places Coffee from Lunch on Sam’s bill with a %s offer",
    async (kind) => {
      const listZoneOffers = vi.fn(async (zone: string) => {
        const offers = zoneOffers(zone);
        const shop = zone === "shop";
        const lunch = coffeeLunch(
          shop ? "later" : "version",
          shop && (kind === "changed" || kind === "both") ? "3.00" : "2.00",
        );
        if (!shop && kind === "withdrawn") lunch.offers = [];
        if (shop && kind === "whole") lunch.terms = { ...lunch.terms, price: "19.00" };
        if (shop && kind === "both")
          lunch.offers[0]!.aLaCartePrices = { later: { coffee: "9.00" } };
        if (shop && kind === "sold out") lunch.offers[0]!.available = false;
        return { ...offers, setMenus: shop && kind === "missing" ? [] : [lunch] };
      });
      const moveBill = vi.fn().mockRejectedValue({ code: "tab.not_open" });
      const { screen, sheet, pick } = await readyForOpenBill("Sam", { listZoneOffers, moveBill });
      screen.store.lines[0]!.setMenuId = "lunch";
      if (kind === "both") screen.store.lines[0]!.product.productPrices = { coffee: "7.00" };
      await pick();
      if (kind === "withdrawn") {
        await vi.waitFor(() =>
          expect(
            sheet.getByText("The set menu with Coffee is no longer on the menu.").query(),
          ).toBeTruthy(),
        );
        expect(moveBill).not.toHaveBeenCalled();
        return;
      }
      if (kind === "missing" || kind === "sold out") {
        await vi.waitFor(() =>
          expect(
            sheet
              .getByText(
                kind === "missing"
                  ? "Lunch with Coffee is not on this counter’s menu."
                  : "Coffee is not available",
              )
              .query(),
          ).toBeTruthy(),
        );
        expect(moveBill).not.toHaveBeenCalled();
        expect(screen.store.lines[0]?.setMenuId).toBe("lunch");
        return;
      }
      if (kind !== "same") {
        const whole = kind === "whole";
        await vi.waitFor(() =>
          expect(sheet.getByText(whole ? /€19\.00/ : /\+€3\.00/).query()).toBeTruthy(),
        );
        if (whole) expect(sheet.getByText("+€2.00", { exact: true }).query()).toBeTruthy();
        expect(sheet.getByText(whole ? "€14.00" : "+€2.00", { exact: true }).query()).toBeTruthy();
        expect(sheet.getByText("Shop price").query()).toBeTruthy();
        expect(moveBill).not.toHaveBeenCalled();
        await sheet.getByRole("button", { name: "Send 1" }).click();
      }
      await vi.waitFor(() => expect(moveBill).toHaveBeenCalledOnce());
      expect(moveBill.mock.calls[0]![3]).toMatchObject({
        placement: {
          targetBillId: "sam",
          lines: [{ setMenuId: "lunch", menuItemId: "coffee-offer", menuVersionId: "later" }],
        },
      });
    },
  );

  const offline = () => vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  it.each([
    [
      "Sam",
      "a set menu's dish",
      {},
      "The set menu with Coffee is no longer on the menu.",
      (store: TillCounterScreen["store"]) => (store.lines[0]!.setMenuId = "lunch"),
    ],
    [
      "T1 · Bill 2",
      "a table whose guests have left",
      { getTablesState: vi.fn().mockResolvedValue([]) },
      "Request unsuccessful, please try again.",
    ],
    [
      "T1 · Bill 2",
      "a bill gone from the table",
      { listDrafts: vi.fn().mockResolvedValue({ drafts: [], billEdits: [] }) },
      "T1 · Bill 2 — This order has changed since you opened it.",
    ],
    [
      "Sam",
      "a first save that cannot be checked",
      {
        parkOrder: vi.fn().mockResolvedValue({ orderNumber: 51, replayed: true }),
        retrieveWorkingOrder: offline(),
      },
      "The order could not be read again.",
    ],
  ] as const)(
    "adding a round to %s refuses %s and keeps the basket",
    async (name, _case, over, message, change?) => {
      const { el, api, screen, pick } = await readyForOpenBill(name, over);
      change?.(screen.store);
      await pick();
      await expect.element(page.getByText(message).first()).toBeInTheDocument();
      expect(screen.store.lines).toHaveLength(1);
      expect(screen.store.unplaced).toBe(true);
      expect(api).toHaveProperty("moveBill.mock.calls", []);
      expect(el.shadowRoot!.querySelector("till-table-order-screen")).toBeNull();
    },
  );

  it.each([
    ["A name", offline()],
    ["Sam", vi.fn().mockResolvedValue({})],
  ] as const)(
    "a move to %s whose answer is lost and is not confirmed says so and keeps the basket",
    async (name, check) => {
      const { screen, pick } = await readyForOpenBill(name, {
        moveBill: offline(),
        retrieveWorkingOrder: check,
      });
      await pick();
      const said = page.getByText("Request unsuccessful, please try again.").first();
      await expect.element(said).toBeInTheDocument();
      expect(screen.store.unplaced).toBe(true);
      expect(screen.store.lines).toHaveLength(1);
    },
  );

  it("says a named order could not be read again once its round is sent", async () => {
    const { el, api, screen, pick } = await readyForOpenBill("Sam", {
      moveBill: offline(),
      retrievePlacedOrder: offline().mockResolvedValueOnce({
        zoneId: "shop",
        revision: 7,
        canAddRound: true,
      }),
    });
    await pick();
    await vi.waitFor(() =>
      expect(appRefusal(el)?.textContent).toContain("The order could not be read again."),
    );
    expect(api).toHaveProperty("moveBill.mock.calls.length", 1);
    expect(screen.store.lines).toHaveLength(0);
  });

  it("closing the open bills while a named order is read sends it nothing", async () => {
    const { api, screen, sheet, pick } = await readyForOpenBill("Sam");
    const placed = holdNext((api as unknown as Record<string, unknown>).retrievePlacedOrder);
    await pick();
    await placed.asked;
    expect(screen.placing).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.element(sheet.getByRole("searchbox")).not.toBeInTheDocument();
    placed.release();
    await expect.poll(() => screen.placing).toBe(false);
    expect(api).toHaveProperty("parkOrder.mock.calls", []);
    expect(screen.store.lines).toHaveLength(1);
  });

  /** Sends a second round of one coffee for Sam, once the first is in; `sent` waits for it to end. */
  async function secondRound(sendCounterRound: Mock, retrievePlacedOrder: Mock) {
    const { el, api, pick } = await readyForOpenBill("Sam", {
      getTabLines: vi.fn().mockResolvedValue({ revision: 7, lines: [] }),
    });
    await pick();
    await reopenSam(el);
    const screen = counter(el)!;
    await vi.waitFor(() => expect(screen.store.id).toBe("sam"));
    screen.store.addProduct(screen.products[0]!, "1");
    Object.assign(api, { sendCounterRound, retrievePlacedOrder });
    Object.assign(api, { previewSale: async () => ({ stations: [] }) });
    const place = vi.spyOn(TillCounterPlacement.prototype, "place");
    onTestFinished(() => place.mockRestore());
    emitOrder(screen, "place-order");
    return { el, screen, sent: () => place.mock.results[0]!.value as Promise<void> };
  }
  const changed = { code: "working_order.out_of_date" };

  it.each(["sent", "changed elsewhere"])(
    "a second round for a named order (%s) shows the next person no receipt or refusal",
    async (kind) => {
      const reply = deferred<unknown>();
      const read = vi.fn(() => reply.promise);
      const send = kind === "sent" ? read : vi.fn().mockRejectedValue(changed);
      const { el, sent } = await secondRound(send, read);
      await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
      await signOut(el);
      await signIn(el, "ben", "Ben");
      reply.resolve({ revision: 8, invoice: invoiceOf("4.00") });
      await sent();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      expect(appRefusals(el)).toHaveLength(0);
    },
  );

  it("a refused second round keeps its dishes when the changed order cannot be read", async () => {
    const refused = vi.fn().mockRejectedValue(changed);
    const { el, screen, sent } = await secondRound(refused, refused);
    await sent();
    await el.updateComplete;
    expect(appRefusal(el)?.textContent).toContain("Someone else changed this order.");
    expect(screen.store.lines).toHaveLength(1);
  });

  it.each([390, 1180])("opens Menu despite a failed list at %i px", async (width) => {
    await pageAt(width, 844);
    onTestFinished(resetPage);
    const chosen = selection(["bar"], "bar");
    const api = { listWorkingOrders: vi.fn().mockRejectedValue(new TypeError("offline")) };
    const { el } =
      width === 390 ? await mountHandheld(chosen, "phone-portrait", api) : await mount(chosen, api);
    await vi.waitFor(() => expect(counter(el)?.ordersReadFailed).toBe(true));
    await navigate(el, "Menu");
    await expect.element(page.getByText("Coffee", { exact: true })).toBeVisible();
  });

  it("touching the list keeps it open when the first orders arrive", async () => {
    localStorage.removeItem(startKey);
    const read = deferred<HeldOrderSummary[]>();
    const listWorkingOrders = vi.fn(() => read.promise);
    const { el } = await mount(selection(["bar"], "bar"), { listWorkingOrders });
    await vi.waitFor(() => expect(listWorkingOrders).toHaveBeenCalled());
    await userEvent.click(counter(el)!.shadowRoot!.querySelector("till-counter-floor")!);
    read.resolve([parkedOrder]);
    await expect.element(page.getByRole("button", { name: /^No\. 51\b/ })).toBeVisible();
  });

  it("a room retry opens Menu when the box answers", async () => {
    await pageAt(390, 844);
    onTestFinished(resetPage);
    localStorage.removeItem(startKey);
    let online = false;
    const router = new ServerRouter({
      origin: location.origin,
      fetchImpl: async () => {
        if (!online) throw new TypeError("offline");
        return Response.json({ acceptingSales: true, term: 1 });
      },
      storage: { getItem: () => null, setItem: () => {} },
    });
    const { el } = await mount(selection(["room"], "room"), {}, { smallScreen: true, router });
    await router.probeNow();
    const retry = () =>
      floor(el)?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-retry]");
    await vi.waitFor(() => expect(retry()).toBeTruthy());
    online = true;
    await userEvent.click(retry()!, { timeout: 1500 });
    await vi.waitFor(() => expect(router.noBoxAnswering).toBe(false));
    await expect.element(page.getByText("Coffee", { exact: true })).toBeVisible();
  });

  it("waits for the first list before opening Menu and leaves a new order alone on a later failed list", async () => {
    localStorage.removeItem(startKey);
    const read = deferred<never[]>();
    const listWorkingOrders = vi.fn(() => read.promise);
    const { el } = await mount(selection(["bar"], "bar"), { listWorkingOrders });
    await vi.waitFor(() => expect(listWorkingOrders).toHaveBeenCalled());
    await new Promise<void>((done) => requestAnimationFrame(() => done()));
    expect(counter(el)?.shadowRoot?.querySelector("till-counter-floor")).toBeTruthy();
    read.resolve([]);
    const coffee = page.getByText("Coffee", { exact: true });
    await expect.element(coffee).toBeVisible();
    listWorkingOrders.mockRejectedValue(new TypeError("offline"));
    counter(el)!.refreshFloorOrders!();
    await vi.waitFor(() => expect(counter(el)?.ordersReadFailed).toBe(true));
    await expect.element(coffee).toBeVisible();
  });

  it("keeps dish options open after a failed list refresh", async () => {
    localStorage.removeItem(startKey);
    const listWorkingOrders = vi.fn().mockResolvedValue([]);
    const menu = zoneOffers("bar");
    Object.assign(menu.offers[0]!, { offeredModifiers: [doneness] });
    const { el } = await mount(selection(["bar"], "bar"), {
      listWorkingOrders,
      listZoneOffers: vi.fn().mockResolvedValue(menu),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
    });
    await page.getByText("Coffee", { exact: true }).click({ timeout: 2000 });
    const picker = () =>
      counter(el)
        ?.shadowRoot?.querySelector("till-menu-browser")
        ?.shadowRoot?.querySelector("till-modifier-picker");
    await vi.waitFor(() => expect(picker()).toBeTruthy());
    const opened = picker();
    listWorkingOrders.mockRejectedValue(new TypeError("offline"));
    counter(el)!.refreshFloorOrders!();
    await vi.waitFor(() => expect(counter(el)?.ordersReadFailed).toBe(true));
    expect(picker()).toBe(opened);
  });

  it("offers Try again for a failed list on a room-only phone", async () => {
    await pageAt(390, 844);
    onTestFinished(resetPage);
    localStorage.removeItem(startKey);
    const listWorkingOrders = vi.fn().mockRejectedValue(new TypeError("offline"));
    const { el } = await mountHandheld(selection(["room"], "room"), "phone-portrait", {
      listWorkingOrders,
    });
    const retry = () =>
      el.shadowRoot!.querySelector<HTMLElement>(
        "[data-refresh-notice][data-active] [data-refresh-retry]",
      );
    await vi.waitFor(() => expect(retry()).toBeTruthy());
    expect(floor(el)?.checkVisibility()).toBe(true);
    listWorkingOrders.mockResolvedValue([]);
    const attempts = listWorkingOrders.mock.calls.length;
    await userEvent.click(retry()!, { timeout: 1500 });
    await vi.waitFor(() => expect(listWorkingOrders.mock.calls.length).toBeGreaterThan(attempts));
    await expect.element(page.getByText("Coffee", { exact: true })).toBeVisible();
  });

  async function saveStart(start: "menu" | "floor", counters = ["shop"]) {
    cleanUpOrderStart();
    const chosen = selection([...counters, "room", "garden"], "room");
    const first = await mount(chosen);
    const menu = await openTillMore(shell(first.el), "phone");
    expect(menu.querySelector('[data-start="menu"]')).toBeTruthy();
    await userEvent.click(menu.querySelector<HTMLElement>(`[data-start="${start}"]`)!);
    cleanupWidgets();
    return chosen;
  }

  it("order-first return to Menu after sending a named order", async () => {
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const chosen = await saveStart("menu");
    const placeOrder = vi.fn().mockResolvedValue(undefined);
    const { el } = await mount(chosen, {
      previewSale: vi.fn().mockResolvedValue({ numbered: true, needsPreparation: false }),
      parkOrder: vi.fn().mockResolvedValue({ orderNumber: 7, serviceMode: "ticket_then_pay" }),
      getKitchenNote: vi.fn(async (scope: unknown) => ({
        scope,
        note: null,
        revision: 0,
        ownerRevision: 0,
      })),
      placeOrder,
    });
    await vi.waitFor(() => expect(counter(el)?.store.unplaced).toBe(true));
    const screen = counter(el)!;
    const id = screen.store.id;
    screen.store.addProduct(screen.products[0]!, "1");
    await sendNewOrder(screen);
    await destinationSlidIn(el);
    await page.getByText("A name", { exact: true }).click({ timeout: 2000 });
    const sheet = () => el.shadowRoot!.querySelector("till-late-send-dialog")?.shadowRoot;
    await vi.waitFor(() => expect(sheet()?.querySelector("wt-input")).toBeTruthy());
    await userEvent.type(
      sheet()!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
      "Sam",
    );
    await userEvent.click(sheet()!.querySelector<HTMLElement>("[data-confirm]")!);
    await vi.waitFor(() => expect(placeOrder).toHaveBeenCalledOnce());
    await vi.waitFor(() =>
      expect(counter(el)?.shadowRoot?.querySelector("till-menu-browser")?.checkVisibility()).toBe(
        true,
      ),
    );
    expect(counter(el)!.store.id).not.toBe(id);
    expect(counter(el)!.store.unplaced).toBe(true);
    expect(counter(el)!.store.lines).toHaveLength(0);
  });

  it.each([
    ["menu", true, true, "stay"],
    ["menu", true, false, "seating only"],
    ["menu", false, false, "no default"],
    ["menu", false, false, "stay"],
    ["floor", true, false, "stay"],
    ["floor", false, true, "stay"],
    ["menu", true, true, "reopen"],
    ["menu", false, true, "reopen"],
    ["menu", false, true, "late"],
    ["menu", false, false, "other bill"],
    ["menu", true, false, "other bill"],
    ["menu", false, false, "all zones"],
  ] as const)(
    "order-first return to %s (phone %s, repriced %s, %s)",
    async (start, phone, repriced, visit) => {
      await pageAt(phone ? 390 : 1180, phone ? 844 : 820);
      onTestFinished(resetPage);
      const chosen = await saveStart(
        start,
        visit === "seating only" ? [] : visit === "no default" ? ["bar", "shop"] : undefined,
      );
      const { el, api } = phone
        ? await mountHandheld(chosen, "phone-portrait", {}, ["payment.take"])
        : await mount(chosen, {}, {}, ["payment.take"]);
      const zone = "garden";
      api.getTablesState.mockResolvedValue([
        {
          ...tableIn("T1", zone),
          party: null,
          condition: "free",
          state: "free",
          hasOpenTab: false,
        },
      ]);
      if (visit === "all zones") {
        await vi.waitFor(() => expect(counter(el)?.store.unplaced).toBe(true));
        await allZones(el);
        await navigate(el, "Menu");
      }
      if (start === "floor") el.startNewOrder();
      await vi.waitFor(() => expect(counter(el)?.store.unplaced).toBe(true));
      const screen = counter(el)!;
      await vi.waitFor(() => expect(screen.products.length).toBeGreaterThan(0));
      screen.store.addProduct(screen.products[0]!, "1");
      if (repriced) {
        const offers = zoneOffers(zone);
        Object.assign(offers.offers[0]!, { unitPrice: "3.00", grossPrice: "3.00" });
        api.listZoneOffers.mockResolvedValue(offers);
      }
      await sendNewOrder(screen);
      await destinationSlidIn(el);
      await page.getByText("A table", { exact: true }).click({ timeout: 2000 });
      const id = screen.store.id;
      const edit = { billId: id, editorVersion: 0, draftId: null, draftRevision: null };
      const seated = tableIn("T1", zone);
      seated.party.openingBillId = id;
      const submittedBill = visit === "other bill" ? "other" : id;
      const drafts = draftServer(() => ({ tabId: submittedBill, revision: 1, groups: [] }));
      drafts.personId = "person";
      drafts.bills.add(id);
      const getTabLines = vi.fn().mockResolvedValue({ lines: [], revision: 0 });
      Object.assign(api, {
        getTabLines,
        listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
        getPartyBills: floorPartyBills(undefined, () => (visit === "other bill" ? ["other"] : [])),
        readCurrentOrders: vi.fn().mockResolvedValue({
          revision: 1,
          hasGroups: false,
          nextDisplayNumber: 1,
          retainedCourses: [],
          reminder: null,
          groups: [],
          ungrouped: [],
        }),
        ...allergyNone,
        listDrafts: drafts.listDrafts,
        saveDraft: drafts.saveDraft,
        submitDraft: drafts.submitDraft,
      });

      Object.assign(api, {
        parkOrder: vi.fn().mockResolvedValue({ id, orderNumber: 1 }),
        getFindBill: vi.fn().mockResolvedValue({ workingOrderId: id, partyId: null, edit }),
        getSeatBooking: vi.fn().mockResolvedValue({ booking: null, warnings: [] }),
        moveBill: vi.fn(async (_id, _to, _rev, { placement }) => {
          drafts.save(seated.party.id, {
            billId: id,
            draftId: null,
            revision: 0,
            lines: placement.lines,
          });
          api.getTablesState.mockResolvedValue([seated]);
          return { partyId: seated.party.id, billId: id };
        }),
      });
      await page.getByText("T1", { exact: true }).click({ timeout: 2000 });
      await page.getByRole("button", { name: "No guests", exact: true }).click({ timeout: 2000 });
      if (repriced) {
        await vi.waitFor(() =>
          expect(page.getByText("Placed at T1. Check before sending.").query()).toBeTruthy(),
        );
        expect(drafts.submitDraft).not.toHaveBeenCalled();
        await new Promise((resolve) => setTimeout(resolve, FOOT_PRESS_GUARD_MS));
        const send = page.getByRole("button", { name: /^Send/ });
        if (visit !== "stay") {
          const order = () => el.shadowRoot!.querySelector("till-table-order-screen");
          const pending = deferred<{ lines: never[]; revision: number }>();
          const sent = trackTableSend(el);
          if (visit === "late") {
            const read = vi.fn(() => pending.promise);
            getTabLines.mockImplementationOnce(read);
            await send.click({ timeout: 2000 });
            await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
          }
          await tapFloor(el);
          floor(el).dispatchEvent(
            new CustomEvent("open-table", {
              detail: { tableId: "T1", seated: true },
              bubbles: true,
              composed: true,
            }),
          );
          await vi.waitFor(() => expect(order()?.orderId).toBe(id));
          if (visit === "late") {
            pending.resolve({ lines: [], revision: 1 });
          } else {
            await vi.waitFor(() => expect(order()?.draftStore?.lines).toHaveLength(1));
            await new Promise((resolve) => setTimeout(resolve, FOOT_PRESS_GUARD_MS));
            await send.click({ timeout: 2000 });
          }
          await sent();
          expect(drafts.drafts).toHaveLength(0);
          if (phone || visit === "late") expect(order()?.orderId).toBe(id);
          else await vi.waitFor(() => expect(floor(el)?.checkVisibility()).toBe(true));
          expect(counter(el)).toBeNull();
          return;
        }
        if (phone) {
          drafts.submitDraft.mockRejectedValueOnce({
            code: "service_zone.not_allowed",
            status: 403,
          });
          await send.click({ timeout: 2000 });
          await vi.waitFor(() => expect(drafts.submitDraft).toHaveBeenCalledOnce());
          await new Promise((resolve) => setTimeout(resolve, FOOT_PRESS_GUARD_MS));
          const order = el.shadowRoot!.querySelector("till-table-order-screen");
          expect(order?.draftStore?.lines).toHaveLength(1);
          expect(order?.orderId).toBe(id);
        }
        await send.click({ timeout: 2000 });
      }
      await vi.waitFor(() =>
        expect(drafts.submitDraft).toHaveBeenCalledTimes(phone && repriced ? 2 : 1),
      );
      await vi.waitFor(() => expect(drafts.drafts).toHaveLength(0));
      if (visit === "other bill") {
        if (phone) {
          await vi.waitFor(() =>
            expect(el.shadowRoot!.querySelector("till-table-order-screen")?.orderId).toBe("other"),
          );
          return;
        }
        await vi.waitFor(() =>
          expect(el.shadowRoot!.querySelector("till-table-order-screen")).toBeNull(),
        );
        expect(floor(el)?.checkVisibility()).toBe(true);
        expect(counter(el)).toBeNull();
        return;
      }
      if (start === "floor") {
        await vi.waitFor(() => expect(activeTab(el)).resolves.toBe("garden"));
        return;
      }
      await vi.waitFor(() =>
        expect(counter(el)?.shadowRoot?.querySelector("till-menu-browser")?.checkVisibility()).toBe(
          true,
        ),
      );
      const next = counter(el)!;
      expect(next.store.unplaced).toBe(true);
      expect(next.store.lines).toHaveLength(0);
      expect(el.shadowRoot!.querySelector("[data-submitted-toast][open]")).toBeNull();
      if (visit === "all zones") {
        await allZones(el);
        return;
      }
      next.store.addProduct(next.products[0]!, "1");
      await sendNewOrder(next);
      await vi.waitFor(() => expect(page.getByText("Where does it go?").query()).toBeTruthy());
    },
  );

  it("keeps a new order through a failed table read, search, Back and a refused move", async () => {
    const { el, api } = await mount(selection(["room", "garden"], null));
    await navigate(el, "Menu");
    await vi.waitFor(() => expect(counter(el)?.store.unplaced).toBe(true));
    const screen = counter(el)!;
    screen.store.addProduct(screen.products[0]!, "1");
    const id = screen.store.id;
    api.getTablesState.mockRejectedValueOnce(new TypeError("Offline")).mockResolvedValue([
      {
        ...tableIn("T1", "room"),
        party: null,
        condition: "free",
        state: "free",
        hasOpenTab: false,
      },
    ]);
    await sendNewOrder(screen);
    await expect
      .element(
        page
          .elementLocator(screen)
          .getByRole("alert")
          .getByText("Request unsuccessful, please try again."),
      )
      .toBeVisible();
    await sendNewOrder(screen);
    const destination = page.elementLocator(
      el.shadowRoot!.querySelector("till-order-destination")!,
    );
    await destinationSlidIn(el);
    const table = destination.getByText("A table", { exact: true });
    await table.click();
    const search = destination.getByRole("searchbox");
    await search.fill("99");
    await expect.element(destination.getByText("There are no free tables.")).toBeVisible();
    await search.fill("T1");
    const moveBill = vi
      .fn()
      .mockRejectedValueOnce({ code: "meal_end.already_issued" })
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    Object.assign(api, {
      getSeatBooking: vi.fn().mockResolvedValue({ booking: null, warnings: [] }),
      parkOrder: vi.fn().mockResolvedValue({ id, orderNumber: 1 }),
      getFindBill: vi.fn().mockResolvedValue({
        workingOrderId: id,
        partyId: null,
        edit: { billId: id, editorVersion: 0, draftId: null, draftRevision: null },
      }),
      moveBill,
    });
    const pick = destination.getByText("T1", { exact: true });
    await pick.click();
    const back = destination.getByRole("button", { name: "Back", exact: true });
    await back.click();
    await expect.element(search).toHaveValue("T1");
    await back.click();
    await table.click();
    await expect.element(search).toHaveValue("");
    api.listZoneOffers.mockRejectedValueOnce(new TypeError("Offline"));
    await pick.click();
    await expect
      .element(destination.getByRole("button", { name: "Seat", exact: true }))
      .toBeVisible();
    const skip = destination.getByRole("button", { name: "No guests" });
    await skip.click();
    await expect.element(destination.getByText("This bill already has its receipt.")).toBeVisible();
    await skip.click();
    await expect.element(skip).not.toBeInTheDocument();
    await expect
      .element(
        page
          .elementLocator(screen)
          .getByRole("alert")
          .getByText("Request unsuccessful, please try again."),
      )
      .toBeVisible();
    expect(moveBill).toHaveBeenCalledTimes(2);
    expect(screen.store.unplaced).toBe(true);
    expect(screen.store.lines).toHaveLength(1);
  });

  const placementCases = [
    "phone-portrait",
    "till",
    "repriced",
    "phone repriced",
    "held",
    "changed quantity",
    "other menu",
    "late repriced",
    "main repriced",
    "two repriced",
    "two equal",
    "pay first",
    "pay first repriced",
  ];
  it.each(placementCases)(
    "opens an unplaced basket in the selected seating area on %s",
    async (kind) => {
      const held = kind === "held";
      const changed = kind === "changed quantity";
      const payFirst = kind.startsWith("pay first");
      const pair = kind.startsWith("two ");
      const secondPrice = kind === "two equal" ? "2.00" : "4.00";
      const main = kind === "main repriced";
      const cross = main || pair || kind === "other menu" || kind === "late repriced";
      const repriced = kind.endsWith("repriced");
      const phone = kind.startsWith("phone");
      if (kind !== "phone-portrait") {
        await pageAt(phone ? 390 : 1180, phone ? 844 : 820);
        onTestFinished(resetPage);
      }
      const chosen = selection(["room", "garden"], kind !== "phone-portrait" ? null : "garden");
      const { el, api } = !phone
        ? await mount(
            chosen,
            payFirst
              ? {
                  listZones: vi
                    .fn()
                    .mockResolvedValue(floorZones.map((z) => ({ ...z, tablePayFirst: true }))),
                }
              : {},
            {},
            payFirst || repriced || held || changed ? ["payment.take"] : [],
          )
        : await mountHandheld(chosen, "phone-portrait", {}, repriced ? ["payment.take"] : []);
      const zone = kind !== "phone-portrait" ? "room" : "garden";
      api.getTablesState.mockResolvedValue([
        {
          ...tableIn("T1", zone),
          party: null,
          condition: "free",
          state: "free",
          hasOpenTab: false,
        },
        tableIn("T2", zone),
      ]);
      if (pair) {
        const offers = zoneOffers(zone);
        offers.offers.push({
          ...offers.offers[0]!,
          id: "second",
          unitPrice: secondPrice,
          grossPrice: secondPrice,
        });
        api.listZoneOffers.mockResolvedValue(offers);
      }
      if (changed) {
        const offers = zoneOffers(zone);
        Object.assign(offers.offers[0]!, { unitPrice: "0.00", grossPrice: "0.00" });
        api.listZoneOffers.mockResolvedValue(offers);
      }
      await navigate(el, "Menu");
      await vi.waitFor(() => expect(counter(el)?.store.unplaced).toBe(true));
      expect(counter(el)!.selectedServiceZoneId).toBe(zone);
      expect(api.listZoneOffers).toHaveBeenCalledWith(zone);
      expect(counter(el)!.products.length).toBeGreaterThan(0);
      const screen = counter(el)!;
      screen.store.addProduct(screen.products[0]!, "1");
      if (pair)
        screen.store.addProduct(
          { ...screen.products[0]!, menuItemId: "second", unitPrice: secondPrice },
          "1",
        );
      if (held) {
        screen.store.addProduct(screen.products[0]!, "1");
        for (const [i, id] of ["first", "later"].entries())
          screen.store.setLineCourse(i, id, { id, name: id, displayOrder: i, fireNowZoneIds: [] });
      }
      if (main) {
        const destination = otherMenu(zone, "3.00");
        const staff = zoneOffers(zone);
        destination.menus.push({ ...staff.menus[0]!, isDefault: false, audience: "staff" });
        destination.offers.push(...staff.offers);
        api.listZoneOffers.mockResolvedValue(destination);
      } else if (cross)
        api.listZoneOffers.mockResolvedValue(otherMenu(zone, pair && repriced ? "3.00" : "2.00"));
      else if (repriced) {
        const offers = zoneOffers(zone);
        Object.assign(offers.offers[0]!, { unitPrice: "3.00", grossPrice: "3.00" });
        api.listZoneOffers.mockResolvedValue(offers);
      }
      await sendNewOrder(screen);
      await destinationSlidIn(el);
      expect(page.getByText("1 free", { exact: true }).query()).toBeTruthy();
      expect(page.getByText("A name").query()).toBeNull();
      if (!phone) {
        const search = screen
          .shadowRoot!.querySelector("till-menu-browser")!
          .shadowRoot!.querySelector('wt-input[name="menu-search"]')!;
        await userEvent.click(search, { timeout: 1500 });
        expect(search.matches(":focus-within")).toBe(true);
      }
      await page.getByText("A table", { exact: true }).click();
      const id = screen.store.id;
      const edit = { billId: id, editorVersion: 0, draftId: null, draftRevision: null };
      const code = "service_zone.offer_not_allowed";
      const moveBill = vi.fn().mockRejectedValue({ code, menuItemId: "coffee-offer" });
      Object.assign(api, {
        parkOrder: vi.fn().mockResolvedValue({ id, orderNumber: 1 }),
        getFindBill: vi.fn().mockResolvedValue({ workingOrderId: id, partyId: null, edit }),
        moveBill,
      });
      Object.assign(api, {
        getSeatBooking: vi
          .fn()
          .mockRejectedValueOnce(new TypeError())
          .mockResolvedValue({
            booking: null,
            warnings: [{ guestName: "Ada", tableLabel: "T1", time: "21:00" }],
          }),
      });
      await page.getByText("T1", { exact: true }).click();
      await vi.waitFor(() => expect(page.getByText("T1 · Guests").query()).toBeTruthy());
      await page.getByRole("button", { name: "Try again" }).click({ timeout: 1500 });
      await vi.waitFor(() =>
        expect(page.getByText("Booking “Ada” starts on T1 at 21:00.").query()).toBeTruthy(),
      );
      const skip = kind === "phone-portrait";
      if (!skip) await page.getByRole("button", { name: "3", exact: true }).click();
      await page
        .elementLocator(el.shadowRoot!.querySelector("till-order-destination")!)
        .getByRole("button", {
          name: skip
            ? "No guests"
            : payFirst || (repriced && (!cross || pair || main)) || held
              ? "Seat"
              : pair
                ? "Send 2"
                : "Send 1",
          exact: true,
        })
        .click();
      await vi.waitFor(() =>
        expect(page.getByText("Coffee is not on this table’s menu.").query()).toBeTruthy(),
      );
      expect(moveBill).toHaveBeenCalledWith(
        id,
        { tableId: "T1" },
        { partyId: null, otherPartyId: null, expectedEdits: [edit] },
        {
          placement: {
            revision: 0,
            guestCount: skip ? null : 3,
            lines: Array.from({ length: held || pair ? 2 : 1 }, (_, i) =>
              expect.objectContaining({
                menuItemId: pair && i ? "second" : "coffee-offer",
                quantity: "1",
              }),
            ),
          },
        },
      );
      expect(screen.store.lines).toHaveLength(held || pair ? 2 : 1);
      expect(screen.store.unplaced).toBe(true);
      if (kind === "till") {
        moveBill.mockRejectedValueOnce({ code, menuItemId: "coffee-offer", reason: "unavailable" });
        await page.getByRole("button", { name: "No guests", exact: true }).click();
        await vi.waitFor(() =>
          expect(page.getByText("Coffee is not available").query()).toBeTruthy(),
        );
        moveBill.mockRejectedValueOnce({ code, menuItemId: "coffee-offer", reason: "set_menu" });
        await page.getByRole("button", { name: "No guests", exact: true }).click();
        await vi.waitFor(() =>
          expect(
            page.getByText("The set menu with Coffee is no longer on the menu.").query(),
          ).toBeTruthy(),
        );
        screen.store.lines[0]!.extras = [
          { listId: "milk", productId: "oat", name: "Oat milk", price: "0.50", quantity: 1 },
        ];
        moveBill.mockRejectedValueOnce({
          code,
          menuItemId: "coffee-offer",
          reason: "extra",
          extraId: "oat",
        });
        await page.getByRole("button", { name: "No guests", exact: true }).click();
        await vi.waitFor(() =>
          expect(
            page.getByText("Oat milk is not offered with Coffee on this table’s menu.").query(),
          ).toBeTruthy(),
        );
        expect(
          page
            .getByRole("button", { name: "No guests", exact: true })
            .element()
            .getBoundingClientRect().bottom,
        ).toBeLessThanOrEqual(window.innerHeight);
        delete screen.store.lines[0]!.extras;
      }
      if (kind === "till" || skip) {
        const reason = skip ? "ambiguous" : "allergens";
        const message = skip
          ? "More than one menu item matches Coffee."
          : "The menus list different allergens for Coffee.";
        moveBill.mockRejectedValueOnce({ code, menuItemId: "coffee-offer", reason });
        await page.getByRole("button", { name: "No guests", exact: true }).click();
        await vi.waitFor(() => expect(page.getByText(message).query()).toBeTruthy());
      }
      moveBill.mockRejectedValueOnce({ code: "line_recall.discounted" });
      await page.getByRole("button", { name: "No guests", exact: true }).click();
      await vi.waitFor(() =>
        expect(
          page.getByText("Moving this order to a table would lose a dish discount.").query(),
        ).toBeTruthy(),
      );
      const seated = tableIn("T1", zone);
      seated.party.openingBillId = id;
      const drafts = draftServer(() => ({ tabId: id, revision: 1, groups: [] }));
      drafts.personId = "person";
      drafts.bills.add(id);
      Object.assign(api, {
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
        listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
        getPartyBills: floorPartyBills(),
        readCurrentOrders: vi.fn().mockResolvedValue({
          revision: 1,
          hasGroups: false,
          nextDisplayNumber: 1,
          retainedCourses: [],
          reminder: null,
          groups: [],
          ungrouped: [],
        }),
        ...allergyNone,
        listDrafts: drafts.listDrafts,
        saveDraft: drafts.saveDraft,
        submitDraft: drafts.submitDraft,
      });
      if (skip)
        moveBill.mockRejectedValueOnce({
          code: "service_zone.closed",
          zoneId: zone,
          closedZoneName: "Winter Garden",
          closesAt: "22:00",
        });
      moveBill.mockImplementationOnce(async (_id, _to, _rev, { placement }) => {
        if (kind === "late repriced")
          api.listZoneOffers.mockResolvedValue(otherMenu(zone, "3.00", "v3"));
        drafts.save(seated.party.id, {
          billId: id,
          draftId: null,
          revision: 0,
          lines: pair
            ? placement.lines.map((line: object) => ({
                ...line,
                menuItemId: "other-coffee",
                menuVersionId: "v2",
                noMerge: true,
              }))
            : cross
              ? [
                  {
                    ...placement.lines[0],
                    menuItemId: "other-coffee",
                    menuVersionId: kind === "late repriced" ? "v3" : "v2",
                  },
                ]
              : changed
                ? [{ ...placement.lines[0], quantity: "2" }]
                : placement.lines,
        });
        api.getTablesState.mockImplementation(async () => {
          await new Promise((resolve) => setTimeout(resolve, 100));
          return [seated];
        });
        if (!skip) {
          Object.assign(api, {
            getFindBill: vi
              .fn()
              .mockResolvedValue({ workingOrderId: id, partyId: seated.party.id, edit }),
          });
          throw new TypeError("Failed to fetch");
        }
        return { partyId: seated.party.id, billId: id };
      });
      await page.getByRole("button", { name: "No guests", exact: true }).click();
      if (skip) {
        const agreed = () =>
          el
            .shadowRoot!.querySelector("till-late-send-dialog")
            ?.shadowRoot?.querySelector<HTMLElement>("[data-late-agreed]");
        await vi.waitFor(() => expect(agreed()).toBeTruthy());
        await userEvent.click(agreed()!);
        await vi.waitFor(() =>
          expect(moveBill.mock.calls.at(-1)?.[2]).toMatchObject({ closedZoneId: zone }),
        );
      }
      if (payFirst) {
        const pay = page.getByRole("button", { name: /Pay and send/ });
        await expect.element(pay).toBeEnabled();
        await vi.waitFor(() =>
          expect(Boolean(page.getByText("Placed at T1. Check before sending.").query())).toBe(
            repriced,
          ),
        );
        expect(drafts.submitDraft).not.toHaveBeenCalled();
        return;
      }
      if (repriced || held || changed) {
        await vi.waitFor(() =>
          expect(page.getByText("Placed at T1. Check before sending.").query()).toBeTruthy(),
        );
        const moved = el.shadowRoot!.querySelector("till-table-order-screen")!;
        expect(moved.orderId).toBe(id);
        expect(moved.draftStore?.lines[0]?.product.menuItemId).toBe(
          cross ? "other-coffee" : "coffee-offer",
        );
        if (pair) {
          expect(
            moved.draftStore?.lines.map((line) => line.placementReview?.before?.product.unitPrice),
          ).toEqual(["2.00", "4.00"]);
          expect(page.getByText("Room price").all()).toHaveLength(2);
          return;
        }
        if (repriced) {
          const reason = page.getByText("Room price").element();
          expect.soft(getComputedStyle(reason).fontWeight).toBe("400");
          const header = moved
            .shadowRoot!.querySelector("[data-order-top-bar]")!
            .getBoundingClientRect();
          const banner = moved.shadowRoot!.querySelector('wt-banner[tone="warning"]')!;
          const strip = banner.getBoundingClientRect();
          const pane = moved.shadowRoot!.querySelector(".draft-pane")!.getBoundingClientRect();
          expect(
            pane.top - strip.bottom + parseFloat(getComputedStyle(banner).borderBottomWidth),
          ).toBe(1);
          expect(strip).toMatchObject({
            top: header.bottom,
            left:
              header.left +
              parseFloat(
                getComputedStyle(moved.shadowRoot!.querySelector(".screen-head")!).borderLeftWidth,
              ),
            right: header.right,
          });
          const oldPrice = () =>
            page
              .getByText(/[26][.,]00/)
              .all()
              .map((item) => item.element())
              .find((el) => el.matches(".place-price s"));
          expect(oldPrice()?.textContent).toMatch(/2[.,]00/);
          expect
            .soft(oldPrice()?.parentElement?.querySelector("[data-price-was]")?.textContent)
            .toMatch(/Was/);
          const store = moved.draftStore!;
          Object.assign(store.lines[0]!.placementReview!, { place: "T$&", zone: "Room $&" });
          store.setLineQuantity(0, "3");
          await moved.updateComplete;
          expect.soft(oldPrice()?.textContent).toMatch(/6[.,]00/);
          expect(oldPrice()?.parentElement?.textContent).toMatch(/9[.,]00/);
          expect.soft(page.getByText("Placed at T$&. Check before sending.").query()).toBeTruthy();
          expect(page.getByText("Room $& price").query()).toBeTruthy();
        }
        if (held) expect(moved.draftStore?.lines[1]?.place?.kind).toBe("new");
        if (changed) {
          expect(drafts.submitDraft).not.toHaveBeenCalled();
          return;
        }
        expect(
          moved
            .shadowRoot!.querySelector("wt-button[data-foot=pay]")
            ?.shadowRoot?.querySelector("button")
            ?.getAttribute("aria-disabled"),
        ).toBe("true");
        expect(drafts.submitDraft).not.toHaveBeenCalled();
        await new Promise((resolve) => setTimeout(resolve, FOOT_PRESS_GUARD_MS));
        await moved.updateComplete;
        moved.shadowRoot!.querySelector<HTMLElement>("[data-draft-action=send-all]")!.click();
      }
      await vi.waitFor(() => expect(drafts.submitDraft).toHaveBeenCalledOnce());
      expect(drafts.submitDraft.mock.calls[0]![0]).toBe(seated.party.id);
      expect(drafts.submitDraft.mock.calls[0]![2]).toMatchObject({
        groups: [
          {
            release: "fire",
            lineIds: pair ? [expect.any(String), expect.any(String)] : [expect.any(String)],
          },
          ...(held ? [{ release: "hold", lineIds: [expect.any(String)] }] : []),
        ],
      });
      expect(drafts.drafts).toHaveLength(0);
    },
  );

  it.each(handhelds)(
    "reads the device's zones at sign-in and narrows Floor to them (%s)",
    async (formFactor) => {
      const { el, api } = await mountHandheld(
        selection(["room", "garden"], "room", false),
        formFactor,
      );
      expect(await floorZoneIds(el)).toEqual(["room", "garden"]);
      expect(api.getDeviceZones).toHaveBeenCalledOnce();
      expect(api.listDefaultZoneOffers).not.toHaveBeenCalled();
    },
  );

  it.each(handhelds)(
    "reads the device's zones at sign-in and keeps the table zones on Floor (%s)",
    async (formFactor) => {
      const { el, api } = await mountHandheld(
        selection(["bar", "shop", "room", "garden"], "bar", false),
        formFactor,
      );
      expect(await floorZoneIds(el)).toEqual(["room", "garden"]);
      expect(api.getDeviceZones).toHaveBeenCalledOnce();
    },
  );

  it.each(handhelds)(
    "with one zone chosen the Floor shows no zone tabs (worked example 6) (%s)",
    async (formFactor) => {
      const { el } = await mountHandheld(selection(["garden"], "garden"), formFactor);
      expect(await floorZoneIds(el)).toEqual(["garden"]);
      await floor(el).updateComplete;
      expect(floor(el).shadowRoot!.querySelector("nav.tabs")).toBeNull();
      const chooser = await allZones(el);
      expect(
        [...chooser.querySelectorAll("[data-floor-overview-zone]")].map((row) =>
          row.getAttribute("data-floor-overview-zone"),
        ),
      ).toEqual(["garden"]);
    },
  );

  it.each(handhelds)(
    "with two zones chosen All zones lists those two zones (%s)",
    async (formFactor) => {
      const { el } = await mountHandheld(selection(["room", "garden"], "room"), formFactor);
      await floorZoneIds(el);
      const chooser = await allZones(el);
      expect(
        [...chooser.querySelectorAll("[data-floor-overview-zone]")].map((row) =>
          row.getAttribute("data-floor-overview-zone"),
        ),
      ).toEqual(["room", "garden"]);
    },
  );

  it.each([
    ["phone-portrait", 390, 844, "garden"],
    ["phone-portrait", 844, 390, "all"],
  ] as const)(
    "opens a chosen Counter and returns to the previous Floor view (%s)",
    async (formFactor, width, height, previous) => {
      await pageAt(width, height);
      try {
        const { el, api } = await mountHandheld(
          selection(["bar", "room", "garden"], "room"),
          formFactor,
          {
            listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("room")),
            listWorkingOrders: vi.fn().mockResolvedValue([parkedOrder]),
            getTablesState: vi.fn().mockResolvedValue([
              {
                ...tableIn("table-garden", "garden"),
                signals: [
                  {
                    kind: "ready",
                    byStation: [
                      {
                        stationId: "bar",
                        stationName: "Downstairs kitchen",
                        count: 2,
                        oldestReadyAt: new Date(Date.now() - 9 * 60_000).toISOString(),
                        readyWarningAfterMinutes: 3,
                      },
                    ],
                  },
                ],
              },
            ]),
            listCounterWaiting: vi.fn().mockResolvedValue([
              {
                id: "pickup",
                zoneId: "bar",
                orderNumber: 41,
                label: "Pickup cake",
                status: "settled",
                items: [],
                counts: { ordered: 1, waiting: 0, ready: 1, held: 0, unsent: 0 },
                total: "4.00",
                openedAt: parkedOrder.openedAt,
                settledAt: parkedOrder.openedAt,
                readyAt: parkedOrder.openedAt,
                collectedAt: null,
                canHandOver: true,
                serviceMode: "prepay",
                movableDishes: [],
              } satisfies CounterWaitingOrder,
            ]),
          },
        );
        const chooser = await allZones(el);
        expect(
          [...chooser.querySelectorAll("[data-floor-overview-counter]")].map((row) =>
            row.getAttribute("data-floor-overview-counter"),
          ),
        ).toEqual(["bar"]);
        expect(chooser.querySelector('[data-floor-overview-zone="bar"]')).toBeNull();
        const bar = chooser.querySelector<HTMLButtonElement>(
          '[data-floor-overview-counter="bar"]',
        )!;
        await vi.waitFor(() => expect(bar).toHaveProperty("hint", "1 ready"));
        await userEvent.click(bar);
        await vi.waitFor(() => {
          expect(
            page.getByRole("button", { name: "Handed over #41 Pickup cake" }).query(),
          ).toBeVisible();
          expect(
            page.getByRole("button", { name: /^No\. 41 · Pickup cake/ }).query(),
          ).toBeVisible();
          expect(page.getByRole("button", { name: /^No\. 51\b/ }).query()).toBeVisible();
        });
        expect(api.listZoneOffers).toHaveBeenCalledWith("bar");
        expect(location.pathname).toBe("/app/tabs/counter/zone/bar");

        expect(page.getByRole("heading", { name: "Bar", exact: true }).query()).toBeVisible();
        expect(shell(el).shadowRoot!.querySelector('[role="tablist"]')).toBeNull();
        await expect.element(page.getByRole("button", { name: "More", exact: true })).toBeVisible();
        await page.getByRole("button", { name: "New order", exact: true }).click();
        const overview = await allZones(el);
        await userEvent.click(
          overview.querySelector<HTMLElement>('[data-floor-overview-counter="bar"]')!,
        );
        await expect
          .element(page.getByRole("button", { name: "New order", exact: true }))
          .toBeVisible();
        if (previous === "all") await allZones(el);
        else await showZone(el, previous);
        expect(await floorZoneIds(el)).toEqual(["room", "garden"]);
        if (previous === "all") {
          expect(floor(el).allZones).toBe(true);
        } else {
          expect(await activeTab(el)).toBe(previous);
          expect(location.pathname).toBe(`/app/tabs/floor/zone/${previous}`);
        }
      } finally {
        await resetPage();
      }
    },
  );

  async function signIn(el: TillApp, personId: string, displayName: string) {
    el.shadowRoot!.querySelector("till-lock-screen")!.dispatchEvent(
      new CustomEvent("logged-in", {
        detail: { personId, displayName, permissions: [], locale: "en-GB" },
        bubbles: true,
        composed: true,
      }),
    );
    await vi.waitFor(() => expect(shell(el)).not.toBeNull());
  }
  async function signOut(el: TillApp) {
    shell(el).dispatchEvent(new CustomEvent("logout", { bubbles: true, composed: true }));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  }

  it("keeps a held Counter basket's zone when the device zones read fails at sign-in", async () => {
    const { el, api } = await mountHandheld(
      selection(["bar", "shop", "room"], "bar"),
      "phone-portrait",
      {
        listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("shop")),
      },
    );
    await page.getByRole("button", { name: "New order", exact: true }).click();
    const store = counter(el)!.store;
    store.addProduct(counter(el)!.products[0]!, "1");
    await signOut(el);
    api.getDeviceZones.mockRejectedValueOnce({ code: "server.internal" });
    await signIn(el, "person", "Ana");
    expect(await floorZoneIds(el)).toContain("room");
    expect(store.lines).toHaveLength(1);
    expect(api.listZoneOffers.mock.calls.map(([id]) => id)).toEqual(["bar", "bar"]);
    expect(api.setServiceZone.mock.lastCall).toEqual(["bar"]);
  });

  it("keeps a subsequently chosen Floor zone when a Counter read answers late", async () => {
    const offers = deferred<ZoneOffers>();
    const { el, api } = await mountHandheld(
      selection(["bar", "room", "garden"], "room"),
      "phone-portrait",
      {
        listZoneOffers: vi.fn(() => offers.promise),
      },
    );
    const chooser = await allZones(el);
    await userEvent.click(
      chooser.querySelector<HTMLElement>('[data-floor-overview-counter="bar"]')!,
    );
    expect(api.listZoneOffers).toHaveBeenCalledWith("bar");

    await showZone(el, "garden");
    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/garden");
    offers.resolve(zoneOffers("bar"));
    await new Promise<void>((done) => requestAnimationFrame(() => done()));
    expect(counter(el)).toBeNull();
    expect(location.pathname).toBe("/app/tabs/floor/zone/garden");
  });

  it("This device opens the zones dialog and a save narrows the Floor", async () => {
    const { el, api } = await mountHandheld(
      selection(["bar", "shop", "room", "garden"], "bar", false),
      "phone-portrait",
      { setDeviceZones: vi.fn().mockResolvedValue(selection(["garden"], "garden")) },
    );
    await floorZoneIds(el);
    const chooser = await openTillMore(shell(el), "phone");
    await userEvent.click(chooser.querySelector<HTMLElement>(".choose-zones")!);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).not.toBeNull(),
    );
    const dialog = el.shadowRoot!.querySelector("till-device-zones-dialog")!;
    await vi.waitFor(() => expect(dialog.loading).toBe(false));
    api.getDeviceZones.mockClear();
    dialog.dispatchEvent(
      new CustomEvent("save-device-zones", {
        detail: {
          profileId: "profile",
          selectedZoneIds: ["garden"],
          startingZoneId: "garden",
        },
        bubbles: true,
        composed: true,
      }),
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-device-zones-dialog")).toBeNull(),
    );
    expect(api.setDeviceZones).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(floor(el).zones.map((zone) => zone.id)).toEqual(["garden"]));
    expect(api.getDeviceZones).not.toHaveBeenCalled();
  });

  it("a profile switch leaves the old Counter for the new profile's Floor", async () => {
    let profileId = "profile";
    const { el, api } = await mountHandheld(
      { ...selection(["bar", "room", "garden"], "bar"), profileId },
      "phone-portrait",
      {
        getDeviceIdentity: vi.fn(async () => ({
          deviceId: "device",
          name: "Phone",
          formFactor: "pos",
          profileId,
          approvedProfiles: [
            { id: "profile", name: "Waiter" },
            { id: "other", name: "Terrace" },
          ],
        })),
        switchDeviceProfile: vi.fn(async (nextProfileId: string) => {
          profileId = nextProfileId;
          return { activeProfileId: profileId };
        }),
      },
    );
    await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("bar"));
    expect(shell(el).floorProfileName).toBe("Waiter");
    api.getDeviceZones.mockResolvedValue({
      ...selection(["shop", "garden"], "garden"),
      profileId: "other",
      snapshot: "other",
    });
    shell(el).dispatchEvent(new CustomEvent("open-profile", { bubbles: true, composed: true }));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-profile-dialog")).not.toBeNull(),
    );
    el.shadowRoot!.querySelector("till-profile-dialog")!.dispatchEvent(
      new CustomEvent("profile-switch", {
        detail: { profileId: "other" },
        bubbles: true,
        composed: true,
      }),
    );
    await vi.waitFor(() => expect(api.getDeviceZones).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(floor(el)?.zones.map((zone) => zone.id)).toEqual(["garden"]));
    expect(counter(el)).toBeNull();
    expect(location.pathname).not.toContain("/zone/bar");
    await vi.waitFor(() => expect(shell(el).floorProfileName).toBe("Terrace"));
  });

  it("a till profile switch puts the new counter in the address", async () => {
    history.replaceState(null, "", "/app/tabs/counter/zone/bar");
    const { el, api } = await mount(selection(["bar"], "bar"), {
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "device",
        name: "Till",
        formFactor: "pos",
        profileId: "profile",
        approvedProfiles: [
          { id: "profile", name: "Bar" },
          { id: "other", name: "Shop" },
        ],
      }),
      switchDeviceProfile: vi.fn().mockResolvedValue({ activeProfileId: "other" }),
    });
    await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("bar"));
    api.getDeviceZones.mockResolvedValue({
      ...selection(["shop"], "shop"),
      profileId: "other",
      snapshot: "other",
    });
    api.listDefaultZoneOffers.mockResolvedValue(zoneOffers("shop"));
    shell(el).dispatchEvent(new CustomEvent("open-profile", { bubbles: true, composed: true }));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-profile-dialog")).not.toBeNull(),
    );
    el.shadowRoot!.querySelector("till-profile-dialog")!.dispatchEvent(
      new CustomEvent("profile-switch", {
        detail: { profileId: "other" },
        bubbles: true,
        composed: true,
      }),
    );
    await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("shop"));
    expect(location.pathname).toBe("/app/tabs/counter/zone/shop");
  });

  it("opens a phone on the Counter named by its profile and loads that zone's offers", async () => {
    const { el, api } = await mountHandheld(
      selection(["bar", "room"], "bar", false, "profile"),
      "phone-portrait",
    );
    expect(counter(el)?.selectedServiceZoneId).toBe("bar");
    expect(counter(el)?.products.map((product) => product.productId)).toEqual(["coffee"]);
    expect(api.listZoneOffers.mock.calls.map(([id]) => id)).toEqual(["bar"]);
    shell(el).dispatchEvent(new CustomEvent("new-sale", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(shell(el).activeScreen).toBe("counter");
    expect(counter(el)?.selectedServiceZoneId).toBe("bar");
  });

  it("opens an unrestricted till on Floor when it has both floor and counter zones", async () => {
    const { el } = await mount(selection(["bar", "room", "garden"], "bar", false));
    expect(await floorZoneIds(el)).toEqual(["room", "garden"]);
    expect(counter(el)).toBeNull();
  });

  it("keeps the till's starting room when it comes last by name", async () => {
    const chosen = selection(["garden", "room"], "garden", false);
    const { el } = await mount({ ...chosen, zones: [zones[3]!, zones[2]!] });
    expect(await activeTab(el)).toBe("garden");
  });

  it("offers a till's selected rooms from Counter through All zones", async () => {
    const { el } = await mount(selection(["bar", "room", "garden"], "bar"));
    await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("bar"));
    const chooser = await allZones(el);
    expect(
      [...chooser.querySelectorAll<HTMLElement>("[data-floor-overview-zone]")].map(
        (row) => row.dataset.floorOverviewZone,
      ),
    ).toEqual(["room", "garden"]);
    await userEvent.click(
      chooser.querySelector<HTMLElement>('[data-floor-overview-zone="garden"]')!,
    );
    await vi.waitFor(() => expect(activeTab(el)).resolves.toBe("garden"));
    expect(location.pathname).toBe("/app/tabs/floor/zone/garden");
  });

  describe("a handheld's starting zone", () => {
    const all = ["bar", "shop", "room", "garden"];
    it.each(handhelds)("unsaved, no URL zone, opens on the first tab (%s)", async (formFactor) => {
      const { el } = await mountHandheld(selection(all, "garden", false), formFactor);
      expect(await activeTab(el)).toBe("room");
    });
    it.each(handhelds)("unsaved, with a URL zone, opens on it (%s)", async (formFactor) => {
      history.replaceState(null, "", "/app/tabs/floor/zone/room");
      const { el } = await mountHandheld(selection(all, "garden", false), formFactor);
      expect(await activeTab(el)).toBe("room");
    });
    it.each(handhelds)("saved, opens on its counter Opens first zone (%s)", async (formFactor) => {
      const { el, api } = await mountHandheld(selection(all, "shop", true), formFactor, {
        listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("bar")),
      });
      await expect
        .element(page.getByRole("button", { name: "New order", exact: true }))
        .toBeVisible();
      expect(counter(el)?.selectedServiceZoneId).toBe("shop");
      expect(api.listZoneOffers.mock.calls[0]?.[0]).toBe("shop");
    });
    it.each(handhelds)(
      "saved, opens on its Opens first zone over a URL zone (%s)",
      async (formFactor) => {
        history.replaceState(null, "", "/app/tabs/floor/zone/room");
        const { el } = await mountHandheld(selection(all, "shop", true), formFactor);
        await expect
          .element(page.getByRole("button", { name: "New order", exact: true }))
          .toBeVisible();
        expect(counter(el)?.selectedServiceZoneId).toBe("shop");
      },
    );
    it.each(["shop", "", "bar"])("restores only a selected Counter address (%s)", async (zone) => {
      history.replaceState(null, "", `/app/tabs/counter${zone ? `/zone/${zone}` : ""}`);
      const { el } = await mountHandheld(selection(["shop", "room"], "room"));
      if (zone === "shop") {
        await expect
          .element(page.getByRole("button", { name: "New order", exact: true }))
          .toBeVisible();
        expect(counter(el)?.selectedServiceZoneId).toBe("shop");
      } else {
        expect(await activeTab(el)).toBe("room");
        expect(counter(el)).toBeNull();
        expect(location.pathname).not.toContain("/zone/bar");
      }
    });

    it.each(["shop", "bar"])(
      "returns from Floor to an earlier %s Counter entry when permitted",
      async (zone) => {
        history.replaceState(null, "", `/app/tabs/counter/zone/${zone}`);
        history.pushState(null, "", "/app/tabs/floor/zone/room");
        const { el, api } = await mountHandheld(selection(["shop", "room"], "room"));
        expect(await activeTab(el)).toBe("room");
        const moved = () =>
          new Promise<void>((done) =>
            window.addEventListener("popstate", () => done(), { once: true }),
          );
        const back = moved();
        history.back();
        await back;
        if (zone === "shop") {
          await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("shop"));
          expect(api.listZoneOffers).toHaveBeenCalledWith("shop");
          expect(location.pathname).toBe("/app/tabs/counter/zone/shop");
        } else {
          await vi.waitFor(() => expect(location.pathname).toBe("/app/tabs/floor"));
          expect(await activeTab(el)).toBe("room");
          expect(counter(el)).toBeNull();
          expect(api.listZoneOffers).not.toHaveBeenCalledWith("bar");
        }

        const forward = moved();
        history.forward();
        await forward;
        expect(await activeTab(el)).toBe("room");
        expect(location.pathname).toBe("/app/tabs/floor/zone/room");

        if (zone === "shop") {
          const reads = api.listZoneOffers.mock.calls.length;
          const backAgain = moved();
          history.back();
          await backAgain;
          await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("shop"));
          expect(api.listZoneOffers).toHaveBeenCalledTimes(reads);
        }
      },
    );
  });

  async function openTable(
    zoneId: string,
    over: Record<string, unknown> = {},
    seeded: boolean | "unavailable" = false,
    formFactor = "phone-portrait",
  ) {
    const table = tableIn(`table-${zoneId}`, zoneId);
    const drafts = draftServer(() => ({
      tabId: table.party.openingBillId,
      revision: 1,
      groups: [],
    }));
    drafts.bills.add(table.party.openingBillId);
    if (seeded === "unavailable") drafts.unavailable.add("coffee-offer");
    if (seeded)
      drafts.drafts.push({
        id: "draft-ana",
        partyId: table.party.id,
        billId: table.party.openingBillId,
        ownerId: "person",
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
            menuItemId: "coffee-offer",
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
    const { el } = await mountHandheld(selection(["garden"], "garden"), formFactor, {
      listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("bar")),
      getTablesState: vi.fn().mockResolvedValue([table]),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
      getPartyBills: floorPartyBills(),
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
      ...over,
    });
    await vi.waitFor(() => expect(floor(el)?.tables.map((row) => row.id)).toEqual([table.id]));
    floor(el).dispatchEvent(
      new CustomEvent("open-table", {
        detail: { tableId: table.id, seated: true },
        bubbles: true,
        composed: true,
      }),
    );
    const screen = () => el.shadowRoot!.querySelector("till-table-order-screen")!;
    await vi.waitFor(() => expect(screen()?.draftStore).toBeTruthy());
    await el.updateComplete;
    return { el, screen: screen(), drafts };
  }

  describe.each(["till", "phone-portrait"] as const)("window layout with %s startup", (layout) => {
    afterEach(resetPage);

    async function widen() {
      await page.viewport(800, 760);
      expect(window.innerWidth).toBe(800);
    }

    it("puts the table menu beside the draft at 800 px", async () => {
      await pageAt(799, 760);
      expect(window.innerWidth).toBe(799);
      const { screen } = await openTable("garden", {}, false, layout);
      const columns = () => screen.shadowRoot!.querySelector(".ordering.side-by-side");
      expect(columns()).toBeNull();
      await widen();
      await expect.poll(columns).not.toBeNull();
    });

    it("puts the Counter menu beside the basket at 800 px", async () => {
      await pageAt(799, 760);
      expect(window.innerWidth).toBe(799);
      const { el } = await mountHandheld(selection(["bar"], "bar"), layout);
      await page.getByRole("button", { name: "New order", exact: true }).click();
      const menu = () => counter(el)!.shadowRoot!.querySelector(".browsing");
      await vi.waitFor(() => expect(menu()).not.toBeNull());
      expect(menu()!.checkVisibility()).toBe(false);
      await widen();
      await expect.poll(() => menu()?.checkVisibility()).toBe(true);
    });
  });

  it.each([
    ["room", false],
    ["garden", true],
  ] as const)(
    "a hidden zone's table takes no new dishes; a shown one does, whatever the profile's start (%s)",
    async (zoneId, allowed) => {
      const { el, screen } = await openTable(zoneId);
      expect(screen.orderingAllowed).toBe(allowed);
      const store = screen.draftStore!;
      store.addProduct(screen.products[0]!, "1");
      expect(store.lines).toHaveLength(allowed ? 1 : 0);
      await el.updateComplete;
      expect(appRefusal(el)).toBeNull();
    },
  );

  it.each([
    ["room", true],
    ["garden", false],
  ] as const)(
    "a hidden zone's table cannot send its saved unsent dishes; a shown one can (%s)",
    async (zoneId, disabled) => {
      const { screen } = await openTable(zoneId, {}, true);
      await vi.waitFor(() => expect(screen.draftStore!.lines).toHaveLength(1));
      await screen.updateComplete;
      const sendAll = screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        '[data-draft-action="send-all"]',
      )!;
      expect(sendAll.disabled).toBe(disabled);
    },
  );

  it("a handheld whose zone choice could not be read at sign-in still takes dishes at any table", async () => {
    const { screen } = await openTable("room", {
      getDeviceZones: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    expect(screen.orderingAllowed).toBe(true);
    const store = screen.draftStore!;
    store.addProduct(screen.products[0]!, "1");
    expect(store.lines).toHaveLength(1);
  });

  it("a till whose zone choice could not be read takes no dishes", async () => {
    const table = tableIn("table-room", "room");
    const drafts = draftServer(() => ({
      tabId: table.party.openingBillId,
      revision: 1,
      groups: [],
    }));
    drafts.bills.add(table.party.openingBillId);
    const { el } = await mount(selection(["room"], "room"), {
      getDeviceZones: vi.fn().mockRejectedValue({ code: "server.internal" }),
      getTablesState: vi.fn().mockResolvedValue([table]),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
      getPartyBills: floorPartyBills(),
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
    });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-device-zones-empty]")).not.toBeNull(),
    );
    const section = el.shadowRoot!.querySelector("[data-device-zones-empty]")!;
    expect(section.textContent).toContain(t("device_zones.read_failed"));
    expect(section.textContent).not.toContain(codeMessage("device_profile.no_service_zone"));
    expect(section.querySelector("[data-first-read-retry]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeNull();
    shell(el).dispatchEvent(
      new CustomEvent("open-table", {
        detail: { tableId: table.id, seated: true },
        bubbles: true,
        composed: true,
      }),
    );
    const screen = () => el.shadowRoot!.querySelector("till-table-order-screen");
    await vi.waitFor(() => expect(screen()?.draftStore).toBeTruthy());
    expect(screen()!.orderingAllowed).toBe(false);
    const store = screen()!.draftStore!;
    store.addProduct(screen()!.products[0]!, "1");
    expect(store.lines).toHaveLength(0);
  });

  describe("a profile that allows no zones", () => {
    const noZones = { ...selection([], null), zones: [] };
    const refusedOffers = () =>
      vi.fn().mockRejectedValue({ code: "device_profile.no_service_zone" });
    const empty = (el: TillApp) => el.shadowRoot!.querySelector("[data-device-zones-empty]");
    const alerts = (el: TillApp) =>
      [...el.shadowRoot!.querySelectorAll("[role=alert]")].map((node) => node.textContent ?? "");

    it.each(handhelds)(
      "says so with Retry and no Settings, and no red banner says it too (%s)",
      async (formFactor) => {
        const { el } = await mountHandheld(noZones, formFactor, {
          listDefaultZoneOffers: refusedOffers(),
        });
        await vi.waitFor(() => expect(empty(el)).not.toBeNull());
        expect(empty(el)!.textContent).toContain(codeMessage("device_profile.no_service_zone"));
        expect(empty(el)!.querySelector("[data-reload-empty-zones]")).not.toBeNull();
        expect(empty(el)!.querySelector("[data-open-device-settings]")).toBeNull();
        expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeNull();
        expect(
          alerts(el).filter((text) => text.includes(codeMessage("device_profile.no_service_zone"))),
        ).toEqual([]);
      },
    );

    it("Find a bill then Back keeps the section", async () => {
      const { el } = await mountHandheld(noZones, "phone-portrait", {
        listDefaultZoneOffers: refusedOffers(),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage([])),
      });
      await vi.waitFor(() => expect(empty(el)).not.toBeNull());
      shell(el).dispatchEvent(new CustomEvent("find-bill", { bubbles: true, composed: true }));
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-find-bill-screen")).not.toBeNull(),
      );
      const root = shell(el).shadowRoot!;
      expect(root.querySelector(".head") === null).toBe(true);
      expect(root.querySelector(".body")!.hasAttribute("inert")).toBe(true);
      const more = root.querySelector<HTMLElement>('footer wt-row-actions[data-test="more-menu"]')!;
      expect(more.hasAttribute("bottom-sheet")).toBe(true);
      await userEvent.click(more.shadowRoot!.querySelector("button")!);
      await vi.waitFor(() => expect(menuOpen(more)).toBe(true));
      await slidIn(actionSheetPart(more.shadowRoot!));
      expect(more.querySelector("wt-help-switch")).not.toBeNull();
      await userEvent.click(more.querySelector<HTMLElement>('[data-floor-layer-link="phone"]')!);
      expect(more.querySelector("[data-floor-layer-back]")).not.toBeNull();
      await userEvent.keyboard("{Escape}");
      history.back();
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-find-bill-screen")).toBeNull(),
      );
      await el.updateComplete;
      expect(empty(el)?.textContent).toContain(codeMessage("device_profile.no_service_zone"));
      expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeNull();
    });

    it("Retry while the zones are still empty never mounts the Floor, not even for a moment", async () => {
      let readZones!: (value: DeviceZoneSelection) => void;
      const { el, api } = await mountHandheld(noZones, "phone-portrait", {
        listDefaultZoneOffers: refusedOffers(),
      });
      await vi.waitFor(() => expect(empty(el)).not.toBeNull());
      api.getDeviceZones.mockImplementation(
        () => new Promise<DeviceZoneSelection>((resolve) => (readZones = resolve)),
      );
      let floorMounted = false;
      const watch = new MutationObserver(() => {
        if (el.shadowRoot!.querySelector("till-floor-screen") !== null) floorMounted = true;
      });
      watch.observe(el.shadowRoot!, { childList: true, subtree: true });
      await userEvent.click(empty(el)!.querySelector<HTMLElement>("[data-reload-empty-zones]")!);
      await vi.waitFor(() => expect(api.getDeviceZones).toHaveBeenCalledTimes(2));
      await el.updateComplete;
      expect(empty(el)).not.toBeNull();
      readZones({ ...noZones, snapshot: "still-empty" });
      await new Promise((resolve) => setTimeout(resolve, 50));
      await el.updateComplete;
      watch.disconnect();
      expect(floorMounted).toBe(false);
      expect(empty(el)?.textContent).toContain(codeMessage("device_profile.no_service_zone"));
      expect(api.listDefaultZoneOffers).not.toHaveBeenCalled();
    });

    it("a second Retry keeps the section while its read is out, even when the first read answers first", async () => {
      const reads: ((value: DeviceZoneSelection) => void)[] = [];
      const { el, api } = await mountHandheld(noZones, "phone-portrait", {
        listDefaultZoneOffers: refusedOffers(),
      });
      await vi.waitFor(() => expect(empty(el)).not.toBeNull());
      api.getDeviceZones.mockImplementation(
        () => new Promise<DeviceZoneSelection>((resolve) => reads.push(resolve)),
      );
      let floorMounted = false;
      const watch = new MutationObserver(() => {
        if (el.shadowRoot!.querySelector("till-floor-screen") !== null) floorMounted = true;
      });
      watch.observe(el.shadowRoot!, { childList: true, subtree: true });
      await userEvent.click(empty(el)!.querySelector<HTMLElement>("[data-reload-empty-zones]")!);
      await vi.waitFor(() => expect(api.getDeviceZones).toHaveBeenCalledTimes(2));
      await userEvent.click(empty(el)!.querySelector<HTMLElement>("[data-reload-empty-zones]")!);
      await vi.waitFor(() => expect(api.getDeviceZones).toHaveBeenCalledTimes(3));
      reads[0]!({ ...noZones, snapshot: "first-retry" });
      await new Promise((resolve) => setTimeout(resolve, 50));
      await el.updateComplete;
      expect(floorMounted).toBe(false);
      expect(empty(el)).not.toBeNull();
      reads[1]!({ ...noZones, snapshot: "second-retry" });
      await new Promise((resolve) => setTimeout(resolve, 50));
      await el.updateComplete;
      watch.disconnect();
      expect(floorMounted).toBe(false);
      expect(empty(el)?.textContent).toContain(codeMessage("device_profile.no_service_zone"));
    });

    it("Retry with the zones back draws the Floor and leaves no banner", async () => {
      const { el, api } = await mountHandheld(noZones, "phone-portrait", {
        listDefaultZoneOffers: refusedOffers(),
      });
      await vi.waitFor(() => expect(empty(el)).not.toBeNull());
      api.getDeviceZones.mockResolvedValue({
        ...selection(["garden"], "garden"),
        snapshot: "restored",
      });
      api.listDefaultZoneOffers.mockResolvedValue(zoneOffers("garden"));
      await userEvent.click(empty(el)!.querySelector<HTMLElement>("[data-reload-empty-zones]")!);
      expect(await floorZoneIds(el)).toEqual(["garden"]);
      expect(empty(el)).toBeNull();
      expect(alerts(el)).toEqual([]);
    });

    it("keeps the handheld Floor after a failed zone read and recovers the chosen zone on Retry", async () => {
      const chosen = selection(["garden"], "garden");
      const { el, api } = await mountHandheld(chosen, "phone-portrait", {
        getDeviceZones: vi
          .fn()
          .mockResolvedValue(chosen)
          .mockRejectedValueOnce({ code: "server.internal" }),
      });
      expect(await floorZoneIds(el)).toEqual(orderedFloorZones.map((zone) => zone.id));
      expect(
        el.shadowRoot!.querySelector('.zone-recovery-actions [role="alert"]')?.textContent?.trim(),
      ).toBe(t("device_zones.read_failed"));
      expect(empty(el)).toBeNull();
      const retry = page.getByRole("button", { name: "Try again", exact: true });
      expect(retry.query()).not.toBeNull();
      let finishRead!: (value: DeviceZoneSelection) => void;
      api.getDeviceZones.mockImplementation(
        () => new Promise<DeviceZoneSelection>((resolve) => (finishRead = resolve)),
      );
      const readsBeforeRetry = api.getDeviceZones.mock.calls.length;
      await retry.click();
      await vi.waitFor(() =>
        expect(api.getDeviceZones).toHaveBeenCalledTimes(readsBeforeRetry + 1),
      );
      const button = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        ".zone-recovery-actions [data-first-read-retry]",
      )!;
      expect(button.loading).toBe(true);
      button.click();
      expect(api.getDeviceZones).toHaveBeenCalledTimes(readsBeforeRetry + 1);
      finishRead(chosen);
      await vi.waitFor(() => expect(floor(el)?.zones.map((zone) => zone.id)).toEqual(["garden"]));
      expect(retry.query()).toBeNull();
    });

    it("offers Retry instead of showing a table map for a counter-only venue after a failed zone read", async () => {
      const { el } = await mountHandheld(selection(["bar"], "bar"), "phone-portrait", {
        getDeviceZones: vi.fn().mockRejectedValue({ code: "server.internal" }),
        listDefaultZoneOffers: vi
          .fn()
          .mockResolvedValue({ ...zoneOffers("bar"), zones: [zones[0]!] }),
        listZones: vi.fn().mockResolvedValue([floorZones[0]!]),
      });
      await vi.waitFor(() =>
        expect(empty(el)?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
          t("device_zones.read_failed"),
        ),
      );
      expect(empty(el)?.querySelector("[data-first-read-retry]")).not.toBeNull();
      expect(floor(el)).toBeNull();
      expect(alerts(el).map((text) => text?.trim())).toEqual([t("device_zones.read_failed")]);
    });

    it("returns to Floor after a sale when a handheld could not read its zone choice", async () => {
      const { el } = await mountHandheld(selection(["garden"], "garden"), "phone-portrait", {
        getDeviceZones: vi.fn().mockRejectedValue({ code: "server.internal" }),
      });
      expect(await floorZoneIds(el)).toEqual(orderedFloorZones.map((zone) => zone.id));
      shell(el).dispatchEvent(new CustomEvent("new-sale", { bubbles: true, composed: true }));
      await el.updateComplete;
      expect(shell(el).activeScreen).toBe("floor");
      expect(floor(el)).not.toBeNull();
    });

    it("a till's no-zones section keeps the profile sentence, Settings and Retry", async () => {
      const { el } = await mount(noZones);
      expect(empty(el)?.querySelector("p")?.textContent).toBe(
        codeMessage("device_profile.no_service_zone"),
      );
      expect(empty(el)!.querySelector("[data-open-device-settings]")).not.toBeNull();
      expect(empty(el)!.querySelector("[data-reload-empty-zones]")).not.toBeNull();
    });
  });

  describe("Floor after a table", () => {
    const all = ["bar", "room", "garden"];
    const gardenTable = () => {
      const table = tableIn("table-garden", "garden");
      return {
        ...table,
        party: {
          ...table.party,
          unsentDrafts: [
            {
              billId: table.party.openingBillId,
              billNumber: 1,
              ownerId: "person",
              ownerName: "Ana",
              lineCount: 1,
              savedAt: "2026-10-26T12:00:00Z",
            },
          ],
        },
      };
    };
    async function mountTables(
      chosen: DeviceZoneSelection,
      formFactor = "phone-portrait",
      over: Record<string, unknown> = {},
    ) {
      const garden = gardenTable();
      const drafts = draftServer(() => ({
        tabId: garden.party.openingBillId,
        revision: 1,
        groups: [],
      }));
      drafts.bills.add(garden.party.openingBillId);
      const mounted = await mountHandheld(chosen, formFactor, {
        getTablesState: vi.fn().mockResolvedValue([tableIn("table-room", "room"), garden]),
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
        listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
        getPartyBills: floorPartyBills(),
        listDrafts: drafts.listDrafts,
        saveDraft: drafts.saveDraft,
        submitDraft: drafts.submitDraft,
        ...over,
      });
      await vi.waitFor(() => expect(floor(mounted.el)?.tables).toHaveLength(2));
      return { ...mounted, drafts };
    }
    const orderScreen = (el: TillApp) => el.shadowRoot!.querySelector("till-table-order-screen");

    it.each(["till", "phone-portrait"])(
      "keeps the table opened while the sign-in Menu was loading on a %s",
      async (kind) => {
        await pageAt(kind === "till" ? 1280 : 390, 844);
        onTestFinished(resetPage);
        localStorage.removeItem(startKey);
        const offers = deferred<ZoneOffers>();
        const { el, api } = await mountTables(selection(all, "room"), kind, {
          listZoneOffers: vi.fn(async (id: string) =>
            id === "bar" ? offers.promise : zoneOffers(id),
          ),
        });
        expect(api.listZoneOffers).toHaveBeenCalledWith("bar");
        floor(el).dispatchEvent(
          new CustomEvent("open-table", {
            detail: { tableId: "table-garden", seated: true },
            bubbles: true,
            composed: true,
          }),
        );
        if (kind === "till")
          await vi.waitFor(() => expect(orderScreen(el)?.draftStore).toBeTruthy());
        offers.resolve(zoneOffers("bar"));
        await new Promise<void>((done) => requestAnimationFrame(() => done()));
        await vi.waitFor(() => expect(orderScreen(el)?.draftStore).toBeTruthy());
        expect(location.pathname).toContain("/table/table-garden/");
      },
    );

    it.each(["seating", "find-bill"])("a slow sign-in Menu leaves %s open", async (action) => {
      await pageAt(1280, 844);
      onTestFinished(resetPage);
      localStorage.removeItem(startKey);
      const offers = deferred<ZoneOffers>();
      const { el, api } = await mountTables(selection(all, "room"), "till", {
        listZoneOffers: vi.fn(() => offers.promise),
        getTablesState: vi.fn().mockResolvedValue([
          gardenTable(),
          {
            ...tableIn("free", "room"),
            state: "free",
            condition: "free",
            hasOpenTab: false,
            party: null,
          },
        ]),
      });
      expect(api.listZoneOffers).toHaveBeenCalledWith("bar");
      const guests = page.getByText("Seat at free", { exact: true });
      if (action === "seating") {
        await page.getByRole("button", { name: /free/i }).first().click({ timeout: 2000 });
        await expect.element(guests).toBeVisible();
      } else emitOrder(shell(el), "find-bill");
      await el.updateComplete;
      offers.resolve(zoneOffers("bar"));
      await new Promise<void>((done) => requestAnimationFrame(() => done()));
      expect(counter(el)).toBeNull();
      if (action === "seating") await expect.element(guests).toBeVisible();
      else expect(el.shadowRoot!.querySelector("till-find-bill-screen")).not.toBeNull();
    });

    it("returns to the room after opening a job and offers layout only for a selected room", async () => {
      await pageAt(390, 844);
      try {
        const garden = gardenTable();
        const chosen = selection(["room", "garden"], "room");
        const { el, drafts } = await mountTables(chosen, "phone-portrait", {
          listZones: vi
            .fn()
            .mockResolvedValue(
              orderedFloorZones.map((zone) =>
                zone.id === "room" ? { ...zone, hasPlan: true } : zone,
              ),
            ),
          getTablesState: vi.fn().mockResolvedValue([
            garden,
            {
              ...tableIn("free-garden", "garden"),
              state: "free",
              condition: "free",
              hasOpenTab: false,
              party: null,
            },
          ]),
        });
        await showZone(el, "garden");
        await page.getByRole("button", { name: /table-garden.*Not sent/i }).click();
        await vi.waitFor(() => expect(orderScreen(el)?.draftStore).toBeTruthy());
        await addDishToTable(el, drafts);
        await tapFloor(el);
        expect(await activeTab(el)).toBe("garden");
        await showZone(el, "room");
        await allZones(el);
        const gardenRow = page.getByRole("button", { name: /Garden.*Not sent/i });
        await expect.element(gardenRow).toBeVisible();

        await gardenRow.click();
        await page.getByRole("button", { name: /table-garden.*Not sent/i }).click();
        await vi.waitFor(() => expect(orderScreen(el)?.draftStore).toBeTruthy());
        await tapFloor(el);
        expect(await activeTab(el)).toBe("garden");
        await allZones(el);
        await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/garden");
        await openTillMore(shell(el));
        const layout = page.getByRole("button", { name: /^Room layout/ });
        expect(layout.query()).toBeNull();
        await userEvent.keyboard("{Escape}");
        await chooseRoom(el, "room");
        await openTillMore(shell(el));
        await expect.element(layout).toBeVisible();
      } finally {
        await resetPage();
      }
    });

    it("returns to the chosen room after opening a wide Floor job from All zones", async () => {
      await pageAt(390, 844);
      try {
        const { el } = await mountTables(selection(["room", "garden"], "room"));
        await allZones(el);
        expect(floor(el).allZones).toBe(true);
        await pageAt(900, 844);
        expect(floor(el).allZones).toBe(true);
        await page.getByRole("button", { name: /Garden.*Not sent/i }).click();
        await page.getByRole("button", { name: /table-garden.*Not sent/i }).click();
        await vi.waitFor(() => expect(orderScreen(el)?.draftStore).toBeTruthy());
        await tapFloor(el);
        expect(await activeTab(el)).toBe("garden");
        await allZones(el);
        expect(floor(el).allZones).toBe(true);
      } finally {
        await resetPage();
      }
    });

    it("offers All zones with one eligible room and shows the answered empty counts", async () => {
      await pageAt(390, 844);
      try {
        const { el } = await mountHandheld(selection(["room"], "room"));
        await allZones(el);
        await expect.element(page.getByRole("button", { name: /Room.*0 free/ })).toBeVisible();
        expect(floor(el).shadowRoot!.querySelector(".floor-job-tables")).toBeNull();
      } finally {
        await resetPage();
      }
    });

    it("opens the Floor on the zone of the table just left, not the zone viewed before", async () => {
      const { el } = await mountTables(selection(all, "room", false));
      await showZone(el, "room");
      await openFromFloor(el, "table-garden");
      await tapFloor(el);
      expect(await activeTab(el)).toBe("garden");
      expect(location.pathname).toBe("/app/tabs/floor/zone/garden");
    });

    it("beats a saved Opens first once a table has been opened", async () => {
      const { el } = await mountTables(selection(all, "room"));
      expect(await activeTab(el)).toBe("room");
      await openFromFloor(el, "table-garden");
      await tapFloor(el);
      expect(await activeTab(el)).toBe("garden");
    });

    it("opens a finished table's zone", async () => {
      const finishTable = vi.fn().mockResolvedValue({ state: "closed" });
      const { el } = await mountTables(selection(all, "room"), "phone-portrait", { finishTable });
      await openFromFloor(el, "table-garden");
      orderScreen(el)!.dispatchEvent(
        new CustomEvent("finish-table", { detail: {}, bubbles: true, composed: true }),
      );
      await vi.waitFor(() => expect(finishTable).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(floor(el)).not.toBeNull());
      expect(await activeTab(el)).toBe("garden");
    });

    it("forgets the zone at sign-out, for the next person and the same one", async () => {
      const { el } = await mountTables(selection(all, "room"));
      await openFromFloor(el, "table-garden");
      await tapFloor(el);
      expect(await activeTab(el)).toBe("garden");
      await signOut(el);
      await signIn(el, "sam", "Sam");
      expect(await activeTab(el)).toBe("room");
      await signOut(el);
      await signIn(el, "person", "Ana");
      expect(await activeTab(el)).toBe("room");
    });

    async function openFromFloor(el: TillApp, tableId: string) {
      floor(el).dispatchEvent(
        new CustomEvent("open-table", {
          detail: { tableId, seated: true },
          bubbles: true,
          composed: true,
        }),
      );
      await vi.waitFor(() => expect(orderScreen(el)?.draftStore).toBeTruthy());
      await el.updateComplete;
    }
    async function addDishToTable(el: TillApp, drafts: ReturnType<typeof draftServer>) {
      const screen = orderScreen(el)!;
      const store = screen.draftStore!;
      drafts.personId = "person";
      store.addProduct(screen.products[0]!, "1");
      await vi.waitFor(() => expect(store.lines).toHaveLength(1));
      await vi.waitFor(() => expect(drafts.drafts.flatMap((draft) => draft.lines)).toHaveLength(1));
      await screen.updateComplete;
      return { screen, store };
    }
    async function sendFromTable(el: TillApp, drafts: ReturnType<typeof draftServer>) {
      const sent = drafts.submitDraft.mock.calls.length;
      const { screen, store } = await addDishToTable(el, drafts);
      const sendAll = () =>
        screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
          '[data-draft-action="send-all"]',
        )!;
      await vi.waitFor(() => expect(sendAll().disabled).toBe(false));
      sendAll().click();
      await vi.waitFor(() => expect(drafts.submitDraft.mock.calls.length).toBe(sent + 1));
      await vi.waitFor(() => expect(store.lineCount).toBe(0));
      await tapFloor(el);
    }

    it.each(["phone-portrait", "till"])(
      "order-first return leaves table-first Send unchanged on %s",
      async (layout) => {
        cleanUpOrderStart();
        const { el, drafts } = await mountTables(
          selection(["shop", "room", "garden"], "room"),
          layout,
          allergyNone,
        );
        const menu = await openTillMore(shell(el), "phone");
        await userEvent.click(menu.querySelector<HTMLElement>('[data-start="menu"]')!);
        await openFromFloor(el, "table-garden");
        const { screen } = await addDishToTable(el, drafts);
        const sent = trackTableSend(el);
        screen.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!.click();
        await sent();
        expect(drafts.drafts).toHaveLength(0);
        if (layout === "till") await vi.waitFor(() => expect(orderScreen(el)).toBeNull());
        else expect(orderScreen(el)).toBe(screen);
        expect(counter(el)).toBeNull();
      },
    );

    it("a send after signing in again comes back to the zone of the same table", async () => {
      const { el, drafts } = await mountTables(
        selection(all, "room"),
        "phone-portrait",
        allergyNone,
      );
      await openFromFloor(el, "table-garden");
      await sendFromTable(el, drafts);
      expect(await activeTab(el)).toBe("garden");
      await signOut(el);
      await signIn(el, "person", "Ana");
      expect(await activeTab(el)).toBe("room");
      await openFromFloor(el, "table-garden");
      await sendFromTable(el, drafts);
      expect(await activeTab(el)).toBe("garden");
    });

    it("a send after signing in again comes back to the zone of a different table", async () => {
      const { el, drafts } = await mountTables(
        selection(["bar", "room", "garden"], "room"),
        "phone-portrait",
        allergyNone,
      );
      drafts.bills.add("bill-table-room");
      await openFromFloor(el, "table-garden");
      await sendFromTable(el, drafts);
      expect(await activeTab(el)).toBe("garden");
      await signOut(el);
      await signIn(el, "person", "Ana");
      expect(await activeTab(el)).toBe("room");
      await openFromFloor(el, "table-room");
      await sendFromTable(el, drafts);
      expect(await activeTab(el)).toBe("room");
    });

    it("signing in again after a table, with no table opened, opens on the starting zone", async () => {
      const { el, drafts } = await mountTables(
        selection(all, "room"),
        "phone-portrait",
        allergyNone,
      );
      await openFromFloor(el, "table-garden");
      await sendFromTable(el, drafts);
      expect(await activeTab(el)).toBe("garden");
      await signOut(el);
      await signIn(el, "person", "Ana");
      expect(await activeTab(el)).toBe("room");
      await showZone(el, "room");
      expect(await activeTab(el)).toBe("room");
    });

    it.each([false, true])(
      "a zone chosen after the return keeps its zone, on screen and in the address (saved %s)",
      async (saved) => {
        const { el } = await mountTables(selection(all, "room", saved));
        await openFromFloor(el, "table-garden");
        await tapFloor(el);
        expect(await activeTab(el)).toBe("garden");
        await showZone(el, "room");
        await el.updateComplete;
        expect(await activeTab(el)).toBe("room");
        expect(location.pathname).toBe("/app/tabs/floor/zone/room");
      },
    );

    it.each([false, true])(
      "a zone chosen after the return keeps its zone across a language change (saved %s)",
      async (saved) => {
        const { el } = await mountTables(selection(all, "room", saved));
        await openFromFloor(el, "table-garden");
        await tapFloor(el);
        expect(await activeTab(el)).toBe("garden");
        await showZone(el, "room");
        const before = floor(el);
        shell(el).dispatchEvent(
          new CustomEvent("wt-locale-selected", {
            detail: { code: "es-ES" },
            bubbles: true,
            composed: true,
          }),
        );
        await vi.waitFor(() => expect(currentLocale()).toBe("es-ES"));
        await vi.waitFor(() => expect(floor(el)).not.toBe(before));
        await floor(el).updateComplete;
        expect(await activeTab(el)).toBe("room");
        expect(location.pathname).toBe("/app/tabs/floor/zone/room");
      },
    );

    it("Back and Forward between two Floor zones after a table keep each entry's zone", async () => {
      const { el } = await mountTables(selection(all, "room"));
      await openFromFloor(el, "table-garden");
      await tapFloor(el);
      expect(await activeTab(el)).toBe("garden");
      await page.getByRole("button", { name: "Previous: Room" }).click({ timeout: 2000 });
      await vi.waitFor(() => expect(activeTab(el)).resolves.toBe("room"));
      const moved = () =>
        new Promise<void>((done) =>
          window.addEventListener("popstate", () => done(), { once: true }),
        );
      const back = moved();
      history.back();
      await back;
      await vi.waitFor(() => expect(activeTab(el)).resolves.toBe("garden"));
      expect(location.pathname).toBe("/app/tabs/floor/zone/garden");
      const forward = moved();
      history.forward();
      await forward;
      await vi.waitFor(() => expect(activeTab(el)).resolves.toBe("room"));
      expect(location.pathname).toBe("/app/tabs/floor/zone/room");
    });

    it("Back from the table onto the Floor opens the table's zone, and the address names it", async () => {
      const { el } = await mountTables(selection(all, "room"));
      await showZone(el, "room");
      await openFromFloor(el, "table-garden");
      expect(location.pathname).toMatch(/\/pane\/menu$/);
      history.back();
      await expect.poll(() => location.pathname).toContain("/table/table-garden/bill/");
      await expect.poll(() => location.pathname).not.toContain("/pane/menu");
      const back = new Promise<void>((done) =>
        window.addEventListener("popstate", () => done(), { once: true }),
      );
      history.back();
      await back;
      await vi.waitFor(() => expect(orderScreen(el)).toBeNull());
      expect(await activeTab(el)).toBe("garden");
      expect(location.pathname).toBe("/app/tabs/floor/zone/garden");
    });

    it("selecting the current zone again keeps it after returning from a table", async () => {
      const { el } = await mountTables(selection(all, "room"));
      await openFromFloor(el, "table-garden");
      await tapFloor(el);
      await showZone(el, "room");
      const shown = navigationGuardFor(window)!.position.index;
      await showZone(el, "room");
      await el.updateComplete;
      expect(await activeTab(el)).toBe("room");
      await vi.waitFor(() => expect(location.pathname).toBe("/app/tabs/floor/zone/room"));
      await expect.poll(() => navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
      expect(navigationGuardFor(window)!.position.index).toBe(shown);
      expect(await activeTab(el)).toBe("room");
    });

    it("opens on the table's zone when the zone choice could not be read", async () => {
      const { el } = await mountTables(selection(all, "room"), "phone-portrait", {
        getDeviceZones: vi.fn().mockRejectedValue({ code: "server.internal" }),
      });
      await showZone(el, "room");
      await openFromFloor(el, "table-garden");
      await tapFloor(el);
      expect(await activeTab(el)).toBe("garden");
    });

    it("opens as before after a table with no zone", async () => {
      const { el, api } = await mountTables(selection(all, "room"));
      api.getTablesState.mockResolvedValue([
        { ...tableIn("table-room", "room"), zoneId: null },
        gardenTable(),
      ]);
      await openFromFloor(el, "table-garden");
      await tapFloor(el);
      expect(await activeTab(el)).toBe("garden");
      await vi.waitFor(() => expect(floor(el).tables[0]!.zoneId).toBeNull());
      floor(el).dispatchEvent(
        new CustomEvent("open-table", {
          detail: { tableId: "table-room", seated: true },
          bubbles: true,
          composed: true,
        }),
      );
      await vi.waitFor(() => expect(orderScreen(el)).not.toBeNull());
      await el.updateComplete;
      await tapFloor(el);
      expect(await activeTab(el)).toBe("room");
    });

    it("forgets the zone when the till switches server", async () => {
      const data = new Map<string, string>();
      const router = new ServerRouter({
        origin: "https://box.deli.test",
        fetchImpl: vi.fn(async () => {
          throw new TypeError("Failed to fetch");
        }) as unknown as typeof fetch,
        storage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) },
      });
      const { el } = await mountTables(selection(all, "room"));
      el.router = router;
      await el.updateComplete;
      await openFromFloor(el, "table-garden");
      await tapFloor(el);
      expect(await activeTab(el)).toBe("garden");
      router.dispatchEvent(
        new CustomEvent("server-changed", {
          detail: { from: "https://box.deli.test", to: "https://cloud.deli.test" },
        }),
      );
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
      );
      cleanUpOrderStart();
      localStorage.setItem(
        "waitron.orderStart." + JSON.stringify([router.current, "device"]),
        JSON.stringify({ start: "floor" }),
      );
      await signIn(el, "person", "Ana");
      expect(await activeTab(el)).toBe("room");
    });

    it("a till's Floor does not move when a table opens over it", async () => {
      await pageAt(1280, 844);
      try {
        const { el } = await mountTables(selection(all, "room"), "till");
        const select = (screen: string) =>
          shell(el).dispatchEvent(
            new CustomEvent("screen-select", { detail: { screen }, bubbles: true, composed: true }),
          );
        select("floor");
        expect(await activeTab(el)).toBe("room");
        const roomCard = () => floor(el).shadowRoot!.querySelector('[data-table="table-room"]');
        await vi.waitFor(() => expect(floor(el).wideFloor).toBe(true));
        await vi.waitFor(() => expect(roomCard()).not.toBeNull());
        const before = roomCard();
        floor(el).dispatchEvent(
          new CustomEvent("open-table", {
            detail: { tableId: "table-garden", seated: true },
            bubbles: true,
            composed: true,
          }),
        );
        await vi.waitFor(() => expect(orderScreen(el)?.draftStore).toBeTruthy());
        await el.updateComplete;
        expect(floor(el).isConnected).toBe(true);
        expect(roomCard()).toBe(before);

        orderScreen(el)!.dispatchEvent(
          new CustomEvent("back-to-floor", { bubbles: true, composed: true }),
        );
        await vi.waitFor(() => expect(orderScreen(el)).toBeNull());
        expect(await activeTab(el)).toBe("room");
        select("counter");
        await vi.waitFor(() => expect(floor(el)).toBeNull());
        select("floor");
        expect(await activeTab(el)).toBe("room");
        expect(location.pathname).not.toContain("garden");
      } finally {
        await resetPage();
      }
    });
  });

  describe("live", () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
    afterEach(() => vi.useRealTimers());
    async function tick(el: TillApp) {
      vi.advanceTimersByTime(15_000);
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        await el.updateComplete;
      }
    }
    const notice = (el: TillApp) =>
      [...el.shadowRoot!.querySelectorAll('.first-read-notice [role="alert"]')]
        .map((node) => node.textContent?.trim() ?? "")
        .filter((text) => text !== "");

    it("keeps Retry when a phone on All zones loses its last room", async () => {
      const { el, api } = await mountHandheld(selection(["room", "garden"], "room"));
      floor(el)!.setAllZones!(true);
      api.getDeviceZones.mockResolvedValue({ ...selection([], null), zones: [], snapshot: "none" });
      await tick(el);
      expect(el.shadowRoot!.querySelector("[data-reload-empty-zones]")).not.toBeNull();
    });

    it("reopens a counter-only handheld when the next background zone read answers", async () => {
      const chosen = { ...selection(["bar"], "bar"), zones: [zones[0]!] };
      const { el } = await mountHandheld(chosen, "phone-portrait", {
        getDeviceZones: vi
          .fn()
          .mockResolvedValue(chosen)
          .mockRejectedValueOnce({ code: "server.internal" }),
        listDefaultZoneOffers: vi
          .fn()
          .mockResolvedValue({ ...zoneOffers("bar"), zones: chosen.zones }),
        listZones: vi.fn().mockResolvedValue([floorZones[0]!]),
      });
      await vi.waitFor(() =>
        expect(
          el
            .shadowRoot!.querySelector('[data-device-zones-empty] [role="alert"]')
            ?.textContent?.trim(),
        ).toBe(t("device_zones.read_failed")),
      );
      expect(
        el.shadowRoot!.querySelector("[data-device-zones-empty] [data-first-read-retry]"),
      ).not.toBeNull();
      await tick(el);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-device-zones-empty]")).toBeNull(),
      );
      await allZones(el);
      await page.getByRole("button", { name: "Bar", exact: true }).click();
      await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("bar"));
      expect(notice(el)).not.toContain(t("device_zones.read_failed"));
    });

    it("a failed zones read at sign-in keeps the handheld's other setup", async () => {
      const { el, api } = await mountHandheld(
        selection(["garden"], "garden"),
        "phone-portrait",
        {
          ...transferApi,
          getDeviceZones: vi
            .fn()
            .mockRejectedValueOnce({ code: "server.internal" })
            .mockResolvedValue(selection(["garden"], "garden")),
          listDefaultZoneOffers: vi.fn().mockResolvedValue(routeOffers()),
        },
        ["payment.take"],
      );
      expect(api.listDefaultZoneOffers).toHaveBeenCalled();
      expect(await floorZoneIds(el)).toEqual(orderedFloorZones.map((zone) => zone.id));
      expect(notice(el)).toContain("The zones could not be loaded.");
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-department-transfers")).not.toBeNull(),
      );
      expect(acceptZones(el)).toEqual(["bar", "shop"]);
      expect(
        [...el.shadowRoot!.querySelectorAll('[role="alert"]')].map((node) =>
          node.textContent?.trim(),
        ),
      ).toEqual([t("device_zones.read_failed")]);
      await tick(el);
      await vi.waitFor(() => expect(floor(el).zones.map((zone) => zone.id)).toEqual(["garden"]));
      expect(notice(el)).not.toContain("The zones could not be loaded.");
      expect(acceptZones(el)).toEqual(["bar", "shop", "room", "garden"]);
    });

    const waiting = (el: TillApp) =>
      el.shadowRoot!.querySelector("[data-device-zones-pending]")?.textContent?.trim();
    const savedLines = (drafts: ReturnType<typeof draftServer>) =>
      drafts.drafts.flatMap((draft) => draft.lines);
    async function narrowToGarden(el: TillApp) {
      const api = el.api as unknown as { getDeviceZones: ReturnType<typeof vi.fn> };
      api.getDeviceZones.mockResolvedValue({
        ...selection(["garden"], "garden"),
        snapshot: "narrow",
      });
      await tick(el);
    }
    async function backToFloor(el: TillApp, shown = ["garden"]) {
      await tapFloor(el);
      await vi.waitFor(() => expect(floor(el)?.zones.map((zone) => zone.id)).toEqual(shown));
    }
    async function openRoomTable(
      formFactor = "phone-portrait",
      seeded: boolean | "unavailable" = false,
    ) {
      const opened = await openTable(
        "room",
        {
          getDeviceZones: vi.fn().mockResolvedValue(selection(["room", "garden"], "room")),
          previewPartyAllergy: vi.fn(async (partyId: string) => ({
            partyId,
            snapshot: {
              answer: "none",
              guests: [],
              ticks: [],
              changedAt: null,
              changedBy: null,
              revision: 1,
            },
            dishes: [],
          })),
        },
        seeded,
        formFactor,
      );
      opened.drafts.personId = "person";
      const store = opened.screen.draftStore!;
      if (seeded === false) store.addProduct(opened.screen.products[0]!, "1");
      await vi.waitFor(() => expect(store.lines).toHaveLength(1));
      await vi.waitFor(() => expect(savedLines(opened.drafts)).toHaveLength(1));
      return opened;
    }
    it("the arrow opens All zones when the table's room leaves the device profile", async () => {
      const { el, screen, drafts } = await openRoomTable();
      await takeRoomOffProfile(el);
      await showView(screen, "order");
      await page.getByRole("button", { name: "Back to All zones" }).click({ timeout: 2000 });
      await expect
        .poll(() => floor(el)?.shadowRoot?.querySelector("[data-floor-overview]"))
        .toBeTruthy();
      expect(savedLines(drafts)).toHaveLength(1);
    });

    const tableWaiting = "This zone can't be hidden while this table has unsent dishes.";

    it.each(["phone-portrait", "till"])(
      "the table holding back a waiting narrowing can send its dishes, and sending applies it with no poll, and a till returns to the Floor (%s)",
      async (formFactor) => {
        const { el, screen, drafts } = await openRoomTable(formFactor);
        await narrowToGarden(el);
        expect(waiting(el)).toBe(tableWaiting);
        expect(savedLines(drafts)).toHaveLength(1);
        await screen.updateComplete;
        const sendAll = screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
          '[data-draft-action="send-all"]',
        )!;
        expect(sendAll.disabled).toBe(false);
        sendAll.click();
        await vi.waitFor(() => expect(drafts.submitDraft).toHaveBeenCalledOnce());
        await vi.waitFor(() => expect(waiting(el)).toBeUndefined());
        await el.updateComplete;
        if (formFactor === "till")
          expect(el.shadowRoot!.querySelector("till-table-order-screen")).toBeNull();
        else await backToFloor(el);
        await vi.waitFor(() => expect(floor(el)?.zones.map((zone) => zone.id)).toEqual(["garden"]));
      },
    );

    it.each(["phone-portrait", "till"])(
      "the table holding back a waiting narrowing refuses a new dish while Send stays enabled (%s)",
      async (formFactor) => {
        const { el, screen } = await openRoomTable(formFactor);
        await narrowToGarden(el);
        await screen.updateComplete;
        expect(screen.orderingAllowed).toBe(false);
        expect(
          screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
            '[data-draft-action="send-all"]',
          )!.disabled,
        ).toBe(false);
        const store = screen.draftStore!;
        store.addProduct(screen.products[0]!, "1");
        expect(store.lines.map((line) => line.quantity)).toEqual(["1"]);
      },
    );

    it.each(["phone-portrait", "till"])(
      "the table holding back a waiting narrowing can remove its dishes, and removing applies it with no poll (%s)",
      async (formFactor) => {
        const { el, screen, drafts } = await openRoomTable(formFactor, "unavailable");
        await narrowToGarden(el);
        expect(waiting(el)).toBe(tableWaiting);
        expect(savedLines(drafts)).toHaveLength(1);
        await screen.updateComplete;
        const remove = screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
          "[data-flag-remove]",
        )!;
        expect(remove.disabled).toBe(false);
        remove.click();
        await vi.waitFor(() => expect(screen.draftStore!.lines).toHaveLength(0));
        await vi.waitFor(() => expect(waiting(el)).toBeUndefined());
        await screen.updateComplete;
        expect(screen.isConnected).toBe(true);
        expect(screen.orderingAllowed).toBe(false);
        await backToFloor(el);
      },
    );

    async function takeRoomOffProfile(el: TillApp) {
      const api = el.api as unknown as { getDeviceZones: ReturnType<typeof vi.fn> };
      api.getDeviceZones.mockResolvedValue({
        ...selection(["garden"], "garden"),
        zones: zones.filter((zone) => zone.id !== "room"),
        snapshot: "off-profile",
      });
      await tick(el);
    }
    const tableZoneRemoved = "This device can no longer serve this table's zone.";

    it.each(["phone-portrait", "till"])(
      "the table whose zone left the profile cannot send its dishes, and leaving it applies the waiting narrowing (%s)",
      async (formFactor) => {
        const { el, screen, drafts } = await openRoomTable(formFactor);
        await takeRoomOffProfile(el);
        expect(waiting(el)).toBe(tableZoneRemoved);
        await screen.updateComplete;
        expect(screen.orderingAllowed).toBe(false);
        const sendAll = screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
          '[data-draft-action="send-all"]',
        )!;
        expect(sendAll.disabled).toBe(true);
        sendAll.click();
        await el.updateComplete;
        expect(drafts.submitDraft).not.toHaveBeenCalled();
        expect(savedLines(drafts)).toHaveLength(1);
        await backToFloor(el);
        expect(waiting(el)).toBeUndefined();
        expect(savedLines(drafts)).toHaveLength(1);
      },
    );

    it.each(["phone-portrait", "till"])(
      "the table whose zone left the profile cannot remove its dishes (%s)",
      async (formFactor) => {
        const { el, screen, drafts } = await openRoomTable(formFactor, "unavailable");
        await takeRoomOffProfile(el);
        expect(waiting(el)).toBe(tableZoneRemoved);
        await screen.updateComplete;
        const remove = screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
          "[data-flag-remove]",
        )!;
        expect(remove.disabled).toBe(true);
        remove.click();
        await el.updateComplete;
        expect(screen.draftStore!.lines).toHaveLength(1);
        expect(savedLines(drafts)).toHaveLength(1);
      },
    );

    it.each(["phone-portrait", "till"])(
      "a send refused with service_zone.not_allowed keeps its unsent dishes (%s)",
      async (formFactor) => {
        const { el, screen, drafts } = await openRoomTable(formFactor);
        drafts.submitDraft.mockRejectedValueOnce({ code: "service_zone.not_allowed", status: 403 });
        await screen.updateComplete;
        screen.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!.click();
        await vi.waitFor(() => expect(drafts.submitDraft).toHaveBeenCalledOnce());
        for (let i = 0; i < 5; i++) {
          await new Promise((resolve) => setTimeout(resolve, 0));
          await el.updateComplete;
        }
        expect(screen.draftStore!.lines.map((line) => line.quantity)).toEqual(["1"]);
        expect(savedLines(drafts)).toHaveLength(1);
        expect(el.shadowRoot!.querySelector("till-table-order-screen")).toBe(screen);
      },
    );

    it.each(["phone-portrait", "till"])(
      "the zones dialog at a table whose zone left the profile refuses a save in those words (%s)",
      async (formFactor) => {
        const { el } = await openRoomTable(formFactor);
        await takeRoomOffProfile(el);
        const api = el.api as unknown as { setDeviceZones: ReturnType<typeof vi.fn> };
        const dialog = await openZones(el);
        dialog.dispatchEvent(
          new CustomEvent("save-device-zones", {
            detail: {
              profileId: "profile",
              selectedZoneIds: ["garden"],
              startingZoneId: "garden",
            },
            bubbles: true,
            composed: true,
          }),
        );
        await vi.waitFor(() =>
          expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(tableZoneRemoved),
        );
        expect(api.setDeviceZones).not.toHaveBeenCalled();
      },
    );

    async function openHiddenRoomTable(formFactor: string) {
      const opened = await openTable(
        "room",
        { getDeviceZones: vi.fn().mockResolvedValue(selection(["garden"], "garden")) },
        true,
        formFactor,
      );
      await vi.waitFor(() => expect(opened.screen.draftStore!.lines).toHaveLength(1));
      return opened;
    }

    it.each(["phone-portrait", "till"])(
      "a table in an already hidden zone does not hold back a widened choice that still hides it (%s)",
      async (formFactor) => {
        const { el } = await openHiddenRoomTable(formFactor);
        const api = el.api as unknown as { getDeviceZones: ReturnType<typeof vi.fn> };
        api.getDeviceZones.mockResolvedValue({
          ...selection(["garden", "bar"], "garden"),
          snapshot: "widen",
        });
        await tick(el);
        expect(waiting(el)).toBeUndefined();
        await backToFloor(el);
        if (formFactor === "phone-portrait")
          expect(
            (await allZones(el)).querySelector('[data-floor-overview-counter="bar"]'),
          ).not.toBeNull();
      },
    );

    it.each(["phone-portrait", "till"])(
      "the zones dialog saves a widened choice at a table in an already hidden zone (%s)",
      async (formFactor) => {
        const { el } = await openHiddenRoomTable(formFactor);
        const api = el.api as unknown as { setDeviceZones: ReturnType<typeof vi.fn> };
        const dialog = await openZones(el);
        dialog.dispatchEvent(
          new CustomEvent("save-device-zones", {
            detail: {
              profileId: "profile",
              selectedZoneIds: ["garden", "bar"],
              startingZoneId: "garden",
            },
            bubbles: true,
            composed: true,
          }),
        );
        await vi.waitFor(() => expect(api.setDeviceZones).toHaveBeenCalledOnce());
        expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error ?? "").toBe("");
      },
    );

    it("a hidden zone's table that holds nothing back stays blocked while the counter basket holds the narrowing", async () => {
      const table = tableIn("table-room", "room");
      const drafts = draftServer(() => ({
        tabId: table.party.openingBillId,
        revision: 1,
        groups: [],
      }));
      drafts.bills.add(table.party.openingBillId);
      const { el } = await mount(selection(["bar", "room", "garden"], "bar"), {
        parkOrder: vi.fn().mockResolvedValue({ orderNumber: 51 }),
        listZones: vi.fn().mockResolvedValue(orderedFloorZones),
        getTablesState: vi.fn().mockResolvedValue([table]),
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
        listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
        getPartyBills: floorPartyBills(),
        listDrafts: drafts.listDrafts,
        saveDraft: drafts.saveDraft,
        submitDraft: drafts.submitDraft,
      });
      const { store, products } = counter(el)!;
      store.addProduct(products[0]!, "1");

      shell(el).dispatchEvent(new CustomEvent("select-floor-zone", { detail: "room" }));
      await vi.waitFor(() => expect(floor(el)?.tables.map((row) => row.id)).toEqual([table.id]));
      store.addProduct(products[0]!, "1");
      floor(el).dispatchEvent(
        new CustomEvent("open-table", {
          detail: { tableId: table.id, seated: true },
          bubbles: true,
          composed: true,
        }),
      );
      const screen = () => el.shadowRoot!.querySelector("till-table-order-screen")!;
      await vi.waitFor(() => expect(screen()?.draftStore).toBeTruthy());
      expect(screen().orderingAllowed).toBe(true);
      await narrowToGarden(el);
      expect(waiting(el)).toBe("This zone can't be hidden while this order is in progress.");
      await screen().updateComplete;
      expect(screen().orderingAllowed).toBe(false);
    });

    it("the zones dialog refuses to hide the open table's zone in a table's words", async () => {
      const { el } = await openRoomTable();
      const api = el.api as unknown as { setDeviceZones: ReturnType<typeof vi.fn> };
      const dialog = await openZones(el);
      dialog.dispatchEvent(
        new CustomEvent("save-device-zones", {
          detail: {
            profileId: "profile",
            selectedZoneIds: ["garden"],
            startingZoneId: "garden",
          },
          bubbles: true,
          composed: true,
        }),
      );
      await vi.waitFor(() =>
        expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
          "This zone can't be hidden while there are unsent dishes.",
        ),
      );
      expect(api.setDeviceZones).not.toHaveBeenCalled();
    });
  });

  const transferApi = {
    listIncomingDepartmentTransfers: vi.fn(async () => ({
      receiving: true,
      count: 0,
      requests: [],
    })),
    listDepartmentSentTransfers: vi.fn(async () => ({ requests: [] })),
    readLiveEvents: vi.fn(
      (_types: readonly string[], _onEvent: unknown, { signal }: { signal: AbortSignal }) =>
        new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        ),
    ),
  };
  const routeOffers = () => {
    const offers = zoneOffers("bar");
    return { ...offers, zones: offers.zones!.filter((zone) => zone.serviceMode !== "table_tab") };
  };
  const acceptZones = (el: TillApp) =>
    el.shadowRoot!.querySelector("till-department-transfers")!.serviceZones.map((zone) => zone.id);

  it("does not redraw continuously when the till clock is a month behind", async () => {
    const future = {
      ...pendingTransfer,
      createdAt: new Date(Date.now() + 30 * 86400000).toISOString(),
    };
    const timeout = vi.spyOn(window, "setTimeout");
    try {
      const sent = vi.fn(async () => ({ requests: [future] }));
      await mountHandheld(
        selection(["garden"], "garden"),
        "phone-portrait",
        { ...transferApi, listDepartmentSentTransfers: sent },
        ["payment.take"],
      );
      await vi.waitFor(() => expect(sent).toHaveBeenCalled());
      expect(Math.max(...timeout.mock.calls.map(([, delay]) => delay ?? 0))).toBeLessThanOrEqual(
        0x7fffffff,
      );
    } finally {
      timeout.mockRestore();
    }
  });

  it.each(["accepted", "withdrawn"] as const)(
    "opens Earlier from a decline and an older %s request",
    async (status) => {
      await pageAt(390, 844);
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      try {
        const stream = liveReadFixture();
        const request = {
          ...pendingTransfer,
          id: "sent-1",
          summary: {
            orderNumber: 11,
            tabLabel: "Marta",
            sourceDepartmentName: "Bar",
            destinationDepartmentName: "Restaurant",
          },
        };
        const older = {
          ...request,
          id: "sent-2",
          tabId: "second",
          summary: { ...request.summary, orderNumber: 12, tabLabel: "Nora", tableLabel: "Table 3" },
        };
        const sent = vi.fn(async () => ({ requests: [request, older] }));
        const { el } = await mountHandheld(
          selection(["garden"], "garden"),
          "phone-portrait",
          { ...transferApi, listDepartmentSentTransfers: sent, readLiveEvents: stream.read },
          ["payment.take"],
        );
        await vi.waitFor(() => expect(sent).toHaveBeenCalled());
        asPage(el.parentElement!, el);
        holdPressClock();
        sent.mockResolvedValue({
          requests: [
            { ...older, status, resolvedAt: "2026-12-30T09:00:00Z" },
            {
              ...request,
              status: "declined",
              reason: "Closing",
              resolvedAt: "2026-12-30T09:01:00Z",
            },
          ],
        });
        stream.event("change", JSON.stringify([{ type: "department_transfer_requests" }]));
        await vi.advanceTimersByTimeAsync(8001);
        const toast = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
          "[data-transfer-confirmation]",
        )!;
        expect(toast.open).toBe(true);
        expect(toast.message.replaceAll("\u00a0", " ")).toBe(
          "Restaurant declined No. 11 · Marta: Closing",
        );
        const more = toast.querySelector<HTMLElement>('[slot="action"]')!;
        expect(more.textContent?.trim()).toBe(
          status === "accepted" ? "1 more answer" : "1 more transfer",
        );
        const panel = el.shadowRoot!.querySelector("till-department-transfers")!;
        expect(panel.shadowRoot!.querySelector(".notices")).toBeNull();
        pastEarlyPress(400);
        more.click();
        await vi.waitFor(() =>
          expect(panel.shadowRoot!.querySelector("wt-disclosure")?.open).toBe(true),
        );
        expect(panel.shadowRoot!.querySelectorAll("[data-sent]")).toHaveLength(2);
        expect(el.shadowRoot!.querySelector("[data-transfer-confirmation][open]")).toBeNull();
      } finally {
        vi.useRealTimers();
        await resetPage();
      }
    },
  );

  it.each(["here", "elsewhere", "after retry", "from More"])(
    "counts a sent request after three minutes without another read and removes it on withdrawal %s",
    checkWithdrawal,
  );
  async function checkWithdrawal(where: string) {
    await pageAt(where === "here" ? 1280 : 390, 844);
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      const stream = liveReadFixture();
      const request = {
        ...pendingTransfer,
        id: "sent-1",
        createdAt: new Date(Date.now() - 175_000).toISOString(),
        summary: {
          orderNumber: 11,
          tabLabel: "Marta",
          sourceDepartmentName: "Bar",
          destinationDepartmentName: "Restaurant",
        },
      };
      const withdraw = vi.fn(async () => ({ ...request, status: "withdrawn" }));
      const older = {
        ...request,
        id: "sent-2",
        tabId: "another",
        createdAt: new Date().toISOString(),
        summary: { ...request.summary, orderNumber: 12, tabLabel: "Nora" },
      };
      const requests =
        where === "elsewhere" || where === "from More" ? [older, request] : [request];
      const sent = vi.fn(async () => ({ requests }));
      const { el } = await mountHandheld(
        selection(["garden"], "garden"),
        "phone-portrait",
        {
          ...transferApi,
          listIncomingDepartmentTransfers: vi.fn(async () => ({
            receiving: true,
            count: 1,
            requests: [pendingTransfer],
          })),
          listDepartmentSentTransfers: sent,
          withdrawDepartmentTransfer: withdraw,
          readLiveEvents: stream.read,
        },
        ["payment.take"],
      );
      await vi.waitFor(() => expect(shell(el).transferCount).toBe(1));
      asPage(el.parentElement!, el);
      const reminder = () => floor(el)!.shadowRoot!.querySelector("[data-transfer-job=sent-1]");
      const reads = sent.mock.calls.length;
      await vi.advanceTimersByTimeAsync(Date.parse(request.createdAt) + 179_999 - Date.now());
      expect(shell(el).transferCount).toBe(1);
      expect(reminder()).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      expect(sent).toHaveBeenCalledTimes(reads);
      expect(shell(el).transferCount).toBe(2);
      expect(reminder()?.textContent).toContain("Restaurant has not answered");
      expect(reminder()?.textContent).toContain("Marta");
      holdPressClock();
      reminder()!.querySelector("button")!.click();
      const panel = el.shadowRoot!.querySelector("till-department-transfers")!;
      await vi.waitFor(() => expect(panel.open).toBe(true));
      await panel.updateComplete;
      const sheet = panel.shadowRoot!.querySelector("wt-step-sheet");
      expect(sheet?.querySelector("h2")?.textContent).toBe("Restaurant has not answered");
      expect(sheet?.querySelector("small")?.textContent?.replaceAll("\u00a0", " ")).toBe(
        "No. 11 · Marta · sent 3 min ago",
      );
      const action = sheet!.querySelector("wt-menu-row")!.shadowRoot!.querySelector("button")!;
      pastEarlyPress(399);
      action.click();
      expect(withdraw).not.toHaveBeenCalled();
      const confirmation = () =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
          "wt-toast[data-transfer-confirmation]",
        );
      if (where === "after retry") {
        withdraw.mockRejectedValueOnce(new TypeError("offline")).mockRejectedValueOnce({
          code: "department_transfer.not_pending",
          requestId: request.id,
          outcome: "withdrawn",
        });
        pastEarlyPress(1);
        action.click();
        await vi.waitFor(() => expect(sheet?.textContent).toContain("The box did not answer."));
        expect(sent.mock.calls.length).toBeGreaterThan(reads);
        sent.mockRejectedValueOnce(new TypeError("offline"));
        action.click();
        await vi.waitFor(() => expect(withdraw).toHaveBeenCalledTimes(2));
        await vi.waitFor(() => expect(panel.open).toBe(false));
        expect(confirmation()?.open).toBe(true);
        expect(reminder()).toBeNull();
      }
      if (where === "here") {
        sent.mockRejectedValueOnce(new TypeError("offline"));
        pastEarlyPress(1);
        action.click();
        expect(withdraw).toHaveBeenCalledExactlyOnceWith("sent-1", {
          signal: expect.any(AbortSignal),
        });
        await vi.waitFor(() => expect(panel.open).toBe(false));
        expect(confirmation()?.open).toBe(true);
        expect(reminder()).toBeNull();
      }
      sent.mockResolvedValue({
        requests: requests.map((row, index) => ({
          ...row,
          status: "withdrawn",
          resolvedAt: new Date(Date.now() - 1000 + index).toISOString(),
        })),
      });
      stream.event("change", JSON.stringify([{ type: "department_transfer_requests" }]));
      await vi.advanceTimersByTimeAsync(0);
      expect(shell(el).transferCount).toBe(1);
      expect(panel.open).toBe(false);
      expect(reminder()).toBeNull();
      expect(confirmation()?.open).toBe(true);
      expect(confirmation()?.message.replaceAll("\u00a0", " ")).toBe(
        "Request withdrawn: No. 11 · Marta",
      );
      const controls = shell(el).shadowRoot!.querySelector(".floor-controls")!;
      await confirmation()!.updateComplete;
      expect(
        controls.getBoundingClientRect().top - confirmation()!.getBoundingClientRect().bottom,
      ).toBeGreaterThanOrEqual(8);
      if (where === "elsewhere") {
        const bottom = () => confirmation()!.getBoundingClientRect().bottom;
        const resting = bottom();
        Object.assign(el, { errorKey: "held.stale" });
        await el.updateComplete;
        await floor(el).updateComplete;
        const box = floor(el).shadowRoot!.querySelector("[data-floor-refusal]")!;
        expect(box).toBeVisible();
        await rowSettled(confirmation()!);
        expect(box.getBoundingClientRect().top - bottom()).toBeCloseTo(8, 0);
        Object.assign(el, { errorKey: undefined });
        await el.updateComplete;
        await floor(el).updateComplete;
        expect(bottom()).toBe(resting);
      }
      if (where === "from More") {
        const more = confirmation()!.querySelector<HTMLElement>('wt-button[slot="action"]');
        expect(more?.textContent?.trim()).toBe("1 more transfer");
        pastEarlyPress(399);
        more!.click();
        await panel.updateComplete;
        expect(panel.open).toBe(false);
        pastEarlyPress(1);
        const before = more!.getBoundingClientRect().top;
        await pageAt(390, 720);
        await new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        );
        expect(more!.getBoundingClientRect().top).toBeLessThan(before);
        pastEarlyPress(399);
        more!.click();
        await el.updateComplete;
        expect(panel.open).toBe(false);
        pastEarlyPress(1);
        more!.click();
        await vi.waitFor(() => expect(panel.open).toBe(true));
        expect(panel.shadowRoot!.querySelectorAll("[data-sent]")).toHaveLength(2);
        expect(confirmation()?.open).toBe(false);
        expect(shell(el).transferCount).toBe(1);
        return;
      }
      await vi.advanceTimersByTimeAsync(8000);
      if (where === "elsewhere") {
        expect(confirmation()?.message.replaceAll("\u00a0", " ")).toBe(
          "Request withdrawn: No. 12 · Nora",
        );
        await vi.advanceTimersByTimeAsync(7999);
        expect(confirmation()?.open).toBe(true);
        await vi.advanceTimersByTimeAsync(1);
      }
      expect(confirmation()?.open).toBe(false);
      expect(panel.shadowRoot!.querySelector("[data-notification=sent-1]")).toBeNull();
    } finally {
      vi.useRealTimers();
      await resetPage();
    }
  }

  it.each(["garden", "bar"])("shows a request only once on the jobs list in %s", async (room) => {
    await pageAt(390, 844);
    try {
      const { el } = await mountHandheld(
        selection([room], room),
        "phone-portrait",
        {
          ...transferApi,
          listIncomingDepartmentTransfers: vi.fn(async () => ({
            receiving: true,
            count: 1,
            requests: [
              {
                ...pendingTransfer,
                summary: {
                  orderNumber: 11,
                  tabLabel: "Marta",
                  sourceDepartmentName: "Bar",
                  destinationDepartmentName: "Restaurant",
                },
              },
            ],
          })),
        },
        ["payment.take"],
      );
      const notice = () =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
          "[data-transfer-confirmation][open]",
        );
      await vi.waitFor(() => {
        const list = floor(el) ?? counter(el)?.shadowRoot?.querySelector("till-counter-floor");
        expect(list?.shadowRoot?.querySelector("[data-transfer-job=incoming-deli]")).toBeVisible();
      });
      expect(notice()).toBeNull();
      if (room === "bar") {
        await page.getByRole("button", { name: "New order", exact: true }).click();
        await vi.waitFor(() => expect(notice()).toBeVisible());
        expect(notice()!.message.replaceAll("\u00a0", " ")).toBe(
          "Move request from Bar: No. 11 · Marta",
        );
        const open = notice()!.querySelector<HTMLElement>('[slot="action"]')!;
        expect(open.textContent?.trim()).toBe("Open");
        pastEarlyPress(400);
        open.click();
        await vi.waitFor(() =>
          expect(el.shadowRoot!.querySelector("till-department-transfers")?.entry?.requestId).toBe(
            "incoming-deli",
          ),
        );
      }
    } finally {
      await resetPage();
    }
  });

  const transferStates = [
    "empty",
    "outgoing",
    "unread",
    "failed refresh",
    "saved bill",
    "answered",
    "history",
  ] as const;
  it.each(transferStates)(
    "keeps Department transfers available on the till even with no waiting requests (%s)",
    async (state) => {
      await pageAt(390, 844);
      try {
        const request = {
          id: "sent-1",
          tabId: "tab-1",
          sourceDepartmentId: "department",
          destinationDepartmentId: "deli",
          senderId: "ana",
          resolvedBy: null,
          destinationZoneId: null,
          status: "pending" as const,
          reason: null,
          createdAt: "2026-10-07T09:00:00.000Z",
          resolvedAt: null,
          revision: 0,
        };
        const incoming = vi.fn(async () => {
          if (state === "unread") throw new Error("Server down");
          if (state === "history")
            return {
              receiving: true,
              count: 0,
              requests: [],
              receivedHistory: [
                {
                  ...request,
                  status: "declined" as const,
                  reason: "Too late",
                  resolvedAt: "2026-10-07T09:10:00.000Z",
                },
              ],
            };
          return { receiving: false, count: 0, requests: [] };
        });
        const sent = vi.fn(async () => ({
          requests:
            state === "outgoing"
              ? [request]
              : state === "answered"
                ? [{ ...request, status: "declined" as const, reason: "Closing" }]
                : [],
        }));
        const stream = liveReadFixture();
        if (state === "answered") sent.mockResolvedValueOnce({ requests: [] });
        const room = state === "saved bill" ? "bar" : "garden";
        const { el } = await mountHandheld(
          selection([room], room),
          state === "failed refresh" ? "pos" : "phone-portrait",
          {
            ...transferApi,
            listIncomingDepartmentTransfers: incoming,
            listDepartmentSentTransfers: sent,
            readLiveEvents: stream.read,
          },
          ["payment.take"],
        );
        if (state === "answered") {
          await vi.waitFor(() => expect(sent).toHaveBeenCalled());
          stream.event("change", JSON.stringify([{ type: "department_transfer_requests" }]));
        }
        if (state === "failed refresh") {
          await expect.poll(() => incoming.mock.calls.length).toBe(1);
          incoming.mockRejectedValue(new Error("Server down"));
          await vi.waitFor(() => expect(stream.reads).not.toHaveLength(0));
          stream.event("ready");
          stream.event("change", JSON.stringify([{ type: "department_transfer_requests" }]));
          await expect.poll(() => incoming.mock.calls.length).toBeGreaterThan(1);
        }
        if (state === "saved bill") {
          await page.getByRole("button", { name: "New order", exact: true }).click();
          const screen = counter(el)!;
          screen.store.loadFrom(
            "saved",
            [{ product: screen.products[0]!, quantity: "1" }],
            "Lunch",
            1,
          );
          el.requestUpdate();
          await vi.waitFor(() => expect(sent).toHaveBeenCalled());
          await el.updateComplete;
          const actions = counterTicketMenu(screen);
          await userEvent.click(actions.shadowRoot!.querySelector('button[part="trigger"]')!);
          const transfer = actions.querySelector<HTMLButtonElement>('[data-action="transfers"]')!;
          expect(transfer).toBeVisible();
          await userEvent.click(transfer);
          await expect
            .poll(() => el.shadowRoot!.querySelector("till-department-transfers")?.open)
            .toBe(true);
          return;
        }
        const menu = await vi.waitFor(() => {
          const menu = shell(el).shadowRoot!.querySelector(
            "[data-floor-bar] [data-test=more-menu]",
          );
          expect(menu).toBeTruthy();
          return menu!;
        });
        await vi.waitFor(() => expect(sent).toHaveBeenCalled());
        await userEvent.click(menu.shadowRoot!.querySelector("button")!);
        await slidIn(actionSheetPart(menu.shadowRoot!));
        const entry = page.getByRole("button", {
          name: state === "outgoing" ? "Department transfers 1" : "Department transfers",
          exact: true,
        });
        await expect.poll(() => entry.query(), { timeout: 1_000 }).not.toBeNull();
        await entry.click();
        const transfers = el.shadowRoot!.querySelector("till-department-transfers")!;
        await expect.poll(() => transfers.open).toBe(true);
        if (state === "empty") {
          expect(transfers.shadowRoot!.querySelector(".empty-read-message")?.textContent).toBe(
            "No transfers waiting.",
          );
        }
        if (state === "history") {
          expect(shell(el).transferCount).toBe(0);
          expect(floor(el)!.shadowRoot!.querySelector("[data-transfer-job]")).toBeNull();
          expect(transfers.shadowRoot!.querySelector("wt-disclosure")?.textContent).toContain(
            "Too late",
          );
        }
        if (state === "answered") {
          expect(transfers.shadowRoot!.querySelector("[data-sent=sent-1]")?.textContent).toContain(
            "Closing",
          );
          await slidIn(slideOf(transfers).sheet);
          await page.getByRole("button", { name: "Close", exact: true }).click();
          await expect.poll(() => transfers.open).toBe(false);
          const notice = () =>
            el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
              "[data-transfer-confirmation][open]",
            );
          expect(notice()?.message).toContain("Closing");
          pastEarlyPress(400);
          await page.elementLocator(notice()!.shadowRoot!.querySelector(".close")!).click();
          await expect.poll(notice).toBeNull();
          await userEvent.click(menu.shadowRoot!.querySelector("button")!);
          await slidIn(actionSheetPart(menu.shadowRoot!));
          await entry.click();
          await expect
            .poll(() => transfers.shadowRoot!.querySelector("wt-disclosure")?.textContent)
            .toContain("Closing");
        }
      } finally {
        await resetPage();
      }
    },
  );

  it.each(handhelds)(
    "the transfer accept list offers every profile zone, table zones included (%s)",
    async (formFactor) => {
      const { el } = await mountHandheld(
        selection(["garden"], "garden"),
        formFactor,
        { ...transferApi, listDefaultZoneOffers: vi.fn().mockResolvedValue(routeOffers()) },
        ["payment.take"],
      );
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-department-transfers")).not.toBeNull(),
      );
      expect(acceptZones(el)).toEqual(["bar", "shop", "room", "garden"]);
    },
  );

  it.each([
    ["phone-portrait", true],
    ["phone-portrait", false],
  ] as const)(
    "accepts a transfer onto a table in a table-service zone (%s)",
    async (formFactor, closed) => {
      const request = {
        id: "incoming-1",
        tabId: "tab-1",
        sourceDepartmentId: "deli",
        destinationDepartmentId: "department",
        senderId: "ana",
        resolvedBy: null,
        destinationZoneId: null,
        status: "pending" as const,
        reason: null,
        createdAt: "2026-10-07T09:00:00.000Z",
        resolvedAt: null,
        revision: 0,
      };
      const accept = vi.fn().mockResolvedValue({ ...request, status: "accepted" });
      if (closed)
        accept.mockRejectedValueOnce({
          code: "service_zone.closed",
          zoneId: "garden",
          closedZoneName: "Winter Garden",
          closesAt: "22:00",
        });
      const { el } = await mountHandheld(
        selection(["garden"], "garden"),
        formFactor,
        {
          ...transferApi,
          listIncomingDepartmentTransfers: vi.fn(async () => ({
            receiving: true,
            count: 1,
            requests: [request],
          })),
          getDepartmentTransfer: vi.fn().mockResolvedValue({
            request,
            tab: { id: "tab-1", revision: 9, status: "placed", label: "Lunch", orderNumber: 12 },
            lines: [],
            outstandingWork: [],
          }),
          previewTransferAllergy: vi.fn().mockResolvedValue({
            billId: request.tabId,
            tableId: "table-garden",
            partyId: null,
            snapshot: null,
            dishes: [],
          }),
          acceptDepartmentTransfer: accept,
          getTablesState: vi.fn().mockResolvedValue([tableIn("table-garden", "garden")]),
          listDefaultZoneOffers: vi.fn().mockResolvedValue(routeOffers()),
        },
        ["payment.take"],
      );
      shell(el).dispatchEvent(new CustomEvent("open-transfers", { bubbles: true, composed: true }));
      const panel = () => el.shadowRoot!.querySelector("till-department-transfers")!.shadowRoot!;
      await vi.waitFor(() => expect(panel().querySelector("[data-view]")).not.toBeNull());
      panel().querySelector<HTMLElement>("[data-view]")!.click();
      await vi.waitFor(() =>
        expect(
          panel().querySelector<HTMLElement & { disabled: boolean }>("[data-save-transfer]")
            ?.disabled,
        ).toBe(false),
      );
      const destination = panel().querySelector("wt-combobox")!;
      expect(destination.options.map((option) => option.value)).toEqual([
        "zone:bar",
        "zone:shop",
        "zone:room",
        "table-garden",
        "zone:garden",
      ]);
      destination.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: "table-garden" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;
      panel().querySelector<HTMLElement>("[data-save-transfer]")!.click();
      const none = await vi.waitFor(() => {
        const dialog = panel().querySelector("till-party-allergy-dialog");
        const button = dialog?.shadowRoot?.querySelector<HTMLElement>("[data-none]");
        expect(button).toBeTruthy();
        return button!;
      });
      await userEvent.click(none);
      const choice = {
        revision: 9,
        zoneId: "garden",
        tableId: "table-garden",
        otherPartyId: null,
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      };
      const options = { signal: expect.any(AbortSignal) };
      await vi.waitFor(() => expect(accept).toHaveBeenCalledWith("incoming-1", choice, options));
      if (closed) {
        const dialog = () => el.shadowRoot!.querySelector("till-late-send-dialog");
        await vi.waitFor(() => expect(dialog()?.closedZone?.closedZoneName).toBe("Winter Garden"));
        dialog()!.shadowRoot!.querySelector<HTMLElement>("[data-late-agreed]")!.click();
        const confirmed = { ...choice, closedZoneId: "garden" };
        await vi.waitFor(() =>
          expect(accept).toHaveBeenNthCalledWith(2, "incoming-1", confirmed, options),
        );
      }
    },
  );

  it("the transfer accept list stays every profile zone after a saved choice", async () => {
    const { el, api } = await mountHandheld(
      selection(["bar", "shop", "room", "garden"], "bar", false),
      "phone-portrait",
      {
        ...transferApi,
        listDefaultZoneOffers: vi.fn().mockResolvedValue(routeOffers()),
        setDeviceZones: vi.fn().mockResolvedValue(selection(["garden"], "garden")),
      },
      ["payment.take"],
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-department-transfers")).not.toBeNull(),
    );
    const dialog = await openZones(el);
    dialog.dispatchEvent(
      new CustomEvent("save-device-zones", {
        detail: {
          profileId: "profile",
          selectedZoneIds: ["garden"],
          startingZoneId: "garden",
        },
        bubbles: true,
        composed: true,
      }),
    );
    await vi.waitFor(() => expect(floor(el).zones.map((zone) => zone.id)).toEqual(["garden"]));
    expect(api.setDeviceZones).toHaveBeenCalledOnce();
    expect(acceptZones(el)).toEqual(["bar", "shop", "room", "garden"]);
  });

  it("the transfer accept list offers every profile zone when the offers read fails", async () => {
    const { el, api } = await mountHandheld(
      selection(["garden"], "garden"),
      "phone-portrait",
      {
        ...transferApi,
        listDefaultZoneOffers: vi.fn().mockRejectedValue({ code: "server.internal" }),
      },
      ["payment.take"],
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-department-transfers")).not.toBeNull(),
    );
    expect(api.getDeviceZones).toHaveBeenCalledOnce();
    expect(acceptZones(el)).toEqual(["bar", "shop", "room", "garden"]);
  });

  it("a kitchen display reads no zones", async () => {
    const { api } = await mountHandheld(selection(["garden"], "garden"), "kds");
    expect(api.getDeviceZones).not.toHaveBeenCalled();
  });

  describe("floor cues and room maps", () => {
    const readyIn = (
      id: string,
      zoneId: string,
      oldestReadyAt: string | null = null,
      readyWarningAfterMinutes = 3,
    ) => ({
      ...tableIn(id, zoneId),
      signals: [
        {
          kind: "ready",
          byStation: [
            {
              stationId: "bar",
              stationName: "Bar",
              count: 2,
              oldestReadyAt,
              readyWarningAfterMinutes,
            },
          ],
        },
      ],
    });
    const readyTables = () => [readyIn("t-room", "room"), readyIn("t-garden", "garden")];
    const floorKeys = () =>
      Object.keys(localStorage).filter((key) => key.startsWith("waitron.floorView."));
    afterEach(async () => {
      for (const key of floorKeys()) localStorage.removeItem(key);
      vi.restoreAllMocks();
      document.documentElement.removeAttribute("data-wt-theme-root");
      await resetPage();
    });
    const readyBar = (el: TillApp) => floor(el)?.shadowRoot!.querySelector("[data-ready-bar]");
    const floorBar = (el: TillApp) => shell(el).shadowRoot!.querySelector("[data-floor-bar]");
    const summary = (el: TillApp) => floor(el)?.shadowRoot!.querySelector("[data-station-summary]");
    const readyRows = (el: TillApp) => [
      ...floor(el).shadowRoot!.querySelectorAll<HTMLElement>('[data-job="ready"][data-job-table]'),
    ];
    const viewOf = (el: TillApp) =>
      floor(el).shadowRoot!.querySelector("wt-floor-map") === null ? "list" : "map";
    async function onReadyFloor(el: TillApp) {
      await vi.waitFor(() => expect(floor(el)?.tables.length).toBe(2));
      await floor(el).updateComplete;
    }

    it("opens room cards in wide All zones and keeps the room map when narrowed", async () => {
      await pageAt(799, 760);
      const room = {
        ...readyIn("t-room", "room"),
        today: {
          placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
          seats: 4,
          fixed: false,
          takenOff: false,
          joinId: null,
          joinSeats: null,
          zoneRevision: 0,
        },
      };
      const { el } = await mountHandheld(selection(["bar", "room", "garden"], "room"), undefined, {
        getTablesState: vi
          .fn()
          .mockResolvedValue([
            room,
            readyIn("t-garden", "garden"),
            readyIn("t-outside", "outside"),
          ]),
        listZones: vi
          .fn()
          .mockResolvedValue([
            ...orderedFloorZones.slice(0, 3),
            { ...orderedFloorZones[3], closed: true },
            { ...orderedFloorZones[2], id: "outside", name: "Outside" },
          ]),
      });
      await vi.waitFor(() => expect(floor(el)?.tablesAnswered).toBe(true));
      await floor(el).updateComplete;
      await allZones(el);
      const root = floor(el).shadowRoot!;
      const cards = () => [
        ...root.querySelectorAll<HTMLButtonElement>("[data-floor-overview-zone]"),
      ];
      expect(window.innerWidth).toBe(799);
      expect(cards().map((card) => card.dataset.floorOverviewZone)).toEqual(["room", "garden"]);
      expect(readyRows(el)).toHaveLength(0);
      await page.viewport(800, 760);
      expect(window.innerWidth).toBe(800);
      await vi.waitFor(() =>
        expect(cards().map((card) => card.dataset.floorOverviewZone)).toEqual(["room", "garden"]),
      );
      expect(floor(el).allZones).toBe(true);
      expect(floor(el).hasAttribute("data-floor-job-list")).toBe(false);
      expect(cards()[0]).toHaveAttribute("data-mark", "ready");
      expect(cards()[1]).toHaveProperty("label", "Winter Garden · Closed");
      await page.viewport(1280, 760);
      expect(root.querySelector("[data-floor-overview] wt-floor-map")).toBeNull();

      await page.viewport(799, 760);
      await vi.waitFor(() => expect(cards()).toHaveLength(2));
      await page.viewport(1280, 760);
      await userEvent.click(cards()[0]!);
      await vi.waitFor(() => expect(activeTab(el)).resolves.toBe("room"));
      expect(viewOf(el)).toBe("map");
      await page.viewport(799, 760);
      await vi.waitFor(() => expect(viewOf(el)).toBe("map"));
      expect(el.shadowRoot!.querySelector("till-table-order-screen")).toBeNull();
      await page.viewport(1280, 760);
      await allZones(el);
      cards()[1]!.shadowRoot!.querySelector("button")!.focus();
      await userEvent.keyboard("{Enter}");
      await vi.waitFor(() => expect(activeTab(el)).resolves.toBe("garden"));
    });

    it("opens wide All zones from the window and waits for tables before drawing room cards", async () => {
      await pageAt(800, 760);
      const observe = ResizeObserver.prototype.observe;
      vi.spyOn(ResizeObserver.prototype, "observe").mockImplementation(function (
        this: ResizeObserver,
        target,
        options,
      ) {
        if (target.localName !== "till-shell") observe.call(this, target, options);
      });
      const { el } = await mountHandheld(selection(["room", "garden"], "room"), "till", {
        getTablesState: vi.fn().mockResolvedValue(readyTables()),
      });
      await allZones(el);
      const overview = () => floor(el).shadowRoot!.querySelector("[data-floor-overview]");
      expect(overview()).not.toBeNull();
      expect(readyRows(el)).toHaveLength(0);

      const screen = floor(el);
      screen.tables = [];
      screen.tablesAnswered = false;
      await vi.waitFor(() => expect(overview()).toBeNull());
      screen.tablesAnswered = true;
      await vi.waitFor(() => expect(overview()).not.toBeNull());
      expect(shell(el).shadowRoot!.querySelector("[data-view-toggle]")).toBeNull();
    });

    it.each(handhelds)(
      "a wide handheld's All zones shows ready tables for its chosen zones only (%s)",
      async (formFactor) => {
        await pageAt(1024, 768);
        const { el } = await mountHandheld(selection(["room"], "room"), formFactor, {
          getTablesState: vi.fn().mockResolvedValue(readyTables()),
        });
        await onReadyFloor(el);
        await allZones(el);
        const rooms = floor(el).shadowRoot!.querySelectorAll("[data-floor-overview-zone]");
        expect(rooms).toHaveLength(1);
        await userEvent.click(rooms[0]!);
        expect(readyRows(el).map((row) => row.dataset.jobTable)).toEqual(["t-room"]);
        expect(summary(el)).toBeNull();
      },
    );

    it("the narrow floor says another zone's ready dishes only in All zones, up to the minute", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
      const getTablesState = vi
        .fn()
        .mockResolvedValue([
          readyIn("t-room", "room", "2026-11-29T11:50:40Z"),
          readyIn("t-garden", "garden", "2026-11-29T11:51:10Z"),
        ]);
      try {
        const { el } = await mountHandheld(
          selection(["room", "garden"], "room"),
          "phone-portrait",
          {
            getTablesState,
          },
        );
        await onReadyFloor(el);
        const shown = () => floor(el).shadowRoot!.querySelector<HTMLElement>(".screen")!.innerText;
        expect(shown()).toContain("Room");
        expect(shown()).not.toContain("Winter Garden");
        const overview = await allZones(el);
        const mark = () => overview.querySelector('[data-floor-overview-zone="garden"]');
        await vi.waitFor(() => expect(mark()).toHaveProperty("hint", "Collect 8 min ago"));
        const reads = getTablesState.mock.calls.length;
        await vi.advanceTimersByTimeAsync(11_000);
        await floor(el).updateComplete;
        await shell(el).updateComplete;
        expect(mark()).toHaveProperty("hint", "Collect 9 min ago");
        expect(getTablesState).toHaveBeenCalledTimes(reads);
        vi.useRealTimers();
        vi.setSystemTime(new Date("2026-11-29T12:00:11Z"));

        expect(readyBar(el)).toBeNull();

        await userEvent.click(mark()!);
        expect(await activeTab(el)).toBe("garden");
        await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/garden");
        await vi.waitFor(() => expect(shown()).toContain("Winter Garden"));
        expect(shown()).not.toContain("Room");
      } finally {
        vi.useRealTimers();
      }
    });

    it("at 844 × 390 keeps the selected room map and the bar in place while jobs scroll", async () => {
      await pageAt(844, 390);
      const room = {
        ...readyIn("t-room", "room", "2026-11-29T11:50:40Z"),
        label: "12",
        today: {
          placement: { x: 2, y: 3, width: 4, height: 4, shape: "round", rotation: 0 },
          seats: 4,
          fixed: false,
          takenOff: false,
          joinId: null,
          joinSeats: null,
          zoneRevision: 0,
        },
      };
      const jobs = Array.from({ length: 10 }, (_, index) => ({
        ...readyIn(`ready-${index}`, "room"),
        today: {
          ...room.today,
          placement: {
            ...room.today.placement,
            x: (index % 5) * 5 + 6,
            y: Math.floor(index / 5) * 5,
          },
        },
      }));
      const { el } = await mountHandheld(
        selection(["bar", "room", "garden"], "room"),
        "phone-portrait",
        {
          getTablesState: vi
            .fn()
            .mockResolvedValue([
              room,
              ...jobs,
              readyIn("t-garden", "garden", "2026-11-29T11:51:10Z"),
              tableIn("unplaced", "room"),
            ]),
        },
      );
      el.parentElement!.id = "app";
      const root = floor(el).shadowRoot!;
      const shellRoot = shell(el).shadowRoot!;
      await vi.waitFor(() => expect(floor(el).wideFloor).toBe(true));
      const list = root.querySelector<HTMLElement>("[data-floor-job-list]")!;
      const scroller = list.parentElement!;
      const map = root.querySelector("[data-floor-map]")!;
      const bar = floorBar(el)!;
      expect(shellRoot.querySelector("header.head")).toBeNull();
      expect(shellRoot.querySelector("[data-view-toggle]")).toBeNull();
      expect([...scroller.children]).toEqual([list]);
      expect(list.textContent).not.toContain("Winter Garden");
      const readyShape = () => map.shadowRoot!.querySelector('[part="shape"][data-fill="ready"]');
      await vi.waitFor(() => expect(readyShape()).not.toBeNull());

      expect(readyRows(el).map((row) => row.dataset.jobTable)).toContain("t-room");
      expect(readyRows(el).map((row) => row.dataset.jobTable)).not.toContain("t-garden");
      const mapBox = map.getBoundingClientRect();
      const tray = root.querySelector(".tray")!.getBoundingClientRect();
      const barBox = bar.getBoundingClientRect();
      expect(mapBox.right).toBeLessThan(tray.left);
      expect(tray.bottom).toBeLessThanOrEqual(barBox.top);
      expect(mapBox.bottom).toBeLessThanOrEqual(barBox.top);
      expect(barBox.bottom).toBeLessThanOrEqual(390);
      scroller.scrollTop = scroller.scrollHeight;
      expect(scroller.scrollTop).toBeGreaterThan(0);
      expect(list.lastElementChild!.getBoundingClientRect().bottom).toBeLessThanOrEqual(barBox.top);
      expect(map.getBoundingClientRect().top).toBe(mapBox.top);
      expect(bar.getBoundingClientRect().top).toBe(barBox.top);
      await allZones(el);
      await vi.waitFor(() =>
        expect(root.querySelector<HTMLElement>("[data-floor-overview]")?.scrollTop).toBe(0),
      );
      await showZone(el, "room");
      const roomTable = () =>
        root
          .querySelector("[data-floor-map]")
          ?.shadowRoot?.querySelector<HTMLButtonElement>('[data-table-id="t-room"]');
      await vi.waitFor(() => expect(roomTable()?.textContent ?? "").toContain("12"));
      await userEvent.click(roomTable()!);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-table-order-screen")?.activeTableId).toBe(
          "t-room",
        ),
      );
    });

    it("says a Counter's ready orders only in All zones, whose row opens it without loading its menu again", async () => {
      await pageAt(844, 390);
      try {
        const ready: CounterWaitingOrder = {
          id: "pickup",
          zoneId: "bar",
          orderNumber: 41,
          label: "Pickup cake",
          status: "settled",
          items: [],
          counts: { ordered: 1, waiting: 0, ready: 1, held: 0, unsent: 0 },
          total: "4.00",
          openedAt: "2026-11-27T09:00:00.000Z",
          settledAt: "2026-11-27T09:01:00.000Z",
          readyAt: "2026-11-27T09:03:00.000Z",
          collectedAt: null,
          canHandOver: true,
          serviceMode: null,
          movableDishes: [],
        };
        const { el, api } = await mount(selection(["room", "bar"], "room"), {
          listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers("bar")),
          getTablesState: vi.fn().mockResolvedValue([readyIn("t-room", "room")]),
          listCounterWaiting: vi.fn().mockResolvedValue([ready]),
        });
        const floor = el.shadowRoot!.querySelector("till-floor-screen")!;

        const work = floor.shadowRoot!.querySelector<HTMLElement>(".floor-work")!;
        expect([...work.children].map((child) => child.className)).toEqual(["floor-jobs"]);
        expect(work.innerText).not.toContain("hand over");
        const row = (await allZones(el)).querySelector<HTMLElement>(
          '[data-floor-overview-counter="bar"]',
        )!;
        await vi.waitFor(() => expect(row).toHaveProperty("hint", "1 ready"));
        await userEvent.click(row);
        await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("bar"));
        expect(api.listZoneOffers).not.toHaveBeenCalled();
      } finally {
        await resetPage();
      }
    });

    it("keeps the short wide Floor’s unplaced table beside its label", async () => {
      await pageAt(844, 390);
      const { el } = await mountHandheld(selection(["room", "garden"], "room"), "phone-portrait", {
        getTablesState: vi.fn().mockResolvedValue([tableIn("unplaced", "room")]),
      });
      el.parentElement!.id = "app";
      await vi.waitFor(() => {
        const root = floor(el).shadowRoot!;
        const label = root.querySelector(".tray-label")!.getBoundingClientRect();
        expect(root.querySelector("[data-floor-map]")).toBeNull();
        const table = root.querySelector('[data-tray-table="unplaced"]')!.getBoundingClientRect();
        expect(table.left).toBeGreaterThan(label.right);
        expect(label.top).toBeLessThan(table.bottom);
      });
    });

    it("keeps Help in More at the menu row height on wide Floor", async () => {
      await pageAt(844, 390);
      const { el } = await mountHandheld(selection(["room", "garden"], "room"), "phone-portrait");
      const menu = await openTillMore(shell(el));
      const help = menu.querySelector("wt-help-switch")!.shadowRoot!.querySelector("button")!;
      const more = menu.shadowRoot!.querySelector("button")!;
      expect(help.getBoundingClientRect().height).toBe(44);
      expect(menu.querySelector("[data-floor-help]")!.getBoundingClientRect().height).toBe(48);
      expect(more.getBoundingClientRect().height).toBe(54);
    });

    it("keeps the failed device read inset and clear of the phone header", async () => {
      await pageAt(390, 844);
      applyTokens(document.documentElement);
      const { el } = await mount(
        selection(["room"], "room"),
        { getDeviceZones: vi.fn().mockRejectedValue({ code: "server.internal" }) },
        { smallScreen: true },
      );
      const panel = el
        .shadowRoot!.querySelector(".zone-recovery-actions [data-first-read-failed]")!
        .getBoundingClientRect();
      expect(panel.left).toBeCloseTo(20, 0);
      expect(innerWidth - panel.right).toBeCloseTo(20, 0);
      expect(panel.top).toBeCloseTo(20, 0);
      expect(floorBar(el)!.getBoundingClientRect().top).toBeGreaterThan(panel.bottom);
    });

    const mappedRoom = () => ({
      ...tableIn("t-room", "room"),
      today: {
        placement: { x: 0, y: 0, width: 2, height: 2, shape: "round", rotation: 0 },
        seats: 4,
        fixed: false,
        takenOff: false,
        joinId: null,
        joinSeats: null,
        zoneRevision: 0,
      },
    });
    it.each([
      [844, 390],
      [1512, 982],
      [1180, 820],
      [820, 640],
      [1512, 1800],
      [1180, 1512],
      [820, 1180],
    ])("keeps all four bar buttons in place at %i × %i", async (width, height) => {
      await pageAt(width, height);
      onTestFinished(resetPage);
      applyTokens(document.documentElement);
      const { el } = await mount(selection(["room", "shop"], "room"), {
        listZones: vi.fn().mockResolvedValue(floorZones.map((z) => ({ ...z, hasPlan: true }))),
        getTablesState: vi.fn().mockResolvedValue([mappedRoom()]),
      });
      el.parentElement!.id = "app";
      await navigate(el, "Menu");
      await vi.waitFor(() =>
        expect(counter(el)?.shadowRoot?.querySelector("till-menu-browser")).toBeTruthy(),
      );
      const edges = () =>
        Array.from(
          shell(el).shadowRoot!.querySelectorAll(
            "[data-floor-bar] > button, [data-floor-bar] > .floor-menu",
          ),
          (button) => {
            const { left, right } = button.getBoundingClientRect();
            return [left, right];
          },
        );
      const order = edges();
      expect(order).toHaveLength(4);
      await chooseRoom(el, "room");
      const work = () =>
        el.shadowRoot!.querySelector("till-floor-screen")?.shadowRoot?.querySelector(".floor-work");
      await vi.waitFor(() => expect(work()).toBeTruthy());
      const frame = getComputedStyle(work()!);
      expect([
        frame.borderRightWidth,
        frame.borderTopRightRadius,
        frame.borderBottomRightRadius,
      ]).toEqual(["0px", "0px", "0px"]);
      const panel = work()!.getBoundingClientRect();
      expect.soft([panel.left, panel.right]).toEqual([width - (width > height ? 420 : 400), width]);
      expect.soft(edges(), "Tables").toEqual(order);
      const overview = await allZones(el);
      await userEvent.click(
        overview.querySelector<HTMLElement>('[data-floor-overview-counter="shop"]')!,
      );
      await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("shop"));
      expect.soft(edges(), "Counter").toEqual(order);
      await navigate(el, "Bills");
      expect(edges(), "Bills").toEqual(order);
    });
    it("the portrait floor aligns its outlined map with the controls and draws bold table names", async () => {
      await pageAt(390, 844);
      applyTokens(document.documentElement);
      const room = mappedRoom();
      const { el } = await mountHandheld(selection(["room", "garden"], "room"), "phone-portrait", {
        listZones: vi
          .fn()
          .mockResolvedValue(
            orderedFloorZones.map((zone) =>
              zone.id === "room" ? { ...zone, hasPlan: true } : zone,
            ),
          ),
        getTablesState: vi.fn().mockResolvedValue([room, readyIn("t-garden", "garden")]),
      });
      el.parentElement!.id = "app";
      await vi.waitFor(() => {
        const map = floor(el).shadowRoot!.querySelector("wt-floor-map")!;
        const card = map.getBoundingClientRect();
        const actions = floorBar(el)!.children;
        expect(card.height).toBeGreaterThan(600);
        const title = floor(el).shadowRoot!.querySelector("h1")!.getBoundingClientRect();
        expect(title.top).toBe(0);
        expect(title.left).toBe(0);
        expect(title.right).toBe(innerWidth);
        const heading = getComputedStyle(floor(el).shadowRoot!.querySelector("h1")!);
        expect(heading.paddingInlineStart).toBe("20px");
        expect(heading.fontWeight).toBe("600");
        expect(title.height).toBe(60);
        expect(card.top - title.bottom).toBeCloseTo(12, 0);
        const dots = shell(el)
          .shadowRoot!.querySelector(".floor-zone-dots")!
          .getBoundingClientRect();
        expect(dots.top).toBeGreaterThanOrEqual(card.bottom);
        const paging = shell(el).shadowRoot!.querySelector(".floor-paging-line")!;
        expect(paging.getBoundingClientRect().top - card.bottom).toBeLessThanOrEqual(16);
        expect(card.left).toBeCloseTo(12, 0);
        expect(card.right).toBeCloseTo(window.innerWidth - 12, 0);
        expect(card.left).toBeCloseTo(actions[0]!.getBoundingClientRect().left, 0);
        expect(card.right).toBeCloseTo(
          actions[actions.length - 1]!.getBoundingClientRect().right,
          0,
        );
        expect(getComputedStyle(map).outlineWidth).toBe("1px");
        expect(getComputedStyle(map).outlineStyle).toBe("solid");
        expect(getComputedStyle(map).borderTopLeftRadius).toBe("12px");
        const name = getComputedStyle(map.shadowRoot!.querySelector('[part="name"]')!);
        expect(name.fontSize).toBe("18px");
        expect(name.fontWeight).toBe("700");
      });
    });

    it("the portrait More sheet and the bar reach the screen edges", async () => {
      await pageAt(390, 844);
      applyTokens(document.documentElement);
      const { el } = await mountHandheld(selection(["room", "garden"], "room"));
      el.parentElement!.id = "app";

      const bar = floorBar(el)!;
      const more = bar.querySelector('[data-test="more-menu"]')!;
      function expectFullWidth(menu: Element) {
        const sheet = actionSheetPart(menu.shadowRoot!).getBoundingClientRect();
        expect(sheet.left).toBeCloseTo(0, 0);
        expect(sheet.right).toBeCloseTo(window.innerWidth, 0);
        expect(sheet.bottom).toBeCloseTo(bar.getBoundingClientRect().top, 0);
      }

      await userEvent.click(more.shadowRoot!.querySelector("button")!);
      await vi.waitFor(() => expectFullWidth(more));
      expect(bar.getBoundingClientRect().left).toBeCloseTo(0, 0);
      expect(bar.getBoundingClientRect().right).toBeCloseTo(window.innerWidth, 0);
    });

    it("fits all landscape tables and reveals the last one by keyboard after zoom", async () => {
      await pageAt(700, 334);
      applyTokens(document.documentElement);
      const tables = Array.from({ length: 8 }, (_, index) => ({
        ...tableIn(`t-${index}`, "room"),
        today: {
          placement: {
            x: (index % 2) * 4,
            y: Math.floor(index / 2) * 3,
            width: 2,
            height: 2,
            shape: "rect",
            rotation: 0,
          },
          seats: 4,
          fixed: false,
          takenOff: false,
          joinId: null,
          joinSeats: null,
          zoneRevision: 0,
        },
      }));
      const { el } = await mountHandheld(selection(["room", "garden"], "room"), "phone-portrait", {
        listZones: vi
          .fn()
          .mockResolvedValue(orderedFloorZones.map((zone) => ({ ...zone, hasPlan: true }))),
        getTablesState: vi.fn().mockResolvedValue([...tables, readyIn("t-garden", "garden")]),
      });
      el.parentElement!.id = "app";
      await vi.waitFor(() => expect(floor(el)?.tables).toHaveLength(9));
      const map = floor(el).shadowRoot!.querySelector("wt-floor-map")!;
      const button = (id: number) =>
        map.shadowRoot!.querySelector<HTMLButtonElement>(`[data-table-id="t-${id}"]`)!;
      const shape = () => button(0).querySelector('[part="shape"]')!.getBoundingClientRect();
      const hint = () => map.shadowRoot!.querySelector(".pan-hint")!.getBoundingClientRect();
      const plan = () => map.shadowRoot!.querySelector(".plan")!.getBoundingClientRect();
      await vi.waitFor(() => {
        expect(button(7).getBoundingClientRect().bottom).toBeLessThanOrEqual(plan().bottom);
        expect(button(0).getBoundingClientRect().top).toBeGreaterThan(plan().top);
      });
      expect(map.shadowRoot!.querySelector(".pan-hint")).toBeNull();
      const area = plan();
      const firstTop = button(0).getBoundingClientRect().top;
      map.dispatchEvent(
        new WheelEvent("wheel", {
          ctrlKey: true,
          deltaY: -60,
          clientX: area.left + area.width / 2,
          clientY: firstTop + 2 * (firstTop - area.top),
        }),
      );
      await vi.waitFor(() => {
        expect(shape().width).toBeGreaterThanOrEqual(44);
        expect(shape().height).toBeGreaterThanOrEqual(44);
        expect(map.shadowRoot!.textContent).toContain(t("floor.map_pan"));
        expect(button(5).getBoundingClientRect().bottom).toBeLessThanOrEqual(plan().bottom);
        expect(plan().right).toBeLessThanOrEqual(hint().left);
      });
      expect(button(7).getBoundingClientRect().bottom).toBeGreaterThan(plan().bottom);
      button(0).focus();
      await userEvent.keyboard("{End}");
      expect(map.shadowRoot!.activeElement).toBe(button(7));
      await vi.waitFor(() => {
        expect(button(7).getBoundingClientRect().bottom).toBeLessThanOrEqual(plan().bottom + 1);
      });
    });

    it("a till with the same tables draws the summary and no bar", async () => {
      const { el } = await mount(selection(["room"], "room"), {
        getTablesState: vi.fn().mockResolvedValue(readyTables()),
      });
      await onReadyFloor(el);
      await vi.waitFor(() => expect(summary(el)).not.toBeNull());
      expect(readyBar(el)).toBeNull();
    });

    /** One room table ready 4½ minutes and one ready 1 minute, both at 3, the newer read first. */
    const waitingTables = () => {
      const readyFor = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
      return [readyIn("t-late", "room", readyFor(1)), readyIn("t-room", "room", readyFor(4.5))];
    };

    it("a wide handheld's ready jobs warn once food has waited its station's minutes", async () => {
      await pageAt(1024, 768);
      const drafts = draftServer(() => ({ tabId: "bill-t-room", revision: 1, groups: [] }));
      drafts.bills.add("bill-t-room");
      const { el } = await mountHandheld(selection(["room"], "room"), "phone-portrait", {
        getTablesState: vi.fn().mockResolvedValue(waitingTables()),
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
        listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
        getPartyBills: floorPartyBills(),
        listDrafts: drafts.listDrafts,
        saveDraft: drafts.saveDraft,
        submitDraft: drafts.submitDraft,
      });
      await onReadyFloor(el);
      await vi.waitFor(() => expect(readyRows(el).length).toBeGreaterThan(0));
      const [oldest, newer] = readyRows(el);
      expect(oldest?.dataset.jobTable).toBe("t-room");
      expect(oldest?.textContent).toContain("4 min");
      expect(oldest?.hasAttribute("data-job-warning")).toBe(true);
      expect(newer?.dataset.jobTable).toBe("t-late");
      expect(newer?.hasAttribute("data-job-warning")).toBe(false);

      await userEvent.click(oldest!.querySelector<HTMLButtonElement>("button")!);
      const order = () =>
        el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen");
      await vi.waitFor(() => expect(order()).not.toBeNull());
      await vi.waitFor(() => expect(order()!.orderId).toBe("bill-t-room"));
      expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeNull();
    });

    it("a till's summary shows no warning", async () => {
      const { el } = await mount(selection(["room"], "room"), {
        getTablesState: vi.fn().mockResolvedValue(waitingTables()),
      });
      await onReadyFloor(el);
      await vi.waitFor(() => expect(summary(el)).not.toBeNull());
      expect(readyBar(el)).toBeNull();
      expect(floor(el).shadowRoot!.querySelector("[data-warning]")).toBeNull();
    });

    it.each([
      ["phone-portrait", 900, 844],
      ["phone-portrait", 1024, 768],
    ] as const)(
      "on a wide handheld, the table hides Floor and Find a bill keeps the seating bar (%s, %i px)",
      async (formFactor, width, height) => {
        // The real page: tokens on <html> (main.ts), index.html's style, and the app inside #app.
        await pageAt(width, height);
        applyTokens(document.documentElement);
        const drafts = draftServer(() => ({ tabId: "bill-t-room", revision: 1, groups: [] }));
        drafts.bills.add("bill-t-room");
        const { el } = await mountHandheld(selection(["room"], "room"), formFactor, {
          getTablesState: vi.fn().mockResolvedValue(readyTables()),
          getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
          listGroups: vi.fn().mockResolvedValue({ revision: 1, groups: [], printProblems: [] }),
          getPartyBills: floorPartyBills(),
          listDrafts: drafts.listDrafts,
          saveDraft: drafts.saveDraft,
          submitDraft: drafts.submitDraft,
          findBillOptions: vi.fn().mockResolvedValue(billOptions),
          listInvoiceCorrections: vi
            .fn()
            .mockResolvedValue({ corrections: [], waitingRefunds: [] }),
          listBills: vi.fn().mockResolvedValue(listPage()),
        });
        el.parentElement!.id = "app";
        await onReadyFloor(el);
        await vi.waitFor(() => expect(readyRows(el).length).toBeGreaterThan(0));
        const bar = floorBar(el)!;
        expect(bar.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
        await userEvent.click(readyRows(el)[0]!.querySelector<HTMLButtonElement>("button")!);
        await vi.waitFor(() =>
          expect(el.shadowRoot!.querySelector("till-table-order-screen")).not.toBeNull(),
        );
        await el.updateComplete;
        expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeNull();

        const order = el.shadowRoot!.querySelector("till-table-order-screen")!.shadowRoot!;
        const band = order.querySelector("till-table-warning-band")!;
        await band.updateComplete;
        expect(band.shadowRoot!.textContent).toContain("Collect from Bar");
        expect(order.querySelector("wt-toast[open]")).toBeNull();

        await tapFloor(el);
        await onReadyFloor(el);
        await vi.waitFor(() => expect(floorBar(el)).not.toBeNull());
        const returnedBar = floorBar(el)!;
        const box = returnedBar.getBoundingClientRect();
        const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        await navigate(el, "Bills");
        const drill = shell(el).shadowRoot!.querySelector<HTMLElement>(".drill")!;
        await vi.waitFor(() => {
          expect(el.shadowRoot!.querySelector("till-find-bill-screen")).not.toBeNull();
          expect(drill.hidden).toBe(false);
          expect(floorBar(el)?.closest("[data-drill-controls]")).toBeTruthy();
          expect(shell(el).shadowRoot!.querySelector("main")?.inert).toBe(true);
        });
        const drillBar = shell(el).shadowRoot!.querySelector("[data-drill-controls] footer")!;
        const buttons = [...drillBar.querySelectorAll(":scope > button")];
        expect(buttons.map((button) => button.textContent?.trim())).toEqual([
          "Tables",
          "Menu",
          "Bills",
        ]);
        expect(drillBar.querySelector('[data-test="more-menu"]')).toBeVisible();
        expect([...drillBar.querySelectorAll("button[aria-current]")]).toEqual([buttons[2]]);
        expect(drill.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          drillBar.getBoundingClientRect().top,
        );
        expect(centre.y).toBeLessThan(window.innerHeight);
        const painted = await paintedAt(document.body, centre.x, centre.y);
        const overlay = rgb(getComputedStyle(drill).backgroundColor);
        const barColour = rgb(getComputedStyle(drillBar).backgroundColor);
        expect(distance(overlay, barColour)).toBeGreaterThan(4);
        expect(distance(painted, barColour)).toBeLessThan(4);
        await navigate(el, "Bills");
        await el.updateComplete;
        expect(drill.hidden).toBe(false);
        await navigate(el, "Tables");
        await vi.waitFor(() => {
          expect(drill.hidden).toBe(true);
          expect(floor(el)?.shadowRoot?.querySelector("[data-floor-overview]")).toBeVisible();
        });
      },
    );

    // A zone with no tables draws a sentence in place of either view, so each zone needs one.
    const tablesInBoth = () => ({
      getTablesState: vi
        .fn()
        .mockResolvedValue([tableIn("t-room", "room"), tableIn("t-garden", "garden")]),
    });
    it("ignores a saved Map choice for a room without a plan", async () => {
      const key = "waitron.floorView." + JSON.stringify([location.origin, "device", "room"]);
      localStorage.setItem(key, "map");
      const { el } = await mountHandheld(
        selection(["room", "garden"], "room"),
        "phone-portrait",
        tablesInBoth(),
      );
      await showZone(el, "room");
      expect(viewOf(el)).toBe("list");
      expect(floor(el).shadowRoot!.querySelector('[data-floor-table="t-room"]')).not.toBeNull();
    });

    it("keeps ready jobs in the wide Floor after switching profiles", async () => {
      await pageAt(1024, 768);
      const waiterSetup = {
        locale: "en-GB",
        invoiceLocale: "en-GB",
        venueName: "Restaurant",
        nif: "B12345678",
        orderFlow: "prepay",
        courses: [],
        cardProvider: "none",
        tipsEnabled: false,
        tipRates: ["5", "10", "15"],
        formFactor: "pos",
        capabilities: ["take-orders"],
        inactivityTimeoutSeconds: null,
        nodeId: "node",
        servers: [],
      };
      const switchDeviceProfile = vi.fn().mockResolvedValue({ activeProfileId: "other" });
      const { el, api } = await mount(selection(["room"], "room"), {
        getTablesState: vi.fn().mockResolvedValue(readyTables()),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "device",
          name: "Till",
          formFactor: "pos",
          profileId: "profile",
          approvedProfiles: [
            { id: "profile", name: "Bar till" },
            { id: "other", name: "Waiter" },
          ],
        }),
        switchDeviceProfile,
      });
      await onReadyFloor(el);
      await vi.waitFor(() =>
        expect(readyRows(el).map((row) => row.dataset.jobTable)).toEqual(["t-room"]),
      );
      expect(summary(el)).toBeNull();
      expect(readyBar(el)).toBeNull();
      const reads = api.getDeviceZones.mock.calls.length;
      api.getTill.mockResolvedValue(waiterSetup);
      api.getDeviceZones.mockResolvedValue({
        ...selection(["room"], "room"),
        profileId: "other",
        snapshot: "other",
      });
      shell(el).dispatchEvent(new CustomEvent("open-profile", { bubbles: true, composed: true }));
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-profile-dialog")).not.toBeNull(),
      );
      el.shadowRoot!.querySelector("till-profile-dialog")!.dispatchEvent(
        new CustomEvent("profile-switch", {
          detail: { profileId: "other" },
          bubbles: true,
          composed: true,
        }),
      );
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-profile-dialog")).toBeNull(),
      );
      expect(switchDeviceProfile).toHaveBeenCalledExactlyOnceWith("other");
      expect(api.getDeviceZones.mock.calls.length).toBeGreaterThan(reads);
      expect(shell(el).formFactor).toBe("till");
      expect(readyRows(el).map((row) => row.dataset.jobTable)).toEqual(["t-room"]);
      expect(summary(el)).toBeNull();
      expect(readyBar(el)).toBeNull();
    });
  });
});

function cleanUpOrderStart() {
  const keys = new Set(Object.keys(localStorage));
  onTestFinished(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("waitron.orderStart.") && !keys.has(key)) localStorage.removeItem(key);
  });
}

it("reports a start choice that the browser could not save", async () => {
  const { el } = await mount(selection(["room", "shop"], "room"));
  const menu = await openTillMore(shell(el), "phone");
  const save = Storage.prototype.setItem;
  const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (key.startsWith("waitron.orderStart.")) throw new DOMException("Full", "QuotaExceededError");
    save.call(this, key, value);
  });
  try {
    await userEvent.click(menu.querySelector<HTMLElement>('[data-start="menu"]')!);
    await expect.poll(() => el.shadowRoot!.textContent).toContain("The zones could not be saved.");
  } finally {
    blocked.mockRestore();
  }
});

it.each(["none", "Bills", "Menu"] as const)(
  "late device details respect the saved Menu unless staff navigated (choice: %s)",
  async (choice) => {
    cleanUpOrderStart();
    const chosen = selection(["shop", "room"], "room");
    const first = await mount(chosen);
    const menu = await openTillMore(shell(first.el), "phone");
    await userEvent.click(menu.querySelector<HTMLElement>('[data-start="menu"]')!);
    cleanupWidgets();
    const identity = deferred<unknown>();
    const { el, api } = await mount(chosen, { getDeviceIdentity: () => identity.promise });
    expect(counter(el)).toBeNull();
    const offers = deferred<ReturnType<typeof zoneOffers>>();
    if (choice === "Menu") api.listZoneOffers.mockReturnValueOnce(offers.promise);
    if (choice !== "none") await navigate(el, choice);
    identity.resolve(await first.api.getDeviceIdentity());
    if (choice !== "none") {
      await expect.poll(() => el["identityBoot"]).toBeGreaterThan(0);
      if (choice === "Bills") {
        expect(el.shadowRoot!.querySelector("till-find-bill-screen")).toBeVisible();
      } else {
        offers.resolve(zoneOffers("room"));
        await expect.poll(() => counter(el)?.selectedServiceZoneId).toBe("room");
      }
      expect(api.listZoneOffers).not.toHaveBeenCalledWith("shop");
      return;
    }
    await expect.poll(() => counter(el)?.selectedServiceZoneId).toBe("shop");
    await expect.poll(() => location.pathname).toMatch(/\/pane\/menu$/);
  },
);

it("the device start choice opens the saved counter menu at sign-in within the selected zones", async () => {
  await pageAt(390, 844);
  onTestFinished(resetPage);
  cleanUpOrderStart();
  const chosen = selection(["bar", "shop", "room"], "room");
  const { el } = await mount(chosen);
  const menu = await openTillMore(shell(el), "phone");
  const tile = menu.querySelector<HTMLElement>('[data-start="menu"]');
  expect(tile).toBeTruthy();
  await userEvent.click(tile!);
  await userEvent.click(menu.querySelector<HTMLElement>("[data-default-counter]")!);
  await userEvent.click(menu.querySelector<HTMLElement>('[data-counter-choice="shop"]')!);
  cleanupWidgets();
  const next = await mount(chosen);
  await vi.waitFor(() => expect(counter(next.el)?.selectedServiceZoneId).toBe("shop"));
  await vi.waitFor(() =>
    expect(counter(next.el)?.shadowRoot?.querySelector("till-menu-browser")).toBeTruthy(),
  );
  await browserBack(next.el);
  await pageEntry(/\/tabs\/counter\/zone\/shop$/);
  expect(counter(next.el)?.shadowRoot?.querySelector("till-menu-browser")).toBeNull();
  shell(next.el).dispatchEvent(new CustomEvent("new-sale", { bubbles: true, composed: true }));
  await vi.waitFor(() =>
    expect(counter(next.el)?.shadowRoot?.querySelector("till-menu-browser")).toBeTruthy(),
  );
  expect(next.el.shadowRoot!.querySelector("[data-submitted-toast][open]")).toBeNull();
  const order = counter(next.el)!;
  order.store.addProduct(order.products[0]!, "1");
  await browserBack(next.el);
  await pageEntry(/pane\/basket$/);
  expect(order.shadowRoot!.querySelector("till-basket")?.store.lineCount).toBe(1);
  cleanupWidgets();
  const narrow = await mount(selection(["shop", "room"], "room"));
  await vi.waitFor(() => expect(counter(narrow.el)?.store.unplaced).toBe(true));
  shell(narrow.el).dispatchEvent(new CustomEvent("screen-select", { detail: { screen: "floor" } }));
  await vi.waitFor(() => expect(counter(narrow.el)).toBeNull());
  await navigate(narrow.el, "Menu");
  await vi.waitFor(() => expect(counter(narrow.el)?.selectedServiceZoneId).toBe("room"));
  shell(narrow.el).dispatchEvent(new CustomEvent("screen-select", { detail: { screen: "floor" } }));
  await vi.waitFor(() => expect(counter(narrow.el)).toBeNull());
  const settings = await openTillMore(shell(narrow.el), "phone");
  for (const start of ["floor", "menu"])
    await userEvent.click(settings.querySelector('[data-start="' + start + '"]')!);
  cleanupWidgets();
  const restored = await mount(chosen);
  await vi.waitFor(() => expect(counter(restored.el)?.selectedServiceZoneId).toBe("shop"));
  cleanupWidgets();
  const changed = await mount(selection(["bar", "room"], "room"));
  await vi.waitFor(() => expect(counter(changed.el)?.selectedServiceZoneId).toBe("bar"));
  await vi.waitFor(() =>
    expect(counter(changed.el)?.shadowRoot?.querySelector("till-menu-browser")).toBeTruthy(),
  );
  cleanupWidgets();
  const limited = await mount(selection(["room"], "room"));
  await vi.waitFor(() => expect(counter(limited.el)?.selectedServiceZoneId).toBe("room"));
  expect(limited.api.listZoneOffers.mock.calls.map(([id]) => id)).toEqual(["room"]);
});

it("the device start choice does not make a sole counter the default when another joins", async () => {
  cleanUpOrderStart();
  const { el } = await mount(selection(["shop"], "shop"));
  const menu = await openTillMore(shell(el), "phone");
  await userEvent.click(menu.querySelector<HTMLElement>('[data-start="menu"]')!);
  cleanupWidgets();
  const next = await mount(selection(["bar", "shop", "room"], "room"));
  await vi.waitFor(() => expect(counter(next.el)?.selectedServiceZoneId).toBe("room"));
  shell(next.el).dispatchEvent(new CustomEvent("screen-select", { detail: { screen: "floor" } }));
  await vi.waitFor(() => expect(counter(next.el)).toBeNull());
  const settings = await openTillMore(shell(next.el), "phone");
  expect(
    settings.querySelector<HTMLElementTagNameMap["wt-menu-row"]>("[data-default-counter]")?.label,
  ).toBe("Ask each time");
});

it("the counter picker closes with This device and keeps the default Menu choice", async () => {
  localStorage.removeItem(startKey);
  cleanUpOrderStart();
  const { el } = await mount(selection(["bar", "shop"], "shop"));
  const menu = await openTillMore(shell(el), "phone");
  await userEvent.click(menu.querySelector<HTMLElement>("[data-default-counter]")!);
  const selected = () =>
    Array.from(
      menu.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
        "wt-choice-tile[data-counter-choice]",
      ),
      (tile) => tile.selected,
    );
  expect(selected()).toEqual([true, false, false]);
  expect(menu.querySelector("[data-start]")).toBeNull();
  await userEvent.click(menu.querySelector<HTMLElement>("[data-floor-layer-back]")!);
  expect(menu.querySelector("[data-start]")).toBeTruthy();
  await userEvent.click(menu.querySelector<HTMLElement>("[data-default-counter]")!);
  await userEvent.keyboard("{Escape}");
  const reopened = await openTillMore(shell(el), "phone");
  expect(reopened.querySelector("[data-counter-choice]")).toBeNull();
  await userEvent.click(reopened.querySelector<HTMLElement>("[data-default-counter]")!);
  await userEvent.click(reopened.querySelector<HTMLElement>('[data-counter-choice="shop"]')!);
  const tiles = reopened.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>("[data-start]");
  expect(Array.from(tiles, (tile) => tile.selected)).toEqual([false, true]);
  await userEvent.click(reopened.querySelector<HTMLElement>("[data-default-counter]")!);
  expect(reopened.querySelector('wt-choice-tile[data-counter-choice="shop"]')).toHaveProperty(
    "selected",
    true,
  );
});

it.each([
  ["menu", ["shop"]],
  ["floor", ["shop"]],
  ["menu", ["bar", "shop"]],
] as const)(
  "the device start choice returns to %s after sending a counter order with %j",
  async (start, zones) => {
    cleanUpOrderStart();
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const placeOrder = vi.fn().mockResolvedValue(undefined);
    const { el } = await mount(selection([...zones], "shop"), {
      parkOrder: vi.fn().mockResolvedValue({ orderNumber: 7, serviceMode: "ticket_then_pay" }),
      getKitchenNote: vi.fn(async (scope: unknown) => ({
        scope,
        note: null,
        revision: 0,
        ownerRevision: 0,
      })),
      placeOrder,
    });
    const menu = await openTillMore(shell(el), "phone");
    if (zones.length === 1) expect(menu.querySelector("[data-default-counter]")).toBeNull();
    await userEvent.click(menu.querySelector<HTMLElement>(`[data-start="${start}"]`)!);
    await userEvent.keyboard("{Escape}");
    const c = counter(el)!;
    c.openBasket("basket");
    c.store.addProduct(c.products[0]!, "1");
    const id = c.store.id;
    c.dispatchEvent(new CustomEvent("place-order", { bubbles: true, composed: true }));
    await vi.waitFor(() => expect(placeOrder).toHaveBeenCalledWith(id, null));
    await vi.waitFor(() => expect(c.store.id).not.toBe(id));
    expect(c.store.lines).toHaveLength(0);
    if (start === "floor") {
      await vi.waitFor(() =>
        expect(c.shadowRoot?.querySelector("till-counter-floor")).toBeTruthy(),
      );
      expect(c.selectedServiceZoneId).toBe("shop");
      return;
    }
    await vi.waitFor(() => expect(c.shadowRoot?.querySelector("till-menu-browser")).toBeTruthy());
    const foot = c.shadowRoot!.querySelector("[data-menu-foot]")!;
    await expect.poll(() => foot.checkVisibility(), { timeout: 1500 }).toBe(true);
    await slidIn(c.shadowRoot!.querySelector("[data-menu-sheet]")!);
    expect(el.shadowRoot!.querySelector("[data-submitted-toast][open]")).toBeNull();
  },
);

it.each(["Pay", "Send"])(
  "after %s without a saved counter Menu starts a blank order in the starting zone",
  async (action) => {
    cleanUpOrderStart();
    const { el } = await mount(selection(["bar", "shop", "room"], "room"), {
      recordSale: vi.fn().mockResolvedValue({ ...saleResult, total: "2.00" }),
      parkOrder: vi.fn().mockResolvedValue({ orderNumber: 7, serviceMode: "ticket_then_pay" }),
      getKitchenNote: vi.fn(async (scope: unknown) => ({
        scope,
        note: null,
        revision: 0,
        ownerRevision: 0,
      })),
      placeOrder: vi.fn().mockResolvedValue(undefined),
    });
    const menu = await openTillMore(shell(el), "phone");
    await userEvent.click(menu.querySelector<HTMLElement>('[data-start="menu"]')!);
    await userEvent.keyboard("{Escape}");
    const overview = await allZones(el);
    await userEvent.click(
      overview.querySelector<HTMLElement>('[data-floor-overview-counter="shop"]')!,
    );
    await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("shop"));
    const screen = counter(el)!;
    screen.openBasket("basket");
    screen.store.addProduct(screen.products[0]!, "1");
    const id = screen.store.id;
    expect(screen.store.lines).toHaveLength(1);
    if (action === "Pay") {
      emitOrder(screen, "confirm-payment", { method: "cash", amount: "2" });
      const done = () =>
        el
          .shadowRoot!.querySelector("till-settlement-document-dialog")
          ?.shadowRoot?.querySelector<HTMLElement>("[data-settlement-done]");
      await vi.waitFor(() => expect(done()).toBeTruthy());
      await userEvent.click(done()!);
    } else emitOrder(screen, "place-order");
    await vi.waitFor(() => expect(counter(el)!.store.id).not.toBe(id));
    await vi.waitFor(() => expect(counter(el)?.selectedServiceZoneId).toBe("room"));
    await vi.waitFor(() =>
      expect(counter(el)?.shadowRoot?.querySelector("till-menu-browser")).toBeTruthy(),
    );
    expect(counter(el)?.store.lines).toHaveLength(0);
  },
);

const startKey = "waitron.orderStart." + JSON.stringify([location.origin, "device"]);
it.each([390, 1180])("opens a new order at first sign-in at %i px", async (width) => {
  await pageAt(width, 820);
  onTestFinished(resetPage);
  localStorage.removeItem(startKey);
  for (const counters of [[], ["shop"], ["bar", "shop"]]) {
    const { el } = await mount(
      selection(["room", ...counters], "room"),
      {},
      { smallScreen: width === 390 },
    );
    await vi.waitFor(() =>
      expect(
        counter(el)?.shadowRoot?.querySelector("till-menu-browser"),
        JSON.stringify(counters),
      ).toBeTruthy(),
    );
    expect(counter(el)?.selectedServiceZoneId).toBe(counters.length === 1 ? "shop" : "room");
    cleanupWidgets();
  }
});

it.each(["bar", "shop"])(
  "a sole counter offers Custom item and sends straight to %s",
  async (zone) => {
    localStorage.removeItem(startKey);
    const placeOrder = vi.fn().mockResolvedValue(undefined);
    const { el } = await mount(
      selection([zone], zone),
      {
        parkOrder: vi
          .fn()
          .mockResolvedValue({ orderNumber: 7, serviceMode: zoneOffers(zone).context.serviceMode }),
        getKitchenNote: vi.fn(async (scope: unknown) => ({
          scope,
          note: null,
          revision: 0,
          ownerRevision: 0,
        })),
        placeOrder,
      },
      {},
      ["order.custom_item"],
    );
    await vi.waitFor(() => expect(counter(el)?.products.length).toBeGreaterThan(0));
    const screen = counter(el)!;
    await expect.element(page.getByText("Custom item", { exact: true })).toBeVisible();
    screen.store.addProduct(screen.products[0]!, "1");
    const id = screen.store.id;
    emitOrder(screen, "place-order");
    await vi.waitFor(() => expect(placeOrder).toHaveBeenCalledWith(id, null));
  },
);

it.each([["shop"], ["bar", "shop"]])(
  "empty phone Menu returns directly on a %s start",
  async (...zones) => {
    await pageAt(390, 844);
    onTestFinished(resetPage);
    localStorage.removeItem(startKey);
    const parkOrder = vi.fn();
    const { el } = await mount(
      selection(["room", ...zones], "room"),
      { parkOrder },
      { smallScreen: true },
    );
    const shop = zones.length === 1;
    await vi.waitFor(() =>
      expect(counter(el)?.shadowRoot?.querySelector("till-menu-switcher")).toBeTruthy(),
    );
    await slidIn(counter(el)!.shadowRoot!.querySelector("[data-menu-sheet]")!);
    const menuIndex = navigationGuardFor(window)!.position.index;
    const arrow = counter(el)!
      .shadowRoot!.querySelector("till-menu-switcher")!
      .shadowRoot!.querySelector(
        shop ? 'wt-icon-button[label="Back to Shop"]' : 'wt-icon-button[label="Back to All zones"]',
      );
    expect(arrow).not.toBeNull();
    await userEvent.click(arrow!);
    await vi.waitFor(() =>
      expect(
        shop
          ? counter(el)?.shadowRoot?.querySelector("till-counter-floor")
          : el.shadowRoot
              ?.querySelector("till-floor-screen")
              ?.shadowRoot?.querySelector('[data-floor-overview-counter="shop"]'),
      ).toBeTruthy(),
    );
    await expect.poll(() => location.pathname).not.toContain("/pane/");
    await expect.poll(() => navigationGuardFor(window)!.position.index).toBe(menuIndex - 2);
    expect(parkOrder).not.toHaveBeenCalled();
  },
);

it("the first room dish keeps the tiles still and the order arrow parks it under All zones", async () => {
  await pageAt(390, 844);
  onTestFinished(resetPage);
  localStorage.removeItem(startKey);
  const parkOrder = vi.fn().mockResolvedValue({ orderNumber: 51 });
  const { el } = await mount(
    selection(["room", "bar", "shop"], "room"),
    { parkOrder },
    { smallScreen: true },
  );
  await vi.waitFor(() =>
    expect(counter(el)?.shadowRoot?.querySelector("till-menu-switcher")).toBeTruthy(),
  );
  const root = counter(el)!.shadowRoot!;
  await slidIn(root.querySelector("[data-menu-sheet]")!);
  const arrow = () =>
    root
      .querySelector("till-menu-switcher")!
      .shadowRoot!.querySelector('wt-icon-button[label="Back to All zones"]');
  expect(arrow()).toBeTruthy();
  const tile = () => root.querySelector("till-menu-browser")!.shadowRoot!.querySelector(".name")!;
  const top = tile().getBoundingClientRect().top;
  await userEvent.click(tile());
  await expect.poll(arrow).toBeNull();
  expect(tile().getBoundingClientRect().top).toBe(top);
  await userEvent.click(root.querySelector("[data-menu-foot]")!);
  await page.getByRole("button", { name: "Back to All zones" }).click({ timeout: 2000 });
  await expect
    .poll(() =>
      el.shadowRoot
        ?.querySelector("till-floor-screen")
        ?.shadowRoot?.querySelector("[data-floor-overview]"),
    )
    .toBeTruthy();
  expect(parkOrder).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      unplaced: true,
      lines: [expect.objectContaining({ quantity: "1" })],
    }),
  );
});
