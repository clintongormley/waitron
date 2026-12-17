import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { answeredPartyAllergy } from "../test/answered-party-allergy.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import {
  adjustmentStubs,
  cleanupWidgets,
  draftServer,
  mountWidget,
  pageAt,
  resetPage,
  type DraftServer,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { TillApi } from "./api/client.js";
import { ServerRouter, withServerTarget } from "./api/server-router.js";
import type { FloorZone, PartyBill, TableState } from "./api/floor-api.js";
import type { TillFloorScreen } from "./screens/till-floor-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";

const locale = currentLocale();
let drafts: DraftServer;
beforeEach(() => {
  drafts = draftServer(() => ({ tabId: "wo-7", revision: 4, groups: [] }));
  drafts.bills.add("wo-7");
});
const initialUrl = location.href;
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale(locale);
  history.replaceState(null, "", initialUrl);
});

const room: FloorZone = {
  id: "z1",
  name: "Room",
  displayOrder: 0,
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
};

const freeTable: TableState = {
  id: "t1",
  label: "1",
  shortName: "1",
  zoneId: "z1",
  state: "free",
  condition: "free",
  hasOpenTab: false,
  pendingDeliveries: 0,
  pendingToServe: 0,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  signals: [],
  party: null,
};

const openTable: TableState = {
  ...freeTable,
  id: "t2",
  label: "2",
  shortName: "2",
  state: "open-tab",
  hasOpenTab: true,
  tabLineCount: 1,
  tabTotal: "3.00",
  pendingToServe: 1,
  party: {
    kitchenNote: { scope: { partyId: "v-2" }, note: null, revision: 0, ownerRevision: 3 },
    id: "v-2",
    revision: 3,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: "2",
    openingBillId: "wo-7",
    outstanding: "3.00",
    billCount: 1,
    tableIds: ["t2"],
    unsentDrafts: [],
    reminder: null,
  },
};

const openBill: PartyBill = {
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
};

/** `counter` puts a counter zone first, so the till opens on the counter and the Floor is a tap. */
function stubApi(over: Record<string, unknown>, counter = false) {
  return {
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
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(counter ? undefined : [], ["z1"])),
    listDefaultZoneOffers: vi.fn().mockRejectedValue({ code: "server.internal" }),
    listZoneOffers: vi.fn().mockRejectedValue({ code: "server.internal" }),
    setServiceZone: vi.fn(),
    listStaff: vi.fn().mockResolvedValue([]),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    listSentDepartmentTransfers: vi.fn().mockResolvedValue({ requests: [] }),
    getTablesState: vi.fn().mockResolvedValue([freeTable]),
    listZones: vi.fn().mockResolvedValue([room]),
    logout: vi.fn().mockResolvedValue(undefined),
    putLocale: vi.fn().mockResolvedValue(undefined),
    ...over,
  };
}

async function settle(el: HTMLElement & { updateComplete: Promise<boolean> }): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

const floorOf = (el: TillApp) => el.shadowRoot!.querySelector<TillFloorScreen>("till-floor-screen");
const noTables = (el: TillApp) => floorOf(el)?.shadowRoot?.querySelector("[data-floor-no-tables]");
const readFailed = (el: TillApp) =>
  floorOf(el)?.shadowRoot?.querySelector("[data-floor-read-failed]");
const noBox = (el: TillApp) =>
  floorOf(el)?.shadowRoot?.querySelector<HTMLElement>("wt-banner[data-no-box]");
const readStatus = (el: TillApp) =>
  floorOf(el)?.shadowRoot?.querySelector("[role=status][data-first-read-status]");
const drawn = (el: TillApp, id: string) =>
  floorOf(el)?.shadowRoot?.querySelector(`[data-table="${id}"]`);

const orderOf = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen");

