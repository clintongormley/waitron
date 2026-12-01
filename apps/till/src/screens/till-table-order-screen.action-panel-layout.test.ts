import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  mountWidget,
  panelBackButton,
  pageAt,
  resetPage,
  servedMenus,
} from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TableState } from "../api/floor-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { WtRowActions } from "@waitron/ui/src/components/wt-row-actions.js";
import { menuBox, menuBoxIsOpen, openMenuBox } from "../widgets/menu-switcher.test-helpers.js";
import {
  expectCoverUnderBox,
  expectTouchOverCover,
  hitAt,
  inTillShell,
  isShown,
  menuClearOf,
  menuClearOutsideOf,
  menuCoverOf,
  menuSwitcherOf,
  parkTouch,
  standInDrill,
} from "../widgets/menu-cover.test-helpers.js";
import "./till-table-order-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { beer, leaveMenuSheet, menuOf, resized } from "./till-table-order-screen.test-helpers.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";

afterEach(async () => {
  await parkTouch();
  cleanupWidgets();
  setLocale("en");
  await resetPage();
});

const products: TillProduct[] = [
  "Ham croquettes",
  "Spicy potatoes",
  "Potato omelette",
  "Cold tomato soup",
  "Fried squid",
  "Caramel custard",
].map((name, index) => ({
  ...beer,
  id: `p${index}`,
  menuItemId: `offer-${index}`,
  menuId: index % 2 === 0 ? "evening" : "drinks",
  name,
}));
const menus = servedMenus(
  [
    { id: "evening", name: "Evening Special", isDefault: true, versionId: "evening-v1" },
    { id: "drinks", name: "Drinks", isDefault: false, versionId: "drinks-v1" },
  ],
  products.map((product) => ({
    id: product.menuItemId!,
    menuId: product.menuId!,
    productId: product.id,
  })),
);

const box = (element: Element) => element.getBoundingClientRect();

async function openAction(action: string) {
  const party = { ...switcherParty, tableIds: ["t1"] };
  const targets = Array.from({ length: 18 }, (_, index) => index + 2);
  const table = (number: number, held = false): TableState => ({
    id: `t${number}`,
    label: `Table ${number}`,
    shortName: `Table ${number}`,
    party: held ? party : null,
    signals: [],
    zoneId: null,
    state: held ? "open-tab" : "free",
    hasOpenTab: held,
    condition: held ? "held" : "free",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
  });
  const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
    products,
    menus,
    lines: [],
    orderId: "wo-1",
    draftStore: new DraftStore(),
    party,
    bills: [partyBill("wo-1", 1, "10.00"), ...targets.map((n) => partyBill(`wo-${n}`, n, "5.00"))],
    tables: [table(1, true), ...targets.map((n) => table(n))],
  });
  await resized(el);
  await leaveMenuSheet(el);
  const root = el.shadowRoot!;
  const trigger = root.querySelector("[data-table-menu]")!.shadowRoot!.querySelector("button")!;
  await userEvent.click(trigger);
  await userEvent.click(root.querySelector(`[data-table-menu] [data-action="${action}"]`)!);
  await resized(el);
  return { el, root, trigger };
}

