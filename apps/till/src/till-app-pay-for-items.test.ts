import { coffee } from "../test/till-app-fixture.js";
import { chooseCounterDining } from "../test/bill-pay-app.js";
import { sentCurrent, sentDish, sentGroup } from "../test/sent-row-fixtures.js";
import { heldMenu } from "./till-app-discounts.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { appRefusal } from "../test/order-refusal.js";
import { page, userEvent } from "vitest/browser";
import { navigationGuardFor } from "@waitron/ui";
import {
  balanceOf,
  bill120,
  billOf,
  cash,
  chuleton,
  closeBillPay,
  completedBillRefund,
  dialog,
  ensalada,
  flush,
  emit,
  equipmentItem,
  equipmentWith,
  BAR_PRINTER,
  floor,
  heldTable,
  inDialog,
  paymentStart,
  choosePayMethod,
  choosePayWay,
  invoiceOf,
  line,
  lock,
  money,
  openDialog,
  openTable,
  paella,
  payDishCheckbox,
  payDishRow,
  payDishStepper,
  paymentOf,
  cardPaymentOf,
  press,
  takeBillPaymentFromDialog,
  resetBillPayDrafts,
  skipGuestBill,
  shell,
  reviewItems,
  roleOf,
  SECOND_READER,
  stubApi,
  takenOf,
  tipPayment,
  payWithTip,
  tableOrder,
  tarta,
  text,
  till,
  type,
  vino,
  pressPayDish,
  OWED_PRINT,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import { deferred, holdNext } from "../test/clock-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { daily } from "../test/set-menu-widgets.js";
import {
  cancelReason,
  cleanupWidgets,
  mountWidget,
  panelBackButton,
  segmentedButton,
} from "./widgets/test-helpers.js";
import {
  billChoiceText,
  switchToBill,
} from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { TillApp } from "./till-app.js";
import { billLabel } from "./state/bill-state.js";
import { codeMessage } from "./i18n/codes.js";
import { DraftSync, TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { fill, setLocale, t } from "./i18n/t.js";
import type { TillApi } from "./api/client.js";
import type {
  BillBalance,
  BillPaymentResult,
  BillPaymentView,
  KeepAsTipAsk,
} from "./api/payments-api.js";
import type { TabLine } from "./api/kitchen-api.js";
import type {
  ItemPaymentAsk,
  ItemPaymentPreview,
  ItemPaymentRequest,
  ItemPaymentResult,
} from "./api/item-payment-types.js";
import type { CapabilityFlag } from "./layout.js";
import { setMenuCopyOf, type BillSetMenuState } from "@waitron/shared";
import { chooseApprover } from "./widgets/approval-step.test-helpers.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

let api: TillApi;

async function mountApp(overrides: Record<string, unknown> = {}) {
  const { smallScreen = false, ...apiOverrides } = overrides;
  api = stubApi(apiOverrides);
  return mountWidget<TillApp>("till-app", { api, smallScreen: smallScreen === true });
}

const billRefundWindow = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-refund-dialog");

async function revisitClosedPayment(orderPath: string): Promise<void> {
  const forwarded = new Promise((resolve) =>
    window.addEventListener("popstate", resolve, { once: true }),
  );
  history.forward();
  await forwarded;
  await expect.poll(() => location.pathname).toBe(orderPath);
}

function giveBackExcess(el: TillApp): void {
  emit(billRefundWindow(el)!, "bill-refund-continue", {
    appliedAmount: "5.00",
    tipAmount: "0.00",
    reason: cancelReason.name,
  });
}

function settledGiveBack(balance: BillBalance, paymentId: string) {
  const refund = {
    id: "refund-2",
    paymentId,
    submissionId: "refund-submission-2",
    appliedAmount: "5.00",
    tipAmount: "0.00",
    reason: cancelReason.name,
    state: "completed" as const,
    createdAt: "2026-09-30T20:10:00.000Z",
    completedAt: "2026-09-30T20:10:00.000Z",
  };
  return {
    refund,
    balance: {
      ...balance,
      status: "settled" as const,
      received: balance.total,
      outstanding: "0.00",
      overpaid: "0.00",
      payments: balance.payments.map((payment) =>
        payment.id === paymentId ? { ...payment, refunds: [...payment.refunds, refund] } : payment,
      ),
    },
  };
}

const wo4Edit = { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null };

const itemsPreview = (over: Partial<ItemPaymentPreview> = {}): ItemPaymentPreview => ({
  total: "30.00",
  applied: "30.00",
  tip: "0.00",
  change: "20.00",
  bill: {
    lines: [tarta, vino],
    setMenus: { ...dailyMenu, setMenus: [], dishes: [] },
    discounts: [],
  },
  ...over,
});

/** The server's answer: the new bill `wo-9`, settled by the payment, with its receipt, and the
 * table's bill `source`. */
const paidOnWo9 = (
  over: Parameters<typeof takenOf>[0] = {},
  source: Partial<BillBalance> = {},
): ItemPaymentResult => ({
  billId: "wo-9",
  payment: takenOf(
    { applied: "30.00", tendered: "50.00", change: "20.00", ...over },
    {
      workingOrderId: "wo-9",
      status: "settled",
      total: "30.00",
      received: "30.00",
      outstanding: "0.00",
    },
    invoiceOf("30.00"),
  ),
  sourceBalance: balanceOf(source),
});

const formError = (el: TillApp) => inDialog(el, "wt-form-actions")!.error;

const dailyMenu: BillSetMenuState = {
  copies: [setMenuCopyOf(daily, "lunch")],
  recorded: { daily: "lunch" },
  exact: true,
  setMenus: [{ lineId: "daily", copyId: "daily-copy", lineNo: 6 }],
  dishes: [
    { lineId: tarta.id, productId: "cake", place: 1 },
    { lineId: vino.id, productId: "wine", place: 2 },
  ].map((dish) => ({
    ...dish,
    setMenuLineId: "daily",
    variantId: null,
    priceCents: 0,
    countsAsCourseId: "dessert",
    movable: true,
  })),
};

/** The printed bill wo-4, its receipt issued. */
const printedWo4 = billOf({ status: "placed", invoiceNumber: "A-1/405" });

/** The printed bill wo-4 as the bills read lists it once Pay for items has credited its receipt. */
const creditedWo4 = billOf({
  billNumber: null,
  status: "abandoned",
  invoiceNumber: "A-1/405",
  correctives: ["R-1/4"],
  outstanding: "0.00",
  amountDue: "0.00",
});

/** The Pay window's own line saying wo-4's receipt was credited, or null when it shows none. */
const windowCredited = (el: TillApp) => {
  const line = inDialog(el, "[data-pay-credited]");
  return line === null ? null : text(line);
};

/** The screen's notice once Pay for items credited wo-4's receipt, its dishes on `shown`. */
const creditedNotice = (shown: string) =>
  `Receipt cancelled and the bill reopened. The dishes are on ${shown}.`;

/** Pay > Items on wo-4, the dishes on `lineNos` chosen. */
async function chooseItems(el: TillApp, lineNos: number[]): Promise<void> {
  await openTable(el);
  await openDialog(el, "items");
  for (const lineNo of lineNos) await pressPayDish(el, lineNo);
}

async function enterReceiptEmail(el: TillApp): Promise<void> {
  const root = dialog(el)!.shadowRoot!;
  const email = () => segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email");
  await expect.poll(email).toBeTruthy();
  await userEvent.click(email()!);
  const address = root.querySelector('wt-input[name="email"]')!;
  await userEvent.fill(address.shadowRoot!.querySelector("input")!, "ana@example.org");
}

/** Pay > Items on the printed bill wo-4: its Pay opens the Pay window, past the guest's
 * bill a printed bill shows first at a tips venue. */
async function choosePrintedItems(el: TillApp, lineNos: number[]): Promise<void> {
  const order = await openTable(el);
  if (order.orderId !== "wo-4") {
    await switchToBill(order, "wo-4");
    await flush(el);
  }
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  await skipGuestBill(el);
  await choosePayWay(el, "items");
  for (const lineNo of lineNos) await pressPayDish(el, lineNo);
}

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

describe("till-app: Pay for items on a bill of their own", () => {
  async function openTip(el: TillApp) {
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, "[data-quiet-pay-use-tip]");
  }

  it("refuses Tip if a dish is added after opening Pay on a till without Cash", async () => {
    const useTip = vi.fn();
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt"] }),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          tips: "5.00",
          tipAvailable: "5.00",
          tipToUse: "5.00",
        }),
      ),
      useTip,
    });
    const order = await openTable(el);
    await openDialog(el, "rest");
    await press(el, "[data-quiet-pay-use-tip]");
    order.draftStore!.addProduct(coffee, "1");
    await flush(el);
    pastEarlyPress();
    await press(el, "[data-amount-continue]");
    expect(formError(el)).toBe("This bill cannot be paid while it has unsent dishes.");
    expect(useTip).not.toHaveBeenCalled();
  });

  it("Mia pays the last five euros from the tip on a till without Cash and gets one receipt", async () => {
    const deposit = paymentOf({
      method: "booking_advance",
      applied: "5.00",
      tip: "5.00",
      keptTip: "5.00",
      tendered: null,
      change: null,
    });
    const tip = tipPayment(
      balanceOf({
        total: "10.00",
        received: "5.00",
        outstanding: "5.00",
        payments: [deposit],
        keeps: [{ by: "Mia", at: deposit.createdAt, amount: "5.00" }],
      }),
      "10.00",
      "0.00",
      "5.00",
    );
    const { useTip } = tip.api;
    const { el } = await mountApp({
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])],
      }),
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt"] }),
      ...tip.api,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await payWithTip(el);
    expect(api.previewBillPayment).toHaveBeenCalledBefore(useTip);
    expect(useTip.mock.calls.map(([, request]) => request)).toEqual([
      expect.objectContaining({ amount: "5.00", shownInvoice: null, expectedEdit: wo4Edit }),
    ]);
    const ticket = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    const paid = ticket.shadowRoot!.querySelector("till-paid-screen")!;
    expect(paid.sentence).toBe("€10.00");
    expect(paid.shadowRoot!.querySelector("[data-print-payment-slip]")).toBeNull();
    emit(paid, "paid-next");
    await flush(el);
    expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
  });

  it("Leo uses two euros from the tip and sees three left on the bill", async () => {
    const bill = balanceOf({
      total: "120.00",
      received: "115.00",
      outstanding: "5.00",
      tips: "3.00",
      tipAvailable: "3.00",
      tipToUse: "3.00",
      payments: [cardPaymentOf({ applied: "115.00", tip: "3.00" })],
    });
    const useTip = vi.fn(async (_id: string, request: { submissionId: string }) => {
      const payment = paymentOf({
        id: "tip",
        submissionId: request.submissionId,
        fromTip: true,
        applied: "2.00",
        tendered: null,
        change: null,
      });
      return takenOf(payment, {
        ...bill,
        received: "117.00",
        outstanding: "3.00",
        tips: "1.00",
        tipAvailable: "1.00",
        tipToUse: "1.00",
        tipsUsed: [{ id: request.submissionId, at: payment.createdAt, by: "Alex", amount: "2.00" }],
        payments: [...bill.payments, payment],
      });
    });
    const { el } = await mountApp({
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])],
      }),
      getBillBalance: vi.fn().mockResolvedValue(bill),
      previewBillPayment: vi.fn<TillApi["previewBillPayment"]>(async (_, ask) =>
        cash(ask.amount ?? (useTip.mock.calls.length ? "3.00" : "5.00"), "0.00"),
      ),
      useTip,
    });
    await openTip(el);
    emit(inDialog(el, "till-numeric-pad")!, "wt-change", { value: "2" });
    await flush(el);
    pastEarlyPress();
    await press(el, "[data-amount-continue]");
    expect(useTip).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      {
        amount: "2.00",
        outstanding: "5.00",
        expectedEdit: wo4Edit,
        shownInvoice: null,
        submissionId: expect.any(String),
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(api.takeBillPayment).not.toHaveBeenCalled();
    const paid = dialog(el)!.shadowRoot!.querySelector("till-paid-screen")!;
    expect(paid.sentence).toBe("€2.00 from the tip");
    expect(paid.next).toContain("€3.00");
    expect(paid.querySelectorAll(".part-paid-deduction dt")[1]?.textContent).toBe("An amount, tip");
    expect(paid.shadowRoot!.querySelector("[data-print-payment-slip]")).toBeNull();
    emit(paid, "paid-next");
    await expect
      .poll(() => inDialog(el, "[data-quiet-pay-use-tip]")?.textContent)
      .toContain("€1.00 available");
    await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("3.00"));
  });

  it("a lost tip reply locks other methods and checks the same amount and id again", async () => {
    const bill = balanceOf({
      outstanding: "5.00",
      received: "115.00",
      tips: "2.00",
      tipAvailable: "2.00",
      tipToUse: "2.00",
    });
    let lost = true;
    const useTip = vi.fn<TillApi["useTip"]>(async (_, request) => {
      if (lost) throw new TypeError("Failed to fetch");
      const payment = paymentOf({
        fromTip: true,
        submissionId: request.submissionId,
        applied: "2.00",
        tendered: null,
        change: null,
      });
      return takenOf(payment, {
        ...bill,
        outstanding: "3.00",
        received: "117.00",
        tips: "0.00",
        tipAvailable: undefined,
        tipToUse: undefined,
        payments: [payment],
      });
    });
    const { el } = await mountApp({
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])],
      }),
      getBillBalance: vi.fn().mockResolvedValue(bill),
      previewBillPayment: vi.fn().mockResolvedValue(cash("2.00", "0.00")),
      useTip,
    });
    const reply = holdNext(useTip);
    await openTip(el);
    pastEarlyPress();
    await press(el, "[data-amount-continue]");
    await reply.asked;
    try {
      await flush(el);
      expect(
        dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
          "[data-amount-continue]",
        )?.loading,
      ).toBe(true);
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    } finally {
      reply.release();
    }
    await expect
      .poll(() => inDialog(el, "[data-pay-confirm]")?.textContent?.trim(), { timeout: 10000 })
      .toBe(t("bill_pay.recheck"));
    expect(formError(el)).toBe(t("use_tip.unconfirmed"));
    expect(
      inDialog(
        el,
        "[data-quiet-pay-cash], [data-quiet-pay-card], [data-amount-receipt], [data-pay-change]",
      ),
    ).toBeNull();
    const attempts = useTip.mock.calls.length;
    expect(attempts).toBeGreaterThan(0);
    lost = false;
    pastEarlyPress();
    await press(el, "[data-pay-confirm]");
    await expect.poll(() => useTip.mock.calls.length).toBe(attempts + 1);
    expect(useTip.mock.calls.map((call) => call[1])).toEqual(
      Array(attempts + 1).fill(useTip.mock.calls[0]![1]),
    );
    expect(api.takeBillPayment).not.toHaveBeenCalled();
    await expect.poll(() => inDialog(el, "[data-part-paid]")).toBeTruthy();
    const paid = dialog(el)!.shadowRoot!.querySelector("till-paid-screen")!;
    expect(paid.shadowRoot!.querySelector("[data-print-payment-slip]")).toBeNull();
  });

  it.each([
    [true, false],
    [false, false],
    [true, true],
  ] as const)(
    "shows a tip refusal above the buttons, returning to Pay only if exhausted (%s), after lost reply (%s)",
    async (exhausted, retry) => {
      const bill = balanceOf({
        outstanding: "5.00",
        received: "115.00",
        tips: "2.00",
        tipAvailable: "2.00",
        tipToUse: "2.00",
      });
      let lost = retry;
      let refused = false;
      const { el } = await mountApp({
        getBillBalance: async () =>
          refused && exhausted
            ? { ...bill, tips: "0.00", tipToUse: undefined, tipAvailable: undefined }
            : bill,
        previewBillPayment: vi.fn().mockResolvedValue(cash("2.00", "0.00")),
        useTip: async () => {
          if (lost) throw new TypeError("Failed to fetch");
          refused = true;
          throw { code: "bill.changed", status: 409 };
        },
      });
      await openTip(el);
      pastEarlyPress();
      await press(el, "[data-amount-continue]");
      if (retry) {
        await expect.poll(() => formError(el), { timeout: 10000 }).toBe(t("use_tip.unconfirmed"));
        lost = false;
        pastEarlyPress();
        await press(el, "[data-pay-confirm]");
      }
      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error)
        .toBe(codeMessage("bill.changed"));
      expect(!!inDialog(el, "[data-amount-continue]")).toBe(!exhausted);
      expect(!!inDialog(el, "[data-quiet-pay-cash]")).toBe(exhausted);
    },
  );

  it("shows a confirmed refund above the buttons and refreshes Pay", async () => {
    const bill = balanceOf({ outstanding: "5.00", received: "115.00", tips: "2.00" });
    const tip = { tipAvailable: "2.00", tipToUse: "2.00" };
    let confirmed = false;
    const { el } = await mountApp({
      getBillBalance: async () => (confirmed ? { ...bill, tips: "0.00" } : { ...bill, ...tip }),
      previewBillPayment: vi.fn().mockResolvedValue(cash("2.00", "0.00")),
      useTip: async () => {
        confirmed = true;
        const params = { provider: "sumup", money: "2.00" };
        throw { code: "bill.refund_confirmed", status: 409, params, ...params };
      },
    });
    await openTip(el);
    pastEarlyPress();
    await press(el, "[data-amount-continue]");
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error)
      .toBe("SumUp confirmed the refund of €2.00.");
    expect(inDialog(el, "[data-amount-continue]")).toBeNull();
    expect(inDialog(el, "[data-quiet-pay-cash]")).not.toBeNull();
  });

  it("Back from dish review and Items keeps the table bill and the staged picks", async () => {
    const { el } = await mountApp({
      smallScreen: true,
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
    });
    const order = await openTable(el);
    const orderPath = location.pathname;
    await openDialog(el, "rest");
    expect(location.pathname).toBe(`${orderPath}/payment/pay`);
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());

    await choosePayWay(el, "items");
    await pressPayDish(el, 4);
    await reviewItems(el);
    expect(inDialog(el, "[data-items-review]")).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/items-review`);

    history.back();
    await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/items`);
    expect(payDishCheckbox(dialog(el)!, 4).checked).toBe(true);
    history.back();
    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="items"]')).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/pay`);
    expect(push).toHaveBeenCalledTimes(2);

    await choosePayWay(el, "items");
    expect(payDishCheckbox(dialog(el)!, 4).checked).toBe(true);
    expect(order.orderId).toBe("wo-4");
  });

  async function reviewWithRefund(overrides: Record<string, unknown> = {}) {
    const { el } = await mountApp({
      ...completedBillRefund(),
      smallScreen: true,
      previewItemPayment: vi
        .fn()
        .mockResolvedValue(itemsPreview({ total: "12.00", applied: "12.00" })),
      ...overrides,
    });
    await openTable(el);
    const orderPath = location.pathname;
    await openDialog(el, "rest");
    await choosePayWay(el, "items");
    await pressPayDish(el, 4);
    await reviewItems(el);
    expect(location.pathname).toBe(`${orderPath}/payment/items-review`);
    const acknowledgment = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    const link = '[data-payment-refund-ack="refund-1"]';
    const open = async () => {
      await press(el, link);
      await expect.poll(acknowledgment).not.toBeNull();
    };
    return { el, orderPath, acknowledgment, link, open };
  }

  it("Back from an acknowledgment keeps the table's dish review", async () => {
    const { el, orderPath, acknowledgment, link, open } = await reviewWithRefund();
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      push.mockRestore();
      replace.mockRestore();
    });
    const closeMethods = [
      () => history.back(),
      () => userEvent.keyboard("{Escape}"),
      () =>
        userEvent.click(acknowledgment()!.shadowRoot!.querySelector("[data-back-to-find-bill]")!),
    ];
    for (const close of closeMethods) {
      push.mockClear();
      await open();
      expect(push).toHaveBeenCalledOnce();
      expect(location.pathname).toBe(`${orderPath}/payment/refund-acknowledgment`);
      await close();
      await expect.poll(acknowledgment).toBeNull();
      expect(location.pathname).toBe(`${orderPath}/payment/items-review`);
      const bill = inDialog(el, "[data-items-review] till-set-menu-bill-view");
      expect(text(bill?.shadowRoot?.querySelector("[data-bill-dish] .name"))).toBe("Tarta");
      expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("12.00"));
      await expect.poll(() => dialog(el)?.shadowRoot?.activeElement).toBe(inDialog(el, link));
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    }

    replace.mockClear();
    history.forward();
    await expect.poll(() => replace.mock.calls.length).toBe(1);
    expect(location.pathname).toBe(`${orderPath}/payment/items-review`);
    expect(acknowledgment()).toBeNull();
  });

  type RefundAcknowledgment = Awaited<ReturnType<TillApi["getTenderRefundAcknowledgment"]>>;

  async function reviewWithPendingAcknowledgment(overrides: Record<string, unknown> = {}) {
    const reply = deferred<RefundAcknowledgment>();
    const getTenderRefundAcknowledgment = vi.fn<TillApi["getTenderRefundAcknowledgment"]>();
    getTenderRefundAcknowledgment.mockReturnValueOnce(reply.promise);
    const review = await reviewWithRefund({ ...overrides, getTenderRefundAcknowledgment });
    const receipt = await completedBillRefund().getTenderRefundAcknowledgment("refund-1");
    return { ...review, reply, receipt, getTenderRefundAcknowledgment };
  }

  function watchHistoryWrites() {
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      push.mockRestore();
      replace.mockRestore();
    });
    return { push, replace };
  }

  async function backToItems(el: TillApp, orderPath: string) {
    history.back();
    await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/items`);
  }

  function expectItemsWithoutAcknowledgmentError(el: TillApp, orderPath: string) {
    expect(location.pathname).toBe(`${orderPath}/payment/items`);
    expect(payDishCheckbox(dialog(el)!, 4).checked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).not.toContain(t("refund_ack.load_failed"));
  }

  it("ignores a successful acknowledgment reply after Back from dish review", async () => {
    const { el, orderPath, link, acknowledgment, reply, receipt, getTenderRefundAcknowledgment } =
      await reviewWithPendingAcknowledgment();
    await press(el, link);
    expect(getTenderRefundAcknowledgment).toHaveBeenCalledExactlyOnceWith("refund-1");
    await backToItems(el, orderPath);
    const { push, replace } = watchHistoryWrites();

    reply.resolve(receipt);
    await flush(el);

    expect(acknowledgment()).toBeNull();
    expectItemsWithoutAcknowledgmentError(el, orderPath);
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("ignores a failed acknowledgment reply after Back from dish review", async () => {
    const { el, orderPath, link, acknowledgment, reply, getTenderRefundAcknowledgment } =
      await reviewWithPendingAcknowledgment();
    await press(el, link);
    expect(getTenderRefundAcknowledgment).toHaveBeenCalledExactlyOnceWith("refund-1");
    await backToItems(el, orderPath);
    const { push, replace } = watchHistoryWrites();

    reply.reject(new Error("Acknowledgment read failed"));
    await flush(el);

    expect(acknowledgment()).toBeNull();
    expectItemsWithoutAcknowledgmentError(el, orderPath);
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("opens a fresh acknowledgment when you return to the same dish review", async () => {
    const { el, orderPath, link, acknowledgment, reply, receipt, getTenderRefundAcknowledgment } =
      await reviewWithPendingAcknowledgment();
    const fresh = deferred<RefundAcknowledgment>();
    getTenderRefundAcknowledgment.mockReturnValue(fresh.promise);
    await press(el, link);
    await backToItems(el, orderPath);
    await reviewItems(el);
    expect(location.pathname).toBe(`${orderPath}/payment/items-review`);

    await press(el, link);
    expect(getTenderRefundAcknowledgment.mock.calls).toEqual([["refund-1"], ["refund-1"]]);
    reply.resolve(receipt);
    await flush(el);
    expect(acknowledgment()).toBeNull();
    await press(el, link);
    expect(getTenderRefundAcknowledgment).toHaveBeenCalledTimes(2);

    fresh.resolve(receipt);
    await expect.poll(acknowledgment).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/refund-acknowledgment`);
    history.back();
    await expect.poll(acknowledgment).toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/items-review`);
  });

  it("closes the acknowledgment if the dish in table review disappears", async () => {
    const { el, orderPath, acknowledgment, open } = await reviewWithRefund();
    await open();
    const form = dialog(el)!;
    form.lines = form.lines.filter((dish) => dish.lineNo !== 4);
    await expect.poll(acknowledgment).toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/items`);
    await expect
      .poll(() => inDialog(el, "wt-top-bar")?.shadowRoot?.activeElement?.textContent?.trim())
      .toBe("Pay");
    history.back();
    await expect.poll(() => location.pathname).toBe(`${orderPath}/payment/pay`);
    expect(inDialog(el, '[data-quiet-pay-way="items"]')).not.toBeNull();
  });

  it("names saved choices and reviews one of three matching burger portions", async () => {
    const lines = [1, 2, 3, 4, 5].flatMap((portion) => {
      const lineNo = portion * 2 - 1;
      return [
        line({
          lineNo,
          name: "Burger",
          productId: "burger",
          portion: true,
          unitPriceGross: "12.00",
          optionSnapshots: [
            {
              listName: { en: "Doneness" },
              listCustomerName: null,
              listKitchenName: null,
              labelName: { en: portion === 4 ? "Well done" : "Medium" },
              labelCustomerName: { en: "Guest wording" },
              labelKitchenName: "Kitchen wording",
            },
          ],
          note: "Kitchen note",
        }),
        line({
          lineNo: lineNo + 1,
          parentLineNo: lineNo,
          name: "Cheese",
          productId: "cheese",
          quantity: portion === 5 ? "2.000" : "1.000",
          unitPriceGross: "1.00",
        }),
      ];
    });
    const previewItemPayment = vi.fn(async (_id: string, { picks }: ItemPaymentRequest) => {
      const selected = lines.filter(({ id, parentLineNo }) =>
        picks.some(({ lineId }) => lineId === (parentLineNo == null ? id : `line-${parentLineNo}`)),
      );
      const doubleCheese = picks.some(({ lineId }) => lineId === "line-9");
      const amount = doubleCheese ? "14.00" : ["0.00", "13.00", "26.00", "39.00"][picks.length]!;
      return itemsPreview({
        total: amount,
        applied: amount,
        bill: {
          lines: selected,
          setMenus: { copies: [], recorded: {}, exact: true, setMenus: [], dishes: [] },
          discounts: [],
        },
      });
    });
    const { el } = await mountApp({
      getBillBalance: vi
        .fn()
        .mockResolvedValue(balanceOf({ total: "66.00", outstanding: "66.00" })),
      getTabLines: vi.fn().mockResolvedValue({ lines, revision: 1 }),
      previewItemPayment,
    });
    await chooseItems(el, [1]);
    const payment = dialog(el)!;
    const medium = payDishRow(payment, 1)!;
    const wellDone = payDishRow(payment, 7)!;
    const doubleCheese = payDishRow(payment, 9)!;
    expect(text(medium.querySelector('[slot="details"]'))).toBe("Medium · Cheese");
    expect(text(wellDone.querySelector('[slot="details"]'))).toBe("Well done · Cheese");
    expect(medium.amount).toBe(money("39.00"));
    expect(wellDone.amount).toBe(money("13.00"));
    expect(text(doubleCheese.querySelector('[slot="details"]'))).toBe("Medium · Cheese × 2");
    expect(doubleCheese.amount).toBe(money("14.00"));

    const stepper = payDishStepper(payment, 1);
    const decrease = stepper.shadowRoot!.querySelector<HTMLButtonElement>('[data-step="-1"]')!;
    expect(decrease.getAttribute("aria-label")).toContain("Burger · Medium · Cheese");
    for (const remaining of [2, 1]) {
      await expect.poll(() => decrease.disabled).toBe(false);
      await userEvent.click(decrease);
      await expect.poll(() => stepper.value).toBe(remaining);
    }
    await reviewItems(el);

    const reviewedDish = () =>
      inDialog(el, "[data-items-review] till-set-menu-bill-view")?.shadowRoot?.querySelector(
        "[data-bill-dish]",
      );
    expect(text(reviewedDish()?.querySelector(".name"))).toBe("BurgerMedium · Cheese");
    expect(text(reviewedDish()?.querySelector(".more"))).toBe("Medium · Cheese");
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("13.00"));
    expect(previewItemPayment.mock.lastCall?.[1].picks).toEqual([{ lineId: "line-1" }]);

    history.back();
    await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
    await pressPayDish(el, 1);
    await pressPayDish(el, 9);
    await reviewItems(el);
    expect(text(reviewedDish()?.querySelector(".more"))).toBe("Medium · Cheese × 2");
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("14.00"));
  });

  it("Still on Bill uses one set of figures after paying for dishes", async () => {
    let paid = false;
    let stale = true;
    const { el } = await mountApp({
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      payForItems: vi.fn(async () => {
        paid = true;
        return paidOnWo9();
      }),
      getPartyBills: vi.fn(async () => {
        if (!paid) return [billOf()];
        const discount = {
          ...heldMenu,
          holds: "yes" as const,
          target: { kind: "bill" as const },
          takes: stale ? "12.00" : "1.10",
        };
        return [
          billOf({ total: "35.90", outstanding: "30.90", discounts: [discount] }),
          billOf({
            workingOrderId: "wo-9",
            billNumber: 3,
            status: "settled",
            outstanding: "0.00",
            hasPayments: true,
          }),
        ];
      }),
      getBillBalance: vi.fn(async () =>
        paid
          ? balanceOf({
              total: "35.90",
              received: "5.00",
              outstanding: "30.90",
              payments: [paymentOf({ method: "booking_advance", applied: "5.00", tendered: null })],
            })
          : balanceOf(),
      ),
      getTabLines: vi.fn(async () => ({
        lines: paid ? [line({ unitPriceGross: "37.00" })] : bill120,
        revision: 1,
      })),
    });
    await chooseItems(el, [4, 5]);
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");
    const ticket = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    await expect.poll(() => ticket.paidTable?.retry).toBeTypeOf("function");
    expect(ticket.paidTable?.items?.remaining).toBeUndefined();
    vi.mocked(api.getPartyBills).mockRejectedValueOnce(new Error());
    await ticket.paidTable!.retry!();
    await flush(el);
    expect(ticket.paidTable?.items?.remaining).toBeUndefined();
    stale = false;
    await ticket.paidTable!.retry!();
    await expect
      .poll(() => ticket.shadowRoot!.querySelector("till-paid-screen")?.subtitle)
      .toContain(money("30.90"));
    const rows = "wt-dish-pick-row, till-bill-discount-row";
    const amount = "#dish-amount, [data-discount-amount]";
    const amounts = () =>
      [...ticket.shadowRoot!.querySelectorAll(rows)].map((row) =>
        row.shadowRoot?.querySelector(amount)?.textContent?.trim(),
      );
    const expected = ["37.00", "-5.00", "-1.10"].map(money);
    await expect.poll(amounts).toEqual(expected);
    stale = true;
    const calls = vi.mocked(api.getPartyBills).mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(calls);
    await flush(el);
    expect(amounts()).toEqual(expected);
  });

  it("pays for two dishes in cash on a bill of their own, shows its receipt, then the table's bill", async () => {
    const owing = billOf({ workingOrderId: "wo-5", billNumber: 2, outstanding: "20.00" });
    let paid = false;
    const getPartyBills = vi.fn(async () => [
      billOf(),
      owing,
      ...(paid
        ? [
            billOf({
              workingOrderId: "wo-9",
              billNumber: 3,
              status: "settled",
              total: "30.00",
              outstanding: "0.00",
              hasPayments: true,
            }),
          ]
        : []),
    ]);
    const payForItems = vi.fn(async () => {
      paid = true;
      return paidOnWo9();
    });
    const getReceiptPrintStatus = vi.fn().mockRejectedValue({ code: "network" });
    const { el } = await mountApp({
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      payForItems,
      getPartyBills,
      getReceiptPrintStatus,
      getBillBalance: vi.fn(async () =>
        paid ? balanceOf({ total: "90.00", outstanding: "90.00" }) : balanceOf(),
      ),
      getTabLines: vi.fn(async () => ({
        lines: (paid ? bill120.slice(0, 3) : bill120).map((dish) =>
          dish === chuleton
            ? {
                ...dish,
                optionSnapshots: [
                  {
                    listName: { en: "Doneness" },
                    listCustomerName: null,
                    listKitchenName: null,
                    labelName: { en: "Rare" },
                    labelCustomerName: null,
                    labelKitchenName: null,
                  },
                ],
              }
            : dish,
        ),
        revision: 1,
      })),
    });
    await chooseItems(el, [4, 5]);
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");

    expect(api.previewItemPayment).toHaveBeenCalledWith(
      "wo-4",
      {
        picks: [{ lineId: "line-4" }, { lineId: "line-5" }],
        method: "cash",
        tendered: "50",
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(
      vi.mocked(api.previewBillPayment).mock.calls.filter(([, ask]) => ask.method === "cash"),
    ).toEqual([]);
    expect(payForItems).toHaveBeenCalledOnce();
    const [billId, body] = payForItems.mock.calls[0]! as unknown as [string, object];
    expect(billId).toBe("wo-4");
    expect(body).toEqual({
      submissionId: expect.any(String),
      picks: [{ lineId: "line-4" }, { lineId: "line-5" }],
      expectedEdits: [wo4Edit],
      expectedPartyRevision: 3,
      partyId: "v1",
      method: "cash",
      tendered: "50",
      applied: "30.00",
      tip: "0.00",
      shownInvoice: null,
    });
    expect(api.takeBillPayment).not.toHaveBeenCalled();

    const ticket = el.shadowRoot!.querySelector<
      HTMLElementTagNameMap["till-settlement-document-dialog"]
    >("till-settlement-document-dialog")!;
    expect(ticket).not.toBeNull();
    expect(ticket.cashChange).toBe("20.00");
    expect(getReceiptPrintStatus).toHaveBeenCalledWith("wo-9");
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el).orderId).toBe("wo-4");
    await vi.waitFor(() => expect(tableOrder(el).billBalance).toBeNull());
    await expect
      .poll(() => ticket.shadowRoot!.querySelector("till-paid-screen")?.subtitle)
      .toBe(`Bill 1 · ${money("90.00")} left`);
    const paidScreen = ticket.shadowRoot!.querySelector("till-paid-screen")!;
    expect(text(paidScreen.querySelector("[data-items-paid-bill]"))).toContain("Bill 3 · paid");
    expect(text(paidScreen.querySelector("[data-items-paid-bill]"))).toContain("Tarta, Vino");
    const remainingDishes = [...paidScreen.querySelectorAll("wt-dish-pick-row")];
    expect(remainingDishes.map((row) => row.label)).toEqual([
      paella.name,
      chuleton.name,
      ensalada.name,
    ]);
    const steak = remainingDishes[1]!;
    await steak.updateComplete;
    expect(text(steak.querySelector('[slot="details"]'))).toBe("Rare");
    const firstDish = remainingDishes[0]!;
    await firstDish.updateComplete;
    const row = firstDish.shadowRoot!.querySelector<HTMLElement>('[part="row"]')!;
    const label = firstDish.shadowRoot!.querySelector<HTMLElement>("#dish-label")!;
    expect(label.getBoundingClientRect().left - row.getBoundingClientRect().left).toBeCloseTo(
      Number.parseFloat(getComputedStyle(row).paddingLeft),
    );

    emit(ticket, "settlement-close");
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-settlement-document-dialog"))
      .toBeNull();
    const switcher = tableOrder(el).shadowRoot!.querySelector("[data-bill-switcher]")!;
    expect(switcher.querySelector('[data-switch-bill="wo-4"]')!.getAttribute("aria-checked")).toBe(
      "true",
    );
    const newBill = switcher.querySelector('[data-switch-bill="wo-9"]')!;
    expect(billChoiceText(newBill, "value")).toBe(t("table.bill_paid"));
    expect(
      newBill.querySelector("wt-menu-row")!.shadowRoot!.querySelector('[part="check"]'),
    ).not.toBeNull();
  });

  it("keeps the table and Items receipt addresses apart", async () => {
    const { el } = await mountApp({
      smallScreen: true,
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
    });
    await openTable(el);
    await openDialog(el, "rest");
    await enterReceiptEmail(el);
    await choosePayWay(el, "items");
    await pressPayDish(el, 4);
    await pressPayDish(el, 5);
    await reviewItems(el);
    expect(inDialog(el, 'wt-input[name="email"]')).toBeNull();
    await enterReceiptEmail(el);
    history.back();
    await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
    history.back();
    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="items"]')).not.toBeNull();
    const root = dialog(el)!.shadowRoot!;
    expect(root.querySelector('wt-input[name="email"]')).toBeNull();
    expect(
      segmentedButton(root, 'wt-segmented-control[name="delivery"]', "print")?.getAttribute(
        "aria-checked",
      ),
    ).toBe("true");
  });

  it("emails the selected dishes on their new bill after taking cash for each guest", async () => {
    const requestEmailDelivery = vi.fn().mockResolvedValue({});
    const remaining = { total: "90.00", outstanding: "90.00" };
    const payForItems = vi
      .fn()
      .mockResolvedValueOnce(paidOnWo9({}, remaining))
      .mockResolvedValueOnce({
        billId: "wo-10",
        payment: takenOf(
          { id: "payment-2", applied: "40.00", tendered: "40.00" },
          {
            workingOrderId: "wo-10",
            status: "settled",
            total: "40.00",
            received: "40.00",
            outstanding: "0.00",
          },
          invoiceOf("40.00"),
        ),
        sourceBalance: balanceOf({ total: "50.00", outstanding: "50.00" }),
      });
    const { el } = await mountApp({
      smallScreen: true,
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      getBillBalance: vi.fn(async () => balanceOf(payForItems.mock.calls.length ? remaining : {})),
      getTabLines: vi.fn(async () => ({
        lines: payForItems.mock.calls.length ? bill120.slice(0, 3) : bill120,
        revision: 1,
      })),
      previewItemPayment: vi.fn(async () =>
        payForItems.mock.calls.length
          ? itemsPreview({
              total: "40.00",
              applied: "40.00",
              change: "0.00",
              bill: { ...itemsPreview().bill, lines: [paella] },
            })
          : itemsPreview(),
      ),
      payForItems,
      requestEmailDelivery,
    });
    await chooseItems(el, [4, 5]);
    await reviewItems(el);
    await enterReceiptEmail(el);
    await choosePayMethod(el, "cash");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => requestEmailDelivery.mock.calls)
      .toEqual([["wo-9", "ana@example.org", expect.any(String)]]);
    expect(api.payForItems).toHaveBeenCalledOnce();
    expect(vi.mocked(api.payForItems).mock.invocationCallOrder[0]).toBeLessThan(
      requestEmailDelivery.mock.invocationCallOrder[0]!,
    );

    const paid = el
      .shadowRoot!.querySelector("till-settlement-document-dialog")!
      .shadowRoot!.querySelector("till-paid-screen")!;
    emit(paid, "paid-next");
    await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
    await pressPayDish(el, 1);
    await reviewItems(el);
    const root = dialog(el)!.shadowRoot!;
    const email = () => segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email");
    await expect.poll(email).toBeTruthy();
    await userEvent.click(email()!);
    const input = root.querySelector('wt-input[name="email"]')!.shadowRoot!.querySelector("input")!;
    expect(input.value).toBe("");
    await userEvent.fill(input, "ben@example.org");
    await choosePayMethod(el, "cash");
    await takeCash(el, { tendered: "40" });
    await expect
      .poll(() => requestEmailDelivery.mock.calls)
      .toEqual([
        ["wo-9", "ana@example.org", expect.any(String)],
        ["wo-10", "ben@example.org", expect.any(String)],
      ]);
  });

  it("Pay more items from the receipt opens a fresh Items step above Pay", async () => {
    let paid = false;
    const { el } = await mountApp({
      smallScreen: true,
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      payForItems: vi.fn(async () => {
        paid = true;
        return paidOnWo9({}, { total: "90.00", outstanding: "90.00" });
      }),
      getTabLines: vi.fn(async () => ({
        lines: paid ? bill120.slice(0, 3) : bill120,
        revision: 1,
      })),
      getBillBalance: vi.fn(async () =>
        paid ? balanceOf({ total: "90.00", outstanding: "90.00" }) : balanceOf(),
      ),
    });
    await chooseItems(el, [4, 5]);
    const orderPath = location.pathname.split("/payment/")[0];
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");
    expect(api.payForItems).toHaveBeenCalledOnce();
    const paidScreen = () =>
      el
        .shadowRoot!.querySelector("till-settlement-document-dialog")
        ?.shadowRoot?.querySelector("till-paid-screen");
    await expect.poll(() => paidScreen()?.next).toBe(t("paid.items_next_guest"));
    expect(location.pathname).toBe(`${orderPath}/payment/receipt`);
    emit(paidScreen()!, "paid-next");
    await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/items`);

    history.back();
    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="items"]')).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/pay`);
    history.back();
    await expect.poll(() => dialog(el)).toBeNull();
    expect(paidScreen()).toBeUndefined();
    expect(location.pathname).toBe(orderPath);
  });

  it("the new bill's receipt offers the payment slip on the new bill", async () => {
    let paidAlready = false;
    const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
    const { el } = await mountApp({
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])],
      }),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      payForItems: vi.fn(async () => {
        paidAlready = true;
        return paidOnWo9({ id: "new-payment" });
      }),
      getBillBalance: vi.fn(async () =>
        paidAlready ? balanceOf({ status: "settled", outstanding: "0.00" }) : balanceOf(),
      ),
      getTabLines: vi.fn(async () => ({
        lines: bill120,
        revision: 1,
        ...(paidAlready ? { settled: true } : {}),
      })),
      printPaymentSlip,
    });
    await chooseItems(el, [4, 5]);
    await takeCash(el, { tendered: "50" });

    const ticket = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    const screen = () => ticket.shadowRoot!.querySelector("till-paid-screen");
    await expect.poll(() => screen()?.next).toBe("Back to 4");
    const paid = screen()!;
    expect(paid.shadowRoot!.querySelector("[data-pay-rest]")).toBeNull();
    paid.shadowRoot!.querySelector<HTMLElement>("[data-print-payment-slip]")!.click();
    await flush(el);

    expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-9", "new-payment");
    expect(paid.shadowRoot!.querySelector("[data-print-payment-slip]")).toBeNull();
  });

  it.each([true, false])("Items settles the source, another bill due %s", async (other) => {
    const key = "waitron.orderStart." + JSON.stringify([location.origin, "till-dev"]);
    localStorage.setItem(key, JSON.stringify({ start: "menu" }));
    onTestFinished(() => localStorage.removeItem(key));
    let paid = false;
    const { el } = await mountApp({
      getPartyBills: vi.fn(async () => [
        paid ? billOf({ status: "settled", outstanding: "0.00" }) : billOf(),
        ...(other ? [billOf({ workingOrderId: "wo-5", billNumber: 2, outstanding: "20.00" })] : []),
        ...(paid
          ? [
              billOf({
                workingOrderId: "wo-9",
                billNumber: 3,
                status: "settled",
                outstanding: "0.00",
              }),
            ]
          : []),
      ]),
      getBillBalance: vi.fn(async () =>
        paid ? balanceOf({ status: "settled", outstanding: "0.00" }) : balanceOf(),
      ),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      payForItems: vi.fn(async () => {
        paid = true;
        return paidOnWo9();
      }),
    });
    await chooseItems(el, [4, 5]);
    await takeCash(el, { tendered: "50" });
    const ticket = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    const screen = () => ticket.shadowRoot!.querySelector("till-paid-screen");
    if (!other) {
      await expect.poll(() => screen()?.next).toBe("New sale");
      await userEvent.click(screen()!.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!);
      await expect
        .poll(() => el.shadowRoot!.querySelector("till-counter-screen")?.store.unplaced)
        .toBe(true);
      return;
    }
    await expect.poll(() => screen()?.next).toBe("Pay Bill 2");
    expect(screen()?.subtitle).toBe("Bill 3");
    expect(text(screen()!.querySelector("[data-items-paid-bill]"))).toContain("Bill 3 · paid");
    expect(text(screen()!)).toContain(`Bill 2 ${money("20.00")}`);
    expect(screen()?.payRest).toBeNull();
    expect(screen()?.backToTable).toBe("Back to 4");
  });

  it.each([false, true])(
    "Pay Bill 2 shows it paid, not Pay at nothing, when another till pays it as its lines are read (part paid before: %s)",
    async (hasPayments) => {
      let paid = false;
      let paysBill2 = false;
      let bill2Paid = false;
      const { el } = await mountApp({
        getPartyBills: vi.fn(async () => [
          paid ? billOf({ status: "settled", outstanding: "0.00" }) : billOf(),
          billOf({
            workingOrderId: "wo-5",
            billNumber: 2,
            hasPayments: hasPayments || bill2Paid,
            ...(bill2Paid ? { status: "settled", outstanding: "0.00" } : { outstanding: "20.00" }),
          }),
        ]),
        getBillBalance: vi.fn(async (id: string) =>
          id === "wo-5"
            ? balanceOf({
                workingOrderId: id,
                ...(bill2Paid
                  ? { status: "settled", received: "120.00", outstanding: "0.00" }
                  : { received: "100.00", outstanding: "20.00" }),
              })
            : paid
              ? balanceOf({ status: "settled", outstanding: "0.00" })
              : balanceOf(),
        ),
        getTabLines: vi.fn(async (id: string) => {
          if (id === "wo-5") bill2Paid ||= paysBill2;
          const settled = id === "wo-5" ? bill2Paid : paid;
          return { lines: bill120, revision: 1, ...(settled ? { settled: true } : {}) };
        }),
        previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
        payForItems: vi.fn(async () => {
          paid = true;
          return paidOnWo9();
        }),
      });
      await chooseItems(el, [4, 5]);
      await takeCash(el, { tendered: "50" });
      const ticket = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
      const screen = () => ticket.shadowRoot!.querySelector("till-paid-screen");
      await expect.poll(() => screen()?.next).toBe("Pay Bill 2");
      paysBill2 = true;
      screen()!.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
      await expect.poll(() => bill2Paid).toBe(true);
      await flush(el, 20);

      expect(dialog(el)).toBeNull();
      expect(tableOrder(el).orderId).toBe("wo-5");
      expect(tableOrder(el).bills.find((bill) => bill.workingOrderId === "wo-5")?.status).toBe(
        "settled",
      );
      expect(tableOrder(el).billBalance?.status).toBe("settled");
      expect(appRefusal(el)).toBeNull();
    },
  );

  it.each([
    ["choose dishes", "[data-pay-next]", "items"],
    ["pay the rest", "[data-pay-rest]", "whole"],
    ["return to the reopened bill if settled elsewhere", "[data-pay-next]", null],
    ["return to the reopened bill if settled as its lines are read", "[data-pay-rest]", null],
  ] as const)("after retrying the reopened bill, can %s", async (action, button, way) => {
    let paid = false;
    let refuse = true;
    let settledElsewhere = false;
    let settlesOnLinesRead = false;
    const source = balanceOf({ workingOrderId: "wo-5", total: "108.00", outstanding: "108.00" });
    const printReceipt = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountApp({
      getPartyBills: vi.fn(async () =>
        paid
          ? [
              creditedWo4,
              billOf({
                workingOrderId: "wo-5",
                total: "108.00",
                status: settledElsewhere ? "settled" : "open",
                outstanding: settledElsewhere ? "0.00" : "108.00",
              }),
              billOf({
                workingOrderId: "wo-9",
                billNumber: 2,
                status: "settled",
                outstanding: "0.00",
              }),
            ]
          : [printedWo4],
      ),
      getBillBalance: vi.fn(async (id: string) => {
        if (id !== "wo-5") return balanceOf({ status: "placed" });
        if (refuse) throw { code: "network" };
        return settledElsewhere ? { ...source, status: "settled", outstanding: "0.00" } : source;
      }),
      getTabLines: vi.fn(async (id: string) => {
        if (id !== "wo-5") return { lines: bill120, revision: 1 };
        settledElsewhere ||= settlesOnLinesRead;
        return {
          lines: bill120.filter((dish) => dish !== tarta),
          revision: 1,
          ...(settledElsewhere ? { settled: true } : {}),
        };
      }),
      previewItemPayment: vi
        .fn()
        .mockResolvedValue(itemsPreview({ total: "12.00", applied: "12.00", change: "38.00" })),
      payForItems: vi.fn(async () => {
        paid = true;
        return paidOnWo9({ applied: "12.00", change: "38.00" }, source);
      }),
      printReceipt,
    });
    await choosePrintedItems(el, [4]);
    await takeCash(el, { tendered: "50" });
    const ticket = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    const screen = () => ticket.shadowRoot!.querySelector("till-paid-screen");
    const retry = () =>
      screen()?.querySelector<HTMLElement>(
        ".bill-check [data-first-read-failed] [data-first-read-retry]",
      );
    await expect.poll(retry).toBeTruthy();
    expect(screen()!.shadowRoot!.querySelector(button)).toBeNull();
    expect(tableOrder(el).orderId).toBe("wo-4");
    refuse = false;
    retry()!.click();
    await expect.poll(() => screen()?.shadowRoot!.querySelector(button) ?? null).not.toBeNull();
    settlesOnLinesRead = action.endsWith("as its lines are read");
    settledElsewhere = way === null && !settlesOnLinesRead;
    screen()!.shadowRoot!.querySelector<HTMLElement>(button)!.click();
    await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
    if (way === null) {
      await expect
        .poll(() => tableOrder(el).bills.find((bill) => bill.workingOrderId === "wo-5")?.status)
        .toBe("settled");
      await flush(el, 10);
      expect(dialog(el)).toBeNull();
      expect(appRefusal(el)).toBeNull();
    } else await expect.poll(() => dialog(el)?.way).toBe(way);
    expect(printReceipt).toHaveBeenCalledExactlyOnceWith("wo-9", OWED_PRINT);
  });

  it("on a phone, closing the new bill's receipt shows the table's bill, not an earlier bill owing", async () => {
    let paid = false;
    const getPartyBills = vi.fn(async () => [
      billOf({ workingOrderId: "wo-5", billNumber: 1, outstanding: "20.00" }),
      billOf({ billNumber: 2 }),
      ...(paid
        ? [
            billOf({
              workingOrderId: "wo-9",
              billNumber: 3,
              status: "settled",
              outstanding: "0.00",
            }),
          ]
        : []),
    ]);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "h1", name: "Handheld", formFactor: "pos" }),
      getPartyBills,
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      payForItems: vi.fn(async () => {
        paid = true;
        return paidOnWo9();
      }),
      smallScreen: true,
    });
    const order = await openTable(el);
    if (order.orderId !== "wo-4") {
      await switchToBill(order, "wo-4");
      await flush(el);
    }
    expect(order.orderId).toBe("wo-4");
    emit(order, "bill-pay", {
      way: "items",
      lines: bill120.map((dish) => ({
        lineNo: dish.lineNo,
        lineId: dish.id,
        name: dish.name,
        quantity: "1",
        total: dish.unitPriceGross,
        unitTotal: null,
      })),
    });
    await flush(el);
    await pressPayDish(el, 4);
    await pressPayDish(el, 5);
    await takeCash(el, { tendered: "50" });
    expect(api.payForItems).toHaveBeenCalledOnce();
    await flush(el, 6);
    emit(el.shadowRoot!.querySelector("till-settlement-document-dialog")!, "settlement-close");
    await flush(el, 6);
    expect(tableOrder(el).orderId).toBe("wo-4");
  });

  it("a hand-keyed card sends its operation number and machine", async () => {
    const payForItems = vi.fn().mockResolvedValue(paidOnWo9({ method: "card", change: null }));
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "stripe_terminal",
        otherCardMachines: [{ id: "counter-bank", name: "Bank", paysInto: "other" }],
      }),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems,
    });
    await chooseItems(el, [4, 5]);
    await choosePayMethod(el, "manual");
    await type(el, "externalRef", "OP-73");
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    await press(el, "[data-pay-continue]");
    expect(api.previewItemPayment).toHaveBeenCalledWith(
      "wo-4",
      {
        picks: [{ lineId: "line-4" }, { lineId: "line-5" }],
        method: "card",
      },
      { signal: expect.any(AbortSignal) },
    );
    await expect.poll(() => payForItems.mock.calls.length).toBe(1);
    expect(payForItems).toHaveBeenCalledWith(
      "wo-4",
      expect.objectContaining({
        method: "card",
        externalRef: "OP-73",
        otherCardMachineId: "counter-bank",
        applied: "30.00",
      }),
      expect.anything(),
    );
    expect(payForItems.mock.calls[0]![1]).not.toHaveProperty("entry");
  });

  it("choosing every dish pays the whole bill", async () => {
    const { el } = await mountApp({
      previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
    });
    await chooseItems(el, [1, 2, 3, 4, 5]);
    await type(el, "tendered", "120");
    await press(el, "[data-pay-continue]");
    expect(api.previewBillPayment).toHaveBeenCalledWith(
      "wo-4",
      {
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "120",
        expectedEdit: wo4Edit,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(
      vi.mocked(api.previewItemPayment).mock.calls.filter(([, ask]) => ask.method === "cash"),
    ).toEqual([]);
    expect(api.payForItems).not.toHaveBeenCalled();
  });

  it("choosing every dish of a reopened bill pays it whole, without a dish taken off at 0.00", async () => {
    const gone = line({
      lineNo: 6,
      name: "Croquettes",
      unitPriceGross: "0.00",
      cancelledQuantity: "1.000",
    });
    const { el } = await mountApp({
      getPartyBills: vi.fn(async () => [billOf({ receiptAvailable: true, reopened: true })]),
      getTabLines: vi.fn(async () => ({ lines: [...bill120, gone] })),
      previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
    });
    await chooseItems(el, [1, 2, 3, 4, 5]);
    expect(dialog(el)!.lines.map(({ name }) => name)).not.toContain("Croquettes");
    await type(el, "tendered", "120");
    await press(el, "[data-pay-continue]");
    expect(vi.mocked(api.previewBillPayment).mock.calls.at(-1)![1]).toMatchObject({
      kind: "share",
      shareOf: 1,
    });
    expect(api.payForItems).not.toHaveBeenCalled();
  });

  it("a printed bill's items go to the new route and the table shows the reopened bill", async () => {
    const owing = billOf({ workingOrderId: "bill-1", billNumber: 1, outstanding: "20.00" });
    // The draft fixture serves wo-5, so it stands for the reopened bill.
    let paid = false;
    const getPartyBills = vi.fn(async () =>
      paid
        ? [
            owing,
            creditedWo4,
            billOf({
              workingOrderId: "wo-5",
              billNumber: 2,
              total: "108.00",
              outstanding: "108.00",
            }),
            billOf({
              workingOrderId: "wo-9",
              billNumber: 3,
              status: "settled",
              outstanding: "0.00",
            }),
          ]
        : [owing, billOf({ ...printedWo4, billNumber: 2, receiptAvailable: true })],
    );
    const payForItems = vi.fn(async () => {
      paid = true;
      return paidOnWo9(
        { applied: "12.00", change: "38.00" },
        { workingOrderId: "wo-5", total: "108.00", outstanding: "108.00" },
      );
    });
    const { el } = await mountApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
      getPartyBills,
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
      previewItemPayment: vi
        .fn()
        .mockResolvedValue(itemsPreview({ total: "12.00", applied: "12.00", change: "38.00" })),
      payForItems,
      getReceiptPrintStatus: vi.fn().mockRejectedValue({ code: "network" }),
    });
    await choosePrintedItems(el, [4]);
    expect(el.shadowRoot!.querySelector("till-cancel-credit-dialog")).toBeNull();
    await type(el, "tendered", "50");
    expect(text(inDialog(el, "[data-pay-own-bill]"))).toBe(
      "This corrects the existing receipt and reopens the bill.",
    );
    await press(el, "[data-pay-continue]");
    expect(payForItems).toHaveBeenCalledOnce();

    expect(api.previewItemPayment).toHaveBeenCalledWith(
      "wo-4",
      {
        picks: [{ lineId: "line-4" }],
        method: "cash",
        tendered: "50",
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(payForItems).toHaveBeenCalledWith(
      "wo-4",
      expect.objectContaining({ picks: [{ lineId: "line-4" }], expectedEdits: [wo4Edit] }),
      expect.anything(),
    );
    expect(
      vi.mocked(api.previewBillPayment).mock.calls.filter(([, ask]) => ask.method === "cash"),
    ).toEqual([]);
    expect(api.takeBillPayment).not.toHaveBeenCalled();
    const ticket = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    expect(ticket).not.toBeNull();
    expect(api.getReceiptPrintStatus).toHaveBeenCalledWith("wo-9");

    emit(ticket, "settlement-close");
    await flush(el, 6);
    const order = tableOrder(el);
    expect(order.orderId).toBe("wo-5");
    expect(text(order.shadowRoot!.querySelector("[data-bill-gone]"))).toBe(
      creditedNotice("Bill 2"),
    );
    expect(order.shadowRoot!.querySelector('[data-switch-bill="wo-4"]')).toBeNull();
    pastEarlyPress();
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-presented-pay-dialog")).toBeNull();
    expect(dialog(el)).not.toBeNull();
  });

  it("on a phone, the bills read behind the receipt says the printed bill's receipt was credited", async () => {
    let paid = false;
    const getPartyBills = vi.fn(async () =>
      paid
        ? [
            // Another bill still owing, listed first: the screen still shows the reopened bill.
            billOf({ workingOrderId: "bill-1", billNumber: 1, outstanding: "20.00" }),
            creditedWo4,
            billOf({
              workingOrderId: "wo-5",
              billNumber: 2,
              total: "108.00",
              outstanding: "108.00",
            }),
            billOf({
              workingOrderId: "wo-9",
              billNumber: 3,
              status: "settled",
              outstanding: "0.00",
            }),
          ]
        : [printedWo4],
    );
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      getPartyBills,
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
      previewItemPayment: vi
        .fn()
        .mockResolvedValue(itemsPreview({ total: "12.00", applied: "12.00", change: "38.00" })),
      payForItems: vi.fn(async () => {
        paid = true;
        return paidOnWo9(
          { applied: "12.00", change: "38.00" },
          { workingOrderId: "wo-5", total: "108.00", outstanding: "108.00" },
        );
      }),
      getReceiptPrintStatus: vi.fn().mockRejectedValue({ code: "network" }),
      smallScreen: true,
    });
    await choosePrintedItems(el, [4]);
    await takeCash(el, { tendered: "50" });
    await flush(el, 6);

    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
    const order = tableOrder(el);
    expect(order.orderId).toBe("wo-5");
    expect(text(order.shadowRoot!.querySelector("[data-bill-gone]"))).toBe(
      creditedNotice("Bill 2"),
    );
  });

  it("a Counter order sent to the kitchen and moved to the table, with no receipt, shows Items barred", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
    });
    const order = await openTable(el);
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-presented-pay-dialog")!, "presented-pay-parts");
    await flush(el);

    const root = dialog(el)!.shadowRoot!;
    const items = root.querySelector('[data-quiet-pay-way="items"]')!;
    expect(items.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    const reason = root.getElementById(
      items.closest("fieldset")!.getAttribute("aria-describedby")!,
    );
    expect(reason?.hasAttribute("data-pay-items-reason")).toBe(true);
    expect(text(reason)).toBe(
      "A Counter order sent to the kitchen and then moved to a table is paid with An amount, Split equally or Whole bill.",
    );
  });

  it("the preview's reopen refusal shows before any money", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([printedWo4]),
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
      previewItemPayment: vi
        .fn()
        .mockRejectedValue({ code: "bill.unserved_dishes", status: 409, dishes: [] }),
    });
    await choosePrintedItems(el, [4]);
    await expect.poll(() => formError(el)).toBe(codeMessage("bill.unserved_dishes"));
    expect(inDialog(el, "[data-items-continue]")?.disabled).toBe(true);
    expect(api.previewItemPayment).toHaveBeenCalledOnce();
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(api.payForItems).not.toHaveBeenCalled();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });

  it("Pay for items offers no Stop these dishes and reopen, even when the refusal says they could be stopped", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([printedWo4]),
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
      previewItemPayment: vi.fn().mockRejectedValue({
        code: "bill.unserved_dishes",
        status: 409,
        dishes: [{ lineId: "l-1", dishName: "Steak", quantity: "1", released: true }],
        canStop: true,
      }),
    });
    await choosePrintedItems(el, [4]);
    await expect.poll(() => inDialog(el, "[data-items-continue]")?.disabled).toBe(true);
    await expect.poll(() => formError(el)).not.toBe("");

    expect(formError(el)).toBe(
      "This bill cannot be reopened because this dish is not marked served: Steak.",
    );
    expect(formError(el)).not.toContain(t("split.unserved_stop"));
    expect(inDialog(el, "[data-split-stop-unserved]")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-cancel-credit-dialog")).toBeNull();
    expect(api.payForItems).not.toHaveBeenCalled();
  });

  it.each([
    ["wo-5", "Bill 2: This bill has been paid more than it comes to."],
    ["wo-4", "This bill has been paid more than it comes to."],
    ["wo-unlisted", "Another bill: This bill has been paid more than it comes to."],
  ])("a bill paid too much is named when it is another one: %s", async (workingOrderId, said) => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
      previewItemPayment: vi
        .fn()
        .mockRejectedValue({ code: "bill.overpaid", status: 409, workingOrderId }),
    });
    await chooseItems(el, [4]);
    await expect.poll(() => formError(el)).toBe(said);
    expect(inDialog(el, "[data-items-continue]")?.disabled).toBe(true);
  });

  it.each([
    "bill.dish_holds_goodwill",
    "bill.refund_in_progress",
    "order.payment_in_flight",
    "sale.correction_exceeds_total",
  ])("%s naming a bill the table does not list is said of another bill", async (code) => {
    const { el } = await mountApp({
      previewItemPayment: vi
        .fn()
        .mockRejectedValue({ code, status: 409, workingOrderId: "wo-unlisted" }),
    });
    await chooseItems(el, [4]);
    await expect.poll(() => formError(el)).toBe(`Another bill: ${codeMessage(code)}`);
  });

  it("a refusal naming the items' own new bill, which it undid, is not said of another bill", async () => {
    const { el } = await mountApp({
      previewItemPayment: vi.fn().mockRejectedValue({
        code: "bill.tip_not_allowed",
        status: 409,
        workingOrderId: "wo-undone",
        chargeable: "9.00",
      }),
    });
    await chooseItems(el, [4]);
    await expect.poll(() => formError(el)).toMatch(/^The card payment limit is €9\.00 /);
  });

  it("another bill's discount that no longer applies is named, and its sheet is not opened on this one", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
      previewItemPayment: vi.fn().mockRejectedValue({
        code: "adjustment.no_longer_applies",
        status: 409,
        workingOrderId: "wo-5",
        discounts: [
          {
            discountId: "d-50",
            why: "set_menu_gone",
            on: { kind: "set_menu", targetName: "Set lunch" },
            action: "discount_percent",
            percentBp: 5000,
            amount: null,
          },
        ],
      }),
    });
    await chooseItems(el, [4]);
    await expect
      .poll(() => formError(el))
      .toBe(`Bill 2: ${codeMessage("adjustment.no_longer_applies")}`);
    expect(el.shadowRoot!.querySelector("till-discounts-check-dialog")).toBeNull();
  });

  it("the advances refusal names its amount", async () => {
    const { el } = await mountApp({
      previewItemPayment: vi
        .fn()
        .mockRejectedValue({ code: "bill.below_advances", status: 409, advances: "15.00" }),
    });
    await chooseItems(el, [4]);
    await expect.poll(() => inDialog(el, "[data-items-continue]")?.disabled).toBe(true);
    await expect.poll(() => formError(el)).not.toBe("");
    expect(formError(el)).toBe(codeMessage("bill.below_advances", "en", { advances: "15.00" }));
    expect(formError(el)).toContain(`its own receipt or invoice (${money("15.00")})`);
  });

  it.each([
    ["Tarta alone", false, "6.00"],
    ["the whole menu with a discount", true, "29.00"],
  ] as const)("shows the new bill's rows for %s", async (_choice, wholeMenu, quoted) => {
    const menuLine = line({
      id: "daily",
      lineNo: 6,
      productId: null,
      name: "Daily menu",
      unitPriceGross: "28.50",
    });
    const coveredTarta = { ...tarta, unitPriceGross: "0.00", cancelledQuantity: "1.000" };
    const menuVino = { ...vino, unitPriceGross: "1.50" };
    const previewItemPayment = vi.fn(async (_id: string, ask: ItemPaymentAsk) => {
      const complete = ask.picks.length === 2;
      const amount = complete ? "29.00" : "6.00";
      return itemsPreview({
        total: amount,
        applied: amount,
        change: ask.method === "cash" ? "20.00" : null,
        bill: {
          lines: complete
            ? [coveredTarta, menuVino, menuLine]
            : [{ ...coveredTarta, unitPriceGross: "6.00" }],
          setMenus: complete ? dailyMenu : { ...dailyMenu, setMenus: [], dishes: [] },
          discounts: complete
            ? [
                {
                  id: "off-1",
                  lines: [],
                  target: { kind: "bill" },
                  action: "discount_amount",
                  amount: "1.00",
                  percentBp: null,
                  takes: "1.00",
                  holds: "yes",
                  origin: "given",
                  reasonName: "Regular",
                },
              ]
            : [],
        },
      });
    });
    const { el } = await mountApp({
      smallScreen: true,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        tipsEnabled: false,
        capabilities: [...till.capabilities, "hand-keyed-card-payment"],
        courses: [{ id: "starter", name: "Starter", displayOrder: 0, fireNowZoneIds: [] }],
      }),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ setMenus: dailyMenu })]),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [coveredTarta, paella, menuVino, menuLine],
        revision: 1,
      }),
      previewItemPayment,
    });
    await chooseItems(el, []);
    const cake = payDishRow(dialog(el)!, 4);
    expect(cake?.querySelector('[slot="details"]')).toBeNull();
    expect(cake?.amount).toBe("");
    expect(payDishRow(dialog(el)!, 5)?.amount).toBe("+" + money("1.50"));
    const rows = [...inDialog(el, "[data-pay-lines]")!.querySelectorAll("wt-dish-pick-row")];
    expect(rows.map(({ label }) => label)).toEqual(["Daily menu", "Tarta", "Vino", "Paella"]);
    const menus = rows.filter((row) => row.hasAttribute("data-set-menu"));
    expect(
      menus.map(({ label, quantity, amount, displayOnly }) => [
        label,
        quantity,
        amount,
        displayOnly,
      ]),
    ).toEqual([["Daily menu", "", money("28.50"), true]]);
    expect(payDishRow(dialog(el)!, 6)).toBeNull();
    await pressPayDish(el, 4);
    await expect.poll(() => text(inDialog(el, "[data-items-continue]"))).toContain(money("6.00"));
    expect(inDialog(el, "[data-items-continue]")?.disabled).toBe(false);
    expect(previewItemPayment.mock.calls.at(-1)?.[1].picks).toEqual([{ lineId: "line-4" }]);

    if (wholeMenu) await pressPayDish(el, 5);
    await expect.poll(() => text(inDialog(el, "[data-items-continue]"))).toContain(money(quoted));
    expect(previewItemPayment.mock.calls.at(-1)?.[1].picks).toEqual(
      wholeMenu ? [{ lineId: "line-4" }, { lineId: "line-5" }] : [{ lineId: "line-4" }],
    );
    await reviewItems(el);
    const view = inDialog(el, "[data-items-review] till-set-menu-bill-view")?.shadowRoot;
    const dishes = [...(view?.querySelectorAll("[data-bill-dish]") ?? [])];
    const cakeRow = dishes.find((row) => text(row).includes("Tarta"));
    expect(cakeRow).toBeDefined();
    const menu = view?.querySelector("[data-bill-menu]");
    if (wholeMenu) {
      expect(menu?.localName).toBe("section");
      expect(menu?.querySelector(".quantity")).toBeNull();
      expect(text(menu?.querySelector(".amount"))).toBe(money("28.50"));
      const freePlaces = [...menu!.querySelectorAll(".free")].map((row) => text(row));
      expect(freePlaces).toContain(`Starter${t("set_menu.still_to_order")}`);
      expect(cakeRow?.querySelector(".amount")).toBeNull();
      const discount = view?.querySelector("till-bill-discount-row")?.shadowRoot;
      expect(text(discount?.querySelector("[data-discount-label]"))).toBe("Discount");
      expect(text(discount?.querySelector("[data-discount-amount]"))).toBe("−\u2060€1.00");
      expect(discount?.querySelector("[data-discount-remove]")).toBeNull();
    } else {
      expect(menu).toBeNull();
      expect(text(cakeRow?.querySelector(".amount"))).toBe(money("6.00"));
      await press(el, "[data-quiet-pay-manual]");
      await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("6.00"));
      await press(el, "[data-other-card-declined]");
      const restored = () =>
        inDialog(el, "[data-items-review] till-set-menu-bill-view")?.shadowRoot;
      await expect
        .poll(() => text(restored()?.querySelector("[data-bill-dish] .amount")))
        .toBe(money("6.00"));
    }
    expect(inDialog(el, "[data-pay-items-receipt]")).toBeNull();
  });

  it("drops the checked row prices when a covered dish's discount prevents the move", async () => {
    const { el } = await mountApp({
      smallScreen: true,
      previewItemPayment: vi.fn().mockResolvedValue(
        itemsPreview({
          total: "6.00",
          applied: "6.00",
          bill: {
            lines: [{ ...tarta, unitPriceGross: "6.00" }],
            setMenus: { ...dailyMenu, setMenus: [], dishes: [] },
            discounts: [],
          },
        }),
      ),
    });
    await chooseItems(el, [4]);
    await reviewItems(el);
    const pay = dialog(el)!;
    const priced = "[data-items-review] till-set-menu-bill-view";
    expect(inDialog(el, priced)).not.toBeNull();
    pay.checkedQuote = {
      ...pay.checkedQuote!,
      preview: null,
      cash: null,
      refusal: { code: "set_menu.moves_with_set_menu", dishName: "Tarta" },
    };
    await pay.updateComplete;
    expect(inDialog(el, priced)).toBeNull();
    expect(inDialog(el, "[data-quiet-pay-amount]")).toBeNull();
    expect(inDialog(el, ".quiet-pay-content > wt-amount-block")?.checkVisibility()).toBe(false);
    const row = payDishRow(pay, 4);
    expect(row).toMatchObject({ label: "Tarta", amount: "" });
  });

  it("sends only the picked dish when the till's saved set menu lists no other dishes", async () => {
    const { el } = await mountApp({
      smallScreen: true,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ setMenus: { ...dailyMenu, dishes: dailyMenu.dishes.slice(0, 1) } }),
        ]),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [
          paella,
          { ...tarta, unitPriceGross: "0.00" },
          line({
            id: "daily",
            lineNo: 6,
            productId: null,
            name: "Daily menu",
            unitPriceGross: "14.00",
          }),
        ],
        revision: 1,
      }),
      previewItemPayment: vi
        .fn()
        .mockResolvedValue(itemsPreview({ total: "6.00", applied: "6.00" })),
    });

    await chooseItems(el, [4]);
    expect(api.previewItemPayment).toHaveBeenLastCalledWith(
      "wo-4",
      expect.objectContaining({ picks: [{ lineId: "line-4" }] }),
      { signal: expect.any(AbortSignal) },
    );
  });

  it("a changed allocation shows the items' new total", async () => {
    const payForItems = vi.fn().mockRejectedValue({
      code: "bill.allocation_changed",
      status: 409,
      preview: cash("31.00", "19.00"),
    });
    const { el } = await mountApp({
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      payForItems,
    });
    await chooseItems(el, [4, 5]);
    await takeCash(el, { tendered: "50" });
    expect(payForItems).toHaveBeenCalledOnce();
    await expect
      .poll(() => inDialog(el, "[data-cash-pay] wt-form-actions")?.error)
      .toBe(t("bill_pay.cash_bill_changed"));
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("31.00"));
    expect(text(inDialog(el, "[data-pay-continue]"))).toBe(
      `Took ${money("50.00")} · give ${money("19.00")}`,
    );
    expect(inDialog(el, "[data-pay-own-receipt]")).toBeNull();
  });
});

