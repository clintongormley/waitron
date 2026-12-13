import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";
import { modalOpen } from "@waitron/ui/src/modal-layer.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { menu } from "../test/allergy-app-fixture.js";
import { diskFullNotice } from "../test/bill-pay-app.js";
import { asPage } from "../test/page-layout.js";
import {
  drafts,
  emit,
  flush,
  mountApp,
  openPartyTable,
  shell,
  tableOrder,
  till,
  toFloor,
} from "../test/party-app-fixture.js";
import type { TillProduct } from "./api/menu-api.js";
import { codeMessage } from "./i18n/codes.js";
import { t } from "./i18n/t.js";
import { watchKeyboardInsets, type VisibleArea } from "./state/keyboard-inset.js";
import { current } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import { point, pointer } from "./screens/till-table-order-screen.drag.test-helpers.js";
import {
  lastAddedStep,
  openDraftLine,
  openRowControls,
  resized,
  showView,
  tickToSelect,
  wideMenuBody,
} from "./screens/till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { CounterError } from "./state/counter-error.js";
import type { TillApp } from "./till-app.js";
import { lineNoteBox, rgb, type Theme } from "./widgets/test-helpers.js";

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

const lateChange: CounterError = {
  lateChange: { tableLabel: "7", lineName: "Vino", code: "ticket.already_started" },
} as CounterError;

const recovery: CounterError = {
  code: "sif.allocation_invalid",
  recoveryUrl: "/recovery/fiscal-conflict",
};
const twoMessages = { ...(lateChange as object), also: "table.error" } as CounterError;
const fullInvoice: CounterError = { orderOverLimit: "400.00", fullInvoice: true };

/** A refusal a change to a dish leaves standing. */
const STAYS = "sale.unconfirmed";

const sentDishes = { readCurrentOrders: vi.fn(async () => current()) };

const PHONE = [390, 844] as const;
const WIDE = [1024, 768] as const;
const both = [PHONE, WIDE];

const boxes = (el: TillApp) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>('wt-banner[variant="floating-dismissible"]'),
];
const band = (el: TillApp) => el.shadowRoot!.querySelector<HTMLElement>("p.error");
const words = (node: Element | null | undefined) => node?.textContent?.trim();
const bar = (box: Element) => box.shadowRoot!.querySelector<HTMLElement>("[part=bar]")!;
const close = (box: Element) => box.shadowRoot!.querySelector<HTMLElement>("wt-icon-button");
const inOrder = (order: TillTableOrderScreen, selector: string) =>
  order.shadowRoot!.querySelector<HTMLElement>(selector)!;

async function refuse(el: TillApp, errorKey: CounterError): Promise<void> {
  Object.assign(el, { errorKey });
  await flush(el);
}

/** A box draws its words two frames after it comes. */
const drawn = (node: Element) => expect.poll(() => node.checkVisibility()).toBe(true);

/** The app with table 4's order open, laid out as the page is. */
async function atOrder(
  [width, height]: readonly [number, number],
  theme?: Theme,
  overrides: Record<string, unknown> = {},
) {
  await page.viewport(width, height);
  const { el, host } = await mountApp({
    getTill: vi.fn().mockResolvedValue(till),
    smallScreen: width < 800,
    ...overrides,
  });
  if (theme !== undefined) host.setAttribute("data-theme", theme);
  asPage(host, el);
  const order = await openPartyTable(el);
  await resized(order);
  expect(order.wide).toBe(width >= 800);
  return { el, host, order };
}

async function addDish(el: TillApp, order: TillTableOrderScreen): Promise<void> {
  order.draftStore!.addProduct(dish, "1");
  await flush(el);
  await resized(order);
}

class FakeViewport extends EventTarget implements VisibleArea {
  height = innerHeight;
  offsetTop = 0;
  scale = 1;
}

/** The device's keyboard, reported through the real watcher: `covers` is its height, `panned` how far
 * the person has dragged the visible part of the page down. */
function keyboard(host: HTMLElement): (covers: number, panned?: number) => void {
  const viewport = new FakeViewport();
  onTestFinished(watchKeyboardInsets({ visualViewport: viewport, innerHeight }, host));
  return (covers, panned = 0) => {
    viewport.height = innerHeight - covers;
    viewport.offsetTop = panned;
    viewport.dispatchEvent(new Event(panned > 0 ? "scroll" : "resize"));
    if (panned > 0) window.visualViewport!.dispatchEvent(new Event("scroll"));
  };
}

/** Waits until nothing already under way is still going to place the box. */
async function still(el: TillApp, foot: HTMLElement): Promise<void> {
  await drawn(boxes(el)[0]!.querySelector("[slot=message]")!);
  const now = () =>
    JSON.stringify([bar(boxes(el)[0]!), foot].map((each) => each.getBoundingClientRect()));
  for (let frames = 0, last = now(); frames < 10;) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const next = now();
    frames = next === last ? frames + 1 : 0;
    last = next;
  }
}

/** The lowest box sits 8 above `foot` and every box 12 in from its sides, inside its line. */
async function expectAbove(el: TillApp, foot: HTMLElement): Promise<void> {
  expect(foot.checkVisibility()).toBe(true);
  await expect
    .poll(() => {
      const drawn = boxes(el).map((box) => bar(box).getBoundingClientRect());
      const at = foot.getBoundingClientRect();
      return {
        above: Math.round((at.top - Math.max(...drawn.map((box) => box.bottom))) * 10) / 10,
        start: drawn.map((box) => Math.round(box.left - at.left - foot.clientLeft)),
        end: drawn.map((box) => Math.round(at.right - box.right)),
      };
    })
    .toEqual({ above: 8, start: boxes(el).map(() => 12), end: boxes(el).map(() => 12) });
}

/** What is drawn at `x`, `y`, through every shadow root above it. */
function drawnAt(x: number, y: number): Element | null {
  let at = document.elementFromPoint(x, y);
  while (at?.shadowRoot) {
    const inner = at.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === at) break;
    at = inner;
  }
  return at;
}

/** `button` is wholly clear of every box, and a tap at its centre reaches it. */
async function expectClear(el: TillApp, button: HTMLElement): Promise<void> {
  await expect
    .poll(() => {
      const at = button.getBoundingClientRect();
      const covered = boxes(el).some((box) => {
        const drawn = bar(box).getBoundingClientRect();
        return (
          at.left < drawn.right &&
          drawn.left < at.right &&
          at.top < drawn.bottom &&
          drawn.top < at.bottom
        );
      });
      const hit = drawnAt(at.left + at.width / 2, at.top + at.height / 2);
      return {
        covered,
        tapped: hit !== null && (button === hit || button.shadowRoot!.contains(hit)),
      };
    })
    .toEqual({ covered: false, tapped: true });
}

const oldWidth = innerWidth,
  oldHeight = innerHeight;
afterEach(async () => {
  await page.viewport(oldWidth, oldHeight);
});

