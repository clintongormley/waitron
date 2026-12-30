import { allergyQueue, allergyNotice } from "../test/kitchen-allergy-fixtures.js";
import { passBoard, passCard } from "../test/pass-board-fixtures.js";
import type { TillStationQueue } from "./widgets/station-queue.js";
import type { TillPassBoard } from "./widgets/pass-board.js";
import { TILL_LIVE_TYPES } from "./api/live-connection.js";
import { groups } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import { sentCurrent, sentDish } from "../test/sent-row-fixtures.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import {
  api,
  floor,
  emit,
  flush,
  lock,
  mountApp,
  openTable,
  party,
  resetAllergyFixture,
  shell,
  signIn,
  table,
  till,
} from "../test/allergy-app-fixture.js";
import { deferred, holdNext } from "../test/clock-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { ServerRouter } from "./api/server-router.js";
import type { CurrentOrders } from "./api/kitchen-api.js";
import { checkBill, tabBill, tabLine } from "../test/party-app-fixture.js";
import { showView } from "./screens/till-table-order-screen.test-helpers.js";
import { formatMoney } from "@waitron/shared";

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale(locale);
});

it.each(["staff_roles", "person_staff_roles"])(
  "%s refreshes the lock-screen staff without reload",
  async (type) => {
    const stream = liveReadFixture();
    const { el } = await mountApp({ readLiveEvents: stream.read });
    await flush(el);
    stream.event("ready");
    await flush(el);
    expect(lock(el)!.shadowRoot!.querySelector('[data-person="new-waiter"]')).toBeNull();
    api.listStaff!.mockResolvedValue([{ personId: "new-waiter", displayName: "New waiter" }]);
    // Deliver only a source the real stream was asked to send.
    if (stream.reads.at(-1)!.types.includes(type))
      stream.event("change", JSON.stringify([{ type }]));
    await vi.waitFor(() =>
      expect(
        lock(el)!.shadowRoot!.querySelector('[data-person="new-waiter"]')?.textContent,
      ).toContain("New waiter"),
    );
  },
);

it.each([false, true])(
  "a POS device receives live changes on the staff lock screen (small screen %s)",
  async (smallScreen) => {
    const stream = liveReadFixture();
    const { el } = await mountApp(
      {
        getTill: vi.fn().mockResolvedValue(till("pos")),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "till-dev", formFactor: "pos" }),
        readLiveEvents: stream.read,
      },
      undefined,
      undefined,
      smallScreen,
    );
    await vi.waitFor(() => expect(stream.reads.at(-1)?.types ?? []).toContain("staff_roles"));
    stream.event("ready");
    api.listStaff!.mockResolvedValue([{ personId: "new-waiter", displayName: "New waiter" }]);
    stream.event("change", '[{"type":"staff_roles"}]');
    await vi.waitFor(() =>
      expect(
        lock(el)!.shadowRoot!.querySelector('[data-person="new-waiter"]')?.textContent,
      ).toContain("New waiter"),
    );
  },
);

it("the till quiets one-box probes on ready and resumes them when its device connection stops", async () => {
  const stream = liveReadFixture();
  const fetchImpl = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ acceptingSales: true, term: 1, nodeId: "box" })),
    );
  const router = new ServerRouter({
    origin: location.origin,
    fetchImpl: async (...args) => (await fetchImpl(...args)).clone(),
    storage: { getItem: () => null, setItem: () => {} },
  });
  const probes = vi.spyOn(router, "probeNow");
  const { el } = await mountApp({ readLiveEvents: stream.read });
  try {
    el.router = router;
    await flush(el);
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    router.start();
    await router.probeNow();
    stream.event("ready");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("pagehide"));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await probes.mock.results.at(-1)!.value;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    await probes.mock.results.at(-1)!.value;
    window.dispatchEvent(new Event("pageshow"));
    stream.event("ready");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    el.remove();
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  } finally {
    router.stop();
  }
});

