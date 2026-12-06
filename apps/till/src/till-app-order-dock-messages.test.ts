import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { deviceZonesFixture } from "../test/device-zones.js";
import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";
import type { CurrentOrders } from "./api/kitchen-api.js";
import type { TillProduct } from "./api/menu-api.js";
import type { TillApp } from "./till-app.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import { scrollAreaOf } from "./widgets/row-text.js";
import { fill, setLocale, t } from "./i18n/t.js";
import {
  orderBackButton,
  orderScroller,
  resized,
  scrollSettled,
  showView,
  cancelSelecting,
  tickToSelect,
} from "./screens/till-table-order-screen.test-helpers.js";
import { loadPhoneFont, PHONE_FONT, textRects } from "./widgets/test-helpers.js";
import {
  api,
  emit,
  flush,
  floor,
  mountApp,
  openPartyTable,
  shell,
  till,
  tableOrder,
  toFloor,
} from "../test/party-app-fixture.js";

const dish: TillProduct = {
  id: "flan",
  menuItemId: "flan",
  menuId: "cat-default",
  name: "Flan",
  pricingUnit: "each",
  unitPrice: "5.00",
  category: null,
  allergens: null,
};

const orders: CurrentOrders = {
  hasGroups: true,
  nextDisplayNumber: 2,
  retainedCourses: [],
  revision: 3,
  reminder: null,
  groups: [
    {
      id: "g1",
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "fired",
      firedAt: "2026-09-28T19:50:00.000Z",
      remindAt: null,
      sentAt: "2026-09-28T19:50:00.000Z",
      sentBy: "Luis",
      rows: [
        {
          billStatus: "open",
          netAmount: "30.00",
          readyAt: null,
          requestedAt: "2026-09-28T19:50:00.000Z",
          firedAt: "2026-09-28T19:50:00.000Z",
          lineId: "line-1",
          workingOrderId: "wo-4",
          lineNo: 1,
          courseId: null,
          name: "Vino",
          quantity: "2.000",
          unitPrecision: 0,
          servedQuantity: "0.000",
          servedAt: null,
          released: true,
          kitchen: null,
          note: null,
          extras: [],
        },
      ],
    },
  ],
  ungrouped: [],
};

/** What a person's pointer would land on there, through every shadow root. */
function deepestAt(x: number, y: number): Element | null {
  let hit = document.elementFromPoint(x, y);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === hit) break;
    hit = inner;
  }
  return hit;
}

function within(node: Node | null, owner: Element): boolean {
  while (node !== null) {
    if (node === owner) return true;
    node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
  }
  return false;
}

const toast = (el: TillApp, name: "served" | "submitted") =>
  el.shadowRoot!.querySelector<WtToast>(`[data-${name}-toast]`)!;
const toastBox = (el: TillApp, name: "served" | "submitted") =>
  toast(el, name).shadowRoot!.querySelector<HTMLElement>("[part=toast]")!.getBoundingClientRect();
/** Where the floor's message ends with no order open: a tap's height and its padding above the
 * window's foot, or a small space above the floor's controls and the page's padding, whichever is
 * higher (`floorToastStyles`). */
function floorMessageBottom(el: TillApp): number {
  const style = getComputedStyle(toast(el, "submitted"));
  const px = (name: string) => parseFloat(style.getPropertyValue(name));
  expect(px("--wt-order-dock-height")).toBe(0);
  return (
    innerHeight -
    Math.max(
      px("--wt-tap-min") + 2 * px("--wt-space-3"),
      px("--wt-floor-controls-height") + px("--wt-page-padding") + px("--wt-space-2"),
    )
  );
}

