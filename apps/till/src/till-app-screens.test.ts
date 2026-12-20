import { sheetRefusal } from "./widgets/test-helpers.js";
import {
  coffeeName,
  spanishLocaleLabel,
  frenchLocaleLabel,
  spanishSandwichForCustomer,
  spanishBeerForCustomer,
  spanishCocktailsMenu,
} from "../test/i18n/till-app-text.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { appRefusal, appText } from "../test/order-refusal.js";
import { pageEntry, pushedPaths, settledAt } from "../test/window-back.js";
import { balanceOf, choosePayMethod, handBackGuestBill } from "../test/bill-pay-app.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { navigationGuardFor } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { type WtInput } from "@waitron/ui";
import { menuBoxName, menuBoxRows, openMenuBox } from "./widgets/menu-switcher.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import {
  cancellationStubs,
  cancelThroughSheet,
  mountWidget,
  resetPage,
  startCounterBasket,
  type DraftServer,
} from "./widgets/test-helpers.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import { TillApp } from "./till-app.js";
import { nextFloorMoment } from "./state/floor-today.js";
import { diag } from "./diagnostics.js";
import { currentLocale, fill, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillFloorScreen } from "./screens/till-floor-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { FormFactor, CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { FloorZone, PartyBill, TableState } from "./api/floor-api.js";
import type { TabLine } from "./api/kitchen-api.js";
import type { ServiceZoneSummary, TillProduct, ZoneOffers } from "./api/menu-api.js";
import { DEVICE_LOCALE, DEV_DEVICE_STORAGE_KEY } from "./api/dev-device.js";
import {
  coffee,
  counter,
  counterBody,
  currentApi,
  defaultMenu,
  defaultStation,
  drafts,
  emit,
  fakeSessionActivity,
  fixtureOffers,
  flush,
  lock,
  mountApp,
  openMore,
  saleResult,
  schedule,
  setCurrentApi,
  shell,
  stubApi,
  tenderPay,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import {
  alertShown,
  DISH_NAMES,
  floorZone,
  freeTable,
  openTable,
  phoneFormFactor,
  stationScreen,
  kdsFormFactor,
  ticket,
  closeTicket,
  selectTab,
  floor,
  station,
  enrolScreen,
  chooser,
  tableOrder,
  openCounterFloor,
  toTableOrder,
  zonesWithoutNamedStart,
  holdMenu,
} from "../test/till-app-shared.js";

const smallPartyBill: PartyBill = {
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
  total: "12.00",
  outstanding: "12.00",
  hasPayments: false,
  receiptAvailable: false,
};

type SubmitArgs = Parameters<DraftServer["apply"]>;
/** A draft submission the server takes, answering `value` about the groups it placed. */
const answering = (value: object) =>
  vi.fn(async (...args: SubmitArgs) => ({ ...drafts.apply(...args), ...value }));
/** Rings a coffee into the open table's draft, with the course `courseId` when given, and gives the
 * `submit-draft` a confirmed preview sends for it as one group released `release`. */
async function ringCoffee(
  el: TillApp,
  screen: TillTableOrderScreen,
  release: "fire" | "hold" = "fire",
  courseId?: string,
) {
  const store = screen.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!.store;
  store.addProduct(
    {
      id: "cafe",
      menuId: "cat-default",
      menuItemId: "menu-item-cafe-0",
      name: coffeeName,
      pricingUnit: "each",
      unitPrice: "1.50",
      category: null,
      allergens: null,
    },
    "1",
  );
  if (courseId !== undefined) store.setLineCourse(0, courseId);
  await flush(el);
  return {
    lines: [
      {
        menuItemId: "menu-item-cafe-0",
        quantity: "1",
        ...(courseId === undefined ? {} : { courseId }),
      },
    ],
    groups: [{ release, lineIndexes: [0] }],
    store,
    sent: store.lines,
  };
}

/** A promise the test answers when it chooses. */
function deferredTables(): {
  promise: Promise<TableState[]>;
  resolve: (value: TableState[]) => void;
} {
  let resolve!: (value: TableState[]) => void;
  const promise = new Promise<TableState[]>((done) => (resolve = done));
  return { promise, resolve };
}

describe("till-app", () => {
  it("session activity: a handheld + 300s boot configures the controller; logout stops it", async () => {
    const sa = fakeSessionActivity();
    const api = stubApi({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, formFactor: phoneFormFactor, inactivityTimeoutSeconds: 300 }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "h1",
        name: "Phone 1",
        formFactor: "pos",
      }),
    });
    setCurrentApi(api);
    const { el } = await mountWidget<TillApp>("till-app", {
      api,
      smallScreen: true,
      sessionActivity: sa as never,
    });
    await flush(el);

    // The controller is started on connect and configured once boot resolves the device kind + timeout.
    expect(sa.start).toHaveBeenCalled();
    expect(sa.configure).toHaveBeenCalled();
    expect(sa.configure.mock.calls.at(-1)![0]).toMatchObject({
      loggedIn: false,
      kind: "pos",
      timeoutSeconds: 300,
    });

    // Login → the same handheld kind + timeout, now logged in (wake lock + idle timer engage).
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    expect(sa.configure.mock.calls.at(-1)![0]).toMatchObject({
      loggedIn: true,
      kind: "pos",
      timeoutSeconds: 300,
    });

    // Logout → reconfigured as not-logged-in: the controller releases the lock and cancels the timer.
    emit(shell(el)!, "logout");
    await flush(el);
    expect(currentApi.logout).toHaveBeenCalledOnce();
    expect(sa.configure.mock.calls.at(-1)![0]).toMatchObject({
      loggedIn: false,
      kind: "pos",
      timeoutSeconds: 300,
    });
  });

  it("session activity: a KDS boot configures the controller as a kds_station", async () => {
    const sa = fakeSessionActivity();
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: kdsFormFactor, capabilities: [] }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "kds1",
        name: "Pass",
        formFactor: "kds",
        kitchenScreens: [stationScreen],
      }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Cocina",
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
          },
        ],
      }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api, sessionActivity: sa as never });
    await flush(el);
    // A KDS never logs in — it is configured as a kds_station (which holds the wake lock while active).
    expect(sa.configure.mock.calls.at(-1)![0]).toMatchObject({
      loggedIn: false,
      kind: "kds_station",
    });
  });

  it("session activity: with no injected controller, a logout still reaches the lock screen", async () => {
    // No injected sessionActivity → the app builds a real SessionActivity.
    const { el } = await mountApp();
    const c = await toCounter(el);
    emit(c, "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
  });

  it("idle expiry locks locally even when api.logout() rejects (offline failover — C2)", async () => {
    // The exact failover case: the device is offline, so `api.logout()` REJECTS. The device must still
    // end logged-out and locked — the local lock must not depend on the server call.
    const sa = fakeSessionActivity();
    const logout = vi.fn().mockRejectedValue(new Error("offline"));
    const api = stubApi({ logout });
    setCurrentApi(api);
    const { el } = await mountWidget<TillApp>("till-app", { api, sessionActivity: sa as never });
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    expect(lock(el)).toBeNull(); // on the counter, logged in

    // Fire the idle callback the app handed the controller — the controller's onIdle IS the app's
    // drop-and-lock (`#onIdle` → `#onLogout`).
    const lastConfig = sa.configure.mock.calls.at(-1)![0] as { onIdle: () => void };
    lastConfig.onIdle();
    await flush(el);

    // The server logout was ATTEMPTED (best-effort)…
    expect(logout).toHaveBeenCalledOnce();
    // …but the rejection never left the till unlocked: back on the lock screen, operator cleared, and
    // the controller reconfigured to loggedIn:false (wake lock released, idle timer cancelled).
    expect(lock(el)).not.toBeNull();
    expect(counter(el)).toBeNull();
    expect(sa.configure.mock.calls.at(-1)![0]).toMatchObject({ loggedIn: false });
  });

  it("records a nav event on the shared diagnostics trail when the screen changes", async () => {
    const { el } = await mountApp({
      listMyShifts: vi.fn().mockResolvedValue([]),
      listMySwaps: vi.fn().mockResolvedValue([]),
      listMyAbsences: vi.fn().mockResolvedValue([]),
    });
    const c = await toCounter(el);
    // `diag` is a MODULE SINGLETON with a bounded buffer shared across every test. Read the latest
    // matching event because appending at capacity leaves the snapshot length unchanged.
    emit(c, "show-schedule");
    await flush(el);
    const nav = diag
      .snapshot()
      .slice()
      .reverse()
      .find((e) => e.event === "nav");
    expect(nav?.fields.screen).toBe("schedule");
  });

  describe("the profile's starting screen", () => {
    const rosterApi = {
      listMyShifts: vi.fn().mockResolvedValue([]),
      listMySwaps: vi.fn().mockResolvedValue([]),
      listMyAbsences: vi.fn().mockResolvedValue([]),
    };

    it("opens at sign-in, over the fixed home screen", async () => {
      const { el } = await mountApp({
        ...rosterApi,
        getTill: vi.fn().mockResolvedValue({ ...till, startingScreen: "show-schedule" }),
      });
      await toCounter(el);
      expect(schedule(el)).not.toBeNull();
      expect(counter(el)).not.toBeNull();
    });

    it("opens nothing when the profile no longer shows that screen", async () => {
      const { el } = await mountApp({
        ...rosterApi,
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[],
          startingScreen: "show-schedule",
        }),
      });
      await toCounter(el);
      expect(schedule(el)).toBeNull();
      expect(counter(el)).not.toBeNull();
    });

    it("opens Schedule over fixed Counter at sign-in", async () => {
      const withScheduleTab = { formFactor: "pos" as const };
      const { el } = await mountApp({
        ...rosterApi,
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: withScheduleTab.formFactor,
          startingScreen: "show-schedule",
        }),
      });
      await toCounter(el);
      expect(shell(el)!.activeScreen).toBe("counter");
      expect(schedule(el)).not.toBeNull();
    });

    it("opens the starting view in the sign-in history entry", async () => {
      const withScheduleTab = { formFactor: "pos" as const };
      history.replaceState(null, "", "/");
      const { el } = await mountApp({
        ...rosterApi,
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: withScheduleTab.formFactor,
          startingScreen: "show-schedule",
        }),
      });
      await flush(el);
      const push = vi.spyOn(history, "pushState");
      try {
        await toCounter(el, false);
        expect(shell(el)!.activeScreen).toBe("counter");
        expect(schedule(el)).not.toBeNull();
        expect(push).not.toHaveBeenCalled();
      } finally {
        push.mockRestore();
      }
    });

    it("opens again for the next person after a logout", async () => {
      const { el } = await mountApp({
        ...rosterApi,
        getTill: vi.fn().mockResolvedValue({ ...till, startingScreen: "show-schedule" }),
      });
      // No basket: the Counter is inert under the Schedule, so nobody can press New order there.
      await toCounter(el, false);
      emit(schedule(el)!, "back-to-counter");
      await flush(el);
      expect(schedule(el)).toBeNull();
      expect(location.pathname).toBe("/app/tabs/counter");
      emit(shell(el)!, "logout");
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
      await flush(el);
      expect(schedule(el)).not.toBeNull();
    });
  });

  it("show-schedule shows the schedule screen (basket preserved) and threads the roster + operator id", async () => {
    const { el } = await mountApp({
      listMyShifts: vi.fn().mockResolvedValue([]),
      listMySwaps: vi.fn().mockResolvedValue([]),
      listMyAbsences: vi.fn().mockResolvedValue([]),
    });
    const c = await toCounter(el);
    const store = c.store;
    store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "show-schedule");
    await flush(el);

    expect(schedule(el)).not.toBeNull();
    // On the shell the schedule is a DRILL overlaying the still-mounted counter tab.
    expect(counter(el)).not.toBeNull();
    expect(store.lines).toHaveLength(1);
    expect(schedule(el)!.operatorPersonId).toBe("p1");
    expect(schedule(el)!.staff).toEqual([{ personId: "p1", displayName: "Ana" }]);
  });

  it("back-to-counter returns to the counter with the basket intact after a schedule round trip", async () => {
    const { el } = await mountApp({
      listMyShifts: vi.fn().mockResolvedValue([]),
      listMySwaps: vi.fn().mockResolvedValue([]),
      listMyAbsences: vi.fn().mockResolvedValue([]),
    });
    const c = await toCounter(el);
    const store = c.store;
    store.addProduct(coffee, "2");
    store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "show-schedule");
    await flush(el);
    expect(schedule(el)).not.toBeNull();

    emit(schedule(el)!, "back-to-counter");
    await flush(el);

    expect(counter(el)).not.toBeNull();
    expect(schedule(el)).toBeNull();
    // The basket survives the whole counter → schedule → counter round trip.
    expect(store.lines).toHaveLength(2);
    expect(store.lines[0]!.product).toBe(coffee);
  });

  describe("live floor", () => {
    it("selecting Floor parks the basket and shows the zones and occupied tables", async () => {
      const { el } = await mountApp({
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      const c = await toCounter(el);
      const store = c.store;
      store.addProduct(coffee, "2");
      await el.updateComplete;

      selectTab(el, "floor");
      await flush(el);

      expect(floor(el)).not.toBeNull();
      expect(counter(el)).toBeNull();
      expect(currentApi.getTablesState).toHaveBeenCalledOnce();
      expect(currentApi.listZones).toHaveBeenCalledOnce();
      expect(floor(el)!.zones).toEqual([floorZone]);
      expect(floor(el)!.tables).toEqual([freeTable]);
      expect(currentApi.parkOrder).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ lines: [expect.objectContaining({ quantity: "2" })] }),
      );
      expect(store.lines).toHaveLength(0);
    });

    it("selecting the floor tab shows an empty floor when the occupancy load fails (never blocks)", async () => {
      const { el } = await mountApp({
        getTablesState: vi.fn().mockRejectedValue({ code: "server.internal" }),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);

      selectTab(el, "floor");
      await flush(el);

      // A failed read shows the floor anyway (degrade gracefully), with tables left at their default.
      expect(floor(el)).not.toBeNull();
      expect(floor(el)!.tables).toEqual([]);
    });

    it("gives a floor-plan card's floor screen the app's api and no editing", async () => {
      const { el } = await mountApp({
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);

      expect(floor(el)!.api).toBe(currentApi);
    });

    it("floor-refresh re-reads the tables but NOT the zones after an on-till placement write", async () => {
      const { el } = await mountApp({
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      // The initial floor load read each once.
      expect(currentApi.getTablesState).toHaveBeenCalledOnce();
      expect(currentApi.listZones).toHaveBeenCalledOnce();

      emit(floor(el)!, "floor-refresh");
      await flush(el);

      // The refresh re-read the TABLES (twice total) so the map reflects the just-persisted placement —
      // but NOT the zones: a placement write cannot change the zone list, so re-fetching it is waste.
      expect(currentApi.getTablesState).toHaveBeenCalledTimes(2);
      expect(currentApi.listZones).toHaveBeenCalledOnce();
    });

    it("floor-refresh degrades gracefully when the re-read fails (keeps the last-known floor)", async () => {
      // The first load succeeds; the refresh re-read rejects. A failed refresh must NOT blank the floor
      // or throw (the floor touches no fiscal path) — the last-known tables stay put.
      const { el } = await mountApp({
        getTablesState: vi
          .fn()
          .mockResolvedValueOnce([freeTable])
          .mockRejectedValue({ code: "server.internal" }),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      expect(floor(el)!.tables).toEqual([freeTable]);

      emit(floor(el)!, "floor-refresh");
      await flush(el);

      expect(floor(el)).not.toBeNull();
      expect(floor(el)!.tables).toEqual([freeTable]);
    });

    async function twoDeferredRefreshes() {
      const answerA = deferredTables();
      const answerB = deferredTables();
      const { el } = await mountApp({
        getTablesState: vi
          .fn()
          .mockResolvedValueOnce([freeTable])
          .mockReturnValueOnce(answerA.promise)
          .mockReturnValueOnce(answerB.promise),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      emit(floor(el)!, "floor-refresh");
      emit(floor(el)!, "floor-refresh");
      await flush(el);
      return { el, answerA, answerB };
    }

    const tableA: TableState = { ...freeTable, id: "tA", label: "A", shortName: "A" };
    const tableB: TableState = { ...freeTable, id: "tB", label: "B", shortName: "B" };

    it("an older poll that answers after the action's refresh began does not replace it", async () => {
      const { el, answerA, answerB } = await twoDeferredRefreshes();

      answerB.resolve([tableB]);
      await flush(el);
      answerA.resolve([tableA]);
      await flush(el);

      expect(floor(el)!.tables).toEqual([tableB]);
    });

    // Passes on a rule that applies every answer too; it fails a rule that drops an answer once a
    // newer read has started.
    it("an older poll that answers first is shown, then the action's refresh replaces it", async () => {
      const { el, answerA, answerB } = await twoDeferredRefreshes();

      answerA.resolve([tableA]);
      await flush(el);
      expect(floor(el)!.tables).toEqual([tableA]);
      answerB.resolve([tableB]);
      await flush(el);

      expect(floor(el)!.tables).toEqual([tableB]);
    });

    it("tells the floor when the read it shows started, not when a later read still out started", async () => {
      const answerA = deferredTables();
      const answerB = deferredTables();
      const { el } = await mountApp({
        getTablesState: vi
          .fn()
          .mockResolvedValueOnce([freeTable])
          .mockReturnValueOnce(answerA.promise)
          .mockReturnValueOnce(answerB.promise),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      const beforeA = nextFloorMoment();
      emit(floor(el)!, "floor-refresh");
      const betweenReads = nextFloorMoment();
      emit(floor(el)!, "floor-refresh");
      await flush(el);

      answerA.resolve([{ ...freeTable }]);
      await flush(el);
      expect(floor(el)!.tablesReadAt).toBeGreaterThan(beforeA);
      expect(floor(el)!.tablesReadAt).toBeLessThan(betweenReads);

      answerB.resolve([tableB]);
      await flush(el);
      expect(floor(el)!.tablesReadAt).toBeGreaterThan(betweenReads);
    });

    it("a floor read that answers what the floor already shows keeps the same tables list", async () => {
      const { el } = await mountApp({
        getTablesState: vi
          .fn()
          .mockResolvedValueOnce([freeTable])
          .mockResolvedValueOnce([{ ...freeTable }])
          .mockResolvedValueOnce([tableB]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      const shown = floor(el)!.tables;
      expect(shown).toEqual([freeTable]);

      emit(floor(el)!, "floor-refresh");
      await flush(el);
      expect(currentApi.getTablesState).toHaveBeenCalledTimes(2);
      expect(floor(el)!.tables).toBe(shown);

      emit(floor(el)!, "floor-refresh");
      await flush(el);
      expect(floor(el)!.tables).toEqual([tableB]);
    });

    async function floorWithPollOut() {
      const poll = deferredTables();
      const getTablesState = vi.fn().mockResolvedValueOnce([freeTable]);
      const { el } = await mountApp({
        getTablesState,
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      getTablesState.mockReturnValueOnce(poll.promise).mockResolvedValue([tableB]);
      emit(floor(el)!, "floor-refresh", { poll: true });
      await flush(el);
      expect(getTablesState).toHaveBeenCalledTimes(2);
      return { el, getTablesState, poll };
    }

    it("a poll tick while the last poll's read is still out starts no second read", async () => {
      const { el, getTablesState, poll } = await floorWithPollOut();

      emit(floor(el)!, "floor-refresh", { poll: true });
      await flush(el);
      expect(getTablesState).toHaveBeenCalledTimes(2);

      poll.resolve([tableA]);
      await flush(el);
      expect(floor(el)!.tables).toEqual([tableA]);
      emit(floor(el)!, "floor-refresh", { poll: true });
      await flush(el);
      expect(getTablesState).toHaveBeenCalledTimes(3);
      expect(floor(el)!.tables).toEqual([tableB]);
    });

    it("an action's floor read starts while a poll's read is still out", async () => {
      const { el, getTablesState } = await floorWithPollOut();

      emit(floor(el)!, "floor-refresh");
      await flush(el);
      expect(getTablesState).toHaveBeenCalledTimes(3);
      expect(getTablesState.mock.calls[2]).toEqual([]);
      expect(floor(el)!.tables).toEqual([tableB]);
    });

    it("a poll's read still out at the poll's read limit is cancelled, and the next tick reads again", async () => {
      const getTablesState = vi
        .fn()
        .mockResolvedValueOnce([freeTable])
        .mockImplementationOnce(
          (options?: { signal?: AbortSignal }) =>
            new Promise((_, reject) =>
              options?.signal?.addEventListener("abort", () => reject(options.signal!.reason)),
            ),
        )
        .mockResolvedValue([tableB]);
      const { el } = await mountApp({
        getTablesState,
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        emit(floor(el)!, "floor-refresh", { poll: true });
        await vi.advanceTimersByTimeAsync(0);
        const [options] = getTablesState.mock.lastCall as [{ signal?: AbortSignal }?];

        // FLOOR_POLL_LIMIT_MS in till-app.ts.
        await vi.advanceTimersByTimeAsync(24_999);
        expect(options?.signal?.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(options?.signal?.aborted).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(floor(el)!.tables).toEqual([freeTable]);

        emit(floor(el)!, "floor-refresh", { poll: true });
        await vi.advanceTimersByTimeAsync(0);
        await el.updateComplete;
        expect(getTablesState).toHaveBeenCalledTimes(3);
        expect(floor(el)!.tables).toEqual([tableB]);
      } finally {
        vi.useRealTimers();
      }
    });

    /** The floor shows `freeTable` and a poll's read is out on a read that ignores its signal, so
     * only the till's own check can keep its late answer off the floor. */
    async function floorWithDeafPollOut() {
      const poll = deferredTables();
      const getTablesState = vi.fn().mockResolvedValueOnce([freeTable]);
      const { el } = await mountApp({
        getTablesState,
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      getTablesState.mockReturnValueOnce(poll.promise);
      emit(floor(el)!, "floor-refresh", { poll: true });
      await flush(el);
      const [options] = getTablesState.mock.lastCall as [{ signal?: AbortSignal }?];
      expect(options?.signal?.aborted).toBe(false);
      return { el, getTablesState, poll, signal: options!.signal! };
    }

    /** Signs out and back in, landing on the floor, whose own load fails so the floor keeps the
     * tables it last applied. */
    async function signOutAndBackToFloor(el: TillApp, getTablesState: ReturnType<typeof vi.fn>) {
      emit(shell(el)!, "logout");
      await flush(el);
      getTablesState.mockRejectedValueOnce(new Error("offline"));
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      selectTab(el, "floor");
      await flush(el);
    }

    it("a poll's read out at sign-out is cancelled, and its late answer is not shown", async () => {
      const { el, getTablesState, poll, signal } = await floorWithDeafPollOut();

      await signOutAndBackToFloor(el, getTablesState);
      expect(signal.aborted).toBe(true);
      poll.resolve([tableA]);
      await flush(el);

      expect(floor(el)!.tables).toEqual([freeTable]);
    });

    it("after signing back in, a poll tick reads at once though the last session's poll never answered", async () => {
      const { el, getTablesState, poll } = await floorWithDeafPollOut();
      await signOutAndBackToFloor(el, getTablesState);
      const calls = getTablesState.mock.calls.length;
      const next = deferredTables();
      getTablesState.mockReturnValueOnce(next.promise).mockResolvedValue([tableB]);

      emit(floor(el)!, "floor-refresh", { poll: true });
      await flush(el);
      expect(getTablesState).toHaveBeenCalledTimes(calls + 1);

      // The old read settling must not free the new one's slot.
      poll.resolve([tableA]);
      await flush(el);
      emit(floor(el)!, "floor-refresh", { poll: true });
      await flush(el);
      expect(getTablesState).toHaveBeenCalledTimes(calls + 1);
      expect(floor(el)!.tables).toEqual([freeTable]);

      next.resolve([tableB]);
      await flush(el);
      expect(floor(el)!.tables).toEqual([tableB]);
    });

    it("a poll's read out when the api is replaced is cancelled, and its late answer is not shown", async () => {
      const { el, poll, signal } = await floorWithDeafPollOut();

      el.api = stubApi({
        getTablesState: vi.fn().mockResolvedValue([tableB]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await flush(el);
      expect(signal.aborted).toBe(true);
      poll.resolve([tableA]);
      await flush(el);

      expect(floor(el)!.tables).toEqual([freeTable]);
    });

    it("open-table on a FREE table opens a fresh tab and moves to the table-ordering screen", async () => {
      const seatTable = vi.fn().mockResolvedValue({ tabId: "wo-new", orderNumber: 12 });
      const { el } = await mountApp({
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        seatTable,
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);

      emit(floor(el)!, "open-table", { tableId: "t1", seated: false });
      await flush(el);

      // A free table opens a NEW tab (a pre-fiscal working order) before transitioning.
      expect(seatTable).toHaveBeenCalledWith("t1", null);
      // On a TILL the table-order screen opens as a DRILL over the floor tab, which stays
      // mounted (inert) underneath — the drill is what the operator sees.
      expect(floor(el)).not.toBeNull();
      const screen = tableOrder(el);
      expect(screen).not.toBeNull();
      expect(screen!.orderId).toBe("wo-new");
    });

    it("refreshes station availability when a table order opens and keeps the last list if a read fails", async () => {
      const listStations = vi
        .fn()
        .mockResolvedValueOnce([defaultStation])
        .mockRejectedValue(new Error("offline"));
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        seatTable: vi.fn().mockResolvedValue({ tabId: "wo-new", orderNumber: 12 }),
        listStations,
      });
      await toCounter(el);
      expect(listStations).toHaveBeenCalledOnce();
      expect(counter(el)!.makeAtStations).toEqual([defaultStation]);
      selectTab(el, "floor");
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t1", seated: false });
      await flush(el);
      expect(listStations).toHaveBeenCalledTimes(2);
      expect(tableOrder(el)).not.toBeNull();
      selectTab(el, "counter");
      await flush(el);
      expect(listStations).toHaveBeenCalledTimes(3);
      expect(counter(el)!.makeAtStations).toEqual([defaultStation]);
    });

    it("keeps the newest station list when an earlier table read finishes last", async () => {
      let finishTableRead!: (stations: (typeof defaultStation)[]) => void;
      const newer = { ...defaultStation, id: "st-new" };
      const listStations = vi
        .fn()
        .mockResolvedValueOnce([defaultStation])
        .mockImplementationOnce(() => new Promise((resolve) => (finishTableRead = resolve)))
        .mockResolvedValueOnce([newer]);
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        seatTable: vi.fn().mockResolvedValue({ tabId: "wo-new", orderNumber: 12 }),
        listStations,
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t1", seated: false });
      await flush(el);
      selectTab(el, "counter");
      await flush(el);
      expect(counter(el)!.makeAtStations).toEqual([newer]);
      finishTableRead([defaultStation]);
      await flush(el);
      expect(counter(el)!.makeAtStations).toEqual([newer]);
    });

    it("open-table on an OCCUPIED table resumes its tab WITHOUT opening a new one", async () => {
      const seatTable = vi.fn();
      const { el } = await mountApp({
        getTablesState: vi.fn().mockResolvedValue([openTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        seatTable,
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);

      emit(floor(el)!, "open-table", { tableId: "t2", seated: true });
      await flush(el);

      // An occupied table already has a tab — no seatTable call, just the transition. The screen
      // opens on the bill the floor names for the RESUMED party, not a new one.
      expect(seatTable).not.toHaveBeenCalled();
      // The table-order drill overlays the still-mounted floor tab.
      expect(floor(el)).not.toBeNull();
      expect(tableOrder(el)!.orderId).toBe("wo-7");
    });

    it("open-table on an occupied table missing from the read-model transitions with no order id", async () => {
      const seatTable = vi.fn();
      const { el } = await mountApp({
        // The read-model is empty, so the tapped table can't be resolved to a tab id.
        getTablesState: vi.fn().mockResolvedValue([]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        seatTable,
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);

      emit(floor(el)!, "open-table", { tableId: "t2", seated: true });
      await flush(el);

      // A resume never opens a fresh tab; with no tab id resolved the screen carries none.
      expect(seatTable).not.toHaveBeenCalled();
      expect(tableOrder(el)).not.toBeNull();
      expect(tableOrder(el)!.orderId).toBeUndefined();
    });

    describe("table-order screen", () => {
      const tabLine: TabLine = {
        customerName: "Customer name",
        changesAfterSending: "held-or-waiting",
        stationId: null,
        movable: false,
        id: "line-1",
        groupId: null,
        lineNo: 1,
        productId: "cafe",
        quantity: "2.000",
        unitPriceGross: "1.50",
        servedAt: null,
        courseId: null,
        sentAt: "2026-08-17T09:59:00.000Z",
        firedAt: "2026-08-17T09:59:00.000Z",
        state: "queued",
        note: null,
        listId: null,
        menuItemId: null,
        parentProductId: null,
      };
      const largeTabLine: TabLine = {
        ...tabLine,
        quantity: "1.000",
        unitPriceGross: "3000.01",
      };
      const largePartyBill: PartyBill = {
        ...smallPartyBill,
        total: "3000.01",
        outstanding: "3000.01",
      };
      const largeOpenTable: TableState = {
        ...openTable,
        tabLineCount: 1,
        tabTotal: "3000.01",
        party: { ...openTable.party!, outstanding: "3000.01" },
      };
      it("loads the tab's lines and threads them (with the menu) to the screen", async () => {
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines,
        });
        const screen = await toTableOrder(el, openTable);

        expect(getTabLines).toHaveBeenCalledWith("wo-7");
        expect(screen.lines).toEqual([tabLine]);
        expect(screen.products).toEqual([
          expect.objectContaining({
            id: "cafe",
            productId: "cafe",
            menuItemId: "menu-item-cafe-0",
            unitPrice: "1.50",
          }),
        ]);
      });

      it("loads offers for the table's zone before showing its ordering screen", async () => {
        const diningOffer = fixtureOffers({
          menus: [{ id: "menu-dining", name: "Dining", isDefault: true }],
          products: [
            {
              ...coffee,
              id: "negroni",
              menuItemId: "menu-item-negroni-0",
              name: "Negroni",
              customerName: { en: "Negroni for the customer" },
              unitPrice: "11.00",
              menuId: "menu-dining",
              menuName: "Dining",
            },
          ],
        });
        diningOffer.context.zoneId = floorZone.id;
        const listZoneOffers = vi.fn().mockResolvedValue(diningOffer);
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          listZoneOffers,
        });
        const screen = await toTableOrder(el, openTable);

        expect(listZoneOffers).toHaveBeenCalledWith(floorZone.id, {
          signal: expect.any(AbortSignal),
        });
        expect(screen.products).toEqual([
          expect.objectContaining({
            id: "negroni",
            menuItemId: "menu-item-negroni-0",
            unitPrice: "11.00",
          }),
        ]);
        expect(screen.menus).toEqual(diningOffer.menus);
        expect(screen.selectedMenuId).toBe("menu-dining");
      });

      it("ignores a late offer response for a table the operator has already left", async () => {
        const tableA = {
          ...openTable,
          id: "table-a",
          zoneId: "zone-a",
          party: { ...openTable.party!, id: "party-a", openingBillId: "order-a" },
        };
        const tableB = {
          ...openTable,
          id: "table-b",
          zoneId: "zone-b",
          party: { ...openTable.party!, id: "party-b", openingBillId: "order-b" },
        };
        const offersA = fixtureOffers({
          menus: [{ id: "menu-a", name: "Menu A", isDefault: true }],
          products: [{ ...coffee, id: "product-a", menuId: "menu-a", menuName: "Menu A" }],
        });
        offersA.context.zoneId = "zone-a";
        const offersB = fixtureOffers({
          menus: [{ id: "menu-b", name: "Menu B", isDefault: true }],
          products: [{ ...coffee, id: "product-b", menuId: "menu-b", menuName: "Menu B" }],
        });
        offersB.context.zoneId = "zone-b";
        let resolveA!: (value: ZoneOffers) => void;
        let resolveB!: (value: ZoneOffers) => void;
        const pending = {
          "zone-a": new Promise<ZoneOffers>((resolve) => (resolveA = resolve)),
          "zone-b": new Promise<ZoneOffers>((resolve) => (resolveB = resolve)),
        };
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([tableA, tableB]),
          listZones: vi.fn().mockResolvedValue([
            { ...floorZone, id: "zone-a" },
            { ...floorZone, id: "zone-b" },
          ]),
          listZoneOffers: vi.fn((zoneId: "zone-a" | "zone-b") => pending[zoneId]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
        });
        await toCounter(el);
        selectTab(el, "floor");
        await flush(el);

        emit(floor(el)!, "open-table", { tableId: tableA.id, seated: true });
        emit(floor(el)!, "open-table", { tableId: tableB.id, seated: true });
        resolveB(offersB);
        await flush(el);
        expect(tableOrder(el)!.products[0]!.id).toBe("product-b");

        resolveA(offersA);
        await flush(el);
        expect(tableOrder(el)!.products[0]!.id).toBe("product-b");
        expect(tableOrder(el)!.orderId).toBe("order-b");
      });

      it("a counter till can settle the tab for a person who may take payments — canSettle true", async () => {
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
        });
        const screen = await toTableOrder(el, openTable);
        // The pay section is available. The screen threads no `cardProvider`, so the embedded pay widget
        // offers BOTH tenders — cash and the manual card.
        expect(screen.canSettle).toBe(true);
      });

      it("a handheld reaches the table-order screen and can settle — canSettle true", async () => {
        const phoneFormFactor = "pos" as const;
        const { el } = await mountApp({
          getDeviceZones: zonesWithoutNamedStart(),
          getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phoneFormFactor }),
          getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
          smallScreen: true,
        });
        await flush(el);
        // A handheld waits on the lock screen, then lands on the floor after PIN login.
        emit(lock(el)!, "logged-in", {
          personId: "p1",
          displayName: "Ana",
          permissions: ["payment.take"],
        });
        await flush(el);
        emit(floor(el)!, "open-table", { tableId: openTable.id, seated: openTable.hasOpenTab });
        await flush(el);
        const screen = tableOrder(el)!;
        expect(screen).not.toBeNull();
        expect(screen.canSettle).toBe(true);
      });

      it("submit-draft submits the round to the table's party then reloads its lines", async () => {
        const submitDraft = answering({ tabId: "wo-7", revision: 4, groups: [] });
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const { el } = await mountApp({
          readPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          previewPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          submitDraft,
          getTabLines,
        });
        const screen = await toTableOrder(el, openTable);
        expect(getTabLines).toHaveBeenCalledTimes(1);

        emit(screen, "submit-draft", await ringCoffee(el, screen));
        await flush(el);

        // Put on the party's tab, then re-read so the drawer reflects the new round.
        expect(submitDraft).toHaveBeenCalledWith(
          "v-2",
          "draft-1",
          {
            dining: "eat_in",
            submissionId: expect.any(String),
            expectedPartyRevision: 3,
            draftRevision: 1,
            expectedEdit: {
              billId: "wo-7",
              editorVersion: 1,
              draftId: "draft-1",
              draftRevision: 1,
            },
            groups: [{ release: "fire", lineIds: [expect.any(String)] }],
          },
          { signal: expect.any(AbortSignal) },
        );
        expect(drafts.sentGroups(submitDraft.mock.calls[0]![2])).toEqual([
          { release: "fire", lines: [{ menuItemId: "menu-item-cafe-0", quantity: "1" }] },
        ]);
        expect(getTabLines).toHaveBeenCalledTimes(2);
      });

      it("submit-draft forwards a per-line course OVERRIDE verbatim with the draft", async () => {
        const submitDraft = answering({ tabId: "wo-7", revision: 4, groups: [] });
        const { el } = await mountApp({
          readPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          previewPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          submitDraft,
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
        });
        const screen = await toTableOrder(el, openTable);
        emit(screen, "submit-draft", await ringCoffee(el, screen, "fire", "postres"));
        await flush(el);
        expect(drafts.sentGroups(submitDraft.mock.calls[0]![2])).toEqual([
          {
            release: "fire",
            lines: [{ menuItemId: "menu-item-cafe-0", quantity: "1", courseId: "postres" }],
          },
        ]);
      });

      it("submit-draft sends a held line's group held (coursing A3)", async () => {
        const submitDraft = answering({ tabId: "wo-7", revision: 4, groups: [] });
        const { el } = await mountApp({
          readPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          previewPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          submitDraft,
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
        });
        const screen = await toTableOrder(el, openTable);
        emit(screen, "submit-draft", await ringCoffee(el, screen, "hold"));
        await flush(el);
        expect(drafts.sentGroups(submitDraft.mock.calls[0]![2])).toEqual([
          { release: "hold", lines: [{ menuItemId: "menu-item-cafe-0", quantity: "1" }] },
        ]);
      });

      it("boots the venue courses without the retired table Fire-control setting", async () => {
        const courses = [{ id: "c1", name: "Entrantes", displayOrder: 0, fireNowZoneIds: [] }];
        const { el } = await mountApp({
          getTill: vi.fn().mockResolvedValue({ ...till, courses }),
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
        });
        const screen = await toTableOrder(el, openTable);
        expect(screen.courses).toEqual(courses);
      });

      const heldCourseLine: TabLine = {
        ...tabLine,
        courseId: "c1",
        groupId: "g1",
        sentAt: null,
        firedAt: null,
      };
      const heldGroup = {
        courseIds: [],
        id: "g1",
        position: 1,
        state: "held" as const,
        firedAt: null,
        remindAt: null,
        lineIds: [],
        summary: "",
      };

      it("fire-group fires the held group then reloads its lines", async () => {
        const fireGroup = vi.fn().mockResolvedValue({ revision: 4 });
        const getTabLines = vi.fn().mockResolvedValue({ lines: [heldCourseLine], revision: 0 });
        const { el } = await mountApp({
          readPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          previewPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          listGroups: vi
            .fn()
            .mockResolvedValue({ revision: 3, groups: [heldGroup], printProblems: [] }),
          fireGroup,
          getTabLines,
        });
        const screen = await toTableOrder(el, openTable);
        expect(getTabLines).toHaveBeenCalledTimes(1);

        emit(screen, "fire-group", { groupId: "g1" });
        await flush(el);

        // Re-read so the groups list reconciles to server truth (the fired group is marked fired).
        expect(fireGroup).toHaveBeenCalledWith(
          "v-2",
          "g1",
          {
            submissionId: expect.any(String),
            expectedPartyRevision: 3,
          },
          { signal: expect.any(AbortSignal) },
        );
        expect(getTabLines).toHaveBeenCalledTimes(2);
      });

      it("fire-group still fires from the order screen on a profile without Run the pass", async () => {
        const fireGroup = vi.fn().mockResolvedValue({ revision: 4 });
        const { el } = await mountApp({
          readPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          previewPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          listGroups: vi
            .fn()
            .mockResolvedValue({ revision: 3, groups: [heldGroup], printProblems: [] }),
          fireGroup,
          getTabLines: vi.fn().mockResolvedValue({ lines: [heldCourseLine], revision: 0 }),
        });
        expect(till.capabilities).not.toContain("run-the-pass");
        const screen = await toTableOrder(el, openTable);
        emit(screen, "fire-group", { groupId: "g1" });
        await flush(el);
        expect(fireGroup).toHaveBeenCalledWith(
          "v-2",
          "g1",
          {
            submissionId: expect.any(String),
            expectedPartyRevision: 3,
          },
          { signal: expect.any(AbortSignal) },
        );
      });

      it("a failed fire-group surfaces a non-fatal banner, leaving the screen up", async () => {
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [heldCourseLine], revision: 0 }),
          listGroups: vi
            .fn()
            .mockResolvedValue({ revision: 3, groups: [heldGroup], printProblems: [] }),
          fireGroup: vi.fn().mockRejectedValue({ code: "tab.not_open" }),
        });
        const screen = await toTableOrder(el, openTable);
        emit(screen, "fire-group", { groupId: "g1" });
        await flush(el);
        expect(tableOrder(el)).not.toBeNull();
        expect(appRefusal(el)!.textContent).toContain(t("table.error"));
      });

      it("serve-lines marks the chosen quantity of a row served, on its party, then reloads its lines", async () => {
        const markServed = vi.fn().mockResolvedValue({ revision: 4 });
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          markServed,
          getTabLines,
        });
        const screen = await toTableOrder(el, openTable);

        emit(screen, "serve-lines", { items: [{ lineId: "line-1", quantity: "2" }] });
        await flush(el);

        expect(markServed).toHaveBeenCalledWith("v-2", [{ lineId: "line-1", quantity: "2" }], {
          submissionId: expect.any(String),
          expectedPartyRevision: 3,
        });
        expect(getTabLines).toHaveBeenCalledTimes(2);
      });

      it("a serve-lines refused because the quantity no longer fits the line says so in its own words", async () => {
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
          markServed: vi.fn().mockRejectedValue({ code: "tab.serve_quantity_invalid" }),
        });
        const screen = await toTableOrder(el, openTable);

        emit(screen, "serve-lines", { items: [{ lineId: "line-1", quantity: "2" }] });
        await flush(el);

        expect(appRefusal(el)!.textContent).toContain(codeMessage("tab.serve_quantity_invalid"));
      });

      it("set-line-course moves a held line's course then reloads its lines", async () => {
        const setLineCourse = vi.fn().mockResolvedValue(undefined);
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          setLineCourse,
          getTabLines,
        });
        const screen = await toTableOrder(el, openTable);

        emit(screen, "set-line-course", { lineNo: 1, courseId: "c2" });
        await flush(el);

        // Re-filed on the tab's own working order (activeTabId), then re-read so the picker reconciles.
        expect(setLineCourse).toHaveBeenCalledWith("wo-7", 1, "c2", {
          billId: "wo-7",
          editorVersion: 0,
          draftId: null,
          draftRevision: null,
        });
        expect(getTabLines).toHaveBeenCalledTimes(2);
      });

      it("set-line-course clears a line's course, forwarding the explicit null", async () => {
        const setLineCourse = vi.fn().mockResolvedValue(undefined);
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          setLineCourse,
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
        });
        const screen = await toTableOrder(el, openTable);

        emit(screen, "set-line-course", { lineNo: 1, courseId: null });
        await flush(el);

        expect(setLineCourse).toHaveBeenCalledWith("wo-7", 1, null, {
          billId: "wo-7",
          editorVersion: 0,
          draftId: null,
          draftRevision: null,
        });
      });

      it("a rejected set-line-course surfaces the banner AND still reloads to reconcile to server truth", async () => {
        // A raced move of a line the kitchen has just fired rejects `ticket.already_fired`; the handler
        // must still re-read the tab so the stale picker reconciles to server truth (like its siblings).
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines,
          setLineCourse: vi.fn().mockRejectedValue({ code: "ticket.already_fired" }),
        });
        const screen = await toTableOrder(el, openTable);
        expect(getTabLines).toHaveBeenCalledTimes(1);

        emit(screen, "set-line-course", { lineNo: 1, courseId: "c2" });
        await flush(el);

        expect(tableOrder(el)).not.toBeNull();
        expect(appRefusal(el)!.textContent).toContain(t("table.error"));
        // …and the tab is re-read even on the reject, so the picker reconciles to server truth.
        expect(getTabLines).toHaveBeenCalledTimes(2);
      });

      it("a failed round/serve/course write surfaces a non-fatal error, leaving the screen up", async () => {
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
          submitDraft: vi.fn().mockRejectedValue({ code: "tab.not_open" }),
          markServed: vi.fn().mockRejectedValue({ code: "tab.line_not_found" }),
          setLineCourse: vi.fn().mockRejectedValue({ code: "course.not_found" }),
        });
        const screen = await toTableOrder(el, openTable);

        for (const [type, detail] of [
          ["submit-draft", await ringCoffee(el, screen)],
          ["serve-lines", { items: [{ lineId: "line-1", quantity: "2" }] }],
          ["set-line-course", { lineNo: 1, courseId: "c2" }],
        ] as const) {
          emit(screen, type, detail);
          await flush(el);
          expect(tableOrder(el)).not.toBeNull();
          expect(appRefusal(el)!.textContent).toContain(t("table.error"));
        }
      });

      it("send-lines fires the held lines on the tab then reloads its lines", async () => {
        const sendLines = vi.fn().mockResolvedValue(undefined);
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const { el } = await mountApp({
          readPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          previewPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          sendLines,
          getTabLines,
        });
        const screen = await toTableOrder(el, openTable);
        expect(getTabLines).toHaveBeenCalledTimes(1);

        emit(screen, "send-lines", { lineNos: [1] });
        await flush(el);

        // Released on the tab's own working order (activeTabId), then re-read so the drawer reconciles.
        expect(sendLines).toHaveBeenCalledWith(
          "wo-7",
          [1],
          {
            billId: "wo-7",
            editorVersion: 0,
            draftId: null,
            draftRevision: null,
          },
          { submissionId: expect.any(String), expectedPartyRevision: 3 },
          { signal: expect.any(AbortSignal) },
        );
        expect(getTabLines).toHaveBeenCalledTimes(2);
      });

      it("a cancel records the started line's cancel then reloads its lines", async () => {
        const { getCancellation, cancelItem } = cancellationStubs("wo-7");
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getCancellation,
          cancelItem,
          getTabLines,
        });
        const screen = await toTableOrder(el, openTable);

        await cancelThroughSheet(el, screen, "line-1", () => flush(el));

        expect(cancelItem).toHaveBeenCalledWith(
          "v-2",
          "line-1",
          expect.objectContaining({ quantity: "1", outcome: "remove_charge" }),
          expect.anything(),
        );
        expect(getTabLines).toHaveBeenCalledTimes(2);
      });

      it("a rejected send-lines also surfaces the banner and reloads", async () => {
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const { el } = await mountApp({
          readPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          previewPartyAllergy: vi.fn().mockResolvedValue(tableWithoutAllergies()),
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines,
          sendLines: vi.fn().mockRejectedValue({ code: "tab.not_open" }),
        });
        const screen = await toTableOrder(el, openTable);

        getTabLines.mockClear();
        emit(screen, "send-lines", { lineNos: [1] });
        await flush(el);
        expect(tableOrder(el)).not.toBeNull();
        expect(appRefusal(el)!.textContent).toContain(t("table.error"));
        expect(getTabLines).toHaveBeenCalledTimes(1);
      });

      it("a refused cancel shows the refusal above the cancel dialog's action", async () => {
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
          cancelItem: vi.fn().mockRejectedValue({ code: "tab.not_open" }),
        });
        const screen = await toTableOrder(el, openTable);

        await cancelThroughSheet(el, screen, "line-1", () => flush(el));

        expect(tableOrder(el)).not.toBeNull();
        const dialog = el.shadowRoot!.querySelector("till-cancel-sheet")!;
        expect(sheetRefusal(dialog.shadowRoot!.querySelector("wt-step-sheet")!)).toBe(
          codeMessage("tab.not_open"),
        );
      });

      // ── Move / join / merge / transfer table actions ──────────────────────────────────
      it("move-guests moves the party then reloads the floor (staying on the screen)", async () => {
        const moveGuests = vi.fn().mockResolvedValue({ partyId: "v-2", billIds: ["wo-7"] });
        const getTablesState = vi.fn().mockResolvedValue([openTable]);
        const { el } = await mountApp({
          getTablesState,
          getPartyBills: vi.fn().mockResolvedValue([smallPartyBill]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          moveGuests,
        });
        const screen = await toTableOrder(el, openTable);
        // One floor load reached the screen (entering the floor).
        expect(getTablesState).toHaveBeenCalledTimes(1);

        emit(screen, "move-guests", { toTableId: "t9" });
        await flush(el);

        expect(moveGuests).toHaveBeenCalledWith("v-2", "t9", {
          expectedPartyRevision: 3,
          otherPartyId: null,
          expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
        });
        // Re-reads the floor so the freed/occupied tables reconcile, and stays on the table-order screen.
        expect(getTablesState).toHaveBeenCalledTimes(2);
        expect(tableOrder(el)).not.toBeNull();
      });

      it("join-tables adds a table to the party then reloads the floor", async () => {
        const joinTables = vi.fn().mockResolvedValue({ partyId: "v-2", billIds: ["wo-7"] });
        const getTablesState = vi.fn().mockResolvedValue([openTable]);
        const { el } = await mountApp({
          getTablesState,
          getPartyBills: vi.fn().mockResolvedValue([smallPartyBill]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          joinTables,
        });
        const screen = await toTableOrder(el, openTable);
        expect(getTablesState).toHaveBeenCalledTimes(1);

        emit(screen, "join-tables", { tableId: "t9" });
        await flush(el);

        expect(joinTables).toHaveBeenCalledWith("v-2", "t9", {
          expectedPartyRevision: 3,
          otherPartyId: null,
          expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
        });
        expect(getTablesState).toHaveBeenCalledTimes(2);
        expect(tableOrder(el)).not.toBeNull();
      });

      it("a join-tables refused table.not_found says so in its own words", async () => {
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          joinTables: vi.fn().mockRejectedValue({ code: "table.not_found", tableId: "t9" }),
        });
        const screen = await toTableOrder(el, openTable);

        emit(screen, "join-tables", { tableId: "t9" });
        await flush(el);

        expect(tableOrder(el)).not.toBeNull();
        const banner = appRefusal(el)!.textContent!;
        expect(banner).toContain(codeMessage("table.not_found"));
        expect(banner).not.toContain(t("table.error"));
      });

      it("merge-bills absorbs another bill then reloads this bill's lines AND the floor", async () => {
        drafts.bills.add("wo-9");
        const mergeBills = vi.fn().mockResolvedValue(undefined);
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const getTablesState = vi.fn().mockResolvedValue([openTable]);
        const { el } = await mountApp({
          getTablesState,
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines,
          mergeBills,
        });
        const screen = await toTableOrder(el, openTable);
        expect(getTabLines).toHaveBeenCalledTimes(1);
        expect(getTablesState).toHaveBeenCalledTimes(1);

        emit(screen, "merge-bills", { fromBillId: "wo-9" });
        await flush(el);

        expect(mergeBills).toHaveBeenCalledWith("wo-7", "wo-9", {
          expectedPartyRevision: 3,
          partyId: "v-2",
          expectedEdits: [
            { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-9", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
        // The current tab absorbed the other's lines (reload) and the floor changed (reload).
        expect(getTabLines).toHaveBeenCalledTimes(2);
        expect(getTablesState).toHaveBeenCalledTimes(2);
      });

      it("move-dishes to another bill moves the picked dishes out then reloads this tab's lines AND the floor", async () => {
        drafts.bills.add("wo-9");
        const moveDishes = vi.fn().mockResolvedValue({ billId: "wo-9" });
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const getTablesState = vi.fn().mockResolvedValue([openTable]);
        const { el } = await mountApp({
          getTablesState,
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines,
          moveDishes,
          getPartyBills: vi.fn().mockResolvedValue([smallPartyBill]),
        });
        const screen = await toTableOrder(el, openTable);
        expect(getTabLines).toHaveBeenCalledTimes(1);

        emit(screen, "move-dishes", { lineIds: ["line-1"], toBillId: "wo-9" });
        await flush(el);

        expect(moveDishes).toHaveBeenCalledWith("wo-7", ["line-1"], "wo-9", {
          expectedPartyRevision: 3,
          partyId: "v-2",
          expectedEdits: [
            { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-9", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
        expect(getTabLines).toHaveBeenCalledTimes(2);
        expect(getTablesState).toHaveBeenCalledTimes(2);
      });

      it("requires staff confirmation before moving dishes off a bill over €3,000 to another bill", async () => {
        drafts.bills.add("wo-9");
        const moveDishes = vi.fn().mockResolvedValue({ billId: "wo-9" });
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([largeOpenTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [largeTabLine], revision: 0 }),
          getPartyBills: vi.fn().mockResolvedValue([largePartyBill]),
          moveDishes,
        });
        const screen = await toTableOrder(el, largeOpenTable);

        emit(screen, "move-dishes", { lineIds: ["line-1"], toBillId: "wo-9" });
        await flush(el);

        expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).not.toBeNull();
        expect(moveDishes).not.toHaveBeenCalled();

        el.shadowRoot!.querySelector<HTMLElement>(
          "[data-confirm-different-people] [data-confirm]",
        )!.click();
        await flush(el);
        expect(moveDishes).toHaveBeenCalledWith("wo-7", ["line-1"], "wo-9", {
          expectedPartyRevision: 3,
          partyId: "v-2",
          expectedEdits: [
            { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-9", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
      });

      it("refuses a bill action after its party leaves the table", async () => {
        drafts.bills.add("wo-9");
        const moveDishes = vi.fn().mockResolvedValue({ billId: "wo-9" });
        const getTablesState = vi.fn().mockResolvedValue([openTable]);
        const { el } = await mountApp({
          getTablesState,
          listZones: vi.fn().mockResolvedValue([floorZone]),
          moveDishes,
          getPartyBills: vi.fn().mockResolvedValue([smallPartyBill]),
          getBillBalance: vi.fn().mockResolvedValue({
            workingOrderId: "wo-7",
            status: "open",
            total: "12.00",
            received: "0.00",
            reserved: "0.00",
            outstanding: "12.00",
            tips: "0.00",
            payments: [],
          }),
        });
        const screen = await toTableOrder(el, openTable);
        getTablesState.mockResolvedValue([{ ...openTable, party: null }]);
        emit(screen, "merge-bills", { fromBillId: "wo-9" });
        await flush(el);

        emit(tableOrder(el)!, "move-dishes", { lineIds: ["line-1"], toBillId: "wo-9" });
        await flush(el);

        expect(moveDishes).not.toHaveBeenCalled();
        expect(tableOrder(el)!.orderId).toBe("wo-7");
      });

      it("move-dishes to a new bill switches pay and later receipt actions to the new bill", async () => {
        const moveDishes = vi.fn().mockResolvedValue({ billId: "wo-check" });
        const getTabLines = vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 });
        const getTablesState = vi.fn().mockResolvedValue([openTable]);
        const recordSale = vi.fn().mockResolvedValue(saleResult);
        const reprint = vi.fn().mockResolvedValue(undefined);
        const { el } = await mountApp({
          getTablesState,
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines,
          moveDishes,
          getPartyBills: vi.fn(async () =>
            moveDishes.mock.calls.length === 0
              ? [smallPartyBill]
              : [smallPartyBill, { ...smallPartyBill, workingOrderId: "wo-check", billNumber: 2 }],
          ),
          recordSale,
          reprint,
        });
        const screen = await toTableOrder(el, openTable);

        emit(screen, "move-dishes", { lineIds: ["line-1"], toBillId: null });
        await flush(el);

        expect(moveDishes).toHaveBeenCalledWith("wo-7", ["line-1"], null, {
          expectedPartyRevision: 3,
          partyId: "v-2",
          expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
        });
        expect(getTabLines).toHaveBeenLastCalledWith("wo-check");
        expect(tableOrder(el)!.orderId).toBe("wo-check");
        expect(getTablesState).toHaveBeenCalledTimes(2);

        emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "10.00" });
        await flush(el);
        expect(recordSale).toHaveBeenCalledWith(
          [],
          { method: "cash", amount: "10.00" },
          "wo-check",
          undefined,
          undefined,
          undefined,
          undefined,
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          "eat_in",
          null,
        );
        emit(ticket(el)!, "reprint");
        await flush(el);
        expect(reprint).toHaveBeenCalledWith("wo-check");
      });

      it("requires staff confirmation before moving dishes off a bill over €3,000 to a new bill and cancels without writing", async () => {
        const moveDishes = vi.fn().mockResolvedValue({ billId: "wo-check" });
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([largeOpenTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [largeTabLine], revision: 0 }),
          getPartyBills: vi.fn().mockResolvedValue([largePartyBill]),
          moveDishes,
        });
        const screen = await toTableOrder(el, largeOpenTable);

        emit(screen, "move-dishes", { lineIds: ["line-1"], toBillId: null });
        await flush(el);

        const dialog = el.shadowRoot!.querySelector<HTMLElement>("[data-confirm-different-people]");
        expect(dialog).not.toBeNull();
        expect(moveDishes).not.toHaveBeenCalled();

        dialog!.querySelector<HTMLElement>("[data-cancel]")!.click();
        await flush(el);
        expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).toBeNull();
        expect(moveDishes).not.toHaveBeenCalled();

        emit(screen, "move-dishes", { lineIds: ["line-1"], toBillId: null });
        await flush(el);
        el.shadowRoot!.querySelector<HTMLElement>(
          "[data-confirm-different-people] [data-confirm]",
        )!.click();
        await flush(el);
        expect(moveDishes).toHaveBeenCalledWith("wo-7", ["line-1"], null, {
          expectedPartyRevision: 3,
          partyId: "v-2",
          expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
        });
      });

      it("a failed table action surfaces a non-fatal banner, leaving the screen up", async () => {
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
          moveGuests: vi.fn().mockRejectedValue({ code: "table.needs_clearing" }),
        });
        const screen = await toTableOrder(el, openTable);
        emit(screen, "move-guests", { toTableId: "t9" });
        await flush(el);
        expect(tableOrder(el)).not.toBeNull();
        expect(appRefusal(el)!.textContent).toContain(codeMessage("table.needs_clearing"));
      });

      it("threads the occupancy read-model to the table-order screen for its action targets", async () => {
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable, freeTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
        });
        const screen = await toTableOrder(el, openTable);
        expect(screen.tables).toEqual([openTable, freeTable]);
      });

      it("pay-tab settles the WHOLE tab via recordSale with the tab id and NO re-price, then shows the ticket", async () => {
        const recordSale = vi.fn().mockResolvedValue(saleResult);
        const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
          recordSale,
          updateWorkingOrder,
        });
        const screen = await toTableOrder(el, openTable);

        emit(screen, "pay-tab", { method: "cash", amount: "10.00" });
        await flush(el);

        // The server files the tab's STORED locked lines and ignores the sent basket, so we send `[]`
        // (the documented shape) tagged with the tab's order id, and never syncIfDirty →
        // updateWorkingOrder, which saves the counter basket, not the tab.
        expect(recordSale).toHaveBeenCalledWith(
          [],
          { method: "cash", amount: "10.00" },
          "wo-7",
          undefined,
          undefined,
          undefined,
          undefined,
          { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
          "eat_in",
          null,
        );
        expect(updateWorkingOrder).not.toHaveBeenCalled();
        expect(ticket(el)).not.toBeNull();
      });

      it("does not ask the counter dead-end question when a table bill opens Pay", async () => {
        const askSaleDeadEnds = vi.fn();
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
          askSaleDeadEnds,
          getBillBalance: vi
            .fn()
            .mockResolvedValue(
              balanceOf({ workingOrderId: "wo-7", total: "3.00", outstanding: "3.00" }),
            ),
        });
        const screen = await toTableOrder(el, openTable);
        screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
        await flush(el);
        const pay = el.shadowRoot!.querySelector("till-bill-pay-dialog")!;
        expect(pay).not.toBeNull();
        await handBackGuestBill(el);
        await choosePayMethod(el, "cash");
        expect(askSaleDeadEnds).not.toHaveBeenCalled();
        expect(pay.shadowRoot!.querySelector("[data-cash-pay]")).not.toBeNull();
      });

      it("a failed tab pay keeps the operator on the screen with a non-fatal error", async () => {
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
          recordSale: vi.fn().mockRejectedValue({ code: "sale.rejected" }),
        });
        const screen = await toTableOrder(el, openTable);

        emit(screen, "pay-tab", { method: "cash", amount: "10.00" });
        await flush(el);

        expect(ticket(el)).toBeNull();
        expect(tableOrder(el)).not.toBeNull();
        expect(appRefusal(el)!.textContent).toContain(t("sale.error"));
      });

      it("a PERMANENT fiscal refusal on a tab pay surfaces sale.refused, not the retry message", async () => {
        // Paying a tab carries a tender like the counter's own pay, so the money the operator may
        // already have taken is the same risk and the message is the same.
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([openTable]),
          listZones: vi.fn().mockResolvedValue([floorZone]),
          getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine], revision: 0 }),
          recordSale: vi.fn().mockRejectedValue({ code: "fiscal.record_invalid" }),
        });
        const screen = await toTableOrder(el, openTable);

        emit(screen, "pay-tab", { method: "cash", amount: "10.00" });
        await flush(el);

        expect(ticket(el)).toBeNull();
        const banner = appRefusal(el)!;
        expect(banner.textContent).toContain(t("sale.refused"));
        expect(banner.textContent).not.toContain(t("sale.error"));
      });

      it("back-to-floor reloads the occupancy read-model and returns to the floor", async () => {
        const getTablesState = vi.fn().mockResolvedValue([openTable]);
        const listZones = vi.fn().mockResolvedValue([floorZone]);
        const { el } = await mountApp({ getTablesState, listZones });
        const screen = await toTableOrder(el, openTable);
        const floorReads = getTablesState.mock.calls.length;
        const zoneReads = listZones.mock.calls.length;

        emit(screen, "back-to-floor");
        await waitForTableExit(el);
        await flush(el);

        expect(getTablesState).toHaveBeenCalledTimes(floorReads + 1);
        expect(listZones).toHaveBeenCalledTimes(zoneReads);
        expect(floor(el)).not.toBeNull();
        expect(tableOrder(el)).toBeNull();
      });
    });
  });

  describe("fixed Counter", () => {
    it("opens its selling controls without a configurable renderer", async () => {
      const { el } = await mountApp();
      await toCounter(el);
      const c = counter(el)!;
      expect(c.shadowRoot!.querySelector("till-card-grid")).toBeNull();
      expect(c.shadowRoot!.querySelector("till-basket")).not.toBeNull();
      expect(tenderPay(el).shadowRoot!.querySelector('[data-foot="menu"]')).not.toBeNull();
      expect(tenderPay(el).shadowRoot!.querySelector("[data-counter-pay]")).not.toBeNull();
    });
  });

  describe("fixed primary shell", () => {
    const shellFormFactor = "pos" as const;
    const shell = (el: TillApp) =>
      el.shadowRoot!.querySelector<HTMLElement & { activeScreen?: string }>("till-shell");

    it("restores the URL tab through PIN login and refresh", async () => {
      const url = new URL(location.href);
      url.pathname = "/app/tabs/floor";
      history.replaceState(null, "", url);
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
      });
      await flush(el);
      expect(shell(el)).toBeNull();
      await toCounter(el);
      expect(shell(el)!.activeScreen).toBe("floor");
      expect(currentApi.getTablesState).toHaveBeenCalled();
      el.remove();
      const { el: refreshed } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
      });
      await toCounter(refreshed);
      expect(shell(refreshed)!.activeScreen).toBe("floor");
    });

    it("records tabs and restores their data on browser Back and Forward", async () => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
      });
      await toCounter(el);
      emit(shell(el)!, "screen-select", { screen: "floor" });
      await flush(el);
      expect(location.pathname).toMatch(/^\/app\/tabs\/floor(?:\/|$)/);
      emit(shell(el)!, "screen-select", { screen: "counter" });
      await flush(el);
      const back = new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true }),
      );
      history.back();
      await back;
      await flush(el);
      expect(shell(el)!.activeScreen).toBe("floor");
      const forward = new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true }),
      );
      history.forward();
      await forward;
      await flush(el);
      expect(shell(el)!.activeScreen).toBe("counter");
    });

    it("uses the latest history destination when the login product load finishes", async () => {
      let resolve!: (value: Awaited<ReturnType<TillApi["listDefaultZoneOffers"]>>) => void;
      history.replaceState(null, "", "/app/tabs/floor");
      history.pushState(null, "", "/app/tabs/counter");
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
        listDefaultZoneOffers: vi.fn(
          () =>
            new Promise<Awaited<ReturnType<TillApi["listDefaultZoneOffers"]>>>((done) => {
              resolve = done;
            }),
        ),
      });
      await toCounter(el);
      expect(shell(el)?.activeScreen).toBe("counter");
      const back = new Promise<void>((done) =>
        window.addEventListener("popstate", () => done(), { once: true }),
      );
      history.back();
      await back;
      expect(location.pathname).toBe("/app/tabs/floor");
      resolve(fixtureOffers({ menus: [], products: [] }));
      await flush(el);
      expect(shell(el)!.activeScreen).toBe("floor");
      expect(location.pathname).toBe("/app/tabs/floor");
      expect(currentApi.getTablesState).toHaveBeenCalled();
    });

    it("uses the latest history destination when the handheld login floor load finishes", async () => {
      let resolve!: (value: TableState[]) => void;
      history.replaceState(null, "", "/app/tabs/floor");
      history.pushState(null, "", "/app/tabs/order");
      const { el } = await mountApp({
        getDeviceZones: zonesWithoutNamedStart(),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phoneFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTablesState: vi.fn(
          () =>
            new Promise<TableState[]>((done) => {
              resolve = done;
            }),
        ),
        smallScreen: true,
      });
      await toCounter(el);
      expect(shell(el)?.activeScreen).toBe("floor");
      expect(floor(el)?.firstRead).toBeDefined();
      const back = new Promise<void>((done) =>
        window.addEventListener("popstate", () => done(), { once: true }),
      );
      history.back();
      await back;
      resolve([]);
      await flush(el);
      expect(shell(el)!.activeScreen).toBe("floor");
      expect(location.pathname).toBe("/app/tabs/floor");
    });

    it("replaces an unavailable URL tab with the fixed home screen", async () => {
      const url = new URL(location.href);
      url.pathname = "/app/tabs/removed";
      history.replaceState(null, "", url);
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
      });
      await toCounter(el);
      expect(shell(el)!.activeScreen).toBe("counter");
      expect(location.pathname).toMatch(/^\/app\/tabs\/counter(?:\/|$)/);
    });

    it("renders the tab shell with Counter selected on a till", async () => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
      });
      await toCounter(el);
      const s = shell(el)!;
      expect(s).not.toBeNull();
      expect(s.activeScreen).toBe("counter");
      expect(counter(el)).not.toBeNull();
    });

    it("switches the active tab body on tab-select", async () => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
      });
      await toCounter(el);
      emit(shell(el)!, "screen-select", { screen: "floor" });
      await el.updateComplete;
      expect(el).not.toBeNull();
      expect(counter(el)).toBeNull();
      expect(shell(el)!.activeScreen).toBe("floor");
    });

    it("a handheld renders the shell with Floor selected", async () => {
      const phoneFormFactor = "pos" as const;
      const { el } = await mountApp({
        getDeviceZones: zonesWithoutNamedStart(),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phoneFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        smallScreen: true,
      });
      await flush(el);
      expect((el as unknown as { handheldMode: boolean }).handheldMode).toBe(true);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      // The shell renders with the FLOOR tab active (the floor surface the
      // waiter lands on), never the counter. The floor screen mounts as that tab's body through the grid
      // (nested in the grid's OWN shadow root, so pierce it — `floor(el)` only reaches the app's root).
      const s = shell(el)!;
      expect(s).not.toBeNull();
      expect(s.activeScreen).toBe("floor");
      const grid = el;
      expect(grid).not.toBeNull();
      expect(grid.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
      expect(counter(el)).toBeNull();
    });
  });

  describe("fixed shell for handheld and KDS", () => {
    const shell = (el: TillApp) =>
      el.shadowRoot!.querySelector<HTMLElement & { kiosk?: boolean; affordances?: unknown[] }>(
        "till-shell",
      );

    const phoneFormFactor = "pos" as const;

    const kdsFormFactor: FormFactor = "kds";

    it("renders the tab shell for a handheld whose profile has no screen switches, with only Find a bill in its full header", async () => {
      // A handheld stays on `lock` until the waiter PIN-logs-in (then lands on this layout's first tab, `floor`);
      // the shell activates only on that authenticated surface, so boot THEN login before asserting.
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: phoneFormFactor,
          capabilities: ["print-receipt"],
        }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        smallScreen: true,
      });
      await flush(el);
      expect((el as unknown as { handheldMode: boolean }).handheldMode).toBe(true);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      const s = shell(el)!;
      expect(s).not.toBeNull();
      // Handheld = the FULL header, never kiosk (kiosk is the kds display alone).
      expect(s.kiosk).toBe(false);
      expect(s.affordances).toEqual(["find-bill"]);
      expect(s.shadowRoot!.querySelector(".find-bill")).not.toBeNull();
      // The full header renders its logout control — kiosk mode would suppress the whole header.
      expect(s.shadowRoot!.querySelector(".logout")).not.toBeNull();
    });

    it("renders the tab shell in kiosk mode for a kds display, mounting the kds-board card", async () => {
      // A kds_station boots STRAIGHT into device mode past the lock screen (no login).
      const { el } = await mountApp({
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, formFactor: kdsFormFactor, capabilities: [] }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "dev-1",
          formFactor: "kds",
          kitchenScreens: [stationScreen],
        }),
        getDeviceStationScreen: vi.fn().mockResolvedValue({
          stations: [
            {
              name: "Cocina",
              available: true,
              today: {
                open: true,
                isDefault: false,
                byHand: null,
                sendsTo: null,
                why: "open" as const,
              },
              id: "st-dev",
              queue: [],
              notices: [],
            },
          ],
        }),
      });
      await flush(el);
      const s = shell(el)!;
      expect(s).not.toBeNull();
      // KDS = kiosk: the operator header is suppressed (a display never logs in).
      expect(s.kiosk).toBe(true);
      const grid = el;
      expect(grid).not.toBeNull();
      expect(grid.shadowRoot!.querySelector("till-station-screen")).not.toBeNull();
    });
  });

  describe("handheld table-order mount duality", () => {
    const phoneFormFactor = "pos" as const;
    const shell = (el: TillApp) =>
      el.shadowRoot!.querySelector<HTMLElement & { activeScreen?: string }>("till-shell");

    async function toHandheldFloor(): Promise<TillApp> {
      const { el } = await mountApp({
        getDeviceZones: zonesWithoutNamedStart(),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phoneFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        smallScreen: true,
      });
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      return el;
    }

    it("switches a handheld to the Order tab (card mount) when a table is opened, not a drill-in", async () => {
      const el = await toHandheldFloor();
      expect(shell(el)!.activeScreen).toBe("floor");
      emit(shell(el)!, "open-table", { tableId: freeTable.id, seated: false });
      await flush(el);
      const s = shell(el)!;
      expect(s.activeScreen).toBe("order");
      // NO drill-in: the tab bar owns the navigation.
      expect(el.shadowRoot!.querySelector('[slot="drill"]')).toBeNull();
      const grid = el;
      expect(grid).not.toBeNull();
      expect(grid.shadowRoot!.querySelector("till-table-order-screen")).not.toBeNull();
    });

    it("returns a handheld to the Floor tab via the REAL path — tapping the Floor tab — refreshing occupancy", async () => {
      const occupiedT1: TableState = {
        ...freeTable,
        state: "open-tab",
        hasOpenTab: true,
        tabLineCount: 1,
        tabTotal: "3.00",
      };
      // A stateful floor read: FREE while the waiter is on the floor / opening the tab, OCCUPIED once the
      // tab is open. Robust to however many loads the login floor landing runs (it loads the floor read-
      // model more than once) — the assertion turns on the Floor-tab RETURN re-reading AFTER `occupied` flips.
      let occupied = false;
      const getTablesState = vi.fn(async () => (occupied ? [occupiedT1] : [freeTable]));
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phoneFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTablesState,
        listZones: vi.fn().mockResolvedValue([floorZone]),
        smallScreen: true,
      });
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      emit(shell(el)!, "open-table", { tableId: freeTable.id, seated: false }); // → Order tab card
      await flush(el);
      expect(shell(el)!.activeScreen).toBe("order");
      const before = getTablesState.mock.calls.length;
      const pushHistory = vi.spyOn(history, "pushState");
      occupied = true; // the tab is now open — the floor read-model would show t1 occupied
      emit(shell(el)!, "screen-select", { screen: "floor" }); // the REAL return: tap the Floor tab
      await flush(el);
      expect(shell(el)!.activeScreen).toBe("floor");
      // The Floor-tab return RE-READ occupancy (a fresh `getTablesState`), not merely switched tabs.
      expect(getTablesState.mock.calls.length).toBeGreaterThan(before);
      expect(pushHistory).toHaveBeenCalledTimes(1);
      // The Floor tab re-read occupancy (tables-only refresh): t1 now renders the SECOND fetch (occupied),
      // not the stale free one — so a re-tap resumes the open tab instead of seating the table again.
      const grid = el;
      const floorScreen = grid.shadowRoot!.querySelector<TillFloorScreen>("till-floor-screen");
      expect(floorScreen).not.toBeNull();
      expect(floorScreen!.tables).toEqual([occupiedT1]);
    });

    it("lands a handheld on its home (floor) tab after a new sale, refreshing the stale floor — not a phantom counter tab", async () => {
      const occupiedT1: TableState = {
        ...freeTable,
        state: "open-tab",
        hasOpenTab: true,
        tabLineCount: 1,
        tabTotal: "3.00",
      };
      let occupied = false;
      const getTablesState = vi.fn(async () => (occupied ? [occupiedT1] : [freeTable]));
      const { el } = await mountApp({
        getDeviceZones: zonesWithoutNamedStart(),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phoneFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTablesState,
        listZones: vi.fn().mockResolvedValue([floorZone]),
        smallScreen: true,
      });
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      emit(shell(el)!, "open-table", { tableId: freeTable.id, seated: false }); // → Order tab card
      await flush(el);
      expect(shell(el)!.activeScreen).toBe("order");
      const before = getTablesState.mock.calls.length;
      const pushHistory = vi.spyOn(history, "pushState");
      occupied = true; // the tab has been settled server-side; the floor read-model would now reflect it
      emit(shell(el)!, "new-sale"); // the ticket view's "New sale" after settling the tab
      await flush(el);
      // Lands on the device's HOME tab (floor), NOT a phantom `"counter"` this layout lacks.
      expect(shell(el)!.activeScreen).toBe("floor");
      // AND re-read occupancy (a fresh getTablesState), so the just-closed table is no longer stale.
      expect(getTablesState.mock.calls.length).toBeGreaterThan(before);
      expect(pushHistory).not.toHaveBeenCalled();
    });
  });

  describe("drill-in stack", () => {
    const shellFormFactor = "pos" as const;
    const shell = (el: TillApp) =>
      el.shadowRoot!.querySelector<HTMLElement & { activeScreen?: string }>("till-shell");
    const drill = (el: TillApp) => el.shadowRoot!.querySelector('[slot="drill"]');
    const grid = (el: TillApp) => el;

    /** Boots the shell, logs in (lands on the counter tab), and switches to the floor tab — the surface
     * a table is opened from. `getTablesState` returns `freeTable` so the floor has a table to open. */
    async function toShellFloor(): Promise<TillApp> {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      emit(shell(el)!, "screen-select", { screen: "floor" });
      await el.updateComplete;
      return el;
    }

    /** Boots the shell and logs in — leaving the app on the counter tab (no drill open). */
    async function toShellCounter(screenKind: "station" | "pass" = "pass"): Promise<TillApp> {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: screenKind, available: true, stations: [], zones: null }],
        }),
      });
      await toCounter(el);
      return el;
    }

    it("pushes the table-order drill-in over the shell when a table is opened from the floor tab", async () => {
      const el = await toShellFloor();
      emit(shell(el)!, "open-table", { tableId: freeTable.id, seated: false });
      await flush(el);
      // The table-order screen mounts into the shell's `drill` slot, OVER the (now inert) floor tab.
      expect(drill(el)).not.toBeNull();
      expect(tableOrder(el)).not.toBeNull();
      expect(tableOrder(el)!.getAttribute("slot")).toBe("drill");
    });

    it("pops the table-order drill-in back to the floor tab on back-to-floor", async () => {
      const el = await toShellFloor();
      emit(shell(el)!, "open-table", { tableId: freeTable.id, seated: false });
      await flush(el);
      emit(tableOrder(el)!, "back-to-floor");
      await waitForTableExit(el);
      await el.updateComplete;
      expect(drill(el)).toBeNull();
      expect(tableOrder(el)).toBeNull();
      expect(grid(el)).not.toBeNull();
      expect(shell(el)!.activeScreen).toBe("floor");
    });

    it("refreshes floor occupancy when the drill pops back to the floor tab (no stale floor)", async () => {
      // A round and other table-service actions do NOT update `this.tables`, so after a waiter adds a
      // round and taps Back, the floor tab must RE-READ occupancy or it re-renders a stale read-model.
      // So this asserts FRESHNESS — the floor reflects the read taken after Back.
      const occupiedT1: TableState = {
        ...freeTable,
        state: "open-tab",
        hasOpenTab: true,
        tabLineCount: 1,
        tabTotal: "3.00",
      };
      const afterRound: TableState = { ...occupiedT1, tabLineCount: 2, tabTotal: "6.00" };
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
        // FIRST floor load (tab-select): table free. SECOND load (seating re-reads the floor): now
        // occupied. THIRD load (the back-to-floor refresh): the round sent meanwhile shows.
        getTablesState: vi
          .fn()
          .mockResolvedValueOnce([freeTable])
          .mockResolvedValueOnce([occupiedT1])
          .mockResolvedValueOnce([afterRound]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      emit(shell(el)!, "screen-select", { screen: "floor" }); // first floor load → freeTable
      await flush(el);
      emit(shell(el)!, "open-table", { tableId: freeTable.id, seated: false }); // drill in
      await flush(el);
      expect(tableOrder(el)).not.toBeNull();
      emit(tableOrder(el)!, "back-to-floor"); // pop the drill + tables-only refresh → afterRound
      await waitForTableExit(el);
      await flush(el);
      const g = grid(el)!;
      const floorScreen = g.shadowRoot!.querySelector<TillFloorScreen>("till-floor-screen");
      expect(floorScreen).not.toBeNull();
      expect(floorScreen!.tables).toEqual([afterRound]);
    });

    it("pushes the schedule drill-in from the shell's Schedule affordance", async () => {
      const el = await toShellCounter();
      emit(shell(el)!, "show-schedule");
      await el.updateComplete;
      expect(drill(el)).not.toBeNull();
      expect(schedule(el)).not.toBeNull();
      expect(schedule(el)!.getAttribute("slot")).toBe("drill");
    });

    it("W69 schedule Back keeps Schedule beneath the question until its staged request is discarded", async () => {
      const el = await toShellCounter();
      currentApi.listMyShifts = vi.fn().mockResolvedValue([]);
      currentApi.listMySwaps = vi.fn().mockResolvedValue([]);
      currentApi.listMyAbsences = vi.fn().mockResolvedValue([]);
      emit(shell(el)!, "show-schedule");
      await flush(el);
      const owner = schedule(el)!;
      const input = owner.shadowRoot!.querySelector<WtInput>(".abs-note")!;
      await input.updateComplete;
      await userEvent.fill(input.shadowRoot!.querySelector("input")!, "Family visit");
      const originalUrl = window.location.href;
      const back = page.elementLocator(owner).getByRole("button", { name: t("schedule.back") });
      await back.click();
      await flush(el);
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      await question.updateComplete;
      expect(question.open).toBe(true);
      expect(schedule(el)).toBe(owner);
      const warning = new URL(originalUrl);
      warning.pathname += "/window/1";
      await expect.poll(() => location.href).toBe(warning.href);
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await expect.poll(() => question.open).toBe(false);
      expect(input.value).toBe("Family visit");
      expect(schedule(el)).toBe(owner);
      await expect.poll(() => location.href).toBe(originalUrl);
      await back.click();
      await expect.poll(() => question.open).toBe(true);
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await expect.poll(() => schedule(el)).toBeNull();
      expect(counter(el)).not.toBeNull();
      expect(window.location.href).not.toBe(originalUrl);
      const unload = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(false);
    });

    it("pushes the station drill-in from the shell's Station affordance", async () => {
      const el = await toShellCounter("station");
      emit(shell(el)!, "show-station");
      await el.updateComplete;
      expect(drill(el)).not.toBeNull();
      expect(station(el)).not.toBeNull();
      expect(station(el)!.getAttribute("slot")).toBe("drill");
    });

    it("the till's Station screen gets the till's own columns scope", async () => {
      const el = await toShellCounter("station");
      emit(shell(el)!, "show-station");
      await el.updateComplete;
      expect(station(el)).not.toBeNull();
      expect(station(el)!.serverOrigin).toBe(location.origin);
      expect(station(el)!.deviceId).toBe("till-dev");
    });

    it("pushes the expo drill-in from the shell's Pass affordance", async () => {
      const el = await toShellCounter();
      emit(shell(el)!, "show-expo");
      await el.updateComplete;
      expect(drill(el)).not.toBeNull();
      expect(el.shadowRoot!.querySelector("till-pass-screen")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("till-pass-screen")!.getAttribute("slot")).toBe("drill");
    });

    it("ignores the retired Allergens action and URL", async () => {
      history.replaceState(null, "", "/app/tabs/counter/view/allergens");
      const el = await toShellCounter();
      emit(shell(el)!, "open-allergens");
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-allergen-screen")).toBeNull();
      expect(shell(el)!.shadowRoot!.querySelector(".allergens")).toBeNull();
      expect(drill(el)).toBeNull();
      expect(location.pathname).toBe("/app/tabs/counter/pane/basket");
    });

    it("pops a drill-in back to the counter tab on back-to-counter", async () => {
      const el = await toShellCounter();
      emit(shell(el)!, "show-schedule");
      await el.updateComplete;
      expect(schedule(el)).not.toBeNull();
      emit(schedule(el)!, "back-to-counter");
      await el.updateComplete;
      // Drill gone; the counter tab is active and its body renders again.
      expect(drill(el)).toBeNull();
      expect(schedule(el)).toBeNull();
      expect(counter(el)).not.toBeNull();
      expect(shell(el)!.activeScreen).toBe("counter");
    });

    it("completes a sale through fixed Counter and opens the document chooser (sale-path guard)", async () => {
      const el = await toShellCounter();
      const c = counter(el)!;
      expect(c.shadowRoot!.querySelector("till-card-grid")).toBeNull();
      expect(c.shadowRoot!.querySelector("till-tender-pay")).not.toBeNull();
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
      expect(ticket(el)!.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
      expect(drill(el)).toBeNull();
      expect(ticket(el)!.result).toBe(saleResult);
    });

    it("returns to the counter tab and clears the paid basket on Done", async () => {
      const el = await toShellCounter();
      const c = counter(el)!;
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(ticket(el)).not.toBeNull();
      closeTicket(el);
      await el.updateComplete;
      expect(drill(el)).toBeNull();
      expect(ticket(el)).toBeNull();
      expect(counter(el)).not.toBeNull();
      expect(shell(el)!.activeScreen).toBe("counter");
      expect(counter(el)!.store.lines.length).toBe(0);
    });

    it("loads the floor read-model when the floor tab is selected in the shell (data reaches the card)", async () => {
      // The Floor tab is reached via `tab-select` on the shell, so the tab-select handler must load
      // `.tables`/`.zones` or the floor-plan card renders a BLANK floor with no table to tap, and
      // table-service ordering is unreachable from the shell. So this asserts the data actually loaded
      // and reached the card.
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: shellFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      });
      await toCounter(el);
      emit(shell(el)!, "screen-select", { screen: "floor" });
      await flush(el); // await the ASYNC floor load, not just the synchronous tab switch
      const g = grid(el)!;
      expect(g).not.toBeNull();
      const floorScreen = g.shadowRoot!.querySelector<TillFloorScreen>("till-floor-screen");
      expect(floorScreen).not.toBeNull();
      // The read-model actually loaded and threaded through to the card — a NON-EMPTY floor.
      expect(floorScreen!.tables).toEqual([freeTable]);
      expect(floorScreen!.zones).toEqual([floorZone]);
    });

    it("clears the open drill and resets the active tab on logout (no stale receipt into the next shift)", async () => {
      // Operator A finishes a sale (a `ticket` drill holds A's receipt), then taps Logout (NOT New sale)
      // from the non-inert shell header. Assert the STATE is cleared (not merely that the shell
      // unmounted at `lock`, which would mask it).
      const el = await toShellCounter();
      const c = counter(el)!;
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(ticket(el)).not.toBeNull(); // operator A's ticket drill is open
      const app = el as unknown as { drill?: unknown; activeTabKey?: string };
      emit(shell(el)!, "logout");
      await flush(el);
      expect(app.drill).toBeUndefined();
      expect(app.activeTabKey).toBe("counter"); // back to the first tab
    });

    it("resets any leftover drill/active tab on login", async () => {
      // A login after a teardown other than logout must not inherit a prior operator's drill or
      // tab; the stale state is set directly after a logout to stand in for one.
      const el = await toShellCounter();
      emit(shell(el)!, "logout");
      await flush(el);
      const app = el as unknown as { drill?: unknown; activeTabKey?: string };
      // A `schedule` drill (renders cleanly from the empty roster) standing in for any stale drill.
      app.drill = { kind: "schedule" };
      app.activeTabKey = "floor";
      // Login ends by setting the drill from the address (`TillNavigation.restoreDestination`), which names
      // none here, so only a check while login waits on its menu read sees whether login cleared
      // it first.
      const release = await holdMenu();
      const offers = vi.mocked(currentApi.listDefaultZoneOffers);
      const readsBefore = offers.mock.calls.length;
      emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
      await flush(el);
      expect(offers).toHaveBeenCalledTimes(readsBefore + 1);
      expect(app.drill).toBeUndefined();
      release();
      await flush(el);
      expect(app.drill).toBeUndefined();
      expect(app.activeTabKey).toBe("counter");
      expect(shell(el)!.activeScreen).toBe("counter");
      expect(schedule(el)).toBeNull();
      expect(counter(el)).not.toBeNull();
    });

    it("dismisses an open drill when a tab is selected", async () => {
      // The tab bar is in the non-inert header, so a tab tap while a drill is open must DISMISS the
      // drill, not switch the surface underneath it.
      const el = await toShellCounter();
      emit(shell(el)!, "show-schedule"); // open a drill
      await el.updateComplete;
      expect(schedule(el)).not.toBeNull();
      expect(drill(el)).not.toBeNull();
      emit(shell(el)!, "screen-select", { screen: "floor" });
      await flush(el);
      expect(drill(el)).toBeNull();
      expect(schedule(el)).toBeNull();
      expect(shell(el)!.activeScreen).toBe("floor");
      expect(grid(el)).not.toBeNull();
    });
  });

  describe("per-user locale", () => {
    /** Boots, then logs a person in carrying `locale` in the `logged-in` detail, leaving the app on
     * the counter. */
    async function toCounterAs(el: TillApp, locale: string | null): Promise<TillCounterScreen> {
      await flush(el);
      emit(lock(el)!, "logged-in", {
        personId: "p1",
        displayName: "Ana",
        permissions: [],
        locale,
      });
      await flush(el);
      await startCounterBasket(el);
      return counter(el)!;
    }

    it("shows a browser-matched language before login when the venue language differs", async () => {
      const { el } = await mountApp({
        getLocales: vi.fn().mockResolvedValue({
          locales: [
            { code: "es-ES", label: spanishLocaleLabel },
            { code: "en-GB", label: "English" },
          ],
          venueDefault: "es-ES",
          loginDefault: "en-GB",
        }),
      });
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
      expect(
        lock(el)!.shadowRoot!.querySelector("wt-language-chooser")!.getAttribute("active"),
      ).toBe("en-GB");
      const chooser = lock(el)!.shadowRoot!.querySelector("wt-language-chooser")!;
      await userEvent.click(
        chooser.closest("wt-row-actions")!.shadowRoot!.querySelector("button")!,
      );
      await expect.element(page.getByRole("radio", { name: spanishLocaleLabel })).toBeVisible();
    });

    it("shows the browser language on the unenrolled device setup screen", async () => {
      const { el } = await mountApp({
        getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
        getLocales: vi.fn().mockResolvedValue({
          locales: [
            { code: "es-ES", label: spanishLocaleLabel },
            { code: "en-GB", label: "English" },
          ],
          venueDefault: "es-ES",
          loginDefault: "en-GB",
        }),
      });
      await flush(el);
      const enrol = enrolScreen(el)!;
      expect(enrol).not.toBeNull();
      expect(currentLocale()).toBe("en-GB");
      expect(enrol.shadowRoot!.querySelector("wt-language-chooser")!.getAttribute("active")).toBe(
        "en-GB",
      );
      const chooser = enrol.shadowRoot!.querySelector("wt-language-chooser")!;
      chooser.shadowRoot!.querySelector<HTMLElement>('[data-test="lang-trigger"]')!.click();
      await vi.waitFor(() =>
        expect(chooser.shadowRoot!.querySelector('[data-test="lang-es-ES"]')).not.toBeNull(),
      );
    });

    it("keeps an enrol-screen language choice through the enrolment re-boot", async () => {
      const getDeviceIdentity = vi
        .fn()
        .mockRejectedValueOnce({ code: "device.unauthorized" })
        .mockResolvedValue({ deviceId: "dev-1", formFactor: "pos" });
      const { el } = await mountApp({
        getDeviceIdentity,
        getLocales: vi.fn().mockResolvedValue({
          locales: [
            { code: "es-ES", label: spanishLocaleLabel },
            { code: "en-GB", label: "English" },
          ],
          venueDefault: "es-ES",
          loginDefault: "es-ES",
        }),
      });
      await flush(el);
      emit(enrolScreen(el)!, "wt-locale-selected", { code: "en-GB" });
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
      emit(enrolScreen(el)!, "enrolled", { deviceId: "dev-1" });
      await flush(el);
      expect(getDeviceIdentity).toHaveBeenCalledTimes(2);
      expect(lock(el)).not.toBeNull();
      expect(currentLocale()).toBe("en-GB");
    });

    it("uses the browser match when the till boot read fails before venue details arrive", async () => {
      const { el } = await mountApp({
        getTill: vi.fn().mockRejectedValue(new Error("offline")),
        getLocales: vi.fn().mockResolvedValue({
          locales: [],
          venueDefault: "en-GB",
          loginDefault: "en-GB",
        }),
      });
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(currentLocale()).toBe("en-GB");
    });

    it("keeps a person's pre-login pick when the browser language reply arrives later", async () => {
      let answerLocales!: (value: {
        locales: Array<{ code: string; label: string }>;
        venueDefault: string;
        loginDefault: string;
      }) => void;
      const getLocales = vi.fn(
        () =>
          new Promise<Awaited<ReturnType<TillApi["getLocales"]>>>((r) => {
            answerLocales = r;
          }),
      );
      const { el } = await mountApp({ getLocales });
      await flush(el);
      emit(lock(el)!, "wt-locale-selected", { code: "en-GB" });
      await flush(el);
      answerLocales({ locales: [], venueDefault: "es-ES", loginDefault: "es-ES" });
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
    });

    it("keeps a signed-in operator's saved language when the browser reply arrives during login", async () => {
      let answerLocales!: (value: Awaited<ReturnType<TillApi["getLocales"]>>) => void;
      let answerOffers!: (value: ZoneOffers) => void;
      const { el } = await mountApp({
        getLocales: vi.fn(
          () =>
            new Promise<Awaited<ReturnType<TillApi["getLocales"]>>>((r) => {
              answerLocales = r;
            }),
        ),
        listDefaultZoneOffers: vi.fn(
          () =>
            new Promise<ZoneOffers>((r) => {
              answerOffers = r;
            }),
        ),
      });
      await flush(el);
      emit(lock(el)!, "logged-in", {
        personId: "p1",
        displayName: "Ana",
        permissions: [],
        locale: "en-GB",
      });
      await el.updateComplete;
      answerLocales({ locales: [], venueDefault: "es-ES", loginDefault: "es-ES" });
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
      answerOffers(fixtureOffers({ menus: [defaultMenu], products: [coffee] }));
      await flush(el);
    });

    it("returns to the browser match after an operator logs out", async () => {
      const { el } = await mountApp({
        getLocales: vi.fn().mockResolvedValue({
          locales: [],
          venueDefault: "es-ES",
          loginDefault: "en-GB",
        }),
      });
      const c = await toCounterAs(el, "es-ES");
      expect(currentLocale()).toBe("es-ES");
      emit(c, "logout");
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
    });

    it("applies a late browser match after logout when it was unavailable during login", async () => {
      const answers: Array<(value: Awaited<ReturnType<TillApi["getLocales"]>>) => void> = [];
      const { el } = await mountApp({
        getLocales: vi.fn(
          () =>
            new Promise<Awaited<ReturnType<TillApi["getLocales"]>>>((r) => {
              answers.push(r);
            }),
        ),
      });
      const c = await toCounterAs(el, "es-ES");
      emit(c, "logout");
      await flush(el);
      expect(currentLocale()).toBe("es-ES");
      expect(answers.length).toBeGreaterThan(0);
      for (const answer of answers)
        answer({ locales: [], venueDefault: "es-ES", loginDefault: "en-GB" });
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
    });

    it("after boot the UI is the venue default (getTill.locale), before any login", async () => {
      // The venue default differs from the es-ES starting point so the switch is observable. #boot
      // both `setLocale`s it and remembers it as the venue default for the login/logout lifecycle.
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, locale: "en-GB" }),
      });
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
      expect(lock(el)).not.toBeNull(); // still pre-login
    });

    it("More renders in the signed-in operator's stored language", async () => {
      const { el } = await mountApp();
      await toCounterAs(el, "en-GB");
      expect(currentLocale()).toBe("en-GB");
      await openCounterFloor(el);
      const menu = await openMore(el);
      const logout =
        menu.querySelector<HTMLElementTagNameMap["wt-menu-row"]>("wt-menu-row.logout")!;
      expect(logout.label).toBe(t("shell.logout", "en-GB"));
      expect(logout.label).not.toBe(t("shell.logout", "es-ES"));
    });

    it("boot does NOT clobber an operator locale applied while getTill was still in flight (slow-link race)", async () => {
      // Slow-link race: the operator's login (the lock screen's `getStaff` + a human PIN entry) completes
      // while boot's `getTill` is STILL in flight. `#onLoggedIn` applies the operator's stored en-GB
      // synchronously (before its first await) and sets `operatorPersonId`; when `getTill` finally
      // resolves, the boot continuation must NOT re-apply the venue default (es-ES) over it. The guard is
      // `#boot`'s `if (this.operatorPersonId === "")`.
      let resolveTill!: (v: typeof till) => void;
      const getTill = vi.fn(() => new Promise<typeof till>((r) => (resolveTill = r)));
      const { el } = await mountApp({ getTill }); // fixture venue default es-ES, DIFFERENT from en-GB
      await flush(el);
      expect(lock(el)).not.toBeNull(); // the lock screen paints (screen defaults to "lock") though boot is pending

      // The operator logs in mid-flight carrying their stored en-GB preference; `#onLoggedIn` applies it.
      emit(lock(el)!, "logged-in", {
        personId: "p1",
        displayName: "Ana",
        permissions: [],
        locale: "en-GB",
      });
      await flush(el); // login settles: en-GB applied, operatorPersonId set, screen → counter
      expect(currentLocale()).toBe("en-GB");

      resolveTill(till); // getTill NOW resolves (venue default es-ES) — the boot continuation runs
      await flush(el);

      expect(currentLocale()).toBe("en-GB"); // operator locale preserved, NOT clobbered to the venue default
    });

    it("a null stored locale gets the venue's language on login when the browser's match is the venue's", async () => {
      const { el } = await mountApp();
      await toCounterAs(el, null);
      expect(currentLocale()).toBe("es-ES");
    });

    /** The server's answer for a browser whose language is `loginDefault`, in a Spanish venue. */
    const browserSpeaking = (loginDefault: string) =>
      vi.fn().mockResolvedValue({
        locales: [
          { code: "es-ES", label: spanishLocaleLabel },
          { code: "en-GB", label: "English" },
        ],
        venueDefault: "es-ES",
        loginDefault,
      });

    it.each([null, "es-ES"])(
      "carries a device chooser pick once through reload and honours saved language %s",
      async (saved) => {
        const getLocales = browserSpeaking("es-ES");
        const { el } = await mountApp({
          getLocales,
          getDevDevices: vi.fn().mockResolvedValue({
            devices: [{ kind: "pos", id: "d1", label: "Front", active: true }],
          }),
          getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
        });
        try {
          await flush(el);
          const ch = chooser(el)!;
          emit(ch, "wt-locale-selected", { code: "en-GB" });
          await flush(el);
          Object.assign(ch, { navigate: vi.fn() });
          ch.shadowRoot!.querySelector("[data-use]")!.shadowRoot!.querySelector("button")!.click();
          el.remove();
          const next = await mountApp({ getLocales });
          await flush(next.el);
          expect(currentLocale()).toBe("en-GB");
          next.el.remove();
          const reload = await mountApp({ getLocales });
          await flush(reload.el);
          expect(currentLocale()).toBe("en-GB");
          await toCounterAs(reload.el, saved);
          expect(currentLocale()).toBe(saved ?? "en-GB");
          reload.el.remove();
          const again = await mountApp({ getLocales });
          await flush(again.el);
          expect(currentLocale()).toBe("es-ES");
        } finally {
          sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
          sessionStorage.removeItem(DEVICE_LOCALE);
        }
      },
    );

    it("shows the browser's language after a sign-in by a person with no saved language", async () => {
      const { el } = await mountApp({ getLocales: browserSpeaking("en-GB") });
      await toCounterAs(el, null);
      expect(currentLocale()).toBe("en-GB");
    });

    it("shows a person's saved language after sign-in, whatever the browser's", async () => {
      const { el } = await mountApp({ getLocales: browserSpeaking("en-GB") });
      await toCounterAs(el, "es-ES");
      expect(currentLocale()).toBe("es-ES");
    });

    it("keeps a language picked on the sign-in screen after a sign-in by a person with no saved language", async () => {
      const { el } = await mountApp({ getLocales: browserSpeaking("en-GB") });
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
      emit(lock(el)!, "wt-locale-selected", { code: "es-ES" });
      await toCounterAs(el, null);
      expect(currentLocale()).toBe("es-ES");
    });

    it("shows a person's saved language after sign-in, whatever was picked on the sign-in screen", async () => {
      const { el } = await mountApp({ getLocales: browserSpeaking("en-GB") });
      await flush(el);
      emit(lock(el)!, "wt-locale-selected", { code: "es-ES" });
      await flush(el);
      expect(currentLocale()).toBe("es-ES");
      await toCounterAs(el, "en-GB");
      expect(currentLocale()).toBe("en-GB");
    });

    it("shows the venue's language after a sign-in with no saved language when the browser matches nothing", async () => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, locale: "en-GB" }),
        getLocales: vi.fn().mockResolvedValue({
          locales: [],
          venueDefault: "en-GB",
          loginDefault: "en-GB",
        }),
      });
      await toCounterAs(el, null);
      expect(currentLocale()).toBe("en-GB");
    });

    it("logout reverts the UI to the venue default", async () => {
      // Login as an en-GB operator (UI → English), then log out: the UI must return to the venue default
      // (es-ES) so the next operator starts from the venue language, not the previous operator's choice.
      const { el } = await mountApp();
      const c = await toCounterAs(el, "en-GB");
      expect(currentLocale()).toBe("en-GB");
      emit(c, "logout");
      await flush(el);
      expect(currentLocale()).toBe("es-ES");
    });

    it("wt-locale-selected while on the LOCK screen switches transiently — setLocale, NOT putLocale", async () => {
      // A pre-login pick is transient: the app switches the UI but writes NOTHING (there is no session to
      // write to). Emitted from the lock screen exactly as the chooser's composed event does.
      const { el } = await mountApp();
      await flush(el);
      expect(lock(el)).not.toBeNull();
      emit(lock(el)!, "wt-locale-selected", { code: "en-GB" });
      await flush(el);
      expect(currentLocale()).toBe("en-GB"); // switched
      expect(currentApi.putLocale).not.toHaveBeenCalled(); // but NOT persisted
    });

    it("wt-locale-selected while LOGGED IN persists (putLocale) then switches (setLocale)", async () => {
      const putLocale = vi.fn().mockResolvedValue(undefined);
      const { el } = await mountApp({ putLocale });
      const c = await toCounterAs(el, null);
      expect(currentLocale()).toBe("es-ES");

      emit(c, "wt-locale-selected", { code: "en-GB" });
      await flush(el);

      expect(putLocale).toHaveBeenCalledWith("en-GB");
      expect(currentLocale()).toBe("en-GB"); // the switch happened AFTER the persist resolved
    });

    it("a rejected putLocale leaves the language unchanged and surfaces the save-failed error", async () => {
      // The persist failed, so the UI must NOT switch (setLocale is gated behind the successful write) and
      // a non-fatal banner appears — never the raw code.
      const putLocale = vi.fn().mockRejectedValue({ code: "locale.unsupported" });
      const { el } = await mountApp({ putLocale });
      const c = await toCounterAs(el, null);
      expect(currentLocale()).toBe("es-ES");

      emit(c, "wt-locale-selected", { code: "en-GB" });
      await flush(el);

      expect(putLocale).toHaveBeenCalledWith("en-GB");
      expect(currentLocale()).toBe("es-ES"); // unchanged — the failed write never switched the UI
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("locale.save_failed"));
      expect(appText(el)).not.toContain("locale.unsupported"); // never leaks the code
    });

    it("renders the language chooser in You alongside the API-backed counter", async () => {
      const { el } = await mountApp();
      const c = await toCounterAs(el, null);
      await openCounterFloor(el);
      const menu = await openMore(el, "phone");
      // The counter is still handed the app's api (threaded by the shell's tab body).
      expect(c.api).toBe(currentApi);
      expect(menu.querySelector("wt-language-chooser")).toBeNull();
      await page.getByRole("button", { name: t("action.back"), exact: true }).click();
      await openMore(el, "you");
      await page.getByRole("button", { name: /^Idioma/ }).click();
      await expect.element(page.getByRole("radiogroup", { name: "Idioma" })).toBeVisible();
    });

    /**
     * Picks `code` as a person does: from the list a chooser with a trigger opens, or from the
     * joined bar a chooser inside a menu draws instead.
     */
    async function pickLanguage(chooser: Element, code: string): Promise<void> {
      const root = chooser.shadowRoot!;
      const trigger = root.querySelector<HTMLElement>('[data-test="lang-trigger"]');
      const option = () =>
        trigger
          ? root.querySelector<HTMLElement>(`[data-test="lang-${code}"]`)
          : root
              .querySelector("wt-segmented-control")
              ?.shadowRoot?.querySelector<HTMLElement>(`[role="radio"][value="${code}"]`);
      trigger?.click();
      await vi.waitFor(() => expect(option()).toBeTruthy());
      option()!.click();
    }

    it("a pick from You saves the operator's language, then switches to it", async () => {
      const putLocale = vi.fn().mockResolvedValue(undefined);
      const { el } = await mountApp({ putLocale });
      await toCounterAs(el, null);
      expect(currentLocale()).toBe("es-ES");
      await openCounterFloor(el);
      await openMore(el, "you");
      await page.getByRole("button", { name: /^Idioma/ }).click();
      await page.getByRole("radio", { name: /English/ }).click();
      await flush(el);
      expect(putLocale).toHaveBeenCalledWith("en-GB");
      expect(currentLocale()).toBe("en-GB");
    });

    it("a pick from the lock screen's chooser switches the language without saving it", async () => {
      const { el } = await mountApp();
      await flush(el);
      const chooser = lock(el)!.shadowRoot!.querySelector("wt-language-chooser")!;
      await userEvent.click(
        chooser.closest("wt-row-actions")!.shadowRoot!.querySelector("button")!,
      );
      await pickLanguage(chooser, "en-GB");
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
      expect(currentApi.putLocale).not.toHaveBeenCalled();
    });

    it("does not revert the locale if the app disconnects mid-logout", async () => {
      // #onLogout's `setLocale` runs AFTER `await api.logout()`, so a teardown during
      // that round trip must not repaint a live sibling's module-global locale — the same guard #boot
      // carries. Log in as an en-GB operator (UI → English), start logout with `logout()` in flight,
      // detach, then resolve: the venue-default revert (es-ES) must be SKIPPED.
      let resolveLogout!: () => void;
      const logout = vi.fn(() => new Promise<void>((r) => (resolveLogout = r)));
      const { el, host } = await mountApp({ logout });
      const c = await toCounterAs(el, "en-GB");
      expect(currentLocale()).toBe("en-GB");

      emit(c, "logout"); // logout() now pending
      await el.updateComplete;
      host.remove(); // torn down before logout resolves
      resolveLogout();
      await flush(el);

      expect(currentLocale()).toBe("en-GB"); // the revert to es-ES was skipped on the detached app
    });

    it("does not switch the locale if the app disconnects mid-putLocale (persist path)", async () => {
      // TillLanguages.onLocaleSelected's `setLocale(code)` runs AFTER `await api.putLocale(code)`. The durable server
      // write has already landed (and the next login re-applies it), so a teardown during the write must
      // SKIP only the now-pointless local repaint — never mutate a live sibling's locale.
      let resolvePut!: () => void;
      const putLocale = vi.fn(() => new Promise<void>((r) => (resolvePut = r)));
      const { el, host } = await mountApp({ putLocale });
      const c = await toCounterAs(el, null);
      expect(currentLocale()).toBe("es-ES");

      emit(c, "wt-locale-selected", { code: "en-GB" }); // putLocale now pending
      await el.updateComplete;
      host.remove(); // torn down before putLocale resolves
      resolvePut();
      await flush(el);

      expect(putLocale).toHaveBeenCalledWith("en-GB"); // the durable write still happened
      expect(currentLocale()).toBe("es-ES"); // but the local repaint was skipped on the detached app
    });
  });

  it("does not change the global locale when the app disconnects before getTill resolves", async () => {
    let resolveTill!: (v: typeof till) => void;
    const getTill = vi.fn(() => new Promise<typeof till>((r) => (resolveTill = r)));
    const { el, host } = await mountApp({ getTill });
    host.remove(); // torn down before boot resolves
    resolveTill({ ...till, locale: "en" });
    await flush(el);
    expect(currentLocale()).toBe("es-ES"); // guard skipped setLocale on the detached app
  });

  it("switches a kitchen display's language without writing an operator preference", async () => {
    const putLocale = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: kdsFormFactor, capabilities: [] }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "dev-1",
        formFactor: "kds",
        kitchenScreens: [stationScreen],
      }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Cocina",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-dev",
            queue: [],
            notices: [],
          },
        ],
      }),
      putLocale,
    });
    await flush(el);
    emit(shell(el)!, "wt-locale-selected", { code: "en-GB" });
    await flush(el);
    expect(putLocale).not.toHaveBeenCalled();
    expect(currentLocale()).toBe("en-GB");
  });

  describe("a kitchen display's language", () => {
    /** An enrolled kitchen display whose venue speaks English. */
    const mountDisplay = (deviceId: string) =>
      mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          locale: "en-GB",
          formFactor: kdsFormFactor,
          capabilities: [],
        }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId,
          formFactor: "kds",
          kitchenScreens: [stationScreen],
        }),
        getDeviceStationScreen: vi.fn().mockResolvedValue({ stations: [] }),
      });

    /** Picks `code` on `deviceId`'s display, then takes that display away, as a reload does. */
    async function pickOn(deviceId: string, code: string) {
      const { el } = await mountDisplay(deviceId);
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
      emit(shell(el)!, "wt-locale-selected", { code });
      await expect.poll(() => currentLocale()).toBe(code);
      el.remove();
      setLocale("en-GB");
    }

    it("keeps a language picked on the display across a reload", async () => {
      await pickOn("dev-1", "es-ES");
      const { el } = await mountDisplay("dev-1");
      await flush(el);
      expect(currentLocale()).toBe("es-ES");
    });

    it("keeps the pick to the display it was made on", async () => {
      await pickOn("dev-1", "es-ES");
      const { el } = await mountDisplay("dev-2");
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
    });

    /** The same display in a Spanish venue, opened in a browser whose language is `loginDefault`. */
    const mountSpanishDisplay = (loginDefault: string) =>
      mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          locale: "es-ES",
          formFactor: kdsFormFactor,
          capabilities: [],
        }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "dev-1",
          formFactor: "kds",
          kitchenScreens: [stationScreen],
        }),
        getDeviceStationScreen: vi.fn().mockResolvedValue({ stations: [] }),
        getLocales: vi.fn().mockResolvedValue({
          locales: [
            { code: "es-ES", label: spanishLocaleLabel },
            { code: "en-GB", label: "English" },
            { code: "fr-FR", label: frenchLocaleLabel },
          ],
          venueDefault: "es-ES",
          loginDefault,
        }),
      });

    it("shows the language picked on the display, whatever the browser's", async () => {
      localStorage.setItem("waitron.kitchenDisplayLanguage.dev-1", "fr-FR");
      const { el } = await mountSpanishDisplay("en-GB");
      await flush(el);
      expect(currentLocale()).toBe("fr-FR");
    });

    it("shows the venue's language when nothing was picked and the browser matches nothing", async () => {
      setLocale("fr-FR");
      const { el } = await mountSpanishDisplay("es-ES");
      await flush(el);
      expect(currentLocale()).toBe("es-ES");
    });

    it("ignores a stored pick that is no longer offered", async () => {
      localStorage.setItem("waitron.kitchenDisplayLanguage.dev-1", "fr-FR");
      const { el } = await mountDisplay("dev-1");
      await flush(el);
      expect(currentLocale()).toBe("en-GB");
    });
  });

  describe("multi-menu switcher", () => {
    beforeEach(async () => page.viewport(1280, 900));
    afterEach(resetPage);

    const foodMenu = { id: "cat-food", name: "Comida", isDefault: true };
    const drinksMenu = { id: "cat-drinks", name: "Bebidas", isDefault: false };
    const sandwich: TillProduct = {
      id: "bocadillo",
      menuItemId: "menu-item-bocadillo",
      name: "Bocadillo",
      customerName: { es: spanishSandwichForCustomer },
      pricingUnit: "each",
      unitPrice: "3.00",
      category: null,
      allergens: null,
      menuId: "cat-food",
      menuName: "Comida",
    };
    const beer: TillProduct = {
      id: "cerveza",
      menuItemId: "menu-item-cerveza",
      name: "Cerveza",
      customerName: { es: spanishBeerForCustomer },
      pricingUnit: "each",
      unitPrice: "2.50",
      category: null,
      allergens: null,
      menuId: "cat-drinks",
      menuName: "Bebidas",
    };
    const twoMenuProducts = vi
      .fn()
      .mockResolvedValue(
        fixtureOffers({ menus: [foodMenu, drinksMenu], products: [sandwich, beer] }),
      );

    const switcher = (el: TillApp) =>
      counter(el)!.shadowRoot!.querySelector("till-menu-switcher") ?? undefined;
    const pickSecondMenu = async (el: TillApp) => {
      await openMenuBox(switcher(el)!);
      await userEvent.click(menuBoxRows(switcher(el)!)[1]!);
    };
    const shownMenuIs = (el: TillApp, id: string, name: string) => {
      expect(switcher(el)!.selectedId).toBe(id);
      expect(menuBoxName(switcher(el)!)).toBe(name);
    };

    const gridNames = (el: TillApp) =>
      [
        ...counterBody(el)!
          .shadowRoot!.querySelector("till-menu-browser")!
          .shadowRoot!.querySelectorAll(DISH_NAMES),
      ].map((n) => n.textContent);

    it("ignores the retired session menu key on login while a menu change leaves history on the entry it was on and the basket intact", async () => {
      sessionStorage.setItem("waitron.lastMenu", "cat-drinks");
      const { el } = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
      const c = await toCounter(el);
      expect(gridNames(el)).toEqual(["Bocadillo"]);
      expect(counter(el)!.selectedMenuId).toBe("cat-food");
      c.store.addProduct(sandwich, "1");
      const pushHistory = vi.spyOn(history, "pushState");
      const path = location.pathname;
      const index = navigationGuardFor(window)!.position.index;
      await pickSecondMenu(el);
      await flush(el);
      await settledAt(index, path);
      expect(pushedPaths(pushHistory)).toEqual([`${path}/window/1`]);
      expect(counter(el)!.selectedMenuId).toBe("cat-drinks");
      expect(c.store.lines[0]!.product.id).toBe("bocadillo");
      el.remove();
      const refreshed = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
      await toCounter(refreshed.el);
      expect(gridNames(refreshed.el)).toEqual(["Cerveza"]);
      expect(counter(refreshed.el)!.selectedMenuId).toBe("cat-drinks");
      expect(location.pathname).not.toContain("/menu/");
    });

    it("keeps the menu after logout and a new login as p1", async () => {
      const { el } = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
      const c = await toCounter(el);
      await pickSecondMenu(el);
      await flush(el);
      expect(gridNames(el)).toEqual(["Cerveza"]);
      emit(c, "logout");
      await flush(el);
      emit(lock(el)!, "logged-in", {
        personId: "p1",
        displayName: "Operator",
        permissions: [],
      });
      await flush(el);
      await startCounterBasket(el);
      expect(gridNames(el)).toEqual(["Cerveza"]);
      shownMenuIs(el, "cat-drinks", "Bebidas");
      expect(counter(el)!.selectedMenuId).toBe("cat-drinks");
    });

    it.each(["p2"])(
      "keeps the device menu after logout and a new login as %s",
      async (personId) => {
        const { el } = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
        const c = await toCounter(el);
        await pickSecondMenu(el);
        await flush(el);
        expect(gridNames(el)).toEqual(["Cerveza"]);
        emit(c, "logout");
        await flush(el);
        emit(lock(el)!, "logged-in", {
          personId,
          displayName: "Operator",
          permissions: [],
        });
        await flush(el);
        await startCounterBasket(el);
        expect(gridNames(el)).toEqual(["Cerveza"]);
        shownMenuIs(el, "cat-drinks", "Bebidas");
        expect(counter(el)!.selectedMenuId).toBe("cat-drinks");
      },
    );

    describe("browsing state across sign-ins, zones and screens", () => {
      const zone = (id: string, name: string): ServiceZoneSummary => ({
        id,
        name,
        departmentId: "department-restaurant",
        departmentName: "Restaurant",
        serviceMode: "prepay",
      });
      /** The profile's starting zone: Comida by default, Bebidas beside it. */
      const startOffers = async (): Promise<ZoneOffers> => {
        const zoneOffers = structuredClone(await twoMenuProducts());
        zoneOffers.context = { ...zoneOffers.context, zoneId: "zone-start" };
        zoneOffers.zones = [zone("zone-start", "Sala"), zone("zone-terrace", "Terraza")];
        return zoneOffers;
      };
      /** The terrace: the cocktails menu by default, Vinos beside it. */
      const terraceOffers = (): ZoneOffers => {
        const zoneOffers = fixtureOffers({
          menus: [
            { id: "cat-cocktails", name: spanishCocktailsMenu, isDefault: true },
            { id: "cat-wine", name: "Vinos", isDefault: false },
          ],
          products: [
            {
              ...sandwich,
              id: "mojito",
              menuItemId: "menu-item-mojito",
              name: "Mojito",
              menuId: "cat-cocktails",
              menuName: spanishCocktailsMenu,
            },
            {
              ...beer,
              id: "rioja",
              menuItemId: "menu-item-rioja",
              name: "Rioja",
              menuId: "cat-wine",
              menuName: "Vinos",
            },
          ],
        });
        zoneOffers.context = { ...zoneOffers.context, zoneId: "zone-terrace" };
        return zoneOffers;
      };
      const zoned = () => ({
        getDeviceZones: vi
          .fn()
          .mockResolvedValue(deviceZonesFixture(["zone-start", "zone-terrace"])),
        listDefaultZoneOffers: vi.fn(startOffers),
        listZoneOffers: vi.fn(async (zoneId: string) =>
          zoneId === "zone-terrace" ? terraceOffers() : startOffers(),
        ),
      });
      const signInAgain = async (el: TillApp, personId: string) => {
        emit(counter(el)!, "logout");
        await flush(el);
        emit(lock(el)!, "logged-in", { personId, displayName: "Operator", permissions: [] });
        await flush(el);
        await startCounterBasket(el);
      };
      const toTerraceWine = async (el: TillApp) => {
        emit(counter(el)!, "counter-zone-selected", { zoneId: "zone-terrace" });
        await flush(el);
        expect(gridNames(el)).toEqual(["Mojito"]);
        await pickSecondMenu(el);
        await flush(el);
        expect(gridNames(el)).toEqual(["Rioja"]);
      };

      it("starts the same person at the saved starting zone with an empty basket", async () => {
        const { el } = await mountApp(zoned());
        await toCounter(el);
        await toTerraceWine(el);
        await signInAgain(el, "p1");
        expect(counter(el)!.selectedServiceZoneId).toBe("zone-start");
        expect(currentApi.setServiceZone).toHaveBeenLastCalledWith("zone-start");
        expect(gridNames(el)).toEqual(["Bocadillo"]);
      });

      it("starts another person at the profile's starting zone and its default menu", async () => {
        const { el } = await mountApp(zoned());
        await toCounter(el);
        await toTerraceWine(el);
        await signInAgain(el, "p2");
        expect(counter(el)!.selectedServiceZoneId).toBe("zone-start");
        expect(gridNames(el)).toEqual(["Bocadillo"]);
        await signInAgain(el, "p1");
        expect(counter(el)!.selectedServiceZoneId).toBe("zone-start");
        expect(gridNames(el)).toEqual(["Bocadillo"]);
      });

      it("restores each zone's manual menu within the same occurrence", async () => {
        const { el } = await mountApp(zoned());
        await toCounter(el);
        await pickSecondMenu(el);
        await flush(el);
        expect(gridNames(el)).toEqual(["Cerveza"]);
        await toTerraceWine(el);
        emit(counter(el)!, "counter-zone-selected", { zoneId: "zone-start" });
        await flush(el);
        expect(gridNames(el)).toEqual(["Cerveza"]);
        await signInAgain(el, "p1");
        expect(gridNames(el)).toEqual(["Cerveza"]);
      });

      it("keeps the manual menu across a screen change and a table opened in another zone", async () => {
        const terraceTable: TableState = {
          ...freeTable,
          id: "table-terrace",
          zoneId: "zone-dining",
        };
        const { el } = await mountApp({
          ...zoned(),
          getDeviceZones: vi
            .fn()
            .mockResolvedValue(deviceZonesFixture(["zone-start", "zone-terrace"], ["zone-dining"])),
          listZoneOffers: vi.fn(async (zoneId: string) => {
            const zoneOffers = terraceOffers();
            return {
              ...zoneOffers,
              context: { ...zoneOffers.context, zoneId, serviceMode: "table_tab" },
            };
          }),
          getTablesState: vi.fn().mockResolvedValue([terraceTable]),
          listZones: vi.fn().mockResolvedValue([{ ...floorZone, id: "zone-dining" }]),
        });
        await toCounter(el);
        await pickSecondMenu(el);
        await flush(el);
        selectTab(el, "floor");
        await flush(el);
        emit(floor(el)!, "open-table", { tableId: terraceTable.id, seated: false });
        await flush(el);
        expect(currentApi.listZoneOffers).toHaveBeenLastCalledWith("zone-dining", {
          signal: expect.any(AbortSignal),
        });
        expect(tableOrder(el)!.selectedMenuId).toBe("cat-cocktails");
        selectTab(el, "counter");
        await flush(el);
        expect(counter(el)!.selectedServiceZoneId).toBe("zone-start");
        expect(gridNames(el)).toEqual(["Cerveza"]);
      });

      it("starts a reloaded page at the profile's starting zone and its default menu", async () => {
        const { el } = await mountApp(zoned());
        await toCounter(el);
        await toTerraceWine(el);
        await pageEntry(/\/zone\/zone-terrace$/);
        el.remove();
        const { el: reloaded } = await mountApp(zoned());
        await toCounter(reloaded);
        expect(counter(reloaded)!.selectedServiceZoneId).toBe("zone-start");
        expect(gridNames(reloaded)).toEqual(["Bocadillo"]);
      });
    });

    it("ignores a stale stored menu and selects the default at login", async () => {
      sessionStorage.setItem("waitron.lastMenu", "removed");
      const { el } = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
      await toCounter(el);
      expect(gridNames(el)).toEqual(["Bocadillo"]);
    });

    it("does not overwrite the live app's remembered menu after a detached login finishes", async () => {
      let resolve!: (value: Awaited<ReturnType<TillApi["listDefaultZoneOffers"]>>) => void;
      const { el } = await mountApp({
        listDefaultZoneOffers: vi.fn(
          () =>
            new Promise<Awaited<ReturnType<TillApi["listDefaultZoneOffers"]>>>((done) => {
              resolve = done;
            }),
        ),
      });
      await toCounter(el);
      el.remove();
      const { el: live } = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
      await toCounter(live);
      await pickSecondMenu(live);
      await flush(live);
      expect(counter(live)!.selectedMenuId).toBe("cat-drinks");
      resolve(fixtureOffers({ menus: [foodMenu], products: [sandwich] }));
      await flush(el);
      expect(counter(live)!.selectedMenuId).toBe("cat-drinks");
      expect(gridNames(live)).toEqual(["Cerveza"]);
    });

    it("keeps ordering usable when session storage is blocked", async () => {
      const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("blocked");
      });
      const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("blocked");
      });
      try {
        const { el } = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
        await toCounter(el);
        await pickSecondMenu(el);
        await flush(el);
        expect(gridNames(el)).toEqual(["Cerveza"]);
      } finally {
        get.mockRestore();
        set.mockRestore();
      }
    });

    it("shows the switcher and only the DEFAULT menu's products on the grid at login", async () => {
      const { el } = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
      await toCounter(el);

      // Both menus offered, with Comida first and selected.
      expect(
        menuBoxRows(switcher(el)!).map((row) =>
          row.querySelector("[data-menu-row-name]")!.textContent!.trim(),
        ),
      ).toEqual(["Comida", "Bebidas"]);
      shownMenuIs(el, "cat-food", "Comida");
      // The grid shows ONLY the default menu's product.
      expect(gridNames(el)).toEqual(["Bocadillo"]);
    });

    it("re-filters the grid when a second menu is picked, and the in-flight cart line survives", async () => {
      const { el } = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
      const c = await toCounter(el);

      // Ring the default menu's product into the working order (an in-flight cart line).
      c.store.addProduct(sandwich, "1");
      await el.updateComplete;
      expect(c.store.lineCount).toBe(1);

      // Pick the second menu on the switcher — the real click → composed `menu-selected` → app.
      await pickSecondMenu(el);
      await flush(el);

      // The grid now shows ONLY the second menu's product; the picker shows Bebidas.
      expect(gridNames(el)).toEqual(["Cerveza"]);
      shownMenuIs(el, "cat-drinks", "Bebidas");
      // The cart is untouched — a menu switch changes which tiles are visible, never the basket.
      expect(c.store.lineCount).toBe(1);
      expect(c.store.lines[0]!.product.id).toBe("bocadillo");
    });

    /** The app-owned active menu id (the private `@state` the switcher and grid filter read). */
    const selected = (el: TillApp) => (el as unknown as { selectedMenuId: string }).selectedMenuId;

    it("keeps the last menu through payment and the next order without adding history", async () => {
      const { el } = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
      const c = await toCounter(el);

      // Login lands on the zone's default menu (Comida).
      expect(selected(el)).toBe("cat-food");

      // Switch to the non-default menu and ring a line — a mid-order switch STICKS (the control: it must
      // NOT be reset while the order is in progress, or it would fight the waiter).
      const index = navigationGuardFor(window)!.position.index;
      const counterPath = location.pathname;
      await pickSecondMenu(el);
      await flush(el);
      await settledAt(index, counterPath);
      c.store.addProduct(beer, "1");
      await el.updateComplete;
      expect(selected(el)).toBe("cat-drinks");

      const pushHistory = vi.spyOn(history, "pushState");
      expect(location.pathname).toBe("/app/tabs/counter/pane/basket");
      // Payment and receipt are steps in this order, not browser destinations.
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(ticket(el)).not.toBeNull();
      expect(selected(el)).toBe("cat-drinks");

      // Start the next order with the last menu still selected.
      closeTicket(el);
      await flush(el);
      expect(selected(el)).toBe("cat-drinks");
      shownMenuIs(el, "cat-drinks", "Bebidas");
      expect(gridNames(el)).toEqual(["Cerveza"]);
      expect(pushHistory).not.toHaveBeenCalled();
      expect(location.pathname).toBe("/app/tabs/counter");
    });

    it("keeps the last menu when the basket is parked", async () => {
      const { el } = await mountApp({ listDefaultZoneOffers: twoMenuProducts });
      const c = await toCounter(el);

      // Switch to the non-default menu and ring a line — the switch sticks mid-order (the control).
      await pickSecondMenu(el);
      await flush(el);
      c.store.addProduct(beer, "1");
      await el.updateComplete;
      expect(selected(el)).toBe("cat-drinks");

      // Parking clears the basket and retains the menu preference.
      emit(c, "park-order", { label: "Table 4" });
      await flush(el);
      expect(c.store.lines).toHaveLength(0);
      expect(selected(el)).toBe("cat-drinks");
    });

    it("with a SINGLE menu the box still names it and the grid shows every product", async () => {
      // The default stubApi ships one menu (`defaultMenu`) with `coffee` on it.
      const { el } = await mountApp();
      await toCounter(el);

      expect(counter(el)!.shadowRoot!.querySelectorAll("till-menu-switcher")).toHaveLength(1);
      await switcher(el)!.updateComplete;
      expect(menuBoxName(switcher(el)!)).toBe(counter(el)!.menus[0]!.name);
      expect(menuBoxRows(switcher(el)!)).toHaveLength(1);
      expect(gridNames(el)).toEqual([coffeeName]);
    });
  });
});