it("a stream ending resumes one-box probes immediately", async () => {
  const stream = liveReadFixture();
  const router = new ServerRouter({
    origin: location.origin,
    fetchImpl: async () => new Response(JSON.stringify({ acceptingSales: true, term: 1 })),
    storage: { getItem: () => null, setItem: () => {} },
  });
  const probes = vi.spyOn(router, "probeNow");
  const { el } = await mountApp({ readLiveEvents: stream.read });
  try {
    el.router = router;
    await flush(el);
    router.start();
    await router.probeNow();
    stream.event("ready");
    probes.mockClear();
    stream.reads.at(-1)!.end();
    await vi.waitFor(() => expect(probes).toHaveBeenCalled());
    expect(router.waiting).toBe(false);
  } finally {
    router.stop();
  }
});

it("a normal table visit adds no streams or unrelated menu reads", async () => {
  const stream = liveReadFixture();
  const { el } = await mountApp({ readLiveEvents: stream.read });
  await flush(el);
  await signIn(el);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  stream.event("ready");
  await flush(el);
  const streams = stream.reads.length,
    menus = api.menuState!.mock.calls.length;
  emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
  await flush(el);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  expect(stream.reads).toHaveLength(streams);
  expect(api.menuState).toHaveBeenCalledTimes(menus);
  window.dispatchEvent(new Event("pagehide"));
  await flush(el);
  expect(api.menuState).toHaveBeenCalledTimes(menus);
  expect(stream.reads.at(-1)!.signal?.aborted).toBe(true);
});

it("an ended person session locks the till while its device connection stays up", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const stream = liveReadFixture();
  const { el } = await mountApp({
    readLiveEvents: stream.read,
    listIncomingDepartmentTransfers: vi.fn().mockResolvedValue({ receiving: false, requests: [] }),
    listDepartmentSentTransfers: vi.fn().mockResolvedValue({ requests: [] }),
  });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Waiter",
    permissions: ["payment.take"],
  });
  await flush(el);
  stream.event("ready");
  await flush(el);
  api.menuState!.mockRejectedValue({ code: "session.required", status: 401 });
  api.listIncomingDepartmentTransfers!.mockRejectedValue({ code: "session.required", status: 401 });
  await vi.advanceTimersByTimeAsync(15_000);
  await vi.waitFor(() => expect(lock(el)).not.toBeNull());
  expect(stream.reads.at(-1)!.signal?.aborted).toBe(false);
});

it("starts with the till identity before sign-in, adds transfers with the person and keeps the device connection after sign-out", async () => {
  const stream = liveReadFixture();
  const { el } = await mountApp({
    readLiveEvents: stream.read,
    getTill: vi.fn().mockResolvedValue({ ...till("pos"), capabilities: ["take-orders"] }),
    listIncomingDepartmentTransfers: vi.fn().mockResolvedValue({ receiving: false, requests: [] }),
    listDepartmentSentTransfers: vi.fn().mockResolvedValue({ requests: [] }),
  });
  await vi.waitFor(() => expect(stream.reads.length).toBeGreaterThan(0));
  expect(lock(el)).not.toBeNull();
  expect(stream.reads.at(-1)!.types).not.toContain("department_transfer_requests");
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Waiter",
    permissions: ["payment.take"],
  });
  await flush(el);
  expect(stream.reads.at(-1)!.types).toContain("department_transfer_requests");
  emit(shell(el), "logout");
  await vi.waitFor(() => expect(lock(el)).not.toBeNull());
  expect(stream.reads.at(-1)!.types).not.toContain("department_transfer_requests");
  expect(stream.reads.at(-1)!.signal?.aborted).toBe(false);
  stream.event("ready");
  el.remove();
  expect(stream.reads.at(-1)!.signal?.aborted).toBe(true);
});

function expectKitchenTypes(requested: readonly string[]) {
  const types = new Set(requested);
  expect(types).toEqual(new Set([...TILL_LIVE_TYPES.station!, ...TILL_LIVE_TYPES.menu!]));
  for (const type of [
    "staff_roles",
    "person_staff_roles",
    "bill_payments",
    "refunds",
    "sales",
    "tenders",
    "invoice_deliveries",
    "outgoing_mail",
  ])
    expect(types.has(type), type).toBe(false);
}