function emit(source: Element, type: string, detail?: unknown): void {
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

async function signIn(api: Record<string, unknown>, smallScreen = false): Promise<TillApp> {
  setLocale("en-GB");
  const { el } = await mountWidget<TillApp>("till-app", {
    api: api as unknown as TillApi,
    smallScreen,
  });
  Object.assign(api, answeredPartyAllergy(el));
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  emit(el.shadowRoot!.querySelector("till-lock-screen")!, "logged-in", {
    personId: "person",
    displayName: "Ana",
    permissions: [],
    locale: "en-GB",
  });
  await settle(el);
  return el;
}

async function onFloor(api: Record<string, unknown>, smallScreen = false): Promise<TillApp> {
  const el = await signIn(api, smallScreen);
  await vi.waitFor(() => expect(floorOf(el)).not.toBeNull());
  await settle(el);
  return el;
}

it("says the zone has no tables when the first read answers none for it", async () => {
  const el = await onFloor(stubApi({ getTablesState: vi.fn().mockResolvedValue([]) }));

  expect(noTables(el)).toBeTruthy();
  expect(readFailed(el)).toBeNull();
});

it("says the read failed when the first tables read fails, and draws the tables once Retry answers", async () => {
  let failing = true;
  const getTablesState = vi.fn(async () => {
    if (failing) throw new TypeError("Failed to fetch");
    return [freeTable];
  });
  const el = await onFloor(stubApi({ getTablesState }), true);
  expect(noBox(el)?.getAttribute("message")).toBe("Can't reach the box.");
  expect(noTables(el)).toBeNull();

  failing = false;
  emit(noBox(el)!, "wt-banner-action");
  await settle(el);

  expect(drawn(el, "t1")).toBeTruthy();
  expect(noBox(el)).toBeNull();
  expect(readFailed(el)).toBeNull();
  expect(noTables(el)).toBeNull();
});

it("uses the generic refusal when the first Floor read returns an unknown failure", async () => {
  const fetchTables = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ error: { code: "server.internal" } }, { status: 500 }))
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValue(Response.json([freeTable]));
  const client = new TillApi("", fetchTables);
  const el = await onFloor(stubApi({ getTablesState: client.getTablesState.bind(client) }), true);
  const retry = () => floorOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-floor-retry]");

  expect(readFailed(el)?.textContent?.trim()).toBe("Request unsuccessful, please try again.");
  expect(retry()?.textContent?.trim()).toBe("Try again");
  expect(noTables(el)).toBeNull();

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  emit(floorOf(el)!, "floor-refresh", { poll: true });
  await vi.advanceTimersByTimeAsync(15_000);
  vi.useRealTimers();
  await settle(el);
  expect(fetchTables).toHaveBeenCalledTimes(2);
  expect(readFailed(el)?.textContent?.trim()).toBe("Request unsuccessful, please try again.");

  retry()!.click();
  await vi.waitFor(() => expect(drawn(el, "t1")).toBeTruthy());
  expect(readFailed(el)).toBeNull();
});

it("names the unreachable box when the Floor router finds none answering", async () => {
  const fetchBox = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch"));
  const router = new ServerRouter({
    origin: location.origin,
    fetchImpl: fetchBox,
    storage: { getItem: () => null, setItem: () => {} },
  });
  await router.probeNow();
  expect(router.refusesNewRequests).toBe(true);
  const client = new TillApi("", withServerTarget(fetchBox, router));
  const el = await onFloor(stubApi({ getTablesState: client.getTablesState.bind(client) }), true);

  expect(noBox(el)?.getAttribute("message")).toBe("Can't reach the box.");
  expect(fetchBox).not.toHaveBeenCalledWith(
    expect.stringContaining("/api/tables/state"),
    expect.anything(),
  );
});

