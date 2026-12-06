import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { DEFAULT_HOME_ORDER, type LastOrdersState } from "@waitron/shared";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { es } from "../i18n/strings.js";
import { fill, setLocale } from "../i18n/t.js";
import { LastOrders } from "../state/last-orders.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget, type Theme } from "./test-helpers.js";
import "./menu-browser.js";
import type { TillMenuBrowser } from "./menu-browser.js";
import type { TillProductInfo } from "./product-info.js";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";

const MINUTE = 60_000;

function product(key: string, name: string): TillProduct {
  return {
    id: `p-${key}`,
    productId: `p-${key}`,
    menuItemId: `mi-${key}`,
    available: true,
    name,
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
}

const KEYS = ["steak", "grilled", "flan", "beer", "bread", "toast"] as const;
type Key = (typeof KEYS)[number];
const NAMES: Record<Key, string> = {
  steak: "Steak",
  grilled: "Grilled fish",
  flan: "Flan",
  beer: "Beer",
  bread: "Bread",
  toast: "Toast",
};
const products = KEYS.map((key) => product(key, NAMES[key]));

const menu: TillZoneMenu = {
  id: "menu-lunch",
  name: "Lunch",
  isDefault: true,
  orderable: true,
  endedPeriodName: null,
  audience: "customer",
  versionId: "v1",
  structure: {
    members: KEYS.map((key) => ({
      kind: "product" as const,
      menuItemId: `mi-${key}`,
      productId: `p-${key}`,
    })),
  },
  home: { shortcuts: [], order: DEFAULT_HOME_ORDER },
};

type Stop = { in: number; station: "kitchen" | "grill" | "bar" | null } | null;

/** The box answering at the till's `now`, each dish stopping `in` ms from now (null: never),
 * asking the named station (null: No preparation). Unnamed dishes do not stop. */
function lastOrders(now: number, stops: Partial<Record<Key, Stop>>): LastOrders {
  const at = (ms: number) => new Date(now + ms).toISOString();
  return LastOrders.read(
    {
      stations: [
        { id: "st-kitchen", name: "Kitchen" },
        { id: "st-grill", name: "Grill" },
        { id: "st-bar", name: "Bar" },
      ],
      menus: [{ menuId: "menu-lunch", periodName: "Lunch", ended: false, until: null }],
      dishes: KEYS.map((key): LastOrdersState["dishes"][number] => {
        const stop = stops[key] ?? null;
        return {
          menuId: "menu-lunch",
          menuItemId: `mi-${key}`,
          stopsAt: stop === null ? null : at(stop.in),
          stationId: stop?.station == null ? null : `st-${stop.station}`,
          noPreparation: stop !== null && stop.station === null,
        };
      }),
      now: at(0),
    },
    now,
  );
}

async function mount(state: LastOrders | undefined, width = 1280, theme?: Theme) {
  await page.viewport(width, 900);
  const store = new WorkingOrderStore();
  const mounted = await mountWidget<TillMenuBrowser>(
    "till-menu-browser",
    { menu, products, unfilteredProducts: products, store, lastOrders: state },
    theme,
  );
  return { ...mounted, store };
}

const line = (el: TillMenuBrowser) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-last-orders-line]");
const lineText = (el: TillMenuBrowser) => line(el)?.textContent!.replace(/\s+/g, " ").trim();

function tile(el: TillMenuBrowser, name: string): HTMLElement {
  const found = [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-region="structure"] wt-button.tile'),
  ].find((each) => each.querySelector(".name")!.textContent!.trim() === name);
  if (!found) throw new Error(`no tile named ${name}`);
  return found;
}

const hiddenWords = (tile: HTMLElement) =>
  tile.querySelector(".last-orders-words")?.textContent!.replace(/\s+/g, " ").trim();

beforeEach(() => setLocale("en"));
afterEach(() => {
  vi.useRealTimers();
  setLocale("en");
  cleanupWidgets();
});