async function kitchenDisplay(
  kind: "station" | "pass" | "pass_monitor",
  read: ReturnType<typeof vi.fn>,
) {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const stream = liveReadFixture();
  const { el } = await mountApp({
    readLiveEvents: stream.read,
    getTill: vi.fn().mockResolvedValue(till("kds")),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "device-1",
      name: "Display",
      formFactor: "kds",
      kitchenScreens: [{ kind, available: true, stations: [], zones: null }],
    }),
    getDeviceStationScreen: read,
    getDevicePassBoard: read,
    getDevicePassMonitorBoard: read,
  });
  await flush(el);
  expect(stream.reads).toHaveLength(1);
  expectKitchenTypes(stream.reads[0]!.types);
  return { el, stream };
}

it.each([
  "signed out",
  "session ended",
  "setup retry",
  "identity retry",
  "manual retry",
  "setup button retry",
])("Grill opens Station on a devices change and switches subscriptions back (%s)", switchGrill);

async function switchGrill(scenario: string) {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const stream = liveReadFixture();
  const pos = { deviceId: "device-1", formFactor: "pos" };
  const identity = vi.fn().mockResolvedValue(pos);
  const equipment = vi.fn().mockResolvedValue({ ...pos, roles: [] });
  const setup = vi.fn().mockResolvedValue(till("pos"));
  const group = allergyQueue();
  const station = {
    ...grill(),
    queue: [
      { ...group, label: "Pat", items: [{ ...group.items[0], allergy: null, name: "Burger" }] },
    ],
  };
  const { el } = await mountApp({
    getDeviceIdentity: identity,
    getDeviceEquipment: equipment,
    listIncomingDepartmentTransfers: vi.fn().mockResolvedValue({ receiving: false, requests: [] }),
    listDepartmentSentTransfers: vi.fn().mockResolvedValue({ requests: [] }),
    getTill: setup,
    readLiveEvents: stream.read,
    getDeviceStationScreen: vi.fn().mockResolvedValue({ stations: [station] }),
  });
  await flush(el);
  stream.event("ready");
  await flush(el);
  if (scenario === "session ended") {
    const held = holdNext(api.listDefaultZoneOffers);
    await signIn(el);
    await held.asked;
    equipment.mockResolvedValueOnce({ ...pos, formFactor: "kds", roles: [] });
    stream.event("change", '[{"type":"devices"}]');
    await flush(el);
    expect(setup).toHaveBeenCalledOnce();
    held.release();
    await flush(el);
  }
  expect(stream.reads.at(-1)!.types).toContain("bill_payments");
  expect(stream.reads.at(-1)!.types).toContain("devices");
  const changed = () => stream.event("change", '[{"type":"devices"}]');
  api.listStaff!.mockResolvedValue([]);
  changed();
  await flush(el);
  if (scenario !== "session ended") expect(lock(el)).not.toBeNull();
  if (scenario === "signed out") {
    equipment.mockResolvedValueOnce({ deviceId: "another", formFactor: "kds", roles: [] });
    changed();
    await flush(el);
    expect(setup).toHaveBeenCalledOnce();
  }
  identity.mockResolvedValue({
    ...pos,
    formFactor: "kds",
    kitchenScreens: [{ kind: "station", available: true, stations: [], zones: null }],
  });
  equipment.mockResolvedValue({ ...pos, formFactor: "kds", roles: [] });
  setup.mockResolvedValue(till("kds"));
  if (scenario === "identity retry") identity.mockRejectedValueOnce(new Error("offline"));
  if (scenario === "manual retry")
    api.getDeviceStationScreen!.mockRejectedValueOnce(new Error("offline"));
  if (scenario.startsWith("setup")) setup.mockRejectedValueOnce(new Error("offline"));
  changed();
  await flush(el);
  if (scenario === "session ended") {
    expect(shell(el)).not.toBeNull();
    api.listIncomingDepartmentTransfers!.mockRejectedValue({
      code: "session.required",
      status: 401,
    });
    await vi.advanceTimersByTimeAsync(15_000);
  }
  if (scenario === "manual retry" || scenario === "setup button retry") {
    setup.mockRejectedValueOnce(new Error("offline"));
    lock(el)!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await flush(el);
  }
  if (scenario.endsWith("retry")) {
    expect(lock(el)).not.toBeNull();
    await vi.advanceTimersByTimeAsync(15_000);
  }
  await flush(el);
  const screen = el.shadowRoot!.querySelector("till-station-screen");
  expect(
    screen?.shadowRoot?.querySelector<TillStationQueue>("till-station-queue")?.groups[0],
  ).toMatchObject({ label: "Pat", items: [{ name: "Burger" }] });
  expect(stream.reads.at(-2)!.signal?.aborted).toBe(true);
  expectKitchenTypes(stream.reads.at(-1)!.types);
  expect(el.shadowRoot!.textContent).not.toContain(t("boot.error"));
  identity.mockResolvedValue(pos);
  setup.mockResolvedValue(till("pos"));
  emit(el.shadowRoot!.querySelector("till-station-screen")!, "kitchen-screen-changed");
  await flush(el);
  expect(stream.reads.at(-2)!.signal?.aborted).toBe(true);
  expect(stream.reads.at(-1)!.types).toContain("bill_payments");
}