describe("A1211 the bottom messages sit above the order's dock", () => {
  it.each([
    [390, 844, "phone-portrait"],
    [844, 390, "phone-portrait"],
    [800, 1280, "phone-portrait"],
    [1024, 768, "till"],
    [1280, 800, "till"],
  ] as const)("at %ix%i the Served message covers none of the dock's buttons", async (...size) => {
    const [width, height, formFactor] = size;
    const oldWidth = innerWidth,
      oldHeight = innerHeight;
    await page.viewport(width, height);
    try {
      const { el, host } = await mountApp({
        getTill: vi.fn().mockResolvedValue(till),
        readCurrentOrders: vi.fn(async () => structuredClone(orders)),
        markServed: vi.fn().mockResolvedValue({ revision: 4 }),
        smallScreen: formFactor === "phone-portrait",
      });
      asPage(host, el);
      // Where the floor's own message sits before any order has lifted it.
      const notice = el as unknown as { submittedNotice: string | null };
      const floorScreen = await toFloor(el);
      notice.submittedNotice = "Sent";
      await expect.poll(() => toast(el, "submitted").open).toBe(true);
      const floorFoot = () =>
        shell(el).shadowRoot!.querySelector(".floor-controls")!.getBoundingClientRect().top;
      // Once the shell has the floor controls' height.
      await expect.poll(() => toastBox(el, "submitted").bottom <= floorFoot()).toBe(true);
      const floorPlace = toastBox(el, "submitted").bottom;
      expect(Math.abs(floorPlace - floorMessageBottom(el))).toBeLessThanOrEqual(1);
      notice.submittedNotice = null;
      await expect.poll(() => toast(el, "submitted").open).toBe(false);
      emit(floorScreen, "open-table", { tableId: "t4", seated: true });
      await flush(el);
      const order = tableOrder(el)!;
      order
        .shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!
        .store.addProduct(dish, "1");
      await flush(el);
      // A ticked row starts selecting: the selection foot takes the foot's place.
      await resized(order);
      expect(order.wide).toBe(width >= 800);
      const dockAtRest = order
        .shadowRoot!.querySelector<HTMLElement>("[data-order-dock]")!
        .getBoundingClientRect();
      expect(dockAtRest.height).toBeGreaterThan(0);
      await tickToSelect(order);
      await flush(el);
      emit(order, "serve-lines", { items: [{ lineId: "line-1", quantity: "1" }] });
      await expect.poll(() => toast(el, "served").open).toBe(true);
      await flush(el);

      const dock = order.shadowRoot!.querySelector<HTMLElement>("[data-order-dock]")!;
      // --wt-space-2 above the dock's top, once the shell has the dock's height the add gave it.
      const sitsAbove = () =>
        expect
          .poll(() =>
            Math.abs(dock.getBoundingClientRect().top - 8 - toastBox(el, "served").bottom),
          )
          .toBeLessThanOrEqual(1);
      const takeTheirTaps = (selectors: string[]) => {
        for (const selector of selectors) {
          const button = order.shadowRoot!.querySelector<HTMLElement>(selector)!;
          const box = button.getBoundingClientRect();
          expect(
            within(deepestAt(box.left + box.width / 2, box.top + box.height / 2), button),
            selector,
          ).toBe(true);
        }
      };
      await sitsAbove();
      takeTheirTaps([
        '[data-draft-action="fire-selected"]',
        "[data-draft-move]",
        "[data-draft-remove]",
      ]);
      // Unticked, selecting ends, the foot is back and the message stays above the dock.
      order.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="0"]')!.click();
      await flush(el);
      expect(order.shadowRoot!.querySelector("[data-selection-foot]")).toBeNull();
      // Selecting over, the dock is back to its height and place before the tick.
      const dockAfter = dock.getBoundingClientRect();
      expect(Math.abs(dockAfter.height - dockAtRest.height)).toBeLessThanOrEqual(1);
      expect(Math.abs(dockAfter.top - dockAtRest.top)).toBeLessThanOrEqual(1);
      await sitsAbove();
      takeTheirTaps(['[data-foot="pay"]', '[data-foot="send"]']);

      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      expect(tableOrder(el)).toBeNull();
      expect(el.style.getPropertyValue("--wt-order-dock-height")).toBe("0px");
      // The Served message closes with the order; the floor's own message takes its place.
      notice.submittedNotice = "Sent";
      await expect.poll(() => toast(el, "submitted").open).toBe(true);
      const controls = shell(el).shadowRoot!.querySelector<HTMLElement>(".floor-controls");
      expect(controls).not.toBeNull();
      const floorTop = controls!.getBoundingClientRect().top;
      await expect
        .poll(() => {
          const bottom = toastBox(el, "submitted").bottom;
          return bottom <= floorTop && Math.abs(bottom - floorPlace) <= 1;
        })
        .toBe(true);
      expect(
        Math.abs(toastBox(el, "submitted").bottom - floorMessageBottom(el)),
      ).toBeLessThanOrEqual(1);
    } finally {
      await page.viewport(oldWidth, oldHeight);
    }
  });
});

describe("the table order top bar", () => {
  it.each([
    [390, "phone-portrait", "Floor"],
    [1280, "till", "Floor"],
    [1280, "till", "Counter"],
  ] as const)(
    "on %i (%s), fits the order and returns to %s",
    async (width, formFactor, destination) => {
      const before = [innerWidth, innerHeight] as const;
      await page.viewport(width, width === 390 ? 844 : 800);
      try {
        const { el, host } = await mountApp({
          getTill: vi.fn().mockResolvedValue(till),
          getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(["bar"], ["z1"])),
          smallScreen: formFactor === "phone-portrait",
        });
        asPage(host, el);
        const floorScreen = await toFloor(el);
        const fromCounter = destination === "Counter";
        if (fromCounter) emit(shell(el), "screen-select", { screen: "counter" });
        await flush(el);
        const counter = el.shadowRoot!.querySelector("till-counter-screen");
        emit(fromCounter ? counter! : floorScreen, "open-table", { tableId: "t4", seated: true });
        await flush(el);
        const order = tableOrder(el)!;
        await resized(order);
        const root = order.shadowRoot!;
        const bar = root.querySelector("wt-top-bar")!;
        expect(shell(el).shadowRoot!.querySelector("header.head")).toBeNull();
        expect(root.querySelector("h1")?.textContent ?? null).toBe(
          width === 390 ? null : "Table order",
        );
        const header = bar.getBoundingClientRect();
        const pane = root.querySelector("[data-draft-pane]")!.getBoundingClientRect();
        expect(header.height).toBeCloseTo(56, 0);
        if (width === 390) expect(header.top).toBeCloseTo(0, 0);
        expect(header.left).toBeCloseTo(width === 390 ? 0 : pane.left, 0);
        expect(header.right).toBeCloseTo(width, 0);

        const back = bar.shadowRoot!.querySelector("wt-button")!;
        expect(back.textContent?.trim()).toBe(destination);
        expect(getComputedStyle(back.querySelector('[part="back-label"]')!).fontSize).toBe("15px");
        await userEvent.click(back);
        await expect.poll(() => tableOrder(el)).toBeNull();
        expect(
          fromCounter ? el.shadowRoot!.querySelector("till-counter-screen") : floor(el),
        ).not.toBeNull();
      } finally {
        await page.viewport(...before);
      }
    },
  );
});

it("A1211 at 390x844 with the selection foot, the Undo bar and the Served message up, Undo takes its taps and the message sits above it", async () => {
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  await page.viewport(390, 844);
  try {
    const { el, host } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      readCurrentOrders: vi.fn(async () => structuredClone(orders)),
      markServed: vi.fn().mockResolvedValue({ revision: 4 }),
      smallScreen: true,
    });
    asPage(host, el);
    const order = await openPartyTable(el);
    const store = order.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!.store;
    store.addProduct(dish, "1");
    store.addProduct({ ...dish, id: "pie", menuItemId: "pie", name: "Pie" }, "1");
    await flush(el);
    order.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="0"]')!.click();
    await flush(el);
    order.shadowRoot!.querySelector<HTMLElement>("[data-draft-remove]")!.click();
    await flush(el);
    await tickToSelect(order);
    emit(order, "serve-lines", { items: [{ lineId: "line-1", quantity: "1" }] });
    await expect.poll(() => toast(el, "served").open).toBe(true);
    await flush(el);

    const dock = order.shadowRoot!.querySelector<HTMLElement>("[data-order-dock]")!;
    expect(dock.querySelector("[data-selection-foot]")).not.toBeNull();
    const undo = dock.querySelector<HTMLElement>("[data-undo]")!;
    await expect
      .poll(
        () =>
          toastBox(el, "served").bottom <=
          dock.querySelector("[data-undo-bar]")!.getBoundingClientRect().top,
      )
      .toBe(true);
    const box = undo.getBoundingClientRect();
    expect(within(deepestAt(box.left + box.width / 2, box.top + box.height / 2), undo)).toBe(true);
  } finally {
    await page.viewport(oldWidth, oldHeight);
  }
});

