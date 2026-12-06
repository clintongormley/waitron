import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { DEFAULT_HOME_ORDER, type DocumentMember } from "@waitron/shared";
import { es } from "../i18n/strings.js";
import { fill, setLocale } from "../i18n/t.js";
import { LastOrders, setMenuDishKey } from "../state/last-orders.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { beer } from "../screens/till-table-order-screen.test-helpers.js";
import { bill, daily, special } from "../../test/set-menu-widgets.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget, type Theme } from "./test-helpers.js";
import "./menu-browser.js";
import type { TillMenuBrowser } from "./menu-browser.js";
import type { TillProductInfo } from "./product-info.js";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";

const MINUTE = 60_000;

const KEYS = ["steak", "hake", "stew", "flan", "toast"] as const;
type Key = (typeof KEYS)[number];

const products: TillProduct[] = KEYS.map((key) => ({
  ...beer,
  id: `p-${key}`,
  productId: `p-${key}`,
  menuItemId: `mi-${key}`,
  name: key[0]!.toUpperCase() + key.slice(1),
  ...(key === "hake" ? { color: "blue" } : {}),
}));

const member = (key: Key): DocumentMember => ({
  kind: "product",
  menuItemId: `mi-${key}`,
  productId: `p-${key}`,
});

const section = (name: string, keys: Key[]): DocumentMember => ({
  kind: "section",
  sectionId: `sec-${name}`,
  internalName: name,
  names: { en: name },
  image: null,
  color: null,
  members: keys.map(member),
});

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
      ...KEYS.map(member),
      section("Mains", ["steak", "hake"]),
      section("Mixed", ["steak", "flan"]),
    ],
  },
  home: { shortcuts: [], order: DEFAULT_HOME_ORDER },
};

type Stops = Partial<Record<Key, [minutes: number, station: "kitchen" | "grill" | "bar" | null]>>;

/** The box answering now: each named dish stops `minutes` from now (negative: stopped), asking
 * `station`, null being No preparation; the rest never stop. */
function lastOrders(stops: Stops): LastOrders {
  const now = Date.now();
  const at = (minutes: number) => new Date(now + minutes * MINUTE).toISOString();
  return LastOrders.read({
    stations: ["Kitchen", "Grill", "Bar"].map((name) => ({
      id: `st-${name.toLowerCase()}`,
      name,
    })),
    menus: [{ menuId: "menu-lunch", periodName: "Lunch", ended: false, until: null }],
    dishes: KEYS.map((key) => {
      const [minutes, station] = stops[key] ?? [null, null];
      return {
        menuId: "menu-lunch",
        menuItemId: `mi-${key}`,
        stopsAt: minutes === null ? null : at(minutes),
        stationId: station === null ? null : `st-${station}`,
        ownStop: minutes !== null,
        noPreparation: minutes !== null && station === null,
      };
    }),
    now: at(0),
    timeZone: "Europe/Madrid",
  });
}

/** Steak and the painted hake in their last ten minutes, the stew stopped, the flan an hour off. */
const TILES: Stops = {
  steak: [5, "kitchen"],
  hake: [8, "kitchen"],
  stew: [-1, "kitchen"],
  flan: [60, "kitchen"],
};

async function mount(state: LastOrders | undefined, width = 1280, theme?: Theme) {
  await page.viewport(width, 900);
  return mountWidget<TillMenuBrowser>(
    "till-menu-browser",
    {
      menu,
      products,
      unfilteredProducts: products,
      store: new WorkingOrderStore(),
      lastOrders: state,
    },
    theme,
  );
}

const line = (el: TillMenuBrowser) =>
  el.shadowRoot!.querySelector<HTMLElement>('[data-last-orders-note="line"]');
const lineText = (el: TillMenuBrowser) => line(el)?.textContent!.replace(/\s+/g, " ").trim();

function tile(el: TillMenuBrowser, name: string): HTMLElement {
  const found = [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-region="structure"] wt-button.tile'),
  ].find((each) => each.querySelector(".name")!.textContent!.trim() === name);
  if (!found) throw new Error(`no tile named ${name}`);
  return found;
}

function tokenIn(root: ShadowRoot, property: "fontSize" | "fontWeight", value: string) {
  const probe = document.createElement("span");
  probe.style[property] = value;
  root.append(probe);
  const out = getComputedStyle(probe)[property];
  probe.remove();
  return out;
}

/** The boxes of the line's words `part`, one per line they are drawn on. */
function partBoxes(note: HTMLElement, part: string): DOMRect[] {
  const walker = document.createTreeWalker(note, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const at = node.textContent!.indexOf(part);
    if (at === -1) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + part.length);
    return [...range.getClientRects()];
  }
  throw new Error(`no text ${part}`);
}

const clockOf = (tile: HTMLElement) => tile.querySelector('wt-icon.last-orders[name="clock"]');
const hiddenWords = (tile: HTMLElement) =>
  tile.querySelector(".last-orders-words")?.textContent!.replace(/\s+/g, " ").trim();

