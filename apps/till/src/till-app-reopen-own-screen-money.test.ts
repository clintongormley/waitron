import { page } from "vitest/browser";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { banner, emit, flush, mountApp, saleResult, till } from "../test/party-app-fixture.js";
import { liveReadFixture } from "../test/live-connection.js";
import { deferred } from "../test/clock-app.js";
import type { PendingDiscountView } from "@waitron/shared";
import type { BillPaymentView, BillRefundResult, BillRefundView } from "./api/payments-api.js";
import type { TillApp } from "./till-app.js";
import {
  CLOSE,
  ID,
  back,
  balance,
  bills,
  billsShown,
  box,
  boxApi,
  openBills,
  reopenedRow,
  card,
  closeChanged,
  closePage,
  foot,
  refundOffered,
  inOwn,
  inPage,
  line,
  openFromBills,
  own,
  press,
  pressClose,
  receipt,
  reopenAfterFinish,
  resetBox,
  said,
  wine,
} from "./till-app-reopen-own-screen.test-helpers.js";
import { codeMessage } from "./i18n/codes.js";
import { menuGone, sheet as checkSheet } from "./till-app-discounts.test-helpers.js";
import { discountSheet, tapDiscountKind } from "./widgets/test-helpers.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();
beforeEach(() => {
  vi.setSystemTime(new Date("2026-10-17T10:00:00Z"));
  resetBox();
});
afterEach(() => {
  vi.useRealTimers();
});

/** The bill once €20.00 has come off it: paid €60.00, of which `over` is still too much. */
function overpaid(over = "20.00", refunds: Partial<BillRefundView>[] = []) {
  box.unchanged = false;
  const money = { total: "40.00", outstanding: `-${over}`, overpaid: over };
  const { invoiceType = "F2", recipient = null } = box.bill;
  box.bill = { ...money, invoiceType, recipient };
  const received = (40 + Number(over)).toFixed(2);
  const shares = [{ paymentId: "pay-1", amount: over }];
  const cash = { method: "cash", maximum: over, available: true, reason: null, shares } as const;
  box.balance = {
    ...money,
    received,
    payments: [paidCard(refunds)],
    refundDestinations: {
      overpaid: [cash, { ...cash, method: "card", paymentId: "pay-1" }],
      keptTip: [],
    },
  };
}
const paidCard = (refunds: Partial<BillRefundView>[]): BillPaymentView => ({
  ...card,
  method: "card",
  entry: "reader",
  refunds: refunds as BillRefundView[],
});
const refundOf = (over: Partial<BillRefundView> = {}): BillRefundView => ({
  id: "r-1",
  paymentId: "pay-1",
  submissionId: "rs-1",
  appliedAmount: "20.00",
  tipAmount: "0.00",
  reason: "",
  state: "completed",
  createdAt: "2026-10-16T10:00:00.000Z",
  completedAt: "2026-10-16T10:00:00.000Z",
  ...over,
});

/** An overpaid bill that also holds a booking's payment. */
function overpaidWithBooking() {
  overpaid();
  const [paid] = box.balance.payments!;
  const booking = { ...paid!, id: "booking", method: "booking_advance", applied: "10.00" } as const;
  box.balance.payments = [
    { ...paid!, applied: "50.00" },
    { ...booking, hasTicket: true },
  ];
}

/** The box once the refund has gone through on any other bill: exactly paid, and still open. */
function paidExactly() {
  const money = { total: "40.00", outstanding: "0.00", overpaid: "0.00" };
  box.bill = { ...box.bill, ...money };
  box.balance = { ...money, received: "40.00", payments: [paidCard([refundOf()])] };
}
/** The bill once it is closed with one correction. */
function closedByRefund() {
  box.reopened = false;
  box.receipt = { saleId: "sale-r", workingOrderId: null };
  box.balance = { ...box.balance, status: "settled", received: "40.00", overpaid: "0.00" };
}
const answer = (
  refund: BillRefundView,
  over: Partial<BillRefundResult> = {},
): BillRefundResult => ({
  refund,
  balance: { ...balance, ...box.balance },
  replayed: false,
  ...over,
});