const sentRows = (count: number): CurrentOrders => ({
  ...orders,
  groups: [
    {
      ...orders.groups[0]!,
      rows: Array.from({ length: count }, (_, n) => ({
        ...orders.groups[0]!.rows[0]!,
        lineId: `line-${n + 1}`,
        lineNo: n + 1,
        name: `Dish ${n + 1}`,
      })),
    },
  ],
});

const DRAFT_BUTTONS = [
  "[data-draft-move]",
  "[data-draft-remove]",
  '[data-draft-action="fire-selected"]',
] as const;

/** Text `spacing` a letter wider than the font draws it, as a wider font or a longer word would be. */
function lettersWiderBy(spacing: string): CSSStyleSheet {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`button { letter-spacing: ${spacing}; text-rendering: geometricPrecision; }`);
  return sheet;
}
const widerLetters = lettersWiderBy("0.15em");

describe("on a handheld turned sideways, the order keeps room above its dock", () => {
  let font: FontFace | undefined;

  /** An 844 × 390 handheld showing a draft beside the menu in `locale`, drawn in a phone's font;
   * `withDish` false leaves the New order empty, the table holding only sent dishes. At a `width`
   * under 800 the screen is narrow and shows Order. */
  async function sideways(locale: "en" | "es", withDish = true, width = 844, recorded = false) {
    await page.viewport(width, 390);
    font = await loadPhoneFont();
    const { el, host } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      readCurrentOrders: vi.fn(async () => sentRows(16)),
      smallScreen: true,
    });
    if (recorded) {
      const read = api.readPartyAllergy.bind(api);
      api.readPartyAllergy = vi.fn(
        async (partyId: string, options?: Parameters<typeof read>[1]) => {
          const view = await read(partyId, options);
          return {
            ...view,
            snapshot: {
              ...view.snapshot,
              answer: "allergies" as const,
              guests: [
                { id: "guest", position: 0, who: "Ana", allergens: { milk: {} }, note: null },
              ],
            },
          };
        },
      );
    }
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    const order = await openPartyTable(el);
    if (withDish)
      order
        .shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!
        .store.addProduct(dish, "1");
    setLocale(locale);
    await flush(el);

    // The language change draws the app afresh, and the new screen lays itself out after.
    const docked = width >= 800 ? ".columns .order-dock" : "[data-order-dock]";
    await expect
      .poll(() => tableOrder(el)?.shadowRoot?.querySelector(docked) ?? null)
      .not.toBeNull();
    await resized(tableOrder(el)!);
    expect(tableOrder(el)!.wide).toBe(width >= 800);
    if (width < 800) {
      await showView(tableOrder(el)!, "order", { ifShown: true, scripted: true });
      await resized(tableOrder(el)!);
    }
    const root = tableOrder(el)!.shadowRoot!;
    if (!withDish) return { el, host, root, buttons: [], tops: () => [] };
    // A ticked row starts selecting, and the order may open scrolled; these cases read the order
    // from its top with the selection foot up.
    await tickToSelect(tableOrder(el)!);
    const pane = root.querySelector<HTMLElement>("[data-draft-pane]")!;
    if (tableOrder(el)!.wide) {
      await scrollSettled(pane);
      pane.scrollTop = 0;
      await scrollSettled(pane);
      await resized(tableOrder(el)!);
    }
    expect(root.querySelector('[data-draft-action="fire-selected"]')!.textContent!.trim()).toBe(
      t("table.send_these_one"),
    );
    const buttons = DRAFT_BUTTONS.map((selector) => root.querySelector<HTMLElement>(selector)!);
    const tops = () => buttons.map((button) => button.getBoundingClientRect().top);
    return { el, host, root, buttons, tops };
  }

  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  afterEach(async () => {
    if (font !== undefined) document.fonts.delete(font);
    font = undefined;
    setLocale("en");
    await page.viewport(oldWidth, oldHeight);
  });

  it("A1767: keeps Change for a recorded allergy clear of the foot on Bill 1 of 2", async () => {
    const { el, host, root } = await sideways("en", true, 844, true);
    asPage(host, el);
    const order = tableOrder(el)!;
    await resized(order);
    await expect.poll(() => order.allergyView?.snapshot.answer).toBe("allergies");
    const scroller = order.assignedSlot!.parentElement!;
    const change = root.querySelector<HTMLElement>("[data-allergy-change]")!;
    const dock = root.querySelector<HTMLElement>("[data-order-dock]")!;
    const pane = root.querySelector<HTMLElement>("[data-draft-pane]")!;
    const clearOfTheDock = async () => {
      for (const scrolled of [scroller, pane]) {
        await scrollSettled(scrolled);
        scrolled.scrollTop = 0;
      }
      await resized(order);
      expect([scroller.scrollTop, pane.scrollTop]).toEqual([0, 0]);
      const box = change.getBoundingClientRect();
      expect(box.bottom).toBeLessThanOrEqual(dock.getBoundingClientRect().top);
      expect(
        within(deepestAt(box.left + box.width / 2, box.bottom - 4), change),
        "Change takes a tap near the bottom of the button",
      ).toBe(true);
    };
    // With the dish ticked the selection foot is the dock; Cancel brings back the foot and the
    // bill's controls in the head, and scrolls the ticked dish back into view.
    expect(dock.querySelector("[data-selection-foot]")).not.toBeNull();
    await clearOfTheDock();
    await cancelSelecting(order);
    const bill = root.querySelector(".head-bill-controls")!.textContent!;
    expect(bill).toContain("1 of 2");
    expect(bill).toContain("€19.00");
    await clearOfTheDock();
    await userEvent.click(change);
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-party-allergy-dialog")?.mode)
      .toBe("edit");
  });

  it("opens sideways with the bill controls and the table's Allergies action in reach", async () => {
    const { el, host, root } = await sideways("en", false);
    asPage(host, el);
    const order = tableOrder(el)!;
    await resized(order);
    await expect.poll(() => order.allergyView?.snapshot.answer).toBe("none");
    const scroller = order.assignedSlot!.parentElement!;
    await scrollSettled(scroller);
    expect(root.querySelector("[data-allergy-heading]")).toBeNull();
    const menu = root.querySelector("[data-party-menu]")!;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    const bill = root.querySelector(".head-bill-controls")!;
    expect(bill.textContent).toContain("1 of 2");
    expect(bill.textContent).toContain("€14.00");
    for (const control of bill.children) {
      const box = control.getBoundingClientRect();
      expect(within(deepestAt(box.left + box.width / 2, box.top + box.height / 2), control)).toBe(
        true,
      );
    }
    await userEvent.click(trigger);
    await userEvent.click(menu.querySelector<HTMLElement>('[data-action="allergy"]')!);
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-party-allergy-dialog")?.mode)
      .toBe("edit");
  });

  /** The height of the order's area between the top bar and the dock, narrow. */
  function roomAboveDock(el: TillApp, dock: HTMLElement): number {
    const body = shell(el).shadowRoot!.querySelector<HTMLElement>("main.body")!;
    // While selecting, the selecting header takes the top bar's place.
    const header = tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>(
      "wt-top-bar[data-order-top-bar], wt-selecting-header[open]",
    )!;
    expect(header.checkVisibility()).toBe(true);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    return (
      dock.getBoundingClientRect().top -
      Math.max(header.getBoundingClientRect().bottom, body.getBoundingClientRect().top)
    );
  }

  /** Side by side in a window under 500 px tall, with the order at its top: the order's own pane
   * runs from the column's top to the dock with the column's head as its first part; the space
   * between the head's bottom and the dock is at least one closed sent row's height; the pane is at
   * least 150 px tall, room for an opened one-line sent dish once the head has scrolled away; and
   * the shell's body does not scroll. While selecting, the selecting header takes the top bar's
   * place and the column's head is not drawn, so the pane runs from that header to the dock. */
  function expectWholeRowAboveDock(el: TillApp, root: ShadowRoot, dock: HTMLElement): void {
    const body = shell(el).shadowRoot!.querySelector<HTMLElement>("main.body")!;
    expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight + 1);
    const paneElement = root.querySelector<HTMLElement>("[data-draft-pane]")!;
    const pane = paneElement.getBoundingClientRect();
    expect(paneElement.scrollTop).toBe(0);
    const headElement = root.querySelector(".screen-head")!;
    expect(headElement.parentElement).toBe(paneElement);
    const selecting = root.querySelector("[data-selection-foot]") !== null;
    expect(headElement.checkVisibility()).toBe(!selecting);
    const head = headElement.getBoundingClientRect();
    const selectingHead = root.querySelector("wt-selecting-header[open]")?.getBoundingClientRect();
    expect(selectingHead !== undefined).toBe(selecting);
    const row = root
      .querySelector("till-sent-orders")!
      .shadowRoot!.querySelector("[data-sent-row]")!
      .closest("li")!
      .getBoundingClientRect();
    expect(row.height).toBeGreaterThan(0);
    const [headTop, headBottom] = selectingHead
      ? [selectingHead.bottom, selectingHead.bottom]
      : [head.top, head.bottom];
    expect(Math.abs(pane.top - headTop)).toBeLessThanOrEqual(1);
    expect(Math.abs(dock.getBoundingClientRect().top - pane.bottom)).toBeLessThanOrEqual(1);
    expect(dock.getBoundingClientRect().top - headBottom).toBeGreaterThanOrEqual(row.height);
    // An opened one-line sent dish is 108 px tall.
    expect(pane.height).toBeGreaterThanOrEqual(150);
  }

  it.each(["en", "es"] as const)(
    "in %s the selection foot's bin, Move and Send these share one row, leaving a sent row's room under the order's head and an opened sent dish's once it scrolls away",
    async (locale) => {
      const { el, root, tops } = await sideways(locale);
      const dock = root.querySelector<HTMLElement>("[data-order-dock]")!;
      expect(dock.getBoundingClientRect().height).toBeGreaterThan(0);
      expect(Math.max(...tops()) - Math.min(...tops())).toBeLessThanOrEqual(1);
      expectWholeRowAboveDock(el, root, dock);
    },
  );

  it.each(["en", "es"] as const)(
    "in %s, narrow at 700 × 390 with a dish unsent, Order leaves room above the dock for an opened sent dish",
    async (locale) => {
      const { el, root } = await sideways(locale, true, 700);
      const dock = root.querySelector<HTMLElement>("[data-order-dock]")!;
      expect(root.querySelector("[data-selection-foot]")).not.toBeNull();
      // An opened one-line sent dish is 108 px tall.
      expect(roomAboveDock(el, dock)).toBeGreaterThanOrEqual(150);
    },
  );

  it.each(["en", "es"] as const)(
    "in %s with only sent dishes, the dock is the foot alone, leaving a sent row's room under the order's head and an opened sent dish's once it scrolls away",
    async (locale) => {
      const { el, root } = await sideways(locale, false);
      expect(root.querySelector("[data-selection-foot]")).toBeNull();
      for (const selector of DRAFT_BUTTONS)
        expect(root.querySelector(selector), selector).toBeNull();
      const dock = root.querySelector<HTMLElement>("[data-order-dock]")!;
      expect(dock.querySelector('[data-foot="send"]')).not.toBeNull();
      expectWholeRowAboveDock(el, root, dock);
    },
  );

  it.each(["en", "es"] as const)(
    "in %s, narrow at 700 × 390 with only sent dishes, Order leaves room above the dock for an opened sent dish",
    async (locale) => {
      const { el, root } = await sideways(locale, false, 700);
      expect(root.querySelector("[data-selection-foot]")).toBeNull();
      const dock = root.querySelector<HTMLElement>("[data-order-dock]")!;
      expect(roomAboveDock(el, dock)).toBeGreaterThanOrEqual(150);
    },
  );

  it("in es with letters wider than a phone draws them, the three buttons still share one row, each a whole tap target holding its label", async () => {
    const { root, buttons, tops } = await sideways("es");
    for (const button of buttons) {
      const shadow = button.shadowRoot!;
      shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, lettersWiderBy("0.4em")];
    }
    expect(Math.max(...tops()) - Math.min(...tops())).toBeLessThanOrEqual(1);
    const bar = root.querySelector<HTMLElement>("[data-selection-foot]")!.getBoundingClientRect();
    for (const button of buttons) {
      const box = button.getBoundingClientRect();
      expect(box.right, button.textContent!).toBeLessThanOrEqual(bar.right);
      expect(box.width, button.textContent!).toBeGreaterThanOrEqual(44);
      expect(box.height, button.textContent!).toBeGreaterThanOrEqual(44);
      for (const rect of textRects(button)) {
        expect(rect.left, button.textContent!).toBeGreaterThanOrEqual(box.left);
        expect(rect.right, button.textContent!).toBeLessThanOrEqual(box.right);
      }
    }
  });
});