it("shows the last Floor with the connection refusal after the read following a move fails", async () => {
  const getTablesState = vi
    .fn()
    .mockResolvedValueOnce([openTable])
    .mockRejectedValue(new TypeError("Failed to fetch"));
  const moveGuests = vi.fn().mockResolvedValue({ partyId: "v-2", billIds: ["wo-7"] });
  const api = stubApi(
    {
      getTablesState,
      getPartyBills: vi.fn().mockResolvedValue([openBill]),
      listZoneOffers: vi.fn().mockResolvedValue({
        service: {
          open: true,
          zoneOpen: true,
          periodName: null,
          periodOccurrenceKey: null,
          keepOpen: null,
          closedZoneName: null,
        },
        context: {
          departmentName: "Restaurant",
          zoneId: "z1",
          departmentId: "department-default",
          serviceMode: "prepay",
        },
        defaultMenuId: null,
        menus: [],
        offers: [],
      }),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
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
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [], printProblems: [] }),
      moveGuests,
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
      ...adjustmentStubs(),
    },
    true,
  );
  const el = await signIn(api);
  emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
  await vi.waitFor(() => expect(drawn(el, "t2")).toBeTruthy());
  emit(floorOf(el)!, "open-table", { tableId: "t2", seated: true });
  await settle(el);
  await vi.waitFor(() => expect(orderOf(el)).not.toBeNull());
  const order = orderOf(el)!;
  emit(order, "move-guests", { toTableId: "t9" });
  await settle(el);
  expect(moveGuests).toHaveBeenCalledOnce();

  emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
  await vi.waitFor(() => expect(floorOf(el)).not.toBeNull());
  await settle(el);

  expect(drawn(el, "t2")).toBeTruthy();
  expect(noTables(el)).toBeNull();
  expect(readFailed(el)?.textContent ?? "").toContain("Can't reach the box.");
});

it("keeps saying the zone has no tables when a later poll fails", async () => {
  const getTablesState = vi
    .fn()
    .mockResolvedValueOnce([])
    .mockRejectedValue(new TypeError("Failed to fetch"));
  const el = await onFloor(stubApi({ getTablesState }));
  expect(noTables(el)).toBeTruthy();

  emit(floorOf(el)!, "floor-refresh", { poll: true });
  await settle(el);

  expect(getTablesState).toHaveBeenCalledTimes(2);
  expect(noTables(el)).toBeTruthy();
  expect(readFailed(el)?.textContent ?? "").toContain("Can't reach the box.");
});

it("keeps the last Floor and its read time when a later poll gets no answer", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 7, 21, 40));
  let answer!: (tables: TableState[]) => void;
  const recovery = new Promise<TableState[]>((resolve) => (answer = resolve));
  const getTablesState = vi
    .fn()
    .mockResolvedValueOnce([freeTable])
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockReturnValue(recovery);
  const el = await onFloor(stubApi({ getTablesState }));
  expect(drawn(el, "t1")).toBeTruthy();

  vi.setSystemTime(new Date(2026, 11, 7, 21, 42));
  emit(floorOf(el)!, "floor-refresh", { poll: true });
  await settle(el);

  expect(getTablesState).toHaveBeenCalledTimes(2);
  expect(drawn(el, "t1")).toBeTruthy();
  expect(readFailed(el)?.textContent ?? "").toContain("Showing the tables as they were at 21:40.");
  expect(noTables(el)).toBeNull();

  const retry = floorOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-floor-retry]")!;
  retry.click();
  retry.click();
  await settle(el);
  expect(getTablesState).toHaveBeenCalledTimes(3);
  expect(retry.hasAttribute("loading")).toBe(true);
  answer([openTable]);
  await vi.waitFor(() => expect(drawn(el, "t2")).toBeTruthy());
  expect(drawn(el, "t1")).toBeNull();
  expect(readFailed(el)).toBeNull();
});

it("keeps a loaded Floor usable when a tables poll gets an HTTP refusal", async () => {
  const fetchTables = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([freeTable]))
    .mockResolvedValueOnce(Response.json({ error: { code: "server.internal" } }, { status: 500 }));
  const client = new TillApi("", fetchTables);
  const el = await onFloor(stubApi({ getTablesState: client.getTablesState.bind(client) }));

  emit(floorOf(el)!, "floor-refresh", { poll: true });
  await settle(el);

  expect(fetchTables).toHaveBeenCalledTimes(2);
  expect(drawn(el, "t1")?.closest("[inert]")).toBeNull();
  expect(readFailed(el)).toBeNull();
  expect(floorOf(el)!.floorReadFailed).toBe(true);
});

