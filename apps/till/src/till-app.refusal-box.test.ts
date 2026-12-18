import { reportMissingSection } from "./widgets/refusal-box.js";
import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";
import { modalOpen } from "@waitron/ui/src/modal-layer.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { menu } from "../test/allergy-app-fixture.js";
import { diskFullNotice } from "../test/bill-pay-app.js";
import { orderFootLines, pressOrder } from "../test/order-refusal.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { asPage } from "../test/page-layout.js";
import {
  drafts,
  emit,
  flush,
  lock,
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
import { scrollAreaOf } from "./widgets/row-text.js";
import {
  lineNoteBox,
  tokenColour,
  rgb,
  startCounterBasket,
  type Theme,
} from "./widgets/test-helpers.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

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

/** A refusal a change to a dish leaves standing. */
const STAYS = "sale.unconfirmed";

const sentDishes = { readCurrentOrders: vi.fn(async () => current()) };

const PHONE = [390, 844] as const;
const WIDE = [1024, 768] as const;
const both = [PHONE, WIDE];

/** The red lines shown in the order screen's foot. */
const lines = (el: TillApp) => orderFootLines(el.shadowRoot!);
const box = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-refusal-stack] wt-banner") ??
  shell(el)
    ?.querySelector("till-floor-screen")
    ?.shadowRoot?.querySelector<HTMLElement>("[data-floor-refusal] wt-banner") ??
  null;
const words = (node: Element | null | undefined) => node?.textContent?.trim();
const inOrder = (order: TillTableOrderScreen, selector: string) =>
  order.shadowRoot!.querySelector<HTMLElement>(selector)!;

async function refuse(el: TillApp, errorKey: CounterError): Promise<void> {
  Object.assign(el, { errorKey });
  await flush(el);
}

/** A press on the order screen, away from its controls, and what follows from it. */
async function press(el: TillApp): Promise<void> {
  await pressOrder(el);
  await flush(el);
}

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
  pastEarlyPress();
}

