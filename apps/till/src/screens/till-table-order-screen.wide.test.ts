/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { transitionsOf } from "@waitron/ui/src/test-helpers.js";
import { noOrderWarning } from "../../test/table-warning.js";
import type { PartyAllergyRead } from "@waitron/module";
import type { WtRowActions } from "@waitron/ui";
import type { TableParty, TableState } from "../api/floor-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import { watchKeyboardInsets, type VisibleArea } from "../state/keyboard-inset.js";
import type { OrderLine } from "../state/working-order.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillModifierPicker } from "../widgets/modifier-picker.js";
import "../widgets/notice-strip.js";
import type { TillNoticeStrip } from "../widgets/notice-strip.js";
import type { TillTenderPay } from "../widgets/tender-pay.js";
import { cleanupWidgets, mountWidget, staffNoticeIn, pressTick } from "../widgets/test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { OPENING_LIMIT_MS } from "./order-columns.js";
import {
  beer,
  browser,
  burger,
  draftRow,
  ham,
  inWideShell,
  menuOf,
  menuSheetBody,
  openDraftLine,
  openRowControls,
  PAGE_PADDING,
  products,
  resized,
  showView,
  tap,
  scrollSettled,
  wideMenuBody,
} from "./till-table-order-screen.test-helpers.js";
import {
  footerBalance,
  footerBill,
  footerParty,
} from "./till-table-order-screen.panel-footer.test-helpers.js";
import {
  storedDish,
  storedExtra,
  storedServed,
} from "./till-table-order-screen.sent-fallback.test-helpers.js";
import { current, row } from "./till-table-order-screen.current-orders.test-helpers.js";
import { bill as setMenuState } from "../../test/set-menu-widgets.js";
import { partyBill } from "./till-table-order-screen.bill-switcher.test-helpers.js";

/** Stops the keyboard a case started with `keyboard`. */
let stopKeyboard: (() => void) | undefined;

beforeEach(() => setLocale("en"));
afterEach(async () => {
  stopKeyboard?.();
  stopKeyboard = undefined;
  cleanupWidgets();
  await page.viewport(414, 896);
});

const kinds = [
  ["a till", false],
  ["the narrow POS presentation", true],
] as const;

const dishesOf = (count: number) =>
  Array.from({ length: count }, (_, n) => ({
    ...beer,
    id: `dish-${n}`,
    menuItemId: `offer-dish-${n}`,
    name: `Dish ${n}`,
  }));
const dishes = dishesOf(12);

/** A draft holding each of `products` once, on its own row. */
function draftOf(products: readonly TillProduct[]): DraftStore {
  const draft = new DraftStore();
  draft.loadFrom(
    draft.id,
    products.map((product) => ({ product, quantity: "1", noMerge: true }) as unknown as OrderLine),
  );
  return draft;
}

const root = (el: TillTableOrderScreen) => el.shadowRoot!;
const pane = (el: TillTableOrderScreen) =>
  root(el).querySelector<HTMLElement>("[data-draft-pane]")!;
const headOf = (el: TillTableOrderScreen) => root(el).querySelector<HTMLElement>(".screen-head")!;
const topBar = (el: TillTableOrderScreen) =>
  root(el).querySelector<HTMLElement>("[data-order-top-bar]")!;
const dock = (el: TillTableOrderScreen) =>
  root(el).querySelector<HTMLElement>("[data-order-dock]")!;
const foot = (el: TillTableOrderScreen, kind: "pay" | "send") =>
  root(el).querySelector<HTMLElement>(`[data-order-foot-bar] [data-foot="${kind}"]`)!;
const token = (el: Element, name: string) =>
  parseFloat(getComputedStyle(el).getPropertyValue(name));

async function drawn(el: TillTableOrderScreen): Promise<void> {
  for (const basket of root(el).querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
  await resized(el);
}

/** Where the order column must end: the window's edges for a till's drill box; for a handheld,
 * the shell's region reached out through the page's padding, as the embedded menu sheet is. */
function columnEnd(handheld: boolean, region: HTMLElement): { right: number; bottom: number } {
  if (!handheld) return { right: window.innerWidth, bottom: window.innerHeight };
  const box = region.getBoundingClientRect();
  return { right: box.right + PAGE_PADDING, bottom: box.bottom + PAGE_PADDING };
}

/** What a tap at the middle of `element` would land on, through every shadow root. */
function hitAt(element: Element): Element | null {
  const box = element.getBoundingClientRect();
  const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
  let hit = document.elementFromPoint(x, y);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === hit) break;
    hit = inner;
  }
  return hit;
}

/** A real mouse wheel of `deltaY` at `point`, in this test frame's coordinates. */
async function wheelAt(point: { x: number; y: number }, deltaY: number): Promise<void> {
  const { x, y } = onPage(point);
  const session = cdp();
  await session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await session.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY });
}

/** `point`, in this test frame's coordinates, as the page holding the frame reads it. */
function onPage(point: { x: number; y: number }): { x: number; y: number } {
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  return { x: frame.left + point.x * scale, y: frame.top + point.y * scale };
}

/** A real finger put down at `point`, moved by `dy`, then lifted. */
async function swipeAt(point: { x: number; y: number }, dy: number): Promise<void> {
  const session = cdp();
  const start = onPage(point);
  const end = onPage({ x: point.x, y: point.y + dy });
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
  await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [end] });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** Whether `inner` is `outer` or inside it, across shadow roots. */
function within(outer: Element, inner: Element | null): boolean {
  for (let node: Node | null = inner; node !== null;) {
    if (node === outer) return true;
    node = node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode;
  }
  return false;
}

async function expectReadyNoticeAboveDock(el: TillTableOrderScreen): Promise<void> {
  const status = root(el).querySelector("till-table-status")!;
  const notice = status.shadowRoot!.querySelector("wt-toast")!;
  await notice.updateComplete;
  expect(notice.open).toBe(true);
  const box = notice.getBoundingClientRect();
  const dockBox = dock(el).getBoundingClientRect();
  expect(Math.abs(dockBox.top - box.bottom - token(el, "--wt-space-2"))).toBeLessThan(1.01);
  expect(box.left).toBeGreaterThanOrEqual(dockBox.left);
  expect(dockBox.right - box.right).toBeCloseTo(token(el, "--wt-space-3"), 0);
}

const party: TableParty = { ...footerParty, guestCount: 2 };
const seated: TableState = {
  id: "t4",
  label: "4",
  zoneId: "z1",
  state: "open-tab",
  condition: "held",
  hasOpenTab: true,
  pendingDeliveries: 0,
  pendingToServe: 0,
  readyToServe: 2,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  signals: [],
  party,
  shortName: "4",
};
/** A party with a bill to pay and a dish to send. */
const paying = () => ({
  products: [beer],
  menus: menuOf([beer]),
  party,
  tables: [seated],
  bills: [footerBill],
  lines: [storedDish, storedExtra, storedServed],
  draftStore: draftOf([beer]),
});

it("aligns the phone allergy summary with the warning strip below the title", async () => {
  await page.viewport(390, 844);
  const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
    ...paying(),
    draftStore: new DraftStore(),
    lines: [],
    orderId: footerBill.workingOrderId,
    tables: [{ ...seated, readyToServe: 0, signals: [noOrderWarning()] }],
    canAnswerWarnings: true,
    allergyView: allergic,
  });
  await showView(el, "order");
  const band = root(el).querySelector("till-table-warning-band")!;
  await band.updateComplete;
  const strip = band.shadowRoot!.querySelector("[data-table-warning-band]")!;
  const box = (el: Element) => el.getBoundingClientRect();
  const bar = box(root(el).querySelector("[data-order-top-bar]")!);
  const allergy = box(root(el).querySelector("[data-allergy-heading] .allergy-summary")!);
  const draft = box(root(el).querySelector("#draft-title")!);
  const start = box(strip.querySelector("span")!).left;
  const end = box(strip).right - parseFloat(getComputedStyle(strip).paddingInlineEnd);
  expect(start).toBeGreaterThan(box(strip).left);
  expect(end).toBeLessThan(box(strip).right);
  expect(allergy.left).toBe(start);
  expect(draft.height).toBeLessThanOrEqual(1);
  expect(bar.left).toBeCloseTo(box(strip).left);
  expect(bar.right).toBeCloseTo(box(strip).right);
  expect(bar.bottom).toBeLessThanOrEqual(box(strip).top);
});