/** Lays `host` out as `index.html` lays out the page: the window's size, less the page's padding,
 * which is narrower below 40rem. */
function asPage(host: HTMLElement, el: TillApp): void {
  const padding = innerWidth <= 640 ? "8px" : "24px";
  Object.assign(host.style, { position: "fixed", inset: "0", boxSizing: "border-box", padding });
  host.style.setProperty("--wt-page-padding", padding);
  el.style.display = "block";
  el.style.height = "100%";
}

const threeDishes: TillProduct = { ...dish, unitPrice: "15.00" };

describe("on a phone held upright, the foot keeps Menu, Pay and Send on one row", () => {
  let font: FontFace | undefined;
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  afterEach(async () => {
    if (font !== undefined) document.fonts.delete(font);
    font = undefined;
    setLocale("en");
    await page.viewport(oldWidth, oldHeight);
  });

  /** A 390 × 844 phone in `locale`, its Pay at 59.00 and three dishes to send. */
  async function upright(locale: "en" | "es") {
    await page.viewport(390, 844);
    font = await loadPhoneFont();
    const { el, host } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      readCurrentOrders: vi.fn(async () => structuredClone(orders)),
      smallScreen: true,
    });
    asPage(host, el);
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    const order = await openPartyTable(el);
    order
      .shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!
      .store.addProduct(threeDishes, "3");
    setLocale(locale);
    await flush(el);
    await expect
      .poll(() => tableOrder(el)?.shadowRoot?.querySelector('[data-foot="send"]') ?? null)
      .not.toBeNull();
    await resized(tableOrder(el)!);
    const root = tableOrder(el)!.shadowRoot!;
    const buttons = (["menu", "pay", "send"] as const).map((kind) =>
      root.querySelector<HTMLElement>(`[data-order-foot-bar] [data-foot="${kind}"]`)!,
    );
    const words = buttons.map((button) => button.textContent!.replace(/\s+/g, " ").trim());
    expect(words).toEqual(
      locale === "en" ? ["Menu", "Pay €59.00", "Send 3"] : ["Carta", "Cobrar 59,00 €", "Enviar 3"],
    );
    const tops = () => buttons.map((button) => button.getBoundingClientRect().top);
    return { root, buttons, tops, order: tableOrder(el)! };
  }

  it.each(["en", "es"] as const)(
    "in %s, each label whole on one line, in the frame's 16 px text",
    async (locale) => {
      const { buttons, tops } = await upright(locale);
      expect(Math.max(...tops()) - Math.min(...tops())).toBeLessThanOrEqual(1);
      for (const button of buttons) {
        const label = button.textContent!.trim();
        expect(new Set(textRects(button).map((rect) => rect.top)).size, label).toBe(1);
        expect(getComputedStyle(button.shadowRoot!.querySelector("button")!).fontSize, label).toBe(
          "16px",
        );
      }
    },
  );

  it.each(["en", "es"] as const)(
    "in %s, Pay's word and its amount stand 8 px apart, as the frames draw them",
    async (locale) => {
      const { buttons } = await upright(locale);
      const pay = buttons[1]!;
      const amount = pay.querySelector<HTMLElement>(".foot-amount")!;
      const word = t("action.pay");
      const walker = document.createTreeWalker(pay, NodeFilter.SHOW_TEXT);
      let text: Text | null = null;
      while (walker.nextNode())
        if (walker.currentNode.textContent!.includes(word)) text = walker.currentNode as Text;
      const range = document.createRange();
      const start = text!.textContent!.indexOf(word);
      range.setStart(text!, start);
      range.setEnd(text!, start + word.length);
      const gap = amount.getBoundingClientRect().left - range.getBoundingClientRect().right;
      expect(gap).toBeGreaterThan(7.5);
      expect(gap).toBeLessThan(8.5);
    },
  );

  it.each(["en", "es"] as const)(
    "in %s with a new dish selected, the bin, Move and Send these share one row, equally tall, at the frame's 52 px foot height",
    async (locale) => {
      const { root, order } = await upright(locale);
      await tickToSelect(order);
      const draft = DRAFT_BUTTONS.map((selector) => root.querySelector<HTMLElement>(selector)!);
      const boxes = draft.map((button) => button.getBoundingClientRect());
      const bar = root.querySelector<HTMLElement>("[data-selection-foot]")!.getBoundingClientRect();
      expect(Math.max(...boxes.map((b) => b.top)) - Math.min(...boxes.map((b) => b.top))).toBe(0);
      for (const [n, box] of boxes.entries()) {
        const label = draft[n]!.textContent!.trim() || draft[n]!.getAttribute("aria-label")!;
        // Frame bi draws the selection foot's buttons, the bin included, 52 px tall.
        expect(box.height, label).toBeCloseTo(52, 0);
        expect(box.right, label).toBeLessThanOrEqual(bar.right);
        // The bin is an icon with its words in its label; the others hold theirs on one line.
        if (draft[n]!.hasAttribute("data-selected-bin")) {
          expect(draft[n]!.textContent!.trim(), label).toBe("");
          // The one row ticked holds three dishes.
          expect(label).toBe(fill(t("table.remove_selected"), { n: "3" }));
        } else expect(new Set(textRects(draft[n]!).map((rect) => rect.top)).size, label).toBe(1);
        expect(getComputedStyle(draft[n]!.shadowRoot!.querySelector("button")!).fontSize).toBe(
          getComputedStyle(draft[0]!.shadowRoot!.querySelector("button")!).fontSize,
        );
      }
    },
  );

  it("in es with letters wider than a phone draws them, the three still share one row, each a whole tap target holding its label", async () => {
    const { root, buttons, tops } = await upright("es");
    for (const button of buttons) {
      const shadow = button.shadowRoot!;
      shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, widerLetters];
    }
    expect(Math.max(...tops()) - Math.min(...tops())).toBeLessThanOrEqual(1);
    const bar = root.querySelector<HTMLElement>("[data-order-foot-bar]")!.getBoundingClientRect();
    for (const button of buttons) {
      const box = button.getBoundingClientRect();
      const label = button.textContent!.trim();
      expect(box.right, label).toBeLessThanOrEqual(bar.right);
      expect(box.width, label).toBeGreaterThanOrEqual(44);
      expect(box.height, label).toBeGreaterThanOrEqual(44);
      for (const rect of textRects(button)) {
        expect(rect.left, label).toBeGreaterThanOrEqual(box.left);
        expect(rect.right, label).toBeLessThanOrEqual(box.right);
        expect(rect.bottom, label).toBeLessThanOrEqual(box.bottom);
      }
    }
  });
});

