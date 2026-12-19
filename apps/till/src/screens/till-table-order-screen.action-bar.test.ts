import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { endSlide } from "@waitron/ui/src/test-helpers.js";
import { userEvent } from "vitest/browser";
import { expandSentCourse } from "../../test/open-sent-row.js";
import {
  cleanupWidgets,
  distance,
  mountWidget,
  pageAt,
  paintedAt,
  resetPage,
  rgb,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  beer,
  menuOf,
  mount,
  orderScroller,
  resized,
  scrollSettled,
  showView,
  shownView,
  tap,
  tickToSelect,
} from "./till-table-order-screen.test-helpers.js";
import { storedDish } from "./till-table-order-screen.sent-fallback.test-helpers.js";
import {
  footerBalance,
  footerBill,
  footerParty,
} from "./till-table-order-screen.panel-footer.test-helpers.js";
import {
  current,
  currentGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { payUnsent } from "../widgets/refusal-box.test-helpers.js";
import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const dishes = Array.from({ length: 20 }, (_, n) => ({
  ...beer,
  id: `dish-${n}`,
  menuItemId: `offer-dish-${n}`,
  name: `Dish ${n}`,
}));

const longSent = current({
  reminder: null,
  groups: [
    currentGroup(
      "g1",
      1,
      "fired",
      Array.from({ length: 20 }, (_, n) => row(`l-sent-${n}`, `Sent dish ${n}`, "1.000")),
    ),
  ],
  ungrouped: [],
});

/** Mounts the screen in a scroll area shaped like the till shell's body, with `ordered` dishes
 * ordered (every dish unless given). */
async function orderedInWindow(
  width: number,
  height: number,
  over: Partial<TillTableOrderScreen> = {},
  ordered = dishes,
  { tickFirst = false } = {},
) {
  const { el, host } = await mount({ products: dishes, menus: menuOf(dishes), ...over });
  await resizeTestWindow(width);
  host.style.width = `${width}px`;
  host.style.height = `${height}px`;
  host.style.overflowY = "auto";
  await resized(el);
  for (const [n, dish] of ordered.entries()) {
    await tap(el, dish.name);
    // A ticked row starts selecting, so the selection foot is drawn in the foot's place.
    if (n === 0 && tickFirst) await tickToSelect(el);
  }
  return { el, host };
}

async function sentExpanded(el: TillTableOrderScreen): Promise<void> {
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  await expandSentCourse(panel.shadowRoot!.querySelector("wt-course-heading")!);
  expect(panel.shadowRoot!.querySelectorAll("[data-fired-line]")).toHaveLength(20);
  await resized(el);
}

async function linesRendered(el: TillTableOrderScreen): Promise<void> {
  for (const basket of el.shadowRoot!.querySelectorAll<
    HTMLElement & { updateComplete: Promise<unknown> }
  >("till-basket"))
    await basket.updateComplete;
  await resized(el);
}

function expectInside(button: Element, host: HTMLElement): void {
  const box = button.getBoundingClientRect();
  const area = host.getBoundingClientRect();
  expect(box.height).toBeGreaterThan(0);
  expect(box.top).toBeGreaterThanOrEqual(area.top);
  expect(box.bottom).toBeLessThanOrEqual(area.bottom);
}

/** Whether `part` or an ancestor that draws a box is translucent: a `display: contents` element's
 * opacity paints nothing. */
function drawnFaded(part: Element): boolean {
  for (let at: Element | null = part; at !== null; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.display !== "contents" && Number(style.opacity) < 1) return true;
  }
  return false;
}