describe.each(kinds)("the table order side by side on %s", (_, handheld) => {
  it.each([
    [1280, 800, 420],
    [800, 1280, 400],
  ])(
    "at %i × %i the order column is %i wide and meets the far edges",
    async (width, height, column) => {
      const { el, region } = await inWideShell(width, height, {
        handheld,
        draftStore: draftOf([beer]),
      });
      const box = pane(el).getBoundingClientRect();
      const end = columnEnd(handheld, region);
      expect(box.width).toBeCloseTo(column, 0);
      expect(box.right).toBeCloseTo(end.right, 0);
      expect(wideMenuBody(el)!.getBoundingClientRect().width).toBeGreaterThanOrEqual(300);
      expect(dock(el).getBoundingClientRect().bottom).toBeCloseTo(end.bottom, 0);
      expect(dock(el).getBoundingClientRect().left).toBeCloseTo(box.left, 0);
    },
  );

  it.each([
    [1280, 800, 420],
    [800, 1280, 400],
  ])(
    "at %i × %i, while the table is loading, the order column is %i wide with the loaded column's divider and meets the far edge",
    async (width, height, column) => {
      const { el, region } = await inWideShell(width, height, { handheld, loading: true });
      const loading = root(el).querySelector<HTMLElement>(".loading-screen .draft-pane")!;
      const box = loading.getBoundingClientRect();
      expect(box.width).toBeCloseTo(column, 0);
      expect(box.right).toBeCloseTo(columnEnd(handheld, region).right, 0);
      expect(getComputedStyle(loading).borderInlineStartWidth).toBe("1px");
      el.loading = false;
      await drawn(el);
      expect(pane(el).getBoundingClientRect().left).toBeCloseTo(box.left, 0);
    },
  );

  it("keeps the table title, bill menu and the menu's search in place with the order scrolled to its last dish", async () => {
    const { el } = await inWideShell(1280, 800, {
      handheld,
      products: dishes,
      menus: menuOf(dishes),
      party,
      tables: [seated],
      bills: [footerBill],
      draftStore: draftOf(dishes),
    });
    await drawn(el);
    const name = root(el).querySelector("[data-order-top-bar] [slot=title]")!;
    const bill = root(el).querySelector("[data-table-menu]")!;
    const search = browser(el).shadowRoot!.querySelector('[data-region="search"]')!;
    const searchTop = search.getBoundingClientRect().top;
    const scroller = pane(el);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    scroller.scrollTop = scroller.scrollHeight;
    await resized(el);
    const column = scroller.getBoundingClientRect();
    for (const item of [name, bill]) {
      const box = item.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(column.top + 1);
      expect(box.left).toBeGreaterThanOrEqual(column.left);
    }
    expect(search.getBoundingClientRect().top).toBe(searchTop);
    const last = draftRow(el, dishes.length - 1)!.getBoundingClientRect();
    expect(last.bottom).toBeLessThanOrEqual(column.bottom + 1);
  });

  it.each([
    [1280, 800],
    [844, 390],
  ])(
    "at %i × %i an opened last row stops a small space above the order's bottom",
    async (width, height) => {
      const long = dishesOf(24);
      const { el } = await inWideShell(width, height, {
        handheld,
        products: long,
        menus: menuOf(long),
        draftStore: draftOf(long),
      });
      await drawn(el);
      expect(pane(el).scrollHeight).toBeGreaterThan(pane(el).clientHeight);
      pane(el).scrollTop = 0;
      // In script, which, unlike a real tap, does not scroll the row into view first.
      draftRow(el, long.length - 1)!.click();
      await drawn(el);
      await scrollSettled(pane(el));
      expect(pane(el).scrollTop).toBeGreaterThan(0);
      const opened = [...root(el).querySelectorAll<TillBasket>("till-basket")]
        .map((basket) => basket.shadowRoot!.querySelector('[part~="opened-entry"]'))
        .find((entry) => entry !== null)!
        .getBoundingClientRect();
      const bottom = pane(el).getBoundingClientRect().bottom;
      expect(bottom - opened.bottom).toBeCloseTo(token(el, "--wt-space-2"), 0);
    },
  );

  it("draws no title, shows the band and still flashes what is ready", async () => {
    const { el } = await inWideShell(1280, 800, { handheld, ...paying() });
    expect(root(el).querySelector(".title")?.checkVisibility() ?? false).toBe(false);
    const band = root(el).querySelector("till-table-warning-band")!;
    await band.updateComplete;
    expect(band.shadowRoot!.querySelector("[data-table-warning-band]")?.checkVisibility()).toBe(
      true,
    );
    await expectReadyNoticeAboveDock(el);
  });

  it.each([
    [1280, 800],
    [390, 844],
  ])("at %i × %i the foot's buttons are 52 px tall", async (width, height) => {
    const { el } = await inWideShell(width, height, { handheld, ...paying() });
    for (const kind of ["pay", "send"] as const) {
      const button = foot(el, kind).shadowRoot!.querySelector("button")!;
      expect(button.getBoundingClientRect().height, kind).toBeCloseTo(52, 0);
    }
  });

  it.each([
    [1280, 800],
    [800, 1280],
  ])(
    "at %i × %i a dish added below the order's bottom scrolls the order to show it a small space above that bottom",
    async (width, height) => {
      const long = dishesOf(30);
      const { el } = await inWideShell(width, height, {
        handheld,
        products: long,
        menus: menuOf(long),
        draftStore: draftOf(long.slice(0, -1)),
      });
      await drawn(el);
      expect(pane(el).scrollHeight).toBeGreaterThan(pane(el).clientHeight);
      pane(el).scrollTop = 0;
      await scrollSettled(pane(el));
      await tap(el, long.at(-1)!.name);
      await drawn(el);
      await scrollSettled(pane(el));
      expect(pane(el).scrollTop).toBeGreaterThan(0);
      const added = [...root(el).querySelectorAll<TillBasket>("till-basket")]
        .flatMap((basket) => [...basket.shadowRoot!.querySelectorAll('[part~="entry"]')])
        .find((entry) => entry.textContent!.includes(long.at(-1)!.name))!
        .getBoundingClientRect();
      expect(added.height).toBeGreaterThan(0);
      const bottom = pane(el).getBoundingClientRect().bottom;
      expect(bottom - added.bottom).toBeCloseTo(token(el, "--wt-space-2"), 0);
    },
  );

  // Replaced in one step, the shell still marks its edges when the new screen connects, so the
  // screen reaches the window's sides and its outer width is the window's, not the width it draws.
  it.each([
    [760, false],
    [844, true],
  ])(
    "at a %i px window reads wide as %s the moment it joins a shell already marking its edges",
    async (width, wide) => {
      const { el, shell } = await inWideShell(width, 800, {
        handheld,
        draftStore: draftOf([beer]),
      });
      expect(shell.getAttribute("data-order-edge")).toBe(handheld ? "body" : "drill");
      const fresh = document.createElement("till-table-order-screen") as TillTableOrderScreen;
      Object.assign(fresh, {
        products,
        menus: menuOf(products),
        lines: [],
        orderId: "wo-4",
        draftStore: draftOf([beer]),
        ...(handheld ? { embedded: true } : { slot: "drill" }),
      });
      el.replaceWith(fresh);
      expect(fresh.getBoundingClientRect().width).toBeCloseTo(width, 0);
      expect(fresh.wide).toBe(wide);
    },
  );

  it.each([
    [1280, 800],
    [800, 1280],
    [844, 390],
  ])("at %i × %i a tap at the middle of Pay or Send lands on it", async (width, height) => {
    const { el } = await inWideShell(width, height, { handheld, ...paying() });
    for (const kind of ["pay", "send"] as const)
      expect(within(foot(el, kind), hitAt(foot(el, kind))), kind).toBe(true);
  });

  it("keeps the same menu and its open section when the window changes layout", async () => {
    const sectioned = menuOf(dishes, (product) => (product.id === "dish-0" ? undefined : "Tapas"));
    const { el } = await inWideShell(1280, 800, {
      handheld,
      products: dishes,
      menus: sectioned,
      draftStore: draftOf([beer]),
    });
    const menu = browser(el);
    menu.shadowRoot!.querySelector<HTMLElement>('wt-button[data-kind="section"]')!.click();
    await menu.updateComplete;
    const path = () => (menu as unknown as { path: readonly unknown[] }).path;
    const opened = [...path()];
    expect(opened).toHaveLength(1);
    for (const width of [760, 800]) {
      await page.viewport(width, 800);
      await resized(el);
      await resized(el);
      expect(browser(el)).toBe(menu);
      expect(path()).toEqual(opened);
      expect(menu.shadowRoot!.querySelector('[data-region="section"]')).not.toBeNull();
    }
  });

  it("keeps the menu's place in its open section when the window changes layout, both ways", async () => {
    const many = dishesOf(160);
    const { el } = await inWideShell(800, 600, {
      handheld,
      products: many,
      menus: menuOf(many, (product) => (product.id === "dish-0" ? undefined : "Tapas")),
      draftStore: draftOf([beer]),
    });
    const menu = browser(el);
    menu.shadowRoot!.querySelector<HTMLElement>('wt-button[data-kind="section"]')!.click();
    await menu.updateComplete;
    await resized(el);
    const scroller = () => menuSheetBody(el) ?? wideMenuBody(el)!;
    const areaTop = () => scroller().getBoundingClientRect().top + scroller().clientTop;
    const first = () =>
      [...menu.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].find(
        (tile) => tile.querySelector(".name")?.textContent === "Dish 1",
      )!;
    const firstShown = () =>
      [...menu.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].find(
        (tile) => tile.getBoundingClientRect().top >= areaTop() - 2,
      )!;
    for (const [from, to, below] of [
      [800, 760, 40],
      [760, 800, 0],
    ] as const) {
      expect(scroller()).toBe(from === 800 ? wideMenuBody(el) : menuSheetBody(el));
      scroller().scrollTop += first().getBoundingClientRect().top - areaTop() - below;
      expect(scroller().scrollTop).toBeGreaterThan(0);
      await page.viewport(to, 600);
      await resized(el);
      await resized(el);
      expect(browser(el)).toBe(menu);
      expect(scroller()).toBe(to === 800 ? wideMenuBody(el) : menuSheetBody(el));
      expect(firstShown().querySelector(".name")!.textContent).toBe("Dish 1");
      expect(Math.abs(first().getBoundingClientRect().top - areaTop() - below)).toBeLessThanOrEqual(
        2,
      );
    }
  });

  it("gives the order column's left as the panels' inset, and Guests opens over the column only", async () => {
    const { el } = await inWideShell(1280, 800, { handheld, ...paying() });
    const column = pane(el).getBoundingClientRect();
    expect(el.orderPaneInset).toBeCloseTo(column.left, 0);
    root(el)
      .querySelector("[data-move-split]")!
      .shadowRoot!.querySelector<HTMLElement>("button")!
      .click();
    await el.updateComplete;
    root(el).querySelector<HTMLElement>('[data-action="guests"]')!.click();
    await el.updateComplete;
    const dialog = root(el).querySelector("till-party-guests-dialog")!;
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const panel = dialog.shadowRoot!.querySelector("wt-dialog")!;
    await expect
      .poll(() => panel.shadowRoot!.querySelector("dialog")?.getBoundingClientRect().left)
      .toBeCloseTo(column.left, 0);
    const box = panel.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
    expect(box.right).toBeCloseTo(column.right, 0);
  });
});

const shortKinds = [
  ["a till", { handheld: false }],
  ["the narrow POS presentation", { handheld: true }],
] as const;

const allergic: PartyAllergyRead = {
  partyId: party.id,
  snapshot: {
    answer: "allergies",
    revision: 4,
    changedAt: null,
    changedBy: null,
    guests: [{ id: "guest", position: 0, who: "Blue shirt", allergens: { milk: {} }, note: null }],
    ticks: [],
  },
  dishes: [],
};

/** An order with an allergy answered, sent dishes and `count` dishes in the New order. */
function shortOrder(count: number) {
  const long = dishesOf(count);
  return {
    products: long,
    menus: menuOf(long),
    party,
    tables: [seated],
    bills: [footerBill],
    lines: [storedDish, storedExtra, storedServed],
    allergyView: allergic,
    draftStore: draftOf(long),
  };
}

describe.each(shortKinds)("in a window under 500 px tall, on %s", (_, kind) => {
  it("at 844 × 390 keeps Pay and Send whole inside the window, each taking a tap at its middle", async () => {
    const { el } = await inWideShell(844, 390, { ...kind, ...shortOrder(1) });
    await drawn(el);
    expect(el.wide).toBe(true);
    expect(root(el).querySelector("[data-allergy-heading]")).not.toBeNull();
    await expectReadyNoticeAboveDock(el);
    for (const which of ["pay", "send"] as const) {
      expect(foot(el, which).getBoundingClientRect().bottom, which).toBeLessThanOrEqual(
        window.innerHeight + 0.5,
      );
      expect(within(foot(el, which), hitAt(foot(el, which))), which).toBe(true);
    }
  });

  it("at 844 × 390 keeps the table name and menu search in reach while the order scrolls to its last part whole above the dock", async () => {
    const { el } = await inWideShell(844, 390, {
      ...kind,
      ...shortOrder(6),
      bills: [{ ...footerBill, hasPayments: true, outstanding: "8.00" }],
      billBalance: footerBalance,
    });
    await drawn(el);
    const name = root(el).querySelector("[data-order-top-bar] [slot=title]")!;
    const search = browser(el).shadowRoot!.querySelector('[data-region="search"]')!;
    const searchTop = search.getBoundingClientRect().top;
    const scroller = pane(el);
    // The order does not open at its top; this case starts there.
    scroller.scrollTop = 0;
    await scrollSettled(scroller);
    const nameTop = name.getBoundingClientRect().top;
    expect(nameTop).toBeGreaterThanOrEqual(0);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    const rowTop = draftRow(el, 0)!.getBoundingClientRect().top;
    scroller.scrollTop = 40;
    await scrollSettled(scroller);
    await resized(el);
    expect(rowTop - draftRow(el, 0)!.getBoundingClientRect().top).toBeCloseTo(40, 0);
    expect(name.getBoundingClientRect().top).toBeCloseTo(nameTop, 0);
    scroller.scrollTop = scroller.scrollHeight;
    await scrollSettled(scroller);
    await resized(el);
    const column = scroller.getBoundingClientRect();
    expect(name.getBoundingClientRect().top).toBeCloseTo(nameTop, 0);
    expect(search.getBoundingClientRect().top).toBe(searchTop);
    const last = [...scroller.children]
      .filter((child) => child.getBoundingClientRect().height > 0)
      .at(-1)!
      .getBoundingClientRect();
    expect(last.top).toBeGreaterThanOrEqual(column.top - 0.5);
    expect(dock(el).getBoundingClientRect().top - last.bottom).toBeCloseTo(
      token(el, "--wt-space-2"),
      0,
    );
    expect(dock(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
  });

  it("at 844 × 390 a real wheel over the order details scrolls them with the rows and keeps the table name in reach", async () => {
    const { el } = await inWideShell(844, 390, { ...kind, ...shortOrder(6) });
    await drawn(el);
    const scroller = pane(el);
    scroller.scrollTop = 0;
    await scrollSettled(scroller);
    const name = root(el).querySelector("[data-order-top-bar] [slot=title]")!;
    const nameTop = name.getBoundingClientRect().top;
    const rowTop = draftRow(el, 0)!.getBoundingClientRect().top;
    const head = root(el).querySelector(".screen-head")!.getBoundingClientRect();
    expect(head.height).toBeGreaterThan(0);
    await wheelAt({ x: head.left + head.width / 2, y: head.top + head.height / 2 }, 60);
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
    await scrollSettled(scroller);
    const moved = scroller.scrollTop;
    expect(rowTop - draftRow(el, 0)!.getBoundingClientRect().top).toBeCloseTo(moved, 0);
    expect(
      head.top - root(el).querySelector(".screen-head")!.getBoundingClientRect().top,
    ).toBeCloseTo(moved, 0);
    expect(name.getBoundingClientRect().top).toBeCloseTo(nameTop, 0);
  });

  it("at 844 × 390 draws a long allergy note whole, and a real wheel over its words scrolls the order", async () => {
    const { el } = await inWideShell(844, 390, {
      ...kind,
      ...shortOrder(6),
      allergyView: { ...allergic, snapshot: { ...allergic.snapshot, guests: noted(1, 2000) } },
    });
    await drawn(el);
    const scroller = pane(el);
    scroller.scrollTop = 0;
    await scrollSettled(scroller);
    const summary = root(el).querySelector<HTMLElement>("[data-allergy-heading] .allergy-summary")!;
    expect(scroller.contains(summary)).toBe(true);
    expect(summary.scrollHeight).toBeLessThanOrEqual(summary.clientHeight);
    expect(summary.hasAttribute("tabindex")).toBe(false);
    const words = summary.getBoundingClientRect();
    const top = Math.max(words.top, scroller.getBoundingClientRect().top);
    await wheelAt({ x: words.left + words.width / 2, y: top + 20 }, 60);
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
  });

  it("keeps focus on the bill menu when the window's height crosses 500 px, both ways", async () => {
    const { el } = await inWideShell(844, 600, { ...kind, ...shortOrder(2) });
    await drawn(el);
    const name = root(el).querySelector<HTMLElement>("[data-table-menu]")!;
    name.focus();
    expect(name.matches(":focus")).toBe(true);
    for (const height of [390, 600]) {
      await page.viewport(844, height);
      await resized(el);
      await el.updateComplete;
      expect(within(pane(el), name), `${height}`).toBe(false);
      expect(root(el).querySelector("[data-table-menu]"), `${height}`).toBe(name);
      expect(name.matches(":focus"), `${height}`).toBe(true);
    }
  });

  it("at 844 × 500 keeps the table's name in view with the order scrolled to its last dish", async () => {
    const { el } = await inWideShell(844, 500, { ...kind, ...shortOrder(12) });
    await drawn(el);
    const name = root(el).querySelector("[data-order-top-bar] [slot=title]")!;
    const scroller = pane(el);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    scroller.scrollTop = scroller.scrollHeight;
    await scrollSettled(scroller);
    await resized(el);
    expect(scroller.scrollTop).toBeGreaterThan(0);
    const box = name.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().top + 1);
  });

  it("at 844 × 390 a dish added from the menu is shown in the order without moving the menu", async () => {
    const many = dishesOf(40);
    const { el } = await inWideShell(844, 390, {
      ...kind,
      ...shortOrder(4),
      products: many,
      menus: menuOf(many),
      draftStore: draftOf(many.slice(0, 4)),
    });
    await drawn(el);
    const menu = wideMenuBody(el)!;
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight);
    menu.scrollTop = menu.scrollHeight;
    await scrollSettled(menu);
    const place = menu.scrollTop;
    expect(place).toBeGreaterThan(0);
    pane(el).scrollTop = 0;
    await scrollSettled(pane(el));
    await tap(el, many.at(-1)!.name);
    await drawn(el);
    await scrollSettled(pane(el));
    expect(wideMenuBody(el)).toBe(menu);
    expect(menu.scrollTop).toBe(place);
    const added = [...root(el).querySelectorAll<TillBasket>("till-basket")]
      .flatMap((basket) => [...basket.shadowRoot!.querySelectorAll('[part~="entry"]')])
      .find((entry) => entry.textContent!.includes(many.at(-1)!.name))!
      .getBoundingClientRect();
    expect(added.height).toBeGreaterThan(0);
    expect(added.top).toBeGreaterThanOrEqual(pane(el).getBoundingClientRect().top - 0.5);
    expect(dock(el).getBoundingClientRect().top - added.bottom).toBeCloseTo(
      token(el, "--wt-space-2"),
      0,
    );
  });

  /** The picture harness's long order at 844 × 390: `sentCount` dishes sent (the harness's ten by
   * default) and twelve new, with 40 dishes on the menu. */
  async function longOrder(over: (typeof shortKinds)[number][1], sentCount = 10) {
    const many = dishesOf(40);
    const sent = Array.from({ length: sentCount }, (_, n) => ({
      ...storedServed,
      id: `sent-${n}`,
      lineNo: n + 1,
      name: `Sent dish ${n}`,
      servedAt: null,
      state: "queued" as const,
    }));
    const { el } = await inWideShell(844, 390, {
      ...over,
      ...shortOrder(12),
      lines: sent,
      products: many,
      menus: menuOf(many),
      draftStore: draftOf(many.slice(0, 12)),
    });
    await drawn(el);
    return { el, many };
  }

  it("at 844 × 390, on a long order, a row opened as the last showing has its foot a small space above the dock", async () => {
    const { el } = await longOrder(kind);
    const scroller = pane(el);
    const last = 11;
    for (let pass = 0; pass < 2; pass++) {
      scroller.scrollTop +=
        draftRow(el, last)!.getBoundingClientRect().bottom -
        dock(el).getBoundingClientRect().top +
        1;
      await scrollSettled(scroller);
    }
    expect(draftRow(el, last)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      dock(el).getBoundingClientRect().top,
    );
    const before = scroller.scrollTop;
    await openRowControls(el, last);
    await drawn(el);
    await scrollSettled(scroller);
    expect(scroller.scrollTop).toBeGreaterThan(before);
    const box = draftRow(el, last)!.closest(".entry")!.getBoundingClientRect();
    expect(dock(el).getBoundingClientRect().top - box.bottom).toBeCloseTo(
      token(el, "--wt-space-2"),
      0,
    );
  });

  it.each([
    ["", false],
    [", even when the order above it grows while it scrolls there", true],
  ])(
    "at 844 × 390, on a long order shown from its top, a dish added from the menu is shown whole above the dock without moving the menu%s",
    async (_, grows) => {
      const { el, many } = await longOrder(kind, 12);
      const menu = wideMenuBody(el)!;
      const fresh = many[20]!.name;
      const tile = [
        ...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile"),
      ].find((each) => each.querySelector(".name")?.textContent === fresh)!;
      menu.scrollTop += tile.getBoundingClientRect().top - menu.getBoundingClientRect().top - 70;
      await scrollSettled(menu);
      const place = menu.scrollTop;
      expect(place).toBeGreaterThan(0);
      const scroller = pane(el);
      scroller.scrollTop = 0;
      await scrollSettled(scroller);
      expect(scroller.scrollHeight - scroller.clientHeight).toBeGreaterThan(1000);
      await tap(el, fresh);
      if (grows) {
        await expect.poll(() => scroller.scrollTop, { interval: 1 }).toBeGreaterThan(300);
        root(el).querySelector<HTMLElement>("till-sent-orders")!.style.marginBlockStart = "70px";
      }
      await drawn(el);
      await scrollSettled(scroller);
      expect(menu.scrollTop).toBe(place);
      const added = [...root(el).querySelectorAll<TillBasket>("till-basket")]
        .flatMap((basket) => [...basket.shadowRoot!.querySelectorAll('[part~="entry"]')])
        .find((entry) => entry.textContent!.includes(fresh))!
        .getBoundingClientRect();
      expect(added.height).toBeGreaterThan(0);
      expect(added.top).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top - 0.5);
      expect(dock(el).getBoundingClientRect().top - added.bottom).toBeCloseTo(
        token(el, "--wt-space-2"),
        0,
      );
    },
  );
});