it("shows the stale Floor when a tables poll reaches its deadline", async () => {
  const getTablesState = vi
    .fn<(options?: { signal: AbortSignal }) => Promise<TableState[]>>()
    .mockResolvedValueOnce([freeTable])
    .mockImplementationOnce(
      (options) =>
        new Promise((_, reject) => {
          const signal = options!.signal;
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        }),
    );
  const el = await onFloor(stubApi({ getTablesState }));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  emit(floorOf(el)!, "floor-refresh", { poll: true });
  await vi.advanceTimersByTimeAsync(25_000);
  vi.useRealTimers();
  await settle(el);

  expect(drawn(el, "t1")).toBeTruthy();
  expect(readFailed(el)?.textContent ?? "").toContain("Can't reach the box.");
});

it("blocks opening an unsent order while the Floor is stale", async ({ onTestFinished }) => {
  onTestFinished(resetPage);
  await pageAt(1280, 800);
  const table: TableState = {
    ...openTable,
    party: {
      ...openTable.party!,
      unsentDrafts: [
        {
          billId: "wo-7",
          billNumber: 1,
          ownerId: "person",
          ownerName: "Ana",
          lineCount: 1,
          savedAt: "2026-12-07T21:40:00Z",
        },
      ],
    },
  };
  const getTablesState = vi
    .fn()
    .mockResolvedValueOnce([table])
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue([table]);
  const el = await onFloor(stubApi({ getTablesState }), true);
  const row = () =>
    floorOf(el)!.shadowRoot!.querySelector<HTMLButtonElement>('[data-job-table="t2"] button')!;
  await vi.waitFor(() => expect(row()).toBeTruthy());
  const opened = vi.fn();
  floorOf(el)!.addEventListener("open-table", opened);

  emit(floorOf(el)!, "floor-refresh", { poll: true });
  await settle(el);
  row().focus();
  expect(floorOf(el)!.shadowRoot!.activeElement).toBe(row());
  expect(row().getAttribute("aria-disabled")).toBe("true");
  await userEvent.keyboard("{Enter}");
  expect(opened).not.toHaveBeenCalled();

  emit(floorOf(el)!, "floor-refresh", { poll: true });
  await settle(el);
  row().focus();
  await userEvent.keyboard("{Enter}");
  expect(opened).toHaveBeenCalledOnce();
});

it("keeps a fresher Floor usable after an older poll fails", async () => {
  let loseAnswer!: (error: Error) => void;
  const getTablesState = vi
    .fn()
    .mockResolvedValueOnce([freeTable])
    .mockImplementationOnce(() => new Promise((_, reject) => (loseAnswer = reject)))
    .mockResolvedValue([openTable]);
  const el = await onFloor(stubApi({ getTablesState }));

  emit(floorOf(el)!, "floor-refresh", { poll: true });
  emit(floorOf(el)!, "floor-refresh");
  await vi.waitFor(() => expect(drawn(el, "t2")).toBeTruthy());
  loseAnswer(new TypeError("Failed to fetch"));
  await settle(el);

  expect(drawn(el, "t2")?.closest("[inert]")).toBeNull();
  expect(readFailed(el)).toBeNull();
});

