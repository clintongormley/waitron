import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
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
  hitAtPoint,
  inTillShell,
  isShown,
  menuClearOf,
  menuClearOutsideOf,
  menuCoverOf,
  menuSwitcherOf,
  parkTouch,
  standInDrill,
  wheelAt,
} from "../widgets/menu-cover.test-helpers.js";
import "./till-table-order-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  beer,
  leaveMenuSheet,
  menuOf,
  orderPane,
  resized,
  wideMenuBody,
} from "./till-table-order-screen.test-helpers.js";
import type { OrderLine } from "../state/working-order.js";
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

const heldParty = { ...switcherParty, tableIds: ["t1"] };
/** Table `number`, free or held by `heldParty`. */
const table = (number: number, held = false): TableState => ({
  id: `t${number}`,
  label: `Table ${number}`,
  shortName: `Table ${number}`,
  party: held ? heldParty : null,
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

async function openAction(action: string) {
  const targets = Array.from({ length: 18 }, (_, index) => index + 2);
  const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
    products,
    menus,
    lines: [],
    orderId: "wo-1",
    draftStore: new DraftStore(),
    party: heldParty,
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
      // The stand-in drill box fills the window, so what it shows ends at the window's foot, and
      // the column, three tiles or not, runs down to it.
      expect(shownBottom(host)).toBe(h);
      expect(box(column(root)).bottom).toBeCloseTo(h, 1);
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

  /** A table's screen in the till's shell at 1280 × 800, past the narrow screen's menu sheet. */
  async function tableInShell() {
    await pageAt(1280, 800);
    const el = document.createElement("till-table-order-screen") as TillTableOrderScreen;
    Object.assign(el, {
      products,
      menus,
      lines: [paid],
      orderId: "wo-1",
      draftStore: new DraftStore(),
      party: heldParty,
      tables: [table(1, true)],
      bills: [partyBill("wo-1", 1, "10.00")],
    });
    const { shell, notice, floorTab } = await inTillShell(el, "drill");
    await resized(el);
    await leaveMenuSheet(el);
    expect(el.shadowRoot!.querySelector("[data-menu-sheet]")).toBeNull();
    // A table's screen draws its own way back, so the shell draws no header with a Floor tab.
    expect(floorTab).toBeUndefined();
    const backs: Event[] = [];
    el.addEventListener("back-to-floor", (event) => backs.push(event));
    return { el, shell, notice, backs };
  }

  /** The table's top bar's Back button, drawn afresh with the bar. */
  const backOf = (el: TillTableOrderScreen) =>
    el
      .shadowRoot!.querySelector("[data-order-top-bar]")!
      .shadowRoot!.querySelector<HTMLElement>(".back wt-button")!;

  it("in the till's shell, a tap on the top bar's Back while the panel is open only closes the panel", async () => {
    const { el, notice, backs } = await tableInShell();
    const root = el.shadowRoot!;
    const switcher = menuSwitcherOf(el);
    await openMenuBox(switcher);
    await el.updateComplete;
    // The clear layer paints over the order's top bar: its Back, the table's name and its status.
    const pin = root
      .querySelector("[data-order-top-bar] till-table-status")!
      .shadowRoot!.querySelector(".status-pin")!;
    expect(box(pin).width).toBeGreaterThan(0);
    for (const part of [
      backOf(el),
      root.querySelector("[data-order-top-bar] [data-party-menu]")!,
      pin,
    ])
      expect(hitAt(part)).toBe(menuClearOf(el));
    expect(hitAt(notice)).toBe(menuClearOutsideOf(el));
    await userEvent.click(backOf(el), { force: true });
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(menuClearOf(el))).toBe(false));
    await resized(el);
    expect(backs).toEqual([]);
    expect(el.isConnected).toBe(true);
    // With the panel closed, the same tap goes back to the floor.
    await userEvent.click(backOf(el));
    await vi.waitFor(() => expect(backs).toHaveLength(1));
  });

  it("in the till's shell, going to the loading view and back while the panel is open takes the cover and clear layers away", async () => {
    const { el, backs } = await tableInShell();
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
    await userEvent.click(backOf(el));
    await vi.waitFor(() => expect(backs).toHaveLength(1));
  });

  it("moves the cover down with the box when the period line above it wraps while the panel is open", async () => {
    const { el, root, host } = await tillAt(1280, 800, products, menus, {
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Lunch",
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      receiptEquipment: { id: "p1", name: "Bar printer", available: true },
    });
    await openMenuBox(menuSwitcherOf(root));
    await el.updateComplete;
    const [boxBefore, coverBefore] = [box(menuBox(menuSwitcherOf(root))), box(menuCoverOf(root)!)];
    // The receipt printer drops out, under a name long enough to wrap the line.
    el.receiptEquipment = {
      id: "p1",
      name: "Receipt printer at the far end of the bar, by the terrace door, ".repeat(3),
      available: false,
    };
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
    // The column runs down to the foot with nothing under the box.
    expect(shownBottom(host)).toBe(800);
    expect(box(column(root)).bottom).toBeCloseTo(800, 1);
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

  /** A till whose menu runs past the window, so the menu column's body scrolls, with the menu box's
   * panel open. */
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
    const menu = wideMenuBody(el)!;
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight);
    expect(host.scrollHeight).toBe(host.clientHeight);
    const switcher = menuSwitcherOf(root);
    await openMenuBox(switcher);
    expect(isShown(menuCoverOf(root))).toBe(true);
    return { el, root, menu, switcher };
  }

  /** A till whose New order runs past its pane and whose menu runs past the window, with the menu
   * box's panel open. */
  async function longOrderOpened() {
    const tapas = Array.from({ length: 80 }, (_, n) => ({
      ...beer,
      id: `tapa-${n}`,
      menuItemId: `offer-tapa-${n}`,
      name: `Tapa ${n}`,
    }));
    const draftStore = new DraftStore();
    draftStore.loadFrom(
      draftStore.id,
      tapas
        .slice(0, 30)
        .map((product) => ({ product, quantity: "1", noMerge: true }) as unknown as OrderLine),
    );
    const { el, root } = await tillAt(
      1280,
      800,
      tapas,
      menuOf(tapas, () => "Tapas"),
      { draftStore },
    );
    const browser = root.querySelector("till-menu-browser")!;
    browser.shadowRoot!.querySelector<HTMLElement>('wt-button[data-kind="section"]')!.click();
    await resized(el);
    const pane = orderPane(el);
    const menu = wideMenuBody(el)!;
    expect(pane.scrollHeight).toBeGreaterThan(pane.clientHeight);
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight);
    const switcher = menuSwitcherOf(root);
    await openMenuBox(switcher);
    await el.updateComplete;
    expect(box(pane).left).toBeGreaterThanOrEqual(box(menuCoverOf(root)!).right);
    // The middle of the pane, clear of the cover.
    const at = box(pane);
    const spot = new DOMRect(at.left + at.width / 2 - 10, at.top + at.height / 2 - 10, 20, 20);
    expect(hitAtPoint(spot.x + 10, spot.y + 10)).toBe(menuClearOf(root));
    return { el, root, pane, menu, switcher, spot };
  }

  it("scrolling the menu closes the panel and takes the cover away", async () => {
    const { root, menu, switcher } = await tallTillOpened();
    menu.scrollTop += 40;
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(menuCoverOf(root))).toBe(false));
    expect(isShown(menuClearOf(root))).toBe(false);
  });

  it("a wheel turned over the order while the panel is open closes the panel and scrolls the order", async () => {
    const { root, pane, menu, switcher, spot } = await longOrderOpened();
    const [before, menuAt] = [pane.scrollTop, menu.scrollTop];
    await wheelAt(spot, 200);
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(menuClearOf(root))).toBe(false));
    expect(pane.scrollTop).toBeGreaterThan(before);
    expect(menu.scrollTop).toBe(menuAt);
  });

  it("a wheel turned over Pay while the panel is open closes the panel and scrolls nothing", async () => {
    const { root, pane, menu, switcher } = await longOrderOpened();
    const pay = root.querySelector<HTMLElement>("[data-pay-sheet]")!;
    expect(hitAt(pay)).toBe(menuClearOf(root));
    const [paneAt, menuAt] = [pane.scrollTop, menu.scrollTop];
    await wheelAt(box(pay), 200);
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    expect([pane.scrollTop, menu.scrollTop]).toEqual([paneAt, menuAt]);
  });

  it("a touch on the order while the panel is open only closes the panel, and a swipe there scrolls the order", async () => {
    const { el, root, pane, menu, spot } = await longOrderOpened();
    const menuAt = menu.scrollTop;
    await expectTouchOverCover(el, pane, { layer: menuClearOf(root)!, spot });
    expect(menu.scrollTop).toBe(menuAt);
  });

  it("a wheel turned over the cover closes the panel and scrolls the menu", async () => {
    const { root, menu, switcher } = await tallTillOpened();
    const before = menu.scrollTop;
    await wheelAt(box(menuCoverOf(root)!), 200);
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(menuCoverOf(root))).toBe(false));
    expect(menu.scrollTop).toBeGreaterThan(before);
  });

  it("a touch on the cover closes the panel, and a swipe over it scrolls the menu", async () => {
    const { el, menu } = await tallTillOpened();
    await expectTouchOverCover(el, menu);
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
