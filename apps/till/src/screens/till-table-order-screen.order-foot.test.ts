import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { modalOpen } from "@waitron/ui/src/modal-layer.js";
import { userEvent } from "vitest/browser";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { decimal, formatMoney } from "@waitron/shared";
import { footPayAmount } from "../state/foot-amounts.js";
import {
  cleanupWidgets,
  loadPhoneFont,
  PHONE_FONT,
  draftServer,
  pressTick,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import type { TillBasket } from "../widgets/basket.js";
import { setLocale, t } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import { toDraftLineInput } from "../state/draft-lines.js";
import type { OrderLine } from "../state/working-order.js";
import type { PartyBill } from "../api/floor-api.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  beer,
  burger,
  draftRows,
  flan,
  ham,
  menuOf,
  mount,
  orderScroller,
  resized,
  scrollSettled,
  showView,
  shownView,
  tap,
  viewToggles,
  tickToSelect,
} from "./till-table-order-screen.test-helpers.js";
import {
  footerBalance,
  footerBill,
  footerParty,
  mountFooter,
} from "./till-table-order-screen.panel-footer.test-helpers.js";
import {
  current,
  currentGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { besideRefusals, payUnsent } from "../widgets/refusal-box.test-helpers.js";
import { pressOrder } from "../../test/order-refusal.js";
import { storedServed } from "./till-table-order-screen.sent-fallback.test-helpers.js";

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const dishes = Array.from({ length: 40 }, (_, n) => ({
  ...beer,
  id: `dish-${n}`,
  menuItemId: `offer-dish-${n}`,
  name: `Dish ${n}`,
}));

const foot = (el: TillTableOrderScreen, kind: "menu" | "pay" | "send" | "finish" | "reopen") =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-order-foot-bar] [data-foot="${kind}"]`);
const words = (element: Element) => element.textContent!.replace(/\s+/g, " ").trim();

async function drawn(el: TillTableOrderScreen): Promise<void> {
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
  await resized(el);
}

/** Mounts the screen in a scroll area shaped like the till shell's body, with `lines` unsent. */
async function inWindow(
  width: number,
  height: number,
  lines: Partial<OrderLine>[],
  over: Partial<TillTableOrderScreen> = {},
) {
  const draftStore = new DraftStore();
  draftStore.loadFrom(draftStore.id, lines as OrderLine[]);
  const { el, host } = await mount({
    products: dishes,
    menus: menuOf(dishes),
    draftStore,
    ...over,
  });
  await resizeTestWindow(width, height);
  host.style.width = `${width}px`;
  host.style.height = `${height}px`;
  host.style.overflowY = "auto";
  await resized(el);
  await showView(el, "order", { ifShown: true });
  await drawn(el);
  pastEarlyPress();
  return { el, host };
}

function areaBottom(host: HTMLElement): number {
  return host.getBoundingClientRect().top + host.clientTop + host.clientHeight;
}

function dockOf(el: TillTableOrderScreen): HTMLElement {
  return el.shadowRoot!.querySelector<HTMLElement>("[data-order-dock]")!;
}

/** The shared red line in the message slot of the foot bar inside `holder`. */
const lineIn = (holder: Element | null) =>
  holder?.querySelector<HTMLElement>(
    'wt-foot-button-bar > p.form-message[slot="message"][role="alert"]',
  ) ?? null;
const footLine = (el: TillTableOrderScreen) => lineIn(dockOf(el));
const menuFootLine = (el: TillTableOrderScreen) =>
  lineIn(el.shadowRoot!.querySelector(".menu-sheet-footer"));

it("keeps room for the current bar as the basket reveals an added dish", async () => {
  const { el } = await inWindow(390, 844, [{ product: beer, quantity: "1" }]);
  const dock = dockOf(el);
  const height = Math.ceil(dock.getBoundingClientRect().height) + 32;
  const basket = el.shadowRoot!.querySelector("[data-draft-pane] till-basket")!;
  const grow = () => {
    dock.style.minHeight = `${height}px`;
  };
  basket.addEventListener("reveal-added", grow, { capture: true, once: true });
  const room = new Promise<string>((resolve) => {
    const read = () => resolve(dock.parentElement!.style.getPropertyValue("--order-dock-size"));
    basket.addEventListener("reveal-added", read, { once: true });
  });
  el.draftStore!.addProduct(dishes[0]!, "1");
  expect(await room).toBe(`${height}px`);
});

async function submitted(el: TillTableOrderScreen, button: HTMLElement) {
  let captured: CustomEvent | undefined;
  el.addEventListener("submit-draft", (event) => (captured = event as CustomEvent), { once: true });
  await userEvent.click(button);
  await el.updateComplete;
  return captured;
}

describe("A1981 Finish table in the order foot", () => {
  const paid = {
    ...footerBill,
    status: "settled" as const,
    outstanding: "0.00",
    hasPayments: true,
  };
  const empty = {
    ...footerBill,
    workingOrderId: "wo-5",
    billNumber: 2,
    total: "0.00",
    outstanding: "0.00",
  };
  const noOrders = current({ groups: [], ungrouped: [] });

  it.each([
    { width: 390, payFirst: false },
    { width: 1280, payFirst: true },
  ])(
    "offers Finish after payment at $width px and finishes only on a press",
    async ({ width, payFirst }) => {
      const { el } = await inWindow(width, 844, [], {
        party: footerParty,
        orderId: paid.workingOrderId,
        bills: [paid, empty],
        currentOrders: noOrders,
        tablePayFirst: payFirst,
      });
      let finishes = 0;
      el.addEventListener("finish-table", () => finishes++);
      const finish = foot(el, "finish");
      expect.soft(finish?.textContent?.trim()).toBe(t("table.finish"));
      expect.soft(foot(el, "menu")).toBeNull();
      expect.soft(foot(el, "send")).toBeNull();
      expect.soft(foot(el, "pay")).toBeNull();
      expect(finishes).toBe(0);
      if (finish !== null) await userEvent.click(finish);
      expect(finishes).toBe(1);
    },
  );

  it("offers Finish on a closed overpaid bill", async () => {
    const { el } = await inWindow(390, 844, [], {
      party: footerParty,
      orderId: paid.workingOrderId,
      bills: [{ ...paid, overpaid: "2.00" }, empty],
      currentOrders: noOrders,
    });
    expect(foot(el, "finish")?.checkVisibility()).toBe(true);
  });

  it("keeps Finish out until there is a paid bill and the sibling bill is known to be empty", async () => {
    const { el } = await inWindow(390, 844, [], {
      party: footerParty,
      orderId: paid.workingOrderId,
      bills: [{ ...empty, workingOrderId: paid.workingOrderId }],
      currentOrders: noOrders,
    });
    expect(foot(el, "finish")).toBeNull();

    el.bills = [paid, { ...empty, total: "2.00", outstanding: "2.00" }];
    await el.updateComplete;
    expect(foot(el, "finish")).toBeNull();

    el.bills = [paid, empty];
    el.currentOrders = null;
    await el.updateComplete;
    expect(foot(el, "finish")).toBeNull();

    const freeDish = row("free", "Coffee", "1.000", { workingOrderId: "wo-5", netAmount: "0.00" });
    for (const orders of [
      { ...noOrders, ungrouped: [freeDish] },
      { ...noOrders, groups: [currentGroup("g1", 1, "fired", [freeDish])] },
    ]) {
      el.currentOrders = orders;
      await el.updateComplete;
      expect(foot(el, "finish")).toBeNull();
    }

    el.currentOrders = noOrders;
    const server = draftServer();
    el.partyDrafts = [
      server.save("v1", {
        billId: "wo-5",
        draftId: null,
        revision: 0,
        lines: [toDraftLineInput({ product: beer, quantity: "1" })],
      }),
    ];
    await el.updateComplete;
    expect(foot(el, "finish")).toBeNull();

    el.orderId = "wo-5";
    await el.updateComplete;
    await showView(el, "order", { ifShown: true });
    expect.soft(foot(el, "finish")?.checkVisibility()).toBe(true);

    el.partyDrafts = [];
    await el.updateComplete;
    expect(foot(el, "finish")?.checkVisibility()).toBe(true);
  });
});

describe("A2759 Reopen bill in the foot of a closed bill that still owes", () => {
  const owing = {
    ...footerBill,
    status: "settled" as const,
    outstanding: "10.00",
    hasPayments: true,
    receiptAvailable: true,
  };
  const other = { ...footerBill, workingOrderId: "wo-5", billNumber: 2, outstanding: "4.00" };
  const noOrders = current({ groups: [], ungrouped: [] });
  const shown = (over: Partial<TillTableOrderScreen> = {}, lines: Partial<OrderLine>[] = []) => ({
    lines,
    over: {
      party: footerParty,
      orderId: owing.workingOrderId,
      bills: [owing],
      currentOrders: noOrders,
      takesPayment: true,
      ...over,
    },
  });
  const opened = (width: number, { lines, over }: ReturnType<typeof shown>) =>
    inWindow(width, 844, lines, over);
  const buttons = (el: TillTableOrderScreen) =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-order-foot-bar] [data-foot]")].map(
      (button) => [button.dataset["foot"], words(button), button.getAttribute("variant")],
    );

  it.each([
    { width: 390, locale: "en" as const },
    { width: 1280, locale: "es" as const },
  ])(
    "stands outlined beside Finish table, and sends the menu row's event once, at $width px in $locale",
    async ({ width, locale }) => {
      setLocale(locale);
      const { el } = await opened(width, shown());
      expect(buttons(el)).toEqual([
        ["reopen", t("split.action"), "secondary"],
        ["finish", t("table.finish"), "primary"],
      ]);
      const [reopen, finish] = [foot(el, "reopen")!, foot(el, "finish")!].map((button) =>
        button.getBoundingClientRect(),
      );
      expect(reopen!.top).toBe(finish!.top);
      expect(reopen!.height).toBe(finish!.height);
      expect(reopen!.height).toBe(52);

      const asked: unknown[] = [];
      el.addEventListener("split-after-print-bill", (event) =>
        asked.push((event as CustomEvent).detail),
      );
      await userEvent.click(foot(el, "reopen")!);
      expect(asked).toEqual([{ workingOrderId: owing.workingOrderId }]);
    },
  );

  it("gives Finish table 1.3 times Reopen bill's width", async () => {
    const { el } = await opened(390, shown());
    const [reopen, finish] = [foot(el, "reopen")!, foot(el, "finish")!].map(
      (button) => button.getBoundingClientRect().width,
    );
    expect(finish! / reopen!).toBeCloseTo(1.3, 2);
  });

  it("stands alone, filled and across the foot, while another bill is open", async () => {
    const { el } = await opened(390, shown({ bills: [owing, other] }));
    expect(buttons(el)).toEqual([["reopen", "Reopen bill", "primary"]]);
    const bar = el.shadowRoot!.querySelector("[data-order-foot-bar]")!.getBoundingClientRect();
    expect(foot(el, "reopen")!.getBoundingClientRect().width).toBeGreaterThan(bar.width - 40);
  });

  it("leaves Send while a dish is unsent, or is still being read back after its send", async () => {
    const { el } = await opened(390, shown({}, [{ product: beer, quantity: "1" }]));
    expect(buttons(el)).toEqual([["send", "Send 1", "primary"]]);

    el.draftStore!.loadFrom(el.draftStore!.id, []);
    el.ordersBeforeLastSend = true;
    await el.updateComplete;
    expect(buttons(el)).toEqual([["send", "Send", "secondary"]]);

    el.ordersBeforeLastSend = false;
    await el.updateComplete;
    expect(buttons(el).map(([kind]) => kind)).toEqual(["reopen", "finish"]);
  });

  it.each([
    { why: "someone without Take payments", over: { takesPayment: false }, bill: {} },
    { why: "a bill with no receipt", over: {}, bill: { receiptAvailable: false } },
    { why: "a bill that owes nothing", over: {}, bill: { outstanding: "0.00" } },
  ])("is not drawn for $why, and Finish table is", async ({ over, bill }) => {
    const { el } = await opened(390, shown({ ...over, bills: [{ ...owing, ...bill }] }));
    expect(buttons(el).map(([kind]) => kind)).toEqual(["finish"]);
  });

  it("is not drawn for a bill recorded as left unpaid", async () => {
    const { el } = await opened(390, shown({ bills: [{ ...owing, leftUnpaid: true }] }));
    expect(foot(el, "reopen")).toBeNull();
  });

  it("is drawn for someone who takes payments and no orders", async () => {
    const { el } = await opened(390, shown({ draftStore: null, bills: [owing, other] }));
    expect(buttons(el)).toEqual([["reopen", "Reopen bill", "primary"]]);
  });

  it("is greyed with Finish table while a new bill is opening", async () => {
    const { el } = await opened(390, shown({ newBillBusy: true }));
    expect(foot(el, "reopen")).toHaveProperty("disabled", true);
    expect(foot(el, "finish")).toHaveProperty("disabled", true);
  });

  it("is greyed while the box answers, and hands the keyboard's focus to the bill's menu", async () => {
    const { el } = await opened(390, shown());
    foot(el, "reopen")!.focus();
    el.busy = true;
    await el.updateComplete;
    const asked = vi.fn();
    el.addEventListener("split-after-print-bill", asked);
    expect(foot(el, "reopen")).toHaveProperty("disabled", true);
    foot(el, "reopen")!.click();
    expect(asked).not.toHaveBeenCalled();
    await expect
      .poll(() => el.shadowRoot!.activeElement?.hasAttribute("data-table-menu"))
      .toBe(true);
  });
});

describe("the order foot's Send", () => {
  it("offers removal for selected dishes without a standalone Discard button", async () => {
    const { el } = await inWindow(390, 844, [
      { product: beer, quantity: "1" },
      { product: flan, quantity: "1" },
    ]);
    const root = el.shadowRoot!;
    expect.soft(root.querySelector("[data-discard-draft]")).toBeNull();
    expect.soft(root.querySelector("[data-selection-foot]")).toBeNull();
    await pressTick(root.querySelector<HTMLElement>('[data-draft-select="0"]')!);
    expect.soft(words(root.querySelector("[data-draft-move]")!)).toBe("Move");
    pastEarlyPress();
    await userEvent.click(root.querySelector<HTMLElement>("[data-draft-remove]")!);
    expect(el.draftStore!.lines.map(({ product }) => product.id)).toEqual([flan.id]);
    expect(root.querySelector("[data-selection-foot]")).toBeNull();
  });

  it("offers one Pay and send action for the whole draft in a pay-first table zone", async () => {
    const { el } = await inWindow(
      390,
      844,
      [
        { product: beer, quantity: "1" },
        { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
      ],
      { tablePayFirst: true, takesPayment: true, party: footerParty, bills: [footerBill] },
    );
    const root = el.shadowRoot!;
    const pay = foot(el, "pay")!;
    expect(foot(el, "send")).toBeNull();
    expect(root.querySelector('[data-draft-action="fire-selected"]')).toBeNull();
    expect(root.querySelector("[data-draft-move]")).toBeNull();
    expect.soft(words(root.querySelector("#draft-title")!)).toBe("New · Not sent");
    expect.soft(root.querySelector("[data-draft-group-name]")).toBeNull();
    expect.soft(root.querySelector("[data-draft-remove]")).toBeNull();
    expect
      .soft(pay.getBoundingClientRect().left - dockOf(el).getBoundingClientRect().left)
      .toBeLessThan(20);
    expect
      .soft(dockOf(el).getBoundingClientRect().right - pay.getBoundingClientRect().right)
      .toBeLessThan(20);
    const check = root.querySelector<HTMLElement>('[data-draft-select="0"]')!;
    await userEvent.click(check);
    expect(root.querySelectorAll("[data-draft-remove]")).toHaveLength(1);
    expect(root.querySelector('[data-draft-action="fire-selected"]')).toBeNull();
    const remove = root.querySelector<HTMLElement>("[data-draft-remove]")!;
    expect.soft(remove.getAttribute("aria-label")).toBe("Remove 1");
    await expect
      .poll(() =>
        remove.shadowRoot?.querySelector("wt-icon")?.shadowRoot?.querySelector("svg path"),
      )
      .toBeTruthy();
    expect.soft(foot(el, "pay")).toBeNull();
    await userEvent.click(check);
    expect(words(foot(el, "pay")!)).toContain("Pay and send");
    pastEarlyPress();
    const round = (await submitted(el, foot(el, "pay")!))!;
    expect(round.detail).toMatchObject({
      intent: "pay-and-send",
      groups: [{ release: "fire", lineIndexes: [0, 1] }],
    });
  });

  it("sends every dish of the New order, a held group held", async () => {
    const lines = [
      { product: beer, quantity: "2", place: { kind: "fire" as const } },
      { product: flan, quantity: "1", place: { kind: "new" as const, slot: 1 } },
    ];
    const { el } = await inWindow(390, 844, lines);
    const send = foot(el, "send")!;
    expect(words(send)).toBe("Send 3");
    const fromFoot = (await submitted(el, send))!;
    expect(fromFoot.detail.groups).toEqual([
      { release: "fire", lineIndexes: [0] },
      { release: "hold", lineIndexes: [1] },
    ]);
    expect(fromFoot.detail.sent.map((line: OrderLine) => line.product.id)).toEqual([
      "beer",
      "flan",
    ]);
    expect(fromFoot.detail.lines).toHaveLength(2);
  });

  it("counts only the dishes it will send", async () => {
    const { el } = await inWindow(1280, 800, [
      { product: beer, quantity: "2" },
      { product: flan, quantity: "3", unavailableOnServer: true },
      { product: burger, quantity: "1", blocked: "unavailable" },
    ]);
    const send = foot(el, "send")!;
    expect(words(send)).toBe("Send 2");
    const sent = (await submitted(el, send))!;
    expect(sent.detail.sent.map((line: OrderLine) => line.product.id)).toEqual(["beer"]);
  });

  it("counts nothing and sends nothing when no dish can be sent, and the selection foot keeps its own buttons", async () => {
    const { el } = await inWindow(1280, 800, [
      { product: flan, quantity: "1", unavailableOnServer: true },
    ]);
    const send = foot(el, "send")!;
    // The count is 0; the widget's own tests prove 0 draws a quiet, disabled Send.
    expect(words(send)).toBe("Send");
    expect(await submitted(el, send)).toBeUndefined();
    await tickToSelect(el);
    const bar = el.shadowRoot!.querySelector("[data-selection-foot]")!;
    expect(bar.querySelector('[data-draft-action="send-all"]')).toBeNull();
    expect(bar.querySelector('[data-draft-action="fire-selected"]')).not.toBeNull();
    expect(bar.querySelector("[data-draft-move]")).not.toBeNull();
    expect(bar.querySelector("[data-draft-remove]")).not.toBeNull();
    const docked = [...el.shadowRoot!.querySelectorAll("[data-order-dock] wt-button")];
    expect(docked.map(words)).not.toContain("Send all");
  });

  it("is not drawn on a bill this device cannot order on, where the foot has Pay only", async () => {
    const { el } = await mountFooter({ draftStore: null });
    expect(foot(el, "send")).toBeNull();
    expect(el.shadowRoot!.querySelector('[data-draft-action="send-all"]')).toBeNull();
    const drawn = [
      ...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-order-foot-bar] [data-foot]"),
    ];
    expect(drawn.map((button) => button.dataset.foot)).toEqual(["pay"]);
  });
});

describe("the order foot's Pay", () => {
  it.each([390, 1280])(
    "keeps a disabled Send after Pay on an empty pay-first order at %i px",
    async (width) => {
      const { el } = await inWindow(width, 844, [], {
        tablePayFirst: true,
        takesPayment: true,
        party: footerParty,
        bills: [footerBill],
      });
      const pay = foot(el, "pay")!;
      const send = foot(el, "send");
      expect(send?.textContent?.trim()).toBe("Send");
      expect(send?.shadowRoot?.querySelector("button")?.disabled).toBe(true);
      expect(pay.compareDocumentPosition(send!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },
  );

  it("offers Pay for an open bill without a separate Charge section", async () => {
    const { el } = await mountFooter({ fullInvoices: true });
    const root = el.shadowRoot!;
    expect(foot(el, "pay")).not.toBeNull();
    expect(root.querySelector("[data-bill-actions] .pay")).toBeNull();
  });

  const fresh = {
    product: beer,
    quantity: "2",
    extras: [{ listId: "extras", productId: "sauce", name: "Sauce", quantity: 1, price: "0.25" }],
  };
  const unsent = () => {
    const draft = new DraftStore();
    draft.appendLines([fresh]);
    return draft;
  };
  const amount = (el: TillTableOrderScreen) =>
    foot(el, "pay")!.querySelector(".foot-amount")!.textContent!.trim();
  const shown = (owes: string) => formatMoney(decimal(owes), "en");
  const capture = (el: TillTableOrderScreen, name: string) => {
    const seen: unknown[] = [];
    el.addEventListener(name, (event) => seen.push((event as CustomEvent).detail));
    return seen;
  };

  it("holds a second tap on Pay when Order uncovers it, without restarting for a new amount", async () => {
    await resizeTestWindow(390, 844);
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    try {
      const { el } = await mountFooter();
      await resized(el);
      await showView(el, "menu");
      clock.mockReturnValue(1500);
      const asked = capture(el, "bill-pay");
      const button = el.shadowRoot!.querySelector<HTMLElement>("[data-menu-foot]")!;
      const pay = foot(el, "pay")!;
      await userEvent.click(button);
      await el.updateComplete;
      clock.mockReturnValue(1800);
      await userEvent.click(pay);
      expect(asked).toEqual([]);
      el.lines = el.lines!.map((line) =>
        line.id === "stored-dish" ? { ...line, unitPriceGross: "4.25" } : line,
      );
      el.bills = [{ ...footerBill, total: "12.00", outstanding: "12.00" }];
      await el.updateComplete;
      expect(amount(el)).toBe(shown("12.00"));
      clock.mockReturnValue(1901);
      await userEvent.click(foot(el, "pay")!);
      expect(asked).toHaveLength(1);
    } finally {
      clock.mockRestore();
    }
  });

  it("draws Pay primary on a table with nothing unsent, and greyed out with something unsent", async () => {
    const ratio = (order: TillTableOrderScreen) =>
      foot(order, "pay")!.getBoundingClientRect().width /
      foot(order, "send")!.getBoundingClientRect().width;
    const { el } = await mountFooter();
    expect.soft(ratio(el)).toBeCloseTo(1.3, 2);
    expect(foot(el, "pay")!.getAttribute("variant")).toBe("primary");
    expect(foot(el, "pay")!.hasAttribute("unavailable")).toBe(false);
    const { el: withDishes } = await mountFooter({ draftStore: unsent() });
    expect.soft(ratio(withDishes)).toBeCloseTo(1 / 1.3, 2);
    expect(foot(withDishes, "pay")!.getAttribute("variant")).toBe("secondary");
    expect(foot(withDishes, "pay")!.hasAttribute("unavailable")).toBe(true);
    expect(foot(withDishes, "pay")!.hasAttribute("disabled")).toBe(false);
  });

  it("counts the unsent dishes, and with them says to send first above the foot and opens nothing", async () => {
    const draftStore = unsent();
    const { el } = await mountFooter({ draftStore });
    expect(amount(el)).toBe(shown(footPayAmount(footerBill, decimal("10.00"), draftStore.lines)));
    const started = ["bill-pay", "pay-presented", "pay-tab"].map((name) => capture(el, name));
    await userEvent.click(foot(el, "pay")!);
    await el.updateComplete;
    await payUnsent();
    await el.updateComplete;
    expect(words(footLine(el)!)).toBe(t("bill_pay.unsent"));
    expect(started.flat()).toEqual([]);
  });

  it("opens the sheet on an open bill, and asks for the presented sheet on a presented one", async () => {
    const { el } = await mountFooter();
    const asked = capture(el, "bill-pay");
    const presented = capture(el, "pay-presented");
    await userEvent.click(foot(el, "pay")!);
    expect(asked).toMatchObject([{ way: "whole" }]);
    expect(presented).toEqual([]);

    el.bills = [{ ...footerBill, status: "placed" }];
    await el.updateComplete;
    await userEvent.click(foot(el, "pay")!);
    expect(presented).toEqual([{ workingOrderId: "wo-4" }]);
    expect(asked).toHaveLength(1);
  });

  it("leaves a part-paid bill off the sheet its Pay with bill payments in the flow, and no Pay in the foot", async () => {
    // Off the sheet: a till's bill whose box total, read at the lines' revision, is zero.
    const { el } = await mountFooter({
      revision: 7,
      bills: [{ ...footerBill, total: "0.00", outstanding: "3.00", hasPayments: true }],
    });
    const rest = el.shadowRoot!.querySelector("[data-pay-rest]")!;
    expect(rest.textContent?.trim()).toBe("Take the rest");
    expect(rest.closest("[data-order-dock]")).toBeNull();
    expect(rest.closest("[data-bill-actions]")).not.toBeNull();
    expect(foot(el, "pay")).toBeNull();
  });

  const still = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector("[data-party-outstanding]")?.textContent?.trim() ?? null;

  it("shows no Total, and Still to pay only while a second bill owes money", async () => {
    const draftStore = unsent();
    const { el } = await mountFooter({ draftStore });
    expect(el.shadowRoot!.querySelector("[data-order-amount]")).toBeNull();
    expect(still(el)).toBeNull();

    const second = {
      ...footerBill,
      workingOrderId: "wo-5",
      billNumber: 2,
      total: "5.00",
      outstanding: "5.00",
    };
    el.party = { ...footerParty, outstanding: "15.00", billCount: 2 };
    el.bills = [footerBill, second];
    await el.updateComplete;
    expect(still(el)).toBe("€21.50");
  });

  it("counts a colleague's draft on Pay and Still to pay, this device's locked copy left out", async () => {
    const draftStore = new DraftStore();
    draftStore.lockEdits();
    const second = {
      ...footerBill,
      workingOrderId: "wo-5",
      billNumber: 2,
      total: "5.00",
      outstanding: "5.00",
    };
    const { el } = await mountFooter({
      draftStore,
      party: { ...footerParty, outstanding: "15.00", billCount: 2 },
      bills: [footerBill, second],
      otherDrafts: [
        { id: "other", revision: 2, ownerName: "Ana", takenFromYou: false, lines: [fresh] },
      ],
    });
    expect(amount(el)).toBe("€16.50");
    expect(still(el)).toBe("€21.50");
    el.otherDrafts = [];
    await el.updateComplete;
    expect(amount(el)).toBe("€10.00");
    expect(still(el)).toBe("€15.00");
  });

  describe("while a card waits for its answer", () => {
    /** A bill of 10.00 holding `reserved` for the card. */
    const waiting = (reserved: string, outstanding: string) => ({
      bills: [{ ...footerBill, hasPayments: true }],
      billBalance: { ...footerBalance, received: "0.00", reserved, outstanding },
    });
    const heading = (el: TillTableOrderScreen) =>
      el.shadowRoot!.querySelector("[data-table-menu]")!.getAttribute("sheet-heading");
    const orderAmount = (el: TillTableOrderScreen) =>
      el.shadowRoot!.querySelector("[data-order-amount]");
    /** What the bill list says in the place of Bill 1's amount. */
    const listedAt = (el: TillTableOrderScreen) =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
        '[data-switch-bill="wo-4"] wt-menu-row',
      )!.value;
    const second = {
      ...footerBill,
      workingOrderId: "wo-5",
      billNumber: 2,
      total: "5.00",
      outstanding: "5.00",
    };

    it("names on Pay and Bill actions what the card leaves to pay", async () => {
      const { el } = await mountFooter(waiting("4.00", "6.00"));
      expect.soft(amount(el)).toBe("€6.00");
      expect.soft(heading(el)).toBe("Bill 1 · €6.00");
      const asked = capture(el, "bill-pay");
      await userEvent.click(foot(el, "pay")!);
      expect(asked).toMatchObject([{ way: "whole" }]);
    });

    it("adds an unsent dish to what the card leaves to pay", async () => {
      const { el } = await mountFooter({ ...waiting("4.00", "6.00"), draftStore: unsent() });
      expect(amount(el)).toBe("€12.50");
      expect(heading(el)).toBe("Bill 1 · €12.50");
    });

    const discount: PartyBill["discounts"][number] = {
      id: "d-10",
      lines: [],
      target: { kind: "bill" },
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      takes: "1.00",
      holds: "yes",
      origin: "given",
      reasonName: "Regular",
    };

    it("keeps the bill's own figure as Pay's hidden room while the box prices the unsent dish", async () => {
      const { el } = await mountFooter({
        ...waiting("4.00", "6.00"),
        bills: [{ ...footerBill, hasPayments: true, discounts: [discount] }],
        draftStore: unsent(),
        api: { getDraftPreview: () => new Promise<never>(() => {}) } as never,
      });
      expect(foot(el, "pay")!.querySelector(".foot-amount-held")!.textContent).toBe("€16.50");
      expect(heading(el)).toBe("Bill 1");
    });

    it("says Pay without an amount when the card takes all of it, and still opens the payment", async () => {
      const { el } = await mountFooter(waiting("10.00", "0.00"));
      expect.soft(foot(el, "pay")!.querySelector(".foot-amount")).toBeNull();
      expect
        .soft(foot(el, "pay")!.querySelector(".foot-amount-held")?.getAttribute("aria-hidden"))
        .toBe("true");
      expect.soft(heading(el)).toBe("Bill 1");
      const asked = capture(el, "bill-pay");
      await userEvent.click(foot(el, "pay")!);
      expect(asked).toMatchObject([{ way: "whole" }]);
    });

    it.each([
      ["4.00", "6.00"],
      ["10.00", "0.00"],
    ])(
      "repeats no amount beside the totals for a person who may not take payment (%s waiting)",
      async (reserved, outstanding) => {
        const { el } = await mountFooter({ ...waiting(reserved, outstanding), canSettle: false });
        expect(el.shadowRoot!.querySelector("[data-bill-totals]")).not.toBeNull();
        expect(orderAmount(el)).toBeNull();
      },
    );

    it("keeps the overpaid amount on Bill actions", async () => {
      const { el } = await mountFooter({
        bills: [{ ...footerBill, hasPayments: true, outstanding: "0.00", overpaid: "5.00" }],
        billBalance: {
          ...footerBalance,
          received: "15.00",
          reserved: "4.00",
          outstanding: "-9.00",
          overpaid: "9.00",
        },
      });
      expect(heading(el)).toBe("Bill 1 · €5.00 overpaid");
    });

    it.each([
      ["4.00", "6.00", "€6.00", "€11.00"],
      ["10.00", "0.00", "Card payment in progress", null],
    ])(
      "counts Pay's amount in the table's total and the bill list, which says so when the card takes all of it (%s waiting)",
      async (reserved, outstanding, listed, table) => {
        const over = waiting(reserved, outstanding);
        const { el } = await mountFooter({
          ...over,
          party: { ...footerParty, outstanding: "15.00", billCount: 2 },
          bills: [...over.bills, second],
        });
        expect(still(el)).toBe(table);
        expect(listedAt(el)).toBe(listed);
      },
    );

    it("counts another bill as its own Pay would, following each read of the bills", async () => {
      const over = waiting("4.00", "6.00");
      const first = over.bills[0]!;
      const shown = { ...second, total: "10.00", outstanding: "10.00" };
      const { el } = await mountFooter({
        orderId: "wo-5",
        party: { ...footerParty, outstanding: "15.00", billCount: 2 },
        bills: [first, shown],
      });
      const seen: unknown[] = [[listedAt(el), still(el)]];
      for (const change of [
        { reserved: "4.00" },
        { reserved: "7.00" },
        { reserved: "7.00", unsentAmount: "2.50" },
        { unsentAmount: "2.50" },
        { reserved: "10.00" },
        { reserved: "10.00", outstanding: "0.00", overpaid: "3.00" },
      ]) {
        el.bills = [{ ...first, ...change }, shown];
        await el.updateComplete;
        seen.push([listedAt(el), still(el)]);
      }
      expect(seen).toEqual([
        ["€10.00", "€20.00"],
        ["€6.00", "€16.00"],
        ["€3.00", "€13.00"],
        ["€5.50", "€15.50"],
        ["€12.50", "€22.50"],
        ["Card payment in progress", null],
        ["€3.00 overpaid", null],
      ]);
      expect(amount(el)).toBe("€10.00");
    });

    /** What the screen says of the bill it shows, `reserved` waiting on it, and of the table: before
     * its balance is read, and after. */
    const beforeAndAfterRead = async (
      reserved: string,
      outstanding: string,
      over: Partial<TillTableOrderScreen> = {},
    ) => {
      const { bills, billBalance } = waiting(reserved, outstanding);
      const { el } = await mountFooter({
        party: { ...footerParty, outstanding: "15.00", billCount: 2 },
        bills: [{ ...bills[0]!, reserved }, second],
        billBalance: null,
        ...over,
      });
      const said = () => ({
        pay: foot(el, "pay")!.querySelector(".foot-amount")?.textContent!.trim(),
        listed: listedAt(el),
        heading: heading(el),
        table: still(el),
      });
      const before = said();
      el.billBalance = billBalance;
      await el.updateComplete;
      return { before, after: said() };
    };

    it.each([
      ["4.00", "6.00", false, "€6.00", "€11.00"],
      ["4.00", "6.00", true, "€12.50", "€17.50"],
      ["10.00", "0.00", false, undefined, null],
      ["10.00", "0.00", true, "€6.50", "€11.50"],
    ])(
      "takes the waiting card off before the bill's balance is read, as after (%s waiting, %s left, unsent dish: %s)",
      async (reserved, outstanding, withDish, pay, table) => {
        const { before, after } = await beforeAndAfterRead(
          reserved,
          outstanding,
          withDish ? { draftStore: unsent() } : {},
        );
        const expected = {
          pay,
          listed: pay ?? "Card payment in progress",
          heading: pay === undefined ? "Bill 1" : `Bill 1 · ${pay}`,
          table,
        };
        expect.soft(before).toEqual(expected);
        expect(after).toEqual(expected);
      },
    );

    it("keeps the bill's own figure as Pay's hidden room while the balance is unread and the box prices the unsent dish", async () => {
      const { el } = await mountFooter({
        bills: [{ ...footerBill, hasPayments: true, reserved: "4.00", discounts: [discount] }],
        draftStore: unsent(),
        api: { getDraftPreview: () => new Promise<never>(() => {}) } as never,
      });
      expect(foot(el, "pay")!.querySelector(".foot-amount-held")!.textContent).toBe("€16.50");
      expect(heading(el)).toBe("Bill 1");
    });

    it("says a card payment is in progress, on its own screen and from another bill, when more is waiting than the bill owes", async () => {
      const over = waiting("12.00", "-2.00");
      const first = { ...over.bills[0]!, reserved: "12.00" };
      const { el } = await mountFooter({
        party: { ...footerParty, outstanding: "15.00", billCount: 2 },
        bills: [first, second],
        billBalance: { ...over.billBalance, overpaid: "2.00" },
      });
      expect.soft(listedAt(el)).toBe("Card payment in progress");
      expect.soft(heading(el)).toBe("Bill 1");
      el.orderId = "wo-5";
      el.billBalance = null;
      await el.updateComplete;
      expect(listedAt(el)).toBe("Card payment in progress");
    });

    it("names no card payment on the bill's row while the box prices its unsent dish", async () => {
      const over = waiting("10.00", "0.00");
      const { el } = await mountFooter({
        party: { ...footerParty, outstanding: "15.00", billCount: 2 },
        bills: [{ ...over.bills[0]!, reserved: "10.00", discounts: [discount] }, second],
        billBalance: over.billBalance,
        draftStore: unsent(),
        api: { getDraftPreview: () => new Promise<never>(() => {}) } as never,
      });
      expect(listedAt(el)).toBeUndefined();
    });

    it.each([
      [undefined, undefined],
      ["0.00", "Card payment in progress"],
    ])(
      "names a bill's card payment, seen from another bill, only once the box has priced its saved dish (%s)",
      async (unsentAmount, said) => {
        const first = { ...waiting("10.00", "0.00").bills[0]!, reserved: "10.00", unsentAmount };
        const { el } = await mountFooter({
          orderId: second.workingOrderId,
          party: {
            ...footerParty,
            billCount: 2,
            unsentDrafts: [
              {
                billId: first.workingOrderId,
                billNumber: 1,
                ownerId: "another-till",
                ownerName: "Alex",
                lineCount: 1,
                savedAt: "2026-12-23T12:00:00Z",
              },
            ],
          },
          bills: [first, second],
          billBalance: null,
        });
        expect(listedAt(el)).toBe(said);
      },
    );

    it.each<[string, Partial<PartyBill>, string | undefined]>([
      ["cancelled", { cancelled: true, total: "0.00", outstanding: "0.00" }, undefined],
      ["paid", { status: "settled", outstanding: "0.00" }, "Paid"],
      ["closed and still owing", { status: "settled" }, undefined],
      ["deferred", { status: "settled", deferred: true }, "Deferred payment"],
      ["left unpaid", { leftUnpaid: true }, "Left unpaid"],
    ])(
      "names no card payment on a %s bill's row, on its own screen or from another bill",
      async (_, change, said) => {
        const over = waiting("10.00", "0.00");
        const { el } = await mountFooter({
          party: { ...footerParty, outstanding: "15.00", billCount: 2 },
          bills: [{ ...over.bills[0]!, reserved: "10.00", ...change }, second],
          billBalance: null,
        });
        expect.soft(listedAt(el)).toBe(said);
        el.orderId = "wo-5";
        await el.updateComplete;
        expect(listedAt(el)).toBe(said);
      },
    );

    it("leaves Pay alone for another bill's waiting card", async () => {
      const over = waiting("4.00", "6.00");
      const { el } = await mountFooter({
        ...over,
        billBalance: { ...over.billBalance, workingOrderId: "wo-5" },
      });
      expect(amount(el)).toBe("€10.00");
      expect(heading(el)).toBe("Bill 1 · €10.00");
    });
  });

  it("leaves the local recovery copy out of Pay and Still to pay", async () => {
    const second = {
      ...footerBill,
      workingOrderId: "wo-5",
      billNumber: 2,
      total: "5.00",
      outstanding: "5.00",
    };
    const { el } = await mountFooter({
      party: { ...footerParty, outstanding: "15.00", billCount: 2 },
      bills: [footerBill, second],
      retainedDraft: {
        personId: "me",
        partyId: "v1",
        billId: "wo-4",
        base: { billId: "wo-4", editorVersion: 2, draftId: "draft", draftRevision: 3 },
        localGeneration: 4,
        lines: [fresh],
      },
    });
    expect(el.shadowRoot!.querySelectorAll("[data-candidate-line]")).toHaveLength(1);
    expect(amount(el)).toBe("€10.00");
    expect(still(el)).toBe("€15.00");
  });
});

describe("Menu from the bar", () => {
  it("opens the menu on a narrow screen, where no Menu/Order switch is drawn and the menu's own foot goes back to Order", async () => {
    const { el } = await inWindow(390, 844, [{ product: beer, quantity: "1" }]);
    expect(viewToggles()).toEqual([]);
    expect(foot(el, "menu")).toBeNull();
    el.openOrderMenu();
    await el.updateComplete;
    expect(shownView(el)).toBe("menu");
    expect(el.shadowRoot!.querySelector("[data-browsing]")!.checkVisibility()).toBe(true);
    expect(dockOf(el).checkVisibility()).toBe(false);
    expect(viewToggles()).toEqual([]);
    expect(el.shadowRoot!.querySelector("[data-menu-foot]")!.checkVisibility()).toBe(true);
  });

  it("is absent side by side", async () => {
    const { el } = await inWindow(1280, 800, [{ product: beer, quantity: "1" }]);
    expect(foot(el, "send")).not.toBeNull();
    expect(foot(el, "menu")).toBeNull();
  });

  it.each([
    [844, 390],
    [1280, 800],
  ])("side by side at %i × %i, the dock lies under the order column", async (width, height) => {
    const { el } = await inWindow(width, height, [{ product: beer, quantity: "1" }]);
    const pane = el.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect();
    const dock = dockOf(el).getBoundingClientRect();
    expect(Math.abs(dock.left - pane.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(dock.right - pane.right)).toBeLessThanOrEqual(1);
  });
});

describe("the selection foot shows only with a ticked new dish", () => {
  it.each([
    [390, 844, true],
    [390, 844, false],
    [844, 390, true],
    [800, 1280, true],
    [1280, 800, false],
  ])("at %i × %i (handheld: %s)", async (width, height, handheld) => {
    const { el } = await inWindow(width, height, [], { handheld });
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-order-dock] [data-selection-foot]")).toBeNull();
    expect(foot(el, "send")).not.toBeNull();

    el.draftStore!.addProduct(beer, "1");
    await drawn(el);
    expect(el.wide).toBe(width >= 800);
    expect(root.querySelector("[data-order-dock] [data-selection-foot]")).toBeNull();
    await tickToSelect(el);
    expect(root.querySelector("[data-order-dock] [data-selection-foot]")).not.toBeNull();
    expect(foot(el, "send")).toBeNull();
  });
});

describe("the dock stays at the window's bottom", () => {
  const one = [{ product: beer, quantity: "1" }];
  const long = dishes.map((product) => ({ product, quantity: "1" }));

  /** Scrolled to the order's top and its end, the dock's bottom is the window's. Side by side the
   * order scrolls in its own pane and the window does not scroll. */
  async function expectDockAtBottom(el: TillTableOrderScreen, host: HTMLElement): Promise<void> {
    const scroller = orderScroller(el, host);
    if (el.wide) expect(host.scrollHeight).toBeLessThanOrEqual(host.clientHeight + 1);
    for (const top of [0, scroller.scrollHeight - scroller.clientHeight]) {
      scroller.scrollTop = top;
      await resized(el);
      expect(
        Math.abs(dockOf(el).getBoundingClientRect().bottom - areaBottom(host)),
        `scrolled to ${top}`,
      ).toBeLessThanOrEqual(1);
    }
  }

  it.each([
    [390, 844],
    [844, 390],
    [800, 1280],
    [1280, 800],
  ])("at %i × %i, with one dish and with a long order", async (width, height) => {
    // One dish, nothing to pay and a one-dish menu.
    const short = await inWindow(width, height, one, {
      products: [beer],
      menus: menuOf([beer]),
      canSettle: false,
    });
    expect(short.el.wide).toBe(width >= 800);
    const shortScroller = orderScroller(short.el, short.host);
    expect(shortScroller.scrollHeight).toBeLessThanOrEqual(shortScroller.clientHeight + 1);
    await expectDockAtBottom(short.el, short.host);
    cleanupWidgets();

    const { el, host } = await inWindow(width, height, long);
    const scroller = orderScroller(el, host);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    await expectDockAtBottom(el, host);
  });

  it.each([
    [390, 844],
    [1280, 800],
  ])(
    "at %i × %i the dish sheet stays at the bottom and leaves the dock in place",
    async (width, height) => {
      const { el, host: area } = await inWindow(width, height, long);
      expect(el.wide).toBe(width >= 800);
      const scroller = orderScroller(el, area);
      scroller.scrollTop = scroller.scrollHeight;
      await resized(el);
      await scrollSettled(scroller);
      const before = scroller.scrollTop;
      const dock = dockOf(el).getBoundingClientRect();
      const row = draftRows(el.shadowRoot!).at(-1)!;
      await userEvent.click(row);
      await drawn(el);
      const sheet = row.closest("wt-row-actions")!;
      const surface = actionSheetPart(sheet.shadowRoot!);
      await slidIn(surface);
      expect(surface.getBoundingClientRect().bottom).toBeCloseTo(dock.bottom, 0);
      expect(dockOf(el).getBoundingClientRect().top).toBeCloseTo(dock.top, 0);
      expect(scroller.scrollTop).toBeCloseTo(before, 0);
    },
  );
});

describe("Order opens with its order clear of the dock", () => {
  it("on a short phone, scrolls the order below Back when its first row would be under the dock", async () => {
    const { el, host } = await mount({ products: dishes, menus: menuOf(dishes) });
    host.style.width = "390px";
    await resizeTestWindow(390, 844);
    host.style.height = "245px";
    host.style.overflowY = "auto";
    await resized(el);
    await tap(el, dishes[0]!.name);
    await drawn(el);
    await showView(el, "order");
    await drawn(el);
    const first = draftRows(el.shadowRoot!)[0]!.getBoundingClientRect();
    const header = el.shadowRoot!.querySelector("[data-order-top-bar]")!.getBoundingClientRect();
    expect(host.scrollTop).toBeGreaterThan(0);
    expect(first.top).toBeGreaterThanOrEqual(header.bottom);
    const dockTop = dockOf(el).getBoundingClientRect().top;
    expect(
      first.bottom,
      `first row ${first.top}–${first.bottom}, dock starts at ${dockTop}`,
    ).toBeLessThanOrEqual(dockTop);
  });

  it("keeps the screen's top when the order's first row is clear of the dock, though the order has content below it", async () => {
    const face = await loadPhoneFont();
    try {
      const { el, host } = await mount({
        products: dishes,
        menus: menuOf(dishes),
        orderId: footerBill.workingOrderId,
        party: footerParty,
        bills: [{ ...footerBill, hasPayments: true, outstanding: "8.00" }],
        billBalance: footerBalance,
      });
      host.style.setProperty("--wt-font-family", PHONE_FONT);
      host.style.width = "390px";
      await resizeTestWindow(390, 844);
      host.style.height = "410px";
      host.style.overflowY = "auto";
      await resized(el);
      await tap(el, dishes[0]!.name);
      await drawn(el);
      await showView(el, "order");
      await drawn(el);
      const root = el.shadowRoot!;
      const dockTop = dockOf(el).getBoundingClientRect().top;
      const heading = root.querySelector("#draft-title")!.getBoundingClientRect();
      const dish = draftRows(root)[0]!.getBoundingClientRect();
      expect(host.scrollTop).toBe(0);
      expect(host.scrollHeight).toBeGreaterThan(host.clientHeight);
      expect(heading.bottom).toBeLessThanOrEqual(dockTop);
      expect(dish.bottom).toBeLessThanOrEqual(dockTop);
    } finally {
      document.fonts.delete(face);
    }
  });
});

describe("the order screen's refusal is the red line in its foot", () => {
  const withUnsent = () =>
    inWindow(390, 844, [{ product: beer, quantity: "1" }], {
      party: footerParty,
      bills: [footerBill],
    });

  it("says why an unsent bill cannot be paid above the foot's buttons, which stay where they were, and the bill gives up the room", async () => {
    const { el } = await withUnsent();
    const pay = foot(el, "pay")!;
    expect(pay.hasAttribute("unavailable")).toBe(true);
    const before = pay.getBoundingClientRect();
    const dockBefore = dockOf(el).getBoundingClientRect();
    const sized = () =>
      parseFloat(dockOf(el).parentElement!.style.getPropertyValue("--order-dock-size"));
    const sizeBefore = sized();

    await userEvent.click(pay);
    await drawn(el);

    const said = footLine(el)!;
    expect(said).not.toBeNull();
    expect(words(said)).toBe(t("bill_pay.unsent"));
    expect(said.querySelector("[data-danger-icon]")).not.toBeNull();
    expect(said.checkVisibility()).toBe(true);
    expect(besideRefusals().shadowRoot!.querySelector("[data-refusal-stack], .error")).toBeNull();
    const after = pay.getBoundingClientRect();
    expect(after.bottom).toBeCloseTo(before.bottom, 0);
    expect(after.left).toBeCloseTo(before.left, 0);
    expect(after.width).toBeCloseTo(before.width, 0);
    expect(said.getBoundingClientRect().bottom).toBeLessThanOrEqual(after.top);
    const grown = said.getBoundingClientRect().height;
    expect(dockOf(el).getBoundingClientRect().top).toBeLessThanOrEqual(dockBefore.top - grown);
    expect(sized()).toBeGreaterThanOrEqual(sizeBefore + grown);
  });

  it("ends on the next press, and a press on the greyed Pay says it again without taking it down between", async () => {
    const { el } = await withUnsent();
    const pay = foot(el, "pay")!;
    await userEvent.click(pay);
    await drawn(el);
    expect(footLine(el)).not.toBeNull();

    const said = footLine(el)!;
    const taken: Node[] = [];
    const watch = new MutationObserver((changes) =>
      taken.push(...changes.flatMap((change) => [...change.removedNodes])),
    );
    watch.observe(dockOf(el), { childList: true, subtree: true });
    // A finger's press: down, a frame or more, then the click.
    pay.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    await drawn(el);
    expect(footLine(el)).toBe(said);
    pay.click();
    await drawn(el);
    watch.disconnect();
    expect(taken).not.toContain(said);
    expect(footLine(el)).toBe(said);

    await userEvent.click(footLine(el)!);
    await drawn(el);
    expect(footLine(el)).toBeNull();
    expect(besideRefusals().shadowRoot!.querySelector("[data-refusal-stack], .error")).toBeNull();
  });

  it("keeps the till's failure to load on a press, which has no way to end it", async () => {
    const { el } = await withUnsent();
    besideRefusals().say("held.stale");
    await drawn(el);
    expect(words(footLine(el)!)).toBe("held.stale");
    await userEvent.click(footLine(el)!);
    await drawn(el);
    expect(footLine(el)).toBeNull();

    besideRefusals().say("boot.error");
    await drawn(el);
    await userEvent.click(footLine(el)!);
    await drawn(el);
    expect(words(footLine(el)!)).toBe("boot.error");
  });

  it("stays through a press inside a window open over the order, and ends at a press on the order", async () => {
    const { el } = await withUnsent();
    besideRefusals().say("sale.unconfirmed");
    await drawn(el);
    expect(words(footLine(el)!)).toBe("sale.unconfirmed");
    const naming = (open: boolean) =>
      Object.assign(el, { billNaming: open ? { billId: "wo-4", value: "", refusal: "" } : null });

    naming(true);
    await drawn(el);
    await expect.poll(modalOpen).toBe(true);
    const field = el
      .shadowRoot!.querySelector("till-bill-name-dialog")!
      .shadowRoot!.querySelector("wt-input")!
      .shadowRoot!.querySelector("input")!;
    await userEvent.click(field);
    await drawn(el);
    expect(words(footLine(el)!)).toBe("sale.unconfirmed");

    naming(false);
    await drawn(el);
    await expect.poll(modalOpen).toBe(false);
    expect(words(footLine(el)!)).toBe("sale.unconfirmed");
    await pressOrder(el);
    await drawn(el);
    expect(footLine(el)).toBeNull();
  });

  it("with the phone's menu raised, is the line in the menu's own foot", async () => {
    const { el } = await inWindow(390, 844, [], {
      products: [beer, ham],
      menus: menuOf([beer, ham]),
    });
    await showView(el, "menu");
    await drawn(el);
    besideRefusals().say("held.stale");
    await drawn(el);
    const said = menuFootLine(el)!;
    expect(words(said)).toBe("held.stale");
    expect(said.checkVisibility()).toBe(true);
    expect(said.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      el.shadowRoot!.querySelector("[data-menu-foot]")!.getBoundingClientRect().top,
    );
  });

  it("keeps one refusal in the order foot while weighing side by side", async () => {
    const { el } = await inWindow(1024, 768, [], {
      products: [beer, ham],
      menus: menuOf([beer, ham]),
    });
    await tap(el, ham.name);
    await drawn(el);
    besideRefusals().say("held.stale");
    await drawn(el);
    expect(words(footLine(el)!)).toBe("held.stale");
    const keypad = el
      .shadowRoot!.querySelector("till-menu-browser")!
      .shadowRoot!.querySelector("till-tender-pay")!.shadowRoot!;
    expect(keypad.querySelector(".add")).not.toBeNull();
    expect(keypad.querySelector(".form-message")).toBeNull();
  });

  it("while the weighing keypad hides the menu's foot, shows the line above Add and Cancel", async () => {
    const { el } = await inWindow(390, 844, [], {
      products: [beer, ham],
      menus: menuOf([beer, ham]),
    });
    await showView(el, "menu");
    await drawn(el);
    await tap(el, ham.name);
    await drawn(el);
    expect(el.shadowRoot!.querySelector(".menu-sheet-footer")!.closest("[hidden]")).not.toBeNull();
    besideRefusals().say("held.stale");
    await drawn(el);
    expect(menuFootLine(el)).toBeNull();
    const keypad = el
      .shadowRoot!.querySelector("till-menu-browser")!
      .shadowRoot!.querySelector("till-tender-pay")!.shadowRoot!;
    const line = keypad.querySelector<HTMLElement>("p.form-message")!;
    expect(line?.textContent?.trim()).toBe("held.stale");
    expect(line.checkVisibility()).toBe(true);
    expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      keypad.querySelector(".add")!.getBoundingClientRect().top,
    );
    expect(besideRefusals().shadowRoot!.querySelector("[data-refusal-stack], .error")).toBeNull();
  });
});

const TAKES_ORDERS_ONLY = { canSettle: false, takesPayment: false, takesOrders: true };
const FREE_DISH = { ...storedServed, unitPriceGross: "0.00" };
const OPEN_SERVICE = {
  open: true,
  zoneOpen: true,
  periodName: null,
  periodOccurrenceKey: null,
  keepOpen: null,
  closedZoneName: null,
};

describe("the foot of an open bill with nothing left to pay", () => {
  const paidBill = () => ({
    closes: vi.fn(() => ({ print: true, email: true, waiting: false, invoice: null })),
    buttons: () => ({ print: true, email: true, waiting: false }),
    press: vi.fn(async () => {}),
    emailStep: vi.fn(() => null),
    leave: vi.fn(),
    changing: () => false,
    closing: () => null,
    closeStep: () => null,
    closeShowing: vi.fn(),
    changeCustomer: vi.fn(),
    hold: vi.fn(),
    receiptAllowed: () => true,
  });
  const exact: PartyBill = { ...footerBill, outstanding: "0.00", hasPayments: true };
  const settledUp = { ...footerBalance, received: "10.00", outstanding: "0.00" };
  const feet = (el: TillTableOrderScreen) =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-order-foot-bar] [data-foot]")].map(
      (each) => each.dataset.foot,
    );
  const PAIR = ["close-print", "close-email"];
  const mountPaid = async (over: Partial<TillTableOrderScreen> = {}) => {
    const closing = paidBill();
    const { el } = await mountFooter({
      paidBill: closing,
      bills: [exact],
      billBalance: settledUp,
      billLinesState: "ready",
      ...over,
    });
    await resized(el);
    return { el, closing };
  };

  it.each<[string, Partial<TillTableOrderScreen>]>([
    ["paid in full", {}],
    ["paid in full, on a phone", { handheld: true }],
    ["at 0.00 with no payment", { bills: [{ ...exact, total: "0.00", hasPayments: false }] }],
    ["whose balance has not been read", { billBalance: null }],
    [
      "at 0.00 for a person with no New order",
      { bills: [{ ...exact, total: "0.00", hasPayments: false }], draftStore: null },
    ],
    ["on a till that takes orders for a person who takes no payment", TAKES_ORDERS_ONLY],
    [
      "reopened and exactly paid, for a person who takes no payment",
      { ...TAKES_ORDERS_ONLY, bills: [{ ...exact, reopened: true }] },
    ],
    [
      "reopened with every dish cancelled",
      {
        bills: [{ ...exact, reopened: true, total: "0.00", hasPayments: false }],
        billBalance: null,
        lines: [],
      },
    ],
  ])("closes a bill %s in place of Pay and Send", async (_, over) => {
    const free = over.bills?.[0]?.total === "0.00";
    const { el, closing } = await mountPaid({
      ...over,
      ...(free ? { billBalance: null, lines: over.lines ?? [FREE_DISH] } : {}),
    });
    expect(feet(el)).toEqual(PAIR);
    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    pastEarlyPress();
    await userEvent.click(el.shadowRoot!.querySelector('[data-foot="close-print"]')!);
    expect(closing.press.mock.calls).toEqual([["wo-4", "print"]]);
  });

  it.each([
    [beer.unitPrice, ["pay", "send"]],
    ["0.00", ["send"]],
  ])("gives way to today's foot for a dish added at %s", async (unitPrice, today) => {
    const { el } = await mountPaid();
    el.draftStore!.addProduct({ ...beer, unitPrice }, "1");
    await el.updateComplete;
    expect(feet(el)).toEqual(today);
  });

  const card = (over: object) => ({ applied: "10.00", tip: "0.00", refunds: [], ...over });
  const freeBill = { ...exact, total: "0.00" };
  const givenBack = { appliedAmount: "10.00", tipAmount: "0.00", state: "completed" };
  const afterRefund = (tip: string) => ({
    lines: [FREE_DISH],
    bills: [freeBill],
    billBalance: {
      ...settledUp,
      total: "0.00",
      received: "0.00",
      tips: tip,
      payments: [card({ state: "received", tip, refunds: [givenBack] })] as never,
    },
  });

  it("closes a bill at 0.00 once its payment is given back, including when its tip is kept", async () => {
    expect(feet((await mountPaid(afterRefund("0.00"))).el)).toEqual(PAIR);
    const kept = feet((await mountPaid(afterRefund("2.00"))).el);
    expect(kept).toEqual(PAIR);
  });

  it.each<[string, Partial<TillTableOrderScreen>]>([
    [
      "reopened and still owing",
      { bills: [{ ...exact, reopened: true, outstanding: "4.00" }], billBalance: null },
    ],
    [
      "reopened and overpaid",
      { bills: [{ ...exact, reopened: true, overpaid: "2.00" }], billBalance: null },
    ],
    [
      "printed and waiting for payment",
      { bills: [{ ...exact, status: "placed", invoiceNumber: "A/1" }] },
    ],
    ["being cancelled", { bills: [{ ...exact, cancelled: true }] }],
    [
      "overpaid",
      {
        bills: [{ ...exact, overpaid: "2.00" }],
        billBalance: { ...settledUp, received: "12.00", overpaid: "2.00" },
      },
    ],
    ["still owing", { bills: [{ ...exact, outstanding: "4.00" }], billBalance: null }],
    [
      "with a card waiting",
      {
        bills: [{ ...exact, reserved: "10.00" }],
        billBalance: { ...settledUp, received: "0.00", reserved: "10.00" },
      },
    ],
    [
      "with a refund waiting",
      {
        billBalance: {
          ...settledUp,
          payments: [
            card({
              state: "received",
              refunds: [{ state: "pending", appliedAmount: "2.00", tipAmount: "0.00" }],
            }),
          ] as never,
        },
      },
    ],
    ["whose payment has no answer yet", { billPaymentHeld: true }],
    [
      "with a whole payment to confirm",
      {
        paymentConfirmation: {
          tender: { method: "cash", amount: "0.00" },
          outstanding: "0.00",
        } as never,
      },
    ],
    ["with a New order kept to look at", { retainedDraft: { lines: [] } as never }],
    ["for a person who takes neither orders nor payment", { canSettle: false, takesOrders: false }],
    ["with no dish", { lines: [] }],
    ["whose dishes are not read", { billLinesState: "pending" }],
    ["whose unsent dishes are not read", { billDraftReady: false }],
  ])("draws no closing button on a bill %s", async (_, over) => {
    const { el } = await mountPaid(over);
    expect(feet(el).filter((foot) => PAIR.includes(foot!))).toEqual([]);
  });

  it("draws the email step over the order, and leaves it with the screen", async () => {
    const closing = paidBill();
    const step = { busy: false, full: false, refusal: undefined, send: vi.fn(), cancel: vi.fn() };
    const { el } = await mountPaid({
      paidBill: { ...closing, emailStep: (id: string) => (id === "wo-4" ? step : null) },
    });
    expect(el.shadowRoot!.querySelector("wt-invoice-email-dialog")).not.toBeNull();
    expect(closing.leave).not.toHaveBeenCalled();
    el.remove();
    expect(closing.leave).toHaveBeenCalledOnce();
  });

  it.each([
    [true, "No receipt printer"],
    [false, undefined],
  ])("names a missing receipt printer only where the till may print (%s)", async (may, line) => {
    const { el } = await mountPaid({
      canPrintReceipt: may,
      receiptEquipment: null,
      service: OPEN_SERVICE,
    });
    await resizeTestWindow(1024, 768);
    await resized(el);
    expect(el.shadowRoot!.querySelector("[data-receipt-status]")?.textContent?.trim()).toBe(line);
  });
});