const window = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-refund-dialog");
const inWindow = (el: TillApp, selector: string) =>
  window(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(selector);

async function openRefund(el: TillApp) {
  await expect.poll(() => refundOffered(el)).toContain("Refund");
  press(el, "[data-give-back]");
  await expect.poll(() => window(el) && inWindow(el, "[data-refund-continue]")).toBeTruthy();
  await flush(el);
}
async function sendRefund(el: TillApp) {
  await expect.poll(() => inWindow(el, "[data-refund-continue]")!.disabled).toBe(false);
  pastEarlyPress();
  inWindow(el, "[data-refund-continue]")!.click();
}
const news = (stream: ReturnType<typeof liveReadFixture>, type = "working_orders") => {
  stream.event("ready");
  stream.event("change", JSON.stringify([{ type }]));
};
const receiptsRead = (api: Awaited<ReturnType<typeof openFromBills>>["api"]) =>
  api.getTransactionReceipt!.mock.calls.map(([saleId]) => saleId as string);

describe("Refund on a finished table's reopened bill", () => {
  it("Back leaves a refunded bill open even when its receipt needs no change", async () => {
    overpaidWithBooking();
    box.unchanged = true;
    const { el, api } = await reopenAfterFinish({
      refundBillPayment: vi.fn(async () => {
        const [paid, booking] = box.balance.payments!;
        paidExactly();
        box.balance.payments = [{ ...paid!, refunds: [refundOf()] }, booking!];
        return answer(refundOf());
      }),
    });
    await openRefund(el);
    await sendRefund(el);
    await expect.poll(() => foot(el)).toEqual(CLOSE);
    back(el);
    await expect.poll(() => billsShown(el)).toBe(true);
    await flush(el);
    expect(api.closeReopenedBill!).not.toHaveBeenCalled();
  });

  it.each(["after", "before"])(
    "opens the corrected receipt once when the bill is closed by the time the refund answers, with the box's news %s its answer",
    async (order) => {
      overpaidWithBooking();
      const stream = liveReadFixture();
      const sent = deferred<BillRefundResult>();
      const refundBillPayment = vi.fn(() => {
        closedByRefund();
        return sent.promise;
      });
      const { el, api } = await openFromBills({ readLiveEvents: stream.read, refundBillPayment });
      expect(refundOffered(el)).toBe("Refund €20.00");
      expect(foot(el)).toEqual(CLOSE);
      await openRefund(el);
      expect(window(el)!.overpaid!.bill).toBe("Table 12 · 15 Oct");
      await sendRefund(el);
      await expect.poll(() => refundBillPayment).toHaveBeenCalledOnce();
      expect(refundBillPayment.mock.lastCall).toEqual([
        ID,
        "pay-1",
        expect.objectContaining({ appliedAmount: "20.00", tipAmount: "0.00" }),
        expect.anything(),
      ]);
      if (order === "before") {
        const reads = api.getBillReopening!.mock.calls.length;
        news(stream);
        await expect.poll(() => api.getBillReopening!.mock.calls.length).toBeGreaterThan(reads);
        await flush(el, 6);
        expect(window(el)).not.toBeNull();
        expect(receipt(el)).toBeNull();
      }
      sent.resolve(answer(refundOf(), { receipt: { way: "printed" } }));

      await expect.poll(() => receipt(el)).not.toBeNull();
      if (order === "after") news(stream);
      await flush(el, 6);
      expect(receiptsRead(api)).toEqual(["sale-r"]);
      expect(window(el)).toBeNull();
      expect(own(el)).toBeNull();
      expect(banner(el)).toBeNull();
      expect(said(el)).toBe("Refunded €20.00 to the card. The corrected receipt is printing.");
      emit(receipt(el)!, "back-to-find-bill");
      await expect.poll(() => billsShown(el)).toBe(true);
    },
  );

  it("opens the Customer document window instead when the corrected receipt did not go", async () => {
    overpaidWithBooking();
    const stream = liveReadFixture();
    const sent = deferred<BillRefundResult>();
    const { el, api } = await openFromBills({
      readLiveEvents: stream.read,
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt", "take-cash"] }),
      refundBillPayment: vi.fn(() => {
        closedByRefund();
        return sent.promise;
      }),
      getFiledTicket: vi.fn().mockResolvedValue({ ...saleResult, invoiceNumber: "R/0004" }),
    });
    await openRefund(el);
    await sendRefund(el);
    await expect.poll(() => api.refundBillPayment!).toHaveBeenCalledOnce();
    news(stream);
    await flush(el, 6);
    sent.resolve(answer(refundOf(), { receipt: { way: "listed", saleId: "sale-r" } }));

    const document = () =>
      el.shadowRoot!.querySelector("till-settlement-document-dialog")?.shadowRoot;
    await expect
      .poll(() => document()?.querySelector("[data-undelivered]")?.textContent.trim())
      .toBe("Receipt could not print");
    await flush(el, 6);
    expect(document()).toBeTruthy();
    expect(receipt(el)).toBeNull();
    expect(receiptsRead(api)).toEqual([]);
    expect(own(el)).toBeNull();
  });

  it("offers the rest after a smaller refund and stays open after Keep until staff print", async () => {
    overpaid();
    const { el, api } = await openFromBills({
      keepOverpaidAsTip: vi.fn(async () => {
        box.bill = { ...box.bill, outstanding: "0.00", overpaid: "0.00" };
        box.balance = { ...box.balance, outstanding: "0.00", overpaid: "0.00", tips: "8.00" };
        return { ...balance, ...box.balance };
      }),
      refundBillPayment: vi.fn(async () => {
        overpaid("8.00", [refundOf({ appliedAmount: "12.00" })]);
        return answer(refundOf({ appliedAmount: "12.00" }));
      }),
    });
    await openRefund(el);
    const input = inWindow(el, 'wt-price-input[name="amount"]')!.shadowRoot!.querySelector(
      "input",
    )!;
    input.value = "12.00";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await window(el)!.updateComplete;
    await sendRefund(el);

    await expect.poll(() => refundOffered(el)).toBe("Refund €8.00");
    expect(foot(el)).toEqual(CLOSE);
    expect(window(el)).toBeNull();
    expect(receipt(el)).toBeNull();
    expect(api.getTransactionReceipt!).not.toHaveBeenCalled();
    expect(banner(el)).toBeNull();
    expect(api.refundBillPayment!.mock.lastCall).toMatchObject([
      ID,
      "pay-1",
      { appliedAmount: "12.00" },
      expect.anything(),
    ]);
    expect(inOwn(el, "[data-keep-as-tip]")?.textContent?.trim()).toBe("Keep €8.00 as tip");
    pastEarlyPress();
    press(el, "[data-keep-as-tip]");
    await expect.poll(() => refundOffered(el)).toBeUndefined();
    await expect.poll(() => foot(el)).toEqual(CLOSE);
    expect(api.keepOverpaidAsTip!).toHaveBeenCalledExactlyOnceWith(
      ID,
      expect.any(String),
      { overpaid: "8.00" },
      expect.anything(),
    );
    expect(api.closeReopenedBill!).not.toHaveBeenCalled();
    await closeChanged(el);
    await expect.poll(() => said(el)).toBe("Bill closed. The corrected receipt is printing.");
  });

  it("keeps actions visible but disabled while saving a tip and explains a refused advance", async () => {
    overpaidWithBooking();
    box.balance.keepAsTip = "20.00";
    box.bill.discounts = [heldOn({ kind: "bill" })];
    box.removable = ["d-1"];
    const sent = deferred<never>();
    const { el, api } = await openFromBills({ keepOverpaidAsTip: vi.fn(() => sent.promise) });
    pastEarlyPress();
    press(el, "[data-keep-as-tip]");
    await expect.poll(() => api.keepOverpaidAsTip!).toHaveBeenCalledOnce();
    await flush(el);
    expect.soft(inOwn(el, "[data-keep-as-tip]")?.hasAttribute("disabled")).toBe(true);
    expect.soft(inOwn(el, "[data-give-back]")?.hasAttribute("disabled")).toBe(true);
    expect.soft(inOwn(el, '[data-foot="reopened-close"]')?.hasAttribute("disabled")).toBe(true);
    expect.soft(inOwn(el, "[data-table-menu]")).toBeTruthy();
    expect.soft(removes(el)[0]?.[1].hasAttribute("disabled")).toBe(true);
    sent.reject({ code: "bill.below_advances", status: 409 });
    await expect
      .poll(() => inOwn(el, "[data-order-foot-bar] > .form-message")?.textContent)
      .toBe("Part of the overpayment has its own receipt and cannot be kept as a tip.");
    expect(inOwn(el, "[data-keep-as-tip]")?.hasAttribute("disabled")).toBe(false);
  });

  it("asks about the copied bill when Keep needs an answer", async () => {
    overpaid();
    const { el } = await openFromBills({
      keepOverpaidAsTip: vi.fn().mockRejectedValue({ code: "copied_bill.unanswered", status: 409 }),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        fromCopy: true,
        revision: 6,
        expectedEdit: null,
        orderNumber: 42,
        total: "40.00",
      }),
    });
    pastEarlyPress();
    press(el, "[data-keep-as-tip]");
    await expect.poll(() => el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("prints what is owed when the bill is closed by the time Keep as tip answers", async () => {
    overpaidWithBooking();
    box.balance.keepAsTip = "20.00";
    const { el, api } = await openFromBills({
      printReceipt: vi.fn().mockResolvedValue(undefined),
      keepOverpaidAsTip: vi.fn(async () => {
        closedByRefund();
        return { ...balance, ...box.balance, tips: "20.00" };
      }),
    });
    pastEarlyPress();
    expect(inOwn(el, "[data-keep-as-tip]")).toBeTruthy();
    press(el, "[data-keep-as-tip]");
    await expect.poll(() => receiptsRead(api)).toEqual(["sale-r"]);
    expect(api.printReceipt!).toHaveBeenCalledWith(ID, expect.objectContaining({ ifOwed: true }));
  });

  it("closes while still overpaid, saying so on Close's page", async () => {
    overpaid();
    const { el, api } = await openFromBills();
    await expect.poll(() => foot(el)).toEqual(CLOSE);
    pressClose(el);
    await expect.poll(() => closePage(el)?.step).toMatchObject({ amount: "20.00", overpaid: true });
    await closeChanged(el);
    await expect.poll(() => api.closeReopenedBill!).toHaveBeenCalledOnce();
  });

  const PRINTING = "The corrected receipt is printing.";
  it.each<[string, string, string, () => void]>([
    ["printed", "", `Bill closed. €20.00 overpaid. ${PRINTING}`, () => {}],
    [
      "with nothing changed",
      "",
      "Bill closed. €20.00 overpaid. Nothing changed.",
      () => {
        box.unchanged = true;
      },
    ],
    [
      "emailed, its address kept from this till",
      "a@acme.com",
      "Bill closed. €20.00 overpaid.",
      () => {
        box.correction = { saleId: "sale-r", way: "emailed", fullInvoice: false };
      },
    ],
    [
      "refunded in full at another till since",
      "",
      `Bill closed. ${PRINTING}`,
      () => {
        box.balance.overpaid = "0.00";
      },
    ],
    [
      "refunded in part at another till since",
      "",
      `Bill closed. €8.00 overpaid. ${PRINTING}`,
      () => {
        box.balance.overpaid = "8.00";
      },
    ],
  ])("says what a bill closed is still overpaid: %s", async (_name, email, words, since) => {
    overpaid();
    const { el } = await openFromBills();
    await expect.poll(() => foot(el)).toEqual(CLOSE);
    since();
    if (box.unchanged) box.receipt = { saleId: "sale-1203", workingOrderId: ID };
    await closeChanged(el, email || undefined);
    await expect.poll(() => said(el)).toBe(words);
  });

  describe.each<[string, () => Promise<never>, number]>([
    ["fails", () => Promise.reject(new TypeError("Failed to fetch")), 0],
    ["never answers", () => new Promise<never>(() => {}), 2_000],
  ])("when the read of what is still overpaid after Close %s", (_name, lost, wait) => {
    async function closeWithNoAmount(over: Record<string, unknown> = {}) {
      overpaid();
      const getBillBalance = vi.fn(async () =>
        box.reopened ? { ...balance, ...box.balance } : lost(),
      );
      const opened = await openFromBills({ getBillBalance, ...over });
      const { el, api } = opened;
      await expect.poll(() => foot(el)).toEqual(CLOSE);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const reads = getBillBalance.mock.calls.length;
      await closeChanged(el);
      await expect.poll(() => getBillBalance.mock.calls.length).toBeGreaterThan(reads);
      if (wait) {
        await vi.advanceTimersByTimeAsync(wait - 1_500);
        await flush(el);
        expect(receipt(el)).toBeNull();
        expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
        // Nothing is sent twice while the till waits.
        expect(inOwn(el, '[data-foot="reopened-close"]')!.hasAttribute("disabled")).toBe(true);
        await vi.advanceTimersByTimeAsync(1_500);
      }
      expect(api.closeReopenedBill!).toHaveBeenCalledOnce();
      return el;
    }

    it("opens the receipt and leaves the amount out", async () => {
      const el = await closeWithNoAmount();
      await expect.poll(() => said(el)).toBe(`Bill closed. ${PRINTING}`);
      expect(own(el)).toBeNull();
    });

    it("offers a receipt that did not print again, and leaves the amount out", async () => {
      const el = await closeWithNoAmount({
        closeReopenedBill: vi.fn(async () => {
          box.reopened = false;
          const correction = { saleId: "sale-r", way: "listed", fullInvoice: false };
          return { invoice: saleResult, correction };
        }),
      });
      const shown = () =>
        el.shadowRoot!.querySelector("till-settlement-document-dialog")?.shadowRoot;
      await expect
        .poll(() => shown()?.querySelector("[data-refund-outcome]")?.textContent?.trim())
        .toBe("Bill closed.");
      expect(shown()!.querySelector("[data-undelivered]")!.textContent).toBe("Receipt not sent");
      expect(own(el)).toBeNull();
      expect(billsShown(el)).toBe(true);
    });
  });

  it("offers Refund alone without Take payments", async () => {
    overpaid();
    const { el } = await openFromBills({}, ["sale.refund"]);
    expect(inOwn(el, "[data-keep-as-tip]")).toBeNull();
    expect(foot(el)).toEqual([]);
    await openRefund(el);
  });

  it("names what the window can give back, not all the bill is overpaid", async () => {
    overpaid();
    box.balance = {
      ...box.balance,
      overpaidInAdvances: "15.00",
      refundDestinations: {
        overpaid: [
          { method: "cash", paymentId: "pay-1", maximum: "12.00", available: true, reason: null },
        ],
        keptTip: [],
      },
    };
    const { el } = await openFromBills();
    expect(refundOffered(el)).toBe("Refund €12.00");
    expect(foot(el)).toEqual(CLOSE);
  });

  it("says in the window that the card refused, and keeps Refund behind it", async () => {
    overpaid();
    const { el } = await openFromBills({
      refundBillPayment: vi.fn(async () =>
        answer(refundOf({ state: "failed", completedAt: null })),
      ),
    });
    await openRefund(el);
    await sendRefund(el);
    await expect.poll(() => window(el)?.refusal).toMatchObject({ code: "failed" });
    expect(refundOffered(el)).toBe("Refund €20.00");
    expect(foot(el)).toEqual(CLOSE);
  });

  it("opens the receipt once a refund is refused because the bill had closed elsewhere", async () => {
    overpaid();
    const stream = liveReadFixture();
    const sent = deferred<never>();
    const { el, api } = await openFromBills({
      readLiveEvents: stream.read,
      refundBillPayment: vi.fn(() => sent.promise),
    });
    await openRefund(el);
    await sendRefund(el);
    await expect.poll(() => api.refundBillPayment!).toHaveBeenCalledOnce();
    closedByRefund();
    news(stream);
    await flush(el, 6);
    expect(receipt(el)).toBeNull();
    sent.reject({ code: "bill.not_overpaid", status: 409 });

    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(receiptsRead(api)).toEqual(["sale-r"]);
    expect(window(el)).toBeNull();
    expect(bills(el)).not.toBeNull();
    await flush(el, 6);
    expect(line(el)).toBeNull();
  });

  const invoice = { emailAvailable: true, printers: [], correctionDue: { fullInvoice: true } };
  const emailed = { way: "emailed", recipient: "acme@example.com" } as const;
  it.each<[string, Partial<BillRefundView>, BillRefundResult["receipt"], object | null, string]>([
    [
      "by card, emailed",
      {},
      emailed,
      {},
      "Refunded €20.00 to the card. The corrected receipt is being emailed to acme@example.com.",
    ],
    [
      "in cash, printed",
      { method: "cash" },
      { way: "printed" },
      {},
      "Refunded €20.00 in cash. The corrected receipt is printing.",
    ],
    [
      "outside Waitron, printed as an invoice",
      { method: "outside_waitron" },
      { way: "printed" },
      { getInvoiceDeliveryOptions: vi.fn().mockResolvedValue(invoice) },
      "Refunded €20.00 outside Waitron. The corrected invoice is printing.",
    ],
    [
      "by card, emailed as an invoice, when the ways to send it could not be read",
      {},
      emailed,
      { getInvoiceDeliveryOptions: vi.fn().mockRejectedValue(new Error("down")) },
      "Refunded €20.00 to the card. The corrected invoice is being emailed to acme@example.com.",
    ],
    [
      "by card, without the box saying where the document went",
      {},
      undefined,
      {},
      "Refunded €20.00 to the card.",
    ],
    [
      "by card, its document neither sent nor read",
      {},
      { way: "listed", saleId: "sale-r" },
      { getFiledTicket: vi.fn().mockRejectedValue(new Error("down")) },
      "Refunded €20.00 to the card. Receipt could not print.",
    ],
  ])("says above the receipt how it was refunded: %s", async (name, refund, went, over, words) => {
    overpaidWithBooking();
    if (name.includes("could not be read")) box.bill = { ...box.bill, invoiceType: "F1" };
    const { el, api } = await openFromBills({
      refundBillPayment: vi.fn(async () => {
        closedByRefund();
        return answer(refundOf(refund), { receipt: went });
      }),
      ...over,
    });
    await openRefund(el);
    await sendRefund(el);

    await expect.poll(() => said(el)).toBe(words);
    await expect.poll(() => receipt(el)!.shadowRoot!.activeElement).toBe(line(el));
    expect(line(el)!.getAttribute("role")).toBe("status");
    expect(banner(el)).toBeNull();
    expect(receiptsRead(api)).toEqual(["sale-r"]);
  });

  it("says nothing above the receipt when the bill closes after a waiting card refund", async () => {
    overpaidWithBooking();
    const stream = liveReadFixture();
    const { el, api } = await openFromBills({
      readLiveEvents: stream.read,
      refundBillPayment: vi.fn(async () =>
        answer(refundOf({ state: "pending", completedAt: null })),
      ),
    });
    await openRefund(el);
    await sendRefund(el);
    await expect.poll(() => window(el)).toBeNull();
    await flush(el, 6);
    expect(receiptsRead(api)).toEqual([]);
    closedByRefund();
    news(stream);

    await expect.poll(() => receipt(el)).not.toBeNull();
    await flush(el, 6);
    expect(line(el)).toBeNull();
  });
});

const complaint = {
  id: "r-complaint",
  name: "Complaint",
  kind: "comp",
  actions: ["comp", "discount_percent"],
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
};
const steak = { ...wine, id: "steak", lineNo: 1, name: "Steak", unitPriceGross: "40.00" };
const glass = { ...wine, id: "wine", lineNo: 2, unitPriceGross: "20.00" };
const heldOn = (target: PendingDiscountView["target"], id = "d-1"): PendingDiscountView => ({
  id,
  target,
  lines: [{ lineId: target.kind === "line" ? target.lineId : "wine", takes: "20.00" }],
  action: "comp",
  percentBp: null,
  amount: null,
  takes: "20.00",
  holds: "yes",
  origin: "given",
  reasonName: "Complaint",
});
/** Gives a discount and takes it off as the box does, reading the bill again after each. */
const discounts = () => ({
  listAdjustmentReasons: vi.fn().mockResolvedValue([complaint]),
  previewAdjustment: vi.fn(async () => ({
    reduction: "20.00",
    nominalValue: "20.00",
    needsApproval: null as unknown,
    billTotal: { before: "60.00", after: "40.00" },
    lines: [],
  })),
  applyAdjustment: vi.fn(async (_: string, { lineId }: { lineId: string | null }) => {
    overpaid();
    box.bill = {
      ...box.bill,
      revision: 7,
      discounts: [heldOn(lineId === null ? { kind: "bill" } : { kind: "line", lineId })],
    };
    box.removable = ["d-1"];
    return { party: null };
  }),
  removeDiscount: vi.fn(async (): Promise<unknown> => {
    box.unchanged = true;
    box.bill = { revision: 8 };
    box.balance = {};
    box.removable = [];
    return { revision: 8, party: null };
  }),
});
const sheet = discountSheet;
const tapSheet = async (el: TillApp, selector: string) => {
  const found = () =>
    sheet(el)?.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(selector);
  await expect.poll(() => found() && !found()!.disabled).toBe(true);
  pastEarlyPress();
  found()!.click();
  await flush(el);
};
/** Asks for Discount, 100%, on the dish `name`, or on the bill from its menu. */
async function askFree(el: TillApp, name?: string) {
  if (name === undefined) press(el, "[data-discount-bill]");
  else {
    const dish = [...own(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-sent-row]")].find(
      (each) => each.textContent.includes(name),
    )!;
    dish.click();
    await expect.poll(() => dish.getAttribute("aria-expanded")).toBe("true");
    dish.closest(".sent-row")!.querySelector<HTMLElement>("[data-sent-line-comp]")!.click();
  }
  await expect.poll(() => sheet(el)).not.toBeNull();
  await tapSheet(el, '[data-reason="r-complaint"]');
  await tapDiscountKind(el, "free", flush);
  await tapSheet(el, "[data-discount-confirm]");
}
async function giveFree(el: TillApp, name?: string) {
  await askFree(el, name);
  await expect.poll(() => sheet(el)).toBeNull();
}
const ROSA = { personId: "r1", pin: "2468" };
const rosa = [{ personId: "r1", displayName: "Rosa" }];
/** The × of each discount shown, by the discount's id. */
const removes = (el: TillApp) =>
  [...own(el)!.shadowRoot!.querySelectorAll("till-bill-discount-row")].flatMap((row) => {
    const x = row.shadowRoot!.querySelector<HTMLElement>("[data-discount-remove]");
    return x ? [[row.discount.id, x] as const] : [];
  });
const removable = (el: TillApp) => removes(el).map(([id]) => id);

describe("a discount on a finished table's reopened bill", () => {
  beforeEach(() => (box.lines = [steak, glass]));

  it.each([
    ["the wine", "Red wine", { lineId: "wine", total: "20.00", name: "Red wine" }],
    ["the bill", undefined, { lineId: null, total: "60.00", name: "Table 12 · 15 Oct" }],
  ])("on %s offers Refund, and × takes it away", async (_, dish, on) => {
    const { el, api } = await openFromBills(discounts());
    expect(foot(el)).toEqual(CLOSE);
    await giveFree(el, dish);

    expect(api.applyAdjustment!).toHaveBeenCalledExactlyOnceWith(
      ID,
      expect.objectContaining({
        lineId: on.lineId,
        expectedRevision: 6,
        expectedEdit: { billId: ID, editorVersion: 2, draftId: null, draftRevision: null },
      }),
      expect.anything(),
    );
    expect(api.applyAdjustment!.mock.lastCall![1]).not.toHaveProperty("replacesDiscountId");
    await expect.poll(() => refundOffered(el)).toBe("Refund €20.00");
    expect(foot(el)).toEqual(CLOSE);
    expect(removable(el)).toEqual(["d-1"]);
    expect(
      own(el)!.shadowRoot!.querySelector("[data-bill-changed]")?.textContent.trim(),
    ).toBeFalsy();

    removes(el)[0]![1].click();
    await expect.poll(() => [foot(el), refundOffered(el)]).toEqual([CLOSE, undefined]);
    expect(api.removeDiscount!).toHaveBeenCalledExactlyOnceWith(
      ID,
      "d-1",
      expect.objectContaining({
        expectedRevision: 7,
        expectedEdit: { billId: ID, editorVersion: 2, draftId: null, draftRevision: null },
      }),
      expect.anything(),
    );
    expect(removable(el)).toEqual([]);
    expect(banner(el)).toBeNull();
  });
});

describe("a discount on a finished table's reopened bill, step by step", () => {
  beforeEach(() => (box.lines = [steak, glass]));
  const given = (left: string, held = [heldOn({ kind: "line", lineId: "wine" })]) => {
    overpaid(left);
    box.bill = { ...box.bill, revision: 7, discounts: held };
    box.removable = ["d-1"];
  };

  it("stays open once refunded, saying nothing was issued, until staff print its corrected receipt", async () => {
    const { el, api } = await openFromBills({
      ...discounts(),
      refundBillPayment: vi.fn(async () => {
        paidExactly();
        return answer(refundOf());
      }),
    });
    await giveFree(el, "Red wine");
    await openRefund(el);
    await flush(el, 6);
    expect(window(el)!.receiptOffer).toBeNull();
    expect(window(el)!.shadowRoot!.querySelector(".receipt-way, .receipt-unavailable")).toBeNull();
    await sendRefund(el);

    await expect.poll(() => [foot(el), refundOffered(el)]).toEqual([CLOSE, undefined]);
    expect(api.refundBillPayment!.mock.lastCall![2]).not.toHaveProperty("receipt");
    expect(window(el)).toBeNull();
    expect(banner(el)).toBeNull();
    expect(receiptsRead(api)).toEqual([]);
    expect(api.closeReopenedBill!).not.toHaveBeenCalled();

    await closeChanged(el);
    await expect.poll(() => said(el)).toBe("Bill closed. The corrected receipt is printing.");
    expect(api.closeReopenedBill!).toHaveBeenCalledOnce();
    expect(receiptsRead(api)).toEqual(["sale-r"]);
  });

  it("acts on this bill, not on the table it was reopened from", async () => {
    const { el, api } = await reopenAfterFinish(discounts());
    await giveFree(el, "Red wine");
    expect(api.applyAdjustment!.mock.calls.map(([id]) => id as string)).toEqual([ID]);
    await expect.poll(() => refundOffered(el)).toBe("Refund €20.00");
    expect(foot(el)).toEqual(CLOSE);
    removes(el)[0]![1].click();
    await expect.poll(() => [foot(el), refundOffered(el)]).toEqual([CLOSE, undefined]);
    expect(api.removeDiscount!).toHaveBeenCalledOnce();

    press(el, "[data-discount-bill]");
    await expect.poll(() => sheet(el)?.target?.name).toBe("Table 12 · 15 Oct");
  });

  it("has × only while the box says it may be taken off, and while no money moves", async () => {
    given("20.00", [
      heldOn({ kind: "line", lineId: "steak" }, "on-the-receipt"),
      heldOn({ kind: "line", lineId: "wine" }),
      heldOn({ kind: "bill" }, "on-the-bill"),
    ]);
    const stream = liveReadFixture();
    const { el } = await openFromBills({ readLiveEvents: stream.read });
    expect(own(el)!.shadowRoot!.querySelectorAll("till-bill-discount-row")).toHaveLength(3);
    expect(removable(el)).toEqual(["d-1"]);

    box.balance = { ...box.balance, payments: [paidCard([refundOf({ state: "pending" })])] };
    news(stream);
    await expect.poll(() => removable(el)).toEqual([]);
  });

  it.each([
    [[steak, glass], "Changed on another device."],
    [[steak, { ...glass, quantity: "2" }], "Red wine was changed on another device."],
    [[steak], "Red wine was taken off on another device."],
  ] as const)("counts what this bill was paid and reports the change #%#", async (lines, words) => {
    const { el, api } = await openFromBills({
      ...discounts(),
      applyAdjustment: vi.fn(async () => {
        box.bill = { revision: 9 };
        box.lines = [...lines];
        throw { code: "working_order.out_of_date", status: 409 };
      }),
    });
    press(el, "[data-discount-bill]");
    await expect.poll(() => sheet(el)?.received).toBe("60.00");
    emit(sheet(el)!, "adjust-close");
    await expect.poll(() => sheet(el)).toBeNull();

    await giveFree(el, "Red wine");
    await expect.poll(() => banner(el)?.textContent).toBe(words);
    expect(api.applyAdjustment!).toHaveBeenCalledOnce();
  });

  it("compares the dish with the one opened even when live news beats the refusal", async () => {
    const stream = liveReadFixture();
    const sent = deferred<never>();
    const { el, api } = await openFromBills({
      ...discounts(),
      readLiveEvents: stream.read,
      applyAdjustment: vi.fn(() => sent.promise),
    });
    await askFree(el, "Red wine");
    await expect.poll(() => api.applyAdjustment!).toHaveBeenCalledOnce();
    box.bill = { revision: 9 };
    box.lines = [steak, { ...glass, quantity: "2" }];
    news(stream);
    await expect.poll(() => own(el)?.bill?.bill.revision).toBe(9);
    sent.reject({ code: "working_order.out_of_date", status: 409 });
    await expect
      .poll(() => banner(el)?.textContent)
      .toBe("Red wine was changed on another device.");
  });

  it("asks for a PIN where giving it needs one", async () => {
    const api = discounts();
    api.previewAdjustment.mockResolvedValue({
      ...(await api.previewAdjustment()),
      needsApproval: { by: "served", permission: "adjustment.approve" },
    });
    const { el } = await openFromBills({ ...api, listApprovers: vi.fn().mockResolvedValue(rosa) });
    await askFree(el, "Red wine");
    await expect.poll(() => sheet(el)!.approval?.authorizers).toEqual(rosa);
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    emit(sheet(el)!, "override-confirm", ROSA);
    await expect.poll(() => sheet(el)).toBeNull();
    expect(api.applyAdjustment.mock.lastCall![1]).toMatchObject({ approver: ROSA });
  });

  it("asks for a PIN where taking it off needs one", async () => {
    given("20.00");
    const api = discounts();
    api.removeDiscount.mockRejectedValueOnce({
      code: "adjustment.approval_required",
      status: 403,
      discounts: [{ discountId: "d-1", reasonId: "r", takes: "20.00", over: "10.00" }],
    });
    const { el } = await openFromBills({ ...api, listApprovers: vi.fn().mockResolvedValue(rosa) });
    removes(el)[0]![1].click();
    const pin = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-supervisor-override-dialog"]>(
        "[data-discount-approval]",
      );
    await expect.poll(pin).not.toBeNull();
    expect(pin()!.reason).toContain("Complaint");
    emit(pin()!, "override-confirm", ROSA);
    await expect.poll(() => [foot(el), refundOffered(el)]).toEqual([CLOSE, undefined]);
    expect(api.removeDiscount).toHaveBeenCalledTimes(2);
    expect(api.removeDiscount.mock.lastCall).toEqual([
      ID,
      "d-1",
      expect.objectContaining({ approver: ROSA }),
      expect.anything(),
    ]);
  });

  it("says why it was not taken off, also while the foot is empty", async () => {
    given("20.00");
    box.balance = { total: "40.00", received: "35.00", outstanding: "5.00" };
    const { el } = await openFromBills({
      ...discounts(),
      removeDiscount: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
    });
    expect(foot(el)).toEqual([]);
    removes(el)[0]![1].click();
    await expect.poll(() => banner(el)?.textContent).toContain(codeMessage("server.internal"));
  });

  it("says somebody else changed the bill, and offers the rest, when × comes after their refund", async () => {
    given("20.00");
    const { el } = await openFromBills({
      ...discounts(),
      removeDiscount: vi.fn(async () => {
        given("16.00");
        box.removable = [];
        throw { code: "working_order.out_of_date", status: 409 };
      }),
    });
    removes(el)[0]![1].click();
    await expect
      .poll(() => banner(el)?.textContent)
      .toContain(codeMessage("working_order.out_of_date"));
    expect(refundOffered(el)).toBe("Refund €16.00");
    expect(foot(el)).toEqual(CLOSE);
    expect(removable(el)).toEqual([]);
  });

  it("opens the receipt alone where another till had closed the bill", async () => {
    given("20.00");
    const { el, api } = await openFromBills({
      ...discounts(),
      getFiledTicket: vi.fn().mockResolvedValue(saleResult),
      removeDiscount: vi.fn(async () => {
        closedByRefund();
        throw { code: "working_order.not_open", status: 409 };
      }),
    });
    removes(el)[0]![1].click();
    await expect.poll(() => receipt(el)).not.toBeNull();
    await flush(el, 6);
    expect(receiptsRead(api)).toEqual(["sale-r"]);
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("offers no other discount in place of one that no longer applies", async () => {
    given("20.00");
    const { el } = await openFromBills({
      ...discounts(),
      removeDiscount: vi.fn().mockRejectedValue({
        code: "adjustment.no_longer_applies",
        status: 409,
        workingOrderId: ID,
        discounts: [{ ...menuGone, discountId: "d-1" }],
      }),
    });
    removes(el)[0]![1].click();
    await expect.poll(() => checkSheet(el)?.view.withoutReplace).toBe(true);
  });

  const dishOf = (el: TillApp, name: string) =>
    [...own(el)!.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-sent-row]")].find((dish) =>
      dish.textContent.includes(name),
    )!;
  const focused = () => {
    const active = deepActiveElement();
    return active?.getAttribute("data-sent-row") ?? active?.className;
  };
  const openSheets = (el: TillApp) =>
    [...own(el)!.shadowRoot!.querySelectorAll("[data-sent-dish-sheet]")].filter((menu) =>
      menu.shadowRoot!.querySelector(":popover-open"),
    ).length;

  /** Another till's refund is waiting on the card, so nothing on the bill can change. */
  const moving = () => {
    given("20.00");
    box.balance = { ...box.balance, payments: [paidCard([refundOf({ state: "pending" })])] };
  };

  it("closes a dish's sheet once another till's refund waits, and puts the focus on the title", async () => {
    const stream = liveReadFixture();
    const { el } = await openFromBills({ readLiveEvents: stream.read });
    dishOf(el, "Red wine").click();
    await expect.poll(() => openSheets(el)).toBe(1);
    await flush(el);

    moving();
    news(stream);
    await expect.poll(() => dishOf(el, "Red wine").disabled).toBe(true);
    await flush(el);
    expect(openSheets(el)).toBe(0);
    expect(dishOf(el, "Red wine").getAttribute("aria-expanded")).toBe("false");
    expect(focused()).toBe("order-table-title");

    resetBox();
    box.lines = [steak, glass];
    news(stream);
    await expect.poll(() => dishOf(el, "Red wine").disabled).toBe(false);
    await flush(el);
    expect(openSheets(el)).toBe(0);
    expect(dishOf(el, "Red wine").getAttribute("aria-expanded")).toBe("false");
  });

  /** What the dish's sheet offers. */
  const offers = (el: TillApp, name: string) =>
    [
      ...dishOf(el, name)
        .closest(".sent-row")!
        .querySelectorAll("[data-sent-line-comp], [data-sent-line-void]"),
    ].map((row) => (row.hasAttribute("data-sent-line-void") ? "take off" : "discount"));

  it("keeps the served dish on the reopened bill alongside an unserved one", async () => {
    box.lines = [{ ...steak, servedAt: "2026-10-15T11:00:00Z" }, glass];
    const { el } = await openFromBills(discounts());
    expect(offers(el, "Steak")).toEqual(["discount"]);
    expect(offers(el, "Red wine")).toEqual(["discount", "take off"]);
  });

  it("leaves the focus where it is when another till makes a dish free", async () => {
    const stream = liveReadFixture();
    const { el } = await openFromBills({ readLiveEvents: stream.read });
    dishOf(el, "Steak").focus();
    given("20.00");
    news(stream);
    await expect.poll(() => offers(el, "Red wine")).toEqual(["take off"]);
    await flush(el);
    expect(focused()).toBe("steak");
  });

  it("keeps a dish's sheet open through the box's news when nothing has the focus", async () => {
    const stream = liveReadFixture();
    const { el, api } = await openFromBills({ readLiveEvents: stream.read });
    dishOf(el, "Red wine").click();
    await expect.poll(() => openSheets(el)).toBe(1);
    await flush(el);
    (deepActiveElement() as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    const reads = api.getBillReopening!.mock.calls.length;
    box.bill = { ...box.bill, revision: 7 };
    news(stream);
    await expect.poll(() => api.getBillReopening!.mock.calls.length).toBeGreaterThan(reads);
    await flush(el);
    expect(openSheets(el)).toBe(1);
  });

  it("puts the focus on the title once this till has made a dish free", async () => {
    const { el } = await openFromBills(discounts());
    await giveFree(el, "Red wine");
    await expect.poll(() => offers(el, "Red wine")).toEqual(["take off"]);
    await flush(el);
    expect(openSheets(el)).toBe(0);
    expect(focused()).toBe("order-table-title");
  });

  it("puts the focus on the title when Discount is left once another till's refund waits", async () => {
    const stream = liveReadFixture();
    const { el } = await openFromBills({ ...discounts(), readLiveEvents: stream.read });
    dishOf(el, "Red wine").click();
    await expect.poll(() => openSheets(el)).toBe(1);
    dishOf(el, "Red wine")
      .closest(".sent-row")!
      .querySelector<HTMLElement>("[data-sent-line-comp]")!
      .click();
    await expect.poll(() => sheet(el)).not.toBeNull();
    moving();
    news(stream);
    await expect.poll(() => dishOf(el, "Red wine").disabled).toBe(true);
    await flush(el);
    expect(focused()).not.toBe("order-table-title");
    emit(sheet(el)!, "adjust-close");
    await expect.poll(() => sheet(el)).toBeNull();
    await flush(el);
    expect(focused()).toBe("order-table-title");
  });

  it.each(["the dish", "the bill's menu"])(
    "gives the focus back to %s once the window is closed",
    async (from) => {
      const { el } = await openFromBills(discounts());
      const menu = () => inOwn(el, "[data-table-menu]")!;
      if (from === "the dish") press(el, "[data-sent-row]");
      else (menu() as HTMLElementTagNameMap["wt-row-actions"]).show();
      await flush(el);
      press(el, from === "the dish" ? "[data-sent-line-comp]" : "[data-discount-bill]");
      await expect.poll(() => sheet(el)).not.toBeNull();
      await flush(el);
      emit(sheet(el)!, "adjust-close");
      await expect.poll(() => sheet(el)).toBeNull();
      await flush(el);
      const opener = from === "the dish" ? inOwn(el, "[data-sent-row]") : menu();
      expect(own(el)!.shadowRoot!.activeElement).toBe(opener);
    },
  );
});

describe("a card refund still waiting on a finished table's reopened bill", () => {
  beforeEach(() => (box.lines = [steak, glass]));
  /** The €20.00 refund of the free wine, sent, which the card has not answered. */
  async function waiting() {
    overpaid();
    const paid = box.balance;
    box.bill = { ...box.bill, discounts: [heldOn({ kind: "line", lineId: "wine" })] };
    box.removable = ["d-1"];
    const pending = refundOf({ state: "pending", completedAt: null });
    const stream = liveReadFixture();
    const opened = await openFromBills({
      readLiveEvents: stream.read,
      refundBillPayment: vi.fn(async () => {
        box.balance = { ...paid, overpaid: "0.00", payments: [paidCard([pending])] };
        return answer(pending);
      }),
    });
    expect(offered(opened.el)).toEqual(OFFERED);
    await openRefund(opened.el);
    await sendRefund(opened.el);
    await expect.poll(() => window(opened.el)).toBeNull();
    await expect.poll(() => foot(opened.el)).toEqual([]);
    await flush(opened.el, 6);
    return { ...opened, paid, pending, news: (type?: string) => news(stream, type) };
  }
  const offered = (el: TillApp) => ({
    foot: foot(el)[0]?.[0],
    refund: inOwn(el, "[data-give-back]:not([disabled])")?.textContent?.trim(),
    menu: inOwn(el, "[data-table-menu]") !== null,
    dish: inOwn(el, "[data-sent-row]:enabled") !== null,
    x: removes(el).length > 0,
  });
  const OFFERED = {
    foot: "Close",
    refund: "Refund €20.00",
    menu: true,
    dish: true,
    x: true,
  };
  const NOTHING = { foot: undefined, refund: undefined, menu: false, dish: false, x: false };

  it("offers nothing, and Close once the card has paid it back", async () => {
    const { el, api, news } = await waiting();
    expect(offered(el)).toEqual(NOTHING);
    expect(banner(el)).toBeNull();
    expect(receipt(el)).toBeNull();

    paidExactly();
    news();
    await expect.poll(() => foot(el)).toEqual(CLOSE);
    expect(receiptsRead(api)).toEqual([]);
    expect(receipt(el)).toBeNull();
  });

  it("shows the corrected receipt of a bill closed meanwhile though the read the box's news asked for failed", async () => {
    const { el, api, news } = await waiting();
    closedByRefund();
    api.getBillReopening!.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    news();
    await expect.poll(() => receipt(el), { timeout: 8_000 }).not.toBeNull();
    expect(receiptsRead(api)).toEqual(["sale-r"]);
  }, 20_000);

  it("shows the waiting refund once, and no Close, on a bill exactly paid", async () => {
    paidExactly();
    box.balance.payments = [paidCard([refundOf({ state: "pending", completedAt: null })])];
    const { el } = await openFromBills();
    expect(foot(el)).toEqual([]);
    expect(offered(el)).toEqual(NOTHING);
    expect(inOwn(el, "[data-keep-as-tip]")).toBeNull();
    const rows = [...own(el)!.shadowRoot!.querySelectorAll("[data-pay-refunding]")];
    expect(rows.map((row) => row.textContent!.replace(/\s+/g, " ").trim())).toEqual([
      "Card refund in progress −\u2060€20.00",
    ]);
    expect(inOwn(el, ".bill-order-totals [role=status]")).toBeNull();
  });

  it("offers Refund again once the card has refused it", async () => {
    const { el, paid, pending, news } = await waiting();
    box.balance = { ...paid, payments: [paidCard([{ ...pending, state: "failed" }])] };
    news("refunds");
    await expect.poll(() => refundOffered(el)).toBe("Refund €20.00");
    expect(foot(el)).toEqual(CLOSE);
    expect(offered(el)).toEqual(OFFERED);
    expect(receipt(el)).toBeNull();
  });

  it("offers nothing when it is opened while the refund waits", async () => {
    overpaid();
    box.balance = { ...box.balance, payments: [paidCard([refundOf({ state: "pending" })])] };
    const { el } = await openFromBills();
    expect(offered(el)).toEqual(NOTHING);
    expect(inOwn(el, "[data-keep-as-tip]")).toBeNull();
  });
});

describe("the customer of a finished table's reopened bill", () => {
  const named = (legalName: string) => {
    box.bill = {
      ...box.bill,
      invoiceType: "F1",
      recipient: { taxId: "B12345674", legalName, address: "Calle 1", countryCode: "ES" },
    };
  };
  const customer = (el: TillApp) =>
    closePage(el)?.shadowRoot!.querySelector("till-pay-invoice-line") ?? null;
  const openPage = async (el: TillApp) => {
    await expect.poll(() => foot(el)).toEqual(CLOSE);
    pressClose(el);
    await expect.poll(() => closePage(el)?.step.waiting).toBe(false);
    await closePage(el)!.updateComplete;
  };
  /** The customer's words, then each button beside them. */
  const shown = (el: TillApp) => {
    const root = customer(el)?.shadowRoot;
    return root
      ? [root.querySelector("[data-pay-invoice-text]"), ...root.querySelectorAll("wt-button")].map(
          (part) => part!.textContent.replace(/\s+/g, " ").trim(),
        )
      : null;
  };
  const ACME = ["Full invoice · Acme SL"];
  beforeEach(() => (box.lines = [steak, glass]));

  it("is above the button that closes a full invoice on Close's page, with nothing to change it", async () => {
    named("Acme SL");
    box.unchanged = false;
    const { el } = await openFromBills();
    await openPage(el);
    expect(shown(el)).toEqual(ACME);
    const [line, button] = [customer(el)!, inPage(el, "[data-close-bill]")!];
    expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      button.getBoundingClientRect().top,
    );
  });

  it("names no customer in the foot, and the same customer on Close's page after a refund", async () => {
    named("Acme SL");
    const stream = liveReadFixture();
    const { el } = await openFromBills({ ...discounts(), readLiveEvents: stream.read });
    await expect.poll(() => foot(el)).toEqual(CLOSE);
    expect(inOwn(el, "till-pay-invoice-line")).toBeNull();
    await giveFree(el, "Red wine");
    await expect.poll(() => refundOffered(el)).toBe("Refund €20.00");
    expect(foot(el)).toEqual(CLOSE);
    expect(inOwn(el, "till-pay-invoice-line")).toBeNull();

    overpaid("16.00");
    news(stream);
    await expect.poll(() => refundOffered(el)).toBe("Refund €16.00");
    expect(foot(el)).toEqual(CLOSE);
    expect(inOwn(el, "till-pay-invoice-line")).toBeNull();
    paidExactly();
    box.unchanged = false;
    news(stream);
    await expect.poll(() => refundOffered(el)).toBeUndefined();
    await openPage(el);
    expect(shown(el)).toEqual(ACME);
  });

  it("is not named on a receipt", async () => {
    box.bill = { ...box.bill, invoiceType: "F2", recipient: null };
    const stream = liveReadFixture();
    const { el } = await openFromBills({ ...discounts(), readLiveEvents: stream.read });
    expect(foot(el)).toEqual(CLOSE);
    expect(inOwn(el, "till-pay-invoice-line")).toBeNull();
    await giveFree(el, "Red wine");
    await expect.poll(() => refundOffered(el)).toBe("Refund €20.00");
    expect(foot(el)).toEqual(CLOSE);
    expect(inOwn(el, "till-pay-invoice-line")).toBeNull();
    paidExactly();
    box.unchanged = false;
    news(stream);
    await expect.poll(() => refundOffered(el)).toBeUndefined();
    await openPage(el);
    expect(shown(el)).toBeNull();
  });

  it("keeps a very long name whole on a 320 px phone", async () => {
    await page.viewport(320, 640);
    onTestFinished(() => page.viewport(1280, 800));
    const name = `Gastronomic Society of the Upper Valley and Neighbours ${"Restaurants".repeat(4)} SL`;
    named(name);
    box.unchanged = false;
    const { el } = await openFromBills();
    await openPage(el);
    expect(shown(el)).toEqual([`Full invoice · ${name}`]);
    const text = customer(el)!.shadowRoot!.querySelector("[data-pay-invoice-text]")!;
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
    expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight);
    expect(own(el)!.scrollWidth).toBeLessThanOrEqual(320);
    for (const button of closePage(el)!.shadowRoot!.querySelectorAll("[data-close-bill]"))
      expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(640);
  });
});

it.each(["finished-party", null])(
  "opens the reopened bill after assigning from Find a bill (party %s)",
  async (partyId) => {
    const { foundBooking, waitingDeposit, openPage } =
      await import("../test/find-bill-fixtures.js");
    const booking = foundBooking({ payments: [waitingDeposit()] });
    box.listed = reopenedRow({
      partyId,
      revision: 6,
      expectedPartyRevision: partyId ? 8 : undefined,
      tables: partyId ? ["Table 12"] : [],
      label: "Group lunch",
    });
    const assignBookingPayments = vi.fn(async () => {
      overpaid("40.00");
      return { workingOrderId: ID };
    });
    const { el } = await mountApp(
      boxApi({
        getTill: async () => ({ ...till, capabilities: ["take-orders", "print-receipt"] }),
        listTransactions: async () => ({ ...openPage([box.listed]), upcoming: [booking] }),
        getBooking: async () => ({ booking, authorizers: [] }),
        assignBookingPayments,
      }),
    );
    await openBills(el);
    await page.getByRole("button", { name: /Marta Ruiz/ }).click({ timeout: 2000 });
    await page.getByRole("button", { name: "Put €40.00 on a bill" }).click({ timeout: 2000 });
    await page.getByRole("button", { name: "Find a bill", exact: true }).click({ timeout: 2000 });
    await page
      .getByRole("button", { name: /Group lunch|Table 12/ })
      .last()
      .click({ timeout: 2000 });
    await expect
      .poll(() => own(el) && inOwn(el, "[data-title-reopened]"), { timeout: 2000 })
      .toBeTruthy();
    await expect.element(page.getByText("Overpaid", { exact: true })).toBeVisible();
    expect(assignBookingPayments).toHaveBeenCalledExactlyOnceWith(
      booking,
      { workingOrderId: ID, revision: 6, ...(partyId && { partyId, expectedPartyRevision: 8 }) },
      expect.any(String),
    );
  },
);

it.each(["finished-party", null])(
  "asks before putting Mia’s payment on a closed bill found by status (party %s)",
  async (partyId) => {
    const { foundBooking, waitingDeposit, openPage, transactionRow } =
      await import("../test/find-bill-fixtures.js");
    vi.setSystemTime(new Date("2026-10-17T13:00:00Z"));
    const booking = foundBooking({
      contactName: "Mia",
      bookingDate: "2026-10-17",
      bookingTime: "13:00:00",
      tables: [{ id: "t12", name: "Table 12" }],
      notes: null,
      payments: [waitingDeposit({ issuedOn: "2026-10-12", left: "10.00", total: "10.00" })],
    });
    const closed = transactionRow({
      workingOrderId: ID,
      tableName: partyId ? "Table 12" : null,
      orderNumber: 23,
      type: "sale",
      customerName: null,
      invoiceNumber: "S/0012",
      issuedAt: "2026-10-17T12:40:00Z",
      amount: "24.00",
    });
    const assignBookingPayments = vi.fn(async () => {
      overpaid("10.00");
      box.bill.total = "24.00";
      box.balance = {
        ...box.balance,
        total: "24.00",
        received: "34.00",
        payments: [
          { ...paidCard([]), applied: "24.00" },
          {
            ...card,
            id: "booking",
            method: "booking_advance",
            applied: "10.00",
            payer: "Mia",
            hasTicket: true,
          },
        ],
      };
      return { workingOrderId: ID };
    });
    const api = boxApi({
      getTill: async () => ({ ...till, capabilities: ["take-orders", "print-receipt"] }),
      listTransactions: async ({ type }: { type: string }) => ({
        ...openPage(type === "paid" ? [] : [box.listed], type === "paid" ? [closed] : []),
        upcoming: [booking],
      }),
      getBooking: async () => ({ booking, authorizers: [] }),
      assignBookingPayments,
    });
    api.getBillReopening!.mockResolvedValueOnce({
      reopened: false,
      mayReopen: true,
      revision: 6,
      partyId,
      expectedPartyRevision: partyId ? 8 : undefined,
      settlement: { at: "2026-10-17T12:40:00Z", timeZone: "Europe/Madrid" },
    });
    box.lines = [{ ...box.lines[0]!, unitPriceGross: "24.00" }];
    box.listed = reopenedRow({
      partyId,
      tables: partyId ? ["Table 12"] : [],
      orderNumber: 23,
      offTable: { paidAt: "2026-10-17T12:40:00Z" },
    });
    box.balance = {
      total: "24.00",
      received: "24.00",
      revision: 6,
      status: "settled",
      outstanding: "0.00",
    };
    const { el } = await mountApp(api);
    await openBills(el);
    const press = (name: string | RegExp) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 2000 });
    await press(/Mia/);
    await press("Put €10.00 on a bill");
    await press("Find a bill");
    await page
      .getByRole("button", { name: "Open, choose the status" })
      .last()
      .click({ timeout: 2000 });
    await page.getByRole("menuitemradio", { name: "Paid", exact: true }).click({ timeout: 2000 });
    const picked = page.getByRole("button", { name: /S\/0012/ }).element();
    await press(/S\/0012/);
    await expect
      .element(page.getByText(/€24.00.*14:40.*Mia.*overpaid by €10.00/).first())
      .toBeVisible();
    expect(picked).toBeVisible();
    expect(assignBookingPayments).not.toHaveBeenCalled();
    await press("Reopen bill");
    await expect
      .poll(() => own(el) && inOwn(el, "[data-title-reopened]"), { timeout: 2000 })
      .toBeTruthy();
    await expect.element(page.getByText("€34.00", { exact: true }).last()).toBeVisible();
    expect(assignBookingPayments).toHaveBeenCalledExactlyOnceWith(
      booking,
      {
        workingOrderId: ID,
        revision: 6,
        reopen: true,
        ...(partyId && { partyId, expectedPartyRevision: 8 }),
      },
      expect.any(String),
    );
  },
);