beforeEach(() => setLocale("en"));
afterEach(() => {
  vi.useRealTimers();
  setLocale("en");
  cleanupWidgets();
});

describe("last orders on the menu's tiles", () => {
  it("draws the clock within ten minutes of a stop, fades a stopped dish, and says so", async () => {
    const { el } = await mount(lastOrders(TILES));
    for (const [name, state, words] of [
      ["Steak", "clock", ", Kitchen last orders in 5 min"],
      ["Hake", "clock", ", Kitchen last orders in 8 min"],
      ["Stew", "stopped", ", Kitchen closed"],
      ["Flan", undefined, undefined],
      ["Toast", undefined, undefined],
    ] as const) {
      expect(tile(el, name).dataset.lastOrders, name).toBe(state);
      expect(clockOf(tile(el, name)) !== null, name).toBe(state !== undefined);
      expect(hiddenWords(tile(el, name)), name).toBe(words);
    }
    for (const name of ["Steak", "Stew"])
      expect(
        tile(el, name).querySelector(".last-orders-words")!.getBoundingClientRect().width,
        name,
      ).toBe(1);
  });

  it("clocks a section only when every dish under it has the clock", async () => {
    const { el } = await mount(lastOrders(TILES));
    expect(tile(el, "Mains").dataset.lastOrders).toBe("clock");
    expect(clockOf(tile(el, "Mains"))).not.toBeNull();
    expect(tile(el, "Mixed").hasAttribute("data-last-orders")).toBe(false);
  });

  it("draws nothing without a last-orders answer", async () => {
    const { el } = await mount(undefined);
    expect(el.shadowRoot!.querySelector("[data-last-orders], [data-last-orders-note]")).toBeNull();
  });

  it("moves the tile and the line on each time its order's last orders move", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const { el } = await mount(lastOrders({ flan: [10.5, "kitchen"] }));
    const after = async (minutes: number) => {
      vi.advanceTimersByTime(minutes * MINUTE);
      el.store.emit("last-orders");
      await el.updateComplete;
    };
    expect(tile(el, "Flan").hasAttribute("data-last-orders")).toBe(false);
    expect(line(el)).toBeNull();
    await after(1);
    expect(tile(el, "Flan").dataset.lastOrders).toBe("clock");
    expect(lineText(el)).toBe("Kitchen last orders in 10 min");
    expect(line(el)!.querySelector('wt-icon[name="clock"]')).not.toBeNull();
    await after(1);
    expect(lineText(el)).toBe("Kitchen last orders in 9 min");
    await after(9);
    expect(tile(el, "Flan").dataset.lastOrders).toBe("stopped");
    expect(lineText(el)).toBe("Kitchen closed");
  });
});