describe("A1976 a refusal on the table's order floats above the buttons", () => {
  it.each(both)("sits above the order's foot and moves nothing (%i×%i)", async (...size) => {
    const { el, order } = await atOrder(size);
    await showView(order, "order", { ifShown: true });
    const top = order.getBoundingClientRect().top;
    const foot = inOrder(order, ".order-dock");
    const footTop = foot.getBoundingClientRect().top;

    await refuse(el, "held.stale");

    expect(boxes(el).map(words)).toEqual([t("held.stale")]);
    expect(boxes(el)[0]!.getAttribute("role")).toBe("alert");
    expect(band(el)).toBeNull();
    await expectAbove(el, foot);
    expect(getComputedStyle(bar(boxes(el)[0]!)).fontSize).toBe("16px");
    expect(order.getBoundingClientRect().top).toBe(top);
    expect(foot.getBoundingClientRect().top).toBe(footTop);
    const pay = inOrder(order, "[data-pay-sheet]").getBoundingClientRect();
    const box = bar(boxes(el)[0]!).getBoundingClientRect();
    expect(box.bottom).toBeLessThanOrEqual(pay.top);
    expect(box.left).toBe(foot.querySelector("wt-button")!.getBoundingClientRect().left);
  });

  it.each(both)("follows the foot as an Undo bar comes into it (%i×%i)", async (...size) => {
    const { el, order } = await atOrder(size);
    await showView(order, "order", { ifShown: true });
    await addDish(el, order);
    await addDish(el, order);
    await refuse(el, STAYS);
    const [box] = boxes(el);
    await tickToSelect(order);
    await userEvent.click(inOrder(order, "[data-draft-remove]"));
    await flush(el);
    expect(inOrder(order, ".order-dock [data-undo-bar]").checkVisibility()).toBe(true);
    expect(boxes(el)).toEqual([box]);

    await expectAbove(el, inOrder(order, ".order-dock"));
    expect(bar(boxes(el)[0]!).getBoundingClientRect().bottom).toBeLessThanOrEqual(
      inOrder(order, "[data-undo-bar]").getBoundingClientRect().top,
    );
  });

  it("sits above the phone menu's whole foot once the menu has risen, Last added included", async () => {
    const { el, order } = await atOrder(PHONE);
    await showView(order, "order", { ifShown: true });
    await refuse(el, STAYS);
    const sheet = inOrder(order, "[data-menu-sheet]");
    sheet.style.setProperty("--wt-duration-move", "300ms");
    await showView(order, "menu");
    const rise = sheet.getAnimations();
    expect(rise).toHaveLength(1);
    await expect.poll(() => boxes(el)).toHaveLength(1);
    await rise[0]!.finished;
    const foot = inOrder(order, ".menu-sheet-footer");
    await expectAbove(el, foot);

    const before = foot.getBoundingClientRect().height;
    await addDish(el, order);
    expect(boxes(el)).toHaveLength(1);
    expect(inOrder(order, ".menu-sheet-footer till-last-added").checkVisibility()).toBe(true);
    expect(foot.getBoundingClientRect().height).toBeGreaterThan(before);
    await expectAbove(el, foot);
  });

  it("sits above the phone menu's whole foot with its Undo bar up", async () => {
    const { el, order } = await atOrder(PHONE);
    await showView(order, "menu", { ifShown: true });
    await addDish(el, order);
    await refuse(el, STAYS);
    await userEvent.click(await lastAddedStep(inOrder(order, "[data-menu-sheet]"), -1));
    await flush(el);
    const undo = inOrder(order, ".menu-sheet-footer [data-undo-bar]");
    expect(undo.checkVisibility()).toBe(true);
    expect(boxes(el)).toHaveLength(1);
    await expectAbove(el, inOrder(order, ".menu-sheet-footer"));
    expect(bar(boxes(el)[0]!).getBoundingClientRect().bottom).toBeLessThanOrEqual(
      undo.getBoundingClientRect().top,
    );
  });

  it.each([
    [...PHONE, "menu", ".menu-sheet-footer"],
    [...WIDE, "order", ".order-dock"],
  ] as const)(
    "moves with the foot as the on-screen keyboard comes, the page is dragged, and it goes (%i×%i, %s)",
    async (width, height, view, selector) => {
      const { el, host, order } = await atOrder([width, height]);
      await showView(order, view, { ifShown: true });
      await refuse(el, "held.stale");
      const covers = keyboard(host);
      const foot = inOrder(order, selector);
      await still(el, foot);
      const rest = foot.getBoundingClientRect().top;

      covers(300);
      expect(foot.getBoundingClientRect().top).toBe(rest - 300);
      await expectAbove(el, foot);
      await still(el, foot);

      covers(300, 100);
      expect(foot.getBoundingClientRect().top).toBe(rest - 200);
      await expectAbove(el, foot);
      await still(el, foot);

      covers(0);
      expect(foot.getBoundingClientRect().top).toBe(rest);
      await expectAbove(el, foot);
    },
  );

  it("follows the order's column as a wide window widens", async () => {
    const { el, order } = await atOrder(WIDE);
    await refuse(el, "held.stale");
    const foot = inOrder(order, ".order-dock");
    await still(el, foot);
    const { left, width } = foot.getBoundingClientRect();
    await page.viewport(1180, 768);
    expect(foot.getBoundingClientRect().left).toBe(left + 156);
    expect(foot.getBoundingClientRect().width).toBe(width);
    await expectAbove(el, foot);
  });

  it("follows the window from the phone's order to side by side and back, with no ResizeObserver loop", async () => {
    const errors: string[] = [];
    const record = (event: ErrorEvent) => errors.push(event.message);
    window.addEventListener("error", record);
    onTestFinished(() => window.removeEventListener("error", record));
    const { el, order } = await atOrder(PHONE);
    await showView(order, "order", { ifShown: true });
    await refuse(el, "held.stale");
    await page.viewport(...WIDE);
    await resized(order);
    expect(wideMenuBody(order)).not.toBeNull();
    await expectAbove(el, inOrder(order, ".order-dock"));
    await page.viewport(...PHONE);
    await resized(order);
    await showView(order, "order", { ifShown: true });
    await expectAbove(el, inOrder(order, ".order-dock"));
    await still(el, inOrder(order, ".order-dock"));
    expect(errors).toEqual([]);
  });
});