it.each(["pass", "pass_monitor"] as const)(
  "a devices change opens %s from sign-in",
  async (kind) => {
    const stream = liveReadFixture();
    const pos = { deviceId: "device-1", formFactor: "pos" };
    const identity = vi.fn().mockResolvedValue(pos);
    const equipment = vi.fn().mockResolvedValue({ ...pos, roles: [] });
    const setup = vi.fn().mockResolvedValue(till("pos"));
    const board = passBoard({ inProgress: [passCard()] });
    const read = vi.fn().mockResolvedValue({ board, stations: [], zones: null });
    const { el } = await mountApp({
      getDeviceIdentity: identity,
      getDeviceEquipment: equipment,
      getTill: setup,
      readLiveEvents: stream.read,
      getDevicePassBoard: read,
      getDevicePassMonitorBoard: read,
    });
    await flush(el);
    stream.event("ready");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    identity.mockResolvedValue({
      ...pos,
      formFactor: "kds",
      kitchenScreens: [{ kind, available: true, stations: [], zones: null }],
    });
    setup.mockResolvedValue(till("kds"));
    equipment.mockResolvedValue({ ...pos, formFactor: "kds", roles: [] });
    stream.event("change", '[{"type":"devices"}]');
    await flush(el);
    const display = el
      .shadowRoot!.querySelector("till-pass-screen")
      ?.shadowRoot?.querySelector<TillPassBoard>("till-pass-board");
    expect(display?.mode).toBe(kind === "pass" ? "pass" : "monitor");
    expect(display?.board.inProgress[0]?.key).toBe("bill:order-1");
  },
);

function grill() {
  return {
    id: "station-1",
    name: "Grill",
    available: true,
    printersDown: [],
    today: { open: true, isDefault: false, byHand: null, sendsTo: null, why: "open" },
    queue: [],
    notices: [],
  };
}

it("a kitchen display shows orders and cancellations live and polls through an outage", async () => {
  const station = grill();
  const empty = { stations: [station] };
  const group = allergyQueue();
  const order = {
    stations: [{ ...station, queue: [{ ...group, items: group.items.slice(0, 1) }] }],
  };
  const cancelled = {
    stations: [{ ...station, notices: [{ ...allergyNotice("removed"), kind: "void" }] }],
  };
  const read = vi.fn().mockResolvedValue(empty);
  const { el, stream } = await kitchenDisplay("station", read);
  const router = new ServerRouter({
    origin: location.origin,
    fetchImpl: vi.fn(),
    storage: { getItem: () => null, setItem: () => {} },
  });
  const live = vi.spyOn(router, "setLive");
  el.router = router;
  const screen = () => el.shadowRoot!.querySelector("till-station-screen")!;
  const queue = () => screen().shadowRoot!.querySelector<TillStationQueue>("till-station-queue")!;
  stream.event("ready");
  await flush(el);
  expect(live).toHaveBeenLastCalledWith(true);
  expect(queue().groups).toHaveLength(0);
  read.mockResolvedValue(order);
  stream.event("change", '[{"type":"ticket_items"}]');
  await flush(el);
  expect(queue().groups[0]?.items[0]?.name).toBe("Soup cook");
  read.mockResolvedValue(cancelled);
  stream.event("change", '[{"type":"kitchen_notices"}]');
  await flush(el);
  expect(queue().groups).toHaveLength(0);
  expect(queue().notices).toMatchObject([{ kind: "void", lineName: "Soup cook" }]);
  stream.reads.at(-1)!.end();
  await flush(el);
  expect(live).toHaveBeenLastCalledWith(false);
  read.mockResolvedValue(order);
  await vi.advanceTimersByTimeAsync(15000);
  await flush(el);
  expect(queue().groups).toHaveLength(1);
  await vi.waitFor(() => expect(stream.reads.length).toBeGreaterThan(1), { timeout: 2500 });
  read.mockResolvedValue(empty);
  stream.event("ready");
  await flush(el);
  expect(queue().groups).toHaveLength(0);
  emit(screen(), "device-unauthorized");
  await flush(el);
  stream.event("ready");
  await flush(el);
  read.mockResolvedValue(order);
  stream.event("change", '[{"type":"ticket_items"}]');
  await flush(el);
  expect(queue().groups).toHaveLength(1);
  api.getDeviceIdentity!.mockRejectedValue({ code: "device.unauthorized" });
  stream.event("session-invalid", '{"code":"device.unauthorized"}');
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-enrol-screen")).not.toBeNull());
});