describe("the last-orders line", () => {
  it.each<[string | undefined, Stops]>([
    ["Kitchen and Grill closed", { steak: [-1, "kitchen"], stew: [-20, "grill"] }],
    [
      "Kitchen closed · Bar last orders in 8 min",
      { steak: [-1, "kitchen"], hake: [8, "bar"], stew: [9, "grill"] },
    ],
    ["Kitchen and Bar last orders in 5 min", { steak: [5, "kitchen"], hake: [5, "bar"] }],
    // No preparation is never named.
    [undefined, { stew: [-1, null], toast: [4, null], flan: [30, "kitchen"] }],
  ])("reads %j", async (text, stops) => {
    const { el } = await mount(lastOrders(stops));
    expect(lineText(el)).toBe(text);
  });

  it.each([
    // Special is neither listed nor held, so its stopped Sea bass names no Grill.
    ["listed on the menu shown", undefined, "Kitchen closed · Bar last orders in 8 min"],
    // The bill holds Special in the Set menus folder the menu shown draws.
    ["held in its Set menus folder", bill, "Kitchen and Grill closed · Bar last orders in 8 min"],
  ])(
    "names a station whose only stopped dish is inside a set menu %s",
    async (_where, setMenuBill, text) => {
      const now = Date.now();
      const at = (minutes: number) => new Date(now + minutes * MINUTE).toISOString();
      const setMenuDish = (setMenuId: string, menuItemId: string, stationId: string) => ({
        menuId: setMenuId,
        menuItemId,
        menuVersionId: "v1",
        stopsAt: at(-1),
        stationId,
        ownStop: true,
        noPreparation: false,
      });
      const { el } = await mountWidget<TillMenuBrowser>("till-menu-browser", {
        menu: {
          ...menu,
          structure: {
            members: [
              ...menu.structure.members,
              { kind: "set_menu", menuId: daily.menuId, name: daily.name },
            ],
          },
        },
        products,
        unfilteredProducts: products,
        setMenuBill,
        setMenuCopies: [
          { copy: daily, versionId: "v1" },
          { copy: special, versionId: "v1" },
        ],
        store: new WorkingOrderStore(),
        lastOrders: LastOrders.read({
          stations: [
            { id: "st-kitchen", name: "Kitchen" },
            { id: "st-grill", name: "Grill" },
            { id: "st-bar", name: "Bar" },
          ],
          menus: [{ menuId: "menu-lunch", periodName: "Lunch", ended: false, until: null }],
          dishes: [
            {
              menuId: "menu-lunch",
              menuItemId: "mi-hake",
              stopsAt: at(8),
              stationId: "st-bar",
              ownStop: true,
              noPreparation: false,
            },
            setMenuDish(daily.menuId, "sirloin", "st-kitchen"),
            setMenuDish(special.menuId, "sea-bass", "st-grill"),
          ],
          now: at(0),
          timeZone: "Europe/Madrid",
        }),
      });
      expect(el.lastOrders!.dishState(setMenuDishKey("v1", "sirloin"))).toBe("stopped");
      expect(lineText(el)).toBe(text);
    },
  );

  it("speaks Spanish without agreeing with the station's name", async () => {
    setLocale("es");
    const { el } = await mount(lastOrders({ steak: [-1, "kitchen"], hake: [8, "bar"] }));
    expect(lineText(el)).toBe(
      `${fill(es["last_orders.closed"], { station: "Kitchen" })} · ${fill(
        es["last_orders.counting"],
        { station: "Bar", n: "8" },
      )}`,
    );
  });

  it("uses the Body text style beside a clock of the same size", async () => {
    const { el } = await mount(lastOrders({ steak: [-1, "kitchen"], hake: [8, "bar"] }));
    const root = el.shadowRoot!;
    const look = getComputedStyle(line(el)!);
    const size = tokenIn(root, "fontSize", "var(--wt-font-size-md)");
    expect(look.fontSize).toBe(size);
    expect(look.fontWeight).toBe(tokenIn(root, "fontWeight", "var(--wt-font-weight-normal)"));
    const clock = line(el)!.querySelector('wt-icon[name="clock"]')!.getBoundingClientRect();
    expect([clock.width, clock.height]).toEqual([parseFloat(size), parseFloat(size)]);
  });

  it("breaks a narrow line between its parts rather than inside one", async () => {
    setLocale("es");
    const { el } = await mount(
      lastOrders({ steak: [-1, "kitchen"], stew: [-1, "grill"], hake: [8, "bar"] }),
      320,
    );
    const closed = fill(es["last_orders.closed_many"], { station: "Kitchen y Grill" });
    const counting = fill(es["last_orders.counting"], { station: "Bar", n: "8" });
    expect(lineText(el)).toBe(`${closed} · ${counting}`);
    const first = partBoxes(line(el)!, closed);
    const second = partBoxes(line(el)!, counting);
    expect(new Set(first.map((box) => box.top)).size).toBe(1);
    expect(second[0]!.top).toBeGreaterThan(first[0]!.top);
  });

  it("sits on a line of its own under the search row at phone width", async () => {
    const { el } = await mount(lastOrders({ steak: [-1, "kitchen"], hake: [8, "bar"] }), 390);
    const search = el.shadowRoot!.querySelector('[data-region="search"]')!.getBoundingClientRect();
    const drawn = line(el)!.getBoundingClientRect();
    expect(drawn.top).toBeGreaterThanOrEqual(search.bottom);
    expect(drawn.height).toBeGreaterThan(0);
    expect(drawn.bottom).toBeLessThanOrEqual(tile(el, "Steak").getBoundingClientRect().top);
  });
});

describe("the product window of a stopped dish", () => {
  it("says the station closed, and a dish counting down says nothing", async () => {
    const { el } = await mount(lastOrders(TILES));
    const closedWords = async (name: string) => {
      tile(el, name).dispatchEvent(
        new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, composed: true }),
      );
      await el.updateComplete;
      const info = el.shadowRoot!.querySelector("till-product-info")!;
      await info.updateComplete;
      return info
        .shadowRoot!.querySelector('[data-last-orders-note="closed"]')
        ?.textContent?.trim();
    };
    expect(await closedWords("Stew")).toBe("Kitchen closed");
    el.shadowRoot!.querySelector("till-product-info")!.dispatchEvent(
      new CustomEvent("close-info", { bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(await closedWords("Steak")).toBeUndefined();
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
    expect(gap(root.querySelector("[data-last-orders-note]")!, contains!)).toBe(
      gap(root.querySelector("[data-allergens]")!, dietary!),
    );
  });

  it("keeps the closed words bold", async () => {
    const { el } = await mountWidget<TillProductInfo>("till-product-info", {
      product: products[0]!,
      closedWords: "Kitchen closed",
    });
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(
      getComputedStyle(root.querySelector('[data-last-orders-note="closed"]')!).fontWeight,
    ).toBe(tokenIn(root, "fontWeight", "var(--wt-font-weight-bold)"));
  });
});

describe.each(["light", "dark"] as const)("last orders on the menu (%s)", (theme) => {
  it("a clocked, stopped, painted clocked and clocked section tile and the line have no violations", async () => {
    const { el, host } = await mount(lastOrders(TILES), 1280, theme);
    expect(tile(el, "Hake").hasAttribute("data-painted")).toBe(true);
    expect(line(el)).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});