function tableWithoutAllergies() {
  return {
    partyId: "v-2",
    snapshot: {
      answer: "none",
      revision: 3,
      guests: [],
      ticks: [],
      changedAt: null,
      changedBy: null,
    },
    dishes: [],
  };
}

describe("closed floor zone refusals", () => {
  it("refreshes a closed floor zone on the live tick while its seating form is open", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const listZones = vi.fn().mockResolvedValue([{ ...floorZone, closed: true }]);
      const { el } = await mountApp({
        listZones,
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: [...till.capabilities, "take-orders"],
        }),
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      const screen = floor(el)!;
      screen.shadowRoot!.querySelector<HTMLElement>("[data-table=t1]")!.click();
      await screen.updateComplete;
      const seating = screen.shadowRoot!.querySelector("till-seat-dialog");
      expect(seating).not.toBeNull();
      expect(screen.zones[0]!.closed).toBe(true);
      listZones.mockResolvedValue([{ ...floorZone, closed: false }]);
      vi.advanceTimersByTime(15_000);
      await flush(el);
      expect(screen.zones[0]!.closed).toBe(false);
      expect(screen.shadowRoot!.querySelector("till-seat-dialog")).toBe(seating);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a newer zone snapshot when an older live read finishes late", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let answer!: (zones: FloorZone[]) => void;
      const listZones = vi
        .fn()
        .mockResolvedValueOnce([{ ...floorZone, closed: true }])
        .mockImplementationOnce(
          () =>
            new Promise<FloorZone[]>((resolve) => {
              answer = resolve;
            }),
        )
        .mockResolvedValue([{ ...floorZone, closed: false }]);
      const { el } = await mountApp({
        listZones,
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      vi.advanceTimersByTime(15_000);
      await flush(el);
      vi.advanceTimersByTime(15_000);
      await flush(el);
      expect(floor(el)!.zones[0]!.closed).toBe(false);
      answer([{ ...floorZone, closed: true }]);
      await flush(el);
      expect(floor(el)!.zones[0]!.closed).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores a live zone read from the previous operator session", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let answer!: (zones: FloorZone[]) => void;
      const listZones = vi
        .fn()
        .mockResolvedValueOnce([{ ...floorZone, closed: true }])
        .mockImplementationOnce(
          () =>
            new Promise<FloorZone[]>((resolve) => {
              answer = resolve;
            }),
        )
        .mockResolvedValue([{ ...floorZone, closed: false }]);
      const { el } = await mountApp({
        listZones,
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      vi.advanceTimersByTime(15_000);
      await flush(el);
      emit(floor(el)!, "logout");
      await flush(el);
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      expect(floor(el)!.zones[0]!.closed).toBe(false);
      answer([{ ...floorZone, closed: true }]);
      await flush(el);
      expect(floor(el)!.zones[0]!.closed).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the last zone snapshot after a failed live read and follows the next closure", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const listZones = vi
        .fn()
        .mockResolvedValueOnce([{ ...floorZone, closed: false }])
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue([{ ...floorZone, closed: true }]);
      const { el } = await mountApp({
        listZones,
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
      });
      await toCounter(el);
      selectTab(el, "floor");
      await flush(el);
      vi.advanceTimersByTime(15_000);
      await flush(el);
      expect(floor(el)!.zones[0]!.closed).toBe(false);
      vi.advanceTimersByTime(15_000);
      await flush(el);
      expect(floor(el)!.zones[0]!.closed).toBe(true);
      floor(el)!.shadowRoot!.querySelector<HTMLElement>("[data-table=t1]")!.click();
      await floor(el)!.updateComplete;
      expect(floor(el)!.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("refreshes zone closures when returning to the floor", async () => {
    const listZones = vi.fn().mockResolvedValue([{ ...floorZone, closed: true }]);
    const { el } = await mountApp({
      listZones,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [...till.capabilities, "take-orders"],
      }),
      getTablesState: vi.fn().mockResolvedValue([freeTable]),
    });
    await toCounter(el);
    selectTab(el, "floor");
    await flush(el);
    expect(floor(el)!.zones[0]!.closed).toBe(true);
    selectTab(el, "counter");
    await flush(el);
    listZones.mockResolvedValue([{ ...floorZone, closed: false }]);
    selectTab(el, "floor");
    await flush(el);
    expect(floor(el)!.zones[0]!.closed).toBe(false);
    floor(el)!.shadowRoot!.querySelector<HTMLElement>("[data-table=t1]")!.click();
    await floor(el)!.updateComplete;
    expect(floor(el)!.shadowRoot!.querySelector("till-seat-dialog")).not.toBeNull();
  });

  it("reloads the zones when seating hits a closure and keeps the question open", async () => {
    const listZones = vi.fn().mockResolvedValue([floorZone]);
    const { el } = await mountApp({
      listZones,
      getTablesState: vi.fn().mockResolvedValue([freeTable]),
      seatTable: vi.fn().mockRejectedValue({
        code: "service_zone.closed",
        zoneId: "z1",
        closedZoneName: "Terrace",
        closesAt: "22:00",
      }),
    });
    await toCounter(el);
    selectTab(el, "floor");
    await flush(el);
    listZones.mockResolvedValue([{ ...floorZone, closed: true }]);
    const count = listZones.mock.calls.length;
    emit(floor(el)!, "open-table", { tableId: freeTable.id, seated: false, guestCount: 2 });
    await flush(el);
    await expect.poll(() => listZones.mock.calls.length).toBeGreaterThan(count);
    await flush(el);
    expect(currentApi.seatTable).toHaveBeenCalledWith(freeTable.id, 2);
    expect(floor(el)!.zones[0]).toMatchObject({ closed: true });
    const question = () => el.shadowRoot!.querySelector("till-late-send-dialog");
    const dialog = question()!.shadowRoot!.querySelector("wt-dialog")!;
    expect(dialog.heading).toBe(
      fill(t("late_send.zone_closed_at", "es"), { zone: "Terrace", time: "22:00" }),
    );
    expect(tableOrder(el)).not.toBeNull();
    const closed = new Promise((resolve) =>
      dialog.addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await expect.poll(question).toBeNull();
    await expect.poll(() => tableOrder(el)).toBeNull();
    expect(currentApi.seatTable).toHaveBeenCalledOnce();
  });
});

describe("closed floor zone counter refusals", () => {
  it("reloads floor zones on a counter refusal and keeps the basket", async () => {
    const listZones = vi.fn().mockResolvedValue([{ ...floorZone, closed: true }]);
    const { el } = await mountApp({
      listZones,
      parkOrder: vi.fn().mockRejectedValue({ code: "service_zone.closed" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "park-order", { label: "Later" });
    await flush(el);
    await expect.poll(() => listZones.mock.calls.length).toBe(1);
    expect(c.store.lines.map((line) => [line.product.id, line.quantity])).toEqual([
      [coffee.id, "2"],
    ]);
    expect(alertShown(el)?.textContent).toContain(codeMessage("service_zone.closed", "es"));
    vi.mocked(currentApi.parkOrder).mockResolvedValueOnce({
      id: c.store.id,
      orderNumber: 5,
      serviceMode: null,
    });
    selectTab(el, "floor");
    await flush(el);
    expect(floor(el)!.zones[0]).toMatchObject({ closed: true });
  });

  it("ignores a refusal's floor read after the operator session changes", async () => {
    let answer!: (zones: FloorZone[]) => void;
    const listZones = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<FloorZone[]>((resolve) => {
            answer = resolve;
          }),
      )
      .mockResolvedValue([{ ...floorZone, name: "Fresh floor", closed: false }]);
    const { el } = await mountApp({
      listZones,
      parkOrder: vi.fn().mockRejectedValue({ code: "service_zone.closed" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    emit(c, "park-order", {});
    await flush(el);
    await expect.poll(() => listZones.mock.calls.length).toBe(1);
    emit(c, "logout");
    await flush(el);
    await toCounter(el);
    vi.mocked(currentApi.parkOrder).mockResolvedValueOnce({
      id: c.store.id,
      orderNumber: 5,
      serviceMode: null,
    });
    selectTab(el, "floor");
    await flush(el);
    expect(floor(el)!.zones[0]?.name).toBe("Fresh floor");
    answer([{ ...floorZone, name: "Previous session", closed: true }]);
    await flush(el);
    expect(floor(el)!.zones[0]).toMatchObject({ name: "Fresh floor", closed: false });
  });
});

describe("till-app: a box update while a kitchen display's dish move still waits for the server", () => {
  beforeEach(async () => {
    await page.viewport(1280, 900);
  });
  afterEach(resetPage);

  const today = { open: true, isDefault: false, byHand: null, sendsTo: null, why: "open" as const };

  /** An enrolled kitchen display with one queued dish, whose Move has been sent to Barra. */
  async function movedOnKitchenDisplay(deviceMoveDishStation: () => Promise<unknown>) {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        formFactor: kdsFormFactor,
        capabilities: ["take-orders"],
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "dev-1",
        formFactor: "kds",
        kitchenScreens: [stationScreen],
      }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            id: "st-dev",
            name: "Cocina",
            available: true,
            today,
            printersDown: [],
            notices: [],
            queue: [
              {
                orderId: "wo-1",
                orderNumber: 5,
                label: "Table 4",
                queuedAt: "2026-08-17T10:00:00.000Z",
                status: "placed",
                thresholds: {
                  warmAfterMinutes: 5,
                  overdueAfterMinutes: 10,
                  forgottenAfterMinutes: 15,
                },
                items: [
                  {
                    id: "ti-1",
                    allergy: null,
                    workingOrderLineId: "wol-1",
                    state: "queued",
                    name: "Paella",
                    quantity: "2.000",
                    course: null,
                    firedAt: "2026-08-17T10:00:00.000Z",
                  },
                ],
              },
            ],
          },
        ],
      }),
      deviceStations: vi.fn().mockResolvedValue([
        { id: "st-dev", name: "Cocina", displayOrder: 0, active: true, ...today },
        { id: "st-2", name: "Barra", displayOrder: 1, active: true, ...today },
      ]),
      deviceMoveDishStation,
    });
    await flush(el);
    const reload = vi.fn();
    el.reload = reload;
    const screen = station(el)!;
    const queue = () => screen.shadowRoot!.querySelector("till-station-queue")!;
    await expect
      .poll(() => queue()?.shadowRoot!.querySelector('[data-move-station="ti-1"]'))
      .not.toBeNull();
    queue().shadowRoot!.querySelector<HTMLElement>('[data-move-station="ti-1"]')!.click();
    const dialog = () => screen.shadowRoot!.querySelector("till-station-choice-dialog");
    await expect.poll(dialog).not.toBeNull();
    dialog()!.dispatchEvent(
      new CustomEvent("station-chosen", {
        detail: { stationId: "st-2" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(deviceMoveDishStation).toHaveBeenCalledOnce();
    return { el, reload };
  }

  it("shows the bar instead of reloading while the move is unanswered", async () => {
    const { el, reload } = await movedOnKitchenDisplay(vi.fn(() => new Promise(() => {})));
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]")).not.toBeNull();
  });

  it("reloads once the move has been refused, and the refusal is not left unhandled", async () => {
    let refuse!: (error: unknown) => void;
    const { el, reload } = await movedOnKitchenDisplay(
      vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    );
    refuse({ code: "device.forbidden_station" });
    await flush(el);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("reloads once the move has been answered", async () => {
    let answer!: (value: unknown) => void;
    const { el, reload } = await movedOnKitchenDisplay(
      vi.fn(() => new Promise((resolve) => (answer = resolve))),
    );
    answer({ revision: 2, stationId: "st-2", moved: [] });
    await flush(el);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
  });
});
