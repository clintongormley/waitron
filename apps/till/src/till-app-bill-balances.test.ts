import { sheetRefusal } from "./widgets/test-helpers.js";
import { appRefusal, appRefusals, appText } from "../test/order-refusal.js";
import { invoiceScreen } from "../test/invoice-screen.js";
import { deferred } from "../test/clock-app.js";
import { billChoiceText } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { billOptions, billRow, listPage } from "../test/find-bill-fixtures.js";
import {
  cashError,
  discardUnsavedLeave,
  heldTable,
  billOf,
  line,
  paella,
  chuleton,
  ensalada,
  bill120,
  balanceOf,
  paymentOf,
  takenOf,
  cash,
  invoiceOf,
  till,
  flush,
  emit,
  text,
  money,
  lock,
  shell,
  floor,
  tableOrder,
  dialog,
  closeBillPay,
  inDialog,
  choosePayWay,
  paymentStart,
  shownBalance,
  paidScreen,
  balanceShows,
  openTable,
  openDialog,
  skipGuestBill,
  showBillFooter,
  type,
  press,
  answerOwnReceipt,
  reviewItems,
  reviewAmount,
  equipmentItem,
  equipmentWith,
  diskFullNotice,
  pollDiskNotice,
  roleOf,
  BAR_PRINTER,
  pressPayDish,
  typeCash,
  OWED_PRINT,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  adjustmentStubs,
  cancelReason,
  cancellationStubs,
  cleanupWidgets,
  expectNoA11yViolations,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { SUBMIT_RETRY_PAUSE_MS } from "./state/draft-sync.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillBillRefundDialog } from "./widgets/bill-refund-dialog.js";
import type { CapabilityFlag } from "./layout.js";
import type { HeldOrderSummary } from "./api/orders-api.js";
import type { PartyBill } from "./api/floor-api.js";
import type {
  AllocationPreview,
  BillBalance,
  BillPaymentAsk,
  BillPaymentRequest,
  BillPaymentResult,
  BillPaymentView,
  TillSaleResult,
} from "./api/payments-api.js";
import type { TillProduct } from "./api/menu-api.js";
import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import { api, mountApp, sent, acme } from "../test/bill-payment-app-fixture.js";

/** The refusal the app reads out as an alert: the red line in an order's foot, or its box. */
const alertShown = (el: Element) =>
  appRefusals(el).find((refusal) => refusal.matches('[role="alert"]')) ?? null;

describe("till-app: a device that does not take cash", () => {
  it.each([
    [["print-receipt"], ["manual"]],
    [
      ["print-receipt", "take-cash"],
      ["cash", "manual"],
    ],
  ] as [CapabilityFlag[], string[]][])(
    "with the capabilities %j, offers the bill payment dialog %j",
    async (capabilities, methods) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, capabilities }),
      });
      await openTable(el);
      await openDialog(el, "contribution");

      await type(el, "amount", "40");
      await reviewAmount(el);
      const offered = ["card", "cash", "manual"].filter(
        (method) => inDialog(el, `[data-quiet-pay-${method}]`) !== null,
      );
      expect(offered).toEqual(methods);
      expect(text(inDialog(el, ".cash-at-till"))).toBe(
        methods.includes("cash") ? "" : t("tender.cash_at_till"),
      );
    },
  );
});

describe("till-app: a balance read that shows the held payment (A796 default 7)", () => {
  // The read that does not show the payment changes nothing: A773's "A773 an unanswered partial
  // payment remains the only request across operator changes" pins it.
  let shows: Partial<BillPaymentView> | null;
  let showsBill: Partial<BillBalance>;

  function shown(): BillBalance {
    if (shows === null) return balanceOf();
    return balanceOf({
      received: "40.00",
      outstanding: "80.00",
      ...showsBill,
      payments: [
        paymentOf({
          submissionId: sent()[0]!.submissionId,
          applied: "40.00",
          tendered: "50.00",
          change: "10.00",
          ...shows,
        }),
      ],
    });
  }

  async function mountUnanswered(): Promise<{ el: TillApp; original: BillPaymentRequest }> {
    shows = null;
    showsBill = {};
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      takeBillPayment,
      getBillBalance: vi.fn(async () => shown()),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    return { el, original: structuredClone(sent()[0]!) };
  }

  async function reopen(el: TillApp): Promise<void> {
    await closeBillPay(el);
    expect(dialog(el)).toBeNull();
    await openDialog(el, "contribution");
    await flush(el);
  }

  it.each(["received", "pending", "declined", "failed"] as const)(
    "frees the bill and shows the payment %s",
    async (state) => {
      const { el, original } = await mountUnanswered();
      expect(dialog(el)!.confirmationLocked).toBe(true);
      shows = { state };

      await reopen(el);

      expect(dialog(el)!.confirmationLocked).toBe(false);
      expect(dialog(el)!.asked).toBeNull();
      expect(dialog(el)!.preview).toBeNull();
      expect(paymentStart(el)).not.toBeNull();
      if (state === "received") {
        expect(dialog(el)!.taken).toEqual({ change: "10.00", paymentId: "pay-1" });
        expect(dialog(el)!.refusal).toBeNull();
      } else if (state === "pending") {
        expect(dialog(el)!.taken).toEqual({ change: null, paymentId: "pay-1", pending: "40.00" });
        expect(dialog(el)!.refusal).toBeNull();
      } else {
        expect(dialog(el)!.taken).toBeNull();
        expect(inDialog(el, "wt-form-actions")!.error).toBe(
          t(state === "declined" ? "bill_pay.card_declined" : "bill_pay.payment_failed"),
        );
      }

      const before = sent().length;
      vi.mocked(api.takeBillPayment).mockResolvedValueOnce(
        takenOf({ applied: "40.00", change: "10.00" }, { received: "80.00", outstanding: "40.00" }),
      );
      await type(el, "amount", "40");
      await takeCash(el, { tendered: "50" });
      expect(sent().length).toBe(before + 1);
      expect(sent().at(-1)!.submissionId).not.toBe(original.submissionId);
    },
  );

  it("reads the bill's amounts again when the dialog's opening read frees it", async () => {
    const { el } = await mountUnanswered();
    vi.mocked(api.getPartyBills).mockImplementation(async () => [
      billOf(shows === null ? {} : { outstanding: "80.00", hasPayments: true }),
    ]);
    shows = { state: "received" };

    await reopen(el);
    expect(dialog(el)!.taken).toEqual({ change: "10.00", paymentId: "pay-1" });
    await closeBillPay(el);

    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-totals] [data-last]"))).toBe(
      `${t("bill_pay.outstanding")} ${money("80.00")}`,
    );
  });

  it("frees the bill when the dialog closed before the read that shows the payment answered", async () => {
    const { el } = await mountUnanswered();
    await closeBillPay(el);
    let answer: () => void = () => {};
    vi.mocked(api.getBillBalance).mockImplementationOnce(
      () => new Promise<BillBalance>((resolve) => (answer = () => resolve(shown()))),
    );
    await openDialog(el, "contribution");
    expect(dialog(el)!.confirmationLocked).toBe(true);
    await closeBillPay(el);
    shows = { state: "pending" };

    answer();
    await flush(el);

    expect(dialog(el)).toBeNull();
    emit(tableOrder(el), "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    expect(api.recordSale).toHaveBeenCalledOnce();
  });

  it("the read straight after a send that got no answer counts, and frees the bill when it shows the payment", async () => {
    shows = null;
    showsBill = {};
    const takeBillPayment = vi.fn(async () => {
      shows = { state: "pending" };
      throw new TypeError("Failed to fetch");
    });
    const { el } = await mountApp({ takeBillPayment, getBillBalance: vi.fn(async () => shown()) });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    await expect
      .poll(() => dialog(el)!.taken, { timeout: 10_000 })
      .toEqual({
        change: null,
        paymentId: "pay-1",
        pending: "40.00",
      });
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
  });

  it("reads a recorded settled payment's receipt without a card resend", async () => {
    const { el, original } = await mountUnanswered();
    shows = { state: "received" };
    showsBill = { status: "settled", received: "120.00", outstanding: "0.00" };
    const before = sent().length;
    api.getFiledTicket = vi.fn().mockResolvedValueOnce(invoiceOf("120.00"));

    await reopen(el);

    expect(sent().at(-1)).toEqual(original);
    expect(sent()).toHaveLength(before);
    expect(api.getFiledTicket).toHaveBeenCalledWith("wo-4");
    expect(dialog(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).not.toBeNull();
  });

  it("changes nothing while a resend of it is still out", async () => {
    const { el, original } = await mountUnanswered();
    vi.mocked(api.takeBillPayment).mockImplementation(
      () => new Promise<BillPaymentResult>(() => {}),
    );
    await press(el, "[data-pay-confirm]");
    expect(sent().at(-1)).toEqual(original);
    shows = { state: "pending" };

    await reopen(el);

    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(dialog(el)!.busy).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
    expect(dialog(el)!.taken).toBeNull();
  });

  it("a read sent before the send ended changes nothing, even when it answers after and shows the payment", async () => {
    shows = null;
    showsBill = {};
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    let answer: () => void = () => {};
    const getBillBalance = vi.fn(async () => shown());
    const { el } = await mountApp({
      takeBillPayment,
      getBillBalance,
      getPartyBills: vi.fn().mockResolvedValue([billOf({ hasPayments: true })]),
    });
    await openTable(el);
    await expect.poll(() => getBillBalance.mock.calls.length).toBeGreaterThan(0);
    await flush(el);
    getBillBalance.mockImplementationOnce(
      () => new Promise<BillBalance>((resolve) => (answer = () => resolve(shown()))),
    );
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const reads = getBillBalance.mock.calls.length;
    shows = { state: "pending" };

    answer();
    await flush(el);

    expect(getBillBalance.mock.calls.length).toBe(reads);
    expect(dialog(el)!.balance!.payments).toHaveLength(1);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(dialog(el)!.taken).toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
  });

  it("a read sent while the send was out, answering during the re-read after it, changes nothing", async () => {
    shows = null;
    showsBill = {};
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const getBillBalance = vi.fn(async () => shown());
    const { el } = await mountApp({
      takeBillPayment,
      getBillBalance,
      getPartyBills: vi.fn().mockResolvedValue([billOf({ hasPayments: true })]),
    });
    await openTable(el);
    await expect.poll(() => getBillBalance.mock.calls.length).toBeGreaterThan(0);
    await flush(el);
    const held: (() => void)[] = [];
    getBillBalance.mockImplementation(
      () => new Promise<BillBalance>((resolve) => held.push(() => resolve(shown()))),
    );
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    await expect.poll(() => held.length).toBe(2);
    const [opening, reread] = held;
    shows = { state: "pending" };

    opening!();
    await flush(el);

    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(dialog(el)!.taken).toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));

    reread!();
    await expect.poll(() => dialog(el)!.confirmationLocked).toBe(false);
    expect(dialog(el)!.taken).toEqual({ change: null, paymentId: "pay-1", pending: "40.00" });
  });
});

