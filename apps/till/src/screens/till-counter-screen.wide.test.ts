import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { startVenueTheme, VENUE_THEME_STORAGE_KEY } from "@waitron/ui";
import { FIXTURE_ANSWER } from "@waitron/ui/test/venue-theme-fixture.js";
import { nextLogoLoad } from "@waitron/ui/test/venue-logo-fixture.js";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import type { FormFactor } from "../layout.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { watchKeyboardInsets, type VisibleArea } from "@waitron/ui/src/keyboard-inset.js";
import type { TillShell } from "../widgets/till-shell.js";
import "../widgets/till-shell.js";
import "../widgets/notice-strip.js";
import type { TillNoticeStrip } from "../widgets/notice-strip.js";
import {
  cleanupWidgets,
  counterInvoiceAction,
  COUNTER_LOGO,
  mountWidget,
  pageAt,
  resetPage,
  resizeVisibleArea,
  servedMenus,
  showShellDrill,
  staffNoticeIn,
} from "../widgets/test-helpers.js";
import { line as tabLine } from "../../test/bill-pay-app.js";
import "./till-counter-screen.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

const PAGE_PADDING = 24;

/** Stops the keyboard a case started with `keyboardShows`. */
let stopKeyboard: (() => void) | undefined;

/** Whether a case stored the venue's logo with `inCounterShellWithLogo`. */
let logoStored = false;

