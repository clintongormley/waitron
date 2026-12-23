import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CorrectionDue } from "../api/invoice-delivery-api.js";
import type { BillBalance, BillPaymentView, BillRefundRequest } from "../api/payments-api.js";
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
  discardUnsavedLeave,
  emit,
  flush,
  lock,
  openTable,
  orderTakingTill,
  paymentOf,
  resetBillPayDrafts,
  shell,
  stubApi,
  tableOrder,
} from "../../test/bill-pay-app.js";
import { deferred } from "../../test/clock-app.js";

usePressClock();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const answers = (value: unknown) => vi.fn().mockResolvedValue(value);
const cashPaid = paymentOf({ applied: "130.00", tendered: "130.00" });
const keyed = cardPaymentOf({ entry: "manual", applied: "130.00" });
const cashOffer = (over: object) => ({
  method: "cash" as const,
  maximum: "10.00",
  available: true,
  reason: null,
  ...over,
});
const cardOffer = { ...cashOffer({ paymentId: keyed.id }), method: "card" as const };
const over = (payments: BillPaymentView[], offers: object[], extra = "10.00") =>
  balanceOf({
    saleId: "sale-1",
    received: "130.00",
    outstanding: `-${extra}`,
    overpaid: extra,
    payments,
    refundDestinations: { keptTip: [], overpaid: offers as never },
  });
const cashOverpaid = () => over([cashPaid], [cashOffer({ paymentId: cashPaid.id })]);
const overpaidBill = (workingOrderId = "wo-4", billNumber = 1) =>
  billOf({
    workingOrderId,
    billNumber,
    hasPayments: true,
    status: "placed",
    outstanding: "-10.00",
    overpaid: "10.00",
  });

function refunded(
  request: BillRefundRequest,
  paymentId: string,
  balance: Partial<BillBalance> = { status: "settled", received: "120.00", outstanding: "0.00" },
) {
  return {
    refund: {
      id: `r-${paymentId}`,
      paymentId,
      submissionId: request.submissionId,
      appliedAmount: request.appliedAmount,
      tipAmount: "0.00",
      reason: request.reason,
      state: "completed" as const,
      createdAt: "2026-09-30T20:10:00.000Z",
      completedAt: "2026-09-30T20:10:00.000Z",
    },
    balance: balanceOf(balance),
  };
}

const due = (correctionDue?: CorrectionDue) => ({
  printers: [],
  emailAvailable: true,
  emailNeedsReceiptContact: false,
  correctionDue,
});
const ana = "ana@example.com";
const eva = "eva@example.com";
const known = due({ fullInvoice: false, emailedTo: ana });

let sent: { paymentId: string; request: BillRefundRequest }[];