const answeredNone: PartyAllergyRead = {
  ...allergic,
  snapshot: { ...allergic.snapshot, answer: "none", guests: [] },
};
/** `count` guests, each with milk and nuts and a note of `length` characters, the server's limit
 * being 2,000. */
const noted = (count: number, length: number) =>
  Array.from({ length: count }, (_, n) => ({
    id: `guest-${n}`,
    position: n,
    who: `Guest ${n + 1}`,
    allergens: { milk: {}, nuts: {} },
    note: `Guest ${n + 1}: ${"reacts badly even to traces, keep apart; ".repeat(60)}`.slice(
      0,
      length,
    ),
  }));
const longAllergies = [
  ["one guest's 2,000-character note", noted(1, 2000)],
  ["six guests' 300-character notes", noted(6, 300)],
] as const;
/** A table with nothing to bring: its status pin reads "Nothing needed" / "Nada pendiente". */
const quiet: TableState = { ...seated, readyToServe: 0 };

describe.each(kinds)("the side-by-side order’s title on %s", (_, handheld) => {
  const box = (node: Element) => node.getBoundingClientRect();

  it.each(["en", "es"] as const)(
    "at 1280 × 800 in %s the home icon, bill picker and ⋮ share one line",
    async (locale) => {
      setLocale(locale);
      const { el } = await inWideShell(1280, 800, {
        handheld,
        ...paying(),
        tables: [quiet],
        bills: [footerBill, { ...footerBill, workingOrderId: "wo-5", billNumber: 2 }],
      });
      await drawn(el);
      await document.fonts.ready;
      const bar = box(root(el).querySelector("[data-order-top-bar]")!);
      const topBar = root(el).querySelector("[data-order-top-bar]")!;
      const order = box(pane(el));
      expect(root(el).querySelectorAll("[data-party-menu]")).toHaveLength(1);
      expect(bar.left).toBeCloseTo(order.left, 0);
      expect(bar.right).toBeCloseTo(order.right, 0);
      expect(bar.bottom).toBeCloseTo(order.top, 0);
      const picker = topBar.querySelector("[data-bill-switcher]")!;
      const chip = box(picker.shadowRoot!.querySelector('[part="trigger"]')!);
      const menu = box(topBar.querySelector("[data-table-menu]")!);
      const home = box(topBar.shadowRoot!.querySelector('[part="back"] wt-button')!);
      expect(home.left).toBeGreaterThanOrEqual(bar.left);
      expect(home.right).toBeLessThanOrEqual(chip.left);
      expect(chip.right).toBeLessThanOrEqual(menu.left);
      expect(menu.right).toBeLessThanOrEqual(bar.right);
      expect(home.top + home.height / 2).toBeCloseTo(chip.top + chip.height / 2, 0);
      expect(menu.top + menu.height / 2).toBeCloseTo(chip.top + chip.height / 2, 0);
    },
  );

  it("at 1280 × 800 keeps Back, the name and the bill controls in place while the dishes scroll", async () => {
    const long = dishesOf(24);
    const { el } = await inWideShell(1280, 800, {
      handheld,
      ...paying(),
      products: long,
      menus: menuOf(long),
      draftStore: draftOf(long),
      allergyView: answeredNone,
    });
    await drawn(el);
    const back = root(el)
      .querySelector("wt-top-bar[data-order-top-bar]")!
      .shadowRoot!.querySelector("wt-button")!;
    const staying = [
      back,
      root(el).querySelector("[data-order-top-bar] [slot=title]")!,
      root(el).querySelector("[data-table-menu]")!,
    ];
    expect(root(el).querySelector("[data-allergy-heading]")).toBeNull();
    const moving = draftRow(el, 0)!;
    const scroller = pane(el);
    // The order does not open at its top; this case starts there.
    scroller.scrollTop = 0;
    await scrollSettled(scroller);
    const before = staying.map((node) => box(node).top);
    const rowTop = box(moving).top;
    expect(scroller.scrollHeight - scroller.clientHeight).toBeGreaterThan(200);
    scroller.scrollTop = 100;
    await scrollSettled(scroller);
    const after = staying.map((node) => box(node).top);
    staying.forEach((_, n) => expect(after[n], `staying ${n}`).toBeCloseTo(before[n]!, 0));
    expect(rowTop - box(moving).top).toBeCloseTo(100, 0);
  });

  /** The top of the order pane, scrolled to its top, and the top of the first thing drawn in it. */
  async function contentTop(el: TillTableOrderScreen): Promise<{ pane: number; content: number }> {
    const scroller = pane(el);
    scroller.scrollTop = 0;
    await scrollSettled(scroller);
    const tops = [...scroller.querySelectorAll("*")]
      .filter((node) => box(node).height > 0)
      .map((node) => box(node).top);
    return { pane: box(scroller).top, content: Math.min(...tops) };
  }

  it.runIf(handheld).each([390, 1180])(
    "starts the dining lead immediately below the title at %i px when the table is quiet",
    async (width) => {
      const { el } = await inWideShell(width, 844, {
        handheld,
        ...paying(),
        tables: [quiet],
        dining: "eat_in",
        diningChoice: "open",
      });
      await showView(el, "order", { ifShown: true });
      await drawn(el);
      const dining = root(el).querySelector<HTMLElement>(".order-lead")!;
      expect(dining.getBoundingClientRect().top).toBeCloseTo(box(topBar(el)).bottom, 0);
    },
  );

  it.runIf(handheld)(
    "at 1280 × 800 an order lead with no dining choice leaves no space at the top of the rows",
    async () => {
      const { el } = await inWideShell(1280, 800, { handheld, ...paying(), tables: [quiet] });
      await drawn(el);
      expect(root(el).querySelector(".order-lead")).toBeNull();
      expect(headOf(el).getBoundingClientRect().height).toBe(0);
      const { pane: top, content } = await contentTop(el);
      expect(content).toBeCloseTo(top, 0);
    },
  );

  it("at 1280 × 800 pins a kitchen printing problem in the head under the bill line, across the column, staying put as the order scrolls", async () => {
    const long = dishesOf(24);
    const { el } = await inWideShell(1280, 800, {
      handheld,
      ...paying(),
      products: long,
      menus: menuOf(long),
      draftStore: draftOf(long),
      allergyView: allergic,
      printProblems: [
        {
          workingOrderId: "wo-4",
          stationId: "st-1",
          stationName: "Cocina",
          printerIds: ["p-kitchen"],
          lineIds: [],
          since: "2026-09-27T10:00:00Z",
        },
      ],
    });
    await drawn(el);
    const bands = root(el).querySelectorAll("[data-print-problem]");
    expect(bands).toHaveLength(1);
    const band = bands[0]!;
    const head = headOf(el);
    expect(head.contains(band)).toBe(true);
    expect(box(band).top).toBeGreaterThanOrEqual(
      box(root(el).querySelector("[data-order-top-bar]")!).bottom - 0.5,
    );
    expect(box(band).left).toBeCloseTo(box(head).left + head.clientLeft, 0);
    expect(box(band).right).toBeCloseTo(box(head).right, 0);
    const top = box(band).top;
    const scroller = pane(el);
    scroller.scrollTop = 0;
    await scrollSettled(scroller);
    expect(box(band).top).toBeCloseTo(top, 0);
    scroller.scrollTop = 300;
    await scrollSettled(scroller);
    expect(scroller.scrollTop).toBe(300);
    expect(box(band).top).toBeCloseTo(top, 0);
    expect(box(band).bottom).toBeLessThanOrEqual(box(scroller).top + 0.5);
  });

  it("at 1280 × 800 draws a line across the column under the head, in the border colour", async () => {
    const { el } = await inWideShell(1280, 800, { handheld, ...paying() });
    await drawn(el);
    el.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
    const head = headOf(el);
    const style = getComputedStyle(head);
    expect(style.borderBottomStyle).toBe("solid");
    expect(style.borderBottomWidth).toBe("1px");
    expect(style.borderBottomColor).toBe("rgb(1, 2, 3)");
    expect(box(head).width).toBeCloseTo(box(pane(el)).width, 0);
    expect(box(head).bottom).toBeCloseTo(box(pane(el)).top, 0);
  });

  it("at 1280 × 800 keeps a recorded allergy line put under the bill line as the order scrolls", async () => {
    const long = dishesOf(24);
    const { el } = await inWideShell(1280, 800, {
      handheld,
      ...paying(),
      products: long,
      menus: menuOf(long),
      draftStore: draftOf(long),
      allergyView: allergic,
    });
    await drawn(el);
    const line = root(el).querySelector("[data-allergy-heading]")!;
    const bill = box(root(el).querySelector("[data-order-top-bar]")!);
    const top = box(line).top;
    expect(top).toBeGreaterThanOrEqual(bill.bottom - 0.5);
    const scroller = pane(el);
    scroller.scrollTop = 100;
    await scrollSettled(scroller);
    expect(box(line).top).toBeCloseTo(top, 0);
    expect(box(line).bottom).toBeLessThanOrEqual(box(scroller).top + 0.5);
  });

  it.each(
    [844, 1280].flatMap((width) =>
      longAllergies.map(
        ([what, guests]) => [width, width === 844 ? 500 : 800, what, guests] as const,
      ),
    ),
  )(
    "at %i × %i, with %s, keeps the allergy warning and its Change in view, its last words a scroll away, a row's room in the order, and Pay and Send whole, each taking a tap at its middle",
    async (width, height, _, guests) => {
      const { el } = await inWideShell(width, height, {
        handheld,
        ...paying(),
        allergyView: { ...allergic, snapshot: { ...allergic.snapshot, guests } },
      });
      await drawn(el);
      expect(el.wide).toBe(true);
      const head = headOf(el);
      const line = root(el).querySelector<HTMLElement>("[data-allergy-heading]")!;
      expect(head.contains(line)).toBe(true);
      const summary = line.querySelector<HTMLElement>(".allergy-summary")!;
      expect(summary.textContent).toContain(guests.at(-1)!.note!);
      expect(box(summary).top).toBeGreaterThanOrEqual(box(head).top);
      expect(box(line).bottom).toBeLessThanOrEqual(box(pane(el)).top + 0.5);
      const change = line.querySelector<HTMLElement>("[data-allergy-change]")!;
      expect(within(change, hitAt(change)), "Change").toBe(true);
      expect(pane(el).clientHeight).toBeGreaterThanOrEqual(box(draftRow(el, 0)!).height);
      for (const which of ["pay", "send"] as const) {
        expect(box(foot(el, which)).bottom, which).toBeLessThanOrEqual(window.innerHeight + 0.5);
        expect(within(foot(el, which), hitAt(foot(el, which))), which).toBe(true);
      }
      summary.scrollTop = summary.scrollHeight;
      await scrollSettled(summary);
      const words = [...summary.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "")
        .at(-1)!;
      const end = document.createRange();
      end.setStart(words, words.textContent!.length - 1);
      end.setEnd(words, words.textContent!.length);
      expect(end.getBoundingClientRect().bottom).toBeLessThanOrEqual(box(summary).bottom + 0.5);
      expect(end.getBoundingClientRect().top).toBeGreaterThanOrEqual(box(summary).top - 0.5);
      // WebKit does not make a scrolling box a tab stop by itself; Chromium does, so the attribute.
      expect(summary.getAttribute("tabindex")).toBe("0");
      el.allergyView = allergic;
      await drawn(el);
      expect(summary.scrollHeight).toBeLessThanOrEqual(summary.clientHeight);
      expect(summary.hasAttribute("tabindex")).toBe(false);
    },
  );
});