afterEach(async () => {
  stopKeyboard?.();
  stopKeyboard = undefined;
  cleanupWidgets();
  if (logoStored) {
    localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
    startVenueTheme(document.documentElement, {
      fetchImpl: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    logoStored = false;
  }
  await resetPage();
});

function product(key: string, name: string, unitPrice: string): TillProduct {
  return {
    id: `p-${key}`,
    productId: `p-${key}`,
    menuItemId: `mi-${key}`,
    menuId: "drinks",
    available: true,
    name,
    unitPrice,
    category: null,
    allergens: null,
  };
}

const coffee = product("cafe", "Coffee", "1.50");
const ham = { ...product("ham", "Ham", "40.00"), pricingUnit: "weight" } as TillProduct;
const offered = [coffee, ham];
const menus: TillZoneMenu[] = servedMenus(
  [{ id: "drinks", name: "Drinks", isDefault: true, versionId: "drinks-v1" }],
  offered.map((each) => ({ id: each.menuItemId!, menuId: "drinks", productId: each.id })),
);

const paidOrder: CounterWaitingOrder = {
  items: [{ lineId: "line-1", name: "Cola", quantity: "2", note: null, extras: [] }],
  id: "paid-411",
  orderNumber: 411,
  label: "Pau",
  status: "settled",
  openedAt: "2026-12-05T10:00:00.000Z",
  settledAt: "2026-12-05T10:01:00.000Z",
  readyAt: null,
  zoneId: "bar",
  collectedAt: null,
  total: "5.00",
  counts: { ordered: 2, unsent: 0, held: 0, waiting: 2, ready: 0 },
  canHandOver: true,
  serviceMode: null,
  movableDishes: [],
};
const paidDishes = {
  settled: true,
  lines: [
    tabLine({ id: "line-1", lineNo: 1, name: "Cola", quantity: "2", unitPriceGross: "2.50" }),
  ],
};

const frames = async () => {
  for (let frame = 0; frame < 2; frame++)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
};

/** The Counter as the app draws it: a plain child of the real `till-shell`, which shows the
 * Counter only with a counter zone, in a window of `width` × `height` with the page's padding. */
async function inCounterShell(
  width: number,
  height: number,
  formFactor: FormFactor = "till",
  screen: Partial<TillCounterScreen> = {},
): Promise<{ el: TillCounterScreen; shell: TillShell; host: HTMLElement }> {
  await page.viewport(width, height);
  const { el: shell, host } = await mountWidget<TillShell>("till-shell", {
    formFactor,
    activeScreen: "counter",
    operatorName: "Ana",
    counterZones: [{ id: "bar", name: "Bar" }],
    selectedCounterZoneId: "bar",
    showCounter: true,
  });
  Object.assign(host.style, {
    position: "fixed",
    inset: "0",
    boxSizing: "border-box",
    padding: `${PAGE_PADDING}px`,
  });
  host.style.setProperty("--wt-page-padding", `${PAGE_PADDING}px`);
  shell.style.height = "100%";
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const el = document.createElement("till-counter-screen") as TillCounterScreen;
  Object.assign(el, {
    store,
    products: offered,
    menus,
    selectedMenuId: "drinks",
    ...screen,
  });
  shell.append(el);
  await shell.updateComplete;
  await settled(el);
  return { el, shell, host };
}

/** {@link inCounterShell} for a venue with a logo, which a till draws in a header over the Counter,
 * once the logo has loaded. */
async function inCounterShellWithLogo(
  width: number,
  height: number,
  screen: Partial<TillCounterScreen> = {},
): Promise<{ el: TillCounterScreen; shell: TillShell; host: HTMLElement }> {
  const loaded = nextLogoLoad();
  localStorage.setItem(
    VENUE_THEME_STORAGE_KEY,
    JSON.stringify({
      ...FIXTURE_ANSWER,
      hash: "logo-hash",
      logo: { light: COUNTER_LOGO, dark: null },
    }),
  );
  logoStored = true;
  startVenueTheme(document.documentElement, { fetchImpl: () => new Promise<Response>(() => {}) });
  const mounted = await inCounterShell(width, height, "till", screen);
  await loaded;
  await mounted.shell.updateComplete;
  await settled(mounted.el);
  return mounted;
}

async function settled(el: TillCounterScreen): Promise<void> {
  await frames();
  await el.updateComplete;
  const pay = el.shadowRoot!.querySelector("till-tender-pay");
  await pay?.updateComplete;
  await frames();
}

const inShadow = (host: Element, selector: string) =>
  host.shadowRoot!.querySelector<HTMLElement>(selector);
const menuButton = (el: TillCounterScreen) =>
  inShadow(inShadow(el, "till-tender-pay")!, '[data-foot="menu"]');
const sheet = (el: TillCounterScreen) => inShadow(el, "[data-menu-sheet]")!;
const basketCell = (el: TillCounterScreen) => inShadow(el, ".basket-cell")!;
const menuCell = (el: TillCounterScreen) => inShadow(el, ".menu-cell")!;

/** Whether the menu and the order stand side by side, both drawn and reachable. */
function sideBySide(el: TillCounterScreen): boolean {
  const menu = menuCell(el).getBoundingClientRect();
  const order = basketCell(el).getBoundingClientRect();
  return (
    menu.width > 0 &&
    order.left >= menu.right &&
    Math.abs(order.top - menu.top) < 1 &&
    menuButton(el) === null &&
    !basketCell(el).inert
  );
}

/** Whether the order fills the sale, with the menu shut away in its sheet. */
function oneAtATime(el: TillCounterScreen): boolean {
  return (
    menuButton(el) === null && !el.wide && !sheet(el).checkVisibility() && !basketCell(el).inert
  );
}

describe("Counter changes layout with the window", () => {
  it("keeps the same surface below the last menu tile on a wide window", async () => {
    const { el } = await inCounterShell(1280, 800);
    expect(sideBySide(el)).toBe(true);
    expect(getComputedStyle(menuCell(el)).backgroundColor).toBe(
      getComputedStyle(basketCell(el)).backgroundColor,
    );
  });

  // Both ways up: upright, the bar under the Counter has already taken the shell's body to the
  // window's sides.
  it.each([[700, 900]])("at a %i × %i window shows Menu and its sheet", async (width, height) => {
    const { el } = await inCounterShell(width, height);
    expect(el.wide).toBe(false);
    expect(oneAtATime(el)).toBe(true);
    el.openOrderMenu();
    await el.updateComplete;
    await settled(el);
    expect(sheet(el)).toBeVisible();
    searchField(el).focus();
    el.openOrderMenu();
    await settled(el);
    expect(sheet(el).matches(":focus")).toBe(true);
    expect(basketCell(el).inert).toBe(true);
  });

  it("keeps the fixed Counter Menu sheet at the visible edge when the till page shrinks", async () => {
    await pageAt(390, 844);
    const resize = resizeVisibleArea();
    const { el, host, shell } = await inCounterShell(390, 844, "phone-portrait");
    host.id = "app";
    host.removeAttribute("style");
    host.removeAttribute("data-wt-theme-root");
    host.style.display = "flex";
    host.style.flexDirection = "column";
    shell.style.removeProperty("height");
    shell.style.minHeight = "0";
    el.openOrderMenu();
    await el.updateComplete;
    await settled(el);

    resize(544);
    await expect.poll(() => sheet(el).getBoundingClientRect().bottom).toBeCloseTo(544, 0);
  });

  // Replaced in one step, the shell still marks its edges when the new screen connects, so the
  // screen reaches the window's sides and its outer width is the window's, not the width it draws.
  it.each([
    [760, false],
    [844, true],
  ])(
    "at a %i px window reads wide as %s the moment it joins a shell already marking its edges",
    async (width, wide) => {
      const { el, shell } = await inCounterShell(width, 800);
      expect(shell.getAttribute("data-order-edge")).toBe("counter");
      const fresh = document.createElement("till-counter-screen") as TillCounterScreen;
      Object.assign(fresh, { store: el.store, products: offered, menus, selectedMenuId: "drinks" });
      el.replaceWith(fresh);
      expect(fresh.getBoundingClientRect().width).toBeCloseTo(width, 0);
      expect(fresh.wide).toBe(wide);
    },
  );

  // In the app, switching from the Floor tab: the shell marks its edges for the Counter only in
  // its next update, after the Counter has connected and drawn.
  it.each([
    [760, 900, false],
    [760, 600, false],
    [844, 900, true],
    [844, 600, true],
  ])(
    "at a %i × %i window reads wide as %s from the moment it joins a shell not yet marking its edges",
    async (width, height, wide) => {
      const { el, shell } = await inCounterShell(width, height);
      el.remove();
      await frames();
      await shell.updateComplete;
      expect(shell.hasAttribute("data-order-edge")).toBe(false);
      const fresh = document.createElement("till-counter-screen") as TillCounterScreen;
      Object.assign(fresh, { store: el.store, products: offered, menus, selectedMenuId: "drinks" });
      shell.append(fresh);
      const readings = [fresh.wide];
      await fresh.updateComplete;
      readings.push(fresh.wide);
      await shell.updateComplete;
      await settled(fresh);
      readings.push(fresh.wide);
      expect(shell.getAttribute("data-order-edge")).toBe("counter");
      expect(readings).toEqual([wide, wide, wide]);
    },
  );

  it("weighs a dish in the Menu sheet at a 700 px window, where Pay's keypad would sit under it", async () => {
    const { el } = await inCounterShell(700, 900);
    el.openOrderMenu();
    await el.updateComplete;
    await settled(el);
    const browser = inShadow(el, "till-menu-browser")!;
    const tile = [
      ...browser.shadowRoot!.querySelectorAll<HTMLElement>('[data-kind="product"]'),
    ].find((each) => each.textContent?.includes("Ham"))!;
    await userEvent.click(tile);
    const entry = browser.shadowRoot!.querySelector("till-tender-pay[weighonly]");
    const amount = entry?.shadowRoot?.querySelector("wt-price-input");
    expect(amount).toBeVisible();
    const payment = inShadow(el, "till-tender-pay")!;
    expect(payment.shadowRoot!.querySelector("wt-price-input")).toBeNull();
    const footer = el.shadowRoot!.querySelector<HTMLElement>(".menu-sheet-footer")!;
    expect(footer.hidden).toBe(true);
    el.cardOutcome = { outcome: "declined" };
    await settled(el);
    expect(payment.shadowRoot!.querySelector(".card-outcome")).not.toBeNull();
    expect(footer.hidden).toBe(true);
    await userEvent.fill(amount!.shadowRoot!.querySelector("input")!, "350");
    await userEvent.click(entry!.shadowRoot!.querySelector<HTMLElement>(".add")!);
    expect(el.store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
      ["Coffee", "1"],
      ["Ham", "0.35"],
    ]);
  });

  it("makes Full invoice available when widening removes the menu's weighing pad", async () => {
    const { el } = await inCounterShell(700, 900, "till", { fullInvoices: true });
    el.openOrderMenu();
    await el.updateComplete;
    const browser = inShadow(el, "till-menu-browser")!;
    const tile = [
      ...browser.shadowRoot!.querySelectorAll<HTMLElement>('[data-kind="product"]'),
    ].find((each) => each.textContent?.includes("Ham"))!;
    await userEvent.click(tile);
    await expect.poll(() => counterInvoiceAction(el)?.disabled).toBe(true);

    await page.viewport(1280, 900);
    await settled(el);
    expect(browser.shadowRoot!.querySelector("till-tender-pay[weighonly]")).toBeNull();
    expect(counterInvoiceAction(el)?.disabled).toBe(false);
  });

  it("resizes both ways without leaving the sheet up or the order shut", async () => {
    const { el } = await inCounterShell(1280, 800);
    expect(sideBySide(el)).toBe(true);
    await page.viewport(760, 800);
    await settled(el);
    expect(oneAtATime(el)).toBe(true);
    pastEarlyPress();
    el.openOrderMenu();
    await el.updateComplete;
    await settled(el);
    expect(sheet(el)).toBeVisible();
    searchField(el).focus();
    await page.viewport(800, 800);
    await settled(el);
    expect(sideBySide(el)).toBe(true);
    expect(menuCell(el).getBoundingClientRect().width).toBeGreaterThanOrEqual(300);
    expect(searchField(el).matches(":focus"), "search keeps focus side by side").toBe(true);
    await page.viewport(760, 800);
    await settled(el);
    expect(oneAtATime(el)).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("#counter-title"));
  });
});