describe("the order's dock reaches the window's edges", () => {
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  afterEach(async () => {
    await page.viewport(oldWidth, oldHeight);
  });

  // A handheld shows the order as a tab of the shell; a till opens it over the tab.
  it("shows Back when a handheld opens an order with twelve sent dishes", async () => {
    await page.viewport(390, 844);
    const { el, host } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      readCurrentOrders: vi.fn(async () => sentRows(12)),
      smallScreen: true,
    });
    asPage(host, el);
    const order = await openPartyTable(el);
    await resized(order);
    expect(orderRows(order)).toHaveLength(12);
    expect(orderBackIsReachable(order)).toBe(true);
  });

  it("keeps the menu search available while staff read the end of a long till order", async () => {
    await page.viewport(1280, 800);
    const { el, host } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      readCurrentOrders: vi.fn(async () => sentRows(30)),
    });
    asPage(host, el);
    const order = await openPartyTable(el);
    await resized(order);
    const rows = orderRows(order);
    expect(rows).toHaveLength(30);
    const scroller = scrollAreaOf(rows[0]!) as HTMLElement;
    scroller.scrollTop = scroller.scrollHeight;
    await resized(order);
    expect(scroller.scrollTop).toBeGreaterThan(0);

    const search = order
      .shadowRoot!.querySelector("till-menu-browser")!
      .shadowRoot!.querySelector('wt-input[name="menu-search"]')!;
    const box = search.getBoundingClientRect();
    expect(within(deepestAt(box.left + box.width / 2, box.top + box.height / 2), search)).toBe(
      true,
    );
  });

  it("keeps a sent dish's name below Back when opening its long note", async () => {
    await page.viewport(844, 390);
    const current = sentRows(12);
    current.groups[0]!.rows[0]!.note = "Please keep the dressing on the side. ".repeat(28);
    const { el, host } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      readCurrentOrders: vi.fn(async () => current),
      smallScreen: true,
    });
    asPage(host, el);
    const order = await openPartyTable(el);
    await resized(order);
    const header = order.shadowRoot!.querySelector("[data-order-top-bar]")!;
    const scroller = order.assignedSlot!.parentElement!;
    const row = orderRows(order).find((button) => button.textContent?.includes("dressing"))!;
    const name = row.querySelector(".row-name")!;
    scroller.scrollTop +=
      name.getBoundingClientRect().top - header.getBoundingClientRect().bottom - 12;

    await userEvent.click(name);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    await scrollSettled(scroller);
    expect(name.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      header.getBoundingClientRect().bottom - 0.5,
    );
  });

  it.each([
    [390, 844, "phone-portrait"],
    [844, 390, "phone-portrait"],
    [800, 1280, "phone-portrait"],
    [1280, 800, "till"],
  ] as const)(
    "at %i × %i (%s), at the bottom and the sides narrow, and at the bottom and the end beside the menu",
    async (width, height, formFactor) => {
      await page.viewport(width, height);
      const { el, host } = await mountApp({
        getTill: vi.fn().mockResolvedValue(till),
        readCurrentOrders: vi.fn(async () => sentRows(30)),
        smallScreen: formFactor === "phone-portrait",
      });
      asPage(host, el);
      const order = await openPartyTable(el);
      order
        .shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!
        .store.addProduct(dish, "1");
      await flush(el);
      // A ticked row starts selecting: the selection foot is the dock.
      await resized(order);
      expect(order.wide).toBe(width >= 800);
      await tickToSelect(order);
      await resized(order);
      const dock = order.shadowRoot!.querySelector<HTMLElement>("[data-order-dock]")!;
      const outer = order.assignedSlot!.parentElement!;
      // Side by side the order scrolls in its own pane, and the shell's box does not scroll.
      const scroller = orderScroller(order, outer);
      expect(scroller === outer).toBe(width < 800);
      if (width >= 800) expect(outer.scrollHeight).toBeLessThanOrEqual(outer.clientHeight + 1);
      for (const top of [0, scroller.scrollHeight]) {
        scroller.scrollTop = top;
        await resized(order);
        const box = dock.getBoundingClientRect();
        expect(
          Math.abs(box.bottom - innerHeight),
          `bottom, scrolled to ${top}`,
        ).toBeLessThanOrEqual(1);
        expect(Math.abs(box.right - innerWidth), `end, scrolled to ${top}`).toBeLessThanOrEqual(1);
        if (width < 800) expect(box.left, `start, scrolled to ${top}`).toBeLessThanOrEqual(0.5);
        else {
          const pane = order
            .shadowRoot!.querySelector("[data-draft-pane]")!
            .getBoundingClientRect();
          expect(Math.abs(box.left - pane.left)).toBeLessThanOrEqual(1);
          expect(Math.abs(pane.right - innerWidth)).toBeLessThanOrEqual(1);
          // The selection foot's buttons end where the column's own content does; the foot pads
          // its buttons inside its own shadow root, so its last button marks where they end.
          const paneNode = order.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
          const columnEnd = pane.right - parseFloat(getComputedStyle(paneNode).paddingRight);
          const send = order
            .shadowRoot!.querySelector('[data-selection-foot] [data-draft-action="fire-selected"]')!
            .getBoundingClientRect();
          expect(Math.abs(send.right - columnEnd), "Send these' end").toBeLessThanOrEqual(0.5);
          // The column's surface runs on into the dock, with no band of the page between.
          expect(pane.bottom, `column's foot, scrolled to ${top}`).toBeGreaterThanOrEqual(
            box.top - 0.5,
          );
        }
      }
      expect(scroller.scrollTop).toBeGreaterThan(0);
      // While selecting, the selecting header's Cancel holds Back's place at the end of the order;
      // Cancel brings Back back.
      const cancel = order
        .shadowRoot!.querySelector("wt-selecting-header")!
        .shadowRoot!.querySelector<HTMLElement>("wt-button")!;
      const cancelBox = cancel.getBoundingClientRect();
      expect(
        within(
          deepestAt(cancelBox.left + cancelBox.width / 2, cancelBox.top + cancelBox.height / 2),
          cancel,
        ),
        "Cancel is in reach at the end of the order",
      ).toBe(true);
      await cancelSelecting(order);
      scroller.scrollTop = scroller.scrollHeight;
      await resized(order);
      expect(scroller.scrollTop).toBeGreaterThan(0);
      expect(orderBackIsReachable(order), "Back is in reach at the end of the order").toBe(true);
      expect(shell(el).getAttribute("data-order-edge")).toBe(
        formFactor === "till" ? "drill" : "body",
      );
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      expect(tableOrder(el)).toBeNull();
      expect(shell(el).hasAttribute("data-order-edge")).toBe(false);
    },
  );
});

