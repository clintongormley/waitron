import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BillBalance,
  BillPaymentView,
  BillRefundRequest,
  BillRefundView,
  RefundDestination,
} from "../api/payments-api.js";
import { setLocale } from "../i18n/t.js";
import type { TillApp } from "../till-app.js";
import "../till-app.js";
import { chooseApprover, typeApproverPin } from "../widgets/approval-step.test-helpers.js";
import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import {
  balanceOf,
  billOf,
  cardPaymentOf,
  dialog,
  emit,
  flush,
  inDialog,
  invoiceOf,
  openTable,
  orderTakingTill,
  paymentOf,
  resetBillPayDrafts,
  stubApi,
  tableOrder,
  text,
} from "../../test/bill-pay-app.js";

usePressClock();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const booked = (over: Partial<BillPaymentView> = {}): BillPaymentView => ({
  ...paymentOf({ id: "booking", applied: "10.00", tendered: null, change: null }),
  method: "booking_advance",
  hasTicket: true,
  saleId: "acme-sale",
  left: "10.00",
  tipLeft: "0.00",
  givenBack: "0.00",
  refundable: { applied: "10.00", tip: "0.00" },
  ...over,
});
const guestCash = paymentOf({
  id: "guest",
  applied: "2.00",
  tendered: "2.00",
  refundNeeds: { inCash: "payment.take" },
});
const guestCard = cardPaymentOf({ id: "guest-card", applied: "2.00" });

/** A bill reopened over by what `shares` hold, as the box offers it: one Cash choice, the guests'
 * money before the booking's. */
async function openRefund(
  payments: BillPaymentView[],
  shares: { paymentId: string; amount: string }[],
  {
    permissions = ["payment.take", "sale.refund"],
    refuse,
  }: { permissions?: string[]; refuse?: { code: string; status: number } } = {},
) {
  const refunds: BillRefundView[] = [];
  const leftOf = (paymentId: string, amount: string) =>
    Number(amount) -
    refunds
      .filter((refund) => refund.paymentId === paymentId)
      .reduce((sum, { appliedAmount }) => sum + Number(appliedAmount), 0);
  const balance = () => {
    const parts = shares
      .map(({ paymentId, amount }) => ({ paymentId, amount: leftOf(paymentId, amount).toFixed(2) }))
      .filter(({ amount }) => amount !== "0.00");
    const extra = parts.reduce((sum, { amount }) => sum + Number(amount), 0).toFixed(2);
    const cash: RefundDestination = {
      method: "cash",
      maximum: extra,
      available: true,
      reason: null,
      ...(parts.length === 1 ? { paymentId: parts[0]!.paymentId } : { shares: parts }),
    };
    return balanceOf({
      saleId: "sale-1",
      status: parts.length ? "open" : "settled",
      total: "2.00",
      received: (2 + Number(extra)).toFixed(2),
      outstanding: `-${extra}`,
      overpaid: extra,
      payments: payments.map((payment) => ({
        ...payment,
        refunds: refunds.filter((refund) => refund.paymentId === payment.id),
      })),
      ...(parts.length && { refundDestinations: { overpaid: [cash], keptTip: [] } }),
    });
  };
  const bill = () => {
    const { status, total, outstanding, overpaid } = balance();
    return billOf({ status, total, outstanding, overpaid, hasPayments: true });
  };
  const refundBillPayment = vi.fn(
    async (_bill: string, paymentId: string, request: BillRefundRequest) => {
      if (refuse) throw refuse;
      const refund: BillRefundView = {
        id: `r-${refunds.length}`,
        paymentId,
        submissionId: request.submissionId,
        appliedAmount: request.appliedAmount,
        tipAmount: request.tipAmount,
        reason: request.reason,
        state: "completed",
        createdAt: "2026-09-30T20:10:00.000Z",
        completedAt: "2026-09-30T20:10:00.000Z",
        method: "cash",
      };
      refunds.push(refund);
      return { refund, balance: balance() };
    },
  );
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(orderTakingTill),
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getPartyBills: vi.fn(async () => [bill()]),
    getBillBalance: vi.fn(async () => balance()),
    listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    refundBillPayment,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el, permissions);
  const refund = () => tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
  await expect.poll(refund).not.toBeNull();
  refund()!.click();
  await expect.poll(() => sheet(el)).not.toBeNull();
  await flush(el);
  const sent = () =>
    refundBillPayment.mock.calls.map(([, paymentId, request]) => [
      paymentId,
      request.appliedAmount,
      request.cashInstead,
    ]);
  return { el, api, refundBillPayment, sent };
}
const sheet = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-refund-dialog");
async function pressRefund(el: TillApp) {
  pastEarlyPress();
  sheet(el)!.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
  await flush(el, 6);
}
const outcome = (el: TillApp) =>
  text(tableOrder(el)?.shadowRoot!.querySelector("[data-refund-outcome]") ?? null);