/** Every line shown is drawn inside `foot`, and is seen. */
async function expectIn(el: TillApp, foot: HTMLElement): Promise<void> {
  expect(foot.checkVisibility()).toBe(true);
  expect(lines(el).length).toBeGreaterThan(0);
  for (const line of lines(el)) {
    expect(composedContains(foot, line)).toBe(true);
    await expect.poll(() => line.checkVisibility()).toBe(true);
  }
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

/** `button` is wholly clear of every line, and a tap at its centre reaches it. */
async function expectClear(el: TillApp, button: HTMLElement): Promise<void> {
  await expect
    .poll(() => {
      const at = button.getBoundingClientRect();
      const covered = lines(el).some((line) => {
        const drawn = line.getBoundingClientRect();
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

const oldWidth = innerWidth,
  oldHeight = innerHeight;
afterEach(async () => {
  await page.viewport(oldWidth, oldHeight);
});

describe("A2037 a refusal on the table's order is the red line in its foot", () => {
  it.each(both)(
    "shows in the order's foot above Pay and moves nothing (%i×%i)",
    async (...size) => {
      const { el, order } = await atOrder(size);
      await showView(order, "order", { ifShown: true });
      const top = order.getBoundingClientRect().top;
      const foot = inOrder(order, ".order-dock");
      const pay = inOrder(order, "[data-pay-sheet]");
      const payAt = await settled([pay]);

      await refuse(el, "held.stale");

      expect(lines(el).map(words)).toEqual([t("held.stale")]);
      expect(lines(el)[0]!.getAttribute("role")).toBe("alert");
      expect(box(el)).toBeNull();
      await expectIn(el, foot);
      expect(getComputedStyle(lines(el)[0]!).fontSize).toBe("16px");
      expect(order.getBoundingClientRect().top).toBe(top);
      expect(await settled([pay])).toBe(payAt);
      expect(lines(el)[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        pay.getBoundingClientRect().top,
      );
    },
  );

  it.each(both)(
    "ends at the press that brings an Undo bar, and shows in the foot with it (%i×%i)",
    async (...size) => {
      const { el, order } = await atOrder(size);
      await showView(order, "order", { ifShown: true });
      await addDish(el, order);
      await addDish(el, order);
      await refuse(el, STAYS);
      await tickToSelect(order);
      await userEvent.click(inOrder(order, "[data-draft-remove]"));
      await flush(el);
      expect(inOrder(order, ".order-dock [data-undo-bar]").checkVisibility()).toBe(true);
      expect(lines(el)).toEqual([]);
      await refuse(el, STAYS);
      expect(lines(el).map(words)).toEqual([t(STAYS)]);
      expect(inOrder(order, ".order-dock [data-undo-bar]").checkVisibility()).toBe(true);
      await expectIn(el, inOrder(order, ".order-dock"));
    },
  );

  it("shows in the phone menu's foot once the menu has risen, Last added included", async () => {
    const { el, order } = await atOrder(PHONE);
    await showView(order, "order", { ifShown: true });
    await refuse(el, STAYS);
    const sheet = inOrder(order, "[data-menu-sheet]");
    sheet.style.setProperty("--wt-duration-move", "300ms");
    await showView(order, "menu");
    expect(lines(el)).toEqual([]);
    await refuse(el, STAYS);
    const rise = sheet.getAnimations();
    expect(rise).toHaveLength(1);
    await rise[0]!.finished;
    const foot = inOrder(order, ".menu-sheet-footer");
    await expectIn(el, foot);

    await addDish(el, order);
    expect(lines(el)).toHaveLength(1);
    expect(inOrder(order, ".menu-sheet-footer till-last-added").checkVisibility()).toBe(true);
    await expectIn(el, foot);
  });

  it("shows in the phone menu's foot with its Undo bar up", async () => {
    const { el, order } = await atOrder(PHONE);
    await showView(order, "menu", { ifShown: true });
    await addDish(el, order);
    await refuse(el, STAYS);
    await userEvent.click(await lastAddedStep(inOrder(order, "[data-menu-sheet]"), -1));
    await flush(el);
    const undo = inOrder(order, ".menu-sheet-footer [data-undo-bar]");
    expect(undo.checkVisibility()).toBe(true);
    expect(lines(el)).toEqual([]);
    await refuse(el, STAYS);
    expect(undo.checkVisibility()).toBe(true);
    expect(lines(el)).toHaveLength(1);
    await expectIn(el, inOrder(order, ".menu-sheet-footer"));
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
    await expectIn(el, inOrder(order, ".order-dock"));
    await page.viewport(...PHONE);
    await resized(order);
    await showView(order, "order", { ifShown: true });
    await expectIn(el, inOrder(order, ".order-dock"));
    await settled(lines(el));
    expect(errors).toEqual([]);
  });
});

describe("A2037 moving between an order and the floor", () => {
  it.each(both)("on the floor, and again after leaving an order (%i×%i)", async (...size) => {
    const { el, order } = await atOrder(size);
    await refuse(el, "held.stale");
    expect(lines(el)).toHaveLength(1);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(order.isConnected).toBe(false);
    expect(tableOrder(el)).toBeNull();
    await refuse(el, "held.stale");
    expect(lines(el)).toEqual([]);
    expect(words(box(el))).toBe(t("held.stale"));
  });

  it("on the floor before any order was opened", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(till) });
    await toFloor(el);
    await refuse(el, "held.stale");
    expect(lines(el)).toEqual([]);
    expect(words(box(el))).toBe(t("held.stale"));
  });

  it("with the line between two messages separated in the floating box", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(till) });
    await toFloor(el);
    await refuse(el, twoMessages);
    await expect.poll(() => box(el)?.querySelector(".error-part")?.checkVisibility()).toBe(true);
    const line = getComputedStyle(box(el)!.querySelector(".error-part + .error-part")!);
    expect(parseFloat(line.borderTopWidth)).toBeGreaterThan(0);
    expect(line.borderTopColor).toBe(tokenColour(el.shadowRoot!, "--wt-color-danger-pulse-dim"));
  });

  it("keeps the loading order’s Menu button clear of the line", async () => {
    const { el, order } = await atOrder(PHONE);
    Object.assign(el, { tableOpening: true });
    await refuse(el, "held.stale");
    await resized(order);
    const foot = inOrder(order, ".loading-foot");
    const line = foot.querySelector(".form-message");
    expect(words(line)).toBe(t("held.stale"));
    expect(line!.getBoundingClientRect().top - foot.getBoundingClientRect().top).toBeCloseTo(11, 0);
    expect(line!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      foot.querySelector("wt-button")!.getBoundingClientRect().top,
    );
    expect(box(el)).toBeNull();
  });

  it("clears the missing section at the table menu's next press or search", async () => {
    const { el, order } = await atOrder(PHONE);
    await showView(order, "menu", { ifShown: true });
    const menu = inOrder(order, "till-menu-browser");
    const missing = async () => {
      reportMissingSection(menu, true);
      await flush(el);
      expect(lines(el).map(words)).toEqual([t("menu.not_found")]);
      await expectIn(el, inOrder(order, ".menu-sheet-footer"));
    };
    await missing();
    menu.click();
    await flush(el);
    expect(lines(el)).toEqual([]);
    await missing();
    const input = menu.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    input.value = "tea";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await flush(el);
    expect(lines(el)).toEqual([]);
  });

  it("while the weighing keypad has the phone menu's foot", async () => {
    const { el, order } = await atOrder(PHONE);
    await showView(order, "menu", { ifShown: true });
    await refuse(el, "held.stale");
    expect(lines(el)).toHaveLength(1);
    const browser = inOrder(order, "till-menu-browser");
    emit(browser, "weighing-change", { weighing: true });
    await flush(el);
    expect(inOrder(order, ".menu-sheet-footer").checkVisibility()).toBe(false);
    expect(lines(el).filter((line) => line.checkVisibility())).toEqual([]);
    expect(box(el)).toBeNull();
    emit(browser, "weighing-change", { weighing: false });
    await flush(el);
    expect(box(el)).toBeNull();
    await expectIn(el, inOrder(order, ".menu-sheet-footer"));
  });
});

describe("A1976 each refusal goes by itself", () => {
  it.each(both)(
    "a tap on greyed Pay ends a standing late-change refusal, starts nothing and shows its own line; a press ends it (%i×%i)",
    async (...size) => {
      const { el, order } = await atOrder(size);
      await addDish(el, order);
      await showView(order, "order", { ifShown: true });
      await refuse(el, lateChange);
      expect(lines(el)).toHaveLength(1);
      const started = vi.fn();
      for (const name of ["bill-pay", "pay-presented", "pay-tab"])
        el.shadowRoot!.addEventListener(name, started);

      await userEvent.click(inOrder(order, "[data-pay-sheet]"));
      await flush(el);

      expect(started).not.toHaveBeenCalled();
      expect(lines(el).map(words)).toEqual([t("bill_pay.unsent")]);
      await expectIn(el, inOrder(order, ".order-dock"));

      await press(el);
      expect(lines(el)).toEqual([]);
    },
  );

  async function unsentShown(overrides?: Record<string, unknown>) {
    const shown = await atOrder(WIDE, undefined, overrides);
    await addDish(shown.el, shown.order);
    await userEvent.click(inOrder(shown.order, "[data-pay-sheet]"));
    await flush(shown.el);
    expect(lines(shown.el).map(words)).toEqual([t("bill_pay.unsent")]);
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
    expect(lines(el)).toHaveLength(1);
    order.draftStore!.setLineExtras(0, { note: "no nuts" });
    await flush(el);
    expect(lines(el)).toEqual([]);

    await userEvent.click(inOrder(order, "[data-pay-sheet]"));
    await flush(el);
    expect(lines(el)).toHaveLength(1);
    await addDish(el, order);
    expect(lines(el)).toEqual([]);
  });

  it("the unsent sentence goes when the dishes are being sent", async () => {
    const { el, order } = await unsentShown();
    order.draftStore!.sending = true;
    await flush(el);
    expect(lines(el)).toEqual([]);
  });

  it("the unsent sentence goes with the order", async () => {
    const { el } = await unsentShown();
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    expect(lines(el)).toEqual([]);
    expect(box(el)).toBeNull();
  });

  it("the box's own refusal for the bill on screen names no bill, says it once, and a press ends it", async () => {
    const { el } = await unsentShown();
    await refuse(el, { unsentBill: { billId: "wo-check" } });
    expect(lines(el)).toHaveLength(2);
    expect(words(lines(el)[0])).not.toBe(t("bill_pay.unsent"));
    expect(words(lines(el)[0])).toContain(t("bill_pay.unsent"));
    await refuse(el, { unsentBill: { billId: "wo-4" } });
    expect(lines(el).map(words)).toEqual([t("bill_pay.unsent")]);
    await press(el);
    expect(lines(el)).toEqual([]);
  });

  it("the unsent sentence goes when dishes are being selected", async () => {
    const { el, order } = await unsentShown();
    await tickToSelect(order);
    await flush(el);
    expect(lines(el)).toEqual([]);
  });

  it.each(both)("at %i×%i, a press ends it and moves no button", async (...size) => {
    const { el, order } = await atOrder(size);
    await refuse(el, STAYS);
    const pay = inOrder(order, "[data-pay-sheet]");
    const before = await settled([pay]);
    const pressed = vi.fn();
    pay.addEventListener("click", pressed);
    await press(el);
    expect(lines(el)).toEqual([]);
    expect(await settled([pay])).toBe(before);
    expect(pressed).not.toHaveBeenCalled();
  });

  it("a press does not end the start-up failure", async () => {
    const { el } = await atOrder(WIDE);
    await refuse(el, "boot.error");
    const said = lines(el).map(words);
    expect(said).toHaveLength(1);
    await press(el);
    expect(lines(el).map(words)).toEqual(said);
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
      const said = words(lines(el)[0]);
      await press(el);
      expect(lines(el)).toEqual([]);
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

  it("a press ends Print bill's refusal and the other, and pressing Print bill again repeats the same request", async () => {
    const { el, order } = await atOrder(WIDE);
    const endMeal = vi.fn().mockRejectedValue({ code: "server.internal" });
    Object.assign((el as unknown as { api: object }).api, { endMeal });
    emit(order, "end-meal", { workingOrderId: "wo-4" });
    await expect.poll(() => lines(el).map(words)).toEqual([t("meal_end.unconfirmed")]);
    await refuse(el, "held.stale");
    expect(lines(el).map(words)).toEqual([t("meal_end.unconfirmed"), t("held.stale")]);
    await expectIn(el, inOrder(order, ".order-dock"));
    const sends = endMeal.mock.calls.length;

    await press(el);
    expect(lines(el)).toEqual([]);

    emit(order, "end-meal", { workingOrderId: "wo-4" });
    await expect.poll(() => endMeal.mock.calls.length).toBeGreaterThan(sends);
    expect(new Set(endMeal.mock.calls.map(([, body]) => body.submissionId)).size).toBe(1);
    await expect.poll(() => lines(el).map(words)).toContain(t("meal_end.unconfirmed"));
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

  /** Adds a Beer as a change that is not a press (a dish dragged to another course is one). */
  async function changeDish(el: TillApp, order: TillTableOrderScreen): Promise<void> {
    await expect.poll(() => order.products.some((product) => product.name === "Beer")).toBe(true);
    order.draftStore!.addProduct(
      order.products.find((product) => product.name === "Beer")!,
      "1",
    );
    await flush(el);
  }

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
        expect(lines(el).map(words)).toEqual([t("sale.error")]);
        await act();
        await flush(el);
        expect(dishes(order)).toEqual(then);
        expect(lines(el).map(words)).toEqual([]);
        expect(box(el)).toBeNull();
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
    expect(lines(el)).toHaveLength(1);
    await tapDish(el, order);
    expect(dishes(order)).toEqual(["Beer ×1"]);
    expect(lines(el).map(words)).toEqual([]);
  });

  it.each(both)(
    "Print bill's goes too, and pressing again repeats the same request (%i×%i)",
    async (...size) => {
      const { el, order } = await atMenu(size);
      const endMeal = vi.fn().mockRejectedValue({ code: "server.internal" });
      Object.assign((el as unknown as { api: object }).api, { endMeal });
      emit(order, "end-meal", { workingOrderId: "wo-4" });
      await expect.poll(() => lines(el).map(words)).toEqual([t("meal_end.unconfirmed")]);
      const sends = endMeal.mock.calls.length;

      await tapDish(el, order);
      expect(lines(el).map(words)).toEqual([]);
      await saved(order);

      emit(order, "end-meal", { workingOrderId: "wo-4" });
      await expect.poll(() => lines(el).map(words)).toEqual([t("meal_end.unconfirmed")]);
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
    expect(lines(el).map(words)).toEqual([t("sale.error")]);

    await reread(el);
    expect(lines(el).map(words)).toEqual([t("sale.error")]);

    const own = drafts.drafts[0]!;
    drafts.save("v1", {
      billId: "wo-4",
      draftId: own.id,
      revision: own.revision,
      lines: [{ ...own.lines[0]!, quantity: "4" }],
    });
    await reread(el);
    expect(dishes(order)).toEqual(["Beer ×4"]);
    expect(lines(el).map(words)).toEqual([t("sale.error")]);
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
    expect(lines(el).map(words)).toEqual([t("sale.error")]);
  });

  it("a save refused because of the dish just added is said, and stays until the next change", async () => {
    const saveDraft = vi.fn().mockRejectedValue({ code: "product.not_sold_separately" });
    const { el, order } = await atMenu(WIDE, { saveDraft });
    await refuse(el, "sale.error");
    await tapDish(el, order);
    expect(lines(el).map(words)).toEqual([]);
    await expect.poll(() => lines(el)).toHaveLength(1);
    const said = codeMessage("product.not_sold_separately");
    expect(lines(el).map(words)).toEqual([said]);
    await reread(el);
    expect(lines(el).map(words)).toEqual([said]);

    saveDraft.mockImplementation(drafts.saveDraft);
    await tapDish(el, order, "Steak");
    expect(lines(el).map(words)).toEqual([]);
    await saved(order);
    expect(lines(el).map(words)).toEqual([]);
  });

  it("a payment that got no answer stays through a dish changed without a press, and a press ends it", async () => {
    const { el, order } = await atMenu(PHONE, {
      recordSale: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await showView(order, "order", { ifShown: true });
    emit(order, "pay-tab", { method: "cash", amount: "150.00" });
    await expect.poll(() => lines(el).map(words)).toEqual([t("sale.unconfirmed")]);
    await changeDish(el, order);
    expect(dishes(order)).toEqual(["Beer ×1"]);
    expect(lines(el).map(words)).toEqual([t("sale.unconfirmed")]);
    await press(el);
    expect(lines(el).map(words)).toEqual([]);
  });

  /** What says what became of a payment, and the start-up failure. */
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
    "tender.owed_changed",
    "tender.owed_changed_manual_card",
    { code: "invoice_delivery.email_unavailable", printedInstead: true },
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
    { code: "invoice.choice_changed" },
    "take_payment.not_permitted",
    "table.draft_save_failed",
    { code: "draft.out_of_date" },
    { code: "sif.allocation_invalid", recoveryUrl: "/recovery/fiscal-conflict" },
    { excess: "5.00" },
    lateChange,
  ];
  it.each(
    [...stays, ...goes].map(
      (error) => [error, stays.includes(error), error === "boot.error"] as const,
    ),
  )(
    "%j stays through a dish changed without a press: %s, and through a tap on a dish: %s",
    async (error, throughChange, throughTap) => {
      const { el, order } = await atMenu(WIDE);
      await refuse(el, error);
      const said = lines(el).map(words);
      expect(said).toHaveLength(1);
      await changeDish(el, order);
      const changed = lines(el).map(words).join() === said.join();
      await refuse(el, error);
      await tapDish(el, order);
      expect([changed, lines(el).map(words).join() === said.join()]).toEqual([
        throughChange,
        throughTap,
      ]);
    },
  );

  it("closing an order refusal does not bring back an earlier NFC refusal", async () => {
    const { el } = await atOrder(WIDE);
    Object.assign(el, {
      nfcNotice: {
        message: "Old tag",
        tone: "refusal",
        scanUnavailable: true,
      },
    });
    await flush(el);
    expect(words(lines(el)[0])).toBe(t("equipment.scan_not_available"));
    expect(el.shadowRoot!.querySelector<WtToast>("[data-nfc-notice]")?.open).toBe(false);
    await refuse(el, "held.stale");
    await press(el);
    expect(lines(el)).toEqual([]);
  });

  it("closing an NFC refusal preserves the last closed payment outcome", async () => {
    const { el } = await atOrder(WIDE);
    await refuse(el, "sale.charged_disk_full");
    await press(el);
    Object.assign(el, {
      nfcNotice: {
        message: "Old tag",
        tone: "refusal",
        scanUnavailable: true,
      },
    });
    await flush(el);
    expect(words(lines(el)[0])).toBe(t("equipment.scan_not_available"));
    await press(el);

    Object.assign(el, { staffNotices: [diskFullNotice] });
    await flush(el);
    expect(words(el.shadowRoot!.querySelector("wt-stop-screen > p"))).toBe(
      t("sale.charged_disk_full"),
    );
  });

  it("the disk-full screen keeps the payment words of one closed before a dish", async () => {
    const { el, order } = await atMenu(WIDE);
    await refuse(el, "sale.charged_disk_full");
    await press(el);
    await tapDish(el, order);
    Object.assign(el, { staffNotices: [diskFullNotice] });
    await flush(el);
    expect(words(el.shadowRoot!.querySelector("wt-stop-screen > p"))).toBe(
      t("sale.charged_disk_full"),
    );
  });
});

describe("A2037 at the Counter, a refusal goes at the person's next change to a dish that is not a press", () => {
  async function atCounter([width, height]: readonly [number, number]) {
    await page.viewport(width, height);
    const { el, host } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu("v1")),
      listZoneOffers: vi.fn().mockResolvedValue(menu("v1")),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(["z1"])),
      smallScreen: width < 800,
    });
    asPage(host, el);
    await flush(el);
    emit(lock(el), "logged-in", {
      personId: "p1",
      displayName: "Ana",
      permissions: ["payment.take"],
    });
    await flush(el);
    await startCounterBasket(el);
    const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
    await expect.poll(() => counter.products.length).toBeGreaterThan(1);
    for (const name of ["Beer", "Steak"])
      counter.store.addProduct(
        counter.products.find((product) => product.name === name)!,
        "1",
      );
    await flush(el);
    return { el, counter };
  }
  type Counter = Awaited<ReturnType<typeof atCounter>>["counter"];

  const inCounter = (counter: Counter, selector: string) =>
    counter.shadowRoot!.querySelector<HTMLElement>(selector)!;
  const dishes = (counter: Counter) =>
    counter.store.lines.map((line) => `${line.product.name} ×${line.quantity}`);

  /** Lifts the first dish, and answers where it was picked up. */
  async function lift(el: TillApp, counter: Counter) {
    const grip = inCounter(counter, '[data-draft-grip="0"]');
    const start = point(grip);
    pointer(grip, "pointerdown", start);
    pointer(window, "pointermove", { x: start.x, y: start.y + 20 });
    await flush(el);
    expect(inCounter(counter, "[data-draft-bin]")).not.toBeNull();
    return start;
  }

  async function dragToBin(el: TillApp, counter: Counter): Promise<void> {
    await lift(el, counter);
    pointer(window, "pointerup", point(inCounter(counter, "[data-draft-bin]")));
    await flush(el);
  }

  async function openSheet(el: TillApp, counter: Counter): Promise<HTMLElement> {
    const basket = counter.shadowRoot!.querySelector("till-basket")!.shadowRoot!;
    await userEvent.click(basket.querySelector('[data-draft-row="0"]')!);
    const sheet = basket.querySelector<HTMLElement>('[data-draft-dish-sheet="0"]')!;
    await expect.poll(() => sheet.hasAttribute("data-open")).toBe(true);
    await flush(el);
    return sheet;
  }

  async function raiseIn(el: TillApp, counter: Counter, sheet: HTMLElement): Promise<void> {
    const stepper = counter.shadowRoot!.querySelector("[data-draft-open] wt-stepper")!;
    await userEvent.click(stepper.shadowRoot!.querySelector('button[data-step="1"]')!);
    await flush(el);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => sheet.hasAttribute("data-open")).toBe(false);
    await flush(el);
  }

  it.each(both)("dragging a dish to the bin ends it (%i×%i)", async (...size) => {
    const { el, counter } = await atCounter(size);
    await refuse(el, "sale.error");
    expect(lines(el).map(words)).toEqual([t("sale.error")]);
    await dragToBin(el, counter);
    expect(dishes(counter)).toEqual(["Steak ×1"]);
    expect(lines(el)).toEqual([]);
    expect(box(el)).toBeNull();
  });

  it.each(both)("changing the quantity in the dish's sheet ends it (%i×%i)", async (...size) => {
    const { el, counter } = await atCounter(size);
    const sheet = await openSheet(el, counter);
    await refuse(el, "sale.error");
    expect(lines(el).map(words)).toEqual([t("sale.error")]);
    await raiseIn(el, counter, sheet);
    expect(dishes(counter)).toEqual(["Beer ×2", "Steak ×1"]);
    expect(lines(el)).toEqual([]);
    expect(box(el)).toBeNull();
  });

  it("choosing a station leaves a new refusal visible until the next press", async () => {
    const { el, counter } = await atCounter(WIDE);
    counter.store.setLineMakeAt(0, "grill");
    emit(counter, "open-make-at", 0);
    const choice = () => el.shadowRoot!.querySelector("till-station-choice-dialog");
    await vi.waitFor(() => expect(choice()).not.toBeNull());
    await refuse(el, "sale.error");
    expect(box(el)).toBeNull();
    expect(Reflect.get(el, "errorKey")).toBe("sale.error");
    emit(choice()!, "station-chosen", { stationId: null });
    await flush(el);
    expect(counter.store.lines[0]!.makeAt).toBeUndefined();
    await expect.poll(() => lines(el).map(words)).toEqual([t("sale.error")]);
    await press(el);
    expect(lines(el)).toEqual([]);
    expect(box(el)).toBeNull();
  });

  it("what became of a payment stays through both", async () => {
    const { el, counter } = await atCounter(WIDE);
    const sheet = await openSheet(el, counter);
    await refuse(el, STAYS);
    await raiseIn(el, counter, sheet);
    expect(dishes(counter)).toEqual(["Beer ×2", "Steak ×1"]);
    expect(lines(el).map(words)).toEqual([t(STAYS)]);
    await dragToBin(el, counter);
    expect(dishes(counter)).toEqual(["Steak ×1"]);
    expect(lines(el).map(words)).toEqual([t(STAYS)]);
  });

  it("a change the basket refuses is said in place of the refusal before it", async () => {
    const { el, counter } = await atCounter(WIDE);
    await refuse(el, "sale.error");
    counter.store.canSelectProduct = () => false;
    counter.store.setLineQuantity(1, "2");
    await flush(el);
    expect(dishes(counter)).toEqual(["Beer ×1", "Steak ×1"]);
    expect(lines(el).map(words)).toEqual([t("menu.last_orders_ended")]);
  });

  it("the line is hidden while a dish is dragged, and back when it is put down where it was", async () => {
    const { el, counter } = await atCounter(WIDE);
    await refuse(el, "held.stale");
    const visible = () =>
      lines(el).some((line) => line.checkVisibility({ visibilityProperty: true }));
    expect(visible()).toBe(true);
    const start = await lift(el, counter);
    expect(visible()).toBe(false);
    pointer(window, "pointerup", start);
    await flush(el);
    expect(dishes(counter)).toEqual(["Beer ×1", "Steak ×1"]);
    expect(visible()).toBe(true);
  });
});