it.each(["pass", "pass_monitor"] as const)(
  "a kitchen display shows new orders live on %s",
  async (kind) => {
    const data = { board: passBoard({ inProgress: [] }), stations: [], zones: null };
    const read = vi.fn().mockResolvedValue(data);
    const { el, stream } = await kitchenDisplay(kind, read);
    const board = () =>
      el
        .shadowRoot!.querySelector("till-pass-screen")!
        .shadowRoot!.querySelector<TillPassBoard>("till-pass-board")!.board;
    stream.event("ready");
    await flush(el);
    expect(board().inProgress).toHaveLength(0);
    read.mockResolvedValue({ ...data, board: passBoard({ inProgress: [passCard()] }) });
    stream.event("change", '[{"type":"ticket_items"}]');
    await flush(el);
    expect(board().inProgress[0]?.key).toBe("bill:order-1");
  },
);

it("a revoked live device goes back to the join screen", async () => {
  const stream = liveReadFixture();
  const { el } = await mountApp({ readLiveEvents: stream.read });
  await vi.waitFor(() => expect(stream.reads.length).toBeGreaterThan(0));
  api.getDeviceIdentity!.mockRejectedValue({ code: "device.unauthorized" });
  stream.event("session-invalid", '{"code":"device.unauthorized"}');
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-enrol-screen")).not.toBeNull());
  expect(stream.reads.at(-1)!.signal?.aborted).toBe(true);
});

it("re-reads table allergies on change and quiets their timer while connected", async () => {
  const stream = liveReadFixture();
  const { el } = await mountApp({ readLiveEvents: stream.read });
  await openTable(el);
  const read = api.readPartyAllergy!;
  expect(stream.reads.length).toBeGreaterThan(0);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  stream.event("ready");
  await vi.advanceTimersByTimeAsync(0);
  const before = read.mock.calls.length;
  stream.event("change", '[{"type":"parties"}]');
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(before + 1));
  stream.event("change", '[{"type":"device_profile_admission_roles"}]');
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(before + 2));
  stream.event("change", '[{"type":"devices"}]');
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(before + 3));
  await vi.advanceTimersByTimeAsync(15_000);
  expect(read).toHaveBeenCalledTimes(before + 3);
});

it("a workforce-disabled till opens its shared connection without clocking interests", async () => {
  const stream = liveReadFixture();
  const { el } = await mountApp({
    readLiveEvents: stream.read,
    getTill: vi.fn().mockResolvedValue({ ...till("pos"), clockingAvailable: false }),
  });
  await signIn(el);
  expect(stream.reads.at(-1)!.types).not.toContain("time_entries");
  stream.event("ready");
  await flush(el);
  expect(stream.reads.at(-1)!.signal?.aborted).toBe(false);
});

it.each(["working_orders", "working_order_lines", "order_drafts"])(
  "live %s changes immediately reread the open draft and bills",
  async (type) => {
    const stream = liveReadFixture();
    const { el } = await mountApp({ readLiveEvents: stream.read });
    await openTable(el);
    stream.event("ready");
    await flush(el);
    const drafts = api.listDrafts!.mock.calls.length;
    const bills = api.getPartyBills!.mock.calls.length;
    stream.event("change", JSON.stringify([{ type }]));
    await flush(el);
    expect(api.listDrafts).toHaveBeenCalledTimes(drafts + 1);
    expect(api.getPartyBills).toHaveBeenCalledTimes(bills + 1);
  },
);