describe("till-table-order-screen: the unsent order's foot stays in the window", () => {
  it("keeps Send these on screen without scrolling at 1024 × 768 while selecting, with a long order beside the menu", async () => {
    const { el, host } = await orderedInWindow(1024, 768, {}, dishes, { tickFirst: true });
    await linesRendered(el);
    const scroller = orderScroller(el, host);
    expect(scroller).not.toBe(host);
    // The last tap's smooth reveal of the newest line scrolls the order; it ends before the
    // order is put back at its top.
    await scrollSettled(scroller);
    scroller.scrollTop = 0;
    await scrollSettled(scroller);

    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(scroller.scrollTop).toBe(0);
    expect(host.scrollTop).toBe(0);
    expectInside(el.shadowRoot!.querySelector('[data-draft-action="fire-selected"]')!, host);
  });

  it("keeps the foot's Send on screen without scrolling on the phone's Order view, with a long order", async () => {
    const { el, host } = await orderedInWindow(390, 700);
    await showView(el, "order", { scripted: true });
    await linesRendered(el);
    host.scrollTop = 0;

    expect(host.scrollHeight).toBeGreaterThan(host.clientHeight);
    expectInside(el.shadowRoot!.querySelector('[data-draft-action="send-all"]')!, host);
  });

  it("keeps the foot's Send on screen at 1024 × 768 with twenty sent dishes listed above a short order", async () => {
    const { el, host } = await orderedInWindow(
      1024,
      768,
      { currentOrders: longSent },
      dishes.slice(0, 2),
    );
    await sentExpanded(el);
    await linesRendered(el);
    const scroller = orderScroller(el, host);
    expect(scroller).not.toBe(host);
    scroller.scrollTop = 0;

    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(host.scrollTop).toBe(0);
    expectInside(el.shadowRoot!.querySelector('[data-draft-action="send-all"]')!, host);
  });

  it("keeps the foot's Send on screen on the phone's Order view with twenty sent dishes listed above a short order", async () => {
    const { el, host } = await orderedInWindow(
      390,
      700,
      { currentOrders: longSent },
      dishes.slice(0, 2),
    );
    await showView(el, "order", { scripted: true });
    await sentExpanded(el);
    await linesRendered(el);
    host.scrollTop = 0;

    expect(host.scrollHeight).toBeGreaterThan(host.clientHeight);
    expectInside(el.shadowRoot!.querySelector('[data-draft-action="send-all"]')!, host);
  });

  it("shuts and fades the menu and the order, the selection foot included, while a round is being sent", async () => {
    const { el } = await orderedInWindow(
      1024,
      768,
      { currentOrders: longSent },
      dishes.slice(0, 2),
      { tickFirst: true },
    );
    await linesRendered(el);
    const root = el.shadowRoot!;
    const basket = root.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "[data-round-controls] till-basket",
    )!;
    const row = () => basket.shadowRoot!.querySelector<HTMLElement>("button[data-draft-row]")!;
    const menu = root.querySelector("till-menu-browser")!.shadowRoot!;
    const footFaded = (selector: string) =>
      drawnFaded(root.querySelector(selector)!.shadowRoot!.querySelector("button")!);
    const faded = () => [
      ...[
        menu.querySelector("[data-region=search]")!,
        menu.querySelector("[data-menu-content]")!,
        basket,
      ].map(drawnFaded),
      footFaded('[data-draft-action="fire-selected"]'),
      footFaded("[data-draft-move]"),
      footFaded("[data-selected-bin]"),
    ];
    row().focus();
    expect(row().getRootNode()).toHaveProperty("activeElement", row());
    expect(faded()).toEqual([false, false, false, false, false, false]);
    row().blur();

    el.draftStore!.sending = true;
    await el.updateComplete;
    await basket.updateComplete;
    row().focus();

    expect(row().getRootNode()).toHaveProperty("activeElement", null);
    expect(faded()).toEqual([true, true, true, true, true, true]);
  });
});

/**
 * A copy of the shell's region. The `.region` and `.body` styles in `till-shell-styles.ts` hold
 * the scrolling screen, and `.drill` in `shell-edge.ts` overlays it when a case opens it.
 */
async function inShell(height: number) {
  const { el: region } = await mountWidget<HTMLDivElement>("div", {}, "light");
  region.style.cssText = `position: relative; display: flex; flex-direction: column; height: ${height}px`;
  const area = document.createElement("div");
  area.style.cssText = "flex: 1; min-height: 0; overflow: auto";
  const overlay = document.createElement("div");
  overlay.hidden = true;
  // A colour nothing in the bar is painted with, so the painted check cannot pass by accident.
  overlay.style.cssText =
    "position: absolute; inset: 0; overflow: auto; background: var(--wt-color-warning)";
  const screen = document.createElement("till-table-order-screen") as TillTableOrderScreen;
  Object.assign(screen, {
    products: dishes,
    menus: menuOf(dishes),
    lines: [],
    orderId: "wo-4",
    draftStore: new DraftStore(),
  });
  area.append(screen);
  region.append(area, overlay);
  await resized(screen);
  for (const dish of dishes) await tap(screen, dish.name);
  await linesRendered(screen);
  return { screen, area, overlay };
}