describe("the last-orders line", () => {
  it("counts down to one station's stop, with the clock", async () => {
    const { el } = await mount(
      lastOrders(Date.now(), { steak: { in: 5 * MINUTE, station: "kitchen" } }),
    );
    expect(lineText(el)).toBe("Kitchen last orders in 5 min");
    expect(line(el)!.querySelector('wt-icon[name="clock"]')).not.toBeNull();
  });

  it("names two closed stations together", async () => {
    const { el } = await mount(
      lastOrders(Date.now(), {
        steak: { in: -MINUTE, station: "kitchen" },
        grilled: { in: -20 * MINUTE, station: "grill" },
      }),
    );
    expect(lineText(el)).toBe("Kitchen and Grill closed");
  });

  it("names the closed stations, then the soonest station counting down", async () => {
    const { el } = await mount(
      lastOrders(Date.now(), {
        steak: { in: -MINUTE, station: "kitchen" },
        beer: { in: 8 * MINUTE, station: "bar" },
        grilled: { in: 9 * MINUTE, station: "grill" },
      }),
    );
    expect(lineText(el)).toBe("Kitchen closed · Bar last orders in 8 min");
  });

  it("names stations stopping at the same minute together", async () => {
    const { el } = await mount(
      lastOrders(Date.now(), {
        steak: { in: 5 * MINUTE, station: "kitchen" },
        beer: { in: 5 * MINUTE, station: "bar" },
      }),
    );
    expect(lineText(el)).toBe("Kitchen and Bar last orders in 5 min");
  });

  it("never names No preparation, and draws no line with nothing to say", async () => {
    const { el } = await mount(
      lastOrders(Date.now(), {
        bread: { in: -MINUTE, station: null },
        toast: { in: 4 * MINUTE, station: null },
        flan: { in: 30 * MINUTE, station: "kitchen" },
      }),
    );
    expect(line(el)).toBeNull();
    const { el: none } = await mount(undefined);
    expect(line(none)).toBeNull();
  });

  it("counts down at each minute's tick", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const { el } = await mount(
      lastOrders(Date.now(), { steak: { in: 2 * MINUTE, station: "kitchen" } }),
    );
    expect(lineText(el)).toBe("Kitchen last orders in 2 min");
    vi.advanceTimersByTime(MINUTE);
    await el.updateComplete;
    expect(lineText(el)).toBe("Kitchen last orders in 1 min");
    vi.advanceTimersByTime(MINUTE);
    await el.updateComplete;
    expect(lineText(el)).toBe("Kitchen closed");
  });

  it("speaks Spanish without agreeing with the station's name", async () => {
    setLocale("es");
    const { el } = await mount(
      lastOrders(Date.now(), {
        steak: { in: -MINUTE, station: "kitchen" },
        beer: { in: 8 * MINUTE, station: "bar" },
      }),
    );
    expect(lineText(el)).toBe(
      `${fill(es["last_orders.closed"], { station: "Kitchen" })} · ${fill(
        es["last_orders.counting"],
        { station: "Bar", n: "8" },
      )}`,
    );
  });

  it("sits on a line of its own under the search row at phone width", async () => {
    const { el } = await mount(
      lastOrders(Date.now(), {
        steak: { in: -MINUTE, station: "kitchen" },
        beer: { in: 8 * MINUTE, station: "bar" },
      }),
      390,
    );
    const search = el.shadowRoot!.querySelector('[data-region="search"]')!.getBoundingClientRect();
    const drawn = line(el)!.getBoundingClientRect();
    expect(drawn.top).toBeGreaterThanOrEqual(search.bottom);
    expect(drawn.height).toBeGreaterThan(0);
    const firstTile = tile(el, "Steak").getBoundingClientRect();
    expect(drawn.bottom).toBeLessThanOrEqual(firstTile.top);
  });
});

describe("a tile's last-orders words for a screen reader", () => {
  it("gives a clocked dish the countdown and a stopped dish its station closed", async () => {
    const { el } = await mount(
      lastOrders(Date.now(), {
        steak: { in: -MINUTE, station: "kitchen" },
        beer: { in: 8 * MINUTE, station: "bar" },
        flan: { in: 30 * MINUTE, station: "kitchen" },
      }),
    );
    expect(hiddenWords(tile(el, "Steak"))).toBe(", Kitchen closed");
    expect(hiddenWords(tile(el, "Beer"))).toBe(", Bar last orders in 8 min");
    expect(hiddenWords(tile(el, "Flan"))).toBeUndefined();
    expect(hiddenWords(tile(el, "Toast"))).toBeUndefined();
  });
});

describe("the product window of a stopped dish", () => {
  it("says the station closed", async () => {
    const { el } = await mount(
      lastOrders(Date.now(), {
        steak: { in: -MINUTE, station: "kitchen" },
        beer: { in: 8 * MINUTE, station: "bar" },
      }),
    );
    tile(el, "Steak").dispatchEvent(
      new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    const info = el.shadowRoot!.querySelector("till-product-info")!;
    await info.updateComplete;
    expect(info.shadowRoot!.querySelector("[data-last-orders-closed]")?.textContent?.trim()).toBe(
      "Kitchen closed",
    );
    info.dispatchEvent(new CustomEvent("close-info", { bubbles: true, composed: true }));
    await el.updateComplete;

    tile(el, "Beer").dispatchEvent(
      new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    const beer = el.shadowRoot!.querySelector("till-product-info")!;
    await beer.updateComplete;
    expect(beer.shadowRoot!.querySelector("[data-last-orders-closed]")).toBeNull();
    await userEvent.keyboard("{Escape}");
  });

  it("leaves the window's gap between blocks under the words", async () => {
    const { el } = await mountWidget<TillProductInfo>("till-product-info", {
      product: { ...products[0]!, allergens: { milk: {} }, dietaryDeclarations: ["vegan"] },
      closedWords: "Kitchen closed",
    });
    await el.updateComplete;
    const root = el.shadowRoot!;
    const [contains, dietary] = root.querySelectorAll("h3");
    const gap = (above: Element, below: Element) =>
      below.getBoundingClientRect().top - above.getBoundingClientRect().bottom;
    expect(gap(root.querySelector("[data-last-orders-closed]")!, contains!)).toBe(
      gap(root.querySelector("[data-allergens]")!, dietary!),
    );
  });
});

describe.each(["light", "dark"] as const)("the last-orders line (%s)", (theme) => {
  it("has no violations", async () => {
    const { el, host } = await mount(
      lastOrders(Date.now(), {
        steak: { in: -MINUTE, station: "kitchen" },
        beer: { in: 8 * MINUTE, station: "bar" },
      }),
      1280,
      theme,
    );
    expect(line(el)).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});