describe("A1976 a screen that reports no foot keeps the red band", () => {
  it.each(both)("on the floor, and again after leaving an order (%i×%i)", async (...size) => {
    const { el, order } = await atOrder(size);
    await refuse(el, "held.stale");
    expect(boxes(el)).toHaveLength(1);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(order.isConnected).toBe(false);
    expect(tableOrder(el)).toBeNull();
    await refuse(el, "held.stale");
    expect(boxes(el)).toEqual([]);
    expect(words(band(el))).toBe(t("held.stale"));
  });

  it("on the floor before any order was opened", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(till) });
    await toFloor(el);
    await refuse(el, "held.stale");
    expect(boxes(el)).toEqual([]);
    expect(words(band(el))).toBe(t("held.stale"));
  });

  it("with the line between two messages in the band's own text colour", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(till) });
    await toFloor(el);
    await refuse(el, twoMessages);
    const line = getComputedStyle(band(el)!.querySelector(".error-part + .error-part")!);
    expect(parseFloat(line.borderTopWidth)).toBeGreaterThan(0);
    expect(line.borderTopColor).toBe(line.color);
  });

  it("while the weighing keypad has the phone menu's foot", async () => {
    const { el, order } = await atOrder(PHONE);
    await showView(order, "menu", { ifShown: true });
    await refuse(el, "held.stale");
    expect(boxes(el)).toHaveLength(1);
    const browser = inOrder(order, "till-menu-browser");
    emit(browser, "weighing-change", { weighing: true });
    await flush(el);
    expect(inOrder(order, ".menu-sheet-footer").checkVisibility()).toBe(false);
    expect(boxes(el)).toEqual([]);
    expect(words(band(el))).toBe(t("held.stale"));
    emit(browser, "weighing-change", { weighing: false });
    await flush(el);
    expect(band(el)).toBeNull();
    await expectAbove(el, inOrder(order, ".menu-sheet-footer"));
  });
});

describe("A1976 each refusal goes by itself", () => {
  it.each(both)(
    "a tap on greyed Pay shows the box, starts nothing and keeps a standing late-change refusal; ✕ clears one (%i×%i)",
    async (...size) => {
      const { el, order } = await atOrder(size);
      await addDish(el, order);
      await showView(order, "order", { ifShown: true });
      await refuse(el, lateChange);
      const late = words(boxes(el)[0]);
      const started = vi.fn();
      for (const name of ["bill-pay", "pay-presented", "pay-tab"])
        el.shadowRoot!.addEventListener(name, started);
      const closed = vi.fn();
      el.addEventListener("wt-close", closed);

      await userEvent.click(inOrder(order, "[data-pay-sheet]"));
      await flush(el);

      expect(started).not.toHaveBeenCalled();
      expect(boxes(el).map(words)).toEqual([late, t("bill_pay.unsent")]);
      await expectAbove(el, inOrder(order, ".order-dock"));
      const [upper, lower] = boxes(el).map((box) => bar(box).getBoundingClientRect());
      expect(lower!.top - upper!.bottom).toBe(8);

      await userEvent.click(close(boxes(el)[1]!)!);
      await flush(el);
      expect(boxes(el).map(words)).toEqual([late]);

      await userEvent.click(inOrder(order, "[data-pay-sheet]"));
      await flush(el);
      const unsent = boxes(el)[1]!;
      await userEvent.click(close(boxes(el)[0]!)!);
      await flush(el);
      expect(boxes(el)).toEqual([unsent]);
      expect(words(unsent)).toBe(t("bill_pay.unsent"));
      expect(closed).not.toHaveBeenCalled();
    },
  );

  async function unsentShown(overrides?: Record<string, unknown>) {
    const shown = await atOrder(WIDE, undefined, overrides);
    await addDish(shown.el, shown.order);
    await userEvent.click(inOrder(shown.order, "[data-pay-sheet]"));
    await flush(shown.el);
    expect(boxes(shown.el).map(words)).toEqual([t("bill_pay.unsent")]);
    return shown;
  }

  it("the unsent sentence goes when a dish is added or changed, and stays when the box saves them", async () => {
    let save!: () => void;
    const held = new Promise<void>((resolve) => (save = resolve));
    const { el, order } = await unsentShown({
      saveDraft: async (...args: Parameters<typeof drafts.saveDraft>) => {
        await held;
        return drafts.saveDraft(...args);
      },
    });
    expect(order.draftStore!.lines[0]!.draftLineId).toBeUndefined();
    save();
    await expect.poll(() => order.draftStore!.lines[0]!.draftLineId).toBeDefined();
    await flush(el);
    expect(boxes(el)).toHaveLength(1);
    order.draftStore!.setLineExtras(0, { note: "no nuts" });
    await flush(el);
    expect(boxes(el)).toEqual([]);

    await userEvent.click(inOrder(order, "[data-pay-sheet]"));
    await flush(el);
    expect(boxes(el)).toHaveLength(1);
    await addDish(el, order);
    expect(boxes(el)).toEqual([]);
  });

  it("the unsent sentence goes when the dishes are being sent", async () => {
    const { el, order } = await unsentShown();
    order.draftStore!.sending = true;
    await flush(el);
    expect(boxes(el)).toEqual([]);
  });

  it("the unsent sentence goes with the order", async () => {
    const { el } = await unsentShown();
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    expect(boxes(el)).toEqual([]);
    expect(band(el)).toBeNull();
  });

  it("the box's own refusal for the bill on screen names no bill, says it once, and one ✕ ends it", async () => {
    const { el } = await unsentShown();
    await refuse(el, { unsentBill: { billId: "wo-check" } });
    expect(boxes(el)).toHaveLength(2);
    expect(words(boxes(el)[0])).not.toBe(t("bill_pay.unsent"));
    expect(words(boxes(el)[0])).toContain(t("bill_pay.unsent"));
    await refuse(el, { unsentBill: { billId: "wo-4" } });
    expect(boxes(el).map(words)).toEqual([t("bill_pay.unsent")]);
    await userEvent.click(close(boxes(el)[0]!)!);
    await flush(el);
    expect(boxes(el)).toEqual([]);
  });

  it("the unsent sentence goes when dishes are being selected", async () => {
    const { el, order } = await unsentShown();
    await tickToSelect(order);
    await flush(el);
    expect(boxes(el)).toEqual([]);
  });

  it.each(both)("at %i×%i, Enter on ✕ leaves focus on the foot", async (...size) => {
    const { el, order } = await atOrder(size);
    await refuse(el, STAYS);
    const foot = inOrder(order, ".order-dock");
    const pay = inOrder(order, "[data-pay-sheet]");
    const before = pay.getBoundingClientRect().toJSON();
    const pressed = vi.fn();
    pay.addEventListener("click", pressed);
    close(boxes(el)[0]!)!.shadowRoot!.querySelector("button")!.focus();
    await userEvent.keyboard("{Enter}");
    await flush(el);
    expect(boxes(el)).toEqual([]);
    expect(deepActiveElement()).toBe(foot);
    expect(pay.getBoundingClientRect().toJSON()).toEqual(before);
    await userEvent.keyboard("{Enter}");
    expect(pressed).not.toHaveBeenCalled();
    await userEvent.keyboard("{Tab}");
    expect(composedContains(foot, deepActiveElement())).toBe(true);
  });

  it("the start-up failure has no ✕", async () => {
    const { el } = await atOrder(WIDE);
    await refuse(el, "boot.error");
    expect(boxes(el)).toHaveLength(1);
    expect(close(boxes(el)[0]!)).toBeNull();
  });

  it.each<CounterError>([
    "sale.disk_full",
    "sale.disk_full_manual_card",
    "sale.charged_disk_full",
    "sale.unconfirmed",
    { code: "sale.charged_not_recorded" },
  ])(
    "the disk-full screen keeps the payment words of a closed %o until the next",
    async (error) => {
      const { el } = await atOrder(WIDE);
      await refuse(el, error);
      const said = words(boxes(el)[0]);
      await userEvent.click(close(boxes(el)[0]!)!);
      await flush(el);
      expect(boxes(el)).toEqual([]);
      Object.assign(el, { staffNotices: [diskFullNotice] });
      await flush(el);
      const advice = () => words(el.shadowRoot!.querySelector("wt-stop-screen > p"));
      expect(advice()).toBe(said);
      await refuse(el, "held.stale");
      expect(advice()).toBe(t("staff_notice.tell_manager"));
      Object.assign(el, { errorKey: undefined });
      await flush(el);
      expect(advice()).toBe(t("staff_notice.tell_manager"));
    },
  );

  it("✕ on Print bill's refusal leaves the other, and pressing again repeats the same request", async () => {
    const { el, order } = await atOrder(WIDE);
    const endMeal = vi.fn().mockRejectedValue({ code: "server.internal" });
    Object.assign((el as unknown as { api: object }).api, { endMeal });
    emit(order, "end-meal", { workingOrderId: "wo-4" });
    await expect.poll(() => boxes(el).map(words)).toEqual([t("meal_end.unconfirmed")]);
    await refuse(el, "held.stale");
    await expectAbove(el, inOrder(order, ".order-dock"));
    const sends = endMeal.mock.calls.length;

    await userEvent.click(close(boxes(el)[0]!)!);
    await flush(el);
    expect(boxes(el).map(words)).toEqual([t("held.stale")]);

    emit(order, "end-meal", { workingOrderId: "wo-4" });
    await expect.poll(() => endMeal.mock.calls.length).toBeGreaterThan(sends);
    expect(new Set(endMeal.mock.calls.map(([, body]) => body.submissionId)).size).toBe(1);
    await expect.poll(() => boxes(el).map(words)).toContain(t("meal_end.unconfirmed"));
  });
});

