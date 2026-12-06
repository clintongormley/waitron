import { afterEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import type { LastOrdersState } from "@waitron/shared";
import {
  LastOrdersRead,
  lastOrdersOf,
  type LastOrdersApi,
  type LastOrdersTarget,
} from "./last-orders-read.js";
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

const answer = (stopsAt: string | null): LastOrdersState => ({
  stations: [{ id: "st-kitchen", name: "Kitchen" }],
  menus: [],
  dishes: [
    {
      menuId: "m-lunch",
      menuItemId: "mi-main",
      stopsAt,
      stationId: stopsAt === null ? null : "st-kitchen",
      noPreparation: false,
    },
  ],
  now: new Date().toISOString(),
});

let zones = 0;
/** A zone no other test has polled, since the poll notes are shared by every till on the page. */
const freshZone = () => `zone-${++zones}`;

const hosts: ReadHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

async function mount(target: Partial<LastOrdersTarget>) {
  const lastOrders = vi.fn<LastOrdersApi["lastOrders"]>(async () =>
    answer(new Date(Date.now() + 5 * 60_000).toISOString()),
  );
  const host = document.createElement("last-orders-read-host") as ReadHost;
  host.target = { zoneId: "", api: { lastOrders }, ...target };
  document.body.append(host);
  hosts.push(host);
  await settle(host);
  return { host, lastOrders };
}

async function settle(host: ReadHost) {
  await host.updateComplete;
  await new Promise((resolve) => setTimeout(resolve));
  await host.updateComplete;
}

async function retarget(host: ReadHost, change: Partial<LastOrdersTarget>) {
  host.target = { ...host.target, ...change };
  host.requestUpdate();
  await settle(host);
}

describe("LastOrdersRead", () => {
  it("reads the open order's last orders once its zone is known, and redraws with them", async () => {
    const zoneId = freshZone();
    const { host, lastOrders } = await mount({ zoneId: "", billId: "bill-1" });
    expect(lastOrders).not.toHaveBeenCalled();
    expect(host.read.state).toBeUndefined();
    const before = host.renders;
    await retarget(host, { zoneId });
    expect(lastOrders).toHaveBeenCalledOnce();
    expect(lastOrders.mock.calls[0]!.slice(0, 2)).toEqual([zoneId, "bill-1"]);
    expect(host.read.state?.dishState("mi-main")).toBe("clock");
    expect(host.renders - before).toBe(2);
  });

  it("reads again for another bill, keeping the answer it has until the newest read's arrives", async () => {
    const zoneId = freshZone();
    const { host, lastOrders } = await mount({ zoneId, billId: "bill-1" });
    let late!: (state: LastOrdersState) => void;
    let signal: AbortSignal | undefined;
    lastOrders.mockImplementationOnce((_zone, _bill, options) => {
      signal = options?.signal;
      return new Promise((resolve) => (late = resolve));
    });
    await retarget(host, { billId: "bill-2" });
    expect(lastOrders.mock.calls[1]!.slice(0, 2)).toEqual([zoneId, "bill-2"]);
    expect(host.read.state?.dish("mi-main")?.stopsAt).not.toBeNull();
    lastOrders.mockResolvedValueOnce(answer(null));
    await retarget(host, { billId: "bill-3" });
    expect(signal?.aborted).toBe(true);
    expect(host.read.state?.dish("mi-main")?.stopsAt).toBeNull();
    late(answer(new Date().toISOString()));
    await settle(host);
    expect(host.read.state?.dish("mi-main")?.stopsAt).toBeNull();
  });

  it("drops the answer of another zone at once, and cancels its read when the screen goes", async () => {
    const { host, lastOrders } = await mount({ zoneId: freshZone() });
    let signal: AbortSignal | undefined;
    lastOrders.mockImplementationOnce((_zone, _bill, options) => {
      signal = options?.signal;
      return new Promise(() => {});
    });
    await retarget(host, { zoneId: freshZone() });
    expect(lastOrders).toHaveBeenCalledTimes(2);
    expect(host.read.state).toBeUndefined();
    host.remove();
    expect(signal?.aborted).toBe(true);
  });

  it("keeps the last answer when a read fails", async () => {
    const { host, lastOrders } = await mount({ zoneId: freshZone(), billId: "bill-1" });
    lastOrders.mockRejectedValueOnce(new Error("offline"));
    await retarget(host, { billId: "bill-2" });
    expect(lastOrders).toHaveBeenCalledTimes(2);
    expect(host.read.state?.dishState("mi-main")).toBe("clock");
  });

  it("reads again after the first dish is added and after a send, never while sending", async () => {
    const store = new WorkingOrderStore();
    const { host, lastOrders } = await mount({ zoneId: freshZone(), billId: "bill-1", store });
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

  it("reads again when the till's poll of its zone reports a moved service or setup, and only then", async () => {
    const zoneId = freshZone();
    const { host, lastOrders } = await mount({ zoneId });
    const offers = new TillMenuOffers({
      noteSetupRevision: () => {},
      counterServiceZoneId: () => "zone-elsewhere",
      tableZoneId: () => undefined,
    } as unknown as ConstructorParameters<typeof TillMenuOffers>[0]);
    const poll = async (zone: string, periodName: string, setupRevision: string) => {
      offers.onMenuState(zone, {
        service: {
          open: true,
          zoneOpen: true,
          periodName,
          periodOccurrenceKey: null,
          closedZoneName: null,
          keepOpen: null,
        },
        menus: [],
        unavailable: { products: [], optionLabels: [] },
        setupRevision,
      });
      await settle(host);
    };
    await poll(zoneId, "Lunch", "setup-1");
    await poll(zoneId, "Lunch", "setup-1");
    await poll(freshZone(), "Lunch", "setup-1");
    expect(lastOrders).toHaveBeenCalledTimes(1);
    await poll(zoneId, "Dinner", "setup-1");
    expect(lastOrders).toHaveBeenCalledTimes(2);
    await poll(zoneId, "Dinner", "setup-2");
    expect(lastOrders).toHaveBeenCalledTimes(3);
    host.remove();
    await poll(zoneId, "Lunch", "setup-2");
    expect(lastOrders).toHaveBeenCalledTimes(3);
  });

  it("lends its answer to the order it reads for, following that order, until the screen goes", async () => {
    const first = new WorkingOrderStore();
    const { host } = await mount({ zoneId: freshZone(), store: null });
    expect(host.read.state).toBeDefined();
    await retarget(host, { store: first });
    expect(lastOrdersOf(first)).toBe(host.read.state);
    const second = new WorkingOrderStore();
    await retarget(host, { store: second });
    expect(lastOrdersOf(first)).toBeUndefined();
    expect(lastOrdersOf(second)).toBe(host.read.state);
    host.remove();
    expect(lastOrdersOf(second)).toBeUndefined();
  });
});