describe("till-app: the bill's balance is read once for each answer", () => {
  const partly = billOf({ outstanding: "70.00", hasPayments: true });
  const heldMoney = balanceOf({ received: "50.00", outstanding: "70.00", payments: [paymentOf()] });
  const twenty = paymentOf({ id: "pay-2", applied: "20.00", tendered: "20.00" });
  const after = balanceOf({
    received: "70.00",
    outstanding: "50.00",
    payments: [paymentOf(), twenty],
  });
  const readCounts = () => ({
    balance: vi.mocked(api.getBillBalance).mock.calls.length,
    bills: vi.mocked(api.getPartyBills).mock.calls.length,
    lines: vi.mocked(api.getTabLines).mock.calls.length,
  });

  /** The bill holding €50.00, its dialog asking for €20.00 in cash; `answer` is the server's
   * answer to the payment, and the read counts are taken as it is sent. */
  async function payTwenty(answer: () => Promise<BillPaymentResult>) {
    let latest = heldMoney;
    let atSend = { balance: 0, bills: 0, lines: 0 };
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn(async () => latest),
      previewBillPayment: vi.fn().mockResolvedValue(cash("20.00", "0.00")),
      takeBillPayment: vi.fn(async () => {
        atSend = readCounts();
        latest = after;
        return answer();
      }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "20");
    await takeCash(el, { tendered: "20" });
    await expect.poll(() => readCounts().bills).toBeGreaterThan(atSend.bills);
    await flush(el);
    return { el, atSend };
  }

  it("takes the bill's new balance from a payment's answer, and reads its lines and bills again but not its balance", async () => {
    const { el, atSend } = await payTwenty(async () => ({
      outcome: "received",
      payment: twenty,
      balance: after,
    }));

    expect(paidScreen(el)?.subtitle).toBe(`Bill 1 · ${money("50.00")} left`);
    expect(dialog(el)!.balance).toMatchObject({
      total: "120.00",
      received: "70.00",
      outstanding: "50.00",
    });
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-received]"))).toContain(
      money("70.00"),
    );
    expect(readCounts()).toEqual({
      balance: atSend.balance,
      bills: atSend.bills + 1,
      lines: atSend.lines + 1,
    });
  });

  it("reads the balance once after a refused payment, for the dialog and the table alike", async () => {
    const { el, atSend } = await payTwenty(() =>
      Promise.reject({ code: "bill.nothing_outstanding", status: 409 }),
    );

    expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("bill.nothing_outstanding"));
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "70.00", "50.00"));
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-received]"))).toContain(
      money("70.00"),
    );
    expect(readCounts()).toEqual({
      balance: atSend.balance + 1,
      bills: atSend.bills + 1,
      lines: atSend.lines + 1,
    });
  });

  it("reads nothing again after a preview refused for a field, which changed nothing on the bill", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(heldMoney),
      previewBillPayment: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", field: "tendered" }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "20");
    await type(el, "tendered", "10");
    const before = readCounts();
    await press(el, "[data-pay-continue]");
    await flush(el);

    expect(cashError(el)).toBe(t("bill_pay.tendered_short"));
    expect(readCounts()).toEqual(before);
  });

  it("reads the bill again after a preview refused for its lines, which another device may have changed", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(heldMoney),
      previewItemPayment: vi.fn(async (_id, ask) => {
        if (ask.method === "cash") throw { code: "management.request_invalid", field: "lines" };
        return { total: "40.00", applied: "40.00", tip: "0.00", change: null };
      }),
    });
    await openTable(el);
    await openDialog(el, "items");
    await pressPayDish(el, 1);
    await reviewItems(el);
    const once = (before: ReturnType<typeof readCounts>) => ({
      balance: before.balance + 1,
      bills: before.bills + 1,
      lines: before.lines + 1,
    });
    const before = readCounts();
    await type(el, "tendered", "50");
    await expect.poll(() => readCounts().bills).toBeGreaterThan(before.bills);
    await flush(el);
    expect(readCounts()).toEqual(once(before));

    const read = readCounts();
    await press(el, "[data-pay-continue]");
    await expect.poll(() => readCounts().bills).toBeGreaterThan(read.bills);
    await flush(el);
    expect(readCounts()).toEqual(once(read));
  });
});

describe("till-app: a bill that already holds money", () => {
  const partly = billOf({ outstanding: "70.00", hasPayments: true });
  const heldMoney = balanceOf({
    received: "50.00",
    outstanding: "70.00",
    payments: [paymentOf()],
  });

  it("takes the rest through the bill's payments from the sentence, and never as a single sale", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { applied: "70.00", tendered: "70.00" },
          { received: "120.00", outstanding: "0.00", status: "settled" },
          invoiceOf("120.00"),
        ),
      );
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(heldMoney),
      previewBillPayment: vi.fn().mockResolvedValue(cash("70.00", "0.00")),
      takeBillPayment,
    });
    await openTable(el);
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-received]"))).toContain(
      money("50.00"),
    );

    await openDialog(el, "rest");
    expect(
      inDialog(el, '[data-quiet-pay-way="whole"]')
        ?.shadowRoot?.querySelector("button")
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("70.00"));
    await takeCash(el, { tendered: "70" });

    expect(api.recordSale).not.toHaveBeenCalled();
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(api.pay).not.toHaveBeenCalled();
    expect(takeBillPayment).toHaveBeenCalledOnce();
    expect(dialog(el)).toBeNull();
    const ticket = el.shadowRoot!.querySelector<HTMLElement & { result: TillSaleResult }>(
      "till-settlement-document-dialog",
    )!;
    expect(ticket.result.invoiceNumber).toBe("F-0007");
  });

  const nextBillStates = [
    "still owing",
    "already paid",
    "read failed",
    "loading",
    "presented",
    "unreadable after Next",
    "missing its balance after Next",
  ] as const;
  it.each(nextBillStates)(
    "shows the last payment on Paid when the next bill is %s",
    async (state) => {
      const next = billOf({
        workingOrderId: "wo-9",
        billNumber: 2,
        billName: "Ana",
        total: state === "missing its balance after Next" ? "31.90" : "21.90",
        outstanding: "21.90",
        hasPayments: state === "missing its balance after Next",
        status: state === "presented" ? "placed" : "open",
      });
      const takeBillPayment = vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "70.00", tendered: "80.00", change: "10.00" },
            { received: "120.00", outstanding: "0.00", status: "settled" },
            invoiceOf("120.00"),
          ),
        );
      const printReceipt = vi.fn().mockResolvedValue(undefined);
      let releaseBills = () => {};
      const billsReady = new Promise<void>((resolve) => (releaseBills = resolve));
      let afterPaid = false;
      const getPartyBills = vi.fn(async () => {
        if (state === "loading" && takeBillPayment.mock.calls.length > 0) await billsReady;
        if (state === "read failed" && takeBillPayment.mock.calls.length > 0 && !afterPaid)
          throw new Error("offline");
        if (state === "unreadable after Next" && afterPaid) throw new Error("offline");
        return [
          takeBillPayment.mock.calls.length === 0
            ? partly
            : { ...partly, status: "placed", outstanding: "0.00" },
          state === "already paid" && afterPaid ? { ...next, outstanding: "0.00" } : next,
        ];
      });
      const { el } = await mountApp({
        getPartyBills,
        getBillBalance: vi.fn(async (id: string) => {
          if (state === "missing its balance after Next" && id === "wo-9")
            throw new Error("offline");
          return id === "wo-9"
            ? balanceOf({ workingOrderId: id, total: "21.90", outstanding: "21.90" })
            : heldMoney;
        }),
        previewBillPayment: vi.fn(async (id: string) =>
          id === "wo-9" ? cash("21.90", "0.00") : cash("70.00", "10.00"),
        ),
        takeBillPayment,
        printReceipt,
      });
      await openTable(el);
      await openDialog(el, "rest");
      await takeCash(el, { tendered: "80" });

      const settlement = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
      expect(settlement.shadowRoot!.querySelector("wt-dialog")?.hasAttribute("full-screen")).toBe(
        true,
      );
      await expect
        .element(page.getByText(`${money("70.00")} in cash`), { timeout: 2000 })
        .toBeVisible();
      expect(printReceipt).not.toHaveBeenCalled();
      if (state === "loading") {
        try {
          await expect
            .poll(() =>
              settlement.shadowRoot!.querySelector(
                '[slot="message"] [role="status"] wt-placeholder',
              ),
            )
            .not.toBeNull();
          expect(page.getByRole("button", { name: "Pay Bill 2 · Ana" }).query()).toBeNull();
          const paid = settlement.shadowRoot!.querySelector("till-paid-screen")!;
          expect(paid.shadowRoot!.querySelector("[data-pay-next]")).toBeNull();
          expect(text(paid.shadowRoot!.querySelector("[data-pay-close]"))).toBe("Back to 4");
        } finally {
          releaseBills();
        }
      }
      if (state === "read failed") {
        expect(page.getByRole("button", { name: "Pay Bill 2 · Ana" }).query()).toBeNull();
        expect(text(settlement.shadowRoot!.querySelector('[slot="message"] [role="alert"]'))).toBe(
          "The balance for 4 could not be loaded.",
        );
        expect(
          settlement
            .shadowRoot!.querySelector('[slot="message"] wt-button')
            ?.getAttribute("variant"),
        ).toBe("secondary");
        afterPaid = true;
        await page
          .elementLocator(settlement.shadowRoot!.querySelector('[slot="message"]')!)
          .getByRole("button", { name: "Try again" })
          .click({ timeout: 2000 });
      }
      afterPaid = true;
      await page.getByRole("button", { name: "Pay Bill 2 · Ana" }).click({ timeout: 2000 });
      await flush(el);
      await skipGuestBill(el);

      expect(printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
      if (state === "already paid") {
        expect(tableOrder(el).orderId).toBe("wo-4");
        expect(dialog(el)).toBeNull();
        expect(text(appRefusal(el))).toBe("");
      } else if (state === "unreadable after Next" || state === "missing its balance after Next") {
        expect(text(appRefusal(el))).toBe(t("table.reread_failed"));
        expect(tableOrder(el).orderId).toBe(state === "unreadable after Next" ? "wo-4" : "wo-9");
        expect(dialog(el)).toBeNull();
        expect(el.shadowRoot!.querySelector("till-presented-pay-dialog")).toBeNull();
      } else if (state === "presented") {
        expect(tableOrder(el).orderId).toBe("wo-9");
        expect(el.shadowRoot!.querySelector("till-presented-pay-dialog")?.amount).toBe("21.90");
      } else {
        expect(tableOrder(el).orderId).toBe("wo-9");
        expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("21.90"));
      }
    },
  );

  it.each([
    ["printed before it", true],
    ["not printed before it", false],
  ])(
    "the payment that settles a bill %s shows the change, offering the receipt as original only when it issued it",
    async (_, printed) => {
      const bill = billOf({
        outstanding: "70.00",
        hasPayments: true,
        holdsMoney: true,
        ...(printed
          ? {
              status: "placed" as const,
              receiptAvailable: true,
              invoiceNumber: "F-0007",
              correctives: [],
              amountDue: "120.00",
              stillOwed: "70.00",
            }
          : {}),
      });
      const takeBillPayment = vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "70.00", tendered: "80.00", change: "10.00" },
            { received: "120.00", outstanding: "0.00", status: "settled" },
            invoiceOf("120.00"),
          ),
        );
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([bill]),
        getBillBalance: vi
          .fn()
          .mockResolvedValue({ ...heldMoney, status: printed ? "placed" : "open" }),
        previewBillPayment: vi.fn().mockResolvedValue(cash("70.00", "10.00")),
        takeBillPayment,
      });
      await openTable(el);

      await openDialog(el, "rest");
      await takeCash(el, { tendered: "80" });

      expect(takeBillPayment).toHaveBeenCalledOnce();
      expect(api.collectOrder).not.toHaveBeenCalled();
      const settlement = el.shadowRoot!.querySelector<
        HTMLElementTagNameMap["till-settlement-document-dialog"]
      >("till-settlement-document-dialog")!;
      expect(text(settlement.shadowRoot!.querySelector("[data-settlement-change]"))).toContain(
        money("10.00"),
      );
      expect(settlement.originalReceiptAvailable).toBe(!printed);
    },
  );

  it("marks nothing paid and says nothing received when the bill's payments cannot be read", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openTable(el);
    expect(order.shadowRoot!.querySelector("[data-bill-received]")).toBeNull();
    expect(order.shadowRoot!.querySelector("[data-bill-payments]")).not.toBeNull();
  });

  it("does not offer a plain charge for such a bill", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(heldMoney),
    });
    const order = await openTable(el);
    expect(order.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
  });
});