function orderBackIsReachable(order: NonNullable<ReturnType<typeof tableOrder>>): boolean {
  const back = orderBackButton(order);
  const box = back.getBoundingClientRect();
  const control = (back.getRootNode() as ShadowRoot).host;
  return within(deepestAt(box.left + box.width / 2, box.top + box.height / 2), control);
}

/** The order's rows as drawn, the sent ones and then the New order's, through the shadow roots that
 * draw them. */
function orderRows(order: HTMLElement): HTMLElement[] {
  const root = order.shadowRoot!;
  const inside = (host: string, row: string) =>
    [...root.querySelectorAll(host)].flatMap((each) => [
      ...each.shadowRoot!.querySelectorAll<HTMLElement>(row),
    ]);
  return [
    ...inside("till-sent-orders", "[data-sent-row]"),
    ...inside("till-basket", "[data-draft-row]"),
  ];
}

describe("the order's last dish scrolls clear of its dock", () => {
  let font: FontFace | undefined;
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  afterEach(async () => {
    if (font !== undefined) document.fonts.delete(font);
    font = undefined;
    setLocale("en");
    await page.viewport(oldWidth, oldHeight);
  });

  // Nothing is ticked, so the dock holds no selection foot, whether the dish is sent or not.
  it.each([
    [844, 390, "phone-portrait", "en", "unsent"],
    [844, 390, "phone-portrait", "es", "unsent"],
    [844, 390, "phone-portrait", "en", "sent"],
    [844, 390, "phone-portrait", "es", "sent"],
    [390, 844, "phone-portrait", "en", "unsent"],
    [800, 1280, "phone-portrait", "en", "unsent"],
    [1280, 800, "till", "en", "unsent"],
  ] as const)(
    "at %i × %i (%s) in %s with one %s dish, the dish's row shows whole above the dock",
    async (width, height, formFactor, locale, kind) => {
      await page.viewport(width, height);
      font = await loadPhoneFont();
      const { el, host } = await mountApp({
        getTill: vi.fn().mockResolvedValue(till),
        readCurrentOrders: vi.fn(async () => ({
          ...structuredClone(orders),
          groups: kind === "sent" ? structuredClone(orders.groups) : [],
        })),
        smallScreen: formFactor === "phone-portrait",
      });
      asPage(host, el);
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      const opened = await openPartyTable(el);
      if (kind === "unsent")
        opened
          .shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!
          .store.addProduct(dish, "1");
      setLocale(locale);
      await flush(el);
      await expect
        .poll(() => tableOrder(el)?.shadowRoot?.querySelector("[data-order-dock]") ?? null)
        .not.toBeNull();
      const order = tableOrder(el)!;
      await resized(order);
      const root = order.shadowRoot!;
      // The selection foot comes only with a ticked row.
      expect(order.wide).toBe(width >= 800);
      expect(root.querySelector("[data-selection-foot]")).toBeNull();
      const rows = orderRows(order);
      expect(rows).toHaveLength(1);
      const row = rows[0]!;
      const dock = root.querySelector<HTMLElement>("[data-order-dock]")!;
      const scroller = orderScroller(order, order.assignedSlot!.parentElement!);
      expect(scroller === order.assignedSlot!.parentElement).toBe(width < 800);
      const header = root.querySelector<HTMLElementTagNameMap["wt-top-bar"]>(
        "wt-top-bar[data-order-top-bar]",
      )!;

      scroller.scrollTop = scroller.scrollHeight;
      await resized(order);
      expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        dock.getBoundingClientRect().top + 0.5,
      );
      // Back from the end until the row's foot meets the dock's top: the row stands whole between
      // the top bar and the dock.
      scroller.scrollTop = Math.max(
        0,
        scroller.scrollTop + row.getBoundingClientRect().bottom - dock.getBoundingClientRect().top,
      );
      await resized(order);
      const box = row.getBoundingClientRect();
      const top = Math.max(
        header.getBoundingClientRect().bottom,
        scroller.getBoundingClientRect().top,
      );
      expect(box.bottom).toBeLessThanOrEqual(dock.getBoundingClientRect().top + 0.5);
      expect(box.top).toBeGreaterThanOrEqual(top - 0.5);
    },
  );
});