/** `count` dishes already sent to the kitchen and still to come. */
const sentDishes = (count: number) =>
  Array.from({ length: count }, (_, n) => ({
    ...storedServed,
    id: `sent-${n}`,
    lineNo: n + 1,
    name: `Sent dish ${n}`,
    servedAt: null,
    state: "queued" as const,
  }));

/* Side by side the selection foot comes in only once a new row is ticked; the order opens on the New
   order's heading when its rows fit, otherwise on the dish added last. */
describe.each(kinds)("the side-by-side order's selection foot and opening on %s", (_, handheld) => {
  const bar = (el: TillTableOrderScreen) =>
    root(el).querySelector<HTMLElement>("[data-selection-foot]");
  const footBar = (el: TillTableOrderScreen) =>
    root(el).querySelector<HTMLElement>("[data-order-foot-bar]")!;
  const tick = async (el: TillTableOrderScreen, index: number) => {
    root(el).querySelector<HTMLElement>(`[data-draft-select="${index}"]`)!.click();
    await drawn(el);
  };
  /** The ticked row ends a small space (8 px) above the selection foot, or, where the selecting
   * header's extra room leaves the pane too little to scroll for that ("end"), lower than that
   * with the pane scrolled to its end, so it sits as low as it can. */
  const expectRestsAboveFoot = (
    el: TillTableOrderScreen,
    shown: HTMLElement,
    row: DOMRect,
    rests: "end" | "space",
  ) => {
    const scroller = pane(el);
    const gap = shown.getBoundingClientRect().top - row.bottom;
    const space = token(el, "--wt-space-2");
    const fromEnd = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
    if (rests === "space") {
      expect(Math.abs(gap - space)).toBeLessThanOrEqual(0.5);
      expect(fromEnd).toBeGreaterThan(0.5);
    } else {
      expect(Math.abs(fromEnd)).toBeLessThanOrEqual(0.5);
      expect(gap).toBeGreaterThan(space + 0.5);
    }
  };
  const newest = (el: TillTableOrderScreen) => {
    const baskets = root(el).querySelectorAll<TillBasket>("[data-draft-pane] till-basket");
    return [...baskets.item(baskets.length - 1).shadowRoot!.querySelectorAll('[part~="entry"]')]
      .at(-1)!
      .getBoundingClientRect();
  };
  const order = (sent: number, fresh: number) => {
    const long = dishesOf(fresh);
    return {
      handheld,
      products: long,
      menus: menuOf(long),
      party,
      tables: [seated],
      bills: [footerBill],
      lines: sentDishes(sent),
      draftStore: draftOf(long),
    };
  };

  it.each([
    [1280, 800],
    [844, 390],
  ])(
    "at %i × %i, with new rows and none ticked, draws no selection foot and the order reaches down to Pay and Send",
    async (width, height) => {
      const { el } = await inWideShell(width, height, order(3, 3));
      await drawn(el);
      expect(el.wide).toBe(true);
      expect(bar(el)).toBeNull();
      expect(pane(el).getBoundingClientRect().bottom).toBeCloseTo(
        footBar(el).getBoundingClientRect().top,
        0,
      );
    },
  );

  it.each([
    [1280, 800],
    [844, 390],
  ])(
    "at %i × %i ticking a new row brings the bar in on one line, and unticking it takes it away",
    async (width, height) => {
      const { el } = await inWideShell(width, height, order(3, 3));
      await drawn(el);
      await tick(el, 1);
      const shown = bar(el)!;
      expect(shown.checkVisibility()).toBe(true);
      const tops = [
        "[data-draft-move]",
        "[data-draft-remove]",
        '[data-draft-action="fire-selected"]',
      ].map((selector) => shown.querySelector(selector)!.getBoundingClientRect().top);
      for (const top of tops) expect(top).toBeCloseTo(tops[0]!, 0);
      expect(pane(el).getBoundingClientRect().bottom).toBeCloseTo(
        shown.getBoundingClientRect().top,
        0,
      );
      await tick(el, 1);
      expect(bar(el)).toBeNull();
      expect(pane(el).getBoundingClientRect().bottom).toBeCloseTo(
        footBar(el).getBoundingClientRect().top,
        0,
      );
    },
  );

  it("keeps focus on the order when the ticked rows leave while a selection foot button has it", async () => {
    const draft = draftOf(dishesOf(3));
    const { el } = await inWideShell(1280, 800, { ...order(3, 3), draftStore: draft });
    await drawn(el);
    await tick(el, 2);
    bar(el)!.querySelector<HTMLElement>('[data-draft-action="fire-selected"]')!.focus();
    expect(root(el).activeElement?.closest("[data-selection-foot]")).not.toBeNull();
    draft.removeLine(2);
    await drawn(el);
    expect(bar(el)).toBeNull();
    expect(root(el).activeElement?.id).toBe("draft-title");
  });

  it.each([
    [false, 1280, 800],
    [true, 1280, 800],
    [false, 844, 390],
    [true, 844, 390],
  ])(
    "with a row ticked: %s, at %i × %i a dish added below the order's bottom ends a small space above the dock",
    async (ticked, width, height) => {
      const long = dishesOf(24);
      const { el } = await inWideShell(width, height, {
        handheld,
        products: long,
        menus: menuOf(long),
        draftStore: draftOf(long.slice(0, -1)),
      });
      await drawn(el);
      if (ticked) await tick(el, 0);
      pane(el).scrollTop = 0;
      await scrollSettled(pane(el));
      await tap(el, long.at(-1)!.name);
      await drawn(el);
      await scrollSettled(pane(el));
      expect(bar(el) !== null).toBe(ticked);
      const added = [...root(el).querySelectorAll<TillBasket>("till-basket")]
        .flatMap((basket) => [...basket.shadowRoot!.querySelectorAll('[part~="entry"]')])
        .find((entry) => entry.textContent!.includes(long.at(-1)!.name))!
        .getBoundingClientRect();
      expect(added.height).toBeGreaterThan(0);
      expect(dock(el).getBoundingClientRect().top - added.bottom).toBeCloseTo(
        token(el, "--wt-space-2"),
        0,
      );
    },
  );

  it.each([
    [false, 1280, 800],
    [true, 1280, 800],
    [false, 844, 390],
    [true, 844, 390],
  ])(
    "with a row ticked: %s, at %i × %i a tapped last row opens and ends a small space above the dock, or, while selecting, is ticked and opens nothing",
    async (ticked, width, height) => {
      const long = dishesOf(24);
      const { el } = await inWideShell(width, height, {
        handheld,
        products: long,
        menus: menuOf(long),
        draftStore: draftOf(long),
      });
      await drawn(el);
      if (ticked) await tick(el, 0);
      expect(bar(el) !== null).toBe(ticked);
      pane(el).scrollTop = 0;
      await scrollSettled(pane(el));
      draftRow(el, long.length - 1)!.click();
      await drawn(el);
      await scrollSettled(pane(el));
      if (ticked) {
        // While selecting, a tap ticks the row and opens nothing.
        expect(
          root(el)
            .querySelector(`[data-draft-select="${long.length - 1}"]`)!
            .getAttribute("aria-checked"),
        ).toBe("true");
        expect(
          [...root(el).querySelectorAll<TillBasket>("till-basket")].some(
            (basket) => basket.shadowRoot!.querySelector('[part~="opened-entry"]') !== null,
          ),
        ).toBe(false);
        return;
      }
      const opened = [...root(el).querySelectorAll<TillBasket>("till-basket")]
        .map((basket) => basket.shadowRoot!.querySelector('[part~="opened-entry"]'))
        .find((entry) => entry !== null)!
        .getBoundingClientRect();
      expect(dock(el).getBoundingClientRect().top - opened.bottom).toBeCloseTo(
        token(el, "--wt-space-2"),
        0,
      );
    },
  );

  it.each([
    [1280, 800, 7, "en"],
    [1280, 800, 7, "es"],
    [844, 390, 1, "en"],
    [844, 390, 1, "es"],
  ] as const)(
    "at %i × %i, with dishes sent and %i new that all fit, opens New order as high as the pane can scroll, every new row whole above the dock (%s)",
    async (width, height, count, locale) => {
      setLocale(locale);
      const { el } = await inWideShell(width, height, {
        ...order(8, count),
        bills: [{ ...footerBill, hasPayments: true, outstanding: "8.00" }],
        billBalance: footerBalance,
      });
      await drawn(el);
      await scrollSettled(pane(el));
      const area = pane(el);
      expect(area.scrollTop).toBeGreaterThan(0);
      const heading = root(el).querySelector("#draft-title")!.getBoundingClientRect();
      const headingOffset = heading.top - area.getBoundingClientRect().top;
      expect(headingOffset).toBeGreaterThanOrEqual(-1);
      if (headingOffset > 1) {
        expect(area.scrollHeight - area.clientHeight - area.scrollTop).toBeLessThanOrEqual(1);
      }
      expect(newest(el).bottom).toBeLessThanOrEqual(dock(el).getBoundingClientRect().top);
    },
  );

  it.each([
    ["en", "the bill's lines"],
    ["es", "the bill's lines"],
    ["en", "the kitchen's current orders"],
    ["es", "the kitchen's current orders"],
  ] as const)(
    "at 844 × 390, with only sent dishes, opens on the last sent row whole a small space above the dock (%s, drawn from %s)",
    async (locale, source) => {
      setLocale(locale);
      const rows = Array.from({ length: 6 }, (_, n) =>
        row(`l-${n}`, `Sent dish ${n}`, "1.000", { lineNo: n + 1 }),
      );
      const { el } = await inWideShell(844, 390, {
        ...order(6, 0),
        draftStore: new DraftStore(),
        ...(source === "the bill's lines"
          ? {}
          : { currentOrders: current({ groups: [], ungrouped: rows }) }),
      });
      await drawn(el);
      await scrollSettled(pane(el));
      const listed = root(el).querySelector("till-sent-orders")!.shadowRoot!.querySelectorAll("li");
      const drawnRows = [...root(el).querySelectorAll("[data-sent-orders] li"), ...listed];
      expect(drawnRows.length).toBeGreaterThanOrEqual(6);
      const last = Math.max(...drawnRows.map((each) => each.getBoundingClientRect().bottom));
      expect(pane(el).scrollTop).toBeGreaterThan(0);
      expect(dock(el).getBoundingClientRect().top - last).toBeCloseTo(token(el, "--wt-space-2"), 0);
    },
  );

  it.each([
    [1280, 800, "end"],
    [844, 390, "space"],
  ] as const)(
    "at %i × %i, ticking the newest row the order opened on keeps it whole above the selection foot that comes in, as low as the pane lets it sit (%s)",
    async (width, height, rests) => {
      // More new rows than fit under the head, so the order opens on the dish added last.
      const { el } = await inWideShell(width, height, order(3, 9));
      await drawn(el);
      await scrollSettled(pane(el));
      await tick(el, 8);
      const shown = bar(el)!;
      expect(shown).not.toBeNull();
      const row = newest(el);
      expect(row.top).toBeGreaterThanOrEqual(pane(el).getBoundingClientRect().top - 0.5);
      expectRestsAboveFoot(el, shown, row, rests);
    },
  );

  it.each([
    [1280, 800],
    [844, 390],
  ])(
    "at %i × %i opens on the order's last line, though the New order draws it at the top of its list",
    async (width, height) => {
      const latest = { ...beer, id: "latest", menuItemId: "offer-latest", name: "A latest dish" };
      const fresh = [...dishesOf(24), latest];
      const draft = draftOf(fresh);
      expect(draft.lastAdded).toBeUndefined();
      const { el } = await inWideShell(width, height, {
        ...order(14, 0),
        products: fresh,
        menus: menuOf(fresh),
        draftStore: draft,
      });
      await drawn(el);
      const entries = [
        ...root(el).querySelectorAll<TillBasket>("[data-draft-pane] till-basket"),
      ].flatMap((basket) => [...basket.shadowRoot!.querySelectorAll('[part~="entry"]')]);
      expect(entries[0]!.textContent).toContain(latest.name);
      const row = entries[0]!.getBoundingClientRect();
      expect(row.top).toBeGreaterThanOrEqual(pane(el).getBoundingClientRect().top - 0.5);
      expect(dock(el).getBoundingClientRect().top - row.bottom).toBeCloseTo(
        token(el, "--wt-space-2"),
        0,
      );
    },
  );

  it.each([
    [1280, 800],
    [844, 390],
  ])(
    "at %i × %i opens on the line the store grew last, though it is neither the order's last line nor its last row",
    async (width, height) => {
      const fresh = dishesOf(24);
      const grown = fresh[12]!;
      const draft = new DraftStore();
      for (const product of fresh) draft.addMerging(product, "1");
      draft.addMerging(grown, "1");
      expect(draft.lastAdded?.product.name).toBe(grown.name);
      expect(draft.lastAdded?.quantity).toBe("2");
      expect(draft.lastAdded).not.toBe(draft.lines.at(-1));
      const { el } = await inWideShell(width, height, {
        ...order(14, 0),
        products: fresh,
        menus: menuOf(fresh),
        draftStore: draft,
      });
      await drawn(el);
      const entries = [
        ...root(el).querySelectorAll<TillBasket>("[data-draft-pane] till-basket"),
      ].flatMap((basket) => [...basket.shadowRoot!.querySelectorAll('[part~="entry"]')]);
      const entry = entries.find((each) => each.textContent!.includes(grown.name))!;
      expect(entry).not.toBe(entries.at(-1));
      const row = entry.getBoundingClientRect();
      expect(row.top).toBeGreaterThanOrEqual(pane(el).getBoundingClientRect().top - 0.5);
      expect(dock(el).getBoundingClientRect().top - row.bottom).toBeCloseTo(
        token(el, "--wt-space-2"),
        0,
      );
    },
  );

  it.each([
    [1280, 800, "end"],
    [844, 390, "space"],
  ] as const)(
    "at %i × %i ticking a row the pane's foot clips by a few pixels keeps it whole above the selection foot that comes in, as low as the pane lets it sit (%s)",
    async (width, height, rests) => {
      const { el } = await inWideShell(width, height, order(3, 12));
      await drawn(el);
      await scrollSettled(pane(el));
      const ticks = [...root(el).querySelectorAll<HTMLElement>("[data-draft-select]")];
      const tickBox = ticks.at(-1)!;
      const entry = () => tickBox.assignedSlot!.closest('[part~="entry"]')!.getBoundingClientRect();
      pane(el).scrollTop -= pane(el).getBoundingClientRect().bottom - entry().bottom + 4;
      await scrollSettled(pane(el));
      const area = pane(el).getBoundingClientRect();
      expect(entry().bottom - area.bottom).toBeCloseTo(4, 0);
      expect(tickBox.getBoundingClientRect().bottom).toBeLessThanOrEqual(area.bottom);
      await pressTick(tickBox);
      await drawn(el);
      await scrollSettled(pane(el));
      const shown = bar(el)!;
      expect(shown).not.toBeNull();
      expect(entry().top).toBeGreaterThanOrEqual(pane(el).getBoundingClientRect().top - 0.5);
      expectRestsAboveFoot(el, shown, entry(), rests);
    },
  );

  it.each(["the bill's lines", "the kitchen's current orders"] as const)(
    "at 1280 px wide, when the pane reaches its end before the first new course reaches its top, it opens with the sent course it would cut shown from its heading, a row's height or less of the new rows going under the dock (drawn from %s)",
    async (source) => {
      const rows = Array.from({ length: 2 }, (_, n) =>
        row(`l-${n}`, `Sent dish ${n}`, "1.000", { lineNo: n + 1 }),
      );
      // The current-orders heading is folded while a draft is open.
      const height = source === "the bill's lines" ? 824 : 698;
      const { el } = await inWideShell(1280, height, {
        ...order(2, 7),
        ...(source === "the bill's lines"
          ? {}
          : { currentOrders: current({ groups: [], ungrouped: rows }) }),
      });
      await drawn(el);
      await scrollSettled(pane(el));
      const area = pane(el);
      expect(area.scrollHeight).toBeGreaterThan(area.clientHeight);
      const top = area.getBoundingClientRect().top;
      const title = root(el).querySelector("#draft-title")!.getBoundingClientRect().top - top;
      expect(title).toBeGreaterThan(0);
      const courses = [
        ...root(el).querySelectorAll("[data-sent-fallback]"),
        ...root(el)
          .querySelector("till-sent-orders")!
          .shadowRoot!.querySelectorAll("section.group"),
      ];
      const end = area.scrollHeight - area.clientHeight - area.scrollTop;
      expect(
        courses.some((course) => {
          const box = course.getBoundingClientRect();
          return box.top - top < end && box.bottom - top > end;
        }),
      ).toBe(true);
      for (const course of courses) {
        const box = course.getBoundingClientRect();
        if (box.bottom > top + 0.5)
          expect(
            box.top,
            `pane scroll ${area.scrollTop}/${area.scrollHeight - area.clientHeight}, heading offset ${title}, last dish overflow ${newest(el).bottom - dock(el).getBoundingClientRect().top}`,
          ).toBeGreaterThanOrEqual(top - 0.5);
      }
      const first = root(el)
        .querySelector<TillBasket>("[data-draft-pane] till-basket")!
        .shadowRoot!.querySelector('[part~="entry"]')!
        .getBoundingClientRect();
      expect(first.bottom).toBeLessThanOrEqual(dock(el).getBoundingClientRect().top);
      const under = newest(el).bottom - dock(el).getBoundingClientRect().top;
      expect(under).toBeLessThanOrEqual(token(el, "--wt-tap-min") + token(el, "--wt-space-2"));
    },
  );

  it("at 1280 × 800, with only sent dishes, opens at the order's top", async () => {
    const { el } = await inWideShell(1280, 800, {
      ...order(16, 0),
      draftStore: new DraftStore(),
    });
    await drawn(el);
    expect(pane(el).scrollHeight).toBeGreaterThan(pane(el).clientHeight);
    expect(pane(el).scrollTop).toBe(0);
  });

  it.each([
    {
      sent: 9,
      height: 789,
      pane: "fitting when the first is added",
      before: (area: HTMLElement, first: boolean) => {
        // Whether the pane scrolls by the second addition depends on the font's row height.
        if (first) expect(area.scrollHeight).toBeLessThanOrEqual(area.clientHeight);
      },
    },
    {
      sent: 12,
      height: 800,
      pane: "scrolled",
      before: (area: HTMLElement) => expect(area.scrollTop).toBeGreaterThan(0),
    },
  ])(
    "at 1280 × $height, on an order starting with $sent sent dishes, a newly added dish stays whole above the dock when the bill gains set menus after scrolling settles with the pane $pane",
    async ({ sent, height, before }) => {
      const plain = partyBill("wo-4", 1, "47.00");
      const priced = partyBill("wo-4", 1, "47.00", { setMenus: setMenuState });
      const fresh = dishesOf(2);
      const { el } = await inWideShell(1280, height, {
        ...order(sent, 0),
        products: fresh,
        menus: menuOf(fresh),
        bills: [plain],
        draftStore: new DraftStore(),
      });
      await drawn(el);
      await scrollSettled(pane(el));
      const views = () => root(el).querySelector("[data-draft-pane] > .set-menu-views");
      for (const dish of fresh) {
        el.bills = [plain];
        await tap(el, dish.name);
        await drawn(el);
        await scrollSettled(pane(el));
        expect(views()).toBeNull();
        before(pane(el), dish === fresh[0]);
        el.bills = [priced];
        await drawn(el);
        const switchBox = views()!.getBoundingClientRect();
        const billBox = pane(el).getBoundingClientRect();
        expect(views()?.checkVisibility()).toBe(true);
        const scroller = pane(el);
        const style = getComputedStyle(scroller);
        const left = billBox.left + scroller.clientLeft;
        expect(switchBox.left).toBeCloseTo(left + parseFloat(style.paddingLeft));
        expect(switchBox.right).toBeCloseTo(
          left + scroller.clientWidth - parseFloat(style.paddingRight),
        );
        expect(pane(el).scrollHeight).toBeGreaterThan(pane(el).clientHeight);
        await scrollSettled(pane(el));
        const added = [...root(el).querySelectorAll<TillBasket>("till-basket")]
          .flatMap((basket) => [...basket.shadowRoot!.querySelectorAll('[part~="entry"]')])
          .find((entry) => entry.textContent!.includes(dish.name))!
          .getBoundingClientRect();
        expect(added.top).toBeGreaterThanOrEqual(pane(el).getBoundingClientRect().top - 0.5);
        expect(dock(el).getBoundingClientRect().top - added.bottom).toBeCloseTo(
          token(el, "--wt-space-2"),
          0,
        );
      }
    },
  );
});