describe("till-table-order-screen: the unsent order's foot under the shell's overlay", () => {
  afterEach(resetPage);

  for (const [width, height] of [
    [1024, 768],
    [390, 844],
  ] as const) {
    it(`is drawn under an overlay (${width} px)`, async () => {
      await pageAt(width, height);
      const { screen, area, overlay } = await inShell(height);
      if (width === 390) {
        await showView(screen, "order", { scripted: true });
        // The menu sheet slides away over the foot; read the foot once it has gone.
        const menu = screen.shadowRoot!.querySelector<HTMLElement>("[data-menu-sheet]")!;
        await endSlide(menu.closest<HTMLElement>(".menu-sheet-room")!, menu);
        await linesRendered(screen);
      }
      const sendAll = screen.shadowRoot!.querySelector<HTMLElement>(
        '[data-draft-action="send-all"]',
      )!;
      // The screenshot scrolls the region into view; scrolled first, the point read is still Send's.
      area.parentElement!.scrollIntoView({ block: "start" });
      const box = sendAll.getBoundingClientRect();
      // Inside the button's padding, clear of its words.
      const point = { x: box.left + 4, y: box.top + box.height / 2 };
      // The point read must be on screen, inside the region, or the screenshot has no pixel there.
      expect(box.height).toBeGreaterThan(0);
      expect(point.y).toBeLessThan(area.getBoundingClientRect().bottom);
      const face = rgb(
        getComputedStyle(sendAll.shadowRoot!.querySelector("button")!).backgroundColor,
      );
      const warning = rgb(getComputedStyle(overlay).backgroundColor);
      expect(distance(face, warning)).toBeGreaterThan(40);
      expect(distance(await paintedAt(area.parentElement!, point.x, point.y), face)).toBeLessThan(
        4,
      );

      overlay.hidden = false;
      expect(
        distance(await paintedAt(area.parentElement!, point.x, point.y), warning),
      ).toBeLessThan(4);
      expect(getComputedStyle(screen).isolation).toBe("isolate");
    });
  }
});

/** The basket row of the line added last. */
function newestEntry(el: TillTableOrderScreen): HTMLElement {
  const store = el.draftStore!;
  const index = store.lines.indexOf(store.lastAdded!);
  for (const basket of el.shadowRoot!.querySelectorAll("till-basket")) {
    const entry = basket
      .shadowRoot!.querySelector(`[data-line-detail="${index}"]`)
      ?.closest<HTMLElement>(".entry");
    if (entry) return entry;
  }
  throw new Error(`No row for line ${index}`);
}

function expectClearOfSelectionFoot(el: TillTableOrderScreen, host: HTMLElement): void {
  const line = newestEntry(el).getBoundingClientRect();
  const sendThese = el.shadowRoot!.querySelector('[data-draft-action="fire-selected"]')!;
  const selectionFoot = el
    .shadowRoot!.querySelector("[data-selection-foot]")!
    .getBoundingClientRect();
  const area = host.getBoundingClientRect();
  expect(line.height).toBeGreaterThan(0);
  expect(line.top).toBeGreaterThanOrEqual(area.top);
  expect(line.bottom).toBeLessThanOrEqual(sendThese.getBoundingClientRect().top);
  expect(line.bottom).toBeLessThanOrEqual(selectionFoot.top);
}