it("gives the guests' money back, then two booking payments', in one press on one Cash choice", async () => {
  const { el, sent } = await openRefund(
    [booked(), booked({ id: "second", applied: "4.00" }), guestCash],
    [
      { paymentId: "guest", amount: "2.00" },
      { paymentId: "booking", amount: "6.00" },
      { paymentId: "second", amount: "2.00" },
    ],
  );
  expect(text(sheet(el)!.shadowRoot!.querySelector("[data-way]"))).toBe("Cash");
  await pressRefund(el);
  await expect.poll(sent).toEqual([
    ["guest", "2.00", undefined],
    ["booking", "6.00", undefined],
    ["second", "2.00", undefined],
  ]);
  await expect.poll(() => outcome(el)).toBe("Refunded €10.00 in cash.");
  emit(tableOrder(el), "table-give-back", { excess: null });
  const history = () => [
    ...(dialog(el)?.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-menu-row"]>(
      "[data-history]",
    ) ?? []),
  ];
  await expect
    .poll(() => history().map(({ label, value }) => [label, value]))
    .toEqual([
      ["Booking payment", "€10.00"],
      ["Booking payment", "€4.00"],
      ["Cash", "€2.00"],
      ["Refunded in cash", "−€6.00"],
      ["Refunded in cash", "−€2.00"],
      ["Refunded in cash", "−€2.00"],
    ]);
});

it("takes a smaller amount from a guest's card payment before the booking's", async () => {
  const { el, sent } = await openRefund(
    [booked(), guestCard],
    [
      { paymentId: "guest-card", amount: "2.00" },
      { paymentId: "booking", amount: "8.00" },
    ],
  );
  const amount = sheet(el)!
    .shadowRoot!.querySelector('[name="amount"]')!
    .shadowRoot!.querySelector("input")!;
  amount.value = "3";
  amount.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await flush(el);
  await pressRefund(el);
  await expect.poll(sent).toEqual([
    ["guest-card", "2.00", true],
    ["booking", "1.00", undefined],
  ]);
});

it("asks for a PIN with Give cash refunds before any of it goes back", async () => {
  const { el, api, refundBillPayment, sent } = await openRefund(
    [booked(), guestCash],
    [
      { paymentId: "guest", amount: "2.00" },
      { paymentId: "booking", amount: "8.00" },
    ],
    { permissions: ["payment.take"] },
  );
  await pressRefund(el);
  const approval = () => el.shadowRoot!.querySelector("till-supervisor-override-dialog");
  await expect.poll(approval).not.toBeNull();
  expect(sent()).toEqual([]);
  expect(vi.mocked(api.listApprovers).mock.calls.map(([right]) => right)).toEqual(["sale.refund"]);
  expect(approval()!.reason).toBe("Enter a PIN with Give cash refunds permission");
  await chooseApprover(approval()!, "m-1");
  await typeApproverPin(approval()!, "1234");
  approval()!.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
  await expect.poll(sent).toHaveLength(2);
  for (const [, , request] of refundBillPayment.mock.calls)
    expect(request.override).toEqual({ personId: "m-1", pin: "1234" });
});