/* The opening waits for the fonts before it places the order, so these cases hold that wait open
   and let it go at a chosen moment. */
describe("an opening side by side whose wait is let go late", () => {
  const releases: (() => void)[] = [];
  afterEach(() => {
    for (const release of releases.splice(0)) release();
    delete (document.fonts as { ready?: unknown }).ready;
  });

  /** Holds every wait for the fonts begun from now until the returned function is called. */
  function holdFonts(): () => void {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve)).then(() => document.fonts);
    Object.defineProperty(document.fonts, "ready", { configurable: true, get: () => held });
    releases.push(release);
    return release;
  }

  /** Every value written to `target.scrollTop` from now on. */
  function scrollWrites(target: HTMLElement): number[] {
    const writes: number[] = [];
    const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    Object.defineProperty(target, "scrollTop", {
      configurable: true,
      get: () => own.get!.call(target) as number,
      set: (value: number) => {
        writes.push(value);
        own.set!.call(target, value);
      },
    });
    return writes;
  }

  const frames = async (count: number) => {
    for (let n = 0; n < count; n++) await new Promise((resolve) => requestAnimationFrame(resolve));
  };
  const tableOf = (sent: number, fresh: number, prefix: string) => {
    const long = dishesOf(fresh).map((dish) => ({ ...dish, name: `${prefix} ${dish.name}` }));
    return {
      products: long,
      menus: menuOf(long),
      party,
      tables: [seated],
      bills: [footerBill],
      lines: sentDishes(sent),
      draftStore: draftOf(long),
    };
  };

  it("at 1280 × 800 a table opened in place of one still waiting opens on its own place, not the first table's", async () => {
    holdFonts();
    const { el } = await inWideShell(1280, 800, tableOf(3, 9, "A"));
    await drawn(el);
    const releaseB = holdFonts();
    el.loading = true;
    el.orderId = "wo-5";
    await el.updateComplete;
    Object.assign(el, tableOf(9, 12, "B"), { loading: false });
    await drawn(el);
    const writes = scrollWrites(pane(el));
    releases[0]!();
    await frames(4);
    expect(writes).toEqual([]);
    expect(pane(el).scrollTop).toBe(0);
    releaseB();
    await scrollSettled(pane(el));
    expect(pane(el).scrollTop).toBeGreaterThan(0);
  });

  it("at 1280 × 800 an opening whose order is switched to another bill while it waits writes nothing to the order", async () => {
    const release = holdFonts();
    const { el } = await inWideShell(1280, 800, tableOf(3, 9, "A"));
    await drawn(el);
    el.orderId = "wo-5";
    await drawn(el);
    const writes = scrollWrites(pane(el));
    release();
    await frames(4);
    expect(writes).toEqual([]);
  });

  it("at 1280 × 800 an opening whose screen has gone writes nothing to its order", async () => {
    const release = holdFonts();
    const { el } = await inWideShell(1280, 800, tableOf(3, 9, "A"));
    await drawn(el);
    const writes = scrollWrites(pane(el));
    el.remove();
    release();
    await frames(4);
    expect(writes).toEqual([]);
  });

  it("at 1280 × 800 an opening let go after its time limit leaves the order where it is", async () => {
    const release = holdFonts();
    const { el } = await inWideShell(1280, 800, tableOf(3, 9, "A"));
    await drawn(el);
    expect(pane(el).scrollHeight).toBeGreaterThan(pane(el).clientHeight);
    await new Promise((resolve) => setTimeout(resolve, OPENING_LIMIT_MS + 200));
    release();
    await scrollSettled(pane(el));
    expect(pane(el).scrollTop).toBe(0);
  });

  it("at 1280 × 800 a screen with no width for longer than the time limit when its order arrives places the order once it is shown", async () => {
    const { el, host } = await inWideShell(1280, 800, { ...tableOf(3, 9, "A"), loading: true });
    host.style.display = "none";
    await resized(el);
    el.loading = false;
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, OPENING_LIMIT_MS + 200));
    host.style.display = "";
    await drawn(el);
    await scrollSettled(pane(el));
    expect(el.wide).toBe(true);
    expect(pane(el).scrollHeight).toBeGreaterThan(pane(el).clientHeight);
    expect(pane(el).scrollTop).toBeGreaterThan(0);
  });

  it("at 1280 × 800 an opening let go within its time limit still places the order", async () => {
    const release = holdFonts();
    const { el } = await inWideShell(1280, 800, tableOf(3, 9, "A"));
    await drawn(el);
    release();
    await scrollSettled(pane(el));
    expect(pane(el).scrollTop).toBeGreaterThan(0);
  });
});