describe("till-app: Find bill collects the rest of a printed bill", () => {
  const edit = {
    billId: "wo-4",
    editorVersion: 9,
    editorId: null,
    editorName: null,
    draftId: null,
    draftRevision: null,
  };
  const printedRow = (partyId: string) => ({
    ...billRow({
      workingOrderId: "wo-4",
      partyId,
      total: "30.00",
      paid: "5.00",
      stillOwed: "25.00",
      state: "part-paid",
      orderStatus: "placed",
      collectionStatus: null,
      invoiceNumber: "A/7",
      ...(partyId === "v-departed" ? { label: null } : {}),
    }),
    edit,
  });

  async function findAndOpen(partyId: string, overrides: Record<string, unknown> = {}) {
    const selected = printedRow(partyId);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till }),
      getTablesState: vi.fn().mockResolvedValue([{ ...heldTable(), zonePolicy: {} }]),
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([selected])),
      getFindBill: vi.fn().mockResolvedValue(selected),
      ...overrides,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
      row: selected,
    });
    await flush(el);
    return el;
  }

  it.each([
    ["finished", "v-departed"],
    ["still seated", "v1"],
  ])(
    "Find bill opens the Pay window for the rest of a printed bill holding a payment, its table %s",
    async (_, partyId) => {
      const viewport = { width: innerWidth, height: innerHeight };
      onTestFinished(() => page.viewport(viewport.width, viewport.height));
      await page.viewport(1180, 820);
      const takeBillPayment = vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "25.00", tendered: "30.00", change: "5.00" },
            { total: "30.00", received: "30.00", outstanding: "0.00", status: "settled" },
            invoiceOf("30.00"),
          ),
        );
      const el = await findAndOpen(partyId, {
        getBillBalance: vi.fn().mockResolvedValue(
          balanceOf({
            status: "placed",
            total: "30.00",
            received: "5.00",
            outstanding: "25.00",
            payments: [paymentOf({ applied: "5.00", tendered: "5.00" })],
          }),
        ),
        previewBillPayment: vi.fn().mockResolvedValue(cash("25.00", "5.00")),
        takeBillPayment,
      });

      expect(appText(el)).not.toContain(t("held.stale"));
      expect(tableOrder(el)).toBeNull();
      expect(dialog(el)!.shadowRoot!.querySelector("wt-dialog")!.panelInset).toBe(1180 - 420);
      expect(inDialog(el, "[data-amount-pay] wt-top-bar")).toHaveProperty(
        "subtitle",
        `${printedRow(partyId).label ?? "A/7"} · ${money("25.00")} to pay`,
      );
      expect(inDialog(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "25.00");
      const field = inDialog(el, 'wt-price-input[name="amount"]')!.getBoundingClientRect();
      const keys = inDialog(el, "[data-amount-pay] till-numeric-pad")!.getBoundingClientRect();
      expect(keys.left).toBeCloseTo(field.left, 0);
      expect(keys.right).toBeCloseTo(field.right, 0);
      emit(inDialog(el, "[data-amount-pay] wt-top-bar")!, "wt-back");
      await expect.poll(() => inDialog(el, '[data-quiet-pay-way="items"]')?.disabled).toBe(true);
      expect(text(inDialog(el, "[data-pay-items-reason]"))).toBe(t("bill_pay.items_barred_found"));
      await choosePayWay(el, "contribution");
      await type(el, "amount", "25.00");
      await takeCash(el, { tendered: "30" });

      expect(takeBillPayment).toHaveBeenCalledOnce();
      expect(sent()[0]).toMatchObject({
        kind: "contribution",
        amount: "25.00",
        expectedEdit: { billId: "wo-4", editorVersion: 9, draftId: null, draftRevision: null },
      });
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(dialog(el)).toBeNull();
      const settlement = el.shadowRoot!.querySelector<
        HTMLElementTagNameMap["till-settlement-document-dialog"]
      >("till-settlement-document-dialog")!;
      expect(settlement.result.invoiceNumber).toBe("F-0007");
      expect(text(settlement.shadowRoot!.querySelector("[data-settlement-change]"))).toContain(
        money("5.00"),
      );
      expect(settlement.originalReceiptAvailable).toBe(false);
    },
  );

  it("Find bill shows the ticket when a read again finds its unanswered payment settled the bill", async () => {
    const placed = balanceOf({
      status: "placed",
      total: "30.00",
      received: "5.00",
      outstanding: "25.00",
      payments: [paymentOf({ applied: "5.00", tendered: "5.00" })],
    });
    let shows = placed;
    const getBillBalance = vi.fn(async () => shows);
    const el = await findAndOpen("v-departed", {
      getBillBalance,
      previewBillPayment: vi.fn().mockResolvedValue(cash("25.00", "0.00")),
      takeBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("30.00")),
    });
    await takeCash(el, { tendered: "25" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    shows = balanceOf({
      status: "settled",
      total: "30.00",
      received: "30.00",
      outstanding: "0.00",
      payments: [
        paymentOf({ applied: "5.00", tendered: "5.00" }),
        paymentOf({
          id: "pay-2",
          submissionId: sent()[0]!.submissionId,
          applied: "25.00",
          tendered: "25.00",
        }),
      ],
    });
    await closeBillPay(el);

    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
      row: printedRow("v-departed"),
    });
    await flush(el);

    expect(api.getFiledTicket).toHaveBeenCalledWith("wo-4");
    expect(dialog(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-settlement-document-dialog"]>(
        "till-settlement-document-dialog",
      )?.originalReceiptAvailable,
    ).toBe(false);
  });

  it("keeps the Spanish Back label on one line after a part payment from Find a bill on a phone", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    onTestFinished(() => page.viewport(viewport.width, viewport.height));
    await page.viewport(390, 844);
    const first = paymentOf({ id: "first", applied: "5.00", tendered: "5.00" });
    const part = paymentOf({
      id: "part",
      kind: "contribution",
      applied: "12.50",
      tendered: "12.50",
    });
    const balance = balanceOf({
      status: "placed",
      total: "30.00",
      received: "5.00",
      outstanding: "25.00",
      payments: [first],
    });
    const el = await findAndOpen("v-departed", {
      smallScreen: true,
      getBillBalance: vi.fn().mockResolvedValue(balance),
      previewBillPayment: vi.fn().mockResolvedValue(cash("12.50", "0.00")),
      takeBillPayment: vi.fn().mockResolvedValue(
        takenOf(part, {
          ...balance,
          received: "17.50",
          outstanding: "12.50",
          payments: [first, part],
        }),
      ),
    });
    setLocale("es");
    await type(el, "amount", "12.50");
    await takeCash(el, { tendered: "12.50" });

    expect(currentLocale()).toBe("es");
    const bar = paidScreen(el)!.shadowRoot!.querySelector("wt-top-bar");
    const label = bar!.shadowRoot!.querySelector<HTMLElement>('[part="back-label"]')!;
    expect(label.textContent).toBe(t("floor.bills"));
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    const words = document.createRange();
    words.selectNodeContents(label);
    expect(words.getClientRects()).toHaveLength(1);
  });

  it("Find bill refuses to pay a printed table bill whose row carried no edit state", async () => {
    const selected = { ...printedRow("v-departed"), edit: null };
    const el = await findAndOpen("v-departed", {
      getFindBill: vi.fn().mockResolvedValue(selected),
      listBills: vi.fn().mockResolvedValue(listPage([selected])),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(
          balanceOf({ status: "placed", total: "30.00", received: "5.00", outstanding: "25.00" }),
        ),
    });
    expect(inDialog(el, "[data-amount-pay]")).not.toBeNull();
    await reviewAmount(el);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error)
      .toBe(codeMessage("draft.out_of_date"));
    expect(inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(true);
    await press(el, "[data-quiet-pay-cash]");

    expect(api.previewBillPayment).not.toHaveBeenCalled();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });
});

