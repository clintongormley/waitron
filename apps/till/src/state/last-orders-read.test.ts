import { afterEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import type { LastOrdersState } from "@waitron/shared";
import type { DishMark } from "./last-orders.js";
import { LastOrdersRead, type LastOrdersApi, type LastOrdersTarget } from "./last-orders-read.js";
import { TillMenuOffers } from "./till-menu-offers.js";
import { WorkingOrderStore } from "./working-order.js";
import { beer } from "../screens/till-table-order-screen.test-helpers.js";

class ReadHost extends LitElement {
  target: LastOrdersTarget = { zoneId: "" };
  readonly read = new LastOrdersRead(this, () => this.target);
  renders = 0;
  protected override render() {
    this.renders += 1;
    return null;
  }
}
customElements.define("last-orders-read-host", ReadHost);

const MINUTE = 60_000;

const answer = (stopsAt: string | null, now = new Date()): LastOrdersState => ({
  stations: [{ id: "st-kitchen", name: "Kitchen" }],
  menus: [],
  dishes: [
    {
      menuId: "m-lunch",
      menuItemId: "mi-main",
      stopsAt,
      stationId: stopsAt === null ? null : "st-kitchen",
      ownStop: stopsAt !== null,
      noPreparation: false,
    },
  ],
  now: now.toISOString(),
  timeZone: "Europe/Madrid",
});

const hosts: ReadHost[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const host of hosts.splice(0)) host.remove();
});

/** Mounts a screen whose reads answer a main stopping `stopsIn` from each read. */
async function mount(target: Partial<LastOrdersTarget>, stopsIn = 5 * MINUTE) {
  const lastOrders = vi.fn<LastOrdersApi["lastOrders"]>(async () => {
    const now = Date.now();
    return answer(new Date(now + stopsIn).toISOString(), new Date(now));
  });
  const host = document.createElement("last-orders-read-host") as ReadHost;
  host.target = { zoneId: "", api: { lastOrders }, ...target };
  document.body.append(host);
  hosts.push(host);
  await settle(host);
  return { host, lastOrders };
}

async function settle(host: ReadHost) {
  await host.updateComplete;
  await (vi.isFakeTimers()
    ? vi.advanceTimersByTimeAsync(0)
    : new Promise((resolve) => setTimeout(resolve)));
  await host.updateComplete;
}

async function retarget(host: ReadHost, change: Partial<LastOrdersTarget>) {
  host.target = { ...host.target, ...change };
  host.requestUpdate();
  await settle(host);
}

/** The till's menu offers, telling `orders` of each poll as the till tells its orders. */
function polls(host: ReadHost, ...orders: WorkingOrderStore[]) {
  const offers = new TillMenuOffers({
    noteSetupRevision: () => {},
    counterServiceZoneId: () => "zone-elsewhere",
    tableZoneId: () => undefined,
    store: () => orders[0],
    draftSync: () => undefined,
    partylessDraft: () => orders[1],
  } as unknown as ConstructorParameters<typeof TillMenuOffers>[0]);
  return async (
    zoneId: string,
    { period = "Lunch", setup = "setup-1", lastOrders = "lo-1", open = true } = {},
  ) => {
    offers.onMenuState(zoneId, {
      service: {
        open,
        zoneOpen: true,
        periodName: period,
        periodOccurrenceKey: null,
        closedZoneName: null,
        keepOpen: null,
      },
      menus: [],
      unavailable: { products: [], optionLabels: [] },
      setupRevision: setup,
      lastOrdersRevision: lastOrders,
    });
    await settle(host);
  };
}