describe("a dish just added shows whole above the dock without scrolling", () => {
  let font: FontFace | undefined;
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  afterEach(async () => {
    if (font !== undefined) document.fonts.delete(font);
    font = undefined;
    setLocale("en");
    await page.viewport(oldWidth, oldHeight);
  });

  const croquettes: TillProduct = {
    ...dish,
    id: "croquettes",
    menuItemId: "croquettes",
    name: "Croquettes",
  };

  // "reading" has sent dishes above and the order scrolled to its top when the dish is added;
  // "second" adds it after a first new dish, with that dish ticked and selecting on.
  it.each([
    [844, 390, "en", "with nothing on it", "empty"],
    [844, 390, "es", "with nothing on it", "empty"],
    [390, 844, "en", "with nothing on it", "empty"],
    [390, 844, "es", "with nothing on it", "empty"],
    [844, 390, "es", "with sixteen sent dishes, read from the top", "reading"],
    [390, 844, "es", "with sixteen sent dishes, read from the top", "reading"],
    [844, 390, "en", "with one new dish already added", "second"],
    [390, 844, "en", "with one new dish already added", "second"],
  ] as const)(
    "at %i × %i in %s on a table %s, the added dish's row ends at or above the dock's top",
    async (width, height, locale, _table, start) => {
      await page.viewport(width, height);
      font = await loadPhoneFont();
      const { el, host } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
        readCurrentOrders: vi.fn(async () =>
          start === "reading" ? sentRows(16) : { ...structuredClone(orders), groups: [] },
        ),
        smallScreen: true,
      });
      asPage(host, el);
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      await openPartyTable(el);
      setLocale(locale);
      await flush(el);
      await expect
        .poll(() => tableOrder(el)?.shadowRoot?.querySelector("till-menu-browser") ?? null)
        .not.toBeNull();
      const order = tableOrder(el)!;
      const store = order.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!.store;
      await resized(order);
      // Side by side the order scrolls in its own column, above the dock.
      const scroller = orderScroller(order, order.assignedSlot!.parentElement!);
      expect(scroller === order.assignedSlot!.parentElement).toBe(width < 800);
      if (start === "second") {
        store.addProduct(croquettes, "1");
        await flush(el);
        // A tick starts selecting: the selection foot is the dock.
        await tickToSelect(order);
        await resized(order);
        await scrollSettled(scroller);
      }
      await resized(order);
      scroller.scrollTop = 0;
      await resized(order);
      // A tap adds from a task of its own; continuing from `resized`'s frame callback instead
      // would add inside a frame, letting that frame measure the dock before the reveal.
      await flush(el);

      store.addProduct(dish, "1");
      await flush(el);
      await resized(order);
      await scrollSettled(scroller);

      const root = order.shadowRoot!;
      const rows = [...root.querySelectorAll("till-basket")].flatMap((basket) => [
        ...basket.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-row]"),
      ]);
      expect(rows).toHaveLength(start === "second" ? 2 : 1);
      const row = rows.find((candidate) => candidate.textContent?.includes(dish.name))!;
      expect(row.checkVisibility()).toBe(true);
      const dock = root.querySelector<HTMLElement>("[data-order-dock]")!;
      expect(dock.querySelector("[data-selection-foot]") !== null).toBe(start === "second");
      // While selecting, the selecting header takes the top bar's place.
      const header = root.querySelector<HTMLElement>(
        start === "second" ? "wt-selecting-header[open]" : "wt-top-bar[data-order-top-bar]",
      )!;
      expect(header.checkVisibility()).toBe(true);
      const box = row.getBoundingClientRect();
      const dockTop = dock.getBoundingClientRect().top;
      expect(box.bottom).toBeLessThanOrEqual(dockTop + 0.5);
      expect(box.top).toBeGreaterThanOrEqual(
        Math.max(header.getBoundingClientRect().bottom, scroller.getBoundingClientRect().top) - 0.5,
      );
      // Reading higher up, the list moves only far enough to show the dish, not to its top: in the
      // order's own column, to `--wt-space-2` above the dock, as the column's other reveals do.
      if (start === "reading") {
        const entryBottom = row.closest(".entry")!.getBoundingClientRect().bottom;
        if (width < 800) expect(entryBottom).toBeGreaterThanOrEqual(dockTop - 1);
        else
          expect(dockTop - entryBottom).toBeCloseTo(
            parseFloat(getComputedStyle(order).getPropertyValue("--wt-space-2")),
            0,
          );
      }
    },
  );
});