describe("A1976 a refusal goes at the person's next change to a dish", () => {
  const stocked = () => ({
    listDefaultZoneOffers: vi.fn().mockResolvedValue(menu("v1")),
    listZoneOffers: vi.fn().mockResolvedValue(menu("v1")),
  });
  const atMenu = (size: readonly [number, number], overrides: Record<string, unknown> = {}) =>
    atOrder(size, undefined, { ...stocked(), ...overrides });

  const tile = (order: TillTableOrderScreen, name: string) =>
    [
      ...inOrder(order, "till-menu-browser").shadowRoot!.querySelectorAll<HTMLElement>(
        "wt-button.tile",
      ),
    ].find((each) => words(each.querySelector(".name")) === name)!;

  async function tapDish(el: TillApp, order: TillTableOrderScreen, name = "Beer"): Promise<void> {
    await showView(order, "menu", { ifShown: true });
    await expect.poll(() => tile(order, name)).toBeDefined();
    await userEvent.click(tile(order, name));
    await flush(el);
  }

  const dishes = (order: TillTableOrderScreen) =>
    order.draftStore!.lines.map((line) => `${line.product.name} ×${line.quantity}`);

  const saved = (order: TillTableOrderScreen) =>
    expect
      .poll(() => order.draftStore!.lines.map((line) => typeof line.draftLineId))
      .toEqual(order.draftStore!.lines.map(() => "string"));

  async function reread(el: TillApp): Promise<void> {
    const before = drafts.listDrafts.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => drafts.listDrafts.mock.calls.length).toBeGreaterThan(before);
    await flush(el);
  }

  it.each(both)(
    "adding, changing the quantity, removing, Undo and a note each end one (%i×%i)",
    async (...size) => {
      const { el, order } = await atMenu(size);
      const refusedThen = async (act: () => Promise<unknown>, then: string[]) => {
        await refuse(el, "sale.error");
        expect(boxes(el).map(words)).toEqual([t("sale.error")]);
        await act();
        await flush(el);
        expect(dishes(order)).toEqual(then);
        expect(boxes(el).map(words)).toEqual([]);
        expect(band(el)).toBeNull();
      };
      await refusedThen(() => tapDish(el, order), ["Beer ×1"]);
      await refusedThen(() => tapDish(el, order), ["Beer ×2"]);

      await showView(order, "order", { ifShown: true });
      const acts = await openRowControls(order, 0);
      const stepper = acts.querySelector("wt-stepper")!;
      await refusedThen(
        () => userEvent.click(stepper.shadowRoot!.querySelector('button[data-step="1"]')!),
        ["Beer ×3"],
      );

      await refusedThen(async () => {
        const picker = await openDraftLine(order, 0);
        await userEvent.fill(lineNoteBox(picker), "no ice");
        await userEvent.click(picker.shadowRoot!.querySelector(".confirm")!);
      }, ["Beer ×3"]);
      expect(order.draftStore!.lines[0]!.note).toBe("no ice");

      await tickToSelect(order);
      await refusedThen(() => userEvent.click(inOrder(order, "[data-draft-remove]")), []);
      await refusedThen(
        () => userEvent.click(inOrder(order, "[data-undo-bar] [data-undo]")),
        ["Beer ×3"],
      );
    },
  );

  it("on a free table's order, before its party is seated", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till),
      ...stocked(),
    });
    emit(await toFloor(el), "open-table", { tableId: "t9" });
    await flush(el);
    const order = tableOrder(el)!;
    await resized(order);
    expect(order.party).toBeNull();
    await refuse(el, "sale.error");
    expect(boxes(el)).toHaveLength(1);
    await tapDish(el, order);
    expect(dishes(order)).toEqual(["Beer ×1"]);
    expect(boxes(el).map(words)).toEqual([]);
  });

  it.each(both)(
    "Print bill's goes too, and pressing again repeats the same request (%i×%i)",
    async (...size) => {
      const { el, order } = await atMenu(size);
      const endMeal = vi.fn().mockRejectedValue({ code: "server.internal" });
      Object.assign((el as unknown as { api: object }).api, { endMeal });
      emit(order, "end-meal", { workingOrderId: "wo-4" });
      await expect.poll(() => boxes(el).map(words)).toEqual([t("meal_end.unconfirmed")]);
      const sends = endMeal.mock.calls.length;

      await tapDish(el, order);
      expect(boxes(el).map(words)).toEqual([]);
      await saved(order);

      emit(order, "end-meal", { workingOrderId: "wo-4" });
      await expect.poll(() => boxes(el).map(words)).toEqual([t("meal_end.unconfirmed")]);
      expect(endMeal.mock.calls.length).toBeGreaterThan(sends);
      expect(new Set(endMeal.mock.calls.map(([, body]) => body.submissionId)).size).toBe(1);
    },
  );

  it("the box saving the dish, giving its id, and every re-read leave it", async () => {
    let save!: () => void;
    const held = new Promise<void>((resolve) => (save = resolve));
    const { el, order } = await atMenu(WIDE, {
      saveDraft: async (...args: Parameters<typeof drafts.saveDraft>) => {
        await held;
        return drafts.saveDraft(...args);
      },
    });
    await tapDish(el, order);
    await refuse(el, "sale.error");
    expect(order.draftStore!.lines[0]!.draftLineId).toBeUndefined();
    save();
    await saved(order);
    await flush(el);
    expect(boxes(el).map(words)).toEqual([t("sale.error")]);

    await reread(el);
    expect(boxes(el).map(words)).toEqual([t("sale.error")]);

    const own = drafts.drafts[0]!;
    drafts.save("v1", {
      billId: "wo-4",
      draftId: own.id,
      revision: own.revision,
      lines: [{ ...own.lines[0]!, quantity: "4" }],
    });
    await reread(el);
    expect(dishes(order)).toEqual(["Beer ×4"]);
    expect(boxes(el).map(words)).toEqual([t("sale.error")]);
  });

  it("a station the till takes off the dish because it is no longer listed leaves it", async () => {
    let list!: (stations: unknown[]) => void;
    const { el, order } = await atMenu(WIDE, {
      listStations: () => new Promise((resolve) => (list = resolve)),
    });
    await tapDish(el, order);
    order.draftStore!.setLineMakeAt(0, "grill");
    await refuse(el, "sale.error");
    list([]);
    await expect.poll(() => order.draftStore!.lines[0]!.makeAt).toBeUndefined();
    await flush(el);
    expect(boxes(el).map(words)).toEqual([t("sale.error")]);
  });

  it("a save refused because of the dish just added is said, and stays until the next change", async () => {
    const saveDraft = vi.fn().mockRejectedValue({ code: "product.not_sold_separately" });
    const { el, order } = await atMenu(WIDE, { saveDraft });
    await refuse(el, "sale.error");
    await tapDish(el, order);
    expect(boxes(el).map(words)).toEqual([]);
    await expect.poll(() => boxes(el)).toHaveLength(1);
    const said = codeMessage("product.not_sold_separately");
    expect(boxes(el).map(words)).toEqual([said]);
    await reread(el);
    expect(boxes(el).map(words)).toEqual([said]);

    saveDraft.mockImplementation(drafts.saveDraft);
    await tapDish(el, order, "Steak");
    expect(boxes(el).map(words)).toEqual([]);
    await saved(order);
    expect(boxes(el).map(words)).toEqual([]);
  });

  it("a payment that got no answer stays through a dish, and ✕ ends it", async () => {
    const { el, order } = await atMenu(PHONE, {
      recordSale: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await showView(order, "order", { ifShown: true });
    emit(order, "pay-tab", { method: "cash", amount: "150.00" });
    await expect.poll(() => boxes(el).map(words)).toEqual([t("sale.unconfirmed")]);
    await tapDish(el, order);
    expect(dishes(order)).toEqual(["Beer ×1"]);
    expect(boxes(el).map(words)).toEqual([t("sale.unconfirmed")]);
    await userEvent.click(close(boxes(el)[0]!)!);
    await flush(el);
    expect(boxes(el).map(words)).toEqual([]);
  });

  it("whatever says what became of a payment stays through a dish, and so does the start-up failure", async () => {
    const { el, order } = await atMenu(WIDE);
    const through = async (error: CounterError) => {
      await refuse(el, error);
      const said = boxes(el).map(words);
      expect(said).toHaveLength(1);
      await tapDish(el, order);
      return boxes(el).map(words).join() === said.join();
    };
    const stays: CounterError[] = [
      "boot.error",
      "sale.disk_full",
      "sale.disk_full_manual_card",
      "sale.charged_disk_full",
      "sale.unconfirmed",
      { code: "sale.charged_not_recorded" },
      { code: "fiscal.fingerprint_mismatch" },
      "sale.refused",
      "sale.clock_unconfirmed",
      "sale.charged_clock_unusable",
      "sale.charged_clock_unconfirmed",
      "sale.chain_handed_over_manual_card",
      "sale.invoice_changed_manual_card",
      "tender.tip_not_recorded",
      "bill_pay.unconfirmed_elsewhere",
      "bill_pay.unconfirmed_elsewhere_handheld",
      "bill_pay.ticket_unread",
      { clockUnusable: { clockAt: "2020-01-01T10:00:00.000Z", offsetMinutes: 60 } },
      {
        code: "sif.allocation_invalid",
        recoveryUrl: "/recovery/fiscal-conflict",
        manualCard: true,
      },
    ];
    const goes: CounterError[] = [
      "sale.error",
      "sale.payment_in_flight",
      "take_payment.not_permitted",
      "table.draft_save_failed",
      { code: "draft.out_of_date" },
      { code: "sif.allocation_invalid", recoveryUrl: "/recovery/fiscal-conflict" },
      { excess: "5.00" },
      lateChange,
    ];
    for (const error of [...stays, ...goes])
      expect([error, await through(error)]).toEqual([error, stays.includes(error)]);
  });

  it("closing an order refusal does not bring back an earlier NFC refusal", async () => {
    const { el } = await atOrder(WIDE);
    Object.assign(el, {
      nfcNotice: {
        message: "Old tag",
        tone: "error",
        toList: true,
        tagRefusal: "equipment.nfc_unrecognised",
      },
    });
    await flush(el);
    expect(words(boxes(el)[0])).toBe(t("equipment.nfc_unrecognised"));
    await refuse(el, "held.stale");
    await userEvent.click(close(boxes(el)[0]!)!);
    await flush(el);
    expect(boxes(el)).toEqual([]);
  });

  it("closing an NFC refusal preserves the last closed payment outcome", async () => {
    const { el } = await atOrder(WIDE);
    await refuse(el, "sale.charged_disk_full");
    await userEvent.click(close(boxes(el)[0]!)!);
    Object.assign(el, {
      nfcNotice: {
        message: "Old tag",
        tone: "error",
        toList: true,
        tagRefusal: "equipment.nfc_unrecognised",
      },
    });
    await flush(el);
    expect(words(boxes(el)[0])).toBe(t("equipment.nfc_unrecognised"));
    await userEvent.click(close(boxes(el)[0]!)!);

    Object.assign(el, { staffNotices: [diskFullNotice] });
    await flush(el);
    expect(words(el.shadowRoot!.querySelector("wt-stop-screen > p"))).toBe(
      t("sale.charged_disk_full"),
    );
  });

  it("the disk-full screen keeps the payment words of one closed before a dish", async () => {
    const { el, order } = await atMenu(WIDE);
    await refuse(el, "sale.charged_disk_full");
    await userEvent.click(close(boxes(el)[0]!)!);
    await tapDish(el, order);
    Object.assign(el, { staffNotices: [diskFullNotice] });
    await flush(el);
    expect(words(el.shadowRoot!.querySelector("wt-stop-screen > p"))).toBe(
      t("sale.charged_disk_full"),
    );
  });
});

