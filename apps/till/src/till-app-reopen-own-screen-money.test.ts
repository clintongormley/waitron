import { beforeEach, describe, expect, it, vi } from "vitest";
import { banner, emit, flush, saleResult, till } from "../test/party-app-fixture.js";
import { liveReadFixture } from "../test/live-connection.js";
import { deferred } from "../test/clock-app.js";
import type { BillPaymentView, BillRefundResult, BillRefundView } from "./api/payments-api.js";
import type { TillApp } from "./till-app.js";
import {
  ID,
  balance,
  bills,
  billsShown,
  box,
  card,
  foot,
  openFromBills,
  own,
  press,
  receipt,
  resetBox,
} from "./till-app-reopen-own-screen.test-helpers.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();
beforeEach(resetBox);

/** The bill once €20.00 has come off it: paid €60.00, of which `over` is still too much. */
function overpaid(over = "20.00", refunds: Partial<BillRefundView>[] = []) {
  box.unchanged = false;
  const money = { total: "40.00", outstanding: `-${over}`, overpaid: over };
  box.bill = money;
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

/** The box once the refund has gone through: it closed the bill with one correction. */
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
  await expect.poll(() => foot(el)[0]?.[0]).toContain("Refund");
  press(el, '[data-foot="refund"]');
  await expect.poll(() => window(el) && inWindow(el, "[data-refund-continue]")).toBeTruthy();
  await flush(el);
}
async function sendRefund(el: TillApp) {
  await expect.poll(() => inWindow(el, "[data-refund-continue]")!.disabled).toBe(false);
  pastEarlyPress();
  inWindow(el, "[data-refund-continue]")!.click();
}
const news = (stream: ReturnType<typeof liveReadFixture>) => {
  stream.event("ready");
  stream.event("change", '[{"type":"working_orders"}]');
};
const receiptsRead = (api: Awaited<ReturnType<typeof openFromBills>>["api"]) =>
  api.getTransactionReceipt!.mock.calls.map(([saleId]) => saleId as string);

describe("Refund on a finished table's reopened bill", () => {
  it.each(["after", "before"])(
    "closes the bill and opens its corrected receipt once, when the box's news comes %s its answer",
    async (order) => {
      overpaid();
      const stream = liveReadFixture();
      const sent = deferred<BillRefundResult>();
      const refundBillPayment = vi.fn(() => {
        closedByRefund();
        return sent.promise;
      });
      const { el, api } = await openFromBills({ readLiveEvents: stream.read, refundBillPayment });
      expect(foot(el)).toEqual([["Refund €20.00", "primary"]]);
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
      emit(receipt(el)!, "back-to-find-bill");
      await expect.poll(() => billsShown(el)).toBe(true);
    },
  );

  it("opens the Customer document window instead when the corrected receipt did not go", async () => {
    overpaid();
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

  it("only reads the bill again after a smaller refund, and offers the rest", async () => {
    overpaid();
    const { el, api } = await openFromBills({
      refundBillPayment: vi.fn(async () => {
        overpaid("8.00", [refundOf({ appliedAmount: "12.00" })]);
        return answer(refundOf({ appliedAmount: "12.00" }));
      }),
    });
    await openRefund(el);
    await sendRefund(el);

    await expect.poll(() => foot(el)).toEqual([["Refund €8.00", "primary"]]);
    expect(window(el)).toBeNull();
    expect(receipt(el)).toBeNull();
    expect(api.getTransactionReceipt!).not.toHaveBeenCalled();
    expect(banner(el)).toBeNull();
  });

  it("names what the window can give back, not all the bill is overpaid", async () => {
    overpaid();
    box.balance = {
      ...box.balance,
      overpaidInAdvances: "15.00",
      refundDestinations: {
        overpaid: [{ method: "cash", maximum: "12.00", available: true, reason: null }],
        keptTip: [],
      },
    };
    const { el } = await openFromBills();
    expect(foot(el)).toEqual([["Refund €12.00", "primary"]]);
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
    expect(foot(el)).toEqual([["Refund €20.00", "primary"]]);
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
  });
});