describe("till-app: a change refused on a bill that holds money", () => {
  const partly = billOf({ outstanding: "70.00", hasPayments: true });
  const other = billOf({
    workingOrderId: "wo-9",
    billNumber: 2,
    label: "B",
    total: "12.00",
    outstanding: "12.00",
  });
  const heldMoney = balanceOf({ received: "50.00", outstanding: "70.00", payments: [paymentOf()] });
  const banner = (el: TillApp) => appRefusal(el);
  /** The bill switcher's rows: each bill, and what it owes. */
  const listed = (order: TillTableOrderScreen) =>
    [
      ...order.shadowRoot!.querySelectorAll<HTMLElement>("[data-bill-switcher] [data-switch-bill]"),
    ].map((row) => ({
      bill: row.dataset.switchBill,
      owes: billChoiceText(row, "value"),
    }));

  /** The table open on the partly paid bill, with how often each read had run by then. */
  async function openHolding(overrides: Record<string, unknown>) {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly, other]),
      getBillBalance: vi.fn().mockResolvedValue(heldMoney),
      ...overrides,
    });
    const order = await openTable(el);
    const reads = {
      bills: vi.mocked(api.getPartyBills).mock.calls.length,
      balance: vi.mocked(api.getBillBalance).mock.calls.length,
      lines: vi.mocked(api.getTabLines).mock.calls.length,
    };
    return { el, order, reads };
  }

  function expectReadAgain(reads: { bills: number; balance: number; lines?: number }): void {
    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads.bills);
    expect(vi.mocked(api.getBillBalance).mock.calls.length).toBeGreaterThan(reads.balance);
    if (reads.lines !== undefined)
      expect(vi.mocked(api.getTabLines).mock.calls.length).toBeGreaterThan(reads.lines);
  }

  it("says a line change refused for the money on the bill in its own words, and reads the bill, its lines and its payments again", async () => {
    const updateOrderLine = vi.fn().mockRejectedValue({ code: "bill.received_exceeds_total" });
    const { el, order, reads } = await openHolding({ updateOrderLine });

    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Paella",
      patch: { quantity: "2" },
      revision: 0,
    });
    await flush(el);

    expect(updateOrderLine).toHaveBeenCalledWith(
      "wo-4",
      1,
      { quantity: "2" },
      0,
      order.billEdit,
      undefined,
    );
    expect(text(banner(el))).toBe(codeMessage("bill.received_exceeds_total"));
    expectReadAgain(reads);
  });

  it("shows a Cancel refused because issuing the invoice finds a sold-out dish above the Cancel, and reads the bill again", async () => {
    const { el, order } = await openHolding({
      ...adjustmentStubs(),
      ...cancellationStubs(),
      cancelItem: vi
        .fn()
        .mockRejectedValue({ code: "product.unavailable", status: 409, productId: "p" }),
    });

    emit(order, "cancel-item", { lineId: "line-5" });
    await flush(el);
    const adjust = el.shadowRoot!.querySelector("till-cancel-sheet")!;
    const reads = {
      bills: vi.mocked(api.getPartyBills).mock.calls.length,
      balance: vi.mocked(api.getBillBalance).mock.calls.length,
      lines: vi.mocked(api.getTabLines).mock.calls.length,
    };
    emit(adjust, "cancel-item-choice", {
      lineId: "line-5",
      quantity: "1",
      outcome: "remove_charge",
      consent: adjust.consent,
      reasonId: cancelReason.id,
    });
    await flush(el);
    expect(sheetRefusal(adjust.shadowRoot!.querySelector("wt-step-sheet")!)).toBe(
      codeMessage("product.unavailable"),
    );
    expectReadAgain(reads);
    expect(listed(tableOrder(el))).toEqual([
      { bill: "wo-4", owes: money("70.00") },
      { bill: "wo-9", owes: money("12.00") },
    ]);
  });

  it("says why a merge of a bill holding money was refused, lists both bills as they were, and reads them again", async () => {
    const mergeBills = vi
      .fn()
      .mockRejectedValue({ code: "bill.payments_received", status: 409, workingOrderId: "wo-9" });
    const { el, order, reads } = await openHolding({ mergeBills });
    const before = listed(order);

    emit(order, "merge-bills", { fromBillId: "wo-9" });
    await flush(el);

    expect(mergeBills).toHaveBeenCalledOnce();
    expect(text(banner(el))).toBe(`Bill 2: ${codeMessage("bill.payments_received")}`);
    expect(before).toEqual([
      { bill: "wo-4", owes: money("70.00") },
      { bill: "wo-9", owes: money("12.00") },
    ]);
    expect(listed(tableOrder(el))).toEqual(before);
    expectReadAgain({ bills: reads.bills, balance: reads.balance });
  });

  it.each(["bill.refund_in_progress", "working_order.not_open"])(
    "says a move to a new bill refused %s in that code's own words, and reads the bill again",
    async (code) => {
      const { el, order, reads } = await openHolding({
        moveDishes: vi.fn().mockRejectedValue({ code, status: 409 }),
      });

      emit(order, "move-dishes", { lineIds: ["line-4"], toBillId: null });
      await flush(el);

      expect(text(banner(el))).toBe(codeMessage(code));
      expect(text(banner(el))).not.toContain(t("table.error"));
      expectReadAgain({ bills: reads.bills, balance: reads.balance });
    },
  );

  it.each(["Back", "Cancel", "Escape"] as const)(
    "%s from Refund after a refused dish move returns to Pay on the same bill",
    async (close) => {
      const moveDishes = vi.fn().mockRejectedValue({
        code: "bill.received_exceeds_total",
        status: 409,
        workingOrderId: "wo-4",
        excess: "20.00",
      });
      const { el, order, reads } = await openHolding({ moveDishes });

      emit(order, "move-dishes", { lineIds: ["line-1", "line-2"], toBillId: null });
      await flush(el);

      expect(text(banner(el))).toContain(
        t("bill.received_exceeds_total_excess").replaceAll("{amount}", money("20.00")),
      );
      const refund = banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!;
      expect(text(refund)).toBe(`Refund ${money("20.00")}`);
      expect(text(refund)).toBe(t("bill.refund_excess").replace("{amount}", money("20.00")));
      expectReadAgain({ bills: reads.bills, balance: reads.balance });
      expect(tableOrder(el).orderId).toBe("wo-4");

      const orderPath = location.pathname;
      const push = vi.spyOn(history, "pushState");
      const replace = vi.spyOn(history, "replaceState");
      onTestFinished(() => {
        push.mockRestore();
        replace.mockRestore();
      });
      refund.click();
      await flush(el);

      expect(location.pathname).toBe(`${orderPath}/payment/refund`);
      expect(
        push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
      ).toEqual([`${orderPath}/payment/pay`, `${orderPath}/payment/refund`]);
      expect(replace).not.toHaveBeenCalled();
      const pay = dialog(el);
      expect(pay).not.toBeNull();
      const giving = el.shadowRoot!.querySelector<TillBillRefundDialog>("till-bill-refund-dialog")!;
      expect(giving.payment.id).toBe("pay-1");
      expect(
        giving.shadowRoot!.querySelector<HTMLElement & { value: string }>(
          'wt-price-input[name="amount"]',
        )!.value,
      ).toBe("20.00");
      if (close === "Back") history.back();
      else if (close === "Cancel")
        await userEvent.click(giving.shadowRoot!.querySelector("[data-refund-close]")!);
      else await userEvent.keyboard("{Escape}");
      await expect.poll(() => el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
      await expect.poll(() => location.pathname).toBe(`${orderPath}/payment/pay`);
      expect(dialog(el)).toBe(pay);

      history.back();
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(orderPath);
      expect(tableOrder(el).orderId).toBe("wo-4");
      expect(push).toHaveBeenCalledTimes(2);
    },
  );

  it("keeps the disk warning above a refund opened after reading another bill", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
    const { el, order } = await openHolding({ getDeviceEquipment });
    const lines = vi.mocked(api.getTabLines);
    const last = await lines.mock.results.at(-1)!.value;
    const { promise, resolve } = deferred<typeof last>();
    lines.mockReturnValueOnce(promise);
    emit(order, "refund-excess", { billId: "wo-9", excess: "20.00" });
    await vi.waitFor(() => expect(lines).toHaveBeenLastCalledWith("wo-9"));
    getDeviceEquipment.mockResolvedValue({ roles: [], notices: [diskFullNotice] });
    await pollDiskNotice(el);
    const warning = el.shadowRoot!.querySelector("wt-stop-screen")!;
    expect(warning.shadowRoot?.querySelector("dialog:modal")).toBeTruthy();
    resolve(last);
    await flush(el);
    const refund = el.shadowRoot!.querySelector("till-bill-refund-dialog");
    await vi.waitFor(() => expect(refund?.shadowRoot?.querySelector("wt-dialog")?.open).toBe(true));
    expect(el.shadowRoot!.elementFromPoint(innerWidth / 2, innerHeight / 2)).toBe(warning);
  });

  it("sends Refund {excess} on a payment that has its own ticket to Give money back on that ticket", async () => {
    const { el, order } = await openHolding({
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          received: "50.00",
          outstanding: "70.00",
          payments: [
            paymentOf({ hasTicket: true, saleId: "advance-sale", left: "50.00", tipLeft: "0.00" }),
          ],
        }),
      ),
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("50.00")),
      getRefundableTenders: vi.fn().mockResolvedValue([
        {
          tenderId: "11111111-1111-4111-8111-111111111111",
          method: "cash",
          last4: null,
          appliedRemaining: "50.00",
          tipRemaining: "0.00",
          pendingRefundId: null,
          manual: false,
        },
      ]),
      readGiveBack: vi.fn(() => new Promise(() => {})),
      moveDishes: vi.fn().mockRejectedValue({
        code: "bill.received_exceeds_total",
        status: 409,
        workingOrderId: "wo-4",
        excess: "20.00",
      }),
    });
    emit(order, "move-dishes", { lineIds: ["line-1", "line-2"], toBillId: null });
    await flush(el);

    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!.click();
    await flush(el);

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    expect(api.getTransactionReceipt).toHaveBeenCalledWith("advance-sale", expect.anything());
    expect(api.readGiveBack).toHaveBeenCalledWith("advance-sale", {});
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")!.saleId).toBe("advance-sale");
    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
    expect(push.mock.calls.map(([, , url]) => String(url)).join(" ")).not.toContain("/payment/");
  });

  it("names the excess of a line change that would leave the bill owing less than it received", async () => {
    const { el, order } = await openHolding({
      updateOrderLine: vi
        .fn()
        .mockRejectedValue({ code: "bill.received_exceeds_total", status: 409, excess: "5.00" }),
    });

    emit(order, "change-line", {
      lineNo: 5,
      lineName: "Wine",
      patch: { quantity: "0.5" },
      revision: 0,
    });
    await flush(el);

    expect(text(banner(el))).toContain(
      t("bill.received_exceeds_total_line_excess").replaceAll("{amount}", money("5.00")),
    );
    expect(banner(el)!.querySelector("[data-refund-excess]")).not.toBeNull();
  });

  it.each(["Browser Back", "Pay's Back"] as const)(
    "%s from Pay after a failed refund balance read returns to the refused bill, its refusal ended by the press on Refund",
    async (close) => {
      const getBillBalance = vi.fn().mockResolvedValue(heldMoney);
      const { el, order } = await openHolding({
        getBillBalance,
        moveDishes: vi
          .fn()
          .mockRejectedValue({ code: "bill.received_exceeds_total", status: 409, excess: "20.00" }),
      });
      emit(order, "move-dishes", { lineIds: ["line-1", "line-2"], toBillId: null });
      await flush(el);
      getBillBalance.mockRejectedValue(new TypeError("Failed to fetch"));

      const orderPath = "/app/tabs/floor/table/t4/bill/wo-4";
      const payPath = `${orderPath}/payment/pay`;
      const refusal = t("bill.received_exceeds_total_excess").replaceAll(
        "{amount}",
        money("20.00"),
      );
      expect(location.pathname).toBe(orderPath);
      expect(text(banner(el))).toContain(refusal);
      const push = vi.spyOn(history, "pushState");
      const replace = vi.spyOn(history, "replaceState");
      onTestFinished(() => {
        push.mockRestore();
        replace.mockRestore();
      });
      await userEvent.click(banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!);
      await flush(el);

      expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.read_failed"));
      expect(location.pathname).toBe(payPath);
      expect(
        push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
      ).toEqual([payPath]);
      expect(replace).not.toHaveBeenCalled();

      if (close === "Browser Back") history.back();
      else
        await userEvent.click(
          inDialog(el, "[data-quiet-pay] wt-top-bar")!.shadowRoot!.querySelector("wt-button")!,
        );
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(orderPath);
      expect(tableOrder(el).orderId).toBe("wo-4");
      expect(banner(el)).toBeNull();
      expect(push).toHaveBeenCalledTimes(1);
    },
  );

  it("lets staff choose who gets the excess and fills only that amount", async () => {
    const two = balanceOf({
      received: "50.00",
      outstanding: "0.00",
      overpaid: "20.00",
      payments: [paymentOf({ applied: "25.00" }), paymentOf({ id: "pay-2", applied: "25.00" })],
    });
    const { el, order } = await openHolding({
      getBillBalance: vi.fn().mockResolvedValue(two),
      moveDishes: vi.fn().mockRejectedValue({
        code: "bill.received_exceeds_total",
        status: 409,
        excess: "20.00",
      }),
    });
    emit(order, "move-dishes", { lineIds: ["line-1", "line-2"], toBillId: null });
    await flush(el);

    const orderPath = location.pathname;
    const payPath = `${orderPath}/payment/pay`;
    const refundPath = `${orderPath}/payment/refund`;
    banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!.click();
    await flush(el);

    expect(location.pathname).toBe(payPath);
    const chooser = dialog(el);
    expect(chooser).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
    expect(inDialog(el, '[data-payment-refund="pay-2"]')).not.toBeNull();
    expect(inDialog(el, "[data-pay-payments]")!.textContent).not.toContain(
      "Ask the guests who gets it.",
    );
    expect(text(inDialog(el, '[data-payment="pay-2"] [data-refund-limit]'))).toBe("up to €20.00");
    inDialog(el, '[data-payment-refund="pay-2"]')!.click();
    await flush(el);
    const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    const amount = () =>
      refund()?.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        "wt-price-input[name=amount]",
      )?.value;
    expect(location.pathname).toBe(refundPath);
    expect(refund()?.payment.id).toBe("pay-2");
    expect(amount()).toBe("20.00");

    history.back();
    await expect.poll(refund).toBeNull();
    expect(location.pathname).toBe(payPath);
    expect(dialog(el)).toBe(chooser);
    expect(inDialog(el, "[data-pay-payments]")!.textContent).not.toContain(
      "Ask the guests who gets it.",
    );
    expect(text(inDialog(el, '[data-payment="pay-2"] [data-refund-limit]'))).toBe("up to €20.00");
    await userEvent.click(inDialog(el, '[data-payment-refund="pay-2"]')!);
    await expect.poll(amount).toBe("20.00");
    expect(location.pathname).toBe(refundPath);

    history.back();
    await expect.poll(refund).toBeNull();
    expect(location.pathname).toBe(payPath);
    history.back();
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).toBe(orderPath);
    expect(tableOrder(el).orderId).toBe("wo-4");
  });
});

describe.each(["light", "dark"] as const)(
  "till-app: a move refused for the money on the bill, a11y (%s theme)",
  (theme) => {
    it("has no violations naming the excess with the offer to give it back", async () => {
      setLocale("es-ES");
      const { el, host } = await mountApp(
        {
          getPartyBills: vi
            .fn()
            .mockResolvedValue([billOf({ outstanding: "70.00", hasPayments: true })]),
          getBillBalance: vi
            .fn()
            .mockResolvedValue(
              balanceOf({ received: "50.00", outstanding: "70.00", payments: [paymentOf()] }),
            ),
          moveDishes: vi.fn().mockRejectedValue({
            code: "bill.received_exceeds_total",
            status: 409,
            excess: "20.00",
          }),
        },
        theme,
      );
      const order = await openTable(el);
      emit(order, "move-dishes", { lineIds: ["line-1", "line-2"], toBillId: null });
      await flush(el);
      expect(appRefusal(el)?.querySelector("[data-refund-excess]") ?? null).not.toBeNull();

      await expectNoA11yViolations(host);
    });
  },
);