const rect = (node: Element) => node.getBoundingClientRect();
const footButton = (el: TillCounterScreen, name: "pay" | "send") =>
  inShadow(inShadow(el, "till-tender-pay")!, `[data-foot="${name}"]`)!;
const header = (shell: TillShell) => shell.shadowRoot!.querySelector<HTMLElement>("header.head");
const sending = { orderFlow: "ticket_then_pay" } as const;

describe("Counter's order column", () => {
  describe("a paid order", () => {
    const openPaid = async (
      width: number,
      height: number,
      formFactor: FormFactor = "till",
      over: Partial<TillCounterScreen> = {},
    ) => {
      const mounted = await inCounterShell(width, height, formFactor, {
        counterFloor: true,
        store: new WorkingOrderStore(),
        zoneName: "Counter",
        selectedServiceZoneId: "bar",
        counterWaiting: [paidOrder],
        api: { getTabLines: async () => paidDishes } as never,
        ...over,
      });
      mounted.el.dispatchEvent(
        new CustomEvent("open-paid-order", { detail: { id: paidOrder.id } }),
      );
      await expect.poll(() => mounted.el.shadowRoot!.querySelectorAll(".sent-row").length).toBe(1);
      await settled(mounted.el);
      return mounted;
    };

    it.each([
      [1280, 800, 420],
      [1180, 820, 420],
      [800, 1280, 400],
    ])(
      "stands at the right of a %i × %i till over its bar, %i wide",
      async (width, height, column) => {
        const { el, shell } = await openPaid(width, height);
        const bar = rect(shell.shadowRoot!.querySelector(".floor-controls")!);
        const top = rect(inShadow(el, "[data-order-top-bar]")!);
        const dishes = rect(inShadow(el, "[data-draft-pane]")!);
        for (const part of [top, dishes]) {
          expect([part.width, part.right]).toEqual([column, width]);
        }
        const row = rect(inShadow(el, ".sent-row")!);
        expect([dishes.right - row.right, row.left - dishes.left]).toEqual([0, 1]);
        expect(rect(inShadow(el, "[data-order-dock]")!).bottom).toBe(bar.top);
        await expect.element(page.getByRole("region", { name: /No\. 411.*Pau/ })).toBeVisible();
      },
    );

    it.each([
      [1180, 820, "till"],
      [390, 844, "phone-portrait"],
    ] as const)(
      "gives Handed over the open order's foot at %i × %i",
      async (width, height, formFactor) => {
        const foot = (bar: HTMLElement, button: HTMLElement) => {
          const outer = rect(bar);
          const inner = rect(button);
          return {
            height: outer.height,
            above: inner.top - outer.top,
            below: outer.bottom - inner.bottom,
            side: outer.right - inner.right,
            font: getComputedStyle(button.shadowRoot!.querySelector("button")!).fontSize,
          };
        };
        const ready = { ...paidOrder, counts: { ...paidOrder.counts, waiting: 0, ready: 2 } };
        const paid = await openPaid(width, height, formFactor, { counterWaiting: [ready] });
        const handOver = foot(
          inShadow(paid.el, "[data-order-foot-bar]")!,
          inShadow(paid.el, "[data-order-foot-bar] [data-waiting-hand-over]")!,
        );
        cleanupWidgets();
        const { el } = await inCounterShell(width, height, formFactor, sending);
        await settled(el);
        const pay = inShadow(el, "till-tender-pay")!;
        const buttons = [
          ...pay.shadowRoot!.querySelectorAll<HTMLElement>("[data-order-foot-bar] > wt-button"),
        ];
        expect(handOver).toEqual(foot(inShadow(pay, "[data-order-foot-bar]")!, buttons.at(-1)!));
      },
    );

    it("fills an upright phone", async () => {
      const { el } = await openPaid(390, 844, "phone-portrait");
      for (const part of ["[data-order-top-bar]", "[data-draft-pane]"])
        expect([rect(inShadow(el, part)!).left, rect(inShadow(el, part)!).right]).toEqual([0, 390]);
    });

    it("opens the order's ⋮ over its own column", async () => {
      await openPaid(1280, 800, "till", { canEditKitchenNote: true });
      await userEvent.click(page.getByRole("button", { name: "Bill actions" }));
      const note = page.getByText("Kitchen note", { exact: true });
      await expect.element(note).toBeVisible();
      expect(rect(note.element()).left).toBeGreaterThan(1280 - 420);
    });
  });

  // Upright, the bar under the sale already takes the shell's region to the window's sides
  // (floor-bar.ts), so the edge mark must not take the body past them again.
  it.each([
    [1280, 800, 420],
    [844, 390, 420],
    [800, 1280, 400],
  ])(
    "is %i × %i's order column, %i wide, meeting the window's right and stopping at the bar, with Pay above it taking taps",
    async (width, height, column) => {
      const { el, shell } = await inCounterShell(width, height, "till", sending);
      const bar = shell.shadowRoot!.querySelector(".floor-controls")!;
      expect(bar).toBeVisible();
      expect(rect(basketCell(el)).width).toBe(column);
      expect(rect(basketCell(el)).right).toBe(width);
      expect(rect(inShadow(el, ".payment-cell")!).bottom).toBe(rect(bar).top);
      const body = shell.shadowRoot!.querySelector(".body")!;
      expect([rect(body).left, rect(body).right], "the shell's body").toEqual([0, width]);
      const pay = rect(footButton(el, "pay"));
      const hit = el
        .shadowRoot!.querySelector("till-tender-pay")!
        .shadowRoot!.elementFromPoint(pay.left + pay.width / 2, pay.top + pay.height / 2);
      expect(hit?.closest('[data-foot="pay"]')).toBe(footButton(el, "pay"));
    },
  );

  it("keeps an upright phone's narrow sale where it was, inside the window", async () => {
    const { el, shell } = await inCounterShell(390, 844, "phone-portrait", sending);
    expect(el.wide).toBe(false);
    const body = shell.shadowRoot!.querySelector(".body")!;
    expect([rect(body).left, rect(body).right], "the shell's body").toEqual([0, 390]);
    expect([rect(basketCell(el)).left, rect(basketCell(el)).right], "the order").toEqual([0, 390]);
  });

  it("draws Pay and Send 52 tall above and below the switch", async () => {
    const { el } = await inCounterShell(1280, 800, "till", sending);
    expect([rect(footButton(el, "pay")).height, rect(footButton(el, "send")).height]).toEqual([
      52, 52,
    ]);
    await page.viewport(760, 800);
    await settled(el);
    expect([rect(footButton(el, "pay")).height, rect(footButton(el, "send")).height]).toEqual([
      52, 52,
    ]);
  });

  it("opens the custom-item window in the column", async () => {
    const { el } = await inCounterShell(1280, 800, "till", { customItem: true });
    const column = rect(basketCell(el));
    el.dispatchEvent(new CustomEvent("custom-item-open"));
    await settled(el);
    const custom = inShadow(inShadow(el, "till-custom-item-dialog")!, "wt-dialog")!;
    await expect.poll(() => rect(inShadow(custom, "dialog")!).left).toBe(column.left);
    await page.viewport(1180, 820);
    await settled(el);
    await expect.poll(() => rect(inShadow(custom, "dialog")!).left).toBe(rect(basketCell(el)).left);
    expect(rect(basketCell(el)).left).toBe(1180 - 420);
  });

  it("opens the custom-item PIN window in the column", async () => {
    const { el } = await inCounterShell(1280, 800, "till", {
      customItem: true,
      customItemAsks: true,
      api: {
        listApprovers: () => Promise.resolve([{ personId: "p1", displayName: "Alex" }]),
      } as unknown as TillCounterScreen["api"],
    });
    const column = rect(basketCell(el));
    el.dispatchEvent(new CustomEvent("custom-item-open"));
    await expect.poll(() => inShadow(el, "till-supervisor-override-dialog")).not.toBeNull();
    await settled(el);
    const pin = inShadow(inShadow(el, "till-supervisor-override-dialog")!, "wt-dialog")!;
    await expect.poll(() => rect(inShadow(pin, "dialog")!).left).toBe(column.left);
  });
});