class FakeViewport extends EventTarget implements VisibleArea {
  height = innerHeight;
  offsetTop = 0;
  scale = 1;
}

/** The device's keyboard, reported through the real watcher as a browser reports it, onto `root`,
 * the mounted theme root that declares the values: `shows` is how much of the page's height is
 * left above it, and `pans` moves that visible part down the page by `offsetTop`. */
function keyboard(root: HTMLElement): {
  shows(height: number): Promise<void>;
  pans(offsetTop: number): Promise<void>;
} {
  const viewport = new FakeViewport();
  stopKeyboard = watchKeyboardInsets({ visualViewport: viewport, innerHeight }, root);
  const report = async (kind: "resize" | "scroll") => {
    viewport.dispatchEvent(new Event(kind));
    for (let frame = 0; frame < 2; frame++)
      await new Promise((resolve) => requestAnimationFrame(resolve));
  };
  return {
    async shows(height) {
      viewport.height = height;
      await report("resize");
    },
    async pans(offsetTop) {
      viewport.offsetTop = offsetTop;
      await report("scroll");
    },
  };
}

/** A staff notice in the shell's strip, which sits above the table order's own bar. */
async function staffNoticeAbove(
  el: TillTableOrderScreen,
  shell: Element,
): Promise<TillNoticeStrip> {
  const strip = await staffNoticeIn(shell);
  await drawn(el);
  return strip;
}
const searchField = (el: TillTableOrderScreen) =>
  browser(el)
    .shadowRoot!.querySelector('[data-region="search"] wt-input')!
    .shadowRoot!.querySelector("input")!;

/** The boxes holding `el`, the page included, that have been scrolled from their start. */
function scrolledAround(el: Element): string[] {
  const moved: string[] = [];
  for (let node: Node | null = el; node !== null;) {
    if (node instanceof Element && (node.scrollTop !== 0 || node.scrollLeft !== 0))
      moved.push(`${node.tagName}.${node.className}`);
    node = node instanceof ShadowRoot ? node.host : (node.parentNode ?? null);
  }
  return moved;
}

const shownTiles = (el: TillTableOrderScreen) =>
  [...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].filter(
    (tile) => tile.getBoundingClientRect().height > 0,
  );

/** Room for the dish added last below the title and allergy details on a table without a warning. */
const HEAD_FITS = 280;