describe("till-app: Pay for items by card reader, after no answer, and at the Counter", () => {
  const readers = [
    { id: "5b1c3a52-0000-4000-8000-000000000001", name: "Barra" },
    { id: "5b1c3a52-0000-4000-8000-000000000002", name: "Terraza" },
  ];
  const withReader = (provider: "stripe_terminal" | "sumup_cloud" = "stripe_terminal") => ({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      tipsEnabled: false,
      cardProvider: provider,
      capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
      activeReaders: readers.map((reader) => ({ ...reader, provider })),
      defaultReaderId: readers[0]!.id,
    }),
    getDeviceEquipment: vi.fn().mockResolvedValue(
      equipmentWith(
        equipmentItem(readers[1]!.id, readers[1]!.name, {
          provider: provider === "sumup_cloud" ? "sumup" : "stripe",
        }),
      ),
    ),
  });
  /** The reader's answer for the new bill `wo-9`, with `wo-9`'s balance. */
  const onWo9 = (
    outcome: BillPaymentResult["outcome"],
    state: BillPaymentView["state"],
    balance: Partial<BillBalance> = {},
  ): ItemPaymentResult => ({
    billId: "wo-9",
    payment: {
      ...takenOf(
        { method: "card", entry: "reader", applied: "30.00", tendered: null, change: null, state },
        { workingOrderId: "wo-9", total: "30.00", outstanding: "30.00", ...balance },
      ),
      outcome,
    },
    sourceBalance: balanceOf(),
  });
  const itemsSent = () =>
    vi.mocked(api.payForItems).mock.calls.map(([, request]) => request as ItemPaymentRequest);
  /** The new bill as a card that charged nothing leaves it once its dishes went back. */
  const putBack = { status: "abandoned" as const, outstanding: "0.00" };

  async function confirmOnReader(el: TillApp): Promise<void> {
    await chooseItems(el, [4, 5]);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("a declined reader card leaves the table's bill as it was, shown from the answer, reading no balance", async () => {
    const table = balanceOf({ total: "90.00", outstanding: "90.00" });
    const { el } = await mountApp({
      ...withReader(),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi
        .fn()
        .mockResolvedValue({ ...onWo9("declined", "failed"), sourceBalance: table }),
    });
    await chooseItems(el, [4, 5]);
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;
    const billReads = vi.mocked(api.getPartyBills).mock.calls.length;
    const balanceReads = vi.mocked(api.getBillBalance).mock.calls.length;
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await flush(el);

    expect(api.payForItems).toHaveBeenCalledOnce();
    expect(formError(el)).toBe(t("bill_pay.card_declined"));
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(paymentStart(el)).not.toBeNull();
    expect(vi.mocked(api.getTabLines).mock.calls.slice(lineReads)).toContainEqual(["wo-4"]);
    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(billReads);
    expect(tableOrder(el).billBalance).toEqual(table);
    expect(dialog(el)!.balance).toEqual(table);
    expect(vi.mocked(api.getBillBalance).mock.calls.slice(balanceReads)).toEqual([]);
  });

  it("a declined card on an open bill keeps the dishes chosen, back under new numbers", async () => {
    let paid = false;
    // The declined dishes come back to the table's bill with their ids, at its end.
    const back = [...bill120.slice(0, 3), { ...tarta, lineNo: 6 }, { ...vino, lineNo: 7 }];
    const { el } = await mountApp({
      ...withReader(),
      getTabLines: vi.fn(async () => ({ lines: paid ? back : bill120, revision: 0 })),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn(async () => {
        paid = true;
        return onWo9("declined", "failed");
      }),
    });
    await confirmOnReader(el);
    await flush(el, 6);

    expect(formError(el)).toBe(t("bill_pay.card_declined"));
    expect(windowCredited(el)).toBeNull();
    expect(inDialog(el, "#lines-error")).toBeNull();
    inDialog(el, "wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back"));
    await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
    expect(
      [...dialog(el)!.shadowRoot!.querySelectorAll("wt-dish-pick-row")]
        .filter((box) => box.checked)
        .map((row) => row.dataset.payLine),
    ).toEqual(["6", "7"]);
  });

  async function declinedPrintedBill(
    overrides: Record<string, unknown> = {},
    onDecline?: () => void,
  ) {
    let paid = false;
    // The draft fixture serves wo-5, so it stands for the reopened bill.
    const reopened = balanceOf({ workingOrderId: "wo-5" });
    const other = billOf({ workingOrderId: "wo-decoy", billNumber: 1 });
    const reopenedBill = billOf({ workingOrderId: "wo-5", billNumber: 2 });
    const { el } = await mountApp({
      ...withReader(),
      getPartyBills: vi.fn(async () => (paid ? [creditedWo4, other, reopenedBill] : [printedWo4])),
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn(async () => {
        paid = true;
        onDecline?.();
        return { ...onWo9("declined", "failed", putBack), sourceBalance: reopened };
      }),
      ...overrides,
    });
    return { el, reopened };
  }

  it("a declined card on a printed bill moves to the reopened bill and says so", async () => {
    const { el, reopened } = await declinedPrintedBill();
    await choosePrintedItems(el, [4, 5]);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await flush(el, 6);

    expect(api.payForItems).toHaveBeenCalledWith("wo-4", expect.anything(), expect.anything());
    expect(formError(el)).toBe(t("bill_pay.card_declined"));
    await press(el, "[data-items-continue]");
    expect(inDialog(el, "[data-pay-lines]")?.getAttribute("aria-invalid")).toBe("true");
    expect(inDialog(el, "[data-items-continue]")?.disabled).toBe(true);
    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-gone]"))).toBe(
      creditedNotice("Bill 2"),
    );
    expect(windowCredited(el)).toBe(creditedNotice("Bill 2"));
    expect(tableOrder(el).billBalance).toEqual(reopened);
    expect(dialog(el)!.balance).toEqual(reopened);
    expect(vi.mocked(api.getTabLines).mock.calls).toContainEqual(["wo-5"]);
    await pressPayDish(el, 4);
    expect(inDialog(el, "[data-items-continue]")).not.toBeNull();
    await reviewItems(el);
    expect(paymentStart(el)).not.toBeNull();
    await press(el, "[data-pay-continue]");
    expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![0]).toBe("wo-5");
  });

  it.each(["floor", "live refresh", "Pay closed during the switch"] as const)(
    "Back after a declined card returns to the reopened printed bill (%s)",
    async (entry) => {
      const opener = "/app/tabs/floor";
      const reopened = `${opener}/table/t4/bill/wo-5`;
      history.replaceState(null, "", "/app/");
      const closesPay = entry === "Pay closed during the switch";
      const racesSwitch = closesPay || entry === "live refresh";
      const held = deferred<void>();
      let switching = false;
      const flushDraft = DraftSync.prototype.flush;
      const live = liveReadFixture();
      const { el } = await declinedPrintedBill(
        { smallScreen: true, readLiveEvents: live.read },
        racesSwitch ? holdSwitch : undefined,
      );
      function holdSwitch() {
        const spy = vi.spyOn(DraftSync.prototype, "flush").mockImplementationOnce(async function (
          this: DraftSync,
          signal,
        ) {
          const saving = flushDraft.call(this, signal);
          switching = true;
          await held.promise;
          return saving;
        });
        onTestFinished(() => spy.mockRestore());
      }
      await choosePrintedItems(el, [4, 5]);
      await choosePayMethod(el, "card");
      const push = vi.spyOn(history, "pushState");
      onTestFinished(() => push.mockRestore());
      if (racesSwitch) {
        live.event("ready");
        await flush(el);
      }
      try {
        await takeBillPaymentFromDialog(el);
        if (racesSwitch) {
          await expect.poll(() => switching).toBe(true);
          expect(tableOrder(el).orderId).toBe("wo-4");
          if (closesPay) await closeBillPay(el);
          else {
            live.event("change", JSON.stringify([{ type: "working_orders" }]));
            await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-5");
            await expect.poll(() => location.pathname).toBe(`${reopened}/payment/items`);
            return;
          }
        }
      } finally {
        held.resolve(undefined);
      }
      if (!closesPay) {
        await expect.poll(() => location.pathname).toBe(`${reopened}/payment/items`);
        history.back();
        await expect.poll(() => location.pathname).toBe(`${reopened}/payment/pay`);
        expect(inDialog(el, '[data-quiet-pay-way="items"]')).not.toBeNull();
        history.back();
      }
      await expect.poll(() => location.pathname).toBe(reopened);
      expect(tableOrder(el).orderId).toBe("wo-5");
      expect(dialog(el)).toBeNull();
      if (entry === "floor") {
        const tableIndex = navigationGuardFor(window)!.position.index;
        history.back();
        await expect.poll(() => floor(el)).not.toBeNull();
        expect(location.pathname).toBe(`${opener}/zone/z1`);
        expect(navigationGuardFor(window)!.position.index).toBe(tableIndex - 1);
        history.forward();
        await expect.poll(() => location.pathname).toBe(reopened);
      }
      const replace = vi.spyOn(history, "replaceState");
      onTestFinished(() => replace.mockRestore());
      history.forward();
      await expect
        .poll(() => String(replace.mock.calls.at(-1)?.[2]))
        .toBe(location.origin + reopened);
      expect(dialog(el)).toBeNull();
      expect(push).not.toHaveBeenCalled();
    },
  );

  it("a declined card whose dishes could not go back to the reopened bill shows the bill they stayed on", async () => {
    let paid = false;
    // While the card was out the reopened bill wo-5 was printed again, so the dishes stay on wo-9.
    const stayed = { status: "open" as const, outstanding: "30.00" };
    const { el } = await mountApp({
      ...withReader(),
      getPartyBills: vi.fn(async () =>
        paid
          ? [
              creditedWo4,
              billOf({
                workingOrderId: "wo-5",
                billNumber: 2,
                status: "placed",
                invoiceNumber: "A-1/406",
              }),
              billOf({ workingOrderId: "wo-9", billNumber: 3, total: "30.00", ...stayed }),
            ]
          : [printedWo4],
      ),
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn(async () => {
        paid = true;
        return {
          ...onWo9("declined", "failed", stayed),
          sourceBalance: balanceOf({
            workingOrderId: "wo-5",
            status: "placed",
            outstanding: "90.00",
          }),
        };
      }),
    });
    await choosePrintedItems(el, [4, 5]);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await flush(el, 6);

    const kept = creditedNotice("Bill 3");
    expect(formError(el)).toBe(t("bill_pay.card_declined"));
    expect(tableOrder(el).orderId).toBe("wo-9");
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-gone]"))).toBe(kept);
    expect(windowCredited(el)).toBe(kept);
    expect(dialog(el)!.balance?.workingOrderId).toBe("wo-9");
  });

  /** A declined card on the printed bill wo-4, whose dishes are `printed`, after choosing the
   * dishes on `chosen`. The reopened bill wo-5 holds copies of them, with ids of their own and
   * numbered from 1, the chosen ones moved back to its end under new numbers, as the server's
   * reopen and the declined card leave them. */
  async function declinedOnPrinted(printed: TabLine[], chosen: number[]): Promise<TillApp> {
    let paid = false;
    // The draft fixture serves wo-5, so it stands for the reopened bill.
    const copies = printed.map((dish, index) => ({
      ...dish,
      id: `copy-${dish.lineNo}`,
      lineNo: index + 1,
    }));
    const back = copies.filter((_, index) => chosen.includes(printed[index]!.lineNo));
    const reopenedLines = [
      ...copies.filter((copy) => !back.includes(copy)),
      ...back.map((copy, index) => ({ ...copy, lineNo: copies.length + index + 1 })),
    ];
    const { el } = await mountApp({
      ...withReader(),
      getPartyBills: vi.fn(async () => [paid ? billOf({ workingOrderId: "wo-5" }) : printedWo4]),
      getTabLines: vi.fn(async (billId: string) => ({
        lines: billId === "wo-5" ? reopenedLines : printed,
        revision: 0,
      })),
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn(async () => {
        paid = true;
        return {
          ...onWo9("declined", "failed", putBack),
          sourceBalance: balanceOf({ workingOrderId: "wo-5" }),
        };
      }),
    });
    await choosePrintedItems(el, chosen);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await flush(el, 6);
    expect(tableOrder(el).orderId).toBe("wo-5");
    return el;
  }

  it("the credited-receipt notices follow a change of language", async () => {
    onTestFinished(() => setLocale("en"));
    const el = await declinedOnPrinted(bill120, [4]);
    setLocale("es");
    await flush(el);

    const spanish = fill(t("table.bill_credited"), {
      shown: billLabel({ billNumber: 1, billName: null }),
    });
    expect(spanish).toContain("Cuenta");
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-gone]"))).toBe(spanish);
    expect(windowCredited(el)).toBe(spanish);
  });

  const ticked = (el: TillApp) =>
    [...dialog(el)!.shadowRoot!.querySelectorAll("wt-dish-pick-row")]
      .filter((box) => box.checked)
      .map((row) => row.dataset.payLine);

  it("a declined card on a printed bill says only that it was declined, and the dishes are chosen again", async () => {
    const el = await declinedOnPrinted(bill120, [4, 5]);

    expect(formError(el)).toBe(t("bill_pay.card_declined"));
    expect(inDialog(el, "#lines-error")).toBeNull();
    expect(ticked(el)).toEqual([]);
    await pressPayDish(el, 7);
    await press(el, "[data-pay-continue]");
    expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)).toEqual([
      "wo-5",
      expect.objectContaining({ picks: [{ lineId: "copy-5" }] }),
      { signal: expect.any(AbortSignal) },
    ]);
  });

  it("a declined card on a printed bill never leaves another dish chosen under a reused number", async () => {
    // A printed bill whose numbers start at 2, as when its first dish was moved off it.
    const printed = bill120.map((dish) => ({ ...dish, lineNo: dish.lineNo + 1 }));
    const el = await declinedOnPrinted(printed, [5]);

    expect(ticked(el)).toEqual([]);
    expect(formError(el)).toBe(t("bill_pay.card_declined"));
  });

  it("a card still pending on a printed bill moves to the reopened bill, its outcome unknown there", async () => {
    let paid = false;
    // The draft fixture serves wo-5, so it stands for the reopened bill.
    const reopened = balanceOf({
      workingOrderId: "wo-5",
      beingPaidOn: { billId: "wo-9", billNumber: 3 },
    });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        tipsEnabled: false,
        cardProvider: "stripe_terminal",
        capabilities: [
          "print-receipt",
          "integrated-card-payment",
          "close-deferred",
        ] as CapabilityFlag[],
        activeReaders: readers.map((reader) => ({ ...reader, provider: "stripe_terminal" })),
        defaultReaderId: readers[0]!.id,
      }),
      getDeviceEquipment: withReader().getDeviceEquipment,
      getPartyBills: vi.fn(async () =>
        paid ? [creditedWo4, billOf({ workingOrderId: "wo-5", billNumber: 2 })] : [printedWo4],
      ),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 1,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [],
      }),
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn(async () => {
        paid = true;
        return {
          ...onWo9("timeout", "pending", { reserved: "30.00", outstanding: "0.00" }),
          sourceBalance: reopened,
        };
      }),
    });
    await choosePrintedItems(el, [4, 5]);
    expect(dialog(el)!.deferredOffered).toEqual({ state: "offered" });
    const balanceReads = vi.mocked(api.getBillBalance).mock.calls.length;
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await flush(el, 6);

    expect(text(inDialog(el, "[data-no-answer]"))).toBe("No answer yet");
    expect(text(inDialog(el, "[data-check-pending]")!.closest("li"))).toContain(money("30.00"));
    expect(text(inDialog(el, "[data-check-pending]")!.closest("li")!.querySelector("p"))).toContain(
      `Bill 3 · ${t("bill_pay.amount")} ${money("30.00")}`,
    );
    expect(text(inDialog(el, "[data-pay-deferred-reason]"))).toBe(
      "A payment on Bill 3 could not be confirmed and may have gone through.",
    );
    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-gone]"))).toBe(
      creditedNotice("Bill 2"),
    );
    expect(windowCredited(el)).toBe(creditedNotice("Bill 2"));
    expect(tableOrder(el).billBalance).toEqual(reopened);
    expect(dialog(el)!.balance).toEqual(reopened);
    expect(vi.mocked(api.getBillBalance).mock.calls.slice(balanceReads)).toEqual([]);
    expect(dialog(el)!.deferredOffered).toEqual({
      state: "off",
      reason: "deferred_close.payment_unconfirmed",
    });
  });

  it("on a phone, a card pending on a printed bill then declined, its dishes kept on their own bill, shows that bill", async () => {
    history.replaceState(null, "", "/app/");
    let paid = false;
    let declined = false;
    const pendingOn9 = balanceOf({
      workingOrderId: "wo-9",
      total: "30.00",
      reserved: "30.00",
      outstanding: "0.00",
      payments: [paymentOf({ id: "pay-1", method: "card", entry: "reader", state: "pending" })],
    });
    // While the card was out the reopened bill wo-5 was printed again, so the dishes stay on wo-9.
    const declinedOn9 = {
      ...pendingOn9,
      status: "open" as const,
      reserved: "0.00",
      outstanding: "30.00",
      payments: [{ ...pendingOn9.payments[0]!, state: "failed" as const }],
    };
    const getBillBalance = vi.fn(async (billId: string) =>
      billId === "wo-9"
        ? declined
          ? declinedOn9
          : pendingOn9
        : balanceOf({ status: "placed", workingOrderId: billId }),
    );
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        tipsEnabled: false,
        formFactor: "pos",
        capabilities: ["print-receipt", "integrated-card-payment", "take-cash"],
        cardProvider: "sumup_cloud",
        activeReaders: [{ id: "r2", name: "Lector 2", provider: "sumup_cloud" }],
        defaultReaderId: "r2",
      }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(SECOND_READER)),
      getPartyBills: vi.fn(async () =>
        !paid
          ? [printedWo4]
          : declined
            ? [
                creditedWo4,
                billOf({
                  workingOrderId: "wo-5",
                  billNumber: 2,
                  status: "placed",
                  invoiceNumber: "A-1/406",
                }),
                billOf({
                  workingOrderId: "wo-9",
                  billNumber: 3,
                  total: "30.00",
                  outstanding: "30.00",
                }),
              ]
            : [creditedWo4, billOf({ workingOrderId: "wo-5", billNumber: 2 })],
      ),
      getBillBalance,
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn(async () => {
        paid = true;
        return {
          ...onWo9("timeout", "pending", { reserved: "30.00", outstanding: "0.00" }),
          sourceBalance: balanceOf({ workingOrderId: "wo-5" }),
        };
      }),
      smallScreen: true,
    });
    await choosePrintedItems(el, [4, 5]);
    await choosePayMethod(el, "card");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-5"));
    await flush(el);
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-gone]"))).toBe(
      creditedNotice("Bill 2"),
    );

    declined = true;
    await vi.advanceTimersByTimeAsync(5_000);
    await flush(el, 6);

    const kept = creditedNotice("Bill 3");
    expect(tableOrder(el).orderId).toBe("wo-9");
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-gone]"))).toBe(kept);
    expect(windowCredited(el)).toBe(kept);
    expect(dialog(el)!.balance?.workingOrderId).toBe("wo-9");
    const reopened = "/app/tabs/floor/table/t4/bill/wo-9";
    expect(location.pathname).toBe(`${reopened}/payment/items`);
    history.back();
    await expect.poll(() => location.pathname).toBe(`${reopened}/payment/pay`);
    history.back();
    await expect.poll(() => location.pathname).toBe(reopened);
    expect(tableOrder(el).orderId).toBe("wo-9");
    expect(dialog(el)).toBeNull();
  });

  it("Cancel payment stops the reader under the table's bill", async () => {
    let settle!: (result: ItemPaymentResult) => void;
    const cancelBillReaderPayment = vi.fn().mockResolvedValue({ outcome: "requested" });
    const { el } = await mountApp({
      ...withReader("sumup_cloud"),
      cancelBillReaderPayment,
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn(
        () =>
          new Promise<ItemPaymentResult>((resolve) => {
            settle = resolve;
          }),
      ),
    });
    await confirmOnReader(el);
    try {
      await press(el, "[data-pay-cancel-reader]");
      expect(cancelBillReaderPayment).toHaveBeenCalledWith(
        "wo-4",
        itemsSent()[0]!.submissionId,
        expect.anything(),
      );
    } finally {
      settle(onWo9("declined", "failed"));
      await flush(el);
    }
    expect(formError(el)).toBe(t("bill_pay.no_payment_taken"));
    expect(dialog(el)!.balance?.workingOrderId).toBe("wo-4");
  });

  it("Cancel payment on a printed bill moves to the reopened bill and says its receipt was credited", async () => {
    let settle!: (result: ItemPaymentResult) => void;
    let paid = false;
    const cancelBillReaderPayment = vi.fn().mockResolvedValue({ outcome: "requested" });
    const { el } = await mountApp({
      ...withReader("sumup_cloud"),
      cancelBillReaderPayment,
      getPartyBills: vi.fn(async () =>
        paid ? [creditedWo4, billOf({ workingOrderId: "wo-5", billNumber: 2 })] : [printedWo4],
      ),
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn(
        () =>
          new Promise<ItemPaymentResult>((resolve) => {
            settle = resolve;
          }),
      ),
    });
    await choosePrintedItems(el, [4, 5]);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await press(el, "[data-pay-cancel-reader]");
    paid = true;
    settle({
      ...onWo9("declined", "failed", putBack),
      sourceBalance: balanceOf({ workingOrderId: "wo-5" }),
    });
    await flush(el, 6);

    expect(cancelBillReaderPayment).toHaveBeenCalledWith(
      "wo-4",
      expect.any(String),
      expect.anything(),
    );
    expect(formError(el)).toBe(t("bill_pay.no_payment_taken"));
    expect(dialog(el)!.balance?.workingOrderId).toBe("wo-5");
    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-gone]"))).toBe(
      creditedNotice("Bill 2"),
    );
    expect(windowCredited(el)).toBe(creditedNotice("Bill 2"));
  });

  it("a lost Charge releases Items for a fresh payment", async () => {
    const payForItems = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(
        paidOnWo9({ method: "card", entry: "reader", tendered: null, change: null }),
      );
    const { el } = await mountApp({
      ...withReader("sumup_cloud"),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems,
      checkBillReaderPayment: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce({ code: "not_received" }),
    });
    await chooseItems(el, [4, 5]);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => formError(el)).toBe(t("bill_pay.unconfirmed"));
    await press(el, "[data-pay-confirm]");
    await expect.poll(() => formError(el)).toBe("Payment request failed.");
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => payForItems.mock.calls.length).toBe(2);
    expect(payForItems.mock.calls[1]![1].submissionId).not.toBe(
      payForItems.mock.calls[0]![1].submissionId,
    );
  });

  it.each(["cash", "card"] as const)("Check again recovers %s Items", async (method) => {
    let party = 3;
    const payForItems = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const lookup = deferred<void>();
    const checkBillReaderPayment = vi.fn().mockReturnValueOnce(lookup.promise);
    const { el } = await mountApp({
      ...(method === "card" ? withReader("sumup_cloud") : {}),
      getTablesState: vi.fn(async () => [heldTable({ revision: party })]),
      previewItemPayment: vi
        .fn()
        .mockResolvedValue(itemsPreview(method === "card" ? { change: null } : {})),
      payForItems,
      checkBillReaderPayment,
      getFiledTicket: vi.fn(),
    });
    await chooseItems(el, [4, 5]);
    party = 4;
    if (method === "card") {
      await choosePayMethod(el, "card");
      await takeBillPaymentFromDialog(el);
    } else {
      await type(el, "tendered", "50");
      await press(el, "[data-pay-continue]");
    }
    if (method === "card") {
      try {
        await expect.poll(() => checkBillReaderPayment.mock.calls.length).toBe(1);
        await el.updateComplete;
        expect(dialog(el)!.readerStop).toBeNull();
        const waiting = inDialog(el, "till-card-waiting")!;
        expect.soft(waiting.shadowRoot!.querySelector("[data-pay-collecting]")).toBeNull();
        expect
          .soft(
            waiting.shadowRoot!.querySelector(
              "wt-icon, [data-pay-waiting-reader], [data-pay-waiting-since]",
            ),
          )
          .toBeNull();
      } finally {
        lookup.resolve(undefined);
      }
    }
    await expect
      .poll(() => formError(el) ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    expect(
      (el as unknown as { orderParty: { revision: number } | null }).orderParty?.revision,
    ).toBe(4);
    const recheck = deferred<void>();
    const first = payForItems.mock.calls.length;
    if (method === "cash") payForItems.mockResolvedValueOnce(paidOnWo9());
    else {
      expect(first).toBe(1);
      const paid = paidOnWo9({ method: "card", entry: "reader", tendered: null, change: null });
      const { invoice, ...payment } = paid.payment;
      checkBillReaderPayment.mockReturnValueOnce(
        recheck.promise.then(() => ({
          ...payment,
          paidOn: paid.billId,
          sourceBalance: paid.sourceBalance,
        })),
      );
      vi.mocked(api.getFiledTicket).mockResolvedValueOnce(invoice!);
    }
    expect(text(inDialog(el, "[data-pay-confirm]"))).toContain("Check again");
    await press(el, "[data-pay-confirm]");

    if (method === "cash") {
      await expect.poll(() => payForItems.mock.calls.length).toBe(first + 1);
      expect(checkBillReaderPayment).not.toHaveBeenCalled();
    } else {
      try {
        await expect.poll(() => checkBillReaderPayment.mock.calls.length).toBe(2);
        expect(inDialog(el, "[data-pay-collecting]")).toBeNull();
      } finally {
        recheck.resolve(undefined);
      }
      await expect.poll(() => vi.mocked(api.getFiledTicket).mock.calls.length).toBe(1);
      expect(api.getFiledTicket).toHaveBeenCalledWith("wo-9");
      expect(payForItems).toHaveBeenCalledOnce();
      expect(checkBillReaderPayment).toHaveBeenCalledWith(
        "wo-4",
        itemsSent()[0]!.submissionId,
        expect.anything(),
      );
    }
    const bodies = itemsSent();
    expect(bodies[0]).toMatchObject({ expectedPartyRevision: 3, partyId: "v1" });
    for (const body of bodies) expect(body).toEqual(bodies[0]);
    const paid = () =>
      el
        .shadowRoot!.querySelector("till-settlement-document-dialog")
        ?.shadowRoot!.querySelector("till-paid-screen");
    await expect
      .poll(() => text(paid()?.querySelector("[data-items-paid-bill]") ?? null))
      .toContain("Tarta, Vino");
  });

  it("a stale party revision asks again with a fresh id", async () => {
    let party = 3;
    const payForItems = vi
      .fn()
      .mockRejectedValueOnce({ code: "party.out_of_date", status: 409 })
      .mockResolvedValueOnce(paidOnWo9());
    const { el } = await mountApp({
      getTablesState: vi.fn(async () => [heldTable({ revision: party })]),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      payForItems,
    });
    await chooseItems(el, [4, 5]);
    await type(el, "tendered", "50");
    party = 4;
    await press(el, "[data-pay-continue]");
    await flush(el);
    expect(payForItems).toHaveBeenCalledOnce();
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();

    await takeBillPaymentFromDialog(el);

    expect(payForItems).toHaveBeenCalledTimes(2);
    const [first, second] = itemsSent();
    expect(first!.expectedPartyRevision).toBe(3);
    expect(second!.expectedPartyRevision).toBe(4);
    expect(second!.submissionId).not.toBe(first!.submissionId);
  });

  it("a card still pending on a till shows the payment in progress and the table's bill from the answer, reading no balance", async () => {
    const table = balanceOf({ total: "90.00", outstanding: "90.00" });
    const { el } = await mountApp({
      ...withReader(),
      checkBillReaderPayment: vi
        .fn()
        .mockRejectedValueOnce({ code: "network" })
        .mockResolvedValue(onWo9("failed", "failed", putBack).payment),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn().mockResolvedValue({
        ...onWo9("timeout", "pending", { reserved: "30.00", outstanding: "0.00" }),
        sourceBalance: table,
      }),
    });
    await chooseItems(el, [4, 5]);
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;
    const balanceReads = vi.mocked(api.getBillBalance).mock.calls.length;
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await flush(el);

    const row = inDialog(el, "[data-check-pending]")!.closest("li");
    expect(text(row)).toContain(money("30.00"));
    expect(text(row)).toContain("No answer yet");
    expect(inDialog(el, ".tone[data-pay-uncertain]")).toBeNull();
    expect(dialog(el)!.balance).toEqual(table);
    expect(tableOrder(el).billBalance).toEqual(table);
    expect(vi.mocked(api.getBillBalance).mock.calls.slice(balanceReads)).toEqual([]);
    expect(vi.mocked(api.getTabLines).mock.calls.length).toBeGreaterThan(lineReads);

    expect(text(inDialog(el, "[data-check-pending]"))).toBe(t("bill_pay.recheck"));
    await press(el, "[data-check-pending]");
    expect(dialog(el)?.refusal?.code).toBe("unread");
    expect(dialog(el)?.balance).toEqual(table);
    await press(el, "[data-check-pending]");
    await expect.poll(() => dialog(el)?.refusal?.code).toBe("payment_failed");
    expect(inDialog(el, "[data-check-pending]")).toBeNull();
    expect(api.checkBillReaderPayment).toHaveBeenCalledWith("wo-9", "sub-1", expect.anything());
    expect(api.payForItems).toHaveBeenCalledOnce();
  });

  it.each(["readable", "unreadable", "left Pay"])("late Items Paid: %s", async (view) => {
    let sent = false;
    const source = balanceOf({ workingOrderId: "wo-5", total: "90.00", outstanding: "90.00" });
    const timeout = onWo9("timeout", "pending", { reserved: "30.00", outstanding: "0.00" });
    const pendingOn9 = { ...timeout.payment.balance, payments: [timeout.payment.payment] };
    const getBillBalance = vi.fn(async (billId: string) =>
      billId === "wo-9" ? pendingOn9 : billId === "wo-5" ? source : balanceOf({ status: "placed" }),
    );
    const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
    const getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("30.00"));
    if (view === "unreadable") getFiledTicket.mockRejectedValueOnce({ code: "network" });
    const equipment = equipmentWith(SECOND_READER);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        tipsEnabled: false,
        formFactor: "pos",
        capabilities: ["print-receipt", "integrated-card-payment", "take-cash"],
        cardProvider: "sumup_cloud",
        activeReaders: [{ id: "r2", name: "Lector 2", provider: "sumup_cloud" }],
        defaultReaderId: "r2",
      }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [...equipment.roles, roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])],
      }),
      getBillBalance,
      getPartyBills: vi.fn(async () =>
        sent
          ? [
              creditedWo4,
              billOf({
                workingOrderId: "wo-5",
                billNumber: 2,
                total: "90.00",
                outstanding: "90.00",
              }),
              billOf({
                workingOrderId: "wo-9",
                billNumber: 3,
                status: "settled",
                outstanding: "0.00",
              }),
            ]
          : [printedWo4],
      ),
      getTabLines: vi.fn(async (id: string) => ({
        lines: id === "wo-5" ? bill120.slice(0, 3) : bill120,
        revision: 1,
      })),
      getFiledTicket,
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn(async () => {
        sent = true;
        return {
          ...timeout,
          sourceBalance: source,
        };
      }),
      printPaymentSlip,
      smallScreen: true,
    });
    await choosePrintedItems(el, [4, 5]);
    await choosePayMethod(el, "card");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(inDialog(el, "[data-check-pending]")).not.toBeNull());
    await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
    getBillBalance.mockImplementation(async (billId: string) =>
      billId === "wo-9"
        ? {
            ...pendingOn9,
            status: "settled",
            reserved: "0.00",
            received: "30.00",
            payments: [{ ...pendingOn9.payments[0]!, state: "received", tip: "0.50" }],
          }
        : source,
    );
    if (view === "left Pay") {
      getFiledTicket.mockImplementationOnce(async () => {
        await closeBillPay(el);
        return invoiceOf("30.00");
      });
    }
    await vi.advanceTimersByTimeAsync(5_000);
    await flush(el);
    const ticket = el.shadowRoot!.querySelector("till-settlement-document-dialog");
    if (view !== "readable") {
      expect(ticket).toBeNull();
      expect(getFiledTicket).toHaveBeenCalledExactlyOnceWith("wo-9");
      if (view === "unreadable") {
        expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
        expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-9", OWED_PRINT);
        await closeBillPay(el);
      }
      await vi.advanceTimersByTimeAsync(5_000);
      if (view === "left Pay") {
        await expect
          .poll(() => vi.mocked(api.printReceipt).mock.calls)
          .toEqual([["wo-9", OWED_PRINT]]);
      }
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-9", OWED_PRINT);
      return;
    }
    expect(ticket).not.toBeNull();
    const screen = () => ticket!.shadowRoot!.querySelector("till-paid-screen");
    await expect.poll(() => screen()?.subtitle).toBe(`Bill 2 · ${money("90.00")} left`);
    expect(text(screen()!.querySelector("[data-items-paid-bill]"))).toContain(
      `Tarta, Vino · tip ${money("0.50")}`,
    );
    expect(api.getFiledTicket).toHaveBeenCalledExactlyOnceWith("wo-9");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(api.printReceipt).not.toHaveBeenCalled();

    screen()!.shadowRoot!.querySelector<HTMLElement>("[data-print-payment-slip]")!.click();
    await expect.poll(() => printPaymentSlip.mock.calls).toEqual([["wo-9", "pay-1"]]);

    emit(ticket!, "settlement-close");
    await expect.poll(() => api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-9", OWED_PRINT);
  });

  it.each([
    { linked: "wo-8", number: 2, prefix: "Bill 3 · " },
    { linked: "wo-9", number: null, prefix: "" },
  ])(
    "labels the waiting card with its own number when the balance points to $linked",
    async ({ linked, number, prefix }) => {
      const timeout = onWo9("timeout", "pending", { reserved: "30.00", outstanding: "0.00" });
      timeout.sourceBalance = balanceOf({ beingPaidOn: { billId: linked, billNumber: number } });
      let sent = false;
      const { el } = await mountApp({
        ...withReader(),
        getPartyBills: vi.fn(async () =>
          sent && number !== null
            ? [
                billOf(),
                billOf({ workingOrderId: "wo-8", billNumber: 2 }),
                billOf({ workingOrderId: "wo-9", billNumber: 3 }),
              ]
            : [billOf()],
        ),
        previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
        payForItems: vi.fn(async () => {
          sent = true;
          return timeout;
        }),
      });
      await confirmOnReader(el);
      await flush(el, 6);
      expect(text(inDialog(el, "[data-check-pending]")!.closest("li")!.querySelector("p"))).toBe(
        `${prefix}${t("bill_pay.amount")} ${money("30.00")}`,
      );
    },
  );

  it("emails the Items receipt when Check again confirms the new bill", async () => {
    const pending = onWo9("timeout", "pending", { reserved: "30.00", outstanding: "0.00" });
    const paid = paidOnWo9({ method: "card", entry: "reader", tendered: null, change: null });
    const { el } = await mountApp({
      ...withReader("sumup_cloud"),
      smallScreen: true,
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("card_terminal", SECOND_READER, [SECOND_READER])],
      }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      requestEmailDelivery: vi.fn().mockResolvedValue({}),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn().mockResolvedValue(pending),
      checkBillReaderPayment: vi.fn().mockResolvedValue(paid.payment),
      getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("30.00")),
    });
    await chooseItems(el, [4, 5]);
    await reviewItems(el);
    await enterReceiptEmail(el);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => inDialog(el, "[data-check-pending]")).not.toBeNull();
    expect(api.requestEmailDelivery).not.toHaveBeenCalled();
    await press(el, "[data-check-pending]");
    await expect
      .poll(() => vi.mocked(api.requestEmailDelivery).mock.calls)
      .toEqual([["wo-9", "ana@example.org", expect.any(String)]]);
    expect(api.payForItems).toHaveBeenCalledOnce();
  });

  it("a card still pending on a handheld is read on its own bill until it is taken", async () => {
    const timeout = onWo9("timeout", "pending", { reserved: "30.00", outstanding: "0.00" });
    timeout.sourceBalance = balanceOf({ beingPaidOn: { billId: "wo-9", billNumber: 2 } });
    const pendingOn9 = { ...timeout.payment.balance, payments: [timeout.payment.payment] };
    const getBillBalance = vi.fn(async (billId: string) =>
      billId === "wo-9" ? pendingOn9 : balanceOf(),
    );
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        tipsEnabled: false,
        formFactor: "pos",
        capabilities: ["print-receipt", "integrated-card-payment", "take-cash"],
        cardProvider: "sumup_cloud",
        activeReaders: [{ id: "r2", name: "Lector 2", provider: "sumup_cloud" }],
        defaultReaderId: "r2",
      }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(SECOND_READER)),
      getBillBalance,
      checkBillReaderPayment: vi
        .fn()
        .mockResolvedValue({ ...timeout.payment, balance: pendingOn9 }),
      getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("30.00")),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview({ change: null })),
      payForItems: vi.fn().mockResolvedValue(timeout),
      smallScreen: true,
    });
    const order = await openTable(el);
    emit(order, "bill-pay", {
      way: "items",
      lines: bill120.map((dish) => ({
        lineNo: dish.lineNo,
        lineId: dish.id,
        name: dish.name,
        quantity: "1",
        total: dish.unitPriceGross,
        unitTotal: null,
      })),
    });
    await flush(el);
    await pressPayDish(el, 4);
    await pressPayDish(el, 5);
    await choosePayMethod(el, "card");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(inDialog(el, "[data-check-pending]")).not.toBeNull());
    await flush(el);
    expect(dialog(el)!.balance?.workingOrderId).toBe("wo-4");
    expect(text(inDialog(el, "[data-check-pending]")!.closest("li")!.querySelector("p"))).toContain(
      `Bill 2 · ${t("bill_pay.amount")} ${money("30.00")}`,
    );
    await press(el, "[data-check-pending]");
    expect(api.checkBillReaderPayment).toHaveBeenCalledWith("wo-9", "sub-1", expect.anything());
    expect(api.payForItems).toHaveBeenCalledOnce();
    expect(inDialog(el, "[data-check-pending]")).not.toBeNull();
    getBillBalance.mockClear();

    await vi.advanceTimersByTimeAsync(5_000);
    await flush(el);
    expect(getBillBalance).toHaveBeenCalledWith("wo-9", expect.anything());
    expect(inDialog(el, "[data-check-pending]")).not.toBeNull();

    getBillBalance.mockImplementation(async (billId: string) =>
      billId === "wo-9"
        ? {
            ...pendingOn9,
            status: "settled",
            reserved: "0.00",
            received: "30.00",
            payments: [{ ...pendingOn9.payments[0]!, state: "received" }],
          }
        : balanceOf(),
    );
    expect(api.printReceipt).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
    expect(tableOrder(el).orderId).toBe("wo-4");
    expect(getBillBalance).toHaveBeenCalledWith("wo-4");
  });

  describe("at the Counter", () => {
    const onWo1 = { workingOrderId: "wo-1" };
    const counterEdit = { billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null };
    const counter = (el: TillApp) =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-counter-screen"]>(
        "till-counter-screen",
      )!;

    const heldWo1 = {
      zoneId: null,
      items: [],
      id: "wo-1",
      orderNumber: 5,
      label: "Ana",
      counts: { ordered: 5, unsent: 0, held: 0, waiting: 0, ready: 0 },
      total: "120.00",
      outstanding: "120.00",
      hasPayments: false,
      partyId: null,
      billNumber: null,
      billName: null,
      openedAt: "2026-09-30T19:00:00.000Z",
      signals: [],
    };

    const heldMeal = (
      invoiced: boolean,
      quantity = "1.000",
      unitPrice = "120.00",
      revision = 3,
    ) => ({
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "wo-1" },
        note: null,
        revision: 0,
        ownerRevision: revision,
      },
      id: "wo-1",
      invoiced,
      orderNumber: 5,
      label: "Ana",
      revision,
      discounts: [],
      expectedEdit: null,
      lines: [
        {
          workingOrderLineId: "counter-dish",
          menuItemId: "offer-meal",
          quantity,
          product: {
            id: "meal",
            menuItemId: "offer-meal",
            menuId: "cat-default",
            name: "Meal",
            pricingUnit: "each",
            unitPrice,
            category: null,
            allergens: null,
          },
        },
      ],
    });

    /** Signed in at the counter with the held order `wo-1` retrieved. As the server does for an
     * order with no party, its held read carries no edit state; the bill read gives it as each
     * read in `edits` does (the last one repeating). */
    async function retrieved(
      overrides: Record<string, unknown>,
      edits: (typeof counterEdit | null)[] = [counterEdit],
      permissions: string[] = [],
      fromFloor = false,
      invoiced = false,
    ): Promise<TillApp> {
      let reads = 0;
      const { el } = await mountApp({
        listWorkingOrders: vi.fn().mockResolvedValue([heldWo1]),
        getFindBill: vi.fn(async () => ({
          ...heldWo1,
          workingOrderId: "wo-1",
          edit: ((edit) => (edit === null ? null : { ...edit, editorId: null, editorName: null }))(
            edits[Math.min(reads++, edits.length - 1)]!,
          ),
        })),
        retrieveWorkingOrder: vi.fn(async () => heldMeal(invoiced)),
        getBillBalance: vi.fn().mockResolvedValue(balanceOf({ workingOrderId: "wo-1" })),
        ...overrides,
      });
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions });
      await flush(el);
      if (fromFloor) {
        emit(shell(el), "screen-select", { screen: "floor" });
        await expect.poll(() => location.pathname).toBe("/app/tabs/floor");
        emit(shell(el), "screen-select", { screen: "counter" });
        await expect.poll(() => location.pathname).toBe("/app/tabs/counter/zone/z1");
      }
      emit(counter(el), "retrieve-order", { id: "wo-1" });
      await flush(el);
      return el;
    }

    it("keeps the new answer to Check again on a held Counter SumUp refund", async () => {
      const held = { ...heldWo1, total: "90.00", outstanding: "-5.00", hasPayments: true };
      const card = cardPaymentOf({ applied: "95.00" });
      const sentAt = "2020-01-01T10:00:00Z";
      const refund = {
        id: "r",
        paymentId: card.id,
        submissionId: "s",
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "",
        createdAt: sentAt,
        state: "pending",
        completedAt: null,
        provider: "sumup",
        sentAt,
        lastLookupAnswer: "none",
      } as const;
      const balance = balanceOf({
        workingOrderId: "wo-1",
        total: held.total,
        received: "95.00",
        outstanding: "-5.00",
        overpaid: "5.00",
        payments: [{ ...card, refunds: [refund] }],
      });
      const checkBillRefund = vi
        .fn()
        .mockResolvedValueOnce(balance)
        .mockResolvedValueOnce({
          ...balance,
          received: "90.00",
          outstanding: "0.00",
          overpaid: "0.00",
          payments: [{ ...card, refunds: [{ ...refund, state: "completed" }] }],
        });
      const el = await retrieved(
        {
          listWorkingOrders: vi.fn().mockResolvedValue([held]),
          getBillBalance: vi.fn().mockResolvedValue(balance),
          checkBillRefund,
        },
        [counterEdit],
        [],
        true,
        true,
      );
      const message = () => counter(el).shadowRoot!.querySelector("till-refund-waiting");
      await expect.poll(message).not.toBeNull();
      const check = () => message()!.shadowRoot!.querySelector<HTMLElement>("wt-button")!.click();
      check();
      await flush(el, 8);
      expect(message()?.shadowRoot!.textContent ?? "").toContain(
        "SumUp still does not show the refund.",
      );
      check();
      await expect.poll(message).toBeNull();
    });

    it("Back saves the edited €15.60 Counter order and reopening offers settlement of €18.60 paid", async () => {
      const payment = cardPaymentOf({ applied: "18.60" });
      let quantity = "3";
      const updateWorkingOrder = vi.fn(
        async (_id: string, request: { lines: { quantity: string }[] }) => {
          quantity = request.lines[0]!.quantity;
          return { revision: 4 };
        },
      );
      const edited = () => Number(quantity) === 2;
      const total = () => (edited() ? "15.60" : "23.40");
      const el = await retrieved(
        {
          updateWorkingOrder,
          listWorkingOrders: vi.fn(async () => [
            {
              ...heldWo1,
              total: total(),
              outstanding: edited() ? "-3.00" : "4.80",
              hasPayments: true,
            },
          ]),
          retrieveWorkingOrder: vi.fn(async () =>
            heldMeal(false, quantity, "7.80", edited() ? 4 : 3),
          ),
          getBillBalance: vi.fn(async () =>
            balanceOf({
              workingOrderId: "wo-1",
              total: total(),
              received: "18.60",
              outstanding: edited() ? "0.00" : "4.80",
              overpaid: edited() ? "3.00" : "0.00",
              payments: [payment],
            }),
          ),
        },
        [counterEdit],
        ["payment.take"],
      );
      const screen = counter(el);
      await expect.poll(() => screen.payRest).toBe("4.80");
      screen.store.setLineQuantity(0, "2");
      await expect.poll(() => location.pathname).toMatch(/\/pane\/basket$/);
      history.back();
      await expect.poll(() => screen.store.lineCount).toBe(0);
      expect(updateWorkingOrder).toHaveBeenCalledOnce();
      expect(Number(quantity)).toBe(2);
      emit(screen, "retrieve-order", { id: "wo-1" });
      await expect.poll(() => screen.payRest).toBe("-3.00");
      for (const action of ["give-back", "keep-as-tip"]) {
        await expect
          .poll(() => screen.shadowRoot!.querySelector(`[data-${action}]`))
          .not.toBeNull();
        expect(screen.shadowRoot!.querySelector(`[data-${action}]`)).toBeEnabled();
      }
      screen.backToCounter();
      await expect.poll(() => screen.store.lineCount).toBe(0);
      expect(updateWorkingOrder).toHaveBeenCalledOnce();
      expect(api.takeBillPayment).not.toHaveBeenCalled();
    });

    it("View payments opens before any refund on a retrieved Counter order", async () => {
      const el = await retrieved({
        listWorkingOrders: vi.fn().mockResolvedValue([{ ...heldWo1, hasPayments: true }]),
        getBillBalance: vi.fn().mockResolvedValue(
          balanceOf({
            workingOrderId: "wo-1",
            total: "23.40",
            received: "5.00",
            outstanding: "18.40",
            payments: [cardPaymentOf({ id: "first", applied: "5.00" })],
          }),
        ),
      });
      const button = counter(el).shadowRoot!.querySelector("[data-view-payments]");
      expect(button).not.toBeNull();
      await userEvent.click(button!);
      await expect.poll(() => inDialog(el, '[data-payment="first"]')).not.toBeNull();
      expect(location.pathname).toMatch(/\/payment\/payments$/);
    });

    it("Back from View payments keeps the retrieved Counter order", async () => {
      const el = await retrieved({
        listWorkingOrders: vi.fn().mockResolvedValue([{ ...heldWo1, hasPayments: true }]),
        ...completedBillRefund({ workingOrderId: "wo-1" }),
      });
      const orderPath = location.pathname;
      const payments = counter(el).shadowRoot!.querySelector("[data-view-payments]")!;
      await userEvent.click(payments);
      await expect.poll(() => location.pathname).toBe(`${orderPath}/payment/payments`);
      expect(dialog(el)?.quiet).toBe(false);
      expect(inDialog(el, "[data-amount-pay]")).toBeNull();

      const acknowledgment = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
      await press(el, '[data-payment-refund-ack="refund-1"]');
      await expect.poll(acknowledgment).not.toBeNull();
      expect(location.pathname).toBe(`${orderPath}/payment/refund-acknowledgment`);
      history.back();
      await expect.poll(acknowledgment).toBeNull();
      expect(location.pathname).toBe(`${orderPath}/payment/payments`);
      history.back();
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(orderPath);
      expect(counter(el).shadowRoot!.querySelector("[data-view-payments]")).not.toBeNull();
      expect(counter(el).store.id).toBe("wo-1");
      expect(api.takeBillPayment).not.toHaveBeenCalled();
    });

    it("Back from Refund returns to View payments on a retrieved Counter order", async () => {
      const { getBillBalance } = completedBillRefund({ workingOrderId: "wo-1" });
      const balance = await getBillBalance("wo-1");
      const el = await retrieved({
        listWorkingOrders: vi.fn().mockResolvedValue([{ ...heldWo1, hasPayments: true }]),
        getBillBalance: vi.fn().mockResolvedValue({
          ...balance,
          payments: [...balance.payments, paymentOf({ id: "pay-2" })],
        }),
      });
      const orderPath = location.pathname;
      await userEvent.click(counter(el).shadowRoot!.querySelector("[data-view-payments]")!);
      const action = '[data-payment-refund="pay-2"]';
      await expect.poll(() => inDialog(el, action)).not.toBeNull();
      await userEvent.click(inDialog(el, action)!);
      await expect.poll(() => billRefundWindow(el)).not.toBeNull();
      expect(location.pathname).toBe(`${orderPath}/payment/refund`);

      history.back();
      await expect.poll(() => billRefundWindow(el)).toBeNull();
      expect(location.pathname).toBe(`${orderPath}/payment/payments`);
      await expect.poll(() => dialog(el)?.shadowRoot?.activeElement).toBe(inDialog(el, action));
      expect(counter(el).store.id).toBe("wo-1");
    });

    it("at the Counter an overpaid order only reports a refusal when a payment is attempted", async () => {
      const el = await retrieved({
        listWorkingOrders: vi
          .fn()
          .mockResolvedValue([
            { ...heldWo1, total: "90.00", outstanding: "-5.00", hasPayments: true },
          ]),
        getBillBalance: vi.fn().mockResolvedValue(
          balanceOf({
            workingOrderId: "wo-1",
            total: "90.00",
            received: "95.00",
            outstanding: "-5.00",
            overpaid: "5.00",
          }),
        ),
      });

      expect(text(counter(el).shadowRoot!.querySelector("[data-overpaid]"))).toContain(
        money("5.00"),
      );
      expect(appRefusal(el)).toBeNull();

      emit(counter(el), "confirm-payment", { method: "cash", amount: "5.00" });
      await flush(el);
      expect(text(appRefusal(el))).toBe(codeMessage("bill.overpaid"));
    });

    async function pickFirst(el: TillApp): Promise<string> {
      emit(counter(el), "counter-bill-pay", {});
      await flush(el);
      await choosePayWay(el, "items");
      const first = dialog(el)!.lines[0]!;
      await pressPayDish(el, first.lineNo);
      return first.lineId;
    }

    async function chooseFirst(el: TillApp): Promise<string> {
      const lineId = await pickFirst(el);
      await reviewItems(el);
      await type(el, "tendered", "50");
      return lineId;
    }

    it("at the Counter the window stays, says the payment was taken, and reads the order again without a balance read", async () => {
      let paid = false;
      const table = balanceOf({ workingOrderId: "wo-1", total: "90.00", outstanding: "90.00" });
      const payForItems = vi.fn(async () => {
        paid = true;
        return { ...paidOnWo9({}, onWo1), sourceBalance: table };
      });
      const el = await retrieved({
        getTabLines: vi.fn(async () => ({
          lines: paid ? bill120.slice(1) : bill120,
          revision: paid ? 1 : 0,
        })),
        previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
        payForItems,
      });
      const lineId = await chooseFirst(el);
      const wholeReads = vi.mocked(api.previewBillPayment).mock.calls.length;
      const orderReads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
      const balanceReads = vi.mocked(api.getBillBalance).mock.calls.length;
      await press(el, "[data-pay-continue]");
      await flush(el);

      expect(api.previewItemPayment).toHaveBeenCalledWith(
        "wo-1",
        {
          picks: [{ lineId }],
          method: "cash",
          tendered: "50",
        },
        { signal: expect.any(AbortSignal) },
      );
      expect(payForItems).toHaveBeenCalledWith(
        "wo-1",
        {
          submissionId: expect.any(String),
          picks: [{ lineId }],
          expectedEdits: [counterEdit],
          method: "cash",
          tendered: "50",
          applied: "30.00",
          tip: "0.00",
          shownInvoice: null,
        },
        expect.anything(),
      );
      expect(api.previewBillPayment).toHaveBeenCalledTimes(wholeReads);
      expect(api.takeBillPayment).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      expect(dialog(el)).not.toBeNull();
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(
        t("bill_pay.taken_change").replace("{amount}", money("20.00")),
      );
      expect(dialog(el)!.balance).toEqual(table);
      expect(vi.mocked(api.getBillBalance).mock.calls.slice(balanceReads)).toEqual([]);
      expect(vi.mocked(api.retrieveWorkingOrder).mock.calls.length).toBeGreaterThan(orderReads);
      expect(dialog(el)!.lines.map((row) => row.lineId)).toEqual(
        bill120.slice(1).map((dish) => dish.id),
      );
    });

    it.each([
      [["print-receipt", "take-cash"], [["wo-9", OWED_PRINT]]],
      [["take-cash"], []],
    ] as const)(
      "at the Counter the new bill's receipt prints once its invoice is issued (capabilities %j)",
      async (capabilities, asked) => {
        const el = await retrieved({
          getTill: vi.fn().mockResolvedValue({ ...till, capabilities: [...capabilities] }),
          previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
          payForItems: vi.fn().mockResolvedValue(paidOnWo9({}, onWo1)),
        });
        await chooseFirst(el);
        expect(api.printReceipt).not.toHaveBeenCalled();
        await press(el, "[data-pay-continue]");
        await flush(el);
        expect(api.payForItems).toHaveBeenCalledOnce();

        expect(text(inDialog(el, "[data-pay-taken]"))).toBe(
          t("bill_pay.taken_change").replace("{amount}", money("20.00")),
        );
        expect(vi.mocked(api.printReceipt).mock.calls).toEqual(asked);
      },
    );

    /** `wo-1` holding €95.00 on dishes that now come to €90.00 once the chosen dish is paid on
     * `wo-9`, as after An amount and then Pay for items. */
    async function leftOverpaid(
      overrides: Record<string, unknown> = {},
      permissions: string[] = [],
      fromFloor = false,
      payment = paymentOf({ applied: "95.00", tendered: "95.00" }),
    ): Promise<TillApp> {
      let paid = false;
      const el = await retrieved(
        {
          listWorkingOrders: vi.fn(async () => [
            paid
              ? { ...heldWo1, total: "90.00", outstanding: "-5.00", hasPayments: true }
              : { ...heldWo1, outstanding: "25.00", hasPayments: true },
          ]),
          getBillBalance: vi.fn(async () =>
            balanceOf({
              workingOrderId: "wo-1",
              total: paid ? "90.00" : "120.00",
              received: "95.00",
              outstanding: paid ? "0.00" : "25.00",
              overpaid: paid ? "5.00" : "0.00",
              payments: [payment],
            }),
          ),
          previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
          payForItems: vi.fn(async () => {
            paid = true;
            return paidOnWo9({}, onWo1);
          }),
          ...overrides,
        },
        [counterEdit],
        permissions,
        fromFloor,
      );
      await chooseFirst(el);
      await takeBillPaymentFromDialog(el);
      await flush(el);
      await closeBillPay(el);
      return el;
    }

    it("at the Counter an order left paid over its total offers Give back and no Pay", async () => {
      const el = await leftOverpaid({}, [], false, cardPaymentOf({ applied: "95.00" }));

      const notice = counter(el).shadowRoot!.querySelector("[data-overpaid]");
      expect(text(notice?.querySelector("[data-last]"))).toBe(
        `${t("bill_pay.overpaid")} ${money("5.00").replace(/\s+/g, " ")}`,
      );
      expect(notice!.querySelector("[data-keep-as-tip]")).toBeNull();
      const pay = counter(el).shadowRoot!.querySelector("till-tender-pay")!;
      expect(pay.shadowRoot!.querySelector("[data-counter-pay]")).toBeNull();

      notice!.querySelector<HTMLElement>("[data-give-back]")!.click();
      await flush(el, 6);

      expect(dialog(el)).toBeNull();
      const giving =
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-bill-refund-dialog"]>(
          "till-bill-refund-dialog",
        );
      expect(giving?.suggested).toBe("5.00");
    });

    it("at the Counter Keep as tip keeps the excess, prints the order's receipt and starts a new sale", async () => {
      const keepOverpaidAsTip = vi.fn().mockResolvedValue(
        balanceOf({
          workingOrderId: "wo-1",
          status: "settled",
          total: "90.00",
          received: "90.00",
          outstanding: "0.00",
          tips: "5.00",
        }),
      );
      const el = await leftOverpaid(
        { keepOverpaidAsTip },
        ["payment.take"],
        false,
        cardPaymentOf({ applied: "95.00" }),
      );
      vi.mocked(api.printReceipt).mockClear();

      counter(el)
        .shadowRoot!.querySelector<HTMLElement>("[data-overpaid] [data-keep-as-tip]")!
        .click();
      await flush(el, 6);

      expect(keepOverpaidAsTip).toHaveBeenCalledExactlyOnceWith(
        "wo-1",
        expect.stringMatching(/^[0-9a-f-]{36}$/),
        { overpaid: "5.00" },
        expect.anything(),
      );
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-1", OWED_PRINT);
      expect(counter(el).store.id).not.toBe("wo-1");
      expect(counter(el).shadowRoot!.querySelector("[data-overpaid]")).toBeNull();
    });

    it.each([
      ["parked", "listWorkingOrders", {}],
      ["waiting", "listCounterWaiting", { status: "placed", movableDishes: [] }],
    ])(
      "names a %s Counter order whose receipt did not print by its own name",
      async (_, list, as) => {
        const el = await leftOverpaid(
          {
            keepOverpaidAsTip: async () => balanceOf({ workingOrderId: "wo-1", status: "settled" }),
            listWorkingOrders: async () => [],
            [list]: async () => [{ ...heldWo1, ...as, label: "Ana" }],
          },
          ["payment.take"],
        );
        vi.mocked(api.printReceipt).mockRejectedValue({ code: "storage.disk_full", status: 507 });
        emit(counter(el), "counter-keep-as-tip", { overpaid: "5.00" });
        await expect.poll(() => text(appRefusal(el))).toBe("Ana: Receipt could not print.");
      },
    );

    it("at the Counter Keep as tip refused because the excess changed says so in its own words", async () => {
      const el = await leftOverpaid(
        {
          keepOverpaidAsTip: vi
            .fn()
            .mockRejectedValue({ code: "bill.overpaid_changed", status: 409 }),
        },
        ["payment.take"],
        false,
        cardPaymentOf({ applied: "95.00" }),
      );

      counter(el)
        .shadowRoot!.querySelector<HTMLElement>("[data-overpaid] [data-keep-as-tip]")!
        .click();
      await flush(el, 6);

      expect(text(appRefusal(el))).toBe(codeMessage("bill.overpaid_changed"));
    });

    it("at the Counter the overpaid amount shown and sent is the bill balance's, read once", async () => {
      const keepOverpaidAsTip = vi.fn().mockResolvedValue(balanceOf({ workingOrderId: "wo-1" }));
      let paid = false;
      const getBillBalance = vi.fn(async () =>
        balanceOf({
          workingOrderId: "wo-1",
          total: paid ? "88.00" : "120.00",
          received: "95.00",
          outstanding: paid ? "0.00" : "25.00",
          overpaid: paid ? "7.00" : "0.00",
          payments: [cardPaymentOf({ applied: "95.00" })],
        }),
      );
      const el = await leftOverpaid(
        {
          listWorkingOrders: vi.fn(async () => [
            paid
              ? { ...heldWo1, total: "90.00", outstanding: "-5.00", hasPayments: true }
              : { ...heldWo1, outstanding: "25.00", hasPayments: true },
          ]),
          getBillBalance,
          keepOverpaidAsTip,
          payForItems: vi.fn(async () => {
            paid = true;
            return paidOnWo9({}, onWo1);
          }),
        },
        ["payment.take"],
      );
      await flush(el, 6);
      const reads = getBillBalance.mock.calls.length;

      const notice = counter(el).shadowRoot!.querySelector("[data-overpaid]");
      expect(text(notice?.querySelector("[data-last]"))).toBe(
        `${t("bill_pay.overpaid")} ${money("7.00").replace(/\s+/g, " ")}`,
      );
      counter(el).requestUpdate();
      el.requestUpdate();
      await flush(el, 4);
      expect(getBillBalance.mock.calls.length).toBe(reads);

      notice!.querySelector<HTMLElement>("[data-keep-as-tip]")!.click();
      await flush(el, 6);

      expect(keepOverpaidAsTip.mock.calls[0]![2]).toEqual({ overpaid: "7.00" });
    });

    it("at the Counter Retry recovers an overpaid order after its balance read times out", async () => {
      let paid = false;
      let answerBalance = false;
      // Only the Counter's own read of the overpaid order is left unanswered; the Pay window's
      // reads, which send no signal, answer.
      const getBillBalance = vi.fn(
        (_billId: string, options?: { signal?: AbortSignal }) =>
          new Promise<BillBalance>((resolve, reject) => {
            if (paid && !answerBalance && options?.signal !== undefined) {
              options.signal.addEventListener("abort", () =>
                reject(new DOMException("aborted", "AbortError")),
              );
              return;
            }
            resolve(
              balanceOf({
                workingOrderId: "wo-1",
                total: paid ? "90.00" : "120.00",
                received: "95.00",
                outstanding: paid ? "0.00" : "25.00",
                overpaid: paid ? "5.00" : "0.00",
                payments: [paymentOf({ applied: "95.00", tendered: "95.00" })],
              }),
            );
          }),
      );
      // Faked before the read starts, so its time limit runs on the fake clock; flush's own
      // zero-length waits still pass as real time does.
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const el = await leftOverpaid({
        listWorkingOrders: vi.fn(async () => [
          paid
            ? { ...heldWo1, total: "90.00", outstanding: "-5.00", hasPayments: true }
            : { ...heldWo1, outstanding: "25.00", hasPayments: true },
        ]),
        getBillBalance,
        payForItems: vi.fn(async () => {
          paid = true;
          return paidOnWo9({}, onWo1);
        }),
      });
      const payButton = () =>
        counter(el)
          .shadowRoot!.querySelector("till-tender-pay")!
          .shadowRoot!.querySelector("[data-counter-pay]");
      await flush(el, 4);
      expect(counter(el).shadowRoot!.querySelector("[data-overpaid]")).toBeNull();
      expect(payButton()).toBeNull();

      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1_000);
      await flush(el, 4);
      expect(payButton()).toBeNull();

      await vi.advanceTimersByTimeAsync(1_000);
      await flush(el, 4);

      expect(payButton()).toBeNull();
      const retry = counter(el).shadowRoot!.querySelector<HTMLElement>(
        ".bill-order-totals [data-first-read-retry]",
      );
      expect(retry).not.toBeNull();
      answerBalance = true;
      retry!.click();
      await flush(el, 4);

      expect(counter(el).shadowRoot!.querySelector("[data-overpaid]")).not.toBeNull();
      expect(
        counter(el).shadowRoot!.querySelector(".bill-order-totals [data-first-read-retry]"),
      ).toBeNull();
      expect(payButton()).toBeNull();
    });

    it("at the Counter giving back the whole excess starts a new sale", async () => {
      const settledByGiveBack = {
        refund: {
          id: "r-1",
          paymentId: "pay-1",
          submissionId: "rs-1",
          appliedAmount: "5.00",
          tipAmount: "0.00",
          reason: cancelReason.name,
          state: "completed" as const,
          createdAt: "2026-09-30T20:10:00.000Z",
          completedAt: "2026-09-30T20:10:00.000Z",
        },
        balance: balanceOf({
          workingOrderId: "wo-1",
          status: "settled",
          total: "90.00",
          received: "90.00",
          outstanding: "0.00",
        }),
      };
      const el = await leftOverpaid(
        {
          listAdjustmentReasons: vi.fn().mockResolvedValue([cancelReason]),
          refundBillPayment: vi.fn(async () => {
            vi.mocked(api.retrieveWorkingOrder).mockRejectedValue({
              code: "working_order.not_found",
              status: 404,
            });
            vi.mocked(api.listWorkingOrders).mockResolvedValue([]);
            return settledByGiveBack;
          }),
        },
        [],
        true,
      );
      const orderPath = location.pathname;
      vi.mocked(api.printReceipt).mockClear();
      counter(el)
        .shadowRoot!.querySelector<HTMLElement>("[data-overpaid] [data-give-back]")!
        .click();
      await flush(el, 6);
      const refund =
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-bill-refund-dialog"]>(
          "till-bill-refund-dialog",
        )!;
      expect(dialog(el)).toBeNull();
      expect(location.pathname).toBe(`${orderPath}/payment/refund`);
      refund.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
      await flush(el, 8);

      expect(api.refundBillPayment).toHaveBeenCalledOnce();
      expect(api.refundBillPayment).toHaveBeenCalledWith(
        "wo-1",
        "pay-1",
        expect.objectContaining({ appliedAmount: "5.00", tipAmount: "0.00", overpaid: true }),
        expect.anything(),
      );
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-1", OWED_PRINT);
      expect(counter(el).store.id).not.toBe("wo-1");
      expect(counter(el).shadowRoot!.querySelector("[data-overpaid]")).toBeNull();
      expect(appRefusal(el)).toBeNull();
      expect(location.pathname).toBe(orderPath);
      history.back();
      await expect.poll(() => location.pathname).toBe("/app/tabs/floor");
      expect(counter(el)?.store.id).not.toBe("wo-1");
      expect(dialog(el)).toBeNull();
    });

    it("Back from Give back keeps the same Counter order and skips its stale step", async () => {
      const el = await leftOverpaid({}, [], true);
      const orderPath = location.pathname;
      await userEvent.click(counter(el).shadowRoot!.querySelector("[data-give-back]")!);
      await expect.poll(() => billRefundWindow(el)).not.toBeNull();
      expect(text(billRefundWindow(el)!.shadowRoot!.querySelector('[slot="heading"]'))).toBe(
        `Refund ${money("5.00")} overpaid on Ana's order`,
      );
      const refundPath = `${orderPath}/payment/refund`;
      expect(location.pathname).toBe(refundPath);

      history.back();
      await expect.poll(() => billRefundWindow(el)).toBeNull();
      expect(location.pathname).toBe(orderPath);
      const traversed = new Promise((resolve) =>
        window.addEventListener("popstate", resolve, { once: true }),
      );
      history.forward();
      await traversed;
      await expect.poll(() => location.pathname).toBe(orderPath);
      expect(counter(el).store.id).toBe("wo-1");
      expect(billRefundWindow(el)).toBeNull();
      expect(dialog(el)).toBeNull();
      history.back();
      await expect.poll(() => location.pathname).toBe("/app/tabs/floor");
    });

    it("Back from the Counter refund keeps the order until the day-close excess is refunded", async () => {
      const held = { ...heldWo1, total: "90.00", outstanding: "-5.00", hasPayments: true };
      const balance = balanceOf({
        workingOrderId: held.id,
        status: "placed",
        dayClosed: true,
        saleId: "day-close-sale",
        total: held.total,
        received: "95.00",
        outstanding: held.outstanding,
        overpaid: "5.00",
        payments: [
          paymentOf({ applied: "45.00", tendered: "45.00" }),
          paymentOf({
            id: "pay-2",
            applied: "50.00",
            tendered: null,
            method: "card",
            entry: "reader",
          }),
        ],
      });
      const el = await retrieved(
        {
          listWorkingOrders: vi.fn().mockResolvedValue([held]),
          getBillBalance: vi.fn().mockResolvedValue(balance),
          refundBillPayment: vi.fn(async () => {
            vi.mocked(api.listWorkingOrders).mockResolvedValue([]);
            return settledGiveBack(balance, "pay-2");
          }),
        },
        [counterEdit],
        [],
        true,
        true,
      );
      const orderPath = location.pathname;
      const giveBack = counter(el).shadowRoot!.querySelector("[data-give-back]")!;
      const card = () =>
        billRefundWindow(el)?.shadowRoot!.querySelector('[data-refund-payment-choice="pay-2"]') ??
        null;
      await userEvent.click(giveBack);
      await expect.poll(card).not.toBeNull();
      expect(location.pathname).toBe(`${orderPath}/payment/refund`);
      history.back();
      await expect.poll(() => billRefundWindow(el)).toBeNull();
      expect(location.pathname).toBe(orderPath);
      expect(counter(el).store.id).toBe("wo-1");

      await userEvent.click(giveBack);
      await expect.poll(card).not.toBeNull();
      await userEvent.click(card()!);
      await expect.poll(() => billRefundWindow(el)?.payment.id).toBe("pay-2");
      giveBackExcess(el);
      await expect.poll(() => counter(el).store.id).not.toBe("wo-1");
      await expect.poll(() => billRefundWindow(el)).toBeNull();
      expect(api.refundBillPayment).toHaveBeenCalledWith(
        "wo-1",
        "pay-2",
        expect.objectContaining({ appliedAmount: "5.00" }),
        expect.anything(),
      );
      history.back();
      await expect.poll(() => location.pathname).toBe("/app/tabs/floor");
      expect(dialog(el)).toBeNull();
    });

    it("Back waits while the Counter refund records and can close after a refusal", async () => {
      const sent = deferred<Awaited<ReturnType<TillApi["refundBillPayment"]>>>();
      const refusal = { code: "bill.refund_exceeds_payment", applied: "4.00", status: 409 };
      const el = await leftOverpaid({ refundBillPayment: vi.fn(() => sent.promise) });
      onTestFinished(() => sent.reject(refusal));
      const orderPath = location.pathname;
      await userEvent.click(counter(el).shadowRoot!.querySelector("[data-give-back]")!);
      const refund = () => billRefundWindow(el);
      await expect.poll(refund).not.toBeNull();
      const refundPath = `${orderPath}/payment/refund`;
      expect(location.pathname).toBe(refundPath);
      pastEarlyPress();
      await userEvent.click(refund()!.shadowRoot!.querySelector("[data-refund-continue]")!);
      await expect.poll(() => refund()?.busy).toBe(true);
      const traversed = new Promise((resolve) =>
        window.addEventListener("popstate", resolve, { once: true }),
      );
      history.back();
      await traversed;
      await expect.poll(() => location.pathname).toBe(refundPath);
      expect(refund()?.busy).toBe(true);
      sent.reject(refusal);
      await expect
        .poll(() => refund()?.refusal)
        .toMatchObject({
          code: refusal.code,
          applied: refusal.applied,
        });
      history.back();
      await expect.poll(refund).toBeNull();
      expect(location.pathname).toBe(orderPath);
      expect(counter(el).store.id).toBe("wo-1");
      expect(dialog(el)).toBeNull();
      expect(api.refundBillPayment).toHaveBeenCalledOnce();
    });

    it("at the Counter Print payment slip names the bill that received the payment", async () => {
      const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
      const el = await retrieved({
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])],
        }),
        previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
        payForItems: vi.fn().mockResolvedValue(paidOnWo9({ id: "new-payment" }, onWo1)),
        printPaymentSlip,
      });
      await chooseFirst(el);
      await takeBillPaymentFromDialog(el);
      await flush(el);

      await press(el, "[data-print-payment-slip]");

      expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-9", "new-payment");
    });

    it("at the Counter a card charged for a different amount still warns", async () => {
      const answer = paidOnWo9({}, onWo1);
      answer.payment.balance.captureWarning = { requestedAmount: "30.00", reportedAmount: "25.00" };
      const el = await retrieved({
        previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
        payForItems: vi.fn().mockResolvedValue(answer),
      });
      await chooseFirst(el);
      await takeBillPaymentFromDialog(el);
      await flush(el);

      expect(dialog(el)).not.toBeNull();
      const warning = inDialog(el, "wt-dialog")!.shadowRoot!.querySelector(
        ".footer .form-message [data-capture-warning]",
      );
      expect(text(warning)).toContain(money("30.00"));
      expect(text(warning)).toContain(money("25.00"));
    });

    it("at the Counter Items takes the edit read at cash Continue, after the opening quote", async () => {
      const fresh = { ...counterEdit, editorVersion: 3 };
      const el = await retrieved(
        {
          previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
          payForItems: vi.fn().mockResolvedValue(paidOnWo9({}, onWo1)),
        },
        [counterEdit, counterEdit, fresh],
      );
      await chooseFirst(el);
      expect(api.getFindBill).toHaveBeenCalledTimes(2);
      expect(api.getFindBill).toHaveBeenNthCalledWith(1, "wo-1", {
        signal: expect.any(AbortSignal),
      });
      await press(el, "[data-pay-continue]");

      expect(api.getFindBill).toHaveBeenCalledTimes(3);
      expect(api.previewItemPayment).toHaveBeenCalledTimes(3);
      await flush(el);
      expect(api.payForItems).toHaveBeenCalledOnce();
      expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
        expectedEdits: [fresh],
      });
    });

    it("at the Counter a bill read naming a party pays no items", async () => {
      const el = await retrieved({
        previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
        getFindBill: vi.fn(async () => ({
          ...heldWo1,
          workingOrderId: "wo-1",
          partyId: "v1",
          edit: { ...counterEdit, editorId: null, editorName: null },
        })),
      });
      await pickFirst(el);
      await expect.poll(() => formError(el)).toBe(codeMessage("draft.out_of_date"));
      expect(inDialog(el, "[data-items-continue]")?.disabled).toBe(true);
      expect(api.previewItemPayment).not.toHaveBeenCalled();
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    });

    it("at the Counter with no edit state the order is read again before items are paid", async () => {
      const el = await retrieved(
        { previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()) },
        [counterEdit, counterEdit, null, counterEdit],
      );
      await chooseFirst(el);
      const orderReads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
      const wholeReads = vi.mocked(api.previewBillPayment).mock.calls.length;
      await press(el, "[data-pay-continue]");
      await flush(el);

      const [, , unedited, next = Infinity] = vi.mocked(api.getFindBill).mock.invocationCallOrder;
      expect(
        vi
          .mocked(api.previewItemPayment)
          .mock.invocationCallOrder.filter((order) => order > unedited! && order < next),
      ).toEqual([]);
      expect(api.previewBillPayment).toHaveBeenCalledTimes(wholeReads);
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
      expect(vi.mocked(api.retrieveWorkingOrder).mock.calls.length).toBeGreaterThan(orderReads);

      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      const before = vi.mocked(api.previewItemPayment).mock.calls.length;
      expect(api.payForItems).not.toHaveBeenCalled();
      await press(el, "[data-pay-continue]");
      await flush(el);
      expect(api.previewItemPayment).toHaveBeenCalledTimes(before + 1);
      expect(api.payForItems).toHaveBeenCalledOnce();
      expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
        expectedEdits: [counterEdit],
      });
    });

    it("at the Counter an unanswered bill read at Continue lets Continue be pressed again once it reaches its time limit", async () => {
      let reads = 0;
      // The cash confirmation read answers only its abort; with no signal it never answers.
      const getFindBill = vi.fn(
        (_billId: string, options?: { signal?: AbortSignal }) =>
          new Promise((resolve, reject) => {
            if (reads++ === 2) {
              options?.signal?.addEventListener("abort", () =>
                reject(new DOMException("aborted", "AbortError")),
              );
              return;
            }
            resolve({
              ...heldWo1,
              workingOrderId: "wo-1",
              edit: { ...counterEdit, editorId: null, editorName: null },
            });
          }),
      );
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const el = await retrieved({
        getFindBill,
        previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      });
      await chooseFirst(el);
      await press(el, "[data-pay-continue]");

      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1_000);
      await flush(el, 4);
      expect(dialog(el)!.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(1_000);
      await flush(el, 4);
      expect(dialog(el)!.busy).toBe(false);
      expect(formError(el)).toBe(codeMessage("server.internal"));
      const [, , unanswered, next = Infinity] = getFindBill.mock.invocationCallOrder;
      expect(
        vi
          .mocked(api.previewItemPayment)
          .mock.invocationCallOrder.filter((order) => order > unanswered! && order < next),
      ).toEqual([]);
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();

      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      const finds = getFindBill.mock.calls.length;
      const previews = vi.mocked(api.previewItemPayment).mock.calls.length;
      expect(api.payForItems).not.toHaveBeenCalled();
      await press(el, "[data-pay-continue]");
      await flush(el);
      expect(getFindBill).toHaveBeenCalledTimes(finds + 1);
      expect(api.previewItemPayment).toHaveBeenCalledTimes(previews + 1);
      expect(api.payForItems).toHaveBeenCalledOnce();
    });

    it("at the Counter an unanswered items preview lets Continue be pressed again once it reaches its time limit", async () => {
      let previews = 0;
      // The cash confirmation preview answers only its abort; with no signal it never answers.
      const previewItemPayment = vi.fn(
        (_billId: string, _ask: unknown, options?: { signal?: AbortSignal }) =>
          new Promise<ItemPaymentPreview>((resolve, reject) => {
            if (previews++ === 2) {
              options?.signal?.addEventListener("abort", () =>
                reject(new DOMException("aborted", "AbortError")),
              );
              return;
            }
            resolve(itemsPreview());
          }),
      );
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const el = await retrieved({ previewItemPayment });
      await chooseFirst(el);
      await press(el, "[data-pay-continue]");

      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1_000);
      await flush(el, 4);
      expect(dialog(el)!.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(1_000);
      await flush(el, 4);
      expect(dialog(el)!.busy).toBe(false);
      expect(formError(el)).toBe(codeMessage("server.internal"));
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();

      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      const asked = previewItemPayment.mock.calls.length;
      expect(api.payForItems).not.toHaveBeenCalled();
      await press(el, "[data-pay-continue]");
      await flush(el);
      expect(previewItemPayment).toHaveBeenCalledTimes(asked + 1);
      expect(api.payForItems).toHaveBeenCalledOnce();
    });

    it("at the Counter a bill read answered after its Pay window closed asks for no preview", async () => {
      let answer: (bill: unknown) => void = () => undefined;
      const el = await retrieved({
        getFindBill: vi.fn(() => new Promise((resolve) => (answer = resolve))),
        previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      });
      await pickFirst(el);
      await expect.poll(() => vi.mocked(api.getFindBill).mock.calls.length).toBe(1);
      await closeBillPay(el);

      answer({
        ...heldWo1,
        workingOrderId: "wo-1",
        edit: { ...counterEdit, editorId: null, editorName: null },
      });
      await flush(el, 4);

      expect(api.previewItemPayment).not.toHaveBeenCalled();
    });

    it("at the Counter Check again after a lost answer does not read the bill again, and pays with the edit state read at Continue", async () => {
      let lost = true;
      const payForItems = vi.fn(async () => {
        if (lost) throw new TypeError("Failed to fetch");
        return paidOnWo9({}, onWo1);
      });
      const el = await retrieved(
        { previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()), payForItems },
        [counterEdit, counterEdit, counterEdit, { ...counterEdit, editorVersion: 3 }],
      );
      await chooseFirst(el);
      await press(el, "[data-pay-continue]");
      await expect
        .poll(() => formError(el) ?? "", { timeout: 10_000 })
        .toBe(t("bill_pay.unconfirmed"));
      expect(api.getFindBill).toHaveBeenCalledTimes(3);
      expect(api.previewItemPayment).toHaveBeenCalledTimes(3);
      expect(text(inDialog(el, "[data-pay-confirm]"))).toContain("Check again");
      const lostSends = payForItems.mock.calls.length;

      lost = false;
      await press(el, "[data-pay-confirm]");
      await expect.poll(() => payForItems.mock.calls.length).toBe(lostSends + 1);
      await flush(el);
      expect(api.getFindBill).toHaveBeenCalledTimes(3);
      expect(api.previewItemPayment).toHaveBeenCalledTimes(3);
      const sends = payForItems.mock.calls as unknown as [string, ItemPaymentRequest][];
      const [first] = sends;
      expect(first![1].expectedEdits).toEqual([counterEdit]);
      expect(first![1].submissionId).toEqual(expect.any(String));
      expect(sends).toStrictEqual(sends.map(() => first));
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(
        t("bill_pay.taken_change").replace("{amount}", money("20.00")),
      );
    });

    it("at the Counter items refused as out of date are paid, at the next Continue, with the edit state a new bill read gives", async () => {
      const fresh = { ...counterEdit, editorVersion: 3 };
      const el = await retrieved(
        {
          previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
          payForItems: vi
            .fn()
            .mockRejectedValueOnce({ code: "draft.out_of_date", status: 409 })
            .mockResolvedValue(paidOnWo9({}, onWo1)),
        },
        [counterEdit, counterEdit, counterEdit, fresh],
      );
      await chooseFirst(el);
      await takeBillPaymentFromDialog(el);
      await flush(el);
      expect(formError(el)).toBe(codeMessage("draft.out_of_date"));
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
      expect(api.getFindBill).toHaveBeenCalledTimes(4);

      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      const finds = vi.mocked(api.getFindBill).mock.calls.length;
      const previews = vi.mocked(api.previewItemPayment).mock.calls.length;
      await press(el, "[data-pay-continue]");
      expect(api.getFindBill).toHaveBeenCalledTimes(finds + 1);
      expect(api.previewItemPayment).toHaveBeenCalledTimes(previews + 1);
      await flush(el);

      expect(
        vi.mocked(api.payForItems).mock.calls.map(([, request]) => request.expectedEdits),
      ).toEqual([[counterEdit], [fresh]]);
    });

    describe("a retrieved order already part-paid", () => {
      const toPay = (amount: string) =>
        [
          t("table.bill_to_pay").replace("{amount}", money(amount)),
          t("bill.pay_with_bill_payments"),
        ].join(". ");
      const banner = (el: TillApp) => text(appRefusal(el));
      /** Opening the order draws no notice; pressing Pay on it is refused with what is left. */
      async function refusePay(el: TillApp) {
        expect(banner(el)).toBe("");
        emit(counter(el), "confirm-payment", { method: "cash", amount: "1.00" });
        await flush(el);
      }

      /** `wo-1` coming to €120.00 with €50.00 paid, until a payment leaves `left` to pay. */
      async function partPaid(overrides: Record<string, unknown>, left: () => string | null) {
        const outstanding = () => left() ?? "70.00";
        return retrieved({
          listWorkingOrders: vi.fn(async () => [
            { ...heldWo1, outstanding: outstanding(), hasPayments: true },
          ]),
          getBillBalance: vi.fn(async () =>
            balanceOf({ workingOrderId: "wo-1", received: "50.00", outstanding: outstanding() }),
          ),
          ...overrides,
        });
      }

      it("at the Counter the banner says what is left to pay once dishes are paid for", async () => {
        let left: string | null = null;
        const el = await partPaid(
          {
            previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
            payForItems: vi.fn(async () => {
              left = "40.00";
              return paidOnWo9(
                {},
                { ...onWo1, total: "90.00", received: "50.00", outstanding: "40.00" },
              );
            }),
          },
          () => left,
        );
        await refusePay(el);
        expect(banner(el)).toBe(toPay("70.00"));

        await chooseFirst(el);
        await takeBillPaymentFromDialog(el);
        await flush(el);
        emit(dialog(el)!, "bill-pay-close");
        await flush(el);

        expect(banner(el)).toBe(toPay("40.00"));
      });

      it("at the Counter the banner says what is left to pay once an amount is paid", async () => {
        let left: string | null = null;
        const el = await partPaid(
          {
            previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
            takeBillPayment: vi.fn(async () => {
              left = "40.00";
              return takenOf(
                { kind: "contribution", applied: "30.00", tendered: "30.00" },
                { workingOrderId: "wo-1", received: "80.00", outstanding: "40.00" },
              );
            }),
          },
          () => left,
        );
        await refusePay(el);
        expect(banner(el)).toBe(toPay("70.00"));

        emit(counter(el), "counter-bill-pay", {});
        await flush(el);
        await choosePayWay(el, "contribution");
        await type(el, "amount", "30");
        await takeCash(el, { tendered: "30" });
        await flush(el);
        emit(dialog(el)!, "bill-pay-close");
        await flush(el);

        expect(api.takeBillPayment).toHaveBeenCalledOnce();
        expect(banner(el)).toBe(toPay("40.00"));
      });

      it("at the Counter paying for items clears the remaining-payment banner when the order becomes overpaid", async () => {
        let left: string | null = null;
        const el = await partPaid(
          {
            previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
            payForItems: vi.fn(async () => {
              left = "-5.00";
              return paidOnWo9(
                {},
                {
                  ...onWo1,
                  total: "45.00",
                  received: "50.00",
                  outstanding: "-5.00",
                  overpaid: "5.00",
                },
              );
            }),
          },
          () => left,
        );
        await refusePay(el);
        expect(banner(el)).toBe(toPay("70.00"));

        await chooseFirst(el);
        await takeBillPaymentFromDialog(el);
        await flush(el);
        emit(dialog(el)!, "bill-pay-close");
        await flush(el);

        expect(banner(el)).toBe("");
      });

      it("at the Counter a payment leaves another message over the order as it was", async () => {
        let left: string | null = null;
        const el = await partPaid(
          {
            retrieveWorkingOrder: vi
              .fn()
              .mockResolvedValue({ ...heldMeal(false), diningChoice: "open" }),
            switchDining: vi.fn().mockRejectedValue({ code: "device.forbidden_action" }),
            previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
            takeBillPayment: vi.fn(async () => {
              left = "40.00";
              return takenOf(
                { kind: "contribution", applied: "30.00", tendered: "30.00" },
                { workingOrderId: "wo-1", received: "80.00", outstanding: "40.00" },
              );
            }),
          },
          () => left,
        );
        await chooseCounterDining(el);
        await flush(el);
        const refused = banner(el);
        expect(refused).toBe(codeMessage("device.forbidden_action"));

        emit(counter(el), "counter-bill-pay", {});
        await flush(el);
        await choosePayWay(el, "contribution");
        await type(el, "amount", "30");
        await takeCash(el, { tendered: "30" });
        await flush(el);
        emit(dialog(el)!, "bill-pay-close");
        await flush(el);

        expect(api.takeBillPayment).toHaveBeenCalledOnce();
        expect(banner(el)).toBe(refused);
      });

      it("at the Counter a balance answered for another bill is never shown as the order's to pay", async () => {
        const el = await partPaid(
          {
            previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
            takeBillPayment: vi
              .fn()
              .mockResolvedValue(
                takenOf(
                  { kind: "contribution", applied: "30.00", tendered: "30.00" },
                  { workingOrderId: "wo-2", received: "110.00", outstanding: "10.00" },
                ),
              ),
          },
          () => null,
        );
        await refusePay(el);
        expect(banner(el)).toBe(toPay("70.00"));

        emit(counter(el), "counter-bill-pay", {});
        await flush(el);
        await choosePayWay(el, "contribution");
        await type(el, "amount", "30");
        await takeCash(el, { tendered: "30" });
        await flush(el);
        emit(dialog(el)!, "bill-pay-close");
        await flush(el);

        expect(api.takeBillPayment).toHaveBeenCalledOnce();
        expect(banner(el)).toBe(toPay("70.00"));
      });
    });
  });
});