async function openApp(overrides: Record<string, unknown> = {}, permissions?: string[]) {
  sent = [];
  const api = stubApi({
    getTill: answers(orderTakingTill),
    getDeviceEquipment: answers({ roles: [] }),
    getPartyBills: answers([overpaidBill()]),
    getBillBalance: answers(cashOverpaid()),
    getInvoiceDeliveryOptions: answers(known),
    listApprovers: answers([{ personId: "m-1", displayName: "Marta" }]),
    ...overrides,
    refundBillPayment: vi.fn(
      async (_bill: string, paymentId: string, request: BillRefundRequest) => {
        sent.push({ paymentId, request });
        const answer = overrides.refundBillPayment as
          ((request: BillRefundRequest, paymentId: string) => unknown) | undefined;
        return answer ? answer(request, paymentId) : refunded(request, paymentId);
      },
    ),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el, permissions);
  return { el, api };
}
const sheet = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-refund-dialog");
const inSheet = <T extends HTMLElement = HTMLElement>(el: TillApp, selector: string) =>
  sheet(el)?.shadowRoot!.querySelector<T>(selector) ?? null;
const address = (el: TillApp) =>
  inSheet<HTMLElementTagNameMap["wt-input"]>(el, 'wt-input[name="email"]');

async function openRefund(el: TillApp) {
  const refund = () => tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
  await expect.poll(refund).not.toBeNull();
  refund()!.click();
  await expect.poll(() => sheet(el)).not.toBeNull();
  await flush(el);
}
async function typeAddress(el: TillApp, value: string) {
  await expect.poll(() => address(el)).not.toBeNull();
  const input = address(el)!.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await sheet(el)!.updateComplete;
}
async function pressRefund(el: TillApp, selector = "[data-refund-continue]") {
  pastEarlyPress();
  inSheet(el, selector)!.click();
  await flush(el);
}
const receipts = () => sent.map(({ request }) => request.receipt);

it("reads where the correction goes again after a failed read, and sends what staff chose", async () => {
  const getInvoiceDeliveryOptions = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValue(known);
  const { el } = await openApp({ getInvoiceDeliveryOptions });
  await openRefund(el);
  await expect.poll(() => address(el)?.value).toBe(ana);
  expect(getInvoiceDeliveryOptions).toHaveBeenCalledTimes(2);
  await typeAddress(el, eva);
  await pressRefund(el);
  expect(receipts()).toEqual([{ medium: "email", recipient: eva }]);
  expect(sent[0]!.request).toMatchObject({ reason: "Overpaid", overpaid: true });
});

it("sends the address with an approver's PIN", async () => {
  const guarded = { ...cashPaid, refundNeeds: { toCard: null, inCash: "sale.refund" } };
  const { el } = await openApp(
    {
      getBillBalance: answers(over([guarded as never], [cashOffer({ paymentId: cashPaid.id })])),
    },
    [],
  );
  await openRefund(el);
  await typeAddress(el, eva);
  await pressRefund(el);
  expect(sent).toEqual([]);
  const override = el.shadowRoot!.querySelector("till-supervisor-override-dialog")!;
  await chooseApprover(override, "m-1");
  await typeApproverPin(override, "1234");
  override.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
  await expect
    .poll(() => sent.map(({ request }) => request))
    .toMatchObject([
      {
        receipt: { medium: "email", recipient: eva },
        override: { personId: "m-1", pin: "1234" },
      },
    ]);
});

it.each(["shown", "late"])(
  "sends after a separate terminal's refund only the choice staff saw (%s)",
  async (when) => {
    const options = deferred<typeof known>();
    if (when === "shown") options.resolve(known);
    const { el } = await openApp({
      getTill: answers({ ...orderTakingTill, capabilities: ["print-receipt", "take-orders"] }),
      getBillBalance: answers(over([keyed], [cardOffer])),
      getInvoiceDeliveryOptions: vi.fn(() => options.promise),
    });
    await openRefund(el);
    if (when === "shown") await typeAddress(el, eva);
    await pressRefund(el);
    expect(sent).toEqual([]);
    options.resolve(known);
    await flush(el);
    await pressRefund(el, "[data-refund-terminal-done]");
    expect(sent.map(({ request }) => request)).toMatchObject([{ manualConfirmed: true }]);
    expect(receipts()).toEqual([
      when === "shown" ? { medium: "email", recipient: eva } : undefined,
    ]);
  },
);

it("sends the same choice with every part of a Cash refund", async () => {
  const first = { ...cashPaid, id: "first", applied: "65.00" };
  const second = { ...cashPaid, id: "second", applied: "65.00" };
  const shares = [
    { paymentId: first.id, amount: "6.00" },
    { paymentId: second.id, amount: "4.00" },
  ];
  const { el } = await openApp({
    getBillBalance: answers(over([first, second], [cashOffer({ shares })])),
    refundBillPayment: (request: BillRefundRequest, paymentId: string) =>
      sent.length === 1
        ? {
            ...refunded(request, paymentId),
            balance: over([second], [cashOffer({ paymentId: second.id, maximum: "4.00" })], "4.00"),
          }
        : refunded(request, paymentId),
  });
  await openRefund(el);
  await typeAddress(el, eva);
  await pressRefund(el);
  await expect.poll(() => sent).toHaveLength(2);
  expect(new Set(sent.map(({ paymentId }) => paymentId)).size).toBe(2);
  expect(receipts()).toEqual(Array(2).fill({ medium: "email", recipient: eva }));
});

it("resends the same refund under a corrected address after a lost answer", async () => {
  let offline = true;
  const { el } = await openApp({
    refundBillPayment: (request: BillRefundRequest, paymentId: string) => {
      if (offline) throw new TypeError("Failed to fetch");
      return refunded(request, paymentId);
    },
  });
  await openRefund(el);
  await expect.poll(() => address(el)).not.toBeNull();
  await pressRefund(el);
  await expect.poll(() => sheet(el)?.refusal?.code, { timeout: 5_000 }).toBe("network");
  const lost = sent.at(-1)!.request;
  expect(lost.receipt).toEqual({ medium: "email", recipient: ana });
  offline = false;
  await typeAddress(el, eva);
  await pressRefund(el);
  await expect
    .poll(() => sent.at(-1)!.request)
    .toEqual({ ...lost, receipt: { medium: "email", recipient: eva } });
});

it.each(["another bill", "sign-out"])(
  "forgets the address typed on a till that may not print after %s",
  async (after) => {
    const { el } = await openApp({
      getTill: answers({ ...orderTakingTill, capabilities: ["take-cash"] }),
      getInvoiceDeliveryOptions: answers(due({ fullInvoice: false })),
      getPartyBills: answers([overpaidBill(), overpaidBill("wo-5", 2)]),
      getBillBalance: vi.fn(async (workingOrderId: string) => ({
        ...cashOverpaid(),
        workingOrderId,
      })),
    });
    await openRefund(el);
    await typeAddress(el, eva);
    if (after === "sign-out") {
      emit(shell(el), "logout");
      await discardUnsavedLeave(el);
      await expect.poll(() => lock(el)).toBeTruthy();
      await openTable(el, ["payment.take"], "p2");
    } else {
      inSheet(el, "[data-refund-close]")!.click();
      await expect.poll(() => sheet(el)).toBeNull();
      emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-5" });
      await flush(el);
    }
    await openRefund(el);
    await expect.poll(() => address(el)?.value).toBe("");
    expect(inSheet(el, 'wt-segmented-control[name="delivery"]')).toBeNull();
  },
);

it.each([
  { when: "the till knows it corrects a receipt", options: known, emailed: 0 },
  { when: "only the box's answer says so", options: due(), way: "listed", emailed: 0 },
  { when: "it corrects nothing", options: due(), emailed: 1 },
])(
  "emails an address Pay still held $emailed times after a refund when $when",
  async ({ options, way, emailed }) => {
    const requestEmailDelivery = answers({});
    const printReceipt = answers(undefined);
    const { el } = await openApp({
      requestEmailDelivery,
      printReceipt,
      getInvoiceDeliveryOptions: answers(options),
      refundBillPayment: (request: BillRefundRequest, paymentId: string) => ({
        ...refunded(request, paymentId),
        ...(way && { receipt: { way } }),
      }),
    });
    const { documentDelivery, placement } = (
      el as unknown as { viewOptions: TillApp["viewOptions"] }
    ).viewOptions;
    documentDelivery().payEmail.set("wo-4", ana, placement.operatorSession());
    await openRefund(el);
    const asks = options === known;
    await expect.poll(() => inSheet(el, ".receipt-way") !== null).toBe(asks);
    await pressRefund(el);
    expect(sent.map(({ request }) => "receipt" in request)).toEqual([asks]);
    await expect
      .poll(() => requestEmailDelivery.mock.calls.length + printReceipt.mock.calls.length)
      .toBe(1);
    expect(requestEmailDelivery).toHaveBeenCalledTimes(emailed);
  },
);