/** Where the first of `node`'s text is drawn from. */
function textLeft(node: Element): number {
  const range = document.createRange();
  range.selectNodeContents(node);
  return range.getClientRects()[0]!.left;
}

describe("Counter's order column drawn as the table's (frame m)", () => {
  // Where it starts, against the table screen's sent rows: till-counter-screen.phone-edge.test.ts.
  it("keeps a row's name where it was when a tap opens the row", async () => {
    const { el } = await inCounterShell(1280, 800, "till", sending);
    const basket = inShadow(el, "till-basket")!;
    const quantity = () => basket.shadowRoot!.querySelector(".row-name")!;
    const closed = textLeft(quantity());
    await userEvent.click(inShadow(basket, '[data-draft-row="0"]')!);
    await expect.poll(() => basket.querySelector("[data-draft-open]")).not.toBeNull();
    await settled(el);
    expect(textLeft(quantity())).toBe(closed);
  });

  it.each([
    [1280, 800],
    [800, 1280],
    [844, 390],
  ])(
    "at %i × %i draws a counted tile's name and price at an uncounted tile's size",
    async (width, height) => {
      const { el } = await inCounterShell(width, height, "till", sending);
      expect(sideBySide(el), "side by side").toBe(true);
      const tiles = [
        ...inShadow(el, "till-menu-browser")!.shadowRoot!.querySelectorAll<HTMLElement>(
          '[data-kind="product"]',
        ),
      ];
      const look = (tile: HTMLElement) =>
        [".name", ".price"].map((part) => getComputedStyle(tile.querySelector(part)!).fontSize);
      const counted = tiles.find((tile) => tile.hasAttribute("data-in-order"))!;
      const uncounted = tiles.find((tile) => !tile.hasAttribute("data-in-order"))!;
      expect(look(counted)).toEqual(look(uncounted));
    },
  );

  it("draws Pay's and Send's words 16 px, as the table order's foot does", async () => {
    const { el } = await inCounterShell(1280, 800, "till", sending);
    const size = (name: "pay" | "send") =>
      getComputedStyle(footButton(el, name).shadowRoot!.querySelector("button")!).fontSize;
    expect([size("pay"), size("send")]).toEqual(["16px", "16px"]);
  });
});