describe("till-app: a single payment refused because money is already on the bill", () => {
  it("says so and offers to take the rest as a bill payment, once the bill is read again", async () => {
    const getPartyBills = vi
      .fn()
      .mockResolvedValueOnce([billOf()])
      .mockResolvedValue([billOf({ outstanding: "70.00", hasPayments: true })]);
    const { el } = await mountApp({
      getPartyBills,
      getBillBalance: vi
        .fn()
        .mockResolvedValue(
          balanceOf({ received: "50.00", outstanding: "70.00", payments: [paymentOf()] }),
        ),
    });
    const order = await openTable(el);
    expect(order.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();

    emit(order, "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);

    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(text(appRefusal(el))).toContain(t("bill.pay_with_bill_payments"));
    const rest = tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!;
    rest.click();
    await flush(el);
    expect(dialog(el)).not.toBeNull();
  });
});

describe("till-app: a partly paid order at the counter", () => {
  it("clears an inactive Make at choice before retrying the bill edit", async () => {
    const updateWorkingOrder = vi.fn(
      async (_id: string, request: { lines: { makeAt: string | null }[] }) => {
        if (request.lines[0]?.makeAt === "retired") throw { code: "route.station_inactive" };
        return { revision: 4 };
      },
    );
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const el = await retrieved({ updateWorkingOrder, askSaleDeadEnds });
    const c = counter(el);
    c.store.addProduct(
      {
        id: "beer",
        menuItemId: "offer-beer",
        menuId: "cat-default",
        name: "Beer",
        pricingUnit: "each",
        unitPrice: "5.00",
        category: null,
        allergens: null,
      },
      "2",
    );
    c.store.splitLine(0);
    c.store.setLineMakeAt(0, "retired");
    c.store.setLineMakeAt(1, "kitchen");
    emit(c, "counter-bill-pay", {});
    await flush(el);
    expect(updateWorkingOrder).toHaveBeenCalledTimes(2);
    expect(updateWorkingOrder.mock.calls[1]![1].lines.map((line) => line.makeAt)).toEqual([
      null,
      "kitchen",
    ]);
    expect(dialog(el)).not.toBeNull();
  });

  it("rechecks a saved bill edit refused for a dead-end dish before opening payment", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue({ revision: 4 });
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Beer",
          quantity: "1",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const el = await retrieved({ updateWorkingOrder, askSaleDeadEnds });
    const c = counter(el);
    c.store.addProduct(
      {
        id: "beer",
        menuItemId: "offer-beer",
        menuId: "cat-default",
        name: "Beer",
        pricingUnit: "each",
        unitPrice: "5.00",
        category: null,
        allergens: null,
      },
      "1",
    );
    expect(c.store.persisted).toBe(true);
    expect(c.store.dirty).toBe(true);
    expect(c.store.id).toBe("wo-1");
    expect((el as unknown as { billPaying: unknown }).billPaying).toBeNull();
    expect((el as unknown as { heldOrders: HeldOrderSummary[] }).heldOrders).toEqual([held()]);
    expect(payRest(el)).not.toBeNull();
    emit(c, "counter-bill-pay", {});
    await flush(el);
    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    const question = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(question).not.toBeNull();
    question
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
    await (question as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(updateWorkingOrder).toHaveBeenCalledTimes(2);
    expect(dialog(el)).not.toBeNull();
  });
  const counterFormFactor = "pos" as const;
  const held = (over: Partial<HeldOrderSummary> = {}): HeldOrderSummary => ({
    zoneId: null,
    items: [],
    id: "wo-1",
    orderNumber: 5,
    label: "Ana",
    counts: { ordered: 5, unsent: 0, held: 0, waiting: 0, ready: 0 },
    total: "120.00",
    outstanding: "70.00",
    hasPayments: true,
    partyId: null,
    billNumber: null,
    billName: null,
    openedAt: "2026-09-30T19:00:00.000Z",
    signals: [],
    ...over,
  });
  const counterBalance = balanceOf({
    workingOrderId: "wo-1",
    received: "50.00",
    outstanding: "70.00",
    payments: [paymentOf()],
  });
  const counter = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  const grid = (el: TillApp) => counter(el);
  const payRest = (el: TillApp) =>
    grid(el).payRest === null
      ? null
      : grid(el)
          .shadowRoot!.querySelector("till-tender-pay")!
          .shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]");

  /** Signed in at the counter with the held order `wo-1` retrieved into the basket. */
  async function retrieved(overrides: Record<string, unknown>): Promise<TillApp> {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: counterFormFactor }),
      listWorkingOrders: vi.fn().mockResolvedValue([held()]),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 3,
        },
        id: "wo-1",
        orderNumber: 5,
        label: "Ana",
        revision: 3,
        discounts: [],
        lines: [
          {
            workingOrderLineId: "counter-dish",
            menuItemId: "offer-meal",
            quantity: "1.000",
            product: {
              id: "meal",
              menuItemId: "offer-meal",
              menuId: "cat-default",
              name: "Meal",
              pricingUnit: "each",
              unitPrice: "120.00",
              category: null,
              allergens: null,
            },
          },
        ],
      }),
      getBillBalance: vi.fn().mockResolvedValue(counterBalance),
      previewBillPayment: vi.fn().mockResolvedValue(cash("70.00", "0.00")),
      ...overrides,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
    return el;
  }

  async function payTheRest(el: TillApp): Promise<void> {
    payRest(el)!.click();
    await flush(el);
    if (inDialog(el, "[data-pay-confirm]") === null) return takeCash(el, { tendered: "70" });
    await press(el, "[data-pay-confirm]");
  }

  async function foundCounterBill(overrides: Record<string, unknown>): Promise<TillApp> {
    const row = billRow({
      workingOrderId: "wo-1",
      orderNumber: 5,
      label: "Ana",
      tables: [],
      total: "120.00",
      paid: "50.00",
      stillOwed: "70.00",
    });
    const el = await retrieved({
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listBills: vi.fn().mockResolvedValue(listPage([row])),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      getFindBill: vi.fn().mockResolvedValue(row),
      ...overrides,
    });
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
    await flush(el);
    expect(dialog(el)?.quiet).toBe(false);
    return el;
  }

  it("lists the dish a saved raise added among the items Pay offers (A1208)", async () => {
    const draughtBeer = {
      id: "cana",
      menuItemId: "offer-cana",
      menuId: "cat-default",
      name: "Beer",
      pricingUnit: "each" as const,
      unitPrice: "2.50",
      category: null,
      allergens: null,
    };
    const stored = (ids: string[]) => ({
      zoneId: null,
      kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 3 },
      id: "wo-1",
      orderNumber: 5,
      label: "Ana",
      revision: ids.length,
      discounts: [],
      lines: ids.map((id) => ({
        workingOrderLineId: id,
        menuItemId: "offer-cana",
        quantity: "1.000",
        product: draughtBeer,
      })),
    });
    const listed = (ids: string[]) => ({
      revision: ids.length,
      lines: ids.map((id, index) =>
        line({ id, lineNo: index + 1, name: "Beer", unitPriceGross: "2.50", portion: true }),
      ),
    });
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(stored(["l1", "l2", "l3"]))
        .mockResolvedValue(stored(["l1", "l2", "l3", "l4"])),
      getTabLines: vi
        .fn()
        .mockResolvedValueOnce(listed(["l1", "l2", "l3"]))
        .mockResolvedValue(listed(["l1", "l2", "l3", "l4"])),
      updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 4 }),
    });
    const c = counter(el);
    // The bill holds money, so each portion is its own row.
    expect(c.store.lines.map((row) => row.quantity)).toEqual(["1", "1", "1"]);
    c.store.setLineQuantity(2, "2");
    emit(c, "counter-bill-pay", {});
    await flush(el);
    expect(dialog(el)!.lines.map((row) => row.lineNo)).toEqual([1, 2, 3, 4]);
  });

  it("offers to take the rest as a bill payment in place of the single payment, and files the invoice when it is paid", async () => {
    const takeBillPayment = vi.fn().mockResolvedValue(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        {
          workingOrderId: "wo-1",
          received: "120.00",
          outstanding: "0.00",
          status: "settled",
          captureWarning: { requestedAmount: "120.00", reportedAmount: "50.00" },
        },
        invoiceOf("120.00"),
      ),
    );
    const el = await retrieved({ takeBillPayment });
    expect(
      grid(el).shadowRoot!.querySelector<HTMLElement & { busy: boolean }>("till-tender-pay")!.busy,
    ).toBe(false);
    expect(text(payRest(el))).toBe(`${t("action.pay")} ${money("70.00")}`);
    const listReads = vi.mocked(api.listWorkingOrders).mock.calls.length;

    payRest(el)!.click();
    await flush(el);
    expect(api.getBillBalance).toHaveBeenCalledWith("wo-1");
    expect(dialog(el)!.way).toBe("whole");
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "50.00", "70.00"));
    await takeCash(el, { tendered: "70" });

    expect(takeBillPayment).toHaveBeenCalledWith("wo-1", expect.anything(), expect.anything());
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(api.pay).not.toHaveBeenCalled();
    expect(dialog(el)).toBeNull();
    const ticket = el.shadowRoot!.querySelector<HTMLElement & { result: TillSaleResult }>(
      "till-settlement-document-dialog",
    )!;
    expect(ticket.result.invoiceNumber).toBe("F-0007");
    const warning = ticket
      .shadowRoot!.querySelector("till-paid-screen")!
      .querySelector("[slot=message].form-message");
    expect(text(warning)).toContain(money("120.00"));
    expect(text(warning)).toContain(money("50.00"));
    expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(listReads);
  });

  it("reads the order and the held orders again after a payment that leaves some to pay", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { applied: "70.00", tendered: "70.00" },
          { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
        ),
      );
    const el = await retrieved({ takeBillPayment });
    const orderReads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
    const listReads = vi.mocked(api.listWorkingOrders).mock.calls.length;

    await payTheRest(el);

    expect(dialog(el)).not.toBeNull();
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "100.00", "20.00"));
    expect(vi.mocked(api.retrieveWorkingOrder).mock.calls.length).toBeGreaterThan(orderReads);
    expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(listReads);
  });

  it("reads nothing of the counter order when a payment is answered after the operator logged out", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((resolve) => (answer = resolve)),
    );
    const el = await retrieved({ takeBillPayment });
    await payTheRest(el);
    expect(takeBillPayment).toHaveBeenCalledOnce();

    emit(counter(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    const orderReads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
    answer(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
      ),
    );
    await flush(el);

    expect(dialog(el)).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(orderReads);
  });

  it("shows no ticket and reads nothing when the payment that issues the invoice is answered after the next operator signed in", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((resolve) => (answer = resolve)),
    );
    const el = await retrieved({ takeBillPayment });
    await payTheRest(el);
    emit(counter(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    const listReads = vi.mocked(api.listWorkingOrders).mock.calls.length;

    answer(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "120.00", outstanding: "0.00", status: "settled" },
        invoiceOf("120.00"),
      ),
    );
    await flush(el);

    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).toBeNull();
    expect(el.shadowRoot!.querySelector("till-counter-screen")).not.toBeNull();
    expect(api.listWorkingOrders).toHaveBeenCalledTimes(listReads);
  });

  it("holds the next operator's payment until an earlier operator's payment is answered late", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(() => new Promise<BillPaymentResult>((resolve) => (answer = resolve)))
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await retrieved({ takeBillPayment });
    await payTheRest(el);
    const earlier = sent()[0]!.submissionId;
    emit(counter(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
    await payTheRest(el);
    expect(dialog(el)!.busy).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
    expect(takeBillPayment).toHaveBeenCalledOnce();

    answer(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
      ),
    );
    await flush(el);
    expect(dialog(el)!.busy).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
    takeBillPayment.mockResolvedValueOnce(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
      ),
    );
    await payTheRest(el);

    expect(takeBillPayment).toHaveBeenCalledTimes(2);
    expect(sent().at(-1)!.submissionId).not.toBe(earlier);
  });

  it("holds the next operator's payment until an earlier operator's payment is refused", async () => {
    let refuseEarlier: (error: unknown) => void = () => {};
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<BillPaymentResult>((_resolve, reject) => (refuseEarlier = reject)),
      )
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await retrieved({ takeBillPayment });
    await payTheRest(el);
    const earlier = sent()[0]!.submissionId;
    emit(counter(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
    await payTheRest(el);
    expect(dialog(el)!.busy).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
    expect(takeBillPayment).toHaveBeenCalledOnce();

    refuseEarlier({ code: "session.expired", status: 401 });
    await flush(el);
    expect(dialog(el)!.busy).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
    takeBillPayment.mockResolvedValueOnce(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
      ),
    );
    await payTheRest(el);

    expect(takeBillPayment).toHaveBeenCalledTimes(2);
    expect(sent().at(-1)!.submissionId).toBe(earlier);
  });

  it("sends the next operator's same payment under the id of one that got no answer after its operator logged out", async () => {
    let failEarlier: (error: unknown) => void = () => {};
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<BillPaymentResult>((_resolve, reject) => (failEarlier = reject)),
      )
      .mockResolvedValue(
        takenOf(
          { applied: "70.00", tendered: "70.00" },
          { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
        ),
      );
    const el = await retrieved({ takeBillPayment });
    await payTheRest(el);
    emit(counter(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      failEarlier(new TypeError("Failed to fetch"));
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
    await payTheRest(el);

    const [earlier, next] = sent().map((request) => request.submissionId);
    expect(next).toBe(earlier);
  });

  it("keeps the unexpected extra visible after showing the paid ticket", async () => {
    const el = await retrieved({
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: invoiceOf("120.00"),
        captureWarning: { requestedAmount: "120.00", reportedAmount: "125.00" },
      }),
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([held({ outstanding: "120.00", hasPayments: false })]),
    });
    emit(counter(el), "collect-card", {});
    await flush(el);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).not.toBeNull();
    const receipt = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    const warning = receipt.shadowRoot!.querySelector("[slot=footer] .form-message");
    expect(text(warning)).toContain(money("120.00"));
    expect(text(warning)).toContain(money("125.00"));
    expect(el.shadowRoot!.querySelector("wt-toast[data-capture-warning]")).toBeNull();
  });

  it("pays a retrieved Counter bill on a reader and starts a new sale from Paid", async () => {
    const el = await retrieved({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([held({ hasPayments: false, outstanding: "120.00" })]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          workingOrderId: "wo-1",
          received: "0.00",
          payments: [],
          outstanding: "120.00",
        }),
      ),
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: {
          ...invoiceOf("120.00"),
          payment: paymentOf({
            applied: "120.00",
            method: "card",
            entry: "reader",
            tendered: null,
            change: null,
          }),
        },
      }),
    });
    emit(counter(el), "collect-card", {});
    await flush(el);
    expect(api.pay).toHaveBeenCalledOnce();
    expect(api.pay).toHaveBeenCalledWith(expect.objectContaining({ id: "wo-1" }));
    expect(api.takeBillPayment).not.toHaveBeenCalled();
    await page.getByRole("button", { name: "New sale", exact: true }).click({ timeout: 2000 });
    await flush(el);
    expect(counter(el).store.id).not.toBe("wo-1");
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
  });

  it("shows actual reader money and opens payment of the remainder after a short capture", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    onTestFinished(() => page.viewport(viewport.width, viewport.height));
    await page.viewport(1180, 820);
    const warning = {
      provider: "stripe",
      paymentRef: "card-1",
      workingOrderId: "wo-1",
      externalRef: "pi_1",
      requestedAmount: "120.00",
      reportedAmount: "50.00",
    };
    const balance = { ...counterBalance, captureWarning: warning };
    const el = await retrieved({
      pay: vi.fn().mockResolvedValue({ outcome: "partial", balance, captureWarning: warning }),
      getBillBalance: vi.fn().mockResolvedValue(balance),
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValue([held()]),
    });
    emit(counter(el), "collect-card", {});
    await flush(el);
    expect(api.pay).toHaveBeenCalledOnce();
    expect(dialog(el)).not.toBeNull();
    expect(inDialog(el, "[data-amount-pay] wt-top-bar")).toHaveProperty(
      "subtitle",
      `Ana · ${money("70.00")} to pay`,
    );
    expect(text(inDialog(el, "[data-capture-warning]"))).toContain(money("120.00"));
    expect(text(inDialog(el, "[data-capture-warning]"))).toContain(money("50.00"));
    expect(getComputedStyle(inDialog(el, "[data-capture-warning]")!).textAlign).toBe("center");
    expect(payRest(el)).not.toBeNull();
    const edge = counter(el)
      .shadowRoot!.querySelector(".basket-cell")!
      .getBoundingClientRect().left;
    expect(edge).toBeGreaterThan(0);
    expect(dialog(el)!.shadowRoot!.querySelector("wt-dialog")!.panelInset).toBeCloseTo(edge, 0);
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });

  it("says the parked orders could not refresh, not that the sale failed, when they cannot be read after a short capture", async () => {
    const el = await retrieved({
      pay: vi.fn().mockResolvedValue({ outcome: "partial", balance: counterBalance }),
      getBillBalance: vi.fn().mockResolvedValue(counterBalance),
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });

    emit(counter(el), "collect-card", {});
    await flush(el);

    expect(api.pay).toHaveBeenCalledOnce();
    const alertText = text(appRefusal(el));
    expect(alertText).not.toContain(t("sale.unconfirmed"));
    expect(alertText).not.toContain(t("sale.error"));
    expect(
      text(el.shadowRoot!.querySelector('[data-refresh-notice="held"] .refresh-message')),
    ).toBe(t("refresh.held"));
    expect(dialog(el)).not.toBeNull();
  });

  it("offers the bill payment once a card at the reader is refused because another till took a payment first", async () => {
    const el = await retrieved({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValue([held()]),
    });

    emit(counter(el), "collect-card", {});
    await flush(el);

    expect(api.pay).toHaveBeenCalledOnce();
    expect(payRest(el)).not.toBeNull();
  });

  it("keeps the message and the held list as they were when the held list cannot be read after such a refusal", async () => {
    const el = await retrieved({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });

    emit(counter(el), "confirm-payment", { method: "cash", amount: "120.00" });
    await flush(el);

    expect(text(alertShown(el))).toContain(t("bill.pay_with_bill_payments"));
    expect(payRest(el)).toBeNull();
  });

  it("opens one dialog for two presses, with no items to pick when the order's lines could not be read", async () => {
    const el = await retrieved({
      getTabLines: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });

    expect(api.getBillBalance).toHaveBeenCalledOnce();
    payRest(el)!.click();
    payRest(el)!.click();
    await flush(el);

    expect(el.shadowRoot!.querySelectorAll("till-bill-pay-dialog")).toHaveLength(1);
    expect(dialog(el)!.lines).toEqual([]);
    expect(api.getBillBalance).toHaveBeenCalledTimes(2);
  });

  describe("an edit made to the order in the basket", () => {
    const flan: TillProduct = {
      id: "flan",
      menuItemId: "offer-flan",
      name: "Flan",
      customerName: { es: "Flan casero" },
      pricingUnit: "each",
      unitPrice: "5.00",
      category: null,
      allergens: null,
      menuId: "cat-default",
      menuName: "Carta",
    };

    async function edited(overrides: Record<string, unknown>): Promise<TillApp> {
      const el = await retrieved(overrides);
      counter(el).store.addProduct(flan, "1");
      await flush(el);
      return el;
    }

    it("is saved and refreshes the Counter balance before the dialog opens", async () => {
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
      const el = await edited({ updateWorkingOrder });
      const counterReads = () =>
        vi.mocked(api.getBillBalance).mock.calls.filter(([, options]) => options?.signal);
      expect(counterReads()).toHaveLength(1);

      payRest(el)!.click();
      await flush(el);

      expect(counterReads()).toHaveLength(2);
      expect(updateWorkingOrder).toHaveBeenCalledWith(
        "wo-1",
        expect.objectContaining({ revision: 3 }),
      );
      expect(dialog(el)).not.toBeNull();
    });

    it("that is refused opens no dialog and says so", async () => {
      const el = await edited({
        updateWorkingOrder: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
      });

      payRest(el)!.click();
      await flush(el);

      expect(dialog(el)).toBeNull();
      expect(text(alertShown(el))).toBe(t("sale.error"));
    });

    it("refused because this is no longer the main server says so, in that refusal's words", async () => {
      const el = await edited({
        updateWorkingOrder: vi
          .fn()
          .mockRejectedValue({ code: "fiscal.chain_handed_over", status: 409, nodeId: "this-box" }),
      });

      payRest(el)!.click();
      await flush(el);

      expect(dialog(el)).toBeNull();
      const shown = text(alertShown(el));
      expect(shown).toBe(codeMessage("fiscal.chain_handed_over"));
      expect(shown).not.toBe(t("sale.error"));
    });

    it.each<[string, (el: TillApp) => void]>([
      ["Save", (el) => emit(counter(el), "park-order", {})],
      ["Pay", (el) => payRest(el)!.click()],
    ])(
      "refused at %s because the reopened order's receipt is from an earlier day says so",
      async (_, press) => {
        const updateWorkingOrder = vi
          .fn()
          .mockRejectedValue({ code: "bill.reopened_away", status: 409, workingOrderId: "wo-1" });
        const el = await edited({ updateWorkingOrder });

        press(el);
        await flush(el);

        expect(updateWorkingOrder).toHaveBeenCalledOnce();
        expect(text(alertShown(el))).toBe(codeMessage("bill.reopened_away"));
      },
    );

    it("saved from a copy another till changed opens no dialog", async () => {
      const el = await edited({
        updateWorkingOrder: vi
          .fn()
          .mockRejectedValue({ code: "working_order.out_of_date", status: 409 }),
      });

      payRest(el)!.click();
      await flush(el);

      expect(dialog(el)).toBeNull();
      expect(text(alertShown(el))).toBe(t("held.changed_elsewhere"));
    });

    it("answered after the operator logged out opens no dialog and says nothing", async () => {
      for (const outcome of ["saved", "refused"] as const) {
        let answer: { resolve: (value: unknown) => void; reject: (error: unknown) => void } = {
          resolve: () => {},
          reject: () => {},
        };
        const el = await edited({
          updateWorkingOrder: vi.fn(
            () => new Promise((resolve, reject) => (answer = { resolve, reject })),
          ),
        });
        payRest(el)!.click();
        await flush(el);

        emit(counter(el), "logout");
        await flush(el);
        if (outcome === "saved") answer.resolve({ revision: 4 });
        else answer.reject({ code: "server.internal", status: 500 });
        await flush(el);

        expect(dialog(el)).toBeNull();
        expect(appRefusal(el)).toBeNull();
        cleanupWidgets();
      }
    });
  });

  it("offers the bill payment once the single payment is refused because another till took a payment first", async () => {
    const el = await retrieved({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValue([held()]),
    });
    expect(payRest(el)).toBeNull();

    emit(counter(el), "confirm-payment", { method: "cash", amount: "120.00" });
    await flush(el);

    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(text(alertShown(el))).toContain(t("bill.pay_with_bill_payments"));
    pastEarlyPress();
    payRest(el)!.click();
    await flush(el);
    expect(dialog(el)).not.toBeNull();
  });

  it("lets a Counter order go and reads the held list again when the payment it got no answer for settled it but its receipt cannot be read", async () => {
    let settled = false;
    const getBillBalance = vi.fn(async () =>
      settled
        ? balanceOf({
            workingOrderId: "wo-1",
            status: "settled",
            received: "120.00",
            outstanding: "0.00",
            payments: [
              paymentOf(),
              paymentOf({
                id: "pay-2",
                submissionId: sent()[0]!.submissionId,
                applied: "70.00",
                tendered: "70.00",
              }),
            ],
          })
        : counterBalance,
    );
    const el = await retrieved({
      takeBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      getBillBalance,
      getFiledTicket: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
    });
    await payTheRest(el);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    settled = true;
    await closeBillPay(el);
    const listReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    payRest(el)!.click();
    await flush(el, 6);

    expect(api.getFiledTicket).toHaveBeenCalledWith("wo-1");
    expect(dialog(el)).toBeNull();
    expect(appRefusal(el)?.textContent).toContain(t("bill_pay.ticket_unread"));
    expect(counter(el).store.id).not.toBe("wo-1");
    expect(counter(el).store.lines).toEqual([]);
    expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(listReads);
  });

  it("retries the same Counter payment from Find bill, drawing no guests field and sending no guests", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await foundCounterBill({ takeBillPayment });
    await type(el, "amount", "70");
    await takeCash(el, { tendered: "70" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const first = takeBillPayment.mock.calls.length;

    expect(inDialog(el, '[name="guests"]')).toBeNull();
    takeBillPayment.mockResolvedValueOnce(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "120.00", outstanding: "0.00", status: "settled" },
        invoiceOf("120.00"),
      ),
    );
    await press(el, "[data-pay-confirm]");

    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(first + 1);
    expect(new Set(sent().map((request) => request.submissionId)).size).toBe(1);
    for (const request of sent()) expect(request).not.toHaveProperty("guestCount");
    expect(sent()[first]).toEqual(sent()[0]);
  });

  it("saves a counter order's full invoice choice and sends one payment", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { applied: "70.00", tendered: "70.00" },
          { workingOrderId: "wo-1", received: "120.00", outstanding: "0.00", status: "settled" },
          invoiceOf("120.00"),
        ),
      );
    const el = await retrieved({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, formFactor: counterFormFactor, fullInvoices: true }),
      takeBillPayment,
      setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 4 }),
    });
    emit(counter(el), "choose-invoice");
    await flush(el);
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ann Walker",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await flush(el);
    payRest(el)!.click();
    await flush(el);
    await takeCash(el, { tendered: "70" });

    expect(api.setOrderInvoiceChoice).toHaveBeenCalledWith(
      "wo-1",
      expect.objectContaining({
        invoiceType: "F1",
        recipient: expect.objectContaining({ taxId: "12345678Z", legalName: "Ann Walker" }),
      }),
    );
    expect(sent()).toHaveLength(1);
  });

  it.each([
    ["the rest", null],
    ["an amount", "30"],
  ] as const)(
    "takes %s in cash at the Counter on one press with one check and one take",
    async (_, amount) => {
      const taken = deferred<unknown>();
      const el = await retrieved({
        previewBillPayment: vi.fn().mockResolvedValue(cash(amount ?? "70.00", "0.00")),
        takeBillPayment: vi.fn(() => taken.promise),
      });
      payRest(el)!.click();
      await flush(el);
      if (amount !== null) {
        await choosePayWay(el, "contribution");
        await type(el, "amount", amount);
        // The payer’s receipt is chosen on the amount screen, before Cash.
        await expect
          .poll(() => inDialog(el, "[data-amount-receipt] wt-segmented-control"))
          .not.toBeNull();
        await answerOwnReceipt(el, "no");
      }
      const tendered = amount ?? "70";
      await typeCash(el, tendered);
      const checks = vi.mocked(api.previewBillPayment).mock.calls.length;
      await press(el, "[data-pay-continue]");

      await expect.poll(() => sent().length).toBe(1);
      expect(inDialog(el, "[data-cash-pay]")).not.toBeNull();
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
      taken.resolve(
        takenOf(
          { applied: amount ?? "70.00", tendered: amount ?? "70.00" },
          { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
        ),
      );
      await flush(el);
      const expectedEdit = null;
      const way =
        amount === null ? { kind: "share", shareOf: 1 } : { kind: "contribution", amount };
      expect(vi.mocked(api.previewBillPayment).mock.calls.slice(checks)).toEqual([
        [
          "wo-1",
          { expectedEdit, ...way, method: "cash", tendered },
          { signal: expect.any(AbortSignal) },
        ],
      ]);
      expect(sent()).toEqual([
        {
          expectedEdit,
          ...way,
          method: "cash",
          tendered,
          applied: amount ?? "70.00",
          tip: "0.00",
          submissionId: expect.any(String),
          shownInvoice: null,
        },
      ]);
    },
  );

  it("keeps a retrieved table bill's editing observation when paying it at the Counter", async () => {
    const el = await retrieved({});
    const expectedEdit = { billId: "wo-1", editorVersion: 7, draftId: null, draftRevision: null };
    const stored = await api.retrieveWorkingOrder("wo-1");
    vi.mocked(api.retrieveWorkingOrder).mockResolvedValue({ ...stored, expectedEdit });
    vi.mocked(api.listWorkingOrders).mockResolvedValue([held({ partyId: "v1" })]);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
    payRest(el)!.click();
    await flush(el);
    await type(el, "tendered", "70");
    await press(el, "[data-pay-continue]");
    expect(api.previewBillPayment).toHaveBeenCalledWith(
      "wo-1",
      expect.objectContaining({ expectedEdit }),
      { signal: expect.any(AbortSignal) },
    );
  });
});