it("retries a slow Floor with fresh tables and zones, ignoring the old answers", async () => {
  let oldTables!: (tables: TableState[]) => void;
  let oldZones!: (zones: FloorZone[]) => void;
  const getTablesState = vi
    .fn<(options?: { signal?: AbortSignal }) => Promise<TableState[]>>()
    .mockImplementationOnce(() => new Promise((resolve) => (oldTables = resolve)))
    .mockResolvedValue([freeTable]);
  const listZones = vi
    .fn<(options?: { signal?: AbortSignal }) => Promise<FloorZone[]>>()
    .mockImplementationOnce(() => new Promise((resolve) => (oldZones = resolve)))
    .mockResolvedValue([room]);
  const el = await signIn(stubApi({ getTablesState, listZones }, true));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
  await vi.advanceTimersByTimeAsync(0);
  await el.updateComplete;

  emit(floorOf(el)!, "floor-refresh", { poll: true });
  await vi.advanceTimersByTimeAsync(15_000);
  vi.useRealTimers();
  await settle(el);

  expect(getTablesState).toHaveBeenCalledOnce();
  expect(listZones).toHaveBeenCalledOnce();
  expect(getTablesState.mock.calls[0]?.[0]?.signal?.aborted).toBe(false);
  expect(listZones.mock.calls[0]?.[0]?.signal?.aborted).toBe(false);
  expect(readStatus(el)?.textContent?.trim()).toBe("Still waiting for the box…");
  expect(noTables(el)).toBeNull();

  floorOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-floor-retry]")!.click();
  await vi.waitFor(() => expect(drawn(el, "t1")).toBeTruthy());
  expect(getTablesState.mock.calls[0]?.[0]?.signal?.aborted).toBe(true);
  expect(listZones.mock.calls[0]?.[0]?.signal?.aborted).toBe(true);
  oldTables([openTable]);
  oldZones([{ ...room, name: "Old room" }]);
  await settle(el);

  expect(getTablesState).toHaveBeenCalledTimes(2);
  expect(listZones).toHaveBeenCalledTimes(2);
  expect(floorOf(el)!.zones).toEqual([room]);
  expect(drawn(el, "t1")).toBeTruthy();
  expect(drawn(el, "t2")).toBeNull();
  expect(readFailed(el)).toBeNull();
});

it("lets a poll recover the first Floor after its outstanding requests reach the poll limit", async () => {
  const getTablesState = vi
    .fn<(options?: { signal?: AbortSignal }) => Promise<TableState[]>>()
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValue([freeTable]);
  const listZones = vi
    .fn<(options?: { signal?: AbortSignal }) => Promise<FloorZone[]>>()
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValue([room]);
  const el = await signIn(stubApi({ getTablesState, listZones }, true));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
  await vi.advanceTimersByTimeAsync(25_000);
  vi.useRealTimers();

  expect(getTablesState.mock.calls[0]?.[0]?.signal?.aborted).toBe(true);
  expect(listZones.mock.calls[0]?.[0]?.signal?.aborted).toBe(true);
  expect(readStatus(el)?.textContent?.trim()).toBe("Still waiting for the box…");
  expect(floorOf(el)!.shadowRoot!.querySelector("[data-floor-retry]")?.textContent?.trim()).toBe(
    "Try again",
  );
  emit(floorOf(el)!, "floor-refresh", { poll: true });
  await vi.waitFor(() => expect(drawn(el, "t1")).toBeTruthy());
  expect(getTablesState).toHaveBeenCalledTimes(2);
  expect(listZones).toHaveBeenCalledTimes(2);
});

it("shows the Floor after sign-in while its first tables read is still out", async () => {
  let answer!: (tables: TableState[]) => void;
  const getTablesState = vi.fn(
    () =>
      new Promise<TableState[]>((resolve) => {
        answer = resolve;
      }),
  );
  const el = await signIn(stubApi({ getTablesState }));

  expect(floorOf(el)).toBeTruthy();
  expect(getTablesState).toHaveBeenCalledOnce();
  expect(noTables(el)).toBeNull();
  expect(readFailed(el)).toBeNull();
  await vi.waitFor(() =>
    expect(floorOf(el)?.shadowRoot?.querySelector("wt-placeholder")).toBeTruthy(),
  );

  answer([freeTable]);
  await settle(el);
  expect(drawn(el, "t1")).toBeTruthy();
});

it("opens the Floor frame as soon as the PIN is accepted while device zones wait", async () => {
  const getDeviceZones = vi.fn(() => new Promise(() => {}));
  const api = stubApi({ getDeviceZones });
  const el = await signIn(api, true);

  expect(floorOf(el)).toBeTruthy();
  expect(el.shadowRoot!.querySelector("till-lock-screen")).toBeNull();
  await vi.waitFor(() =>
    expect(floorOf(el)?.shadowRoot?.querySelector("wt-placeholder")).toBeTruthy(),
  );
  expect(drawn(el, "t1")).toBeNull();
});

