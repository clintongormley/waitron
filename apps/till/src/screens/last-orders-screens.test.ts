import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { LastOrdersState } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { MenuStateAnswer } from "../api/menu-api.js";
import { noteLastOrdersPoll } from "../state/last-orders-read.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TillMenuBrowser } from "../widgets/menu-browser.js";
import "./till-counter-screen.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import { beer, browser, flan, menuOf, mount, tap } from "./till-table-order-screen.test-helpers.js";

afterEach(cleanupWidgets);

/** At the box's now: the beer stops in five minutes, the flan stopped a minute ago. */
function answer(): LastOrdersState {
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const dish = (menuItemId: string, stopsAt: string) => ({
    menuId: "menu-table",
    menuItemId,
    stopsAt,
    stationId: "st-kitchen",
    noPreparation: false,
  });
  return {
    stations: [{ id: "st-kitchen", name: "Kitchen" }],
    menus: [{ menuId: "menu-table", periodName: "Lunch", ended: false, until: null }],
    dishes: [dish("offer-beer", at(5 * 60_000)), dish("offer-flan", at(-60_000))],
    now: at(0),
  };
}

const service = (periodName: string): MenuStateAnswer["service"] => ({
  open: true,
  zoneOpen: true,
  periodName,
  periodOccurrenceKey: null,
  closedZoneName: null,
  keepOpen: null,
});

function readsApi() {
  const lastOrders = vi.fn(async () => answer());
  return { api: { lastOrders } as unknown as TillApi, lastOrders };
}

async function settled(el: HTMLElement & { updateComplete: Promise<unknown> }) {
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve));
  await el.updateComplete;
}

function marks(menu: TillMenuBrowser): Record<string, string | undefined> {
  return Object.fromEntries(
    [...menu.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].map((tile) => [
      tile.querySelector(".name")!.textContent!.trim(),
      tile.dataset.lastOrders,
    ]),
  );
}

describe("a table's menu", () => {
  it("reads the bill's last orders and draws them on its tiles", async () => {
    await page.viewport(1280, 800);
    const { api, lastOrders } = readsApi();
    const { el } = await mount({ api, zoneId: "zone-terrace", products: [beer, flan] });
    await settled(el);
    expect(lastOrders.mock.calls[0]).toEqual(["zone-terrace", "wo-4", expect.anything()]);
    await settled(browser(el));
    expect(marks(browser(el))).toEqual({ Beer: "clock", Flan: "stopped" });
  });

  it("adds a stopped dish at a tap, and reads again once the order has a dish", async () => {
    await page.viewport(1280, 800);
    const { api, lastOrders } = readsApi();
    const { el } = await mount({ api, zoneId: "zone-patio", products: [beer, flan] });
    await settled(el);
    await settled(browser(el));
    await tap(el, "Flan");
    expect(el.draftStore!.lines.map((line) => line.product.name)).toEqual(["Flan"]);
    await settled(el);
    expect(lastOrders).toHaveBeenCalledTimes(2);
  });

  it("reads again when its zone's poll reports another period", async () => {
    const { api, lastOrders } = readsApi();
    const { el } = await mount({ api, zoneId: "zone-garden", products: [beer, flan] });
    await settled(el);
    noteLastOrdersPoll("zone-garden", service("Lunch"), "setup-1");
    noteLastOrdersPoll("zone-garden", service("Dinner"), "setup-1");
    await settled(el);
    expect(lastOrders).toHaveBeenCalledTimes(2);
  });
});

describe("the Counter's menu", () => {
  it("reads its zone's last orders for its basket and draws them on its tiles", async () => {
    await page.viewport(1280, 800);
    const { api, lastOrders } = readsApi();
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
      api,
      store,
      selectedServiceZoneId: "zone-counter",
      products: [beer, flan],
      menus: menuOf([beer, flan]),
    });
    await settled(el);
    expect(lastOrders.mock.calls[0]).toEqual(["zone-counter", store.id, expect.anything()]);
    const menu = el.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!;
    await settled(menu);
    expect(marks(menu)).toEqual({ Beer: "clock", Flan: "stopped" });
  });
});