describe("till-app: paying a bill in parts", () => {
  function twoContributions() {
    let latest = balanceOf();
    const first = paymentOf({ applied: "50.00", tendered: "50.00" });
    const second = paymentOf({ id: "pay-2", applied: "70.00", tendered: "70.00" });
    const answers = [
      takenOf(first, { received: "50.00", outstanding: "70.00", payments: [first] }),
      takenOf(
        second,
        { received: "120.00", outstanding: "0.00", status: "settled", payments: [first, second] },
        invoiceOf("120.00"),
      ),
    ];
    return {
      takeBillPayment: vi.fn(async () => {
        const answer = answers.shift()!;
        latest = answer.balance;
        return answer;
      }),
      previewBillPayment: vi.fn(async (_id: string, ask: BillPaymentAsk) => {
        const applied =
          ask.amount === undefined ? latest.outstanding : Number(ask.amount).toFixed(2);
        return ask.method === "card"
          ? { ...cash(applied, "0.00"), charged: applied, change: null }
          : cash(applied, "0.00");
      }),
      getBillBalance: vi.fn(async () => latest),
      getPartyBills: vi.fn(async () => [
        billOf({
          outstanding: latest.outstanding,
          hasPayments: latest.received !== "0.00",
        }),
      ]),
    };
  }

  async function contribute(el: TillApp, amount: string): Promise<void> {
    await type(el, "amount", amount);
    await type(el, "tendered", amount);
    await press(el, "[data-pay-continue]");
  }

  const guestsField = (el: TillApp) =>
    inDialog(el, '[name="guests"]') as unknown as { value: string } | null;

  it("the contribution that completes the bill draws no guests field and sends no guestCount key", async () => {
    const { el } = await mountApp(twoContributions());
    await openTable(el);
    await openDialog(el, "contribution");

    await contribute(el, "50");
    await press(el, "[data-pay-rest]");
    await type(el, "amount", "70");
    await type(el, "tendered", "70");
    expect(guestsField(el)).toBeNull();
    expect(sent()).toHaveLength(1);
    await press(el, "[data-pay-continue]");

    expect(sent()).toHaveLength(2);
    expect(sent()[1]).not.toHaveProperty("guestCount");
  });
});