describe("A1976 a refusal around an open window", () => {
  const bands = (el: TillApp) => [...el.shadowRoot!.querySelectorAll<HTMLElement>("p.error")];

  async function settings(el: TillApp, open: boolean): Promise<void> {
    Object.assign(el, { deviceSettingsOpen: open });
    await flush(el);
    await expect.poll(modalOpen).toBe(open);
    await flush(el);
  }

  it.each(both)(
    "one showing stays; one raised is a band over the page's top until the window closes (%i×%i)",
    async (...size) => {
      const { el, order } = await atOrder(size);
      await addDish(el, order);
      await showView(order, "order", { ifShown: true });
      await userEvent.click(inOrder(order, "[data-pay-sheet]"));
      await flush(el);
      const [before] = boxes(el);
      const foot = inOrder(order, ".order-dock");
      const places = () => [order, foot].map((each) => each.getBoundingClientRect().toJSON());
      const at = places();

      await settings(el, true);
      expect(boxes(el)).toEqual([before]);
      expect(bands(el)).toEqual([]);
      await refuse(el, "held.stale");
      expect(boxes(el)).toEqual([before]);
      expect(bands(el).map(words)).toEqual([t("held.stale")]);
      const band = bands(el)[0]!.getBoundingClientRect();
      expect(band.top).toBeGreaterThanOrEqual(0);
      expect(band.bottom).toBeLessThan(innerHeight / 4);
      expect(getComputedStyle(bands(el)[0]!).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      expect(places()).toEqual(at);

      await settings(el, false);
      expect(bands(el)).toEqual([]);
      expect(boxes(el).map(words)).toEqual([t("held.stale"), t("bill_pay.unsent")]);
      expect(boxes(el)[1]).toBe(before);
      await expectAbove(el, foot);
      expect(places()).toEqual(at);
    },
  );

  it("the same refusal raised again while the window is open is said again, as a band", async () => {
    const { el } = await atOrder(WIDE);
    await refuse(el, "held.stale");
    await settings(el, true);
    Object.assign(el, { errorKey: undefined });
    await flush(el);
    await refuse(el, "held.stale");
    expect(boxes(el)).toEqual([]);
    expect(bands(el).map(words)).toEqual([t("held.stale")]);
  });

  it("a screen that reports no foot keeps the band in the page", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(till) });
    await toFloor(el);
    await settings(el, true);
    await refuse(el, "held.stale");
    expect(getComputedStyle(bands(el)[0]!.parentElement!).position).not.toBe("fixed");
    expect(bands(el)[0]!.parentElement!.matches(".app")).toBe(true);
  });
});