describe("A1976 a refusal around an open window", () => {
  const bands = (el: TillApp) => [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>("p.error, .error > .form-message"),
  ];

  async function settings(el: TillApp, open: boolean): Promise<void> {
    Object.assign(el, { deviceSettingsOpen: open });
    await flush(el);
    await expect.poll(modalOpen).toBe(open);
    await flush(el);
  }

  it.each(both)(
    "a late refusal stays on the order behind the focused window (%i×%i)",
    async (...size) => {
      const { el, order } = await atOrder(size);
      await addDish(el, order);
      await showView(order, "order", { ifShown: true });
      await userEvent.click(inOrder(order, "[data-pay-sheet]"));
      await flush(el);
      const before = lines(el).map(words);
      const foot = inOrder(order, ".order-dock");
      const pay = inOrder(order, "[data-pay-sheet]");
      const places = () => [order, pay].map((each) => each.getBoundingClientRect().toJSON());
      const at = places();

      await settings(el, true);
      expect(lines(el).map(words)).toEqual(before);
      expect(bands(el)).toEqual([]);
      const focus = deepActiveElement();
      await refuse(el, "held.stale");
      expect(modalOpen()).toBe(true);
      expect(deepActiveElement()).toBe(focus);
      expect(lines(el).map(words)).toEqual([t("held.stale"), ...before]);
      expect(bands(el)).toEqual([]);
      expect(el.shadowRoot!.querySelector("[data-refusal-stack]")).toBeNull();
      expect(places()).toEqual(at);

      await settings(el, false);
      expect(bands(el)).toEqual([]);
      expect(lines(el).map(words)).toEqual([t("held.stale"), t("bill_pay.unsent")]);
      await expectIn(el, foot);
      expect(places()).toEqual(at);
    },
  );

  it("editing a dish ends the visible print refusal while a new refusal waits", async () => {
    const { el, order } = await atOrder(WIDE);
    await addDish(el, order);
    Object.assign(el.api, { endMeal: vi.fn().mockRejectedValue({ code: "server.internal" }) });
    emit(order, "end-meal", { workingOrderId: "wo-4" });
    await expect.poll(() => lines(el).map(words)).toEqual([t("meal_end.unconfirmed")]);
    await settings(el, true);
    await refuse(el, "held.stale");
    order.draftStore!.setLineExtras(0, { note: "no nuts" });
    await settings(el, false);
    await expect.poll(() => lines(el).map(words)).toEqual([t("held.stale")]);
  });

  it("the same refusal raised again while the window is open appears on return", async () => {
    const { el } = await atOrder(WIDE);
    await refuse(el, "held.stale");
    await settings(el, true);
    Object.assign(el, { errorKey: undefined });
    await flush(el);
    await refuse(el, "held.stale");
    expect(modalOpen()).toBe(true);
    expect(lines(el).map(words)).toEqual([t("held.stale")]);
    expect(bands(el)).toEqual([]);
    await settings(el, false);
    expect(lines(el).map(words)).toEqual([t("held.stale")]);
  });

  it("a floor refusal waits for the window to close", async () => {
    const { el } = await mountApp({ getTill: vi.fn().mockResolvedValue(till) });
    await toFloor(el);
    await settings(el, true);
    await refuse(el, "held.stale");
    expect(box(el)).toBeNull();
    await settings(el, false);
    expect(words(box(el))).toBe(t("held.stale"));
  });
});