describe("Counter under the till's header", () => {
  it.each([
    ["the queue", { counterFloor: true, store: new WorkingOrderStore() }],
    ["a sale", {}],
  ])("keeps the venue's logo at the page's padding over %s", async (_, screen) => {
    const { shell } = await inCounterShellWithLogo(1280, 800, screen);
    expect(shell.getAttribute("data-order-edge")).toBe("counter");
    expect(header(shell)!.hasAttribute("data-logo-header"), "the logo's header").toBe(true);
    expect(rect(header(shell)!).top).toBe(PAGE_PADDING);
    expect(header(shell)!.querySelector("wt-venue-logo")).toBeVisible();
  });

  it.each([
    ["the queue", { counterFloor: true, store: new WorkingOrderStore() }],
    ["a sale", {}],
  ])("restores the Counter bar after a screen opened over %s closes", async (_, screen) => {
    const { shell } = await inCounterShell(1280, 800, "till", screen);
    const root = shell.shadowRoot!;
    const bar = root.querySelector("[data-floor-bar]")!;
    const before = rect(bar).bottom;
    shell.drillMenu = true;
    await showShellDrill(shell);
    expect(shell.getAttribute("data-order-edge")).toBe("counter");
    expect(root.querySelector("main")!.inert).toBe(true);
    expect(root.querySelector('[data-drill-controls] [data-test="more-menu"]')).toBeVisible();
    expect(header(shell)).toBeNull();
    shell.querySelector('[slot="drill"]')!.remove();
    await vi.waitFor(() => {
      expect(root.querySelector("main")!.inert).toBe(false);
      const returned = root.querySelector("[data-floor-bar]")!;
      expect(rect(returned).bottom).toBe(before);
      if ("counterFloor" in screen) {
        expect(returned.querySelector('button[aria-current="page"]')?.textContent?.trim()).toBe(
          "Tables",
        );
      } else {
        const menu = returned.querySelector('button[aria-current="page"]');
        expect(menu).toBeVisible();
        expect(menu?.textContent?.trim()).toBe("Menu");
      }
    });
  });

  it.each([1280, 740])(
    "fits the Counter list below the header across a %i px window",
    async (width) => {
      const { el, shell } = await inCounterShellWithLogo(width, 800, {
        counterFloor: true,
        store: new WorkingOrderStore(),
      });
      expect(shell.getAttribute("data-order-edge")).toBe("counter");
      const queue = rect(inShadow(el, "till-counter-floor")!);
      expect([queue.left, queue.right, queue.top]).toEqual([0, width, rect(header(shell)!).bottom]);
    },
  );
});