describe("A1976 what else is above the buttons", () => {
  const gap = (el: TillApp, notice: HTMLElement) =>
    Math.round(
      bar(boxes(el)[0]!).getBoundingClientRect().top - notice.getBoundingClientRect().bottom,
    );

  it.each([
    [...PHONE, "order", 8],
    [...PHONE, "menu", 8],
    [...WIDE, "order", 8],
    [844, 390, "order", 8],
  ] as const)(
    "an ordinary notice sits above the box (%i×%i, %s, by %i)",
    async (width, height, view, by) => {
      const { el, order } = await atOrder([width, height]);
      await showView(order, view, { ifShown: true });
      Object.assign(el, { submittedNotice: "Bill 1 cancelled" });
      await refuse(el, "held.stale");
      const notice = el.shadowRoot!.querySelector<HTMLElement>("[data-submitted-toast]")!;
      await expect.poll(() => gap(el, notice)).toBe(by);
      const alone = notice.getBoundingClientRect().bottom;
      Object.assign(el, { errorKey: undefined });
      await expect.poll(() => notice.getBoundingClientRect().bottom).toBeGreaterThan(alone);
    },
  );

  it.each([
    [...PHONE, "order"],
    [...PHONE, "menu"],
    [...WIDE, "order"],
    [844, 390, "order"],
  ] as const)(
    "an ordinary notice stays in the order's column, 12 in from its sides (%i×%i, %s)",
    async (width, height, view) => {
      const { el, order } = await atOrder([width, height]);
      await showView(order, view, { ifShown: true });
      Object.assign(el, { submittedNotice: "Bill 1 cancelled" });
      await flush(el);
      const notice = el.shadowRoot!.querySelector<HTMLElement>("[data-submitted-toast]")!;
      const foot = inOrder(order, view === "menu" ? ".menu-sheet-footer" : ".order-dock");
      const sides = (inner: Element) => {
        const at = foot.getBoundingClientRect();
        const { left, right } = inner.getBoundingClientRect();
        return [left - at.left - foot.clientLeft, at.right - right].map(Math.round);
      };
      await expect.poll(() => sides(notice)).toEqual([12, 12]);
      if (view === "order")
        expect(
          foot.getBoundingClientRect().top - notice.getBoundingClientRect().bottom,
        ).toBeCloseTo(8);
      await refuse(el, "held.stale");
      await expect.poll(() => sides(notice)).toEqual([12, 12]);

      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      Object.assign(el, { submittedNotice: "Bill 1 cancelled" });
      await flush(el);
      const { left, right } = notice.getBoundingClientRect();
      expect([left, innerWidth - right]).toEqual([12, 12]);
    },
  );

  it.each([
    [...WIDE, 8],
    [844, 390, 8],
  ] as const)(
    "the table's status notice sits above the box (%i×%i, by %i)",
    async (width, height, by) => {
      const { el, order } = await atOrder([width, height]);
      const notice = inOrder(order, "till-table-status").shadowRoot!.querySelector<WtToast>(
        "[data-flash-notice]",
      )!;
      notice.message = "Bill requested";
      notice.show();
      await refuse(el, "held.stale");
      await expect.poll(() => gap(el, notice)).toBe(by);
    },
  );

  it("the box is hidden while a dish is dragged", async () => {
    const { el, order } = await atOrder(WIDE, undefined, sentDishes);
    await addDish(el, order);
    await expect.poll(() => order.draftStore!.lines[0]!.draftLineId).toBeDefined();
    await refuse(el, "held.stale");
    const visible = () => boxes(el)[0]!.checkVisibility({ visibilityProperty: true });
    expect(visible()).toBe(true);
    const grip = inOrder(order, '[data-draft-grip="0"]');
    const start = point(grip);
    pointer(grip, "pointerdown", start);
    pointer(window, "pointermove", { x: start.x, y: start.y + 20 });
    await flush(el);
    expect(inOrder(order, ".order-dock till-drag-bin")).not.toBeNull();
    expect(visible()).toBe(false);
    pointer(window, "pointerup", start);
    await flush(el);
    expect(visible()).toBe(true);
  });
});