describe("till-table-order-screen: a newly added line is not hidden behind the selection foot", () => {
  it("shows the newest line above the selection foot at 1024 × 768 when it is added below the window's foot", async () => {
    const { el, host } = await orderedInWindow(1024, 768, {}, dishes, { tickFirst: true });
    await linesRendered(el);
    const scroller = orderScroller(el, host);
    expect(scroller).not.toBe(host);
    await scrollSettled(scroller);

    expect(scroller.scrollTop).toBeGreaterThan(0);
    expectClearOfSelectionFoot(el, scroller);
  });

  it("shows the newest line above the selection foot after it grows while drawn", async () => {
    const { el, host } = await orderedInWindow(1024, 768, {}, dishes.slice(0, -1), {
      tickFirst: true,
    });
    const selectionFoot = el.shadowRoot!.querySelector<HTMLElement>("[data-selection-foot]")!;
    const before = selectionFoot.getBoundingClientRect().height;
    // Stands in for the foot's buttons growing.
    selectionFoot.style.paddingBlockStart = "60px";
    await resized(el);
    expect(selectionFoot.getBoundingClientRect().height).toBeGreaterThan(before + 50);

    await tap(el, dishes.at(-1)!.name);
    await linesRendered(el);
    const scroller = orderScroller(el, host);
    expect(scroller).not.toBe(host);
    await scrollSettled(scroller);

    expect(scroller.scrollTop).toBeGreaterThan(0);
    expectClearOfSelectionFoot(el, scroller);
  });
});

/** Twenty sent dishes and two unsent on a part-paid bill, scrolled to the top. */
async function longBill(over: Partial<TillTableOrderScreen>) {
  const { el, host } = await orderedInWindow(
    390,
    700,
    {
      currentOrders: longSent,
      fullInvoices: true,
      party: footerParty,
      bills: [
        {
          ...footerBill,
          outstanding: "8.00",
          hasPayments: true,
          invoiceType: "F1",
          recipient: {
            taxId: "B12345674",
            legalName: "Cliente SL",
            address: "Calle Mayor 2, 28013 Madrid, Madrid, España",
            countryCode: "ES",
          },
        },
      ],
      billBalance: footerBalance,
      ...over,
    },
    dishes.slice(0, 2),
  );
  await showView(el, "order");
  await sentExpanded(el);
  await linesRendered(el);
  host.scrollTop = 0;
  await resized(el);
  expect(host.scrollHeight).toBeGreaterThan(host.clientHeight);
  return { el, host };
}

/** The scroll area a 390 × 600 phone leaves under the till's bar, as measured on the running app. */
const shortPhoneArea = 467;

const shortPhoneBill: Partial<TillTableOrderScreen> = {
  currentOrders: longSent,
  party: footerParty,
  bills: [footerBill],
  billBalance: footerBalance,
};

/** As Order opens: the order's top and the first sent heading show above the selection foot. Then,
 * at the top, the middle and the end of the scroll: the bin, Move and Send these are drawn inside
 * the selection foot and end above the window's bottom edge. */
async function expectSelectionFootWhole(el: TillTableOrderScreen, host: HTMLElement) {
  const root = el.shadowRoot!;
  const area = host.getBoundingClientRect();
  const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
  const expectFootButtonsInWindow = (at: string) => {
    const foot = box("[data-selection-foot]");
    expect(foot.bottom, at).toBeLessThanOrEqual(area.bottom + 1);
    for (const part of [
      "[data-selected-bin]",
      "[data-draft-move]",
      '[data-draft-action="fire-selected"]',
    ]) {
      const button = box(part);
      expect(button.height, `${part} ${at}`).toBeGreaterThan(0);
      expect(button.top, `${part} ${at}`).toBeGreaterThanOrEqual(foot.top - 1);
      expect(button.bottom, `${part} ${at}`).toBeLessThanOrEqual(area.bottom + 1);
    }
  };

  expectFootButtonsInWindow("on opening");
  // The sent list can be taller than the window: what must not sit under the foot is where it
  // starts, its first heading with that group's Serve all.
  const firstHeading = root
    .querySelector<TillSentOrders>("till-sent-orders")!
    .shadowRoot!.querySelector("[data-sent-section] wt-course-heading")!
    .getBoundingClientRect();
  const orderTop = box("[data-draft-pane]").top;
  const headerBottom = box("wt-selecting-header").bottom;
  const screenGap = Number.parseFloat(getComputedStyle(root.querySelector(".screen")!).rowGap);
  expect(orderTop + host.scrollTop, "the order starts one screen gap below the header").toBeCloseTo(
    headerBottom + screenGap,
    0,
  );
  expect(firstHeading.height, "first sent heading").toBeGreaterThan(0);
  expect(firstHeading.top, "first sent heading").toBeGreaterThanOrEqual(headerBottom);
  expect(firstHeading.bottom, "first sent heading").toBeLessThanOrEqual(
    box("[data-selection-foot]").top + 1,
  );

  expect(host.scrollHeight).toBeGreaterThan(host.clientHeight);
  const end = host.scrollHeight - host.clientHeight;
  for (const top of [0, Math.round(end / 2), end]) {
    host.scrollTop = top;
    await resized(el);
    expectFootButtonsInWindow(`scrolled to ${top}`);
  }
}