describe("till-app: a bill paid more than it comes to", () => {
  const overpaidRow = billOf({
    total: "10.00",
    outstanding: "0.00",
    overpaid: "5.00",
    hasPayments: true,
  });
  const overpaidBalance = balanceOf({
    total: "10.00",
    received: "15.00",
    outstanding: "-5.00",
    overpaid: "5.00",
    payments: [paymentOf({ method: "card", applied: "15.00", tendered: null, change: null })],
  });
  /** {@link overpaidBalance} paid by card, which Keep as tip can put a tip on. */
  const tippableBalance = { ...overpaidBalance, payments: [cardPaymentOf({ applied: "15.00" })] };
  const banner = (el: TillApp) => appRefusal(el);

  async function printedGiveBack(payments: BillPaymentView[], settle = false) {
    let balance: BillBalance = {
      ...overpaidBalance,
      status: "placed",
      ...(settle ? { dayClosed: true, saleId: "day-close-sale" } : {}),
      payments,
    };
    const row = { ...overpaidRow, invoiceNumber: printedWo4.invoiceNumber };
    const { el } = await mountApp({
      getPartyBills: vi.fn(async () => [
        { ...row, status: balance.status, overpaid: balance.overpaid },
      ]),
      getBillBalance: vi.fn(async () => balance),
      refundBillPayment: vi.fn(async (_id: string, paymentId: string) => {
        const result = settledGiveBack(balance, paymentId);
        balance = result.balance;
        return result;
      }),
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("15.00")),
      getRefundableTenders: vi.fn().mockResolvedValue([]),
      readGiveBack: vi.fn().mockResolvedValue(null),
    });
    const order = await openTable(el);
    const giveBack = order.shadowRoot!.querySelector("[data-give-back]")!;
    return { el, orderPath: location.pathname, giveBack };
  }

  it("Refund lets staff select a payment on an issued day-close bill and returns to the bill", async () => {
    const { el, orderPath, giveBack } = await printedGiveBack(
      [
        paymentOf({ applied: "7.00", tendered: "7.00" }),
        paymentOf({
          id: "pay-2",
          applied: "8.00",
          method: "card",
          entry: "reader",
          tendered: null,
        }),
      ],
      true,
    );
    const payment = (id: string) =>
      billRefundWindow(el)?.shadowRoot!.querySelector(`[data-refund-payment-choice="${id}"]`);
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());

    await userEvent.click(giveBack);
    await expect.poll(() => Boolean(payment("pay-2"))).toBe(true);
    expect(location.pathname).toBe(`${orderPath}/payment/refund`);
    expect(push).toHaveBeenCalledOnce();
    history.back();
    await expect.poll(() => billRefundWindow(el)).toBeNull();
    expect(location.pathname).toBe(orderPath);

    await userEvent.click(giveBack);
    await expect.poll(() => Boolean(payment("pay-2"))).toBe(true);
    await userEvent.click(payment("pay-2")!);
    await expect.poll(() => billRefundWindow(el)?.payment.id).toBe("pay-2");
    expect(billRefundWindow(el)?.suggested).toBe("5.00");
    giveBackExcess(el);
    await expect.poll(() => billRefundWindow(el)).toBeNull();
    await expect.poll(() => location.pathname).toBe(orderPath);
    expect(api.refundBillPayment).toHaveBeenCalledWith(
      "wo-4",
      "pay-2",
      expect.objectContaining({ appliedAmount: "5.00" }),
      expect.anything(),
    );
    expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
    expect(dialog(el)).toBeNull();
    history.back();
    await expect.poll(() => location.pathname).toBe("/app/tabs/floor");
  });

  it("Cancel in a day-close refund returns to the bill", async () => {
    const { el, orderPath, giveBack } = await printedGiveBack(overpaidBalance.payments, true);
    await userEvent.click(giveBack);
    await expect.poll(() => billRefundWindow(el)?.suggested).toBe("5.00");
    expect(location.pathname).toBe(`${orderPath}/payment/refund`);
    await userEvent.click(billRefundWindow(el)!.shadowRoot!.querySelector("[data-refund-close]")!);
    await expect.poll(() => billRefundWindow(el)).toBeNull();
    expect(location.pathname).toBe(orderPath);
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el).orderId).toBe("wo-4");
    await revisitClosedPayment(orderPath);
    expect(billRefundWindow(el)).toBeNull();
  });

  it.each(["last bill", "unread orders", "another bill due", "free dish left"])(
    "Keep as tip leaves the table seated: %s",
    async (scenario) => {
      let kept = false;
      const finishTable = vi.fn().mockResolvedValue(undefined);
      const bread = sentDish("bread", {
        workingOrderId: "wo-4",
        netAmount: "0.00",
        servedQuantity: "1.000",
      });
      const groups = scenario === "free dish left" ? [sentGroup("g", [bread])] : [];
      const { el } = await mountApp({
        readCurrentOrders:
          scenario === "unread orders"
            ? vi.fn().mockRejectedValue(new Error("offline"))
            : vi.fn().mockResolvedValue(sentCurrent([], groups)),
        finishTable,
        getPartyBills: vi.fn(async () => [
          kept
            ? billOf({ total: "10.00", outstanding: "0.00", status: "settled", hasPayments: true })
            : overpaidRow,
          ...(scenario === "another bill due"
            ? [
                billOf({
                  workingOrderId: "wo-check",
                  billNumber: 2,
                  total: "3.00",
                  outstanding: "3.00",
                }),
              ]
            : []),
        ]),
        getBillBalance: vi.fn().mockResolvedValue(tippableBalance),
        keepOverpaidAsTip: vi.fn(async () => {
          kept = true;
          return balanceOf({
            status: "settled",
            total: "10.00",
            received: "10.00",
            outstanding: "0.00",
            tips: "5.00",
          });
        }),
      });
      const order = await openTable(el, ["payment.take"]);
      await flush(el);
      order.shadowRoot!.querySelector<HTMLElement>("[data-keep-as-tip]")!.click();
      await flush(el, 8);
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
      expect(order.shadowRoot!.querySelector("[data-overpaid]")).toBeNull();
      expect(finishTable).not.toHaveBeenCalled();
    },
  );

  it("Keep as tip sends a fresh submission id and shows the bill paid", async () => {
    let kept = false;
    const getPartyBills = vi.fn(async () => [
      kept
        ? billOf({ total: "10.00", outstanding: "0.00", status: "settled", hasPayments: true })
        : overpaidRow,
      billOf({ workingOrderId: "wo-check", billNumber: 2, total: "3.00", outstanding: "3.00" }),
    ]);
    const keepOverpaidAsTip = vi.fn(async () => {
      kept = true;
      return balanceOf({
        status: "settled",
        total: "10.00",
        received: "10.00",
        outstanding: "0.00",
        tips: "5.00",
      });
    });
    const { el } = await mountApp({
      getPartyBills,
      getBillBalance: vi.fn().mockResolvedValue(tippableBalance),
      keepOverpaidAsTip,
    });
    const order = await openTable(el, ["payment.take"]);
    await flush(el);
    expect(order.shadowRoot!.querySelector("[data-overpaid]")).not.toBeNull();
    const reads = getPartyBills.mock.calls.length;

    order.shadowRoot!.querySelector<HTMLElement>("[data-keep-as-tip]")!.click();
    await flush(el, 6);

    expect(keepOverpaidAsTip).toHaveBeenCalledOnce();
    const [billId, submissionId, ask] = keepOverpaidAsTip.mock.calls[0]! as unknown as [
      string,
      string,
      KeepAsTipAsk,
    ];
    expect(billId).toBe("wo-4");
    expect(submissionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(ask).toEqual({ overpaid: "5.00" });
    expect(getPartyBills.mock.calls.length).toBeGreaterThan(reads);
    const row = order.shadowRoot!.querySelector('[data-switch-bill="wo-4"]')!;
    expect(billChoiceText(row, "value")).toBe(t("table.bill_paid"));
    expect(
      row.querySelector("wt-menu-row")!.shadowRoot!.querySelector('[part="check"]'),
    ).not.toBeNull();
    expect(order.shadowRoot!.querySelector("[data-overpaid]")).toBeNull();
    expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
  });

  it("each Keep as tip sends its own submission id", async () => {
    const keepOverpaidAsTip = vi.fn().mockRejectedValue({ code: "bill.not_overpaid", status: 409 });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([overpaidRow]),
      getBillBalance: vi.fn().mockResolvedValue(tippableBalance),
      keepOverpaidAsTip,
    });
    const order = await openTable(el, ["payment.take"]);
    await flush(el);

    order.shadowRoot!.querySelector<HTMLElement>("[data-keep-as-tip]")!.click();
    await flush(el, 6);
    order.shadowRoot!.querySelector<HTMLElement>("[data-keep-as-tip]")!.click();
    await flush(el, 6);

    const ids = keepOverpaidAsTip.mock.calls.map((call) => call[1]);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it("a refused Keep as tip says why and reads the bill again", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([overpaidRow]);
    const { el } = await mountApp({
      getPartyBills,
      getBillBalance: vi.fn().mockResolvedValue(tippableBalance),
      keepOverpaidAsTip: vi.fn().mockRejectedValue({ code: "bill.not_overpaid", status: 409 }),
    });
    const order = await openTable(el, ["payment.take"]);
    await flush(el);
    const reads = getPartyBills.mock.calls.length;

    order.shadowRoot!.querySelector<HTMLElement>("[data-keep-as-tip]")!.click();
    await flush(el, 6);

    expect(text(banner(el))).toContain(codeMessage("bill.not_overpaid"));
    expect(getPartyBills.mock.calls.length).toBeGreaterThan(reads);
    expect(order.overpaidBusy).toBe(false);
    expect(api.printReceipt).not.toHaveBeenCalled();
  });

  it("Keep as tip refused because the excess changed says so and shows the new amount to confirm", async () => {
    let balance = tippableBalance;
    const keepOverpaidAsTip = vi.fn<TillApi["keepOverpaidAsTip"]>(async () => {
      balance = balanceOf({
        total: "3.00",
        received: "18.00",
        outstanding: "-15.00",
        overpaid: "15.00",
        payments: [cardPaymentOf({ applied: "18.00" })],
      });
      throw { code: "bill.overpaid_changed", status: 409 };
    });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([overpaidRow]),
      getBillBalance: vi.fn(async () => balance),
      keepOverpaidAsTip,
    });
    const order = await openTable(el, ["payment.take"]);
    await flush(el);
    const keep = () => order.shadowRoot!.querySelector<HTMLElement>("[data-keep-as-tip]")!;
    expect(text(keep())).toContain(money("5.00"));

    keep().click();
    await flush(el, 6);

    expect(keepOverpaidAsTip.mock.calls[0]![2]).toEqual({ overpaid: "5.00" });
    expect(text(banner(el))).toContain(codeMessage("bill.overpaid_changed"));
    expect(text(keep())).toContain(money("15.00"));
  });

  it("Back, Cancel and Escape from Give back return to the same table bill", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([overpaidRow]),
      getBillBalance: vi.fn().mockResolvedValue(overpaidBalance),
    });
    const order = await openTable(el);
    const orderPath = location.pathname;
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    const giveBack = order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!;
    const refund = () => billRefundWindow(el);
    const closeMethods = [
      () => history.back(),
      () => userEvent.click(refund()!.shadowRoot!.querySelector("[data-refund-close]")!),
      () => userEvent.keyboard("{Escape}"),
    ];
    for (const close of closeMethods) {
      push.mockClear();
      await userEvent.click(giveBack);
      await expect.poll(refund).not.toBeNull();
      expect(refund()!.suggested).toBe("5.00");
      expect(dialog(el)).toBeNull();
      expect(location.pathname).toBe(`${orderPath}/payment/refund`);
      expect(push).toHaveBeenCalledOnce();
      await close();
      await expect.poll(refund).toBeNull();
      expect(location.pathname).toBe(orderPath);
      expect(tableOrder(el).orderId).toBe("wo-4");
      await expect.poll(() => order.shadowRoot!.activeElement).toBe(giveBack);
    }

    await userEvent.click(giveBack);
    await expect.poll(() => location.pathname).toBe(`${orderPath}/payment/refund`);
    history.go(-2);
    await expect.poll(refund).toBeNull();
    expect(location.pathname).toBe("/app/tabs/floor");
  });

  it("Back from Give back asks before discarding an edited refund", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([overpaidRow]),
      getBillBalance: vi.fn().mockResolvedValue(overpaidBalance),
      refundBillPayment: vi.fn(),
    });
    const order = await openTable(el);
    const orderPath = location.pathname;
    const refund = () => billRefundWindow(el);
    await userEvent.click(order.shadowRoot!.querySelector("[data-give-back]")!);
    await expect.poll(refund).not.toBeNull();
    const field = refund()!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
      'wt-price-input[name="amount"]',
    )!;
    await field.updateComplete;
    const input = field.shadowRoot!.querySelector("input")!;
    await userEvent.fill(page.elementLocator(input), "2.50");
    expect(input.value).toBe("2.50");

    const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    history.back();
    await expect.poll(() => question()?.open).toBe(true);
    await userEvent.click(question().shadowRoot!.querySelector("[data-choice=keep]")!);
    await expect.poll(() => question()?.open ?? false).toBe(false);
    expect(location.pathname).toBe(`${orderPath}/payment/refund`);
    expect(refund()).not.toBeNull();
    expect(input.value).toBe("2.50");

    history.back();
    await expect.poll(() => question()?.open).toBe(true);
    await userEvent.click(question().shadowRoot!.querySelector("[data-choice=discard]")!);
    await expect.poll(refund).toBeNull();
    expect(location.pathname).toBe(orderPath);
    expect(tableOrder(el).orderId).toBe("wo-4");
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("View payments opens before any refund on an overpaid table", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([overpaidRow]),
      getBillBalance: vi.fn().mockResolvedValue(tippableBalance),
    });
    const order = await openTable(el);
    await flush(el);
    const button = order.shadowRoot!.querySelector("[data-view-payments]");
    expect(button).not.toBeNull();
    await userEvent.click(button!);
    await expect.poll(() => inDialog(el, "[data-payment]")).not.toBeNull();
    expect(location.pathname).toMatch(/\/payment\/payments$/);
    expect(billRefundWindow(el)).toBeNull();
  });

  it("Back from a refund acknowledgment returns to View payments without opening Pay", async () => {
    const refund = completedBillRefund(overpaidBalance);
    const balance = await refund.getBillBalance("wo-4");
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([overpaidRow]),
      getBillBalance: vi.fn().mockResolvedValue({
        ...balance,
        payments: [
          { ...balance.payments[0]!, applied: "9.00", tendered: "9.00", left: "8.00" },
          paymentOf({ id: "pay-2", applied: "7.00", tendered: "7.00" }),
        ],
      }),
      getTenderRefundAcknowledgment: refund.getTenderRefundAcknowledgment,
    });
    const order = await openTable(el);
    await flush(el);
    const orderPath = location.pathname;
    const listPath = `${orderPath}/payment/payments`;
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      push.mockRestore();
      replace.mockRestore();
    });
    const payments = order.shadowRoot!.querySelector<HTMLElement>("[data-view-payments]");
    expect(payments).not.toBeNull();
    await userEvent.click(payments!);
    const refundAction = '[data-payment-refund="pay-2"]';
    await expect.poll(() => inDialog(el, refundAction)).not.toBeNull();
    expect(inDialog(el, "[data-pay-payments] > h3")).toBeNull();
    expect(inDialog(el, "[data-pay-continue]")).toBeNull();
    expect(location.pathname).toBe(listPath);
    expect(push).toHaveBeenCalledOnce();

    const link = '[data-payment-refund-ack="refund-1"]';
    const acknowledgment = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    const closeMethods = [
      () => history.back(),
      () => userEvent.keyboard("{Escape}"),
      () =>
        userEvent.click(acknowledgment()!.shadowRoot!.querySelector("[data-back-to-find-bill]")!),
    ];
    for (const close of closeMethods) {
      push.mockClear();
      await userEvent.click(inDialog(el, link)!);
      await expect.poll(acknowledgment).not.toBeNull();
      expect(refund.getTenderRefundAcknowledgment).toHaveBeenLastCalledWith("refund-1");
      expect(location.pathname).toBe(`${orderPath}/payment/refund-acknowledgment`);
      expect(push).toHaveBeenCalledOnce();
      await close();
      await expect.poll(acknowledgment).toBeNull();
      expect(location.pathname).toBe(listPath);
      await expect.poll(() => dialog(el)?.shadowRoot?.activeElement).toBe(inDialog(el, link));
      expect(inDialog(el, refundAction)).not.toBeNull();
    }

    replace.mockClear();
    history.forward();
    await expect.poll(() => replace.mock.calls.length).toBe(1);
    expect(location.pathname).toBe(listPath);
    expect(acknowledgment()).toBeNull();

    await userEvent.click(inDialog(el, "wt-form-actions wt-button")!);
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).toBe(orderPath);
    expect(tableOrder(el).orderId).toBe("wo-4");
  });

  async function refundFromPayments(overrides: Record<string, unknown> = {}) {
    const { getBillBalance } = completedBillRefund({ received: "55.00", outstanding: "65.00" });
    const balance = await getBillBalance("wo-4");
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ hasPayments: true })]),
      getBillBalance: vi.fn().mockResolvedValue({
        ...balance,
        payments: [...balance.payments, paymentOf({ id: "pay-2", applied: "5.00" })],
      }),
      ...overrides,
    });
    const order = await openTable(el);
    const orderPath = location.pathname;
    await userEvent.click(order.shadowRoot!.querySelector("[data-view-payments]")!);
    const action = '[data-payment-refund="pay-2"]';
    await expect.poll(() => inDialog(el, action)).not.toBeNull();
    return { el, orderPath, action, listPath: `${orderPath}/payment/payments` };
  }

  it("Back, Cancel and Escape from Refund focus the payment in View payments", async () => {
    const { el, orderPath, action, listPath } = await refundFromPayments();
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      push.mockRestore();
      replace.mockRestore();
    });
    const refund = () => billRefundWindow(el);
    const closeMethods = [
      () => history.back(),
      () => userEvent.click(refund()!.shadowRoot!.querySelector("[data-refund-close]")!),
      () => userEvent.keyboard("{Escape}"),
    ];
    for (const close of closeMethods) {
      push.mockClear();
      await userEvent.click(inDialog(el, action)!);
      await expect.poll(refund).not.toBeNull();
      expect(location.pathname).toBe(`${orderPath}/payment/refund`);
      expect(push).toHaveBeenCalledOnce();
      await close();
      await expect.poll(refund).toBeNull();
      expect(location.pathname).toBe(listPath);
      await expect.poll(() => dialog(el)?.shadowRoot?.activeElement).toBe(inDialog(el, action));
    }

    replace.mockClear();
    history.forward();
    await expect.poll(() => replace.mock.calls.length).toBe(1);
    expect(location.pathname).toBe(listPath);
    expect(refund()).toBeNull();
  });

  it("Back, Cancel and Escape from Refund return to the same Pay form", async () => {
    const { el } = await mountApp({
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          received: "5.00",
          outstanding: "115.00",
          payments: [paymentOf({ applied: "5.00" })],
        }),
      ),
    });
    await openTable(el);
    const billPath = location.pathname;
    await openDialog(el, "rest");
    const pay = dialog(el);
    const payPath = location.pathname;
    expect(payPath).toMatch(/\/payment\/pay$/);
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      push.mockRestore();
      replace.mockRestore();
    });

    const action = '[data-payment-refund="pay-1"]';
    const refund = () => billRefundWindow(el);
    for (const close of [
      () => history.back(),
      () => userEvent.click(refund()!.shadowRoot!.querySelector("[data-refund-close]")!),
      () => userEvent.keyboard("{Escape}"),
    ]) {
      push.mockClear();
      await press(el, action);
      await expect.poll(refund).not.toBeNull();
      expect(location.pathname).toBe(`${billPath}/payment/refund`);
      expect(push).toHaveBeenCalledOnce();
      await close();
      await expect.poll(refund).toBeNull();
      expect(location.pathname).toBe(payPath);
      expect(dialog(el)).toBe(pay);
      await expect.poll(() => pay?.shadowRoot?.activeElement).toBe(inDialog(el, action));
    }

    replace.mockClear();
    history.forward();
    await expect.poll(() => replace.mock.calls.length).toBe(1);
    expect(location.pathname).toBe(payPath);
    expect(refund()).toBeNull();
    history.back();
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).toBe(billPath);
  });

  it("Back with an edited Refund amount can keep editing or discard and return to View payments", async () => {
    const refundBillPayment = vi.fn();
    const { el, orderPath, action, listPath } = await refundFromPayments({ refundBillPayment });
    await userEvent.click(inDialog(el, action)!);
    const refund = () => billRefundWindow(el);
    await expect.poll(refund).not.toBeNull();
    const field = refund()!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
      'wt-price-input[name="amount"]',
    )!;
    await field.updateComplete;
    const input = field.shadowRoot!.querySelector("input")!;
    await userEvent.fill(page.elementLocator(input), "2.50");
    expect(input.value).toBe("2.50");

    const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    history.back();
    await expect.poll(() => question()?.open).toBe(true);
    expect(location.pathname).toBe(`${orderPath}/payment/refund`);
    await userEvent.click(question().shadowRoot!.querySelector("[data-choice=keep]")!);
    await expect.poll(() => question()?.open ?? false).toBe(false);
    expect(location.pathname).toBe(`${orderPath}/payment/refund`);
    expect(refund()).not.toBeNull();
    expect(input.value).toBe("2.50");

    history.back();
    await expect.poll(() => question()?.open).toBe(true);
    await userEvent.click(question().shadowRoot!.querySelector("[data-choice=discard]")!);
    await expect.poll(refund).toBeNull();
    expect(location.pathname).toBe(listPath);
    expect(inDialog(el, action)).not.toBeNull();
    expect(refundBillPayment).not.toHaveBeenCalled();
  });

  it("leaves View payments while a missing payment answer still needs Check again", async () => {
    const payForItems = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      ...completedBillRefund({ received: "1.00", outstanding: "119.00" }),
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview()),
      payForItems,
    });
    const order = await openTable(el);
    const orderPath = location.pathname;
    await openDialog(el, "items");
    await pressPayDish(el, 4);
    await pressPayDish(el, 5);
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => formError(el), { timeout: 10_000 }).toBe(t("bill_pay.unconfirmed"));
    const sends = payForItems.mock.calls.length;
    await closeBillPay(el);

    await userEvent.click(order.shadowRoot!.querySelector("[data-view-payments]")!);
    const link = '[data-payment-refund-ack="refund-1"]';
    await expect.poll(() => inDialog(el, link)).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/payments`);
    await userEvent.click(inDialog(el, link)!);
    const acknowledgment = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    await expect.poll(acknowledgment).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/refund-acknowledgment`);
    await userEvent.keyboard("{Escape}");
    await expect.poll(acknowledgment).toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/payments`);
    history.back();
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).toBe(orderPath);

    await openDialog(el, "rest");
    expect(text(inDialog(el, "[data-pay-confirm]"))).toContain("Check again");
    expect(payForItems).toHaveBeenCalledTimes(sends);
  });

  it("returns from a payment's own receipt to the bill beneath View payments", async () => {
    const balance = await completedBillRefund().getBillBalance("wo-4");
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ hasPayments: true })]),
      getBillBalance: vi.fn().mockResolvedValue({
        ...balance,
        payments: [
          ...balance.payments,
          paymentOf({ id: "pay-2", hasTicket: true, saleId: "advance-sale" }),
        ],
      }),
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("50.00")),
      getRefundableTenders: vi.fn().mockResolvedValue([]),
      readGiveBack: vi.fn().mockResolvedValue(null),
    });
    const order = await openTable(el);
    const orderPath = location.pathname;
    await userEvent.click(order.shadowRoot!.querySelector("[data-view-payments]")!);
    const action = '[data-payment-refund="pay-2"]';
    await expect.poll(() => inDialog(el, action)).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/payments`);

    await userEvent.click(inDialog(el, action)!);
    const ticket = () => el.shadowRoot!.querySelector("till-ticket-view");
    await expect.poll(ticket).not.toBeNull();
    expect(api.getTransactionReceipt).toHaveBeenCalledWith("advance-sale", expect.anything());
    expect(location.pathname).not.toContain("/payment/");
    await userEvent.click(
      panelBackButton(
        ticket()!.shadowRoot!.querySelector<HTMLElement>("[data-back-to-find-bill]")!,
      ),
    );
    await expect.poll(ticket).toBeNull();
    expect(location.pathname).toBe(orderPath);
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el).orderId).toBe("wo-4");
  });

  it.each(["View payments", "Pay"])("%s holds Refund on Back", async (parent) => {
    const balance = await completedBillRefund(
      parent === "Pay" ? { received: "5.00", outstanding: "115.00" } : overpaidBalance,
    ).getBillBalance("wo-4");
    const payment = paymentOf({ id: "pay-2", applied: "5.00", tendered: "5.00" });
    let updatedBalance = { ...balance, payments: [...balance.payments, payment] };
    const sent = deferred<Awaited<ReturnType<TillApi["refundBillPayment"]>>>();
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          parent === "Pay" ? billOf({ hasPayments: true, outstanding: "115.00" }) : overpaidRow,
        ]),
      getBillBalance: vi.fn(async () => updatedBalance),
      refundBillPayment: vi.fn(() => sent.promise),
    });
    const order = await openTable(el);
    const refundPath = `${location.pathname}/payment/refund`;
    if (parent === "Pay") await openDialog(el, "rest");
    else await userEvent.click(order.shadowRoot!.querySelector("[data-view-payments]")!);
    const action = '[data-payment-refund="pay-2"]';
    await expect.poll(() => inDialog(el, action)).not.toBeNull();
    const parentPath = location.pathname;
    await userEvent.click(inDialog(el, action)!);
    const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    await expect.poll(refund).not.toBeNull();
    emit(refund()!, "bill-refund-continue", {
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Charged twice",
    });
    await expect.poll(() => refund()?.busy).toBe(true);
    await expect.poll(() => vi.mocked(api.refundBillPayment).mock.calls.length).toBe(1);
    const refusal = { code: "bill.refund_exceeds_payment" };
    onTestFinished(() => sent.reject(refusal));

    const traversed = new Promise((resolve) =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    history.back();
    await traversed;
    await expect.poll(() => location.pathname).toBe(refundPath);
    expect(refund()?.busy).toBe(true);
    const recorded = {
      ...balance.payments[0]!.refunds[0]!,
      id: "other-refund",
      paymentId: payment.id,
      appliedAmount: "5.00",
    };
    updatedBalance = {
      ...updatedBalance,
      payments: [...balance.payments, { ...payment, left: "0.00", refunds: [recorded] }],
    };
    sent.reject(refusal);
    await expect.poll(() => refund()?.refusal?.code).toBe(refusal.code);
    await expect.poll(() => inDialog(el, action)).toBeNull();
    history.back();
    await expect.poll(refund).toBeNull();
    expect(location.pathname).toBe(parentPath);
    const close =
      parent === "Pay"
        ? inDialog(el, "wt-top-bar")?.shadowRoot?.querySelector("wt-button")
        : inDialog(el, "wt-form-actions wt-button");
    await expect.poll(() => close?.matches(":focus-within")).toBe(true);
    expect(api.refundBillPayment).toHaveBeenCalledOnce();
  });

  it("a completed Refund updates View payments and one Back returns to the bill", async () => {
    const before = await completedBillRefund().getBillBalance("wo-4");
    const recorded = {
      ...before.payments[0]!.refunds[0]!,
      id: "refund-2",
      submissionId: "refund-submission-2",
      paymentId: "pay-2",
      appliedAmount: "5.00",
    };
    const { el, orderPath, action, listPath } = await refundFromPayments({
      refundBillPayment: vi.fn().mockResolvedValue({
        refund: recorded,
        balance: balanceOf({
          received: "50.00",
          outstanding: "70.00",
          payments: [
            ...before.payments,
            paymentOf({ id: "pay-2", applied: "5.00", left: "0.00", refunds: [recorded] }),
          ],
        }),
      }),
    });
    await userEvent.click(inDialog(el, action)!);
    const form = () => billRefundWindow(el);
    await expect.poll(form).not.toBeNull();
    expect(location.pathname).toBe(`${orderPath}/payment/refund`);
    emit(form()!, "bill-refund-continue", {
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Charged twice",
    });
    await expect.poll(form).toBeNull();
    await expect.poll(() => inDialog(el, '[data-payment-refund-ack="refund-2"]')).not.toBeNull();
    expect(location.pathname).toBe(listPath);
    history.back();
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).toBe(orderPath);
    history.back();
    await expect.poll(() => location.pathname).toBe("/app/tabs/floor");
    expect(api.refundBillPayment).toHaveBeenCalledOnce();
  });
});