it.each([false, true])(
  "shows the Counter's newly sent dish on the open bill on a POS device (small screen %s)",
  async (smallScreen) => {
    const stream = liveReadFixture();
    if (smallScreen)
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const { el } = await mountApp(
      {
        readLiveEvents: stream.read,
        reprintOrder: vi.fn().mockResolvedValue(undefined),
        getTill: vi.fn().mockResolvedValue(till("pos")),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "till-dev", formFactor: "pos" }),
      },
      undefined,
      undefined,
      smallScreen,
    );
    const order = await openTable(el);
    if (!smallScreen) {
      stream.event("ready");
      await flush(el);
    }
    await showView(order, "order", { ifShown: true });
    const sent = order.shadowRoot!.querySelector("till-sent-orders")!;
    expect(sent.shadowRoot!.textContent).not.toContain("Hake");
    expect(order.orderId).toBe("wo-4");

    const before = order.currentOrders!;
    const delayed = deferred<CurrentOrders>();
    if (!smallScreen) {
      api.readCurrentOrders!.mockReturnValueOnce(delayed.promise);
      emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
      await flush(el);
      expect(api.readCurrentOrders!.mock.results.at(-1)?.value).toBe(delayed.promise);
    }
    const updated: CurrentOrders = {
      ...before,
      revision: 4,
      ungrouped: [
        {
          lineId: "hake",
          workingOrderId: "wo-4",
          lineNo: 1,
          billStatus: "open",
          name: "Hake",
          courseId: null,
          quantity: "1.000",
          unitPrecision: 0,
          netAmount: "17.50",
          servedQuantity: "0.000",
          servedAt: null,
          readyAt: null,
          requestedAt: null,
          firedAt: null,
          released: true,
          kitchen: null,
          note: null,
          extras: [],
        },
      ],
    };
    api.readCurrentOrders!.mockResolvedValue(updated);
    if (!smallScreen) stream.event("change", '[{"type":"working_order_lines"}]');
    else await vi.advanceTimersByTimeAsync(15_000);
    await flush(el);
    const fresh = sent.shadowRoot!.textContent;

    delayed.resolve(before);
    await flush(el);
    expect(fresh).toContain("Hake");
    expect(sent.shadowRoot!.textContent).toContain("Hake");
    expect(order.orderId).toBe("wo-4");
  },
);

it.each(["lines", "groups"])(
  "keeps a bill switch's successful read when the background %s read fails",
  async (failed) => {
    const stream = liveReadFixture();
    const before = { lines: [tabLine], revision: 3 };
    const { el } = await mountApp({
      readLiveEvents: stream.read,
      getPartyBills: vi.fn().mockResolvedValue([tabBill, checkBill]),
      getTabLines: vi.fn().mockResolvedValue(before),
    });
    const order = await openTable(el);
    stream.event("ready");
    await flush(el);
    expect(order.lines).toEqual([tabLine]);

    const switched = deferred<typeof before>();
    api.readCurrentOrders!.mockResolvedValue({ ...order.currentOrders!, revision: 4 });
    api.getTabLines!.mockReturnValueOnce(switched.promise);
    emit(order, "switch-bill", { workingOrderId: "wo-check" });
    await flush(el);
    expect(order.orderId).toBe("wo-check");
    expect(api.getTabLines!.mock.results.at(-1)?.value).toBe(switched.promise);

    api.getTabLines!.mockResolvedValue({ lines: [], revision: 0 });
    const reads = api.getTabLines!.mock.calls.length;
    const refused = failed === "lines" ? api.getTabLines! : api.listGroups!;
    refused.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    stream.event("change", '[{"type":"working_orders"}]');
    await flush(el);
    switched.resolve({ lines: [], revision: 0 });
    await flush(el);

    expect(api.getTabLines).toHaveBeenCalledTimes(reads + 1);
    expect(order.lines).toEqual([]);
    expect(order.currentOrders?.revision).toBe(4);
  },
);

