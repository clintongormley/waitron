import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { DEFAULT_HOME_ORDER, type DocumentMember, type LastOrdersState } from "@waitron/shared";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { LastOrders } from "../state/last-orders.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget, type Theme } from "./test-helpers.js";
import "./menu-browser.js";
import type { TillMenuBrowser } from "./menu-browser.js";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";

function product(key: string, name: string, extra: Partial<TillProduct> = {}): TillProduct {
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
    ...extra,
  };
}

const member = (key: string): DocumentMember => ({
  kind: "product",
  menuItemId: `mi-${key}`,
  productId: `p-${key}`,
});

const section = (key: string, name: string, keys: string[]): DocumentMember => ({
  kind: "section",
  sectionId: `sec-${key}`,
  internalName: `${key}-internal`,
  names: { en: name },
  image: null,
  color: null,
  members: keys.map(member),
});

const products = [
  product("steak", "Steak"),
  product("hake", "Hake", { color: "blue" }),
  product("stew", "Stew", { color: "pink" }),
  product("flan", "Flan"),
  product("toast", "Toast"),
];

const menu: TillZoneMenu = {
  id: "menu-lunch",
  name: "Lunch",
  isDefault: true,
  orderable: true,
  endedPeriodName: null,
  audience: "customer",
  versionId: "v1",
  structure: {
    members: [
      member("steak"),
      member("hake"),
      member("stew"),
      member("flan"),
      member("toast"),
      section("mains", "Mains", ["steak", "hake"]),
      section("mixed", "Mixed", ["steak", "flan"]),
    ],
  },
  home: { shortcuts: [], order: DEFAULT_HOME_ORDER },
};

const MINUTE = 60_000;

/** The box answering at the till's `now`: steak and hake stop within ten minutes, the stew has
 * stopped, the flan stops in `flanIn` and the toast does not stop. */
function lastOrders(now: number, flanIn = 60 * MINUTE): LastOrders {
  const at = (ms: number) => new Date(now + ms).toISOString();
  const dish = (key: string, stopsAt: string | null): LastOrdersState["dishes"][number] => ({
    menuId: "menu-lunch",
    menuItemId: `mi-${key}`,
    stopsAt,
    stationId: stopsAt === null ? null : "st-kitchen",
    noPreparation: false,
  });
  return LastOrders.read(
    {
      stations: [{ id: "st-kitchen", name: "Kitchen" }],
      menus: [{ menuId: "menu-lunch", periodName: "Lunch", ended: false, until: null }],
      dishes: [
        dish("steak", at(5 * MINUTE)),
        dish("hake", at(8 * MINUTE)),
        dish("stew", at(-MINUTE)),
        dish("flan", at(flanIn)),
        dish("toast", null),
      ],
      now: at(0),
    },
    now,
  );
}

async function mount(state: LastOrders | undefined, theme?: Theme) {
  await page.viewport(1280, 900);
  const store = new WorkingOrderStore();
  const mounted = await mountWidget<TillMenuBrowser>(
    "till-menu-browser",
    { menu, products, unfilteredProducts: products, store, lastOrders: state },
    theme,
  );
  return { ...mounted, store };
}

function tile(el: TillMenuBrowser, name: string): HTMLElement {
  const found = [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-region="structure"] wt-button.tile'),
  ].find((each) => each.querySelector(".name")!.textContent!.trim() === name);
  if (!found) throw new Error(`no tile named ${name}`);
  return found;
}

const clockOf = (tile: HTMLElement) => tile.querySelector('wt-icon.last-orders[name="clock"]');

afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
});

describe("last orders on the menu's tiles", () => {
  it("draws the clock on a dish within ten minutes of stopping, and fades a stopped one", async () => {
    const { el } = await mount(lastOrders(Date.now()));
    for (const name of ["Steak", "Hake"]) {
      expect(tile(el, name).dataset.lastOrders, name).toBe("clock");
      expect(clockOf(tile(el, name)), name).not.toBeNull();
    }
    expect(tile(el, "Stew").dataset.lastOrders).toBe("stopped");
    expect(clockOf(tile(el, "Stew"))).not.toBeNull();
    for (const name of ["Flan", "Toast"]) {
      expect(tile(el, name).hasAttribute("data-last-orders"), name).toBe(false);
      expect(clockOf(tile(el, name)), name).toBeNull();
    }
  });

  it("draws nothing without a last-orders answer", async () => {
    const { el } = await mount(undefined);
    expect(el.shadowRoot!.querySelector("[data-last-orders]")).toBeNull();
  });

  it("clocks a section only when every dish under it has the clock", async () => {
    const { el } = await mount(lastOrders(Date.now()));
    expect(tile(el, "Mains").dataset.lastOrders).toBe("clock");
    expect(clockOf(tile(el, "Mains"))).not.toBeNull();
    expect(tile(el, "Mixed").hasAttribute("data-last-orders")).toBe(false);
  });

  it("adds a stopped dish at a tap", async () => {
    const { el, store } = await mount(lastOrders(Date.now()));
    await userEvent.click(tile(el, "Stew"));
    expect(store.lines.map((line) => line.product.name)).toEqual(["Stew"]);
  });

  it("draws the clock once a dish reaches its last ten minutes, at the next minute's tick", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const { el } = await mount(lastOrders(Date.now(), 10 * MINUTE + 30_000));
    expect(tile(el, "Flan").hasAttribute("data-last-orders")).toBe(false);
    vi.advanceTimersByTime(MINUTE);
    await el.updateComplete;
    expect(tile(el, "Flan").dataset.lastOrders).toBe("clock");
    vi.advanceTimersByTime(10 * MINUTE);
    await el.updateComplete;
    expect(tile(el, "Flan").dataset.lastOrders).toBe("stopped");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps no timer while no shown dish has a stop ahead", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    await mount(undefined);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe.each(["light", "dark"] as const)("last orders on the menu's tiles (%s)", (theme) => {
  it("a clocked, stopped, painted clocked and clocked section tile have no violations", async () => {
    const { el, host } = await mount(lastOrders(Date.now()), theme);
    expect(tile(el, "Hake").hasAttribute("data-painted")).toBe(true);
    await expectNoA11yViolations(host);
  });
});