it("keeps a fixed till's frame neutral until its starting zone answers", async ({
  onTestFinished,
}) => {
  onTestFinished(resetPage);
  await pageAt(700, 390);
  let answer!: (zones: ReturnType<typeof deviceZonesFixture>) => void;
  const getDeviceZones = vi.fn(() => new Promise((resolve) => (answer = resolve)));
  const el = await signIn(stubApi({ getDeviceZones }, true));
  const shell = () => el.shadowRoot!.querySelector("till-shell");
  expect(shell()?.activeScreen).toBeUndefined();
  expect(floorOf(el)).toBeNull();
  await vi.waitFor(() => {
    const body = shell()!.shadowRoot!.querySelector("main")!.getBoundingClientRect();
    const card = shell()!.querySelector(".first-floor-read-tables");
    expect(card?.querySelectorAll("wt-placeholder")).toHaveLength(8);
    expect(card?.getBoundingClientRect().height ?? 0).toBeGreaterThan(body.height / 2);
    const footer = shell()!.shadowRoot!.querySelector("footer")?.getBoundingClientRect();
    expect(footer?.top).toBeGreaterThanOrEqual(body.bottom);
  });
  answer(deviceZonesFixture(undefined, ["z1"]));
  await vi.waitFor(() => expect(shell()?.activeScreen).toBe("counter"));
});

it("shows Counter menu placeholders while the first offers read waits", async () => {
  const listDefaultZoneOffers = vi.fn(() => new Promise(() => {}));
  const el = await signIn(stubApi({ listDefaultZoneOffers }, true));
  const browser = () => el.shadowRoot!.querySelector("till-menu-browser");

  expect(el.shadowRoot!.querySelector("till-lock-screen")).toBeNull();
  await vi.waitFor(() =>
    expect(browser()?.shadowRoot?.querySelectorAll("wt-placeholder").length).toBeGreaterThan(1),
  );
  expect(browser()?.shadowRoot?.querySelector("button")).toBeNull();
});

it("shows the known Floor zone and keeps the view control quiet until tables arrive", async ({
  onTestFinished,
}) => {
  onTestFinished(resetPage);
  await pageAt(390, 844);
  const selection = deviceZonesFixture([], ["z1"]);
  const getDeviceZones = vi.fn().mockResolvedValue({
    ...selection,
    zones: selection.zones.map((zone) => ({ ...zone, name: "Dining room" })),
  });
  const el = await signIn(
    stubApi({
      getDeviceZones,
      getTablesState: vi.fn(() => new Promise(() => {})),
    }),
  );
  const footer = el.shadowRoot!.querySelector("till-shell")!.shadowRoot!;
  await vi.waitFor(() =>
    expect(footer.querySelector("[data-floor-zone-chooser]")?.getAttribute("label")).toBe(
      "Dining room",
    ),
  );
  const view = footer.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-view-toggle]");

  const zone = footer.querySelector("[data-floor-zone-chooser]")!;
  expect(getComputedStyle(zone.shadowRoot!.querySelector('[part="trigger"]')!).fontSize).toBe(
    "16px",
  );
  expect(view?.textContent).toContain("List");
  expect(view?.disabled).toBe(true);
});