describe.each(kinds)("the table order side by side with the keyboard up on %s", (_, handheld) => {
  it("at 1280 × 640 with 256 px showing keeps Send, the search and a row of results above the keyboard without moving the page", async () => {
    const { el, host, region } = await inWideShell(1280, 640, {
      handheld,
      ...paying(),
      products,
      menus: menuOf(products),
    });
    await drawn(el);
    const regionTop = region.getBoundingClientRect().top;
    const field = searchField(el);
    field.focus();
    await keyboard(host).shows(256);
    await userEvent.type(field, "b");
    await expect.poll(() => shownTiles(el).length).toBeGreaterThan(0);
    await resized(el);
    const send = foot(el, "send").getBoundingClientRect();
    expect(send.bottom, `Send ${send.top}–${send.bottom}`).toBeLessThanOrEqual(256);
    expect(within(foot(el, "send"), hitAt(foot(el, "send")))).toBe(true);
    const box = field.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(256);
    const shown = shownTiles(el);
    const first = shown[0]!.getBoundingClientRect().top;
    for (const tile of shown.filter(
      (each) => Math.abs(each.getBoundingClientRect().top - first) < 1,
    )) {
      const tileBox = tile.getBoundingClientRect();
      expect(tileBox.top, "a result's top").toBeGreaterThanOrEqual(0);
      expect(tileBox.bottom, "a result's bottom").toBeLessThanOrEqual(256);
    }
    expect(scrolledAround(el)).toEqual([]);
    expect(region.getBoundingClientRect().top).toBe(regionTop);
  });

  it("at 1280 × 640 with 256 px showing keeps a staff notice above the order in view and tappable, the columns below it and the dish added last whole above the dock", async () => {
    const { el, host, shell } = await inWideShell(1280, 640, {
      handheld,
      products: dishesOf(8),
      menus: menuOf(dishesOf(8)),
      party,
      tables: [seated],
      bills: [footerBill],
      lines: sentDishes(3),
      draftStore: draftOf(dishesOf(8).slice(0, 4)),
    });
    const notice = await staffNoticeAbove(el, shell);
    searchField(el).focus();
    await keyboard(host).shows(256);
    const columns = root(el).querySelector(".screen.columns")!.getBoundingClientRect();
    expect(notice.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(columns.top + 0.5);
    expect(within(notice, hitAt(notice))).toBe(true);
    expect(columns.bottom).toBeLessThanOrEqual(256.5);
    expect(within(pane(el), headOf(el)), "the bill controls are in the rows' scroll").toBe(true);
    await expectWholeAboveDock(el, "Dish 3");
  });

  it("at 800 × 1280 with a 330 px keyboard keeps a staff notice above the order in view, the columns below it", async () => {
    const { el, host, shell } = await inWideShell(800, 1280, {
      handheld,
      draftStore: draftOf([beer]),
    });
    const notice = await staffNoticeAbove(el, shell);
    searchField(el).focus();
    await keyboard(host).shows(1280 - 330);
    const columns = root(el).querySelector(".screen.columns")!.getBoundingClientRect();
    expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(columns.top + 0.5);
    expect(within(notice, hitAt(notice))).toBe(true);
    expect(columns.bottom).toBeLessThanOrEqual(1280 - 330 + 0.5);
    expect(foot(el, "send").getBoundingClientRect().bottom).toBeLessThanOrEqual(1280 - 330);
  });

  it("at 800 × 1280 with a 330 px keyboard moves the columns below a staff notice that comes while the keyboard is up, and back up when it goes", async () => {
    const { el, host, shell } = await inWideShell(800, 1280, {
      handheld,
      draftStore: draftOf([beer]),
    });
    const grid = () => root(el).querySelector(".screen.columns")!.getBoundingClientRect();
    searchField(el).focus();
    await keyboard(host).shows(1280 - 330);
    const alone = grid().top;
    const notice = await staffNoticeAbove(el, shell);
    await expect.poll(() => grid().top).toBeGreaterThan(alone);
    expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(grid().top + 0.5);
    expect(within(notice, hitAt(notice))).toBe(true);
    expect(grid().bottom).toBeLessThanOrEqual(1280 - 330 + 0.5);
    notice.remove();
    await expect.poll(() => grid().top).toBe(alone);
  });

  it("at 1280 × 640 with 256 px showing keeps the columns in the visible part when the person pans it down, without scrolling the page", async () => {
    const { el, host, region } = await inWideShell(1280, 640, { handheld, ...paying() });
    await drawn(el);
    const regionTop = region.getBoundingClientRect().top;
    const field = searchField(el);
    field.focus();
    const device = keyboard(host);
    await device.shows(256);
    await device.pans(40);
    const grid = root(el).querySelector(".screen.columns")!.getBoundingClientRect();
    expect([grid.top, grid.bottom]).toEqual([40, 296]);
    const box = field.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(40);
    expect(box.bottom).toBeLessThanOrEqual(296);
    expect(foot(el, "send").getBoundingClientRect().bottom).toBeLessThanOrEqual(296);
    expect(scrolledAround(el)).toEqual([]);
    expect(region.getBoundingClientRect().top).toBe(regionTop);
  });

  it("with the keyboard up, fits the columns to the window when it narrows from 1280 to 800 × 640", async () => {
    const { el, host } = await inWideShell(1280, 640, { handheld, ...paying() });
    await drawn(el);
    const grid = () => root(el).querySelector(".screen.columns")!.getBoundingClientRect();
    searchField(el).focus();
    const device = keyboard(host);
    await device.shows(256);
    await page.viewport(800, 640);
    await resized(el);
    await resized(el);
    expect(el.wide).toBe(true);
    const held = grid();
    const send = foot(el, "send").getBoundingClientRect();
    expect(send.right, `Send ${send.left}–${send.right}`).toBeLessThanOrEqual(800);
    expect(send.bottom).toBeLessThanOrEqual(256);
    expect(within(foot(el, "send"), hitAt(foot(el, "send")))).toBe(true);
    await device.shows(640);
    await resized(el);
    const rest = grid();
    expect([held.left, held.width]).toEqual([rest.left, rest.width]);
  });

  it("at 1280 × 640 keeps the columns under a staff notice above the order while the keyboard is up and puts them back when it goes", async () => {
    const { el, host, shell } = await inWideShell(1280, 640, {
      handheld,
      draftStore: draftOf([beer]),
    });
    const notice = await staffNoticeAbove(el, shell);
    const grid = () => root(el).querySelector(".screen.columns")!.getBoundingClientRect();
    const before = grid();
    searchField(el).focus();
    const device = keyboard(host);
    await device.shows(256);
    expect(grid().bottom).toBeLessThanOrEqual(256.5);
    expect(grid().top, "under the notice while the keyboard is up").toBe(before.top);
    await device.shows(640);
    await resized(el);
    const after = grid();
    expect([after.top, after.left, after.width, after.height]).toEqual([
      before.top,
      before.left,
      before.width,
      before.height,
    ]);
    expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(after.top + 0.5);
    expect(within(notice, hitAt(notice))).toBe(true);
  });

  /** The New order's row for the dish called `name`. */
  const newRow = (el: TillTableOrderScreen, name: string) =>
    [...root(el).querySelectorAll<TillBasket>("[data-draft-pane] till-basket")]
      .flatMap((basket) => [...basket.shadowRoot!.querySelectorAll('[part~="entry"]')])
      .find((entry) => entry.textContent!.includes(name))!;

  async function expectWholeAboveDock(
    el: TillTableOrderScreen,
    name: string,
    shows = 256,
  ): Promise<void> {
    await scrollSettled(pane(el));
    const entry = newRow(el, name);
    const row = entry.getBoundingClientRect();
    const dockTop = dock(el).getBoundingClientRect().top;
    expect(dockTop, "the dock's top").toBeLessThanOrEqual(shows);
    expect(row.top, `${name}'s top`).toBeGreaterThanOrEqual(
      pane(el).getBoundingClientRect().top - 0.5,
    );
    expect(dockTop - row.bottom, `${name}'s space above the dock`).toBeCloseTo(
      token(el, "--wt-space-2"),
      0,
    );
    expect(within(entry, hitAt(entry)), `a tap on ${name}'s middle`).toBe(true);
  }

  /** Four new dishes, Dish 3 added last, under three sent ones, with the keyboard up and the
   * search focused, `shows` px showing above it. */
  async function orderWithKeyboard(shows = 256, over: Partial<TillTableOrderScreen> = {}) {
    const fresh = dishesOf(8);
    const draft = new DraftStore();
    for (const product of fresh.slice(0, 4)) draft.addMerging(product, "1");
    const { el, host } = await inWideShell(1280, 640, {
      handheld,
      products: fresh,
      menus: menuOf(fresh),
      party,
      tables: [seated],
      bills: [footerBill],
      lines: sentDishes(3),
      draftStore: draft,
      ...over,
    });
    await drawn(el);
    const field = searchField(el);
    field.focus();
    const device = keyboard(host);
    await device.shows(shows);
    return { el, field, device };
  }

  it("at 1280 × 640 with 256 px showing shows the dish added last whole a small space above the dock, before typing and after each dish added from the results", async () => {
    const { el, field } = await orderWithKeyboard();
    await expectWholeAboveDock(el, "Dish 3");
    await userEvent.type(field, "dish");
    await expect.poll(() => shownTiles(el).length).toBeGreaterThan(1);
    // Dish 6 and 7 are new rows below; Dish 1 grows a row above the ones showing.
    for (const name of ["Dish 6", "Dish 1", "Dish 7"]) {
      await tap(el, name);
      await drawn(el);
      await expectWholeAboveDock(el, name);
    }
  });

  /** A menu of 40 dishes with the keyboard up and "dish" searched, so the results reach well below
   * the window even once the keyboard goes. */
  async function searchedWithKeyboard() {
    const many = dishesOf(40);
    const { el, host } = await inWideShell(1280, 640, {
      handheld,
      ...paying(),
      products: many,
      menus: menuOf(many),
    });
    await drawn(el);
    const body = wideMenuBody(el)!;
    const before = body.scrollTop;
    const field = searchField(el);
    field.focus();
    const device = keyboard(host);
    await device.shows(256);
    await userEvent.type(field, "dish");
    await expect.poll(() => shownTiles(el).length).toBeGreaterThan(12);
    await resized(el);
    return { el, body, before, device };
  }

  it(`at 1280 × 640 with ${HEAD_FITS} px showing keeps the allergy details fixed under the order's top bar, above its rows`, async () => {
    const { el } = await orderWithKeyboard(HEAD_FITS, { tables: [quiet], allergyView: allergic });
    await expectWholeAboveDock(el, "Dish 3", HEAD_FITS);
    expect(pane(el).scrollTop, "the rows scrolled").toBeGreaterThan(0);
    expect(within(pane(el), headOf(el))).toBe(false);
    const grid = root(el).querySelector(".screen.columns")!.getBoundingClientRect();
    const bar = topBar(el).getBoundingClientRect();
    expect(bar.top).toBeCloseTo(grid.top, 0);
    expect(headOf(el).getBoundingClientRect().height).toBeGreaterThan(0);
    expect(headOf(el).getBoundingClientRect().top).toBeCloseTo(bar.bottom, 0);
    expect(headOf(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(
      pane(el).getBoundingClientRect().top + 0.5,
    );
  });

  it.each([240, 220])(
    "at 1280 × 640 with %i px showing, scrolls the warning and allergy details with the rows to show the dish added last whole and fixes them again when the keyboard goes",
    async (shows) => {
      const { el, device } = await orderWithKeyboard(shows, { allergyView: allergic });
      await expectWholeAboveDock(el, "Dish 3", shows);
      expect(within(pane(el), headOf(el)), "the table details are in the rows' scroll").toBe(true);
      const area = pane(el).getBoundingClientRect();
      expect(headOf(el).getBoundingClientRect().top, "the table details scrolled up").toBeLessThan(
        area.top,
      );
      const grid = root(el).querySelector(".screen.columns")!.getBoundingClientRect();
      const bar = topBar(el).getBoundingClientRect();
      expect(bar.top, "the bar at the columns' top").toBeCloseTo(grid.top, 0);
      expect(bar.bottom, "the rows start under the bar").toBeCloseTo(area.top, 0);
      await device.shows(640);
      await resized(el);
      await el.updateComplete;
      expect(within(pane(el), headOf(el)), "the table details fixed again").toBe(false);
    },
  );

  /** The sent row for the dish called `name`. */
  const sentRow = (el: TillTableOrderScreen, name: string) => {
    const rows = [
      ...root(el).querySelectorAll("[data-sent-orders] li"),
      ...(root(el).querySelector("till-sent-orders")?.shadowRoot?.querySelectorAll("li") ?? []),
    ].filter((item) => item.textContent!.includes(name));
    expect(rows).toHaveLength(1);
    return rows[0]!;
  };

  it("at 1280 × 640 with 256 px showing and no new dish shows the last sent row whole a small space above the dock", async () => {
    const { el, host } = await inWideShell(1280, 640, {
      handheld,
      party,
      tables: [seated],
      bills: [footerBill],
      lines: sentDishes(6),
      draftStore: new DraftStore(),
    });
    await drawn(el);
    searchField(el).focus();
    await keyboard(host).shows(256);
    await scrollSettled(pane(el));
    const row = sentRow(el, "Sent dish 5").getBoundingClientRect();
    expect(row.top).toBeGreaterThanOrEqual(pane(el).getBoundingClientRect().top - 0.5);
    expect(dock(el).getBoundingClientRect().top - row.bottom).toBeCloseTo(
      token(el, "--wt-space-2"),
      0,
    );
  });

  it("at 1280 × 640 puts the menu's scroll back where it was before the keyboard came when it goes", async () => {
    const { el, body, before, device } = await searchedWithKeyboard();
    expect(body.scrollTop, "the menu moved for the keyboard").not.toBe(before);
    await device.shows(640);
    await resized(el);
    expect(body.scrollHeight - body.clientHeight).toBeGreaterThan(before);
    expect(body.scrollTop).toBe(before);
  });

  /** The menu's middle, at a height the 256 px left above the keyboard shows. */
  const menuPoint = (body: HTMLElement) => {
    const box = body.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: 200 };
  };

  it("at 1280 × 640 puts the menu back when the keyboard goes even after the person wheeled it while it was up", async () => {
    const { el, body, before, device } = await searchedWithKeyboard();
    const raised = body.scrollTop;
    await wheelAt(menuPoint(body), 60);
    await scrollSettled(body);
    expect(body.scrollTop, "the person's wheel moved the menu").toBeGreaterThan(raised);
    expect(body.scrollTop).not.toBe(before);
    await device.shows(640);
    await resized(el);
    expect(body.scrollHeight - body.clientHeight).toBeGreaterThan(before);
    expect(body.scrollTop).toBe(before);
  });

  it("at 1280 × 640 puts the menu back when the keyboard goes even after the person swiped it while it was up", async () => {
    const { el, body, before, device } = await searchedWithKeyboard();
    const raised = body.scrollTop;
    await swipeAt(menuPoint(body), -100);
    await scrollSettled(body);
    expect(body.scrollTop, "the person's swipe moved the menu").toBeGreaterThan(raised);
    expect(body.scrollTop).not.toBe(before);
    await device.shows(640);
    await resized(el);
    expect(body.scrollHeight - body.clientHeight).toBeGreaterThan(before);
    expect(body.scrollTop).toBe(before);
  });

  /** `many` side by side with the menu scrolled 120 px and the keyboard up over the search. */
  async function menuMovedWithKeyboard(over: Partial<TillTableOrderScreen>) {
    const { el, host } = await inWideShell(1280, 640, { handheld, ...paying(), ...over });
    await drawn(el);
    const body = wideMenuBody(el)!;
    body.scrollTop = 120;
    await scrollSettled(body);
    expect(body.scrollTop).toBe(120);
    const field = searchField(el);
    field.focus({ preventScroll: true });
    const device = keyboard(host);
    await device.shows(256);
    return { el, body, field, device };
  }

  it("at 1280 × 640 puts the menu back 120 px down when the keyboard goes after a search", async () => {
    const many = dishesOf(40);
    const { el, body, field, device } = await menuMovedWithKeyboard({
      products: many,
      menus: menuOf(many),
    });
    await userEvent.type(field, "dish");
    await expect.poll(() => shownTiles(el).length).toBeGreaterThan(12);
    body.scrollTop = 40;
    await scrollSettled(body);
    expect(body.scrollTop, "moved off 120 while the keyboard is up").toBe(40);
    await device.shows(640);
    await resized(el);
    await scrollSettled(body);
    expect(body.scrollHeight - body.clientHeight).toBeGreaterThan(120);
    expect(body.scrollTop).toBe(120);
  });

  /** The menu's body, moved to 40 px while the keyboard is up, keeps that place when it goes
   * rather than going back to the 120 px it was at before. */
  async function expectMenuLeftAlone(
    body: HTMLElement,
    device: { shows(height: number): Promise<void> },
  ) {
    body.scrollTop = 40;
    await scrollSettled(body);
    expect(body.scrollTop).toBe(40);
    expect(body.scrollHeight - body.clientHeight).toBeGreaterThan(120);
    await device.shows(640);
    await scrollSettled(body);
    expect(body.scrollTop).toBe(40);
  }

  it("at 1280 × 640 leaves the menu's scroll alone when the keyboard goes if another menu was chosen while it was up", async () => {
    const many = dishesOf(40);
    const [first] = menuOf(many);
    const second = { ...first!, id: "another-menu", name: "Another menu", isDefault: false };
    const { el, body, device } = await menuMovedWithKeyboard({
      products: [...many, ...many.map((item) => ({ ...item, menuId: second.id }))],
      menus: [first!, second],
      selectedMenuId: first!.id,
    });
    el.selectedMenuId = second.id;
    await drawn(el);
    expect(browser(el).menu?.id).toBe(second.id);
    expect(wideMenuBody(el), "the screen draws the other menu in the same body").toBe(body);
    await expectMenuLeftAlone(body, device);
  });

  it("at 1280 × 640 leaves the menu's scroll alone when the keyboard goes if a section was opened while it was up", async () => {
    const many = dishesOf(80);
    const { el, body, field, device } = await menuMovedWithKeyboard({
      products: many,
      menus: menuOf(many, (product) => (Number(product.id.slice(5)) < 40 ? "Specials" : undefined)),
    });
    await userEvent.type(field, "Specials");
    await tap(el, "Specials");
    await expect
      .poll(() => browser(el).shadowRoot!.querySelector('[data-region="section"]'))
      .not.toBeNull();
    expect(wideMenuBody(el), "the screen draws the section in the same body").toBe(body);
    await expectMenuLeftAlone(body, device);
  });

  it(`at 1280 × 640 with ${HEAD_FITS} px showing, scrolls the allergy details with the rows when the window shrinks from 640 to 600 px tall and fixed details would leave less than the dish added last`, async () => {
    const { el } = await orderWithKeyboard(HEAD_FITS, { tables: [quiet], allergyView: allergic });
    await expectWholeAboveDock(el, "Dish 3", HEAD_FITS);
    expect(within(pane(el), headOf(el))).toBe(false);
    await page.viewport(1280, 600);
    await resized(el);
    const grid = root(el).querySelector(".screen.columns")!;
    await expect.poll(() => grid.getBoundingClientRect().height).toBe(HEAD_FITS - 40);
    await expect.poll(() => within(pane(el), headOf(el))).toBe(true);
    await expectWholeAboveDock(el, "Dish 3", HEAD_FITS - 40);
  });

  it("at 1280 × 640 with room under the top bar and fixed bill controls for a sent row but not the dish added last, fixes the bill controls again when the order's new rows are cleared, the last sent row whole above the dock", async () => {
    const fresh = dishesOf(8);
    const draft = draftOf(fresh.slice(0, 4));
    const { el, host } = await inWideShell(1280, 640, {
      handheld,
      products: fresh,
      menus: menuOf(fresh),
      party,
      tables: [seated],
      bills: [footerBill],
      lines: sentDishes(1),
      draftStore: draft,
    });
    await drawn(el);
    const height = (element: Element) => element.getBoundingClientRect().height;
    const fixed = height(topBar(el)) + height(headOf(el)) + height(dock(el));
    const sent = height(sentRow(el, "Sent dish 0")) + token(el, "--wt-space-2");
    const shows = Math.ceil(fixed + sent) + 2;
    expect(shows - fixed, "no room for the dish added last").toBeLessThan(
      height(newRow(el, "Dish 3")),
    );
    searchField(el).focus();
    await keyboard(host).shows(shows);
    await expect.poll(() => within(pane(el), headOf(el))).toBe(true);
    draft.clear();
    await drawn(el);
    expect(draft.lines).toHaveLength(0);
    await expect.poll(() => within(pane(el), headOf(el))).toBe(false);
    await scrollSettled(pane(el));
    const row = sentRow(el, "Sent dish 0").getBoundingClientRect();
    expect(row.top).toBeGreaterThanOrEqual(pane(el).getBoundingClientRect().top - 0.5);
    expect(dock(el).getBoundingClientRect().top - row.bottom).toBeCloseTo(
      token(el, "--wt-space-2"),
      0,
    );
  });

  it("at 1280 × 640 with the keyboard leaving room for the dish added last but not the space under it, keeps the bill controls fixed and shows the row whole from its top", async () => {
    const { el, device } = await orderWithKeyboard(HEAD_FITS, { tables: [quiet] });
    await expectWholeAboveDock(el, "Dish 3", HEAD_FITS);
    expect(within(pane(el), headOf(el))).toBe(false);
    const room = pane(el).getBoundingClientRect().height;
    const row = newRow(el, "Dish 3").getBoundingClientRect().height;
    const gap = token(el, "--wt-space-2");
    const shows = HEAD_FITS - Math.round(room - row) + Math.floor(gap / 2);
    expect(room - (HEAD_FITS - shows)).toBeGreaterThanOrEqual(row);
    expect(room - (HEAD_FITS - shows)).toBeLessThan(row + gap);
    await device.shows(shows);
    await scrollSettled(pane(el));
    expect(within(pane(el), headOf(el)), "the bill controls stay fixed").toBe(false);
    const area = pane(el).getBoundingClientRect();
    const box = newRow(el, "Dish 3").getBoundingClientRect();
    expect(box.top).toBeCloseTo(area.top, 0);
    expect(box.bottom).toBeLessThanOrEqual(dock(el).getBoundingClientRect().top + 0.5);
  });

  it("at 1280 × 640 with 220 px showing shows a row taller than the order's room from its top, Pay and Send above the keyboard", async () => {
    const { el, device } = await orderWithKeyboard();
    await device.shows(220);
    el.draftStore!.addMerging(dishesOf(8)[6]!, "1", { note: "Keep on the side. ".repeat(24) });
    await drawn(el);
    await scrollSettled(pane(el));
    const area = pane(el).getBoundingClientRect();
    const latest = newRow(el, "Dish 6").getBoundingClientRect();
    expect(latest.height).toBeGreaterThan(area.height);
    expect(latest.top).toBeCloseTo(area.top, 0);
    for (const action of ["pay", "send"] as const) {
      expect(foot(el, action).getBoundingClientRect().bottom).toBeLessThanOrEqual(220);
      expect(within(foot(el, action), hitAt(foot(el, action)))).toBe(true);
    }
  });

  it("at 1280 × 640 with a long allergy note fixes the bill controls again when the keyboard lowers to leave room for the dish added last under them", async () => {
    const { el, device } = await orderWithKeyboard(220, {
      allergyView: { ...allergic, snapshot: { ...allergic.snapshot, guests: noted(1, 500) } },
    });
    await expectWholeAboveDock(el, "Dish 3", 220);
    expect(within(pane(el), headOf(el)), "the bill controls are in the rows' scroll").toBe(true);
    const bar = topBar(el).getBoundingClientRect().height;
    const inPane = headOf(el).getBoundingClientRect().height;
    const row = newRow(el, "Dish 3").getBoundingClientRect().height;
    const foot = dock(el).getBoundingClientRect().height;
    await device.shows(640);
    await resized(el);
    await el.updateComplete;
    expect(within(pane(el), headOf(el))).toBe(false);
    const fixed = headOf(el).getBoundingClientRect().height;
    // The room fixed controls leave holds the row and its space; the room under the controls as
    // drawn in the rows, the note at its full length, would not hold the row.
    const shows = Math.ceil(bar + fixed + foot + row + token(el, "--wt-space-2")) + 2;
    expect(shows - bar - inPane - foot, "the whole note leaves too little").toBeLessThan(row);
    await device.shows(220);
    await expect.poll(() => within(pane(el), headOf(el))).toBe(true);
    await device.shows(shows);
    await expect.poll(() => within(pane(el), headOf(el))).toBe(false);
    await expectWholeAboveDock(el, "Dish 3", shows);
  });

  it("at 1280 × 640 fixes the bill controls again when a long allergy note is shortened while they are in the rows and the keyboard lowers to leave room under the shorter fixed controls", async () => {
    const long = { ...allergic, snapshot: { ...allergic.snapshot, guests: noted(1, 500) } };
    const { el, device } = await orderWithKeyboard(220, { allergyView: allergic });
    expect(within(pane(el), headOf(el)), "the bill controls are in the rows' scroll").toBe(true);
    const bar = topBar(el).getBoundingClientRect().height;
    await device.shows(640);
    await resized(el);
    await el.updateComplete;
    expect(within(pane(el), headOf(el))).toBe(false);
    const short = headOf(el).getBoundingClientRect().height;
    const row = newRow(el, "Dish 3").getBoundingClientRect().height;
    const foot = dock(el).getBoundingClientRect().height;
    el.allergyView = long;
    await drawn(el);
    const tall = headOf(el).getBoundingClientRect().height;
    await device.shows(220);
    await expect.poll(() => within(pane(el), headOf(el))).toBe(true);
    el.allergyView = allergic;
    await drawn(el);
    // The room under the shorter fixed controls holds the row and its space; under the fixed
    // controls with the long note it would not hold the row.
    const shows = Math.ceil(bar + short + foot + row + token(el, "--wt-space-2")) + 2;
    expect(
      shows - bar - tall - foot,
      "the long note's fixed controls leave too little",
    ).toBeLessThan(row);
    await device.shows(shows);
    await expect.poll(() => within(pane(el), headOf(el))).toBe(false);
    await expectWholeAboveDock(el, "Dish 3", shows);
  });

  it("at 1280 × 640 keeps the bill controls in the rows when the keyboard lowers to leave room for the dish added last under the controls as drawn in the rows but not under the taller fixed controls", async () => {
    const { el, device } = await orderWithKeyboard(220);
    expect(within(pane(el), headOf(el)), "the bill controls are in the rows' scroll").toBe(true);
    const inPane = headOf(el).getBoundingClientRect().height;
    const bar = topBar(el).getBoundingClientRect().height;
    const row = newRow(el, "Dish 3").getBoundingClientRect().height;
    const foot = dock(el).getBoundingClientRect().height;
    await device.shows(640);
    await resized(el);
    await el.updateComplete;
    expect(within(pane(el), headOf(el))).toBe(false);
    const fixed = headOf(el).getBoundingClientRect().height;
    await device.shows(220);
    await expect.poll(() => within(pane(el), headOf(el))).toBe(true);
    // Fixed controls leave the row 3 px short; the controls as drawn in the rows would leave it room.
    const shows = Math.ceil(bar + fixed + foot + row) - 3;
    expect(shows - bar - inPane - foot, "the controls in the rows are shorter").toBeGreaterThan(
      row,
    );
    await device.shows(shows);
    await expectWholeAboveDock(el, "Dish 3", shows);
    expect(within(pane(el), headOf(el)), "the bill controls stay in the rows").toBe(true);
  });

  it("at 1280 × 640 keeps focus on the bill's menu in the fixed title as the keyboard goes", async () => {
    const { el, device } = await orderWithKeyboard(220);
    await expectWholeAboveDock(el, "Dish 3", 220);
    const menu = root(el).querySelector<HTMLElement>(".bill-menu")!;
    expect(within(topBar(el), menu)).toBe(true);
    menu.focus({ preventScroll: true });
    expect(menu.matches(":focus")).toBe(true);
    await device.shows(640);
    await resized(el);
    await el.updateComplete;
    expect(within(topBar(el), menu)).toBe(true);
    expect(root(el).querySelector(".bill-menu")).toBe(menu);
    expect(menu.matches(":focus")).toBe(true);
  });

  it("at 1280 × 640 keeps the bill's menu open in the fixed title as the keyboard goes", async () => {
    const { el, device } = await orderWithKeyboard(220);
    await expectWholeAboveDock(el, "Dish 3", 220);
    const menu = root(el).querySelector<WtRowActions>(".bill-menu")!;
    expect(within(topBar(el), menu)).toBe(true);
    const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    menu.show();
    expect(popup.matches(":popover-open")).toBe(true);
    await device.shows(640);
    await resized(el);
    await el.updateComplete;
    expect(within(topBar(el), menu)).toBe(true);
    expect(root(el).querySelector(".bill-menu")).toBe(menu);
    expect(popup.matches(":popover-open")).toBe(true);
  });

  it("at 844 × 390 keeps the bill controls in the order's rows when the keyboard goes", async () => {
    const { el, host } = await inWideShell(844, 390, { handheld, ...shortOrder(6) });
    await drawn(el);
    expect(within(pane(el), headOf(el))).toBe(true);
    searchField(el).focus();
    const device = keyboard(host);
    await device.shows(220);
    await scrollSettled(pane(el));
    expect(within(pane(el), headOf(el))).toBe(true);
    await device.shows(390);
    await drawn(el);
    expect(within(pane(el), headOf(el))).toBe(true);
  });

  /** Every listener added and removed on `targets` from now until `stop`, each with its capture
   * flag, so a removal must match its add in all four. */
  function listenerLog(targets: (target: EventTarget) => boolean) {
    const add = vi.spyOn(EventTarget.prototype, "addEventListener");
    const remove = vi.spyOn(EventTarget.prototype, "removeEventListener");
    const calls = (spy: typeof add, from: number) =>
      spy.mock.calls
        .map(([kind, fn, options], index) => ({
          target: spy.mock.contexts[index] as EventTarget,
          kind,
          fn,
          capture:
            typeof options === "boolean"
              ? options
              : Boolean((options as EventListenerOptions | undefined)?.capture),
        }))
        .slice(from)
        .filter(({ target }) => targets(target));
    return {
      added: (since: [number, number] = [0, 0]) => calls(add, since[0]),
      /** The kinds of listener added since `since` and not removed since then. */
      left: (since: [number, number] = [0, 0]) =>
        calls(add, since[0])
          .filter(
            (one) =>
              !calls(remove, since[1]).some(
                (other) =>
                  other.target === one.target &&
                  other.kind === one.kind &&
                  other.fn === one.fn &&
                  other.capture === one.capture,
              ),
          )
          .map(({ kind }) => kind),
      now: (): [number, number] => [add.mock.calls.length, remove.mock.calls.length],
      stop() {
        add.mockRestore();
        remove.mockRestore();
      },
    };
  }

  it("at 1280 × 640 listens for the person's input only while the keyboard is up", async () => {
    const { el, host } = await inWideShell(1280, 640, { handheld, ...paying() });
    await drawn(el);
    searchField(el).focus();
    const device = keyboard(host);
    const targets: EventTarget[] = [el, window, wideMenuBody(el)!];
    const log = listenerLog((target) => targets.includes(target));
    try {
      await device.shows(256);
      expect(log.added().length, "listeners added as the keyboard comes").toBeGreaterThan(0);
      await device.shows(640);
      expect(log.left(), "left when the keyboard goes").toEqual([]);
      const since = log.now();
      await device.shows(256);
      expect(log.added(since).length).toBeGreaterThan(0);
      el.remove();
      expect(log.left(since), "left when the screen goes").toEqual([]);
    } finally {
      log.stop();
    }
  });
});

const optionsBox = (picker: Element) =>
  picker.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;

async function openedPicker(
  holder: Element,
): Promise<TillModifierPicker & { updateComplete: Promise<unknown> }> {
  const picker = await expect
    .poll(() => holder.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker"))
    .not.toBeNull()
    .then(() => holder.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!);
  await picker.updateComplete;
  await expect.poll(() => optionsBox(picker).open).toBe(true);
  return picker;
}

const cookedHam: TillProduct = { ...ham, offeredModifiers: burger.offeredModifiers };

describe.each(kinds)("a dish's options rise over the order column on %s", (_, handheld) => {
  async function expectOverColumn(el: TillTableOrderScreen, picker: Element): Promise<void> {
    const column = pane(el).getBoundingClientRect();
    const sheet = () =>
      picker.shadowRoot!.querySelector("wt-full-screen-panel")!.getBoundingClientRect();
    await expect
      .poll(() => sheet().left + sheet().width / 2)
      .toBeCloseTo((column.left + column.right) / 2, 0);
    expect(sheet().left).toBeGreaterThanOrEqual(column.left - 0.5);
    expect(sheet().right).toBeLessThanOrEqual(column.right + 0.5);
  }

  async function weighedPicker(el: TillTableOrderScreen) {
    await tap(el, cookedHam.name);
    const weigh = browser(el).shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
    await weigh.updateComplete;
    const pad = weigh.shadowRoot!.querySelector<HTMLElement>("till-numeric-pad")!;
    pad.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "0.250" } }));
    await weigh.updateComplete;
    weigh.shadowRoot!.querySelector<HTMLElement>("wt-button.add")!.click();
    await weigh.updateComplete;
    return openedPicker(weigh);
  }

  const weighedMenu = { products: [cookedHam], menus: menuOf([cookedHam]) };

  async function narrowedSideBySide(el: TillTableOrderScreen): Promise<void> {
    await page.viewport(1000, 800);
    await resized(el);
    await resized(el);
    expect(el.wide).toBe(true);
  }

  it("at 1280 × 800 from a menu tile, and follows the order column when the window narrows to 1000 × 800", async () => {
    const { el } = await inWideShell(1280, 800, { handheld });
    await tap(el, "Burger");
    const picker = await openedPicker(browser(el));
    await expectOverColumn(el, picker);
    await narrowedSideBySide(el);
    await expectOverColumn(el, picker);
  });

  it("at 1280 × 800 slides up its full height over a frost on the order column alone", async () => {
    const { el } = await inWideShell(1280, 800, { handheld });
    el.style.setProperty("--wt-duration-move", "9s");
    await tap(el, "Burger");
    const picker = await openedPicker(browser(el));
    const panel = picker.shadowRoot!.querySelector("wt-full-screen-panel")!;
    expect(transitionsOf(panel)).toMatchObject([
      { property: "translate", path: ["0px 100%", "none"] },
    ]);
    // The see-through window round the sheet, as wide and tall as the column, casts no shadow.
    expect(getComputedStyle(optionsBox(picker)).boxShadow).toBe("none");
    const frost = getComputedStyle(optionsBox(picker), "::backdrop");
    expect([frost.backdropFilter, frost.maskClip]).toEqual(["blur(4px)", "content-box"]);
    const column = pane(el).getBoundingClientRect();
    expect(column.left).toBeGreaterThan(0);
    // Past the column's own line, which stays sharp.
    expect(parseFloat(frost.paddingLeft)).toBeCloseTo(column.left + 1, 0);
    expect(getComputedStyle(panel).backgroundColor).toBe(
      getComputedStyle(pane(el)).backgroundColor,
    );
    expect(parseFloat(frost.paddingRight)).toBeCloseTo(1280 - column.right, 0);
  });

  it("at 1280 × 800 from a weighed dish, and follows the order column when the window narrows to 1000 × 800", async () => {
    const { el } = await inWideShell(1280, 800, { handheld, ...weighedMenu });
    const picker = await weighedPicker(el);
    await expectOverColumn(el, picker);
    await narrowedSideBySide(el);
    await expectOverColumn(el, picker);
  });

  it("at 1280 × 800 from a row's Options, and follows the order column when the window narrows to 1000 × 800", async () => {
    const { el } = await inWideShell(1280, 800, { handheld, draftStore: draftOf([burger]) });
    await drawn(el);
    const picker = await openDraftLine(el, 0);
    await expect.poll(() => optionsBox(picker).open).toBe(true);
    await expectOverColumn(el, picker);
    await narrowedSideBySide(el);
    await expectOverColumn(el, picker);
  });

  it("at 700 × 800, below side by side, opens a row's Options across the whole window", async () => {
    const { el } = await inWideShell(700, 800, { handheld, draftStore: draftOf([burger]) });
    expect(el.wide).toBe(false);
    const picker = await openDraftLine(el, 0);
    await expect.poll(() => optionsBox(picker).open).toBe(true);
    expect(optionsBox(picker).getBoundingClientRect()).toMatchObject({ left: 0, width: 700 });
  });

  it("from a menu tile follows the window from 1280 to 700 × 800, across the window below side by side", async () => {
    const { el } = await inWideShell(1280, 800, { handheld });
    await tap(el, "Burger");
    const picker = await openedPicker(browser(el));
    await expectOverColumn(el, picker);
    await page.viewport(700, 800);
    await resized(el);
    expect(el.wide).toBe(false);
    await expect.poll(() => optionsBox(picker).getBoundingClientRect().left).toBe(0);
    expect(optionsBox(picker).getBoundingClientRect().width).toBe(700);
  });
});

describe("a dish's options on a phone", () => {
  it("in a 390 px window opens a dish's options across the whole window", async () => {
    // A table opened on a phone starts on its menu; an order opened with no table starts on Order.
    const { el } = await inWideShell(390, 844, {
      handheld: true,
      formFactor: "phone-portrait",
      activeTableId: seated.id,
      tables: [seated],
      party,
    });
    expect(el.wide).toBe(false);
    await tap(el, "Burger");
    const box = optionsBox(await openedPicker(browser(el))).getBoundingClientRect();
    expect([box.left, box.width]).toEqual([0, 390]);
  });
});