describe("A1976 the box floats above the foot in every case, and moves no button", () => {
  const where = (nodes: HTMLElement[]) =>
    JSON.stringify(nodes.map((node) => node.getBoundingClientRect()));

  /** Where `nodes` sit once they have not moved for ten frames. */
  async function settled(nodes: HTMLElement[]): Promise<string> {
    let last = where(nodes);
    for (let frames = 0; frames < 10;) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const next = where(nodes);
      frames = next === last ? frames + 1 : 0;
      last = next;
    }
    return last;
  }

  /** The box floats 8 above `foot`, and `kept` sits where it sat before the box came, and after ✕. */
  async function expectFloats(
    el: TillApp,
    foot: HTMLElement,
    kept: HTMLElement[],
    before: string,
  ): Promise<void> {
    await still(el, foot);
    await expectAbove(el, foot);
    expect(where(kept)).toBe(before);
    for (const box of boxes(el).reverse()) await userEvent.click(close(box)!);
    await expect.poll(() => boxes(el)).toEqual([]);
    expect(where(kept)).toBe(before);
  }

  it("sideways, a tap on greyed Pay floats the box and moves neither Pay nor the foot", async () => {
    const { el, order } = await atOrder([844, 390], undefined, sentDishes);
    await addDish(el, order);
    const foot = inOrder(order, ".order-dock");
    const kept = [foot, inOrder(order, "[data-pay-sheet]")];
    const before = await settled(kept);
    await userEvent.click(inOrder(order, "[data-pay-sheet]"));
    await flush(el);
    await expectFloats(el, foot, kept, before);
    expect(foot.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
  });

  it.each<[string, CounterError]>([
    ["Refund", { excess: "5.00" }],
    ["a second message", twoMessages],
  ])("sideways, a box with %s floats and moves nothing", async (_, error) => {
    const { el, order } = await atOrder([844, 390]);
    await addDish(el, order);
    const foot = inOrder(order, ".order-dock");
    const kept = [foot, inOrder(order, "[data-pay-sheet]")];
    const before = await settled(kept);
    await refuse(el, error);
    await expectFloats(el, foot, kept, before);
  });

  it("sideways, floats above the foot and its Undo bar, which stay where they were", async () => {
    const { el, order } = await atOrder([844, 390]);
    await addDish(el, order);
    await addDish(el, order);
    await tickToSelect(order);
    await userEvent.click(inOrder(order, "[data-draft-remove]"));
    await flush(el);
    const foot = inOrder(order, ".order-dock");
    const kept = [foot, inOrder(order, ".order-dock [data-undo-bar]")];
    const before = await settled(kept);
    await refuse(el, "held.stale");
    await expectFloats(el, foot, kept, before);
  });

  it("sideways, floats above the phone menu's foot, its Last added strip where it was", async () => {
    const { el, order } = await atOrder([740, 360]);
    await showView(order, "menu", { ifShown: true });
    await addDish(el, order);
    const foot = inOrder(order, ".menu-sheet-footer");
    const kept = [foot, inOrder(order, ".menu-sheet-footer till-last-added")];
    const before = await settled(kept);
    await refuse(el, "held.stale");
    await expectFloats(el, foot, kept, before);
  });

  async function unansweredPayment() {
    const shown = await atOrder(PHONE, undefined, {
      recordSale: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await showView(shown.order, "order", { ifShown: true });
    emit(shown.order, "pay-tab", { method: "cash", amount: "150.00" });
    await expect.poll(() => boxes(shown.el)).toHaveLength(1);
    return shown;
  }

  it("a payment to confirm on the phone's hidden order takes no room in the menu's foot", async () => {
    const { el, order } = await unansweredPayment();
    Object.assign(el, { errorKey: undefined });
    await showView(order, "menu");
    const foot = inOrder(order, ".menu-sheet-footer");
    const height = foot.getBoundingClientRect().height;
    expect(inOrder(order, "till-tender-pay").checkVisibility()).toBe(false);
    await refuse(el, "held.stale");
    await expectAbove(el, foot);
    expect(foot.getBoundingClientRect().height).toBe(height);
  });

  it.each<[string, CounterError | undefined]>([
    ["the box", undefined],
    ["a box with Refund", { excess: "5.00" }],
  ])(
    "on a phone, %s floats above the foot clear of Confirm payment, and ✕ moves neither",
    async (_, error) => {
      const { el, order } = await unansweredPayment();
      const foot = inOrder(order, ".order-dock");
      const confirm = inOrder(order, "till-tender-pay").shadowRoot!.querySelector<HTMLElement>(
        ".confirm",
      )!;
      const kept = [foot, confirm];
      const raised = (el as unknown as { errorKey: CounterError }).errorKey;
      await still(el, foot);
      await userEvent.click(close(boxes(el)[0]!)!);
      await expect.poll(() => boxes(el)).toEqual([]);
      await settled(kept);
      const footBefore = where([foot]);
      await refuse(el, error ?? raised);
      await still(el, foot);
      await expectAbove(el, foot);
      expect(where([foot])).toBe(footBefore);
      await expectClear(el, confirm);
      const shown = await settled(kept);
      for (const box of boxes(el).reverse()) await userEvent.click(close(box)!);
      await expect.poll(() => boxes(el)).toEqual([]);
      expect(await settled(kept)).toBe(shown);
    },
  );
});

describe("A1976 what a refusal holds sets its spacing and where its sign and ✕ sit", () => {
  it.each<[string, CounterError, { sign: string; close: string; clear: number }]>([
    ["a plain sentence", lateChange, { sign: "middle", close: "middle", clear: 4 }],
    ["Open recovery", recovery, { sign: "middle", close: "middle", clear: 4 }],
    ["Refund", { excess: "5.00" }, { sign: "first line", close: "sign", clear: 10 }],
    ["Full invoice", fullInvoice, { sign: "first line", close: "sign", clear: 10 }],
    ["a second message", twoMessages, { sign: "first line", close: "sign", clear: 10 }],
  ])("%s", async (_, error, expected) => {
    const { el, order } = await atOrder(PHONE);
    await showView(order, "order", { ifShown: true });
    await refuse(el, error);
    await still(el, inOrder(order, ".order-dock"));
    const [box] = boxes(el);
    const middle = ({ top, height }: DOMRect) => top + height / 2;
    const inBox = (selector: string) =>
      box!.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(
      box!.querySelector(".error-part") ?? box!.querySelector("[slot=message]")!,
    );
    const text = [...range.getClientRects()].find((line) => line.height > 0)!;
    const all = inBox("[part=bar]");
    const near = (a: number, b: number) => Math.abs(a - b) < 1;
    const sign = middle(inBox("[data-danger-icon]"));
    const ended = middle(inBox("wt-icon-button"));
    expect(middle(all) - middle(text)).toBeGreaterThan(5);
    expect({
      sign: near(sign, middle(all)) ? "middle" : near(sign, middle(text)) ? "first line" : sign,
      close: near(ended, middle(all)) ? "middle" : near(ended, sign) ? "sign" : ended,
      clear: Math.round(all.bottom - inBox(".message").bottom - 1),
    }).toEqual(expected);
  });
});

/** WCAG's contrast between two `rgb()` colours. */
function contrast(a: string, b: string): number {
  const light = (colour: string) => {
    const [r, g, blue] = rgb(colour).map((value) => {
      const part = value / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * blue!;
  };
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
}

describe.each(["light", "dark"] as const)("A1976 what a refusal carries, %s theme", (theme) => {
  it("keeps the recovery link, underlined, in the words' colour", async () => {
    const { el } = await atOrder(WIDE, theme);
    await refuse(el, recovery);
    const box = boxes(el)[0]!;
    await drawn(box.querySelector("a[data-recovery]")!);
    const link = getComputedStyle(box.querySelector("a[data-recovery]")!);
    const fill = getComputedStyle(bar(box));
    expect(link.color).toBe(fill.color);
    expect(link.textDecorationLine).toBe("underline");
    expect(contrast(link.color, fill.backgroundColor)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps two messages apart with a line in the box's edge colour", async () => {
    const { el } = await atOrder(WIDE, theme);
    await refuse(el, twoMessages);
    const box = boxes(el)[0]!;
    const parts = [...box.querySelectorAll<HTMLElement>(".error-part")];
    expect(parts).toHaveLength(2);
    await drawn(parts[1]!);
    const line = getComputedStyle(parts[1]!);
    expect(parseFloat(line.borderTopWidth)).toBeGreaterThan(0);
    const edge = getComputedStyle(bar(box));
    expect(line.borderTopColor).toBe(edge.borderTopColor);
    expect(line.borderTopColor).not.toBe(edge.color);
  });

  it.each([
    [{ excess: "5.00" }, "refund-excess", "[data-refund-excess]"],
    [
      { orderOverLimit: "400.00", fullInvoice: true },
      "choose-invoice",
      "[data-over-limit-full-invoice]",
    ],
  ] as const)("keeps its button working (%o)", async (error, event, selector) => {
    const { el } = await atOrder(PHONE, theme);
    await showView(tableOrder(el)!, "order", { ifShown: true });
    await refuse(el, error as CounterError);
    const pressed = vi.fn((sent: Event) => sent.stopImmediatePropagation());
    el.shadowRoot!.addEventListener(event, pressed, { capture: true });
    await userEvent.click(boxes(el)[0]!.querySelector<HTMLElement>(selector)!);
    expect(pressed).toHaveBeenCalledOnce();
    await expectAbove(el, inOrder(tableOrder(el)!, ".order-dock"));
  });
});

describe("A1976 the box says a payment's outcome once, and never covers the next step", () => {
  const confirmOf = (order: TillTableOrderScreen) =>
    inOrder(order, "till-tender-pay").shadowRoot!.querySelector<HTMLElement>(".confirm")!;
  const saidInFlow = (order: TillTableOrderScreen) =>
    [
      ...inOrder(order, "till-tender-pay").shadowRoot!.querySelectorAll<HTMLElement>(
        "[role=status]",
      ),
    ].map(words);

  async function unanswered(
    size: readonly [number, number],
    method: "cash" | "card" = "cash",
    fontSize?: number,
  ) {
    const shown = await atOrder(size, undefined, {
      ...sentDishes,
      recordSale: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    if (fontSize !== undefined) shown.host.style.setProperty("--wt-font-size-md", `${fontSize}px`);
    await showView(shown.order, "order", { ifShown: true });
    emit(shown.order, "pay-tab", { method, amount: "150.00" });
    await expect.poll(() => boxes(shown.el).map(words)).toEqual([t("sale.unconfirmed")]);
    await still(shown.el, inOrder(shown.order, ".order-dock"));
    return shown;
  }

  it.each(["cash", "card"] as const)(
    "a %s payment that got no answer says so in the box only, and ✕ does not bring it back",
    async (method) => {
      const { el, order } = await unanswered(PHONE, method);
      expect(confirmOf(order).checkVisibility()).toBe(true);
      expect(saidInFlow(order)).not.toContain(t("sale.unconfirmed"));
      await userEvent.click(close(boxes(el)[0]!)!);
      await expect.poll(() => boxes(el)).toEqual([]);
      await order.updateComplete;
      expect(saidInFlow(order)).not.toContain(t("sale.unconfirmed"));
    },
  );

  it("the payment's own line stays while the box says something else", async () => {
    const { el, order } = await unanswered(PHONE);
    await refuse(el, "held.stale");
    await expect.poll(() => saidInFlow(order)).toContain(t("sale.unconfirmed"));
  });

  it.each(
    [[390, 844] as const, [390, 667] as const, [844, 390] as const, WIDE].flatMap((size) =>
      [14, 16].map((font) => [size[0], size[1], font] as const),
    ),
  )("at %i×%i in %i px text, Confirm payment stays clear of the box", async (w, h, font) => {
    const { el, order } = await unanswered([w, h], "cash", font);
    await expectClear(el, confirmOf(order));
  });

  /** The box's top stands one `--wt-space-4` below `button`'s bottom, within a pixel. */
  async function expectGapAbove(el: TillApp, button: HTMLElement): Promise<void> {
    const gap = parseFloat(getComputedStyle(button).getPropertyValue("--wt-space-4"));
    await expect
      .poll(() => {
        const top = Math.min(...boxes(el).map((box) => bar(box).getBoundingClientRect().top));
        return Math.round((top - button.getBoundingClientRect().bottom) * 10) / 10;
      })
      .toSatisfy((drawn: number) => Math.abs(drawn - gap) <= 1);
  }

  it.each(
    [
      [390, 844] as const,
      [390, 667] as const,
      [844, 390] as const,
      WIDE,
      [1280, 800] as const,
    ].flatMap((size) => [14, 16].map((font) => [size[0], size[1], font] as const)),
  )(
    "at %i×%i in %i px text, Confirm payment stops one gap above the box, clear of its shadow",
    async (w, h, font) => {
      const { el, order } = await unanswered([w, h], "cash", font);
      await expectGapAbove(el, confirmOf(order));
    },
  );

  it.each([PHONE, [1280, 800] as const])(
    "at %i×%i, a card payment that got no answer leaves its Confirm payment clear of the box",
    async (w, h) => {
      const { el, order } = await unanswered([w, h], "card");
      await expectClear(el, confirmOf(order));
      await expectGapAbove(el, confirmOf(order));
    },
  );

  it.each(both)(
    "at %i×%i, the box raised over Confirm payment again leaves it clear",
    async (w, h) => {
      const { el, order } = await unanswered([w, h]);
      await userEvent.click(close(boxes(el)[0]!)!);
      await expect.poll(() => boxes(el)).toEqual([]);
      await refuse(el, { excess: "5.00" });
      await still(el, inOrder(order, ".order-dock"));
      await expectClear(el, confirmOf(order));
    },
  );
});
