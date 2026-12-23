import { beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import "./till-app.js";
import type { TillApp } from "./till-app.js";
import type { BillBalance, BillPaymentView } from "./api/payments-api.js";
import { t } from "./i18n/t.js";
import type { CapabilityFlag } from "./layout.js";
import { WorkingOrderStore } from "./state/working-order.js";
import type { TillBillRefundDialog } from "./widgets/bill-refund-dialog.js";
import { holdPressClock, pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import type { TillTenderPay } from "./widgets/tender-pay.js";
import { mountWidget, pageAt, resetPage } from "./widgets/test-helpers.js";
import {
  balanceOf,
  cardPaymentOf,
  choosePayWay,
  dialog,
  flush,
  inDialog,
  paymentOf,
  press,
  skipGuestBill,
  text,
  type,
} from "../test/bill-pay-app.js";
import {
  inOrder,
  mountApp,
  onPhone,
  openPhoneTable,
  phoneCapabilities,
  sent,
} from "../test/handheld-pay-app.js";

beforeEach(() => resetPage());

async function openPay(
  over: Record<string, unknown> = {},
  tillOver: Record<string, unknown> = {},
): Promise<TillApp> {
  const { el } = await mountApp(onPhone(over, tillOver));
  // pressPaySheet waits out the half second these cases measure.
  inOrder(await openPhoneTable(el), "[data-pay-sheet]")!.click();
  await flush(el);
  await skipGuestBill(el);
  return el;
}

const enabled = (el: TillApp, selector: string) =>
  expect.poll(() => inDialog(el, selector)?.disabled).toBe(false);

/** A press on `selector` that starts before half a second and one that starts after it. */
async function earlyThenLate(find: () => Element, count: () => number): Promise<void> {
  await userEvent.click(find());
  expect(count()).toBe(0);
  pastEarlyPress();
  await userEvent.click(find());
  await expect.poll(count).toBe(1);
}

// Sideways, Charge is drawn under Pay. Upright, Other card machine is, which opens a screen.
describe.each([
  { width: 844, height: 390, under: "[data-quiet-pay-card]", sends: "[data-quiet-pay-card]" },
  { width: 390, height: 844, under: "[data-quiet-pay-manual]", sends: "[data-quiet-pay-record]" },
])("the amount keypad's Pay at $width x $height", ({ width, height, under, sends }) => {
  it("sends no payment on a second quick press in the same spot, and one on a later press", async () => {
    await pageAt(width, height);
    const el = await openPay({
      previewBillPayment: vi.fn().mockResolvedValue({
        kind: "allocated",
        applied: "20.00",
        tip: "0.00",
        change: null,
        charged: "20.00",
      }),
    });
    await choosePayWay(el, "contribution");
    await type(el, "amount", "20");
    await enabled(el, "[data-amount-continue]");
    holdPressClock();
    const box = inDialog(el, "[data-amount-continue]")!.getBoundingClientRect();
    const position = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // Vitest scales the position it is given in place.
    const pressThere = () =>
      userEvent.click(document.documentElement, { position: { ...position }, force: true });
    await pressThere();
    await enabled(el, under);
    expect(dialog(el)!.shadowRoot!.elementFromPoint(position.x, position.y)).toBe(
      inDialog(el, under),
    );

    await pressThere();
    await flush(el);
    expect(sent()).toEqual([]);

    await enabled(el, sends);
    await userEvent.click(inDialog(el, sends)!);
    await flush(el);
    expect(sent()).toEqual([]);

    pastEarlyPress();
    await userEvent.click(inDialog(el, sends)!);
    await expect.poll(() => sent().length).toBe(1);
    await flush(el);
    expect(sent()).toHaveLength(1);
  });
});

it("takes a press after the balance and a refusal redraw the same Pay screen", async () => {
  const el = await openPay();
  await enabled(el, "[data-quiet-pay-card]");
  holdPressClock();
  pastEarlyPress();
  const pay = dialog(el)!;
  pay.balance = { ...pay.balance! };
  pay.refusal = { code: "bill.out_of_date" };
  await pay.updateComplete;
  await enabled(el, "[data-quiet-pay-card]");
  await userEvent.click(inDialog(el, "[data-quiet-pay-card]")!);
  await expect.poll(() => sent().length).toBe(1);
});

it("takes no cash on a quick press, and takes it once on a later one", async () => {
  holdPressClock();
  const el = await openPay();
  await press(el, "[data-quiet-pay-cash]");
  inDialog(el, "[data-cash-tile]")!.click();
  await enabled(el, "[data-cash-pay] [data-pay-continue]");
  await earlyThenLate(
    () => inDialog(el, "[data-cash-pay] [data-pay-continue]")!,
    () => sent().length,
  );
});

it("records no card from the other machine on a quick press, and one on a later press", async () => {
  holdPressClock();
  const el = await openPay(
    {},
    { otherCardMachines: [{ id: "terrace", name: "Terrace terminal", paysInto: "other" }] },
  );
  await press(el, "[data-quiet-pay-manual]");
  await enabled(el, "[data-quiet-pay-record]");
  await earlyThenLate(
    () => inDialog(el, "[data-quiet-pay-record]")!,
    () => sent().length,
  );
});

it("defers no payment on quick presses, neither from Pay nor from its question", async () => {
  holdPressClock();
  const closeDeferred = vi.fn(() => new Promise(() => {}));
  const el = await openPay(
    { closeDeferred },
    { capabilities: [...phoneCapabilities, "close-deferred"] as CapabilityFlag[] },
  );
  await enabled(el, "[data-pay-deferred]");
  const question = () => el.shadowRoot!.querySelector("till-deferred-close-dialog");
  await earlyThenLate(
    () => inDialog(el, "[data-pay-deferred]")!,
    () => (question() === null ? 0 : 1),
  );
  await earlyThenLate(
    () => question()!.shadowRoot!.querySelector("[data-deferred-close-confirm]")!,
    () => closeDeferred.mock.calls.length,
  );
});

it("sends no second card when Enter is pressed twice on Charge", async () => {
  const waiting = paymentOf({
    method: "card",
    entry: "reader",
    applied: "40.00",
    tendered: null,
    change: null,
    state: "pending",
  });
  const el = await openPay({
    getBillBalance: vi
      .fn()
      .mockResolvedValue(
        balanceOf({ reserved: "40.00", outstanding: "80.00", payments: [waiting] }),
      ),
  });
  await enabled(el, "[data-quiet-pay-card]");
  pastEarlyPress();
  holdPressClock();
  const take = () => inDialog(el, "[data-pay-card-ask-take]");
  inDialog(el, "[data-quiet-pay-card]")!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(take).not.toBeNull();
  await expect.poll(() => take()!.matches(":focus-within, :focus")).toBe(true);

  await userEvent.keyboard("{Enter}");
  await flush(el);
  expect(sent()).toEqual([]);

  pastEarlyPress();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => sent().length).toBe(1);
});

describe("a card sent for the whole bill with no answer yet", () => {
  const waiting = cardPaymentOf({ state: "pending", applied: "120.00", receivedAt: null });
  const held = balanceOf({ outstanding: "0.00", reserved: "120.00", payments: [waiting] });
  const declined = { ...waiting, state: "declined" as const };
  const owed = balanceOf({ payments: [declined] });
  const card = "[data-quiet-pay-card]";

  /** Pay on that card, whose next check the box answers with `payment` and `balance`. */
  async function openHeld(payment: BillPaymentView, balance: BillBalance) {
    let current = held;
    const check = vi.fn().mockImplementation(() => {
      current = balance;
      return Promise.resolve({ payment, balance, issued: null });
    });
    const el = await openPay({
      getBillBalance: vi.fn().mockImplementation(() => Promise.resolve(current)),
      checkBillReaderPayment: check,
    });
    await expect.poll(() => text(inDialog(el, card))).toBe(t("bill_pay.recheck"));
    pastEarlyPress();
    holdPressClock();
    return { el, check };
  }

  const offersCharge = async (el: TillApp) => {
    await expect.poll(() => text(inDialog(el, card))).toContain("Charge");
    await enabled(el, card);
  };

  it("sends no new card on a quick press where Check again was, and one on a later press", async () => {
    const { el } = await openHeld(declined, owed);
    await userEvent.click(inDialog(el, card)!);
    await offersCharge(el);
    await earlyThenLate(
      () => inDialog(el, card)!,
      () => sent().length,
    );
  });

  it("keeps the keyboard on the button when Check again becomes Charge", async () => {
    const { el } = await openHeld(declined, owed);
    inDialog(el, card)!.focus();
    dialog(el)!.balance = owed;
    await offersCharge(el);
    await expect.poll(() => inDialog(el, card)!.matches(":focus-within, :focus")).toBe(true);
  });

  it("keeps the keyboard on the button when pressing Check again finds the card declined", async () => {
    const { el } = await openHeld(declined, owed);
    inDialog(el, card)!.focus();
    await userEvent.keyboard("{Enter}");
    await offersCharge(el);
    await expect.poll(() => inDialog(el, card)!.matches(":focus-within, :focus")).toBe(true);
  });

  it("is not counted as paid by a quick press, and is by a later one", async () => {
    const offered = { ...waiting, canChoose: true as const };
    const { el, check } = await openHeld(offered, { ...held, payments: [offered] });
    await userEvent.click(inDialog(el, card)!);
    await enabled(el, "[data-count-paid]");
    check.mockClear();
    await earlyThenLate(
      () => inDialog(el, "[data-count-paid]")!,
      () => check.mock.calls.length,
    );
    expect(check.mock.calls[0]![2]).toMatchObject({ choice: "count-paid" });
  });
});

describe("the Counter's payment", () => {
  async function tender(unitPrice: string, props: Partial<TillTenderPay> = {}) {
    const store = new WorkingOrderStore();
    store.addProduct(
      {
        id: "coffee",
        menuItemId: "offer-coffee",
        menuId: "cat-default",
        name: "Coffee",
        pricingUnit: "each",
        unitPrice,
        category: null,
        allergens: null,
      },
      "1",
    );
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store, ...props });
    const payments = vi.fn();
    el.addEventListener("confirm-payment", payments);
    const find = (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector);
    return { el, find, payments };
  }

  it("records no hand-keyed card on a quick press, and one on a later press", async () => {
    holdPressClock();
    const { find, payments } = await tender("1.50");
    find(".pay-card")!.click();
    await expect.poll(() => find(".confirm")).not.toBeNull();
    await earlyThenLate(
      () => find(".confirm")!,
      () => payments.mock.calls.length,
    );
  });

  it("confirms nothing on a second quick Enter after Cash with nothing to pay", async () => {
    const { find, payments } = await tender("0.00");
    pastEarlyPress();
    holdPressClock();
    find(".pay")!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => find(".confirm")?.matches(":focus-within, :focus")).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(payments).not.toHaveBeenCalled();

    pastEarlyPress();
    await userEvent.keyboard("{Enter}");
    expect(payments).toHaveBeenCalledOnce();
  });

  it("confirms nothing while Enter is still held from Cash", async () => {
    const { find, payments } = await tender("0.00");
    find(".pay")!.focus();
    await userEvent.keyboard("{Enter>30/}");
    await expect.poll(() => find(".confirm")).not.toBeNull();
    expect(payments).not.toHaveBeenCalled();
  });
});

describe("a refund", () => {
  it("is not asked for by a quick press on the bill's refund, and is by a later one", async () => {
    holdPressClock();
    const { el } = await mountWidget<TillBillRefundDialog>("till-bill-refund-dialog", {
      payment: paymentOf(),
      overpaid: { excess: "50.00", bill: "Bill 1", payments: [paymentOf()] },
      suggested: "10.00",
      reasons: [],
    });
    const asked = vi.fn();
    el.addEventListener("bill-refund-continue", asked);
    await earlyThenLate(
      () => el.shadowRoot!.querySelector("[data-refund-continue]")!,
      () => asked.mock.calls.length,
    );
    el.terminal = true;
    await el.updateComplete;
    asked.mockClear();
    await earlyThenLate(
      () => el.shadowRoot!.querySelector("[data-refund-terminal-done]")!,
      () => asked.mock.calls.length,
    );
  });
});