class FakeViewport extends EventTarget implements VisibleArea {
  height = innerHeight;
  offsetTop = 0;
  scale = 1;
}

/** The device's keyboard reported through the real watcher onto `root`, the mounted theme root,
 * leaving `height` of the page showing above it. */
async function keyboardShows(root: HTMLElement, height: number): Promise<FakeViewport> {
  const viewport = new FakeViewport();
  stopKeyboard = watchKeyboardInsets({ visualViewport: viewport, innerHeight }, root);
  viewport.height = height;
  viewport.dispatchEvent(new Event("resize"));
  await frames();
  return viewport;
}

const dishes = Array.from({ length: 12 }, (_, index) =>
  product(`d${index + 1}`, `Dish ${index + 1}`, "5.00"),
);
const dishMenus: TillZoneMenu[] = servedMenus(
  [{ id: "drinks", name: "Drinks", isDefault: true, versionId: "drinks-v1" }],
  dishes.map((each) => ({ id: each.menuItemId!, menuId: "drinks", productId: each.id })),
);
const searchField = (el: TillCounterScreen) =>
  inShadow(
    inShadow(el, "till-menu-browser")!,
    '[data-region="search"] wt-input',
  )!.shadowRoot!.querySelector("input")!;
const entryOf = (el: TillCounterScreen, name: string) =>
  [
    ...inShadow(el, "till-basket")!.shadowRoot!.querySelectorAll<HTMLElement>('[part~="entry"]'),
  ].find((entry) => entry.textContent!.includes(name))!;

/** Whether the point at the centre of `target`, or `down` px below its top, is drawn by it, across
 * shadow roots. */
function hitsCentre(target: Element, down?: number): boolean {
  const box = rect(target);
  const x = box.left + box.width / 2;
  const y = box.top + (down ?? box.height / 2);
  let hit = document.elementFromPoint(x, y);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === hit) break;
    hit = inner;
  }
  for (let node: Node | null = hit; node;) {
    if (node === target) return true;
    node =
      node instanceof ShadowRoot
        ? node.host
        : ((node as Element).assignedSlot ?? node.parentNode ?? null);
  }
  return false;
}

/** Waits for `box`'s scroll to stop moving. */
async function scrollStill(box: Element): Promise<void> {
  let still = 0;
  let last = box.scrollTop;
  for (let frame = 0; frame < 90 && still < 3; frame++) {
    await frames();
    still = box.scrollTop === last ? still + 1 : 0;
    last = box.scrollTop;
  }
}

describe("Counter under the venue's logo with the keyboard up", () => {
  // Full invoice takes a row above Pay and Send, as on a till that issues them.
  it("at 1280 × 640 with 256 px showing covers the header, shows the dish just added whole above the foot, and gives the header back when the keyboard goes", async () => {
    const store = new WorkingOrderStore();
    for (const dish of dishes) store.addMerging(dish, "1");
    const { el, shell, host } = await inCounterShellWithLogo(1280, 640, {
      ...sending,
      products: dishes,
      menus: dishMenus,
      store,
      fullInvoices: true,
    });
    const before = rect(header(shell)!);
    const field = searchField(el);
    field.focus();
    const keyboard = await keyboardShows(host, 256);
    await userEvent.type(field, "dish 1");
    await settled(el);
    const tile = [
      ...inShadow(el, "till-menu-browser")!.shadowRoot!.querySelectorAll<HTMLElement>(
        '[data-kind="product"]',
      ),
    ].find((each) => /Dish 1(?!\d)/.test(each.textContent!))!;
    await userEvent.click(tile);
    await settled(el);
    await scrollStill(basketCell(el));
    expect(store.lines[0]!.quantity).toBe("2");
    const row = entryOf(el, "Dish 1");
    const cell = rect(basketCell(el));
    const foot = rect(inShadow(el, ".payment-cell")!);
    expect(foot.bottom, "the foot's bottom").toBeLessThanOrEqual(256);
    expect(rect(row).top, "Dish 1's top, in the ticket").toBeGreaterThanOrEqual(cell.top - 0.5);
    expect(rect(row).bottom, "Dish 1's foot, above the foot").toBeLessThanOrEqual(
      Math.min(cell.bottom, foot.top) + 0.5,
    );
    expect(hitsCentre(row), "a tap on Dish 1's centre").toBe(true);

    keyboard.height = innerHeight;
    keyboard.dispatchEvent(new Event("resize"));
    await settled(el);
    expect(rect(header(shell)!).top, "the header's top").toBe(before.top);
    expect(hitsCentre(header(shell)!), "a tap on the header's centre").toBe(true);
    expect(rect(basketCell(el)).top, "the ticket under the header").toBe(before.bottom);
  });

  it.each([
    [479, "over the header, from the shell's top"],
    [480, "under the header"],
  ])("at 1280 × 640 with %i px showing holds the sale %s", async (shows, where) => {
    const covers = where.startsWith("over");
    const { el, shell, host } = await inCounterShellWithLogo(1280, 640, sending);
    const resting = rect(saleGrid(el)).top;
    expect(resting, "the sale's top with no keyboard").toBe(rect(header(shell)!).bottom);
    searchField(el).focus();
    await keyboardShows(host, shows);
    await settled(el);
    expect(rect(saleGrid(el)).top, "the sale's top").toBe(covers ? rect(shell).top : resting);
    expect(rect(saleGrid(el)).bottom, "the sale's bottom").toBeLessThanOrEqual(shows);
    expect(hitsCentre(header(shell)!), "a tap on the header's centre").toBe(!covers);
  });

  it("at 800 × 1280 with 950 px showing leaves the header showing", async () => {
    const { el, shell, host } = await inCounterShellWithLogo(800, 1280, sending);
    searchField(el).focus();
    await keyboardShows(host, 950);
    await settled(el);
    expect(hitsCentre(header(shell)!), "a tap on the header's centre").toBe(true);
    expect(rect(basketCell(el)).top, "the ticket under the header").toBe(
      rect(header(shell)!).bottom,
    );
  });
});