it.each([
  [false, "live"],
  [true, "timer"],
  [true, "timer retry"],
] as const)(
  "updates the table's outstanding amount when a sibling bill changes (small screen %s, %s)",
  async (smallScreen, refresh) => {
    const stream = liveReadFixture();
    if (smallScreen)
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const floorWith = (revision: number, outstanding: string) => [
      table("t4", "4", party({ revision, outstanding, billCount: 2 })),
    ];
    const first = { ...tabBill, total: "89.90", outstanding: "89.90" };
    const sibling = { ...checkBill, total: "19.00", outstanding: "19.00" };
    const { el } = await mountApp(
      {
        readLiveEvents: stream.read,
        getTill: vi.fn().mockResolvedValue(till("pos")),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "till-dev", formFactor: "pos" }),
        getPartyBills: vi.fn().mockResolvedValue([first, sibling]),
        getTablesState: vi.fn().mockResolvedValue(floorWith(3, "108.90")),
      },
      undefined,
      undefined,
      smallScreen,
    );
    const order = await openTable(el);
    if (refresh === "live") {
      stream.event("ready");
      await flush(el);
    }
    await showView(order, "order", { ifShown: true });
    const outstanding = () =>
      order.shadowRoot!.querySelector("[data-party-outstanding]")?.textContent;
    expect(outstanding()).toBe(formatMoney("108.90", "en"));

    api.getPartyBills!.mockResolvedValue([
      first,
      { ...sibling, total: "36.50", outstanding: "36.50" },
    ]);
    api.getTablesState!.mockResolvedValue(floorWith(4, "126.40"));
    const floorReads = api.getTablesState!.mock.calls.length;
    if (refresh === "timer retry") {
      api.getTablesState!.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await vi.advanceTimersByTimeAsync(15_000);
      await flush(el);
      // Still to pay is summed from the bills read, which answered.
      expect(outstanding()).toBe(formatMoney("126.40", "en"));
      expect(api.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
    }
    if (refresh === "live") stream.event("change", '[{"type":"working_orders"}]');
    else await vi.advanceTimersByTimeAsync(15_000);
    await flush(el);

    expect(outstanding()).toBe(formatMoney("126.40", "en"));
    const expectedReads = floorReads + (refresh === "timer retry" ? 2 : 1);
    expect(api.getTablesState).toHaveBeenCalledTimes(expectedReads);
    expect(order.orderId).toBe("wo-4");
    if (refresh === "timer retry") {
      await vi.advanceTimersByTimeAsync(15_000);
      await flush(el);
      expect(api.getTablesState).toHaveBeenCalledTimes(expectedReads);
    }
  },
);

it("the bill-draft timer quiets while connected and resumes after a connection ends", async () => {
  const stream = liveReadFixture();
  const { el } = await mountApp({ readLiveEvents: stream.read });
  await openTable(el);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  el.api = { ...api } as unknown as import("./api/client.js").TillApi;
  await vi.advanceTimersByTimeAsync(0);
  await el.updateComplete;
  stream.event("ready");
  await vi.advanceTimersByTimeAsync(0);
  const drafts = api.listDrafts!.mock.calls.length;
  await vi.advanceTimersByTimeAsync(15_000);
  await el.updateComplete;
  expect(api.listDrafts).toHaveBeenCalledTimes(drafts);
  stream.reads.at(-1)!.end();
  await vi.advanceTimersByTimeAsync(0);
  const resumed = api.listDrafts!.mock.calls.length;
  expect(resumed).toBe(drafts + 1);
  await vi.advanceTimersByTimeAsync(15_000);
  await el.updateComplete;
  expect(api.listDrafts).toHaveBeenCalledTimes(resumed + 1);
});

it("a bill change during a draft read queues a fresh read", async () => {
  const stream = liveReadFixture();
  const { el } = await mountApp({ readLiveEvents: stream.read });
  await openTable(el);
  stream.event("ready");
  await flush(el);
  const answer = await api.listDrafts!.mock.results.at(-1)!.value;
  let release!: (value: typeof answer) => void;
  api.listDrafts!.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const before = api.listDrafts!.mock.calls.length;
  stream.event("change", '[{"type":"working_orders"}]');
  await flush(el);
  stream.event("change", '[{"type":"working_orders"}]');
  await flush(el);
  expect(api.listDrafts).toHaveBeenCalledTimes(before + 1);
  release(answer);
  await flush(el);
  expect(api.listDrafts).toHaveBeenCalledTimes(before + 2);
});