it("shows the last Floor zone and its untappable table shapes before the box answers", async ({
  onTestFinished,
}) => {
  onTestFinished(resetPage);
  await pageAt(390, 844);
  const deviceId = "device-with-a-saved-floor";
  const memoryKeys = ["floor-plan", "floor-zone"].map(
    (name) => `waitron.${name}.${JSON.stringify([location.origin, deviceId])}`,
  );
  const [memoryKey] = memoryKeys;
  for (const key of memoryKeys) localStorage.removeItem(key);
  const getDeviceIdentity = vi.fn().mockResolvedValue({
    deviceId,
    name: "Till",
    formFactor: "pos",
    profileId: "profile",
  });
  const placed = (x: number, label: string) => ({
    ...freeTable,
    id: `table-${x}`,
    label,
    zoneId: "terrace",
    today: {
      placement: { x, y: 2, width: 4, height: 4, shape: "round", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
    },
  });
  try {
    const first = await onFloor(
      stubApi({
        getDeviceIdentity,
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1", "terrace"])),
        listZones: vi
          .fn()
          .mockResolvedValue([room, { ...room, id: "terrace", name: "Terrace", displayOrder: 1 }]),
        getTablesState: vi.fn().mockResolvedValue([placed(1, "Window"), placed(9, "Wall")]),
      }),
      true,
    );
    const firstShell = first.shadowRoot!.querySelector("till-shell")!.shadowRoot!;
    const terrace = () =>
      firstShell.querySelector<HTMLButtonElement>('[data-floor-zone="terrace"]');
    await vi.waitFor(() => expect(terrace()).toBeTruthy());
    terrace()!.click();
    await vi.waitFor(() => expect(location.pathname).toMatch(/\/zone\/terrace$/u));
    first.remove();
    history.replaceState(null, "", initialUrl);
    const el = await signIn(
      stubApi({ getDeviceIdentity, getDeviceZones: vi.fn(() => new Promise(() => {})) }),
      true,
    );
    const map = () => floorOf(el)?.shadowRoot?.querySelector("wt-floor-map");
    const shapes = () => [...(map()?.shadowRoot?.querySelectorAll("wt-placeholder") ?? [])];
    await vi.waitFor(() => expect(shapes()).toHaveLength(2));
    const shell = el.shadowRoot!.querySelector("till-shell")!.shadowRoot!;
    expect(shell.querySelector("[data-floor-zone-chooser]")?.getAttribute("label")).toBe("Terrace");

    await vi.waitFor(() => {
      const [left, right] = shapes().map((shape) => shape.getBoundingClientRect());
      const mapRect = map()!.getBoundingClientRect();
      expect(left!.width, `map ${mapRect.width} × ${mapRect.height}`).toBeGreaterThan(0);
      expect(right!.left - left!.left).toBeGreaterThan(left!.width);
      expect(right!.top).toBe(left!.top);
    });
    expect(map()?.shadowRoot?.querySelector("button")).toBeNull();
    expect(map()?.shadowRoot?.textContent).not.toContain("Window");
    expect(localStorage.getItem(memoryKey!)).not.toContain("Window");
  } finally {
    for (const key of memoryKeys) localStorage.removeItem(key);
  }
});

it("loads the next operator's Floor while its first reply waits", async () => {
  const getTablesState = vi
    .fn<() => Promise<TableState[]>>()
    .mockResolvedValueOnce([freeTable])
    .mockImplementationOnce(() => new Promise(() => {}));
  const el = await onFloor(stubApi({ getTablesState }));
  expect(drawn(el, "t1")).toBeTruthy();

  emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).toBeTruthy());
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  emit(el.shadowRoot!.querySelector("till-lock-screen")!, "logged-in", {
    personId: "next-person",
    displayName: "Bea",
    permissions: [],
    locale: "en-GB",
  });
  await vi.advanceTimersByTimeAsync(15_000);
  vi.useRealTimers();
  await settle(el);

  expect(getTablesState).toHaveBeenCalledTimes(2);
  expect(readStatus(el)?.textContent?.trim()).toBe("Still waiting for the box…");
  expect(drawn(el, "t1")).toBeNull();
});

it("starts a fresh first Floor read when staff leave for Counter and return", async () => {
  const getTablesState = vi
    .fn<(options?: { signal?: AbortSignal }) => Promise<TableState[]>>()
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValue([freeTable]);
  const el = await signIn(stubApi({ getTablesState }, true));
  const shell = el.shadowRoot!.querySelector("till-shell")!;
  emit(shell, "screen-select", { screen: "floor" });
  await vi.waitFor(() => expect(getTablesState).toHaveBeenCalledOnce());

  emit(shell, "screen-select", { screen: "counter" });
  await vi.waitFor(() => expect(floorOf(el)).toBeNull());
  expect(getTablesState.mock.calls[0]?.[0]?.signal?.aborted).toBe(true);

  emit(shell, "screen-select", { screen: "floor" });
  await vi.waitFor(() => expect(drawn(el, "t1")).toBeTruthy());
  expect(getTablesState).toHaveBeenCalledTimes(2);
});