describe("till-table-order-screen: the order foot over a long bill", () => {
  it("on a handheld, the foot sits in the window at the bottom of the dock with Pay, and the rest of the pay section stays outside it, above", async () => {
    const { el, host } = await longBill({ handheld: true });
    const root = el.shadowRoot!;
    const foot = root.querySelector<HTMLElement>("[data-order-foot-bar]")!;
    const box = foot.getBoundingClientRect();
    const area = host.getBoundingClientRect();
    const dock = root.querySelector("[data-order-dock]")!.getBoundingClientRect();

    expect(box.top).toBeGreaterThanOrEqual(area.top);
    expect(Math.abs(dock.bottom - area.bottom)).toBeLessThanOrEqual(1);
    expect(dock.top).toBeLessThanOrEqual(box.top);
    expect(foot.querySelector("[data-pay-sheet]")).not.toBeNull();
    for (const before of ["[data-bill-totals] [data-last]", "[data-bill-received]"]) {
      const part = root.querySelector(before)!;
      expect(part, before).not.toBeNull();
      expect(foot.contains(part), before).toBe(false);
      expect(part.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("on a handheld, the selection foot takes the foot's place at the bottom of the dock", async () => {
    const { el } = await longBill({ handheld: true });
    await tickToSelect(el);
    const dock = el.shadowRoot!.querySelector("[data-order-dock]")!.getBoundingClientRect();
    const selectionFoot = el
      .shadowRoot!.querySelector("[data-selection-foot]")!
      .getBoundingClientRect();

    expect(el.shadowRoot!.querySelector("[data-order-foot-bar]")).toBeNull();
    expect(selectionFoot.height).toBeGreaterThan(0);
    expect(Math.abs(selectionFoot.bottom - dock.bottom)).toBeLessThanOrEqual(1);
  });

  it("on a handheld, the quiet sentence shows in the dock", async () => {
    const { el, host } = await longBill({ handheld: true });
    const root = el.shadowRoot!;
    pastEarlyPress();
    await userEvent.click(root.querySelector<HTMLElement>("[data-pay-sheet]")!);
    const alert = (await payUnsent())!;
    await resized(el);

    expectInside(alert, root.querySelector<HTMLElement>("[data-order-dock]")!);
    expectInside(alert, host);
  });

  it("a till below 800 px draws Pay in the foot, and a handheld drawing the whole tender draws no Pay and keeps the tender in the bill's actions", async () => {
    // Not part-paid, so the till draws the tender rather than Pay the rest.
    const bills = [footerBill];
    for (const over of [
      { handheld: false, bills },
      {
        handheld: true,
        bills,
        paymentConfirmation: {
          tender: { method: "cash" as const, amount: "10.00" },
          outstanding: "10.00",
          guestCount: 3,
        },
      },
    ]) {
      const { el } = await longBill(over);
      const root = el.shadowRoot!;

      expect(
        root.querySelector(
          over.handheld
            ? "[data-bill-actions] till-tender-pay"
            : "[data-order-foot-bar] [data-pay-sheet]",
        ),
        JSON.stringify(over),
      ).not.toBeNull();
      expect(root.querySelectorAll("[data-pay-sheet]"), JSON.stringify(over)).toHaveLength(
        over.handheld ? 0 : 1,
      );
      cleanupWidgets();
    }
  });

  it.each([true, false])(
    "with the New order emptied (handheld: %s), only the foot's Send is left, disabled, and no selection foot",
    async (handheld) => {
      const { el } = await longBill({ handheld });
      await tickToSelect(el);
      const root = el.shadowRoot!;
      expect(root.querySelector("[data-selection-foot] [data-draft-action]")).not.toBeNull();
      el.draftStore!.clear();
      await resized(el);

      const left = [...root.querySelectorAll("[data-draft-action]")];
      expect(left.map((action) => action.getAttribute("data-draft-action"))).toEqual(["send-all"]);
      expect(left[0]!.hasAttribute("disabled")).toBe(true);
      expect(root.querySelector("[data-selection-foot]")).toBeNull();
      expect(root.querySelector("[data-order-foot-bar]")).not.toBeNull();
    },
  );

  it("on a short phone, the selection foot's bin, Move and Send these stay whole, on opening Order and wherever it is scrolled", async () => {
    const { el, host } = await orderedInWindow(
      390,
      shortPhoneArea,
      { handheld: true, ...shortPhoneBill },
      [],
    );
    await showView(el, "menu");
    for (const dish of dishes.slice(0, 3)) await tap(el, dish.name);
    await showView(el, "order");
    await linesRendered(el);

    await sentExpanded(el);
    await tickToSelect(el);
    await expectSelectionFootWhole(el, host);
  });

  it("on a short phone, a table that opens on Order with unsent dishes keeps the selection foot whole", async () => {
    const { el, host } = await mount({
      products: dishes,
      menus: menuOf(dishes),
      handheld: true,
      loading: true,
      ...shortPhoneBill,
    });
    host.style.width = "390px";
    host.style.height = `${shortPhoneArea}px`;
    host.style.overflowY = "auto";
    await resized(el);
    // A New order saved earlier and read back as the table opens, so no dish is newly added.
    const store = el.draftStore!;
    for (const dish of dishes.slice(0, 3)) store.addProduct(dish, "1");
    store.loadFrom("saved-draft", [...store.lines]);
    expect(store.lastAdded).toBeUndefined();
    el.lines = [storedDish];
    el.loading = false;
    await linesRendered(el);
    expect(shownView(el)).toBe("order");

    await sentExpanded(el);
    await tickToSelect(el);
    await expectSelectionFootWhole(el, host);
  });

  it("on a phone, the selection foot is shut and faded while a round is being sent", async () => {
    const { el } = await orderedInWindow(390, 700, { handheld: true }, dishes.slice(0, 2));
    await showView(el, "order");
    await tickToSelect(el);
    const selectionFoot = el.shadowRoot!.querySelector("[data-selection-foot]")!;
    expect(selectionFoot.closest("[data-order-dock]")).not.toBeNull();
    const parts = () =>
      ["[data-selected-bin]", "[data-draft-move]", '[data-draft-action="fire-selected"]'].map(
        (part) => selectionFoot.querySelector<HTMLElementTagNameMap["wt-button"]>(part)!,
      );
    const faded = (button: HTMLElementTagNameMap["wt-button"]) =>
      drawnFaded(button.shadowRoot!.querySelector("button")!);
    expect(parts().map(faded)).toEqual([false, false, false]);
    expect(parts().map((button) => button.disabled)).toEqual([false, false, false]);

    el.draftStore!.sending = true;
    await el.updateComplete;

    expect(parts().map((button) => button.disabled)).toEqual([true, true, true]);
    expect(parts().map(faded)).toEqual([true, true, true]);
  });

  it("the newest line is not hidden behind the selection foot", async () => {
    const { el, host } = await orderedInWindow(390, 700, { handheld: true }, dishes.slice(0, -1));
    await showView(el, "order");
    await linesRendered(el);
    await tickToSelect(el);
    host.scrollTop = 0;
    await resized(el);
    expect(el.shadowRoot!.querySelector("[data-selection-foot]")).not.toBeNull();

    await tap(el, dishes.at(-1)!.name);
    await linesRendered(el);
    await scrollSettled(host);

    expect(host.scrollTop).toBeGreaterThan(0);
    expectClearOfSelectionFoot(el, host);
  });
});