it("a change during a focus-started draft read queues a fresh read while connected", async () => {
  const stream = liveReadFixture();
  const { el } = await mountApp({ readLiveEvents: stream.read });
  await openTable(el);
  stream.event("ready");
  await flush(el);
  const answer = await api.listDrafts!.mock.results.at(-1)!.value;
  let release!: (value: typeof answer) => void;
  api.listDrafts!.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const before = api.listDrafts!.mock.calls.length;
  window.dispatchEvent(new Event("focus"));
  await flush(el);
  expect(api.listDrafts).toHaveBeenCalledTimes(before + 1);
  stream.event("change", '[{"type":"working_orders"}]');
  await flush(el);
  expect(api.listDrafts).toHaveBeenCalledTimes(before + 1);
  release(answer);
  await flush(el);
  expect(api.listDrafts).toHaveBeenCalledTimes(before + 2);
});

it.each(["focus", "visibilitychange"])(
  "%s refreshes bills after a hidden live change",
  async (event) => {
    const stream = liveReadFixture();
    const { el } = await mountApp({ readLiveEvents: stream.read });
    await openTable(el);
    stream.event("ready");
    await flush(el);
    const bills = api.getPartyBills!.mock.calls.length;
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    try {
      stream.event("change", '[{"type":"working_orders"}]');
      await flush(el);
      expect(api.getPartyBills).toHaveBeenCalledTimes(bills);
      hidden.mockReturnValue(false);
      (event === "focus" ? window : document).dispatchEvent(new Event(event));
      await flush(el);
      expect(api.getPartyBills).toHaveBeenCalledTimes(bills + 1);
    } finally {
      hidden.mockRestore();
    }
  },
);

it("refreshes waiting courses while connected without rereading drafts and stops after service", async () => {
  const stream = liveReadFixture();
  const dish = sentDish("tea", { workingOrderId: "wo-4" });
  const data = sentCurrent([dish]);
  const wait = {
    workingOrderId: "wo-4",
    groupId: null,
    courseId: null,
    waitingSince: dish.firedAt!,
  };
  data.courseLateness = [{ ...wait, band: "overdue" }];
  const { el } = await mountApp({
    readLiveEvents: stream.read,
    readCurrentOrders: vi.fn().mockResolvedValue(data),
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  const order = await openTable(el);
  stream.event("ready");
  await flush(el);
  expect(order.currentOrders?.courseLateness?.[0]?.band).toBe("overdue");
  api.listGroups!.mockResolvedValueOnce({ revision: 4, groups: [groups[0]!], printProblems: [] });
  const slow = deferred<CurrentOrders>();
  api.readCurrentOrders!.mockReturnValueOnce(slow.promise);
  stream.event("change", '[{"type":"working_order_lines"}]');
  await flush(el);
  expect(api.readCurrentOrders!.mock.results.at(-1)?.value).toBe(slow.promise);
  const drafts = api.listDrafts!.mock.calls.length;
  api.readCurrentOrders!.mockResolvedValue({
    ...data,
    courseLateness: [{ ...wait, band: "forgotten" }],
  });
  await vi.advanceTimersByTimeAsync(15_000);
  stream.event("keepalive");
  await flush(el);
  expect(order.currentOrders?.courseLateness?.[0]?.band).toBe("forgotten");
  expect(api.listDrafts).toHaveBeenCalledTimes(drafts);
  slow.resolve(data);
  await flush(el);
  expect(order.groups).toEqual([groups[0]]);
  expect(order.currentOrders?.courseLateness?.[0]?.band).toBe("forgotten");
  api.readCurrentOrders!.mockResolvedValue(
    sentCurrent([{ ...dish, servedAt: dish.firedAt, servedQuantity: "1.000" }]),
  );
  await vi.advanceTimersByTimeAsync(15_000);
  stream.event("keepalive");
  await flush(el);
  expect(order.currentOrders?.courseLateness).toBeUndefined();
  const reads = api.readCurrentOrders!.mock.calls.length;
  await vi.advanceTimersByTimeAsync(15_000);
  stream.event("keepalive");
  expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads);
});