it("says so when the device has no cash drawer", async () => {
  const { el } = await openRefund([booked()], [{ paymentId: "booking", amount: "8.00" }], {
    refuse: { code: "drawer.no_printer", status: 400 },
  });
  await pressRefund(el);
  await expect
    .poll(() => sheet(el)!.shadowRoot!.querySelector("wt-form-actions")!.error)
    .toBe("This device has no cash drawer assigned.");
});

describe("in the payments of an unpaid bill", () => {
  const takenOffBy = { saleId: "table-sale", invoiceNumber: "A/45" };
  async function openPayments(refundable: string, reopened: Partial<BillBalance> = {}, taken = {}) {
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue(orderTakingTill),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, ...("takenOffBy" in taken && { invoiceNumber: "A/45" }) }),
        ]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          received: "10.00",
          payments: [booked({ refundable: { applied: refundable, tip: "0.00" }, ...taken })],
          ...reopened,
        }),
      ),
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("10.00")),
      getRefundableTenders: vi.fn().mockResolvedValue([
        {
          tenderId: "11111111-1111-4111-8111-111111111111",
          method: "other",
          last4: null,
          appliedRemaining: refundable,
          tipRemaining: "0.00",
          pendingRefundId: null,
          manual: false,
        },
      ]),
      readGiveBack: vi.fn(() => new Promise(() => {})),
      refundBillPayment: vi.fn(() => new Promise<never>(() => {})),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el, ["payment.take", "sale.refund"]);
    emit(tableOrder(el), "table-give-back", { excess: null });
    await expect.poll(() => dialog(el) && inDialog(el, '[data-payment="booking"]')).toBeTruthy();
    return { el, api, refund: inDialog(el, '[data-payment-refund="booking"]') };
  }

  it("opens Refund on its own receipt", async () => {
    const { el, api, refund } = await openPayments("10.00");
    refund!.click();
    const window = () => el.shadowRoot!.querySelector("till-give-back-dialog");
    await expect.poll(() => window()?.saleId).toBe("acme-sale");
    expect(api.readGiveBack).toHaveBeenCalledWith("acme-sale", {});
    expect(sheet(el)).toBeNull();
  });

  it("once a receipt took it off and the bill was reopened, opens Refund a payment and gives back this one, not the guests' cash", async () => {
    const shares = [
      { paymentId: "guest", amount: "2.00" },
      { paymentId: "booking", amount: "6.00" },
    ];
    const cash = {
      method: "cash",
      maximum: "8.00",
      available: true,
      reason: null,
      shares,
    } as const;
    const overpaid = {
      saleId: "table-sale",
      ...{ total: "4.00", received: "12.00", outstanding: "-8.00", overpaid: "8.00" },
      payments: [
        booked({ takenOffBy, refundableWithoutOwing: "8.00" }),
        { ...guestCash, refundable: { applied: "2.00", tip: "0.00" } },
      ],
      refundDestinations: { overpaid: [cash], keptTip: [] },
    };
    const { el, api, refund } = await openPayments("10.00", overpaid, { takenOffBy });
    refund!.click();
    await expect.poll(() => sheet(el)?.payment?.id).toBe("booking");
    expect(api.readGiveBack).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")).toBeNull();
    await flush(el);
    await pressRefund(el);
    const sent = () =>
      vi.mocked(api.refundBillPayment).mock.calls.map(([, id, ask]) => [id, ask.appliedAmount]);
    await expect.poll(sent).toEqual([["booking", "8.00"]]);
  });

  it.each<[string, boolean, string, Partial<BillBalance>, Partial<BillPaymentView>]>([
    ["taken off a bill paid exactly", false, "10.00", { outstanding: "0.00" }, { takenOffBy }],
    ["taken off a bill with money to pay", false, "10.00", { outstanding: "5.00" }, { takenOffBy }],
    [
      "taken off a printed bill not reopened",
      true,
      "10.00",
      { status: "placed", outstanding: "5.00" },
      { takenOffBy },
    ],
    ["with a kept part", false, "0.00", {}, {}],
  ])("beside a payment %s, offers Refund: %s", async (_, offered, left, bill, taken) => {
    const { refund } = await openPayments(left, bill, taken);
    expect(refund !== null).toBe(offered);
  });
});
