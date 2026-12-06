import { afterEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import type { LastOrdersState } from "@waitron/shared";
import type { MenuStateAnswer } from "../api/menu-api.js";
import {
  LastOrdersRead,
  lastOrdersOf,
  noteLastOrdersPoll,
  type LastOrdersApi,
  type LastOrdersTarget,
} from "./last-orders-read.js";
import { TillMenuOffers } from "./till-menu-offers.js";
import { WorkingOrderStore } from "./working-order.js";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import type { TillProduct } from "../api/menu-api.js";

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

const service = (periodName: string | null): MenuStateAnswer["service"] => ({
  open: true,
  zoneOpen: true,
  periodName,
  periodOccurrenceKey: null,
  closedZoneName: null,
  keepOpen: null,
});

const dish: TillProduct = {
  id: "p-main",
  productId: "p-main",
  menuItemId: "mi-main",
  available: true,
  name: "Steak",
  pricingUnit: "each",
  unitPrice: "1.50",
  unit: {
    staffName: "Each",
    staffAbbreviation: "ea",
    id: EACH_UNIT_ID,
    name: { en: "Each" },
    abbreviation: { en: "ea" },
    precision: 0,
    hardwareUnit: null,
  },
  category: null,
  allergens: null,
};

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
  it("reads the open order's last orders and redraws with them", async () => {
    const zoneId = freshZone();
    const { host, lastOrders } = await mount({ zoneId, billId: "bill-1" });
    expect(lastOrders).toHaveBeenCalledOnce();
    expect(lastOrders.mock.calls[0]!.slice(0, 2)).toEqual([zoneId, "bill-1"]);
    expect(host.read.state?.dishState("mi-main")).toBe("clock");
    expect(host.renders).toBe(2);
  });

  it("reads nothing before a zone is known", async () => {
    const { host, lastOrders } = await mount({ zoneId: "" });
    expect(lastOrders).not.toHaveBeenCalled();
    expect(host.read.state).toBeUndefined();
  });

  it("reads again for another bill, keeping the zone's answer meanwhile", async () => {
    const zoneId = freshZone();
    const { host, lastOrders } = await mount({ zoneId, billId: "bill-1" });
    let release!: (state: LastOrdersState) => void;
    lastOrders.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    await retarget(host, { billId: "bill-2" });
    expect(lastOrders.mock.calls[1]!.slice(0, 2)).toEqual([zoneId, "bill-2"]);
    expect(host.read.state).toBeDefined();
    release(answer(null));
    await settle(host);
    expect(host.read.state?.dish("mi-main")?.stopsAt).toBeNull();
  });

  it("drops the answer of another zone at once", async () => {
    const { host, lastOrders } = await mount({ zoneId: freshZone() });
    lastOrders.mockImplementationOnce(() => new Promise(() => {}));
    await retarget(host, { zoneId: freshZone() });
    expect(lastOrders).toHaveBeenCalledTimes(2);
    expect(host.read.state).toBeUndefined();
  });

  it("keeps only the newest read's answer", async () => {
    const { host, lastOrders } = await mount({ zoneId: freshZone(), billId: "bill-1" });
    let late!: (state: LastOrdersState) => void;
    let signal: AbortSignal | undefined;
    lastOrders.mockImplementationOnce((_zone, _bill, options) => {
      signal = options?.signal;
      return new Promise((resolve) => (late = resolve));
    });
    await retarget(host, { billId: "bill-2" });
    await retarget(host, { billId: "bill-3" });
    expect(signal?.aborted).toBe(true);
    late(answer(null));
    await settle(host);
    expect(host.read.state?.dish("mi-main")?.stopsAt).not.toBeNull();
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
    store.addProduct(dish, "1");
    await retarget(host, {});
    expect(lastOrders).toHaveBeenCalledTimes(2);
    store.addProduct(dish, "1");
    await retarget(host, {});
    expect(lastOrders).toHaveBeenCalledTimes(2);
    store.sending = true;
    await retarget(host, {});
    expect(lastOrders).toHaveBeenCalledTimes(2);
    store.sending = false;
    await retarget(host, {});
    expect(lastOrders).toHaveBeenCalledTimes(3);
  });

  it("reads again when its zone's poll reports a moved service or setup, and only then", async () => {
    const zoneId = freshZone();
    const { host, lastOrders } = await mount({ zoneId });
    noteLastOrdersPoll(zoneId, service("Lunch"), "setup-1");
    noteLastOrdersPoll(zoneId, service("Lunch"), "setup-1");
    noteLastOrdersPoll(freshZone(), service("Lunch"), "setup-1");
    await settle(host);
    expect(lastOrders).toHaveBeenCalledTimes(1);
    noteLastOrdersPoll(zoneId, service("Dinner"), "setup-1");
    await settle(host);
    expect(lastOrders).toHaveBeenCalledTimes(2);
    noteLastOrdersPoll(zoneId, service("Dinner"), "setup-2");
    await settle(host);
    expect(lastOrders).toHaveBeenCalledTimes(3);
    host.remove();
    noteLastOrdersPoll(zoneId, service("Lunch"), "setup-2");
    await settle(host);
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

  it("cancels its read when the screen goes", async () => {
    const { host, lastOrders } = await mount({ zoneId: freshZone() });
    let signal: AbortSignal | undefined;
    lastOrders.mockImplementationOnce((_zone, _bill, options) => {
      signal = options?.signal;
      return new Promise(() => {});
    });
    await retarget(host, { billId: "bill-2" });
    host.remove();
    expect(signal?.aborted).toBe(true);
  });

  it("hears the till's menu-state poll for its zone", async () => {
    const zoneId = freshZone();
    const { host, lastOrders } = await mount({ zoneId });
    const offers = new TillMenuOffers({
      noteSetupRevision: () => {},
      counterServiceZoneId: () => "zone-elsewhere",
      tableZoneId: () => undefined,
    } as unknown as ConstructorParameters<typeof TillMenuOffers>[0]);
    const polled = (periodName: string): MenuStateAnswer => ({
      service: service(periodName),
      menus: [],
      unavailable: { products: [], optionLabels: [] },
      setupRevision: "setup-1",
    });
    offers.onMenuState(zoneId, polled("Lunch"));
    offers.onMenuState(zoneId, polled("Dinner"));
    await settle(host);
    expect(lastOrders).toHaveBeenCalledTimes(2);
  });
});