describe("A1976 what else is above the buttons", () => {
  /** How far `notice` ends above the first line. */
  const gap = (el: TillApp, notice: HTMLElement) =>
    Math.round(lines(el)[0]!.getBoundingClientRect().top - notice.getBoundingClientRect().bottom);

  it.each([
    [...PHONE, "order"],
    [...PHONE, "menu"],
    [...WIDE, "order"],
    [844, 390, "order"],
  ] as const)(
    "an ordinary notice stays clear above the line (%i×%i, %s)",
    async (width, height, view) => {
      const { el, order } = await atOrder([width, height]);
      await showView(order, view, { ifShown: true });
      Object.assign(el, { submittedNotice: "Bill 1 cancelled" });
      await refuse(el, "held.stale");
      const notice = el.shadowRoot!.querySelector<HTMLElement>("[data-submitted-toast]")!;
      await expect.poll(() => gap(el, notice)).toBeGreaterThanOrEqual(0);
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
      const floorBox = box(el)!;
      const bounds = floorBox.getBoundingClientRect();
      expect(notice.getBoundingClientRect()).toMatchObject({
        left: bounds.left,
        right: bounds.right,
      });
      expect(notice.getBoundingClientRect().bottom).toBeLessThan(bounds.top);
      emit(floorBox, "wt-close");
      await flush(el);
      expect(box(el)).toBeNull();
      const { left, right } = notice.getBoundingClientRect();
      expect([left, innerWidth - right]).toEqual([12, 12]);
    },
  );

  it.each([WIDE, [844, 390] as const])(
    "the table's status notice stays clear above the line (%i×%i)",
    async (width, height) => {
      const { el, order } = await atOrder([width, height]);
      const notice = inOrder(order, "till-table-status").shadowRoot!.querySelector<WtToast>(
        "[data-flash-notice]",
      )!;
      notice.message = "Bill requested";
      notice.show();
      await refuse(el, "held.stale");
      await expect.poll(() => gap(el, notice)).toBeGreaterThanOrEqual(0);
    },
  );

  it("the line is hidden while a dish is dragged", async () => {
    const { el, order } = await atOrder(WIDE, undefined, sentDishes);
    await addDish(el, order);
    await expect.poll(() => order.draftStore!.lines[0]!.draftLineId).toBeDefined();
    await refuse(el, "held.stale");
    const visible = () =>
      orderFootLines(el.shadowRoot!).some((line) =>
        line.checkVisibility({ visibilityProperty: true }),
      );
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

describe("A2037 the line shows in the foot in every case, and moves no button", () => {
  /** The line shows in `foot`, and `kept` sits where it sat before the line came, and after a press
   * ends it. */
  async function expectShown(
    el: TillApp,
    foot: HTMLElement,
    kept: HTMLElement[],
    before: string,
  ): Promise<void> {
    await expectIn(el, foot);
    expect(await settled(kept)).toBe(before);
    await press(el);
    await expect.poll(() => lines(el)).toEqual([]);
    expect(await settled(kept)).toBe(before);
  }

  it("sideways, a tap on greyed Pay shows the line and does not move Pay", async () => {
    const { el, order } = await atOrder([844, 390], undefined, sentDishes);
    await addDish(el, order);
    const foot = inOrder(order, ".order-dock");
    const kept = [inOrder(order, "[data-pay-sheet]")];
    const before = await settled(kept);
    await userEvent.click(inOrder(order, "[data-pay-sheet]"));
    await flush(el);
    await expectShown(el, foot, kept, before);
    expect(foot.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
  });

  it.each<[string, CounterError]>([
    ["Refund", { excess: "5.00" }],
    ["a second message", twoMessages],
  ])("sideways, a line with %s moves nothing", async (_, error) => {
    const { el, order } = await atOrder([844, 390]);
    await addDish(el, order);
    const foot = inOrder(order, ".order-dock");
    const kept = [inOrder(order, "[data-pay-sheet]")];
    const before = await settled(kept);
    await refuse(el, error);
    await expectShown(el, foot, kept, before);
  });

  /** The line shows in `foot`; `above`, drawn in the foot over its buttons, rises by the room the
   * line takes and stays clear of it, and `kept`, a button of the foot's, does not move. */
  async function expectRisen(
    el: TillApp,
    foot: HTMLElement,
    above: HTMLElement,
    kept: HTMLElement,
  ): Promise<void> {
    await settled([above, kept]);
    const [aboveAt, footAt] = [above, foot].map((node) => node.getBoundingClientRect().top);
    const keptAt = await settled([kept]);
    await refuse(el, "held.stale");
    await expectIn(el, foot);
    await settled([above, kept]);
    const room = footAt! - foot.getBoundingClientRect().top;
    expect(room).toBeGreaterThan(0);
    expect(aboveAt! - above.getBoundingClientRect().top).toBeCloseTo(room, 0);
    const line = lines(el)[0]!.getBoundingClientRect();
    expect(above.getBoundingClientRect().bottom).toBeLessThanOrEqual(line.top);
    expect(line.bottom).toBeLessThanOrEqual(kept.getBoundingClientRect().top);
    expect(await settled([kept])).toBe(keptAt);
  }

  it("sideways, shows in the foot with its Undo bar, which gives up the line's room", async () => {
    const { el, order } = await atOrder([844, 390]);
    await addDish(el, order);
    await addDish(el, order);
    await tickToSelect(order);
    await userEvent.click(inOrder(order, "[data-draft-remove]"));
    await flush(el);
    await expectRisen(
      el,
      inOrder(order, ".order-dock"),
      inOrder(order, ".order-dock [data-undo-bar] [data-undo]"),
      inOrder(order, "[data-pay-sheet]"),
    );
  });

  it("sideways, shows in the phone menu's foot, its Last added strip giving up the line's room", async () => {
    const { el, order } = await atOrder([740, 360]);
    await showView(order, "menu", { ifShown: true });
    await addDish(el, order);
    await expectRisen(
      el,
      inOrder(order, ".menu-sheet-footer"),
      inOrder(order, ".menu-sheet-footer till-last-added"),
      inOrder(order, ".menu-sheet-footer [data-menu-foot]"),
    );
  });

  async function unansweredPayment() {
    const shown = await atOrder(PHONE, undefined, {
      recordSale: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await showView(shown.order, "order", { ifShown: true });
    emit(shown.order, "pay-tab", { method: "cash", amount: "150.00" });
    await expect.poll(() => lines(shown.el)).toHaveLength(1);
    return shown;
  }

  it("a payment to confirm on the phone's hidden order leaves the line in the menu's foot", async () => {
    const { el, order } = await unansweredPayment();
    Object.assign(el, { errorKey: undefined });
    await showView(order, "menu");
    const foot = inOrder(order, ".menu-sheet-footer");
    expect(inOrder(order, "till-tender-pay").checkVisibility()).toBe(false);
    await refuse(el, "held.stale");
    await expectIn(el, foot);
  });

  it.each<[string, CounterError | undefined]>([
    ["the line", undefined],
    ["a line with Refund", { excess: "5.00" }],
  ])(
    "on a phone, %s stays clear of Confirm payment, and a press moves it not",
    async (_, error) => {
      const { el, order } = await unansweredPayment();
      const foot = inOrder(order, ".order-dock");
      const confirm = inOrder(order, "till-tender-pay").shadowRoot!.querySelector<HTMLElement>(
        ".confirm",
      )!;
      const raised = (el as unknown as { errorKey: CounterError }).errorKey;
      await press(el);
      await expect.poll(() => lines(el)).toEqual([]);
      await refuse(el, error ?? raised);
      await expectIn(el, foot);
      await expectClear(el, confirm);
      const shown = await settled([confirm]);
      await press(el);
      await expect.poll(() => lines(el)).toEqual([]);
      expect(await settled([confirm])).toBe(shown);
    },
  );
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

/** The first colour painted behind `node`, through the shadow roots above it. */
function backdrop(node: Element): string {
  for (let at: Node | null = node; at !== null;) {
    if (at instanceof Element) {
      const fill = getComputedStyle(at).backgroundColor;
      if (fill !== "rgba(0, 0, 0, 0)" && fill !== "transparent") return fill;
    }
    at =
      at instanceof Element && at.assignedSlot
        ? at.assignedSlot
        : at instanceof ShadowRoot
          ? at.host
          : at.parentNode;
  }
  return getComputedStyle(document.body).backgroundColor;
}

describe.each(["light", "dark"] as const)("A1976 what a refusal carries, %s theme", (theme) => {
  it("keeps the recovery link, underlined, in the words' colour", async () => {
    const { el } = await atOrder(WIDE, theme);
    await refuse(el, recovery);
    const line = lines(el)[0]!;
    await expect.poll(() => line.querySelector("a[data-recovery]")?.checkVisibility()).toBe(true);
    const link = getComputedStyle(line.querySelector("a[data-recovery]")!);
    expect(link.color).toBe(getComputedStyle(line).color);
    expect(link.textDecorationLine).toBe("underline");
    expect(contrast(link.color, backdrop(line))).toBeGreaterThanOrEqual(4.5);
  });

  it("says two messages as two lines, each with its sign, 12 px apart as the line is from its buttons", async () => {
    const { el, order } = await atOrder(WIDE, theme);
    await refuse(el, lateChange);
    const late = words(lines(el)[0]);
    await refuse(el, twoMessages);
    const [first, second] = lines(el);
    expect(lines(el).map(words)).toEqual([late, t("table.error")]);
    for (const line of [first!, second!]) {
      await expect.poll(() => line.checkVisibility()).toBe(true);
      expect(line.querySelector("svg[data-danger-icon]")?.checkVisibility()).toBe(true);
    }
    const twelve = parseFloat(getComputedStyle(order).getPropertyValue("--wt-space-3"));
    expect(twelve).toBe(12);
    const pay = inOrder(order, "[data-pay-sheet]").getBoundingClientRect();
    expect(second!.getBoundingClientRect().top - first!.getBoundingClientRect().bottom).toBe(
      twelve,
    );
    expect(pay.top - second!.getBoundingClientRect().bottom).toBe(twelve);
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
    await expectIn(el, inOrder(tableOrder(el)!, ".order-dock"));
    await userEvent.click(lines(el)[0]!.querySelector<HTMLElement>(selector)!);
    expect(pressed).toHaveBeenCalledOnce();
    await flush(el);
    expect(lines(el)).toEqual([]);
  });
});

describe("A1976 the line says a payment's outcome once, and never covers the next step", () => {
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
    await expect.poll(() => lines(shown.el).map(words)).toEqual([t("sale.unconfirmed")]);
    await settled(lines(shown.el));
    return shown;
  }

  it.each(["cash", "card"] as const)(
    "a %s payment that got no answer says so in the line only, and a press does not bring it back",
    async (method) => {
      const { el, order } = await unanswered(PHONE, method);
      expect(confirmOf(order).checkVisibility()).toBe(true);
      expect(saidInFlow(order)).not.toContain(t("sale.unconfirmed"));
      await press(el);
      await expect.poll(() => lines(el)).toEqual([]);
      await order.updateComplete;
      expect(saidInFlow(order)).not.toContain(t("sale.unconfirmed"));
    },
  );

  it("the payment's own line stays while the foot says something else", async () => {
    const { el, order } = await unanswered(PHONE);
    await refuse(el, "held.stale");
    await expect.poll(() => saidInFlow(order)).toContain(t("sale.unconfirmed"));
  });

  it.each(
    [[390, 844] as const, [390, 667] as const, [844, 390] as const, WIDE].flatMap((size) =>
      [14, 16].map((font) => [size[0], size[1], font] as const),
    ),
  )("at %i×%i in %i px text, Confirm payment stays clear of the line", async (w, h, font) => {
    const { el, order } = await unanswered([w, h], "cash", font);
    await expectClear(el, confirmOf(order));
  });

  it.each([PHONE, [1280, 800] as const])(
    "at %i×%i, a card payment that got no answer leaves its Confirm payment clear of the line",
    async (w, h) => {
      const { el, order } = await unanswered([w, h], "card");
      await expectClear(el, confirmOf(order));
    },
  );

  it.each([
    ["a recovery link", recovery],
    ["an action", { excess: "5.00" }],
  ] as const)(
    "the app drawing again leaves the order where the person scrolled it, the line holding %s",
    async (_, error) => {
      const { el, order } = await unanswered(PHONE);
      await press(el);
      await expect.poll(() => lines(el)).toEqual([]);
      await refuse(el, error as CounterError);
      await settled([...lines(el), confirmOf(order)]);
      const area = scrollAreaOf(confirmOf(order));
      expect(area.scrollTop).toBeGreaterThan(0);
      area.scrollTop = 0;
      await settled([confirmOf(order)]);

      el.requestUpdate();
      await flush(el);
      await settled([confirmOf(order)]);
      expect(area.scrollTop).toBe(0);
    },
  );

  it.each([
    ["a recovery link", recovery],
    ["an action", { excess: "5.00" }],
  ] as const)(
    "the app drawing again for something else leaves the order screen undrawn, the line holding %s",
    async (_, error) => {
      const { el, order } = await unanswered(PHONE);
      await press(el);
      await expect.poll(() => lines(el)).toEqual([]);
      await refuse(el, error as CounterError);
      await settled(lines(el));
      const drawn = vi.spyOn(order as unknown as { update(changed: unknown): void }, "update");

      el.requestUpdate();
      await flush(el);
      expect(drawn).not.toHaveBeenCalled();
      expect(lines(el)).toHaveLength(1);
    },
  );

  it.each(both)(
    "at %i×%i, the line raised again under Confirm payment leaves it clear",
    async (w, h) => {
      const { el, order } = await unanswered([w, h]);
      await press(el);
      await expect.poll(() => lines(el)).toEqual([]);
      await refuse(el, { excess: "5.00" });
      await settled(lines(el));
      await expectClear(el, confirmOf(order));
    },
  );
});