it("at 1024 px Move dishes covers the order without squeezing the menu", async () => {
  await pageAt(1024, 900);
  const { root } = await openAction("move-dishes");
  const panel = root.querySelector("[data-action-panel]")!.shadowRoot!.querySelector("dialog")!;
  const left = box(root.querySelector("[data-draft-pane]")!).left;
  expect(Math.abs(box(panel).left - left)).toBeLessThanOrEqual(1);
  expect(box(panel).top).toBe(0);
  const browser = root.querySelector("till-menu-browser")!;
  const picker = box(browser.querySelector("till-menu-switcher")!);
  const searchRow = browser.shadowRoot!.querySelector('[data-region="search"]')!;
  const search = box(searchRow);
  expect(picker.bottom).toBeLessThanOrEqual(search.top);
  expect(Math.abs(picker.left - search.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(picker.right - search.right)).toBeLessThanOrEqual(1);
  const input = box(searchRow.querySelector("wt-input")!);
  const filter = box(
    browser.querySelector("till-diet-filter")!.shadowRoot!.querySelector("[data-filter-open]")!,
  );
  expect(filter.width).toBe(44);
  expect(filter.height).toBe(44);
  expect(Math.abs(filter.top - input.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(filter.bottom - input.bottom)).toBeLessThanOrEqual(1);
  expect(filter.left).toBeGreaterThanOrEqual(input.right);
  expect(filter.right).toBeLessThanOrEqual(search.right + 1);
});

it.each(["merge", "move-bill"])(
  "%s keeps Back above a scrollable list and fits the order at both widths",
  async (action) => {
    await pageAt(1024, 600);
    const { root } = await openAction(action);

    const panel = root.querySelector<HTMLElement>("[data-action-panel]")!;
    const bounds = () => {
      const { left, top, right, bottom } = box(panel.shadowRoot?.querySelector("dialog") ?? panel);
      return [left, top, right, bottom].map(Math.round);
    };
    const orderLeft = Math.round(box(root.querySelector("[data-draft-pane]")!).left);
    expect(orderLeft).toBeGreaterThan(0);
    await expect.poll(bounds).toEqual([orderLeft, 0, 1024, 600]);
    const browser = root.querySelector("till-menu-browser")!;
    const picker = box(browser.querySelector("till-menu-switcher")!);
    const search = box(browser.shadowRoot!.querySelector('[data-region="search"]')!);
    expect(picker.bottom).toBeLessThanOrEqual(search.top);
    expect(Math.abs(picker.left - search.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(picker.right - search.right)).toBeLessThanOrEqual(1);

    const body = panel
      .querySelector("wt-full-screen-panel")!
      .shadowRoot!.querySelector('[part="body"]')!;
    const back = panelBackButton(panel.querySelector<HTMLElement>("[data-action-back]")!);
    body.scrollTop = body.scrollHeight;
    expect(body.scrollTop).toBeGreaterThan(0);
    expect(box(back).top).toBeGreaterThanOrEqual(0);
    expect(box(back).bottom).toBeLessThanOrEqual(600);

    await pageAt(390, 844);
    await expect.poll(bounds).toEqual([0, 0, 390, 844]);
    await userEvent.click(back);
    await expect.poll(() => root.querySelector("[data-action-panel]")).toBeNull();
    expect(root.activeElement).toBe(root.querySelector("[data-menu-sheet]"));
  },
);

it("Name fills a phone and follows the order column when the till widens", async () => {
  await pageAt(390, 844);
  const { el, root, trigger } = await openAction("name-bill");
  const editor = root.querySelector("till-bill-name-dialog")!;
  await editor.updateComplete;
  const dialog = editor.shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  const native = dialog.shadowRoot!.querySelector("dialog")!;
  const bounds = () => {
    const { left, top, right, bottom } = box(native);
    return [left, top, right, bottom].map(Math.round);
  };
  expect(bounds()).toEqual([0, 0, 390, 844]);

  await pageAt(1180, 820);
  await resized(el);
  const orderLeft = Math.round(box(root.querySelector("[data-draft-pane]")!).left);
  expect(orderLeft).toBeGreaterThan(0);
  await expect.poll(bounds).toEqual([orderLeft, 0, 1180, 820]);

  const back = panelBackButton(editor.shadowRoot!.querySelector("wt-top-bar")!);
  await expect.element(back).toHaveAccessibleName("Back");
  const closed = new Promise<void>((resolve) =>
    editor.addEventListener("bill-name-cancel", () => resolve(), { once: true }),
  );
  await userEvent.click(back);
  await closed;
  await el.updateComplete;
  expect(root.querySelector("till-bill-name-dialog")).toBeNull();
  expect(trigger.getRootNode()).toHaveProperty("activeElement", trigger);
});

describe("the menu box's cover on a till", () => {
  const paid: TabLine = {
    changesAfterSending: null,
    stationId: null,
    movable: false,
    id: "line-1",
    groupId: null,
    lineNo: 1,
    productId: "p0",
    name: "Ham croquettes",
    quantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "10.00",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: null,
    note: null,
    listId: null,
    menuItemId: null,
    parentProductId: null,
  };
  const column = (root: ShadowRoot) => root.querySelector<HTMLElement>("[data-browsing]")!;
  /** The bottom of the stand-in drill box's padding box: where what it shows ends. */
  const shownBottom = (host: HTMLElement) => box(host).top + host.clientTop + host.clientHeight;

  async function tillAt(
    width: number,
    height: number,
    offered = products,
    offers = menus,
    more: Partial<TillTableOrderScreen> = {},
  ) {
    await pageAt(width, height);
    const party = { ...switcherParty, tableIds: ["t1"] };
    const { el, host } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
      products: offered,
      menus: offers,
      lines: [paid],
      orderId: "wo-1",
      draftStore: new DraftStore(),
      party,
      bills: [partyBill("wo-1", 1, "10.00")],
      ...more,
    });
    standInDrill(host);
    await resized(el);
    await leaveMenuSheet(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-menu-sheet]")).toBeNull();
    return { el, root, host };
  }

  /** From 6 under the box down to where the screen's scroll box stops showing, across the menu
   * column, whatever the column's own height. */
  const expectCoverToFoot = (root: ShadowRoot, host: HTMLElement) =>
    expectCoverUnderBox(root, column(root), Math.min(shownBottom(host), window.innerHeight));

  it.each([
    [1280, 800],
    [800, 1280],
  ])(
    "at %i × %i it dims the menu column's side from 6 under the box to the foot of the screen",
    async (w, h) => {
      const { el, root, host } = await tillAt(w, h);
      const pay = root.querySelector<HTMLElement>("[data-pay-sheet]")!;
      pay.scrollIntoView({ block: "nearest" });
      expect(isShown(menuCoverOf(root))).toBe(false);
      await openMenuBox(menuSwitcherOf(root));
      await el.updateComplete;
      // Three tiles: the column ends well above the window's foot.
      expect(box(column(root)).bottom).toBeLessThan(h - 100);
      // The stand-in drill box fills the window, so what it shows ends at the window's foot.
      expect(shownBottom(host)).toBe(h);
      expectCoverToFoot(root, host);
      // The order beside it is not dimmed: Pay is under the clear layer, not the cover.
      expect(hitAt(pay)).toBe(menuClearOf(root));
      expect(getComputedStyle(menuClearOf(root)!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    },
  );

  it("a tap on Pay while the panel is open only closes the panel", async () => {
    const { el, root } = await tillAt(1280, 800);
    const asked: unknown[] = [];
    el.addEventListener("bill-pay", (event) => asked.push((event as CustomEvent).detail));
    el.addEventListener("pay-presented", (event) => asked.push((event as CustomEvent).detail));
    const pay = root.querySelector<HTMLElement>("[data-pay-sheet]")!;
    pay.scrollIntoView({ block: "nearest" });
    await openMenuBox(menuSwitcherOf(root));
    await el.updateComplete;
    expect(hitAt(pay)).toBe(menuClearOf(root));
    await userEvent.click(pay, { force: true });
    await vi.waitFor(() => expect(menuBoxIsOpen(menuSwitcherOf(root))).toBe(false));
    await vi.waitFor(() => expect(isShown(menuClearOf(root))).toBe(false));
    expect(isShown(menuCoverOf(root))).toBe(false);
    await resized(el);
    expect(asked).toEqual([]);
    // With the panel closed, the same tap opens Pay's screen.
    await userEvent.click(pay);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
  });

  it("in the till's shell, a tap on the header's Floor tab while the panel is open only closes the panel", async () => {
    await pageAt(1280, 800);
    const el = document.createElement("till-table-order-screen") as TillTableOrderScreen;
    Object.assign(el, {
      products,
      menus,
      lines: [paid],
      orderId: "wo-1",
      draftStore: new DraftStore(),
      party: { ...switcherParty, tableIds: ["t1"] },
      bills: [partyBill("wo-1", 1, "10.00")],
    });
    const { shell, notice, floorTab: found } = await inTillShell(el, "drill");
    const floorTab = found!;
    await resized(el);
    await leaveMenuSheet(el);
    expect(el.shadowRoot!.querySelector("[data-menu-sheet]")).toBeNull();
    const asked: Event[] = [];
    shell.addEventListener("screen-select", (event) => asked.push(event));
    const switcher = menuSwitcherOf(el);
    await openMenuBox(switcher);
    await el.updateComplete;
    expect(hitAt(notice)).toBe(menuClearOutsideOf(el));
    expect(hitAt(floorTab)).toBe(menuClearOutsideOf(el));
    await userEvent.click(floorTab, { force: true });
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(menuClearOutsideOf(el))).toBe(false));
    await resized(el);
    expect(asked).toEqual([]);
    // With the panel closed, the same tap reaches the Floor tab.
    await userEvent.click(floorTab);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
  });

  it("in the till's shell, going to the loading view and back while the panel is open takes the cover and clear layers away", async () => {
    await pageAt(1280, 800);
    const el = document.createElement("till-table-order-screen") as TillTableOrderScreen;
    Object.assign(el, {
      products,
      menus,
      lines: [paid],
      orderId: "wo-1",
      draftStore: new DraftStore(),
      party: { ...switcherParty, tableIds: ["t1"] },
      bills: [partyBill("wo-1", 1, "10.00")],
    });
    const { shell, floorTab: found } = await inTillShell(el, "drill");
    const floorTab = found!;
    await resized(el);
    await leaveMenuSheet(el);
    const asked: Event[] = [];
    shell.addEventListener("screen-select", (event) => asked.push(event));
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    expect(isShown(menuClearOutsideOf(el))).toBe(true);
    el.loading = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-menu-area]")).toBeNull();
    el.loading = false;
    await resized(el);
    expect(isShown(menuCoverOf(el))).toBe(false);
    expect(isShown(menuClearOf(el))).toBe(false);
    expect(isShown(menuClearOutsideOf(el))).toBe(false);
    await userEvent.click(floorTab);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
  });

  it("moves the cover down with the box when a notice arrives while the panel is open", async () => {
    const { el, root, host } = await tillAt(1280, 800);
    await openMenuBox(menuSwitcherOf(root));
    await el.updateComplete;
    const [boxBefore, coverBefore] = [box(menuBox(menuSwitcherOf(root))), box(menuCoverOf(root)!)];
    el.billGone = "Bill 3 was paid on another device";
    await el.updateComplete;
    const moved = box(menuBox(menuSwitcherOf(root))).top - boxBefore.top;
    expect(moved).toBeGreaterThan(0);
    expect(menuBoxIsOpen(menuSwitcherOf(root))).toBe(true);
    expect(box(menuCoverOf(root)!).top - coverBefore.top).toBeCloseTo(moved, 1);
    expectCoverToFoot(root, host);
  });

  it("with no menu on, the cover still runs from under the box to the foot of the screen", async () => {
    const { el, root, host } = await tillAt(1280, 800, products, menus, {
      service: {
        open: false,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      departmentName: "Restaurant",
    });
    expect(root.querySelector("till-menu-browser")).toBeNull();
    await openMenuBox(menuSwitcherOf(root));
    await el.updateComplete;
    // The column ends at the box.
    expect(box(column(root)).bottom - box(menuBox(menuSwitcherOf(root))).bottom).toBeLessThan(20);
    expect(shownBottom(host)).toBe(800);
    expectCoverToFoot(root, host);
  });

  // "auto": the screen's scroll box runs below the window; "visible": nothing around the screen
  // clips it, so the page scrolls.
  it.each(["auto", "visible"])(
    "never runs the cover past the window when the screen is taller, overflow %s",
    async (overflowY) => {
      const { el, root, host } = await tillAt(1280, 800);
      Object.assign(host.style, {
        position: "absolute",
        inset: "0 0 auto",
        height: "1400px",
        overflowY,
      });
      await resized(el);
      await openMenuBox(menuSwitcherOf(root));
      await el.updateComplete;
      expect(shownBottom(host)).toBeGreaterThan(800);
      expect(box(menuCoverOf(root)!).bottom).toBeCloseTo(800, 1);
      expectCoverToFoot(root, host);
    },
  );

  /** A till whose menu column runs past the window, so the screen's scroll box scrolls, with the
   * menu box's panel open. */
  async function tallTillOpened() {
    const tapas = Array.from({ length: 80 }, (_, n) => ({
      ...beer,
      id: `tapa-${n}`,
      menuItemId: `offer-tapa-${n}`,
      name: `Tapa ${n}`,
    }));
    const { el, root, host } = await tillAt(
      1280,
      800,
      tapas,
      menuOf(tapas, () => "Tapas"),
    );
    const browser = root.querySelector("till-menu-browser")!;
    browser.shadowRoot!.querySelector<HTMLElement>('wt-button[data-kind="section"]')!.click();
    await resized(el);
    expect(host.scrollHeight).toBeGreaterThan(host.clientHeight);
    const switcher = menuSwitcherOf(root);
    await openMenuBox(switcher);
    expect(isShown(menuCoverOf(root))).toBe(true);
    return { root, host, switcher };
  }

  it("scrolling the screen closes the panel and takes the cover away", async () => {
    const { root, host, switcher } = await tallTillOpened();
    host.scrollTop += 40;
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(menuCoverOf(root))).toBe(false));
    expect(isShown(menuClearOf(root))).toBe(false);
  });

  it("a wheel turned over the order while the panel is open scrolls the screen", async () => {
    const { root, host } = await tallTillOpened();
    const order = root.querySelector<HTMLElement>("[data-pay-sheet]")!;
    expect(box(order).left).toBeGreaterThan(box(menuCoverOf(root)!).right);
    // Over the order's side, clear of the cover, at the window's middle.
    const spot = document.createElement("div");
    spot.id = "wheel-spot";
    Object.assign(spot.style, {
      position: "fixed",
      left: `${box(order).left}px`,
      top: "390px",
      width: "20px",
      height: "20px",
      pointerEvents: "none",
    });
    document.body.append(spot);
    expect(hitAt(spot)).toBe(menuClearOf(root));
    const before = host.scrollTop;
    try {
      await commands.mouseDrag(["#wheel-spot"], { wheel: { after: 0, deltaY: 200 } });
    } finally {
      spot.remove();
    }
    expect(host.scrollTop).toBeGreaterThan(before);
  });

  it("a touch on the cover closes the panel, and a swipe over it scrolls the screen by the browser's own scroll", async () => {
    const { root, host } = await tallTillOpened();
    expect(getComputedStyle(menuCoverOf(root)!).touchAction).toBe("auto");
    await expectTouchOverCover(root.host as TillTableOrderScreen, host, { browserScrolls: true });
  });

  it("opening the bill box draws no menu cover", async () => {
    const { el, root } = await tillAt(1280, 800);
    el.party = switcherParty;
    el.bills = [partyBill("wo-1", 1, "10.00"), partyBill("wo-2", 2, "5.00")];
    await el.updateComplete;
    const bills = root.querySelector<WtRowActions>("[data-bill-switcher]")!;
    bills.show();
    await vi.waitFor(() =>
      expect(bills.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true),
    );
    await el.updateComplete;
    expect(isShown(menuCoverOf(root))).toBe(false);
    expect(isShown(menuClearOf(root))).toBe(false);
    expect(isShown(menuClearOutsideOf(root))).toBe(false);
  });
});