async function staffNoticeAbove(el: TillCounterScreen, shell: Element): Promise<TillNoticeStrip> {
  const strip = await staffNoticeIn(shell);
  await settled(el);
  return strip;
}

const saleGrid = (el: TillCounterScreen) => inShadow(el, ".sale-grid")!;

describe.each([
  ["with no venue logo, so with no header", false],
  ["under the venue's logo", true],
])("Counter side by side with the keyboard up %s", (_, logo) => {
  const mount = (screen: Partial<TillCounterScreen>) =>
    logo ? inCounterShellWithLogo(1280, 640, screen) : inCounterShell(1280, 640, "till", screen);

  it("at 1280 × 640 with 256 px showing keeps a staff notice above the sale in view and tappable, and Send above the keyboard", async () => {
    const { el, shell, host } = await mount({
      ...sending,
      products: dishes,
      menus: dishMenus,
    });
    const notice = await staffNoticeAbove(el, shell);
    searchField(el).focus();
    await keyboardShows(host, 256);
    await settled(el);
    expect(rect(notice).height, "the notice drawn").toBeGreaterThan(0);
    expect(rect(notice).bottom, "the notice above the sale").toBeLessThanOrEqual(
      rect(saleGrid(el)).top + 0.5,
    );
    expect(hitsCentre(notice), "a tap on the notice's centre").toBe(true);
    const send = rect(footButton(el, "send"));
    expect(send.bottom, `Send ${send.top}–${send.bottom}`).toBeLessThanOrEqual(256);
    expect(hitsCentre(footButton(el, "send")), "a tap on Send's centre").toBe(true);
  });

  it("uses the top of the shell for the sale when the keyboard leaves 256 px", async () => {
    const { el, shell, host } = await mount(sending);
    Object.assign(host.style, { display: "flex", flexDirection: "column" });
    Object.assign(shell.style, { height: "auto", flex: "1", minHeight: "0" });
    await settled(el);
    searchField(el).focus();
    await keyboardShows(host, 256);
    await settled(el);
    expect(rect(saleGrid(el)).top).toBe(rect(shell.shadowRoot!.querySelector(".shell")!).top);
    expect(rect(saleGrid(el)).bottom, "the sale's bottom").toBeLessThanOrEqual(256.5);
    if (logo) expect(hitsCentre(header(shell)!), "a tap on the header's centre").toBe(false);
    else expect(header(shell), "no header").toBeNull();
  });

  it("at 1280 × 640 with 256 px showing moves the sale below a staff notice that comes while the keyboard is up, and back to the top of the box the shell draws when it goes", async () => {
    const { el, shell, host } = await mount(sending);
    const resting = rect(saleGrid(el)).top;
    // With no header the shell's box rises over the page's padding, above the shell's own top.
    expect(shell.hasAttribute("data-counter-rises"), "the shell's box raised").toBe(!logo);
    const top = rect(shell.shadowRoot!.querySelector(".shell")!).top;
    if (!logo) expect(top, "the raised box's top, where the sale rests").toBe(resting);
    searchField(el).focus();
    await keyboardShows(host, 256);
    await settled(el);
    expect(rect(saleGrid(el)).top, "the sale's top before the notice").toBe(top);
    const notice = await staffNoticeAbove(el, shell);
    await expect.poll(() => rect(saleGrid(el)).top).toBeGreaterThan(top);
    expect(rect(notice).bottom, "the notice above the sale").toBeLessThanOrEqual(
      rect(saleGrid(el)).top + 0.5,
    );
    expect(hitsCentre(notice), "a tap on the notice's centre").toBe(true);
    expect(rect(saleGrid(el)).bottom, "the sale's bottom").toBeLessThanOrEqual(256.5);
    notice.remove();
    await expect.poll(() => rect(saleGrid(el)).top).toBe(top);
    if (logo) expect(hitsCentre(header(shell)!), "a tap on the header's centre").toBe(false);
    else expect(header(shell), "no header").toBeNull();
  });

  it("at 1280 × 640 with 256 px showing keeps Send above the keyboard", async () => {
    const { el, host } = await mount({
      ...sending,
      products: dishes,
      menus: dishMenus,
    });
    const field = searchField(el);
    field.focus();
    await keyboardShows(host, 256);
    await userEvent.type(field, "dish");
    await settled(el);
    const send = rect(footButton(el, "send"));
    expect(send.bottom, `Send ${send.top}–${send.bottom}`).toBeLessThanOrEqual(256);
    expect(hitsCentre(footButton(el, "send")), "a tap on Send's centre").toBe(true);
  });

  // A balance not yet read holds Pay back and draws the total in a cell of its own above the foot.
  it.each([
    ["hidden", null],
    ["showing", undefined],
  ] as const)(
    "at 1280 × 640 with 256 px showing and the total %s shows a dish added from search whole above Pay and Send",
    async (shown, overpaidBalance) => {
      const store = new WorkingOrderStore();
      for (const dish of dishes) store.addMerging(dish, "1");
      const { el, host } = await mount({
        ...sending,
        products: dishes,
        menus: dishMenus,
        store,
        overpaidBalance,
      });
      expect(inShadow(el, "till-total") !== null, `the total ${shown}`).toBe(shown === "showing");
      const field = searchField(el);
      field.focus();
      const keyboard = await keyboardShows(host, 256);
      await userEvent.type(field, "dish 1");
      await settled(el);
      const tile = [
        ...inShadow(el, "till-menu-browser")!.shadowRoot!.querySelectorAll<HTMLElement>(
          '[data-kind="product"]',
        ),
      ].find((each) => /Dish 1(?!\d)/.test(each.textContent!))!;
      expect(rect(tile).bottom, "the search tile above the keyboard").toBeLessThanOrEqual(256);
      await userEvent.click(tile);
      await settled(el);
      await scrollStill(basketCell(el));
      expect(store.lines[0]!.quantity).toBe("2");
      const row = entryOf(el, "Dish 1");
      const cell = rect(basketCell(el));
      const foot = rect(inShadow(el, ".payment-cell")!);
      expect(foot.bottom, "the foot's bottom").toBeLessThanOrEqual(256);
      const pay = inShadow(inShadow(el, "till-tender-pay")!, '[data-foot="pay"]');
      expect(pay !== null, "Pay drawn").toBe(shown === "hidden");
      if (pay !== null) expect(hitsCentre(pay), "a tap on Pay's centre").toBe(true);
      expect(hitsCentre(footButton(el, "send")), "a tap on Send's centre").toBe(true);
      expect(rect(row).top, "Dish 1's top, in the ticket").toBeGreaterThanOrEqual(cell.top - 0.5);
      expect(rect(row).bottom, "Dish 1's foot, above Pay and Send").toBeLessThanOrEqual(
        Math.min(cell.bottom, foot.top) + 0.5,
      );
      expect(hitsCentre(row, 4), "a tap just inside Dish 1's top").toBe(true);
      expect(hitsCentre(row), "a tap on Dish 1's centre").toBe(true);

      keyboard.height = innerHeight;
      keyboard.dispatchEvent(new Event("resize"));
      await settled(el);
      const bar = inShadow(el, "till-basket")!.shadowRoot!.querySelector("wt-top-bar")!;
      expect(getComputedStyle(bar).position, "the ticket's bar once the keyboard goes").toBe(
        "sticky",
      );
      expect(
        inShadow(el, "[data-order-dock] > [data-order-total]"),
        "the total's own cell",
      ).not.toBeNull();
      expect(inShadow(el, ".basket-cell [data-order-total]"), "a total in the ticket").toBeNull();
    },
  );

  it("at 1280 × 640 with 256 px showing shows the dish added last whole above the foot, from the Counter's rows", async () => {
    const shows = 256;
    const store = new WorkingOrderStore();
    // Leave room to scroll Dish 2 to the foot after the keyboard opens.
    store.addProduct(product("starter", "Starter", "5.00"), "1");
    for (const dish of dishes) store.addMerging(dish, "1");
    // Dish 2 grows its row, high up the ticket: not the last row.
    store.addMerging(dishes[1]!, "1");
    const { el, host } = await mount({
      ...sending,
      products: dishes,
      menus: dishMenus,
      store,
    });
    basketCell(el).scrollTop = basketCell(el).scrollHeight;
    expect(rect(entryOf(el, "Dish 2")).bottom, "Dish 2 scrolled away").toBeLessThan(
      rect(basketCell(el)).top,
    );
    searchField(el).focus();
    await keyboardShows(host, shows);
    await settled(el);
    await scrollStill(basketCell(el));
    const row = rect(entryOf(el, "Dish 2"));
    const cell = rect(basketCell(el));
    const bar = rect(inShadow(el, "till-basket")!.shadowRoot!.querySelector("wt-top-bar")!);
    expect(rect(inShadow(el, ".payment-cell")!).bottom, "the foot's bottom").toBeLessThanOrEqual(
      shows,
    );
    expect(row.top, "Dish 2's top, in the ticket and under its bar").toBeGreaterThanOrEqual(
      Math.max(cell.top, bar.bottom) - 0.5,
    );
    const space = parseFloat(getComputedStyle(basketCell(el)).getPropertyValue("--wt-space-2"));
    expect(cell.bottom - row.bottom, "Dish 2's space above the foot").toBeCloseTo(space, 0);
    expect(hitsCentre(entryOf(el, "Dish 2"), 4), "a tap just inside Dish 2's top").toBe(true);
    expect(hitsCentre(entryOf(el, "Dish 2")), "a tap on Dish 2's centre").toBe(true);
  });
});