describe("till-app: the owner's split after a contribution", () => {
  it("moves two items to a bill of their own, pays it with its invoice at once, and leaves the original owing €40.00 with €50.00 still applied", async () => {
    const contribution = paymentOf({ applied: "50.00" });
    const original = { tabLines: [paella, chuleton, ensalada] };
    const moved = [
      line({ lineNo: 1, name: "Cake", unitPriceGross: "12.00", id: "line-t" }),
      line({ lineNo: 2, name: "Wine", unitPriceGross: "18.00", id: "line-v" }),
    ];
    let split = false;
    const newBill = billOf({
      workingOrderId: "wo-check",
      billNumber: 2,
      total: "30.00",
      outstanding: "30.00",
    });
    const getPartyBills = vi.fn(async () =>
      split
        ? [billOf({ total: "90.00", outstanding: "40.00", hasPayments: true }), newBill]
        : [billOf({ outstanding: "70.00", hasPayments: true })],
    );
    const getTabLines = vi.fn(async (billId: string) => ({
      lines: billId === "wo-check" ? moved : split ? original.tabLines : bill120,
      revision: 0,
    }));
    const getBillBalance = vi.fn(async (billId: string) =>
      billId === "wo-check"
        ? balanceOf({ workingOrderId: "wo-check", total: "30.00", outstanding: "30.00" })
        : balanceOf({
            total: split ? "90.00" : "120.00",
            received: "50.00",
            outstanding: split ? "40.00" : "70.00",
            payments: [contribution],
          }),
    );
    const moveDishes = vi.fn(async () => {
      split = true;
      return { billId: "wo-check" };
    });
    const takeBillPayment = vi.fn().mockResolvedValue(
      takenOf(
        { kind: "share", applied: "30.00", tendered: "30.00" },
        {
          workingOrderId: "wo-check",
          total: "30.00",
          received: "30.00",
          outstanding: "0.00",
          status: "settled",
        },
        invoiceOf("30.00"),
      ),
    );
    const { el } = await mountApp({
      getPartyBills,
      getTabLines,
      getBillBalance,
      moveDishes,
      previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
      takeBillPayment,
      getTablesState: vi
        .fn()
        .mockResolvedValue([heldTable({ billCount: 2, outstanding: "70.00" })]),
    });
    const order = await openTable(el);

    emit(order, "move-dishes", { lineIds: ["line-4", "line-5"], toBillId: null });
    await flush(el);
    expect(tableOrder(el).orderId).toBe("wo-check");
    await openDialog(el, "items");
    await pressPayDish(el, 1);
    await pressPayDish(el, 2);
    await takeCash(el, { tendered: "30" });

    expect(takeBillPayment.mock.calls[0]![0]).toBe("wo-check");
    const ticket = el.shadowRoot!.querySelector<HTMLElement & { result: TillSaleResult }>(
      "till-settlement-document-dialog",
    )!;
    expect(ticket.result.total).toBe("30.00");

    emit(ticket, "settlement-close");
    await flush(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    const back = await (async () => {
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
      const screen = tableOrder(el);
      return screen;
    })();
    expect(back.orderId).toBe("wo-4");
    expect(text(back.shadowRoot!.querySelector("[data-bill-totals] [data-last]"))).toBe(
      `${t("bill_pay.outstanding")} ${money("40.00")}`,
    );
    await openDialog(el, "rest");
    expect(shownBalance(el)).toEqual(balanceShows("90.00", "50.00", "40.00"));
  });
});

it("shows Retry for an overpaid table bill only after the balance read fails", async () => {
  const pending = deferred<BillBalance>();
  const balance = balanceOf({
    received: "125.00",
    outstanding: "-5.00",
    overpaid: "5.00",
    payments: [paymentOf({ applied: "125.00", tendered: "125.00" })],
  });
  const getBillBalance = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(balance);
  const { el } = await mountApp({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ hasPayments: true, outstanding: "-5.00", overpaid: "5.00" })]),
    getBillBalance,
  });
  const order = await openTable(el, ["payment.take"]);
  const root = order.shadowRoot!;
  const retry = () => root.querySelector<HTMLElement>(".bill-order-totals [data-first-read-retry]");
  const pay = () => root.querySelector("[data-pay-sheet], [data-pay-rest], till-tender-pay");

  expect(getBillBalance).toHaveBeenCalledWith("wo-4");
  expect(retry()).toBeNull();
  expect(pay()).toBeNull();
  expect(root.textContent).toContain(t("bill_pay.reading"));

  pending.reject(new Error("balance read failed"));
  await flush(el);
  expect(retry()).not.toBeNull();
  expect(pay()).toBeNull();
  retry()!.click();
  await flush(el);
  expect(getBillBalance).toHaveBeenCalledTimes(2);
  expect(retry()).toBeNull();
  expect(root.querySelector("[data-give-back]")).not.toBeNull();
});

describe("till-app: switching bills reads the balance of the bill now shown", () => {
  const partPaid = (workingOrderId: string, billNumber: number) =>
    billOf({ workingOrderId, billNumber, outstanding: "70.00", hasPayments: true });
  const holding = (workingOrderId: string, received: string) =>
    balanceOf({
      workingOrderId,
      received,
      outstanding: "70.00",
      payments: [paymentOf({ applied: received, tendered: received })],
    });
  const receivedLine = (el: TillApp) =>
    tableOrder(el).shadowRoot!.querySelector("[data-bill-received]");
  const balanceReads = () => vi.mocked(api.getBillBalance).mock.calls.map(([id]) => id);

  /** A balance read per bill that answers only when `answer` is called with that bill's id. */
  function heldBalances(received: Record<string, string>) {
    const waiting = new Map<string, () => void>();
    return {
      answer: (id: string) => waiting.get(id)!(),
      getBillBalance: vi.fn(
        (id: string) =>
          new Promise<BillBalance>((resolve) => {
            waiting.set(id, () => resolve(holding(id, received[id]!)));
          }),
      ),
    };
  }

  it("reads the balance of a part-paid bill it switches to and shows what it has taken", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf(), partPaid("wo-5", 2)]),
      getBillBalance: vi.fn(async (id: string) => holding(id, "30.00")),
    });
    const order = await openTable(el);
    expect(balanceReads()).toEqual([]);

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(balanceReads()).toEqual(["wo-5"]);
    expect(text(receivedLine(el))).toContain(money("30.00"));
  });

  it("reads nothing for a bill with no payments, and drops the last bill's balance", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          partPaid("wo-4", 1),
          billOf({ workingOrderId: "wo-5", billNumber: 2, outstanding: "20.00" }),
        ]),
      getBillBalance: vi.fn(async (id: string) => holding(id, "50.00")),
    });
    const order = await openTable(el);
    expect(balanceReads()).toEqual(["wo-4"]);

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(balanceReads()).toEqual(["wo-4"]);
    expect(tableOrder(el).billBalance).toBeNull();
    expect(receivedLine(el)).toBeNull();
  });

  it("draws none of the last bill's money while the next bill's balance has no answer", async () => {
    const reads = heldBalances({ "wo-4": "50.00", "wo-5": "30.00" });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partPaid("wo-4", 1), partPaid("wo-5", 2)]),
      getBillBalance: reads.getBillBalance,
    });
    const order = await openTable(el);
    reads.answer("wo-4");
    await flush(el);
    expect(text(receivedLine(el))).toContain(money("50.00"));

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(tableOrder(el).billBalance?.workingOrderId).toBe("wo-4");
    expect(receivedLine(el)).toBeNull();
    expect(balanceReads()).toEqual(["wo-4", "wo-5"]);

    reads.answer("wo-5");
    await flush(el);
    expect(text(receivedLine(el))).toContain(money("30.00"));
  });

  it("ends on the last bill's balance when the first switch's read answers after it", async () => {
    const reads = heldBalances({ "wo-5": "30.00", "wo-9": "40.00" });
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), partPaid("wo-5", 2), partPaid("wo-9", 3)]),
      getBillBalance: reads.getBillBalance,
    });
    const order = await openTable(el);

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);
    emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-9" });
    await flush(el);
    expect(balanceReads()).toEqual(["wo-5", "wo-9"]);

    reads.answer("wo-9");
    await flush(el);
    reads.answer("wo-5");
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-9");
    expect(tableOrder(el).billBalance?.workingOrderId).toBe("wo-9");
    expect(text(receivedLine(el))).toContain(money("40.00"));
  });

  it("reads only the last bill's balance when two switches are asked for at once", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), partPaid("wo-5", 2), partPaid("wo-9", 3)]),
      getBillBalance: vi.fn(async (id: string) => holding(id, id === "wo-9" ? "40.00" : "30.00")),
    });
    const order = await openTable(el);

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    emit(order, "switch-bill", { workingOrderId: "wo-9" });
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-9");
    expect(balanceReads()).toEqual(["wo-9"]);
    expect(text(receivedLine(el))).toContain(money("40.00"));
  });
});

it("takes a first cash contribution on a presented bill before its invoice is issued", async () => {
  const takeBillPayment = vi
    .fn()
    .mockResolvedValue(
      takenOf(
        { applied: "30.00", tendered: "30.00", change: "0.00" },
        { status: "placed", received: "30.00", outstanding: "90.00" },
      ),
    );
  const { el } = await mountApp({
    getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
    getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
    previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
    takeBillPayment,
  });
  const order = await openTable(el);
  await showBillFooter(order);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);

  const whole = el.shadowRoot!.querySelector("till-presented-pay-dialog");
  const split = whole?.shadowRoot?.querySelector<HTMLElement>("[data-presented-pay-parts]");
  expect(split).toBeDefined();
  split!.click();
  await flush(el);
  expect(dialog(el)).not.toBeNull();
  const part = inDialog(el, '[data-quiet-pay-way="contribution"]');
  expect(part).not.toBeNull();
  part!.click();
  await flush(el);
  await type(el, "amount", "30.00");
  await takeCash(el, { tendered: "30.00" });
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
  expect(takeBillPayment).toHaveBeenCalledWith(
    "wo-4",
    expect.objectContaining({ kind: "contribution", applied: "30.00", tendered: "30.00" }),
    expect.anything(),
  );
  await flush(el);
  expect(shownBalance(el)).toEqual(balanceShows("120.00", "30.00", "90.00"));
});