describe("LastOrdersRead", () => {
  it("reads the open order's last orders once its zone is known, and redraws with them", async () => {
    const { host, lastOrders } = await mount({ zoneId: "", billId: "bill-1" });
    expect(lastOrders).not.toHaveBeenCalled();
    expect(host.read.state).toBeUndefined();
    const before = host.renders;
    await retarget(host, { zoneId: "zone-1" });
    expect(lastOrders).toHaveBeenCalledOnce();
    expect(lastOrders.mock.calls[0]!.slice(0, 2)).toEqual(["zone-1", "bill-1"]);
    expect(host.read.state?.dishState("mi-main")).toBe("clock");
    expect(host.renders - before).toBe(2);
  });

  it("reads nothing while no period is running, and reads once one opens", async () => {
    const { lastOrders, host } = await mount({ zoneId: "zone-1", closed: true });
    expect(lastOrders).not.toHaveBeenCalled();
    await retarget(host, { closed: false });
    expect(lastOrders).toHaveBeenCalledOnce();
  });

  it("reads again for another bill, showing the answer it has until the newest read's arrives", async () => {
    const { host, lastOrders } = await mount({ zoneId: "zone-1", billId: "bill-1" });
    let late!: (state: LastOrdersState) => void;
    let signal: AbortSignal | undefined;
    lastOrders.mockImplementationOnce((_zone, _bill, options) => {
      signal = options?.signal;
      return new Promise((resolve) => (late = resolve));
    });
    await retarget(host, { billId: "bill-2" });
    expect(lastOrders.mock.calls[1]!.slice(0, 2)).toEqual(["zone-1", "bill-2"]);
    expect(host.read.state?.dish("mi-main")?.stopsAt).not.toBeNull();
    lastOrders.mockResolvedValueOnce(answer(null));
    await retarget(host, { billId: "bill-3" });
    expect(signal?.aborted).toBe(true);
    expect(host.read.state?.dish("mi-main")?.stopsAt).toBeNull();
    late(answer(new Date().toISOString()));
    await settle(host);
    expect(host.read.state?.dish("mi-main")?.stopsAt).toBeNull();
  });

  it("puts an answer only on the order of the zone and bill it was read for, while the screen is shown", async () => {
    const first = new WorkingOrderStore();
    const { host, lastOrders } = await mount({ zoneId: "zone-1", billId: "bill-1", store: first });
    expect(first.lastOrders).toBe(host.read.state);
    const second = new WorkingOrderStore();
    lastOrders.mockRejectedValueOnce(new Error("offline"));
    await retarget(host, { billId: "bill-2", store: second });
    expect(first.lastOrders).toBeUndefined();
    expect(second.lastOrders).toBeUndefined();
    expect(host.read.state).toBeUndefined();
    await retarget(host, { billId: "bill-3" });
    expect(second.lastOrders).toBe(host.read.state);
    host.remove();
    expect(second.lastOrders).toBeUndefined();
    document.body.append(host);
    await settle(host);
    expect(lastOrders).toHaveBeenCalledTimes(4);
    expect(second.lastOrders).toBe(host.read.state);
  });

  it("drops the answer of another zone at once, and cancels its read when the screen goes", async () => {
    const { host, lastOrders } = await mount({ zoneId: "zone-1" });
    let signal: AbortSignal | undefined;
    lastOrders.mockImplementationOnce((_zone, _bill, options) => {
      signal = options?.signal;
      return new Promise(() => {});
    });
    await retarget(host, { zoneId: "zone-2" });
    expect(lastOrders).toHaveBeenCalledTimes(2);
    expect(host.read.state).toBeUndefined();
    host.remove();
    expect(signal?.aborted).toBe(true);
  });

  it("reads again after the first dish is added and after a send, never while sending", async () => {
    const store = new WorkingOrderStore();
    const { host, lastOrders } = await mount({ zoneId: "zone-1", billId: "bill-1", store });
    store.addProduct(beer, "1");
    await retarget(host, {});
    expect(lastOrders).toHaveBeenCalledTimes(2);
    store.addProduct(beer, "1");
    await retarget(host, {});
    expect(lastOrders).toHaveBeenCalledTimes(2);
    store.sending = true;
    await retarget(host, {});
    expect(lastOrders).toHaveBeenCalledTimes(2);
    store.sending = false;
    await retarget(host, {});
    expect(lastOrders).toHaveBeenCalledTimes(3);
  });

  it("reads again when a poll of its zone says the service, setup or last orders moved", async () => {
    const store = new WorkingOrderStore();
    const { host, lastOrders } = await mount({ zoneId: "zone-1", store });
    const poll = polls(host, new WorkingOrderStore(), store);
    await poll("zone-1");
    await poll("zone-1");
    await poll("zone-2");
    await poll("zone-2", { period: "Dinner" });
    expect(lastOrders).toHaveBeenCalledTimes(1);
    await poll("zone-1", { period: "Dinner" });
    expect(lastOrders).toHaveBeenCalledTimes(2);
    await poll("zone-1", { period: "Dinner", setup: "setup-2" });
    expect(lastOrders).toHaveBeenCalledTimes(3);
    await poll("zone-1", { period: "Dinner", setup: "setup-2", lastOrders: "lo-2" });
    expect(lastOrders).toHaveBeenCalledTimes(4);
    host.remove();
    await poll("zone-1");
    expect(lastOrders).toHaveBeenCalledTimes(4);
  });

  it("reads again while no period is running only when a poll says last orders moved", async () => {
    const store = new WorkingOrderStore();
    const { host, lastOrders } = await mount({ zoneId: "zone-1", billId: "bill-1", store });
    const poll = polls(host, store);
    await poll("zone-1");
    await retarget(host, { closed: true });
    await poll("zone-1", { open: false });
    expect(lastOrders).toHaveBeenCalledTimes(2);
    await poll("zone-1", { open: false });
    store.addProduct(beer, "1");
    await retarget(host, {});
    store.sending = true;
    await retarget(host, {});
    store.sending = false;
    await retarget(host, {});
    expect(lastOrders).toHaveBeenCalledTimes(2);
    await poll("zone-1", { open: false, lastOrders: "lo-2" });
    expect(lastOrders).toHaveBeenCalledTimes(3);
  });

  it("reads again at a poll once the tablet's clock and its steady clock disagree by over a minute", async () => {
    const store = new WorkingOrderStore();
    const { host, lastOrders } = await mount({ zoneId: "zone-1", store });
    const poll = polls(host, store);
    await poll("zone-1");
    expect(lastOrders).toHaveBeenCalledTimes(1);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * MINUTE);
    await poll("zone-1");
    expect(lastOrders).toHaveBeenCalledTimes(2);
  });

  it("keeps its answer when a read fails, and reads again at the next poll", async () => {
    const store = new WorkingOrderStore();
    const { host, lastOrders } = await mount({ zoneId: "zone-1", store });
    const poll = polls(host, store);
    await poll("zone-1");
    lastOrders.mockRejectedValueOnce(new Error("offline"));
    await poll("zone-1", { lastOrders: "lo-2" });
    expect(lastOrders).toHaveBeenCalledTimes(2);
    expect(store.lastOrders?.dishState("mi-main")).toBe("clock");
    await poll("zone-1", { lastOrders: "lo-2" });
    expect(lastOrders).toHaveBeenCalledTimes(3);
    await poll("zone-1", { lastOrders: "lo-2" });
    expect(lastOrders).toHaveBeenCalledTimes(3);
  });

  it("tells its order at each moment a mark changes, and keeps no timer after the last", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const store = new WorkingOrderStore();
    await mount({ zoneId: "zone-1", store }, 10.5 * MINUTE);
    const moved = vi.fn();
    store.on("last-orders", moved);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(30_000 - 1);
    expect(moved).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(moved).toHaveBeenCalledOnce();
    expect(store.lastOrders?.dishState("mi-main")).toBe("clock");
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(moved).toHaveBeenCalledTimes(11);
    expect(store.lastOrders?.dishState("mi-main")).toBe("stopped");
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["at the stop", 0, ["stopped"]],
    ["0.25 ms before a stop that passes while the screen is told", 0.25, ["clock", "stopped"]],
  ])("shows a dish stopped, once, when its timer wakes %s", async (_when, early, expected) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let steadyNow = 1_000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => steadyNow);
    let stopListening = () => {};
    try {
      const store = new WorkingOrderStore();
      await mount({ zoneId: "zone-1", store }, 2_500);
      const marks: DishMark[] = [];
      stopListening = store.on("last-orders", () => {
        marks.push(store.lastOrders!.dishState("mi-main"));
        steadyNow = 3_500.25;
      });
      steadyNow = 3_500 - early;
      await vi.advanceTimersByTimeAsync(2_500);
      await vi.advanceTimersByTimeAsync(10);
      expect(marks).toEqual(expected);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      stopListening();
      clock.mockRestore();
    }
  });
});
