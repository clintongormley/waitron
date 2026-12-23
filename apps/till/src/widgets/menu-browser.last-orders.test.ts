import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney, DEFAULT_HOME_ORDER, type DocumentMember } from "@waitron/shared";
import { es } from "../i18n/strings.js";
import { galicianOrderEntry } from "../i18n/strings/order-gl.js";
import { currentLocale, fill, setLocale } from "../i18n/t.js";
import { EndedMenuOffers, type OfferedMenu } from "../state/ended-menus.js";
import { LastOrders, setMenuDishKey } from "../state/last-orders.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { beer } from "../screens/till-table-order-screen.test-helpers.js";
import { bill, daily, special } from "../../test/set-menu-widgets.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget, type Theme } from "./test-helpers.js";
import "./menu-browser.js";
import type { TillMenuBrowser } from "./menu-browser.js";
import type { TillProductInfo } from "./product-info.js";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import type { OrderingCopy } from "../state/set-menus.js";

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

  it("joins the names of closed stations in Galician", async () => {
    const previous = currentLocale();
    try {
      setLocale("gl-ES");
      const { el } = await mount(lastOrders({ steak: [-1, "kitchen"], stew: [-1, "grill"] }));
      expect(lineText(el)).toBe(
        fill(galicianOrderEntry["last_orders.closed_many"], { station: "Kitchen e Grill" }),
      );
    } finally {
      setLocale(previous);
    }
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
    const note = root.querySelector("[data-last-orders-note]")!.getBoundingClientRect();
    const facts = root.querySelector("wt-dish-facts")!;
    const toggle = page.elementLocator(facts).getByRole("button", { name: /Milk.*Vegan/ });
    expect(toggle.query()).not.toBeNull();
    expect(toggle.element().getBoundingClientRect().top).toBeGreaterThan(note.bottom);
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

describe("search after a period ends", () => {
  const product = (key: Key, menuId: string) => ({
    ...products[KEYS.indexOf(key)]!,
    menuId,
  });
  const afternoon: TillZoneMenu = {
    ...menu,
    id: "menu-afternoon",
    name: "Afternoon",
    structure: { members: [member("toast")] },
  };
  /** Lunch ended at 15:00; its hake stopped then and its flan stays on sale to the table. */
  const lunch = {
    ...menu,
    name: "Lunch dishes",
    isDefault: false,
    until: new Date(Date.now() + 40 * MINUTE).toISOString(),
    periodName: "Lunch",
    stopped: [product("hake", "menu-lunch")],
  };

  /** Searches `text` with `shown` shown (Afternoon by default) beside Lunch, or beside `shown` when
   * it is a Lunch menu, and `more`. */
  async function searched(
    text: string,
    more: TillZoneMenu[] = [],
    {
      served = [],
      setMenuCopies = [],
      stops = {},
      shown = afternoon,
    }: {
      served?: TillProduct[];
      setMenuCopies?: OrderingCopy[];
      stops?: Stops;
      shown?: OfferedMenu;
    } = {},
  ) {
    const toast = product("toast", "menu-afternoon");
    const flan = product("flan", "menu-lunch");
    const [onSale, elsewhere] = shown === afternoon ? [toast, flan] : [flan, toast];
    const { el } = await mountWidget<TillMenuBrowser>("till-menu-browser", {
      menu: shown,
      menus: [afternoon, shown === afternoon ? lunch : shown, ...more],
      products: [onSale],
      unfilteredProducts: [onSale],
      servedProducts: [elsewhere, ...served],
      setMenuCopies,
      store: new WorkingOrderStore(),
      lastOrders: lastOrders({ hake: [-20, "kitchen"], flan: [40, "bar"], ...stops }),
    });
    const input = el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    const group = el.shadowRoot!.querySelector<HTMLElement>(
      '[data-region="results"] section[data-period="Lunch"]',
    );
    const tiles = [...(group?.querySelectorAll<HTMLElement>("wt-button.tile") ?? [])];
    const named = (name: string) =>
      tiles.find((each) => each.querySelector(".name")!.textContent!.trim() === name)!;
    const headings = [
      ...el.shadowRoot!.querySelectorAll('[data-region="results"] section > h3'),
    ].map((heading) => [
      heading.textContent!.trim(),
      [...heading.parentElement!.querySelectorAll("wt-button.tile .name")].map((name) =>
        name.textContent!.trim(),
      ),
    ]);
    return {
      el,
      group,
      named,
      names: tiles.map((each) => each.querySelector(".name")!.textContent!.trim()),
      headings,
    };
  }

  it("prices a stopped staff dish from its ended period's main menu", async () => {
    const staff = {
      ...lunch,
      audience: "staff" as const,
      endedPeriodName: "Lunch",
      pricingMenuId: "main",
      stopped: [{ ...product("hake", "menu-lunch"), unitPrice: "6.00" }],
    };
    const main = {
      ...lunch,
      id: "main",
      endedPeriodName: "Lunch",
      pricingMenuId: "main",
      stopped: [{ ...product("hake", "main"), menuItemId: "mi-main", unitPrice: "8.00" }],
    };
    const { el } = await searched("hake", [main], { shown: staff });
    const tile = el.shadowRoot!.querySelector<HTMLElement>('[data-region="results"] .tile')!;
    expect
      .soft(tile.querySelector(".price")!.textContent)
      .toBe(formatMoney("8.00", currentLocale()));
    tile.click();
    await el.updateComplete;
    expect(el.store.lines[0]!.product).toMatchObject({ menuItemId: "mi-main", unitPrice: "8.00" });
  });

  it("lists a stopped dish faded with the clock under the period's name, and tapping adds it", async () => {
    const { el, group, named } = await searched("hake");
    expect(group!.querySelector("h3")!.textContent!.trim()).toBe("Lunch");
    expect(named("Hake").dataset.lastOrders).toBe("stopped");
    expect(clockOf(named("Hake"))).not.toBeNull();
    named("Hake").click();
    await el.updateComplete;
    expect(el.store.lines.map((each) => each.product.name)).toEqual(["Hake"]);
  });

  it("gathers the stopped dishes of the period's two menus under one heading", async () => {
    const drinks = {
      ...lunch,
      id: "menu-lunch-drinks",
      name: "Lunch drinks",
      structure: { members: [member("steak")] },
      stopped: [product("steak", "menu-lunch-drinks")],
    };
    const { el, names } = await searched("ak", [drinks]);
    const headings = [...el.shadowRoot!.querySelectorAll('[data-region="results"] h3')].map(
      (heading) => heading.textContent!.trim(),
    );
    expect(headings).toEqual(["Afternoon (this menu)", "Lunch"]);
    expect(names).toEqual(["Hake", "Steak"]);
  });

  it("lists a section or set menu two of the period's menus hold once under its heading", async () => {
    const drinks = (id: string) => ({
      ...lunch,
      id,
      name: id,
      structure: {
        members: [
          section("Mixed", ["flan"]),
          { kind: "set_menu" as const, menuId: daily.menuId, name: daily.name },
        ],
      },
      stopped: [],
    });
    const { el, names } = await searched("m", [drinks("bar-a"), drinks("bar-b")], {
      served: [product("flan", "bar-a"), product("flan", "bar-b")],
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
    });

    expect(
      el.shadowRoot!.querySelectorAll('[data-region="results"] section[data-period="Lunch"]'),
    ).toHaveLength(1);
    expect(names).toEqual(["Mixed", "Daily menu"]);
  });

  it("keeps the shown ended menu's period under one heading, a dish two of its menus hold once", async () => {
    const drinks = {
      ...lunch,
      id: "menu-lunch-drinks",
      name: "Lunch drinks",
      structure: { members: [member("hake"), member("steak")] },
      stopped: [product("hake", "menu-lunch-drinks"), product("steak", "menu-lunch-drinks")],
    };

    expect((await searched("ak", [drinks], { shown: lunch })).headings).toEqual([
      ["Lunch (this menu)", ["Hake", "Steak"]],
    ]);
  });

  it("keeps a held menu's period under one heading once every dish of its period has stopped", async () => {
    const wine = { ...menu, id: "menu-wine", name: "Wine", isDefault: false };
    const stew = product("stew", "menu-wine");
    /** Lunch read at `minutes` from now: running, or ended with every dish stopped. */
    const answer = (ended: boolean, minutes: number) =>
      LastOrders.read({
        stations: [{ id: "st-kitchen", name: "Kitchen" }],
        menus: ["menu-lunch", "menu-wine"].map((menuId) => ({
          menuId,
          periodName: "Lunch",
          ended,
          until: ended ? new Date(Date.now() - 10 * MINUTE).toISOString() : null,
        })),
        dishes: [
          {
            menuId: "menu-wine",
            menuItemId: "mi-stew",
            stopsAt: new Date(Date.now() - 10 * MINUTE).toISOString(),
            stationId: "st-kitchen",
            ownStop: true,
            noPreparation: false,
          },
        ],
        now: new Date(Date.now() + minutes * MINUTE).toISOString(),
        timeZone: "Europe/Madrid",
      });
    const service = {
      open: true,
      zoneOpen: true,
      periodName: "Lunch",
      periodOccurrenceKey: "lunch",
      keepOpen: null,
      closedZoneName: null,
    };
    let shownMenus: OfferedMenu[] = [];
    const offers = new EndedMenuOffers(
      (offered) => (shownMenus = offered),
      () => {},
    );
    offers.setMenus([menu, wine]);
    offers.setProducts([product("flan", "menu-lunch"), stew]);
    const running = answer(false, -60);
    offers.follow(running);
    offers.holdAtEnd(
      service,
      { ...service, open: false, periodName: null, periodOccurrenceKey: null },
      "menu-lunch",
      running,
    );
    offers.setMenus([
      { ...menu, orderable: false, endedPeriodName: "Lunch" },
      { ...wine, orderable: false, endedPeriodName: "Lunch" },
    ]);
    offers.follow(answer(true, 0));
    const [held, ended] = shownMenus;

    expect((await searched("stew", [ended!], { shown: held! })).headings).toEqual([
      ["Lunch (this menu)", ["Stew"]],
    ]);
  });

  it("lists the stopped dishes of a period whose every dish has stopped, and tapping adds one", async () => {
    const breakfast = {
      ...menu,
      id: "menu-breakfast",
      name: "Breakfast dishes",
      isDefault: false,
      orderable: false,
      periodName: "Breakfast",
      stopped: [product("stew", "menu-breakfast")],
    };
    const { el } = await searched("stew", [breakfast], { stops: { stew: [-30, "kitchen"] } });
    const group = el.shadowRoot!.querySelector<HTMLElement>(
      '[data-region="results"] section[data-period="Breakfast"]',
    )!;
    const stew = group.querySelector<HTMLElement>("wt-button.tile")!;

    expect(group.querySelector("h3")!.textContent!.trim()).toBe("Breakfast");
    expect(stew.querySelector(".name")!.textContent!.trim()).toBe("Stew");
    expect(stew.dataset.lastOrders).toBe("stopped");
    stew.click();
    await el.updateComplete;
    expect(el.store.lines.map((each) => each.product.menuId)).toEqual(["menu-breakfast"]);
  });

  it("draws a thin line above the period's group, as between two menus' groups", async () => {
    const wine = { ...menu, id: "menu-wine", name: "Wine", isDefault: false };
    const { el, group } = await searched("a", [wine], { served: [product("steak", "menu-wine")] });
    const root = el.shadowRoot!;
    const groups = [...root.querySelectorAll<HTMLElement>('[data-region="results"] > section')];
    const border = (each: HTMLElement) => {
      const look = getComputedStyle(each);
      return [look.borderTopWidth, look.borderTopStyle, look.borderTopColor];
    };
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-border)";
    root.append(probe);
    const line = ["1px", "solid", getComputedStyle(probe).color];
    probe.remove();

    expect(groups.map((each) => each.querySelector("h3")!.textContent!.trim())).toEqual([
      "Afternoon (this menu)",
      "Wine",
      "Lunch",
    ]);
    expect(groups.indexOf(group!)).toBe(2);
    expect(border(groups[0]!)[1]).toBe("none");
    expect(border(groups[1]!)).toEqual(line);
    expect(border(group!)).toEqual(line);
  });

  it("heads every group in the Headline size and weight", async () => {
    const { el } = await searched("hake");
    const root = el.shadowRoot!;
    const headings = [
      ...root.querySelectorAll<HTMLElement>('[data-region="results"] section > h3'),
    ];
    expect(headings).toHaveLength(2);
    for (const heading of headings) {
      const look = getComputedStyle(heading);
      expect(look.fontSize).toBe(tokenIn(root, "fontSize", "var(--wt-font-size-lg)"));
      expect(look.fontWeight).toBe(tokenIn(root, "fontWeight", "var(--wt-font-weight-bold)"));
    }
  });

  it.each(["en", "es"] as const)(
    "says %s no match left-aligned straight under the shown menu's heading",
    async (locale) => {
      setLocale(locale);
      const { el } = await searched("hake");
      const own = el.shadowRoot!.querySelector<HTMLElement>(
        '[data-region="results"] section[data-menu="menu-afternoon"]',
      )!;
      const heading = own.querySelector("h3")!;
      const message = own.querySelector<HTMLElement>(".empty-read-message")!;
      const words = document.createRange();
      words.selectNodeContents(message);
      const text = words.getBoundingClientRect();
      const above = heading.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(own).rowGap);

      expect(message.textContent!.trim()).toBe(
        { en: "No products match in this menu", es: es["menu.no_results_this_menu"] }[locale],
      );
      expect(text.left).toBe(above.left);
      expect(text.top - above.bottom).toBeLessThanOrEqual(gap);
    },
  );

  it("lists the period's dishes on sale as they are, beside its stopped ones", async () => {
    const { names, named } = await searched("a");
    expect(names).toEqual(["Flan", "Hake"]);
    expect(named("Flan").hasAttribute("data-last-orders")).toBe(false);
  });

  it("lists a dish the shown menu also sells once, under the shown menu, and keeps the period's other dishes", async () => {
    const both = { ...afternoon, structure: { members: [member("toast"), member("flan")] } };
    const own = [product("toast", "menu-afternoon"), product("flan", "menu-afternoon")];
    const { el } = await mountWidget<TillMenuBrowser>("till-menu-browser", {
      menu: both,
      menus: [both, lunch],
      products: own,
      unfilteredProducts: own,
      servedProducts: [product("flan", "menu-lunch")],
      store: new WorkingOrderStore(),
      lastOrders: lastOrders({ hake: [-20, "kitchen"], flan: [40, "bar"] }),
    });
    const input = el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    input.value = "a";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;

    expect(
      [...el.shadowRoot!.querySelectorAll('[data-region="results"] section > h3')].map(
        (heading) => [
          heading.textContent!.trim(),
          [...heading.parentElement!.querySelectorAll("wt-button.tile .name")].map((name) =>
            name.textContent!.trim(),
          ),
        ],
      ),
    ).toEqual([
      ["Afternoon (this menu)", ["Flan", "Toast"]],
      ["Lunch", ["Hake"]],
    ]);
  });

  it("leaves out the period's group when the shown menu sells every dish it matches", async () => {
    const both = { ...afternoon, structure: { members: [member("toast"), member("flan")] } };
    const own = [product("toast", "menu-afternoon"), product("flan", "menu-afternoon")];
    const { el } = await mountWidget<TillMenuBrowser>("till-menu-browser", {
      menu: both,
      menus: [both, lunch],
      products: own,
      unfilteredProducts: own,
      servedProducts: [product("flan", "menu-lunch")],
      store: new WorkingOrderStore(),
      lastOrders: lastOrders({ hake: [-20, "kitchen"], flan: [40, "bar"] }),
    });
    const input = el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    input.value = "fl";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;

    expect(
      [...el.shadowRoot!.querySelectorAll('[data-region="results"] section > h3')].map((heading) =>
        heading.textContent!.trim(),
      ),
    ).toEqual(["Afternoon (this menu)"]);
  });

  it("lists a section the shown menu and the period share once, under the shown menu", async () => {
    const both = {
      ...afternoon,
      structure: { members: [member("toast"), section("Mixed", ["flan"])] },
    };
    const own = [product("toast", "menu-afternoon"), product("flan", "menu-afternoon")];
    const { el } = await mountWidget<TillMenuBrowser>("till-menu-browser", {
      menu: both,
      menus: [both, lunch],
      products: own,
      unfilteredProducts: own,
      servedProducts: [product("flan", "menu-lunch")],
      store: new WorkingOrderStore(),
      lastOrders: lastOrders({ hake: [-20, "kitchen"], flan: [40, "bar"] }),
    });
    const input = el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    input.value = "mix";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;

    expect(
      [...el.shadowRoot!.querySelectorAll('[data-region="results"] section > h3')].map(
        (heading) => [
          heading.textContent!.trim(),
          [...heading.parentElement!.querySelectorAll("wt-button.tile .name")].map((name) =>
            name.textContent!.trim(),
          ),
        ],
      ),
    ).toEqual([["Afternoon (this menu)", ["Mixed"]]]);
  });

  it("opens a stopped dish's product window on a long press", async () => {
    const { el, named } = await searched("hake");
    named("Hake").dispatchEvent(
      new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    const info = el.shadowRoot!.querySelector("till-product-info")!;
    await info.updateComplete;
    expect(
      info.shadowRoot!.querySelector('[data-last-orders-note="closed"]')!.textContent!.trim(),
    ).toBe("Kitchen closed");
    await userEvent.keyboard("{Escape}");
  });
});