it("offers whole payment on a presented bill that already has an invoice", async () => {
  const { el } = await mountApp({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
  });
  const order = await openTable(el);
  await showBillFooter(order);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  const whole = el.shadowRoot!.querySelector("till-presented-pay-dialog")!.shadowRoot!;
  expect(whole.querySelector("[data-quiet-pay-cash]")).not.toBeNull();
  expect(whole.querySelector("[data-presented-pay-parts]")).toBeNull();
});

it("a handheld opens the remaining bill payment after a short presented-bill capture", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const balance = balanceOf({
    status: "placed",
    received: "110.00",
    outstanding: "10.00",
    captureWarning: { requestedAmount: "120.00", reportedAmount: "110.00" },
  });
  const equipment = equipmentWith(equipmentItem("r2", "Reader 2", { provider: "sumup" }));
  const getDeviceEquipment = vi.fn().mockResolvedValue(equipment);
  const { promise, resolve } = deferred<{
    outcome: "partial";
    balance: BillBalance;
  }>();
  const { el } = await mountApp({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      formFactor: "pos",
      capabilities: ["integrated-card-payment", "take-cash", "hand-keyed-card-payment"],
      cardProvider: "sumup_cloud",
      activeReaders: [{ id: "r2", name: "Reader 2", provider: "sumup_cloud" }],
      defaultReaderId: "r2",
    }),
    getDeviceIdentity: vi
      .fn()
      .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
    getDeviceEquipment,
    getBillBalance: vi.fn().mockResolvedValue(balance),
    pay: vi.fn(() => promise),
    smallScreen: true,
  });
  const order = await openTable(el);
  await showBillFooter(order);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  const presented = el.shadowRoot!.querySelector<HTMLElement>("till-presented-pay-dialog")!;
  expect(presented).not.toBeNull();
  emit(presented, "presented-pay", { method: "card", readerId: "r2" });
  await vi.waitFor(() => expect(api.pay).toHaveBeenCalledOnce());
  getDeviceEquipment.mockResolvedValue({ ...equipment, notices: [diskFullNotice] });
  await pollDiskNotice(el);
  expect(el.shadowRoot!.querySelector("wt-stop-screen")).toBeNull();
  getDeviceEquipment.mockResolvedValue(equipment);
  vi.advanceTimersByTime(15_000);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-notice-strip")?.notices).toEqual([]),
  );
  resolve({ outcome: "partial", balance });
  await flush(el);
  expect(api.pay).toHaveBeenCalledOnce();
  expect(el.shadowRoot!.querySelector("till-presented-pay-dialog")).toBeNull();
  expect(dialog(el)).not.toBeNull();
  expect(text(inDialog(el, "[data-capture-warning]"))).toContain(money("110.00"));
  expect(shownBalance(el)).toEqual(balanceShows("120.00", "110.00", "10.00"));
  expect(api.takeBillPayment).not.toHaveBeenCalled();
});

describe("till-app: a part payer's own receipt", () => {
  function partPaid(bill: Partial<PartyBill> = {}) {
    return {
      previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
      takeBillPayment: vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "30.00", tendered: "30.00" },
            { received: "30.00", outstanding: "90.00" },
          ),
        ),
      getPartyBills: vi.fn(async () => [billOf(bill)]),
    };
  }

  async function toTake(el: TillApp, answer?: "yes" | "no"): Promise<void> {
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "30");
    if (answer === undefined)
      expect(inDialog(el, "[data-amount-receipt] wt-segmented-control")).toBeNull();
    else await answerOwnReceipt(el, answer);
    await takeCash(el, { tendered: "30" });
  }

  it.each([
    ["yes", { ownReceipt: true }],
    ["no", {}],
  ] as const)("answered %s, sends the payment so", async (answer, extra) => {
    const { el } = await mountApp(partPaid());
    await toTake(el, answer);

    expect(sent()).toHaveLength(1);
    if (answer === "yes") expect(sent()[0]).toMatchObject(extra);
    else expect(sent()[0]).not.toHaveProperty("ownReceipt");
  });

  it("asks nothing on a bill that has an invoice", async () => {
    const { el } = await mountApp(partPaid({ invoiceNumber: "F-0007" }));
    await toTake(el);

    expect(inDialog(el, "[data-pay-own-receipt]")).toBeNull();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).not.toHaveProperty("ownReceipt");
  });

  it("offers a separate invoice on a bill set for one and sends the choice", async () => {
    const own = paymentOf({ applied: "30.00", tendered: "30.00", hasTicket: true });
    const { el } = await mountApp({
      ...partPaid({ invoiceType: "F1", recipient: acme }),
      takeBillPayment: vi
        .fn()
        .mockResolvedValue(
          takenOf(own, { received: "30.00", outstanding: "90.00", payments: [own] }),
        ),
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("receipt", BAR_PRINTER, [BAR_PRINTER])],
      }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "30");
    const invoiceChoice = inDialog(el, "[data-amount-receipt] wt-segmented-control");
    expect(invoiceChoice).toHaveProperty("label", "Receipt for this amount");
    expect(invoiceChoice).toHaveProperty("value", "part");
    expect(inDialog(el, "[data-amount-receipt]")!.textContent!.trim()).toBe("");
    await answerOwnReceipt(el, "yes");
    await takeCash(el, { tendered: "30" });

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ ownReceipt: true });
    expect(paidScreen(el)?.receiptLine).toBe("Separate invoice sent to Barra");
  });
});

describe("till-app: the Cash screen's read of the cash chosen", () => {
  const cardFigure: AllocationPreview = {
    kind: "allocated",
    applied: "120.00",
    tip: "0.00",
    change: null,
    charged: "120.00",
  };
  const cashAsks = (preview: { mock: { calls: unknown[][] } }) =>
    preview.mock.calls
      .map(([, ask]) => ask as BillPaymentAsk)
      .filter((ask) => ask.method === "cash")
      .map((ask) => ask.tendered);
  const shownChange = (el: TillApp) => text(inDialog(el, "[data-cash-change] strong"));
  const bottom = (el: TillApp) => inDialog(el, "[data-cash-pay] wt-form-actions")!.error;

  async function openCash(el: TillApp) {
    await openTable(el);
    await openDialog(el, "rest");
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await press(el, "[data-quiet-pay-cash]");
  }

  async function tap(el: TillApp, label: string) {
    const tile = [
      ...dialog(el)!.shadowRoot!.querySelectorAll<HTMLElement & { label: string }>(
        "[data-cash-tile]",
      ),
    ].find((each) => each.label === label)!;
    tile.click();
    await flush(el);
  }

  it("reads the same cash again when Exact is tapped after its read was lost", async () => {
    let lost = false;
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      if (ask.method !== "cash") return cardFigure;
      if (!lost) {
        lost = true;
        throw new TypeError("Failed to fetch");
      }
      return cash("120.00", "0.00");
    });
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);

    await tap(el, t("bill_pay.cash_exact"));
    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["120.00"]);
    await flush(el);
    await tap(el, t("bill_pay.cash_exact"));

    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["120.00", "120.00"]);
    await expect.poll(() => shownChange(el)).toBe(money("0.00"));
    expect(paymentStart(el)!.disabled).toBe(false);
  });

  it("does not read the same cash again while its read is still out", async () => {
    const out = deferred<AllocationPreview>();
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) =>
      ask.method === "cash" ? out.promise : cardFigure,
    );
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);

    await tap(el, t("bill_pay.cash_exact"));
    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["120.00"]);
    await tap(el, t("bill_pay.cash_exact"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(cashAsks(previewBillPayment)).toEqual(["120.00"]);
    expect(paymentStart(el)!.disabled).toBe(true);
    out.resolve(cash("120.00", "0.00"));
    await expect.poll(() => paymentStart(el)!.disabled).toBe(false);
  });

  it("after a refused read, Continue asks the box itself and opens the confirmation", async () => {
    let refused = false;
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      if (ask.method !== "cash") return cardFigure;
      if (!refused) {
        refused = true;
        throw { code: "server.internal", status: 500 };
      }
      return cash("120.00", "10.00");
    });
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);

    await tap(el, "€130");
    await expect.poll(() => bottom(el)).toBe(codeMessage("server.internal"));
    expect(shownChange(el)).toBe("–");
    expect(paymentStart(el)!.disabled).toBe(false);
    expect(text(paymentStart(el))).toBe(t("bill_pay.continue"));

    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    expect(cashAsks(previewBillPayment)).toEqual(["130.00", "130.00"]);
    expect(text(inDialog(el, "[data-pay-change] dd"))).toBe(money("10.00"));
  });

  it("reads the cash again when the press's check finds it short after the bill grew, and holds the button", async () => {
    let grown = false;
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      if (ask.method !== "cash") return grown ? { ...cardFigure, applied: "140.00" } : cardFigure;
      if (grown) throw { code: "management.request_invalid", field: "tendered" };
      return cash("120.00", "10.00");
    });
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);
    await tap(el, "€130");
    await expect.poll(() => shownChange(el)).toBe(money("10.00"));
    expect(paymentStart(el)!.disabled).toBe(false);

    grown = true;
    await press(el, "[data-pay-continue]");
    await flush(el);

    expect(cashAsks(previewBillPayment)).toEqual(["130.00", "130.00", "130.00"]);
    await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("140.00"));
    expect(shownChange(el)).toBe("–");
    expect(paymentStart(el)!.disabled).toBe(true);
    expect(cashError(el)).toBe(t("bill_pay.tendered_short"));
    expect(bottom(el)).toBe("");
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
  });

  async function keys(el: TillApp, pressed: string[]) {
    const pad = inDialog(el, "till-numeric-pad")!.shadowRoot!;
    for (const key of pressed) {
      pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
      await el.updateComplete;
    }
  }

  async function back(el: TillApp) {
    inDialog(el, "[data-cash-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await el.updateComplete;
  }

  it("keeps the read of a typed amount when its tile is then tapped for the same cash", async () => {
    const out = deferred<AllocationPreview>();
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) =>
      ask.method === "cash" ? out.promise : cardFigure,
    );
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);
    await keys(el, ["1", "2", "0", ".", "0", "0"]);
    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["120.00"]);

    await tap(el, t("bill_pay.cash_exact"));
    out.resolve(cash("120.00", "0.00"));

    await expect.poll(() => shownChange(el)).toBe(money("0.00"));
    expect(paymentStart(el)!.disabled).toBe(false);
  });

  it("forgets the cash read still out when Cash is discarded, and Cash then opens clean", async () => {
    const out = deferred<AllocationPreview>();
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) =>
      ask.method === "cash" ? out.promise : cardFigure,
    );
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);
    await tap(el, "€130");
    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["130.00"]);

    await back(el);
    await expect.poll(() => inDialog(el, "[data-cash-pay]")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false).toBe(false);
    out.reject({ code: "server.internal", status: 500 });
    await flush(el);

    expect(dialog(el)!.refusal).toBeNull();
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await press(el, "[data-quiet-pay-cash]");
    expect(bottom(el)).toBe("");
    expect(shownChange(el)).toBe("–");
  });

  it("drops a refusal of the cash chosen before, once other cash is typed", async () => {
    const first = deferred<AllocationPreview>();
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      if (ask.method !== "cash") return cardFigure;
      return ask.tendered === "125.00" ? first.promise : cash("120.00", "80.00");
    });
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);
    await tap(el, "€125");
    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["125.00"]);
    const balanceReads = vi.mocked(api.getBillBalance).mock.calls.length;

    const pad = inDialog(el, "till-numeric-pad")!.shadowRoot!;
    for (const key of ["2", "0", "0"]) {
      pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
      await el.updateComplete;
    }
    first.reject({ code: "server.internal", status: 500 });
    await flush(el);

    expect(dialog(el)!.refusal).toBeNull();
    expect(bottom(el)).toBe("");
    expect(vi.mocked(api.getBillBalance).mock.calls.length).toBe(balanceReads);
    await expect.poll(() => shownChange(el)).toBe(money("80.00"));
    expect(bottom(el)).toBe("");
    expect(cashAsks(previewBillPayment)).toEqual(["125.00", "200"]);
  });
});