describe("till-app: giving back money just taken on this bill", () => {
  const keyed = paymentOf({
    method: "card",
    entry: "manual",
    applied: "15.00",
    tendered: null,
    change: null,
    refundNeeds: { toCard: "sale.refund", inCash: "sale.refund" },
  });
  const keyedOverpaid = (overpaid: string) =>
    balanceOf({
      total: overpaid === "0.00" ? "15.00" : "10.00",
      received: "15.00",
      outstanding: overpaid === "0.00" ? "0.00" : `-${overpaid}`,
      overpaid,
      payments: [keyed],
    });
  const givenBack = {
    refund: {
      id: "r-1",
      paymentId: "pay-1",
      submissionId: "rs-1",
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Charged twice",
      state: "completed",
      createdAt: "2026-09-30T20:10:00.000Z",
      completedAt: "2026-09-30T20:10:00.000Z",
    },
    balance: balanceOf({ total: "10.00", received: "10.00", outstanding: "0.00" }),
  };
  const refundDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-bill-refund-dialog"]>(
      "till-bill-refund-dialog",
    );
  const inRefund = (el: TillApp, selector: string) =>
    refundDialog(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
  const approval = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog[data-refund-approval]",
    );
  const refunds = () => vi.mocked(api.refundBillPayment).mock.calls.map(([, , request]) => request);

  /** wo-4 holding `keyed` with `overpaid` over its total: the Refund window opened on `keyed` by
   * Give back (by View payments when nothing is overpaid) and a reason chosen and continued, by
   * someone holding `permissions`. */
  async function giveBackKeyed(
    overrides: Record<string, unknown>,
    overpaid: string,
    permissions = ["payment.take", "sale.refund"],
  ) {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ total: "10.00", outstanding: "0.00", overpaid, hasPayments: true }),
        ]),
      getBillBalance: vi.fn().mockResolvedValue(keyedOverpaid(overpaid)),
      listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
      listAdjustmentReasons: vi.fn().mockResolvedValue([cancelReason]),
      ...overrides,
    });
    const order = await openTable(el, permissions);
    if (overpaid === "0.00") {
      order.shadowRoot!.querySelector<HTMLElement>("[data-view-payments]")!.click();
      await flush(el);
      await press(el, `[data-payment-refund="${keyed.id}"]`);
      const combo = inRefund(
        el,
        'wt-combobox[name="reason"]',
      ) as HTMLElementTagNameMap["wt-combobox"];
      await expect.poll(() => combo.options[0]?.value).toBeDefined();
      combo.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: combo.options[0]!.value },
          bubbles: true,
          composed: true,
        }),
      );
    } else {
      await flush(el);
      order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
      await flush(el, 6);
      expect(refundDialog(el)!.suggested).toBe(overpaid);
    }
    await flush(el);
    inRefund(el, `[data-way="${keyed.id}"]`)!.click();
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    return el;
  }

  async function pinPad(el: TillApp, digits: string): Promise<void> {
    const override = approval(el)!;
    await chooseApprover(override, "m-1");
    for (const digit of digits) {
      override
        .shadowRoot!.querySelector("till-numeric-pad")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!
        .click();
      await override.updateComplete;
    }
    override.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
    await flush(el);
  }

  it("a hand-keyed give-back by someone who holds Give cash refunds is recorded with no PIN", async () => {
    const el = await giveBackKeyed(
      { refundBillPayment: vi.fn().mockResolvedValue(givenBack) },
      "5.00",
    );
    expect(refunds()).toEqual([]);

    inRefund(el, "[data-refund-terminal-done]")!.click();
    await flush(el);

    expect(refunds()).toEqual([
      {
        submissionId: expect.any(String),
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Overpaid",
        overpaid: true,
        manualConfirmed: true,
      },
    ]);
    expect(approval(el)).toBeNull();
    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(refundDialog(el)).toBeNull();
    expect(api.printReceipt).not.toHaveBeenCalled();
  });

  it("a give-back that issues the bill prints its receipt", async () => {
    const el = await giveBackKeyed(
      {
        refundBillPayment: vi.fn().mockResolvedValue({
          ...givenBack,
          balance: { ...givenBack.balance, status: "settled" },
        }),
      },
      "5.00",
    );

    inRefund(el, "[data-refund-terminal-done]")!.click();
    await flush(el);

    expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
  });

  it("a hand-keyed give-back the server still wants approved asks a PIN", async () => {
    const refundBillPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        status: 403,
        permission: "sale.refund",
      })
      .mockResolvedValue(givenBack);
    const el = await giveBackKeyed({ refundBillPayment }, "5.00");

    inRefund(el, "[data-refund-terminal-done]")!.click();
    await flush(el);
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.refund", expect.anything());
    expect(approval(el)).not.toBeNull();
    await pinPad(el, "1234");

    const sent = refunds();
    expect(sent).toHaveLength(2);
    expect(sent[0]).not.toHaveProperty("override");
    expect(sent[1]).toMatchObject({
      manualConfirmed: true,
      override: { personId: "m-1", pin: "1234" },
    });
    expect(sent[1]!.submissionId).toBe(sent[0]!.submissionId);
    expect(refundDialog(el)).toBeNull();
  });

  it("a hand-keyed refund by someone without Give cash refunds asks the PIN first", async () => {
    const el = await giveBackKeyed(
      { refundBillPayment: vi.fn().mockResolvedValue(givenBack) },
      "0.00",
      ["payment.take"],
    );

    inRefund(el, "[data-refund-terminal-done]")!.click();
    await flush(el);

    expect(refunds()).toEqual([]);
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.refund", expect.anything());
    expect(approval(el)).not.toBeNull();
    history.back();
    await expect.poll(() => approval(el)).toBeNull();
    await expect
      .poll(() => refundDialog(el)?.shadowRoot?.activeElement)
      .toBe(inRefund(el, "[data-refund-terminal-done]"));
  });
});
