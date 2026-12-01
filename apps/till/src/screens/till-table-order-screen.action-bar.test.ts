import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  distance,
  mountWidget,
  pageAt,
  paintedAt,
  resetPage,
  rgb,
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
  tickedForBarWhenWide,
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
  host.style.width = `${width}px`;
  host.style.height = `${height}px`;
  host.style.overflowY = "auto";
  await resized(el);
  for (const [n, dish] of ordered.entries()) {
    await tap(el, dish.name);
    // Side by side the draft bar is drawn once a row is ticked.
    if (n === 0 && tickFirst) await tickedForBarWhenWide(el);
  }
  return { el, host };
}

/** Waits for the sent rows, which list every sent dish above the unsent order. */
async function sentExpanded(el: TillTableOrderScreen): Promise<void> {
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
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

describe("till-table-order-screen: the unsent order's action bar stays in the window", () => {
  it("keeps the foot's Send on screen without scrolling at 1024 × 768, with a long order beside the menu", async () => {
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
    expectInside(el.shadowRoot!.querySelector('[data-draft-action="send-all"]')!, host);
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

  it("shuts and fades the menu and the order, the bar included, while a round is being sent", async () => {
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
    const faded = () =>
      [
        menu.querySelector("[data-region=search]")!,
        menu.querySelector("[data-menu-content]")!,
        basket,
        root.querySelector(".draft-actions")!,
        root.querySelector("[data-draft-move]")!,
      ].map(drawnFaded);
    row().focus();
    expect(row().getRootNode()).toHaveProperty("activeElement", row());
    expect(faded()).toEqual([false, false, false, false, false]);
    row().blur();

    el.draftStore!.sending = true;
    await el.updateComplete;
    await basket.updateComplete;
    row().focus();

    expect(row().getRootNode()).toHaveProperty("activeElement", null);
    expect(faded()).toEqual([true, true, true, true, true]);
  });
});

/**
 * The screen inside a copy of the shell's region (`till-shell.ts` `.region`, `.body`, `.drill`): a
 * positioned column of the page's height whose scrolling area holds the screen, and an overlay over
 * it, hidden until a case opens it.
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

describe("till-table-order-screen: the unsent order's action bar under the shell's overlay", () => {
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

function expectClearOfBar(el: TillTableOrderScreen, host: HTMLElement): void {
  const line = newestEntry(el).getBoundingClientRect();
  const sendAll = el.shadowRoot!.querySelector('[data-draft-action="send-all"]')!;
  const bar = el.shadowRoot!.querySelector(".draft-bar")!.getBoundingClientRect();
  const area = host.getBoundingClientRect();
  expect(line.height).toBeGreaterThan(0);
  expect(line.top).toBeGreaterThanOrEqual(area.top);
  expect(line.bottom).toBeLessThanOrEqual(sendAll.getBoundingClientRect().top);
  expect(line.bottom).toBeLessThanOrEqual(bar.top);
}

describe("till-table-order-screen: a newly added line is not hidden behind the action bar", () => {
  it("shows the newest line above the bar at 1024 × 768 when it is added below the window's foot", async () => {
    const { el, host } = await orderedInWindow(1024, 768, {}, dishes, { tickFirst: true });
    await linesRendered(el);
    const scroller = orderScroller(el, host);
    expect(scroller).not.toBe(host);
    await scrollSettled(scroller);

    expect(scroller.scrollTop).toBeGreaterThan(0);
    expectClearOfBar(el, scroller);
  });

  it("shows the newest line above the bar after the bar grows while drawn", async () => {
    const { el, host } = await orderedInWindow(1024, 768, {}, dishes.slice(0, -1), {
      tickFirst: true,
    });
    const bar = el.shadowRoot!.querySelector(".draft-bar")!;
    const before = bar.getBoundingClientRect().height;
    // Stands in for the bar's buttons wrapping onto another row: the bar's padding reads this.
    host.style.setProperty("--wt-space-2", "40px");
    await resized(el);
    expect(bar.getBoundingClientRect().height).toBeGreaterThan(before + 50);

    await tap(el, dishes.at(-1)!.name);
    await linesRendered(el);
    const scroller = orderScroller(el, host);
    expect(scroller).not.toBe(host);
    await scrollSettled(scroller);

    expect(scroller.scrollTop).toBeGreaterThan(0);
    expectClearOfBar(el, scroller);
  });
});

/** Twenty sent dishes listed and two unsent, on a part-paid bill with Full invoice, two receipt
 * languages and a saved full-invoice customer, on Order, scrolled to the top. */
async function longBill(over: Partial<TillTableOrderScreen>) {
  const { el, host } = await orderedInWindow(
    390,
    700,
    {
      currentOrders: longSent,
      fullInvoices: true,
      receiptLanguages: ["es-ES", "en-GB"],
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

/** As Order opens: the order's top and the first sent heading show above the bar. Then, at the
 * top, the middle and the end of the scroll: Move to… and Fire lie wholly in the window, above the
 * foot, and Send lies wholly in the window in it. */
async function expectBarWholeAboveFoot(el: TillTableOrderScreen, host: HTMLElement) {
  const root = el.shadowRoot!;
  const area = host.getBoundingClientRect();
  const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
  const expectBarAboveFoot = (at: string) => {
    const foot = box("[data-order-foot-bar]");
    expect(foot.bottom, at).toBeLessThanOrEqual(area.bottom + 1);
    for (const part of ["[data-draft-move]", '[data-draft-action="fire-selected"]']) {
      const button = box(part);
      expect(button.height, `${part} ${at}`).toBeGreaterThan(0);
      expect(button.top, `${part} ${at}`).toBeGreaterThanOrEqual(area.top);
      expect(button.bottom, `${part} ${at}`).toBeLessThanOrEqual(foot.top + 1);
    }
    const send = box('[data-draft-action="send-all"]');
    expect(send.height, `Send ${at}`).toBeGreaterThan(0);
    expect(send.top, `Send ${at}`).toBeGreaterThanOrEqual(foot.top - 1);
    expect(send.bottom, `Send ${at}`).toBeLessThanOrEqual(area.bottom + 1);
  };

  expectBarAboveFoot("on opening");
  // The sent list can be taller than the window: what must not sit under the bar is where it
  // starts, its first heading with that group's Serve all.
  const firstHeading = root
    .querySelector<TillSentOrders>("till-sent-orders")!
    .shadowRoot!.querySelector("[data-sent-section] wt-course-heading")!
    .getBoundingClientRect();
  const orderTop = box("[data-draft-pane]").top;
  const headerBottom = box("[data-order-top-bar]").bottom;
  expect(Math.abs(orderTop - headerBottom), "the order starts below Back").toBeLessThanOrEqual(1);
  expect(firstHeading.height, "first sent heading").toBeGreaterThan(0);
  expect(firstHeading.top, "first sent heading").toBeGreaterThanOrEqual(headerBottom);
  expect(firstHeading.bottom, "first sent heading").toBeLessThanOrEqual(box(".draft-bar").top + 1);

  expect(host.scrollHeight).toBeGreaterThan(host.clientHeight);
  const end = host.scrollHeight - host.clientHeight;
  for (const top of [0, Math.round(end / 2), end]) {
    host.scrollTop = top;
    await resized(el);
    expectBarAboveFoot(`scrolled to ${top}`);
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
    for (const before of [
      "[data-choose-bill-invoice]",
      "[data-choose-bill-language]",
      "[data-invoice-choice]",
      "[data-bill-payments] > .amount",
      "[data-bill-received]",
      "[data-bill-actions] h2",
    ]) {
      const part = root.querySelector(before)!;
      expect(part, before).not.toBeNull();
      expect(foot.contains(part), before).toBe(false);
      expect(part.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("on a handheld, the draft bar rides just above the foot", async () => {
    const { el } = await longBill({ handheld: true });
    const foot = el.shadowRoot!.querySelector("[data-order-foot-bar]")!.getBoundingClientRect();
    const bar = el.shadowRoot!.querySelector(".draft-bar")!.getBoundingClientRect();

    expect(bar.height).toBeGreaterThan(0);
    expect(Math.abs(bar.bottom - foot.top)).toBeLessThanOrEqual(1);
  });

  it("on a handheld, the quiet sentence shows just above the foot, in the dock", async () => {
    const { el, host } = await longBill({ handheld: true });
    const root = el.shadowRoot!;
    await userEvent.click(root.querySelector<HTMLElement>("[data-pay-sheet]")!);
    const alert = await vi.waitFor(() => root.querySelector("[data-pay-unsent]")!);
    await resized(el);

    expect(root.querySelector("[data-order-dock]")!.contains(alert)).toBe(true);
    expect(alert.nextElementSibling!.matches("[data-order-foot-bar]")).toBe(true);
    expectInside(alert, host);
  });

  it("a till below 720 px draws Pay in the foot, and a handheld drawing the whole tender draws no Pay and keeps the tender in the bill's actions", async () => {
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
    "with the New order emptied (handheld: %s), only the foot's Send is left, disabled, and no draft bar",
    async (handheld) => {
      const { el } = await longBill({ handheld });
      const root = el.shadowRoot!;
      expect(root.querySelector(".draft-bar [data-draft-action]")).not.toBeNull();
      el.draftStore!.clear();
      await resized(el);

      const left = [...root.querySelectorAll("[data-draft-action]")];
      expect(left.map((action) => action.getAttribute("data-draft-action"))).toEqual(["send-all"]);
      expect(left[0]!.hasAttribute("disabled")).toBe(true);
      expect(root.querySelector(".draft-bar")).toBeNull();
      expect(root.querySelector("[data-order-foot-bar]")).not.toBeNull();
    },
  );

  it("on a short phone, Move to… and Fire stay whole above the foot and the foot's Send whole in it, on opening Order and wherever it is scrolled", async () => {
    const { el, host } = await orderedInWindow(
      390,
      shortPhoneArea,
      { handheld: true, ...shortPhoneBill },
      dishes.slice(0, 3),
    );
    await showView(el, "order");
    await linesRendered(el);

    await expectBarWholeAboveFoot(el, host);
  });

  it("on a short phone, a table that opens on Order with unsent dishes keeps the bar whole above the foot", async () => {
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

    await expectBarWholeAboveFoot(el, host);
  });

  it("on a phone, the bar beside the foot is shut and faded while a round is being sent", async () => {
    const { el } = await orderedInWindow(390, 700, { handheld: true }, dishes.slice(0, 2));
    await showView(el, "order");
    const bar = el.shadowRoot!.querySelector(".draft-bar")!;
    expect(bar.closest("[data-order-dock]")).not.toBeNull();
    const parts = () => [
      bar.querySelector("[data-draft-move]")!,
      bar.querySelector(".draft-actions")!,
    ];
    expect(parts().map(drawnFaded)).toEqual([false, false]);
    expect(bar.closest("[inert]")).toBeNull();

    el.draftStore!.sending = true;
    await el.updateComplete;

    expect(bar.closest("[inert]")).not.toBeNull();
    expect(parts().map(drawnFaded)).toEqual([true, true]);
  });

  it("the newest line is not hidden behind the bar or the foot", async () => {
    const { el, host } = await orderedInWindow(390, 700, { handheld: true }, dishes.slice(0, -1));
    await showView(el, "order");
    await linesRendered(el);
    host.scrollTop = 0;
    await resized(el);
    expect(el.shadowRoot!.querySelector("[data-order-foot-bar]")).not.toBeNull();

    await tap(el, dishes.at(-1)!.name);
    await linesRendered(el);
    await scrollSettled(host);

    expect(host.scrollTop).toBeGreaterThan(0);
    expectClearOfBar(el, host);
  });
});
