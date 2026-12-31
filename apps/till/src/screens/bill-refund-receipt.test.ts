import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { TillApi } from "../api/client.js";
import type { CorrectionDue } from "../api/invoice-delivery-api.js";
import type {
  BillBalance,
  BillPaymentView,
  BillRefundRequest,
  BillRefundResult,
  BillRefundView,
} from "../api/payments-api.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { setLocale, t } from "../i18n/t.js";
import type { TillApp } from "../till-app.js";
import "../till-app.js";
import { chooseApprover, typeApproverPin } from "../widgets/approval-step.test-helpers.js";
import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";
import { refundedText } from "../widgets/payment-taken.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  segmentedButton,
} from "../widgets/test-helpers.js";
import {
  balanceOf,
  billOf,
  cardPaymentOf,
  dialog,
  discardUnsavedLeave,
  emit,
  expectRefundRows,
  flush,
  inDialog,
  invoiceOf,
  lock,
  openTable,
  orderTakingTill,
  paymentOf,
  resetBillPayDrafts,
  shell,
  stubApi,
  tableOrder,
  text,
  OWED_PRINT,
} from "../../test/bill-pay-app.js";
import { sentCurrent } from "../../test/sent-row-fixtures.js";
import { deferred } from "../../test/clock-app.js";
import { appRefusal } from "../../test/order-refusal.js";
import { BAR_PRINTER, roleOf } from "../../test/pay-equipment-fixtures.js";

usePressClock();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const answers = (value: unknown) => vi.fn().mockResolvedValue(value);
const cashPaid = paymentOf({ applied: "120.00", tendered: "120.00" });
const keyed = cardPaymentOf({ entry: "manual", applied: "120.00" });
const offer = { method: "cash", maximum: "10.00", available: true, reason: null } as const;
const cashOffer = (over: object) => ({ ...offer, ...over });
const cardOffer = { ...cashOffer({ paymentId: keyed.id }), method: "card" as const };
const booking = paymentOf({
  id: "booking",
  submissionId: "booking-1",
  method: "booking_advance",
  applied: "10.00",
  tendered: null,
  change: null,
  hasTicket: true,
  saleId: "booking-sale",
});
const over = (payments: BillPaymentView[], offers: object[], extra = "10.00") =>
  balanceOf({
    saleId: "sale-1",
    received: "130.00",
    outstanding: `-${extra}`,
    overpaid: extra,
    payments: [...payments, booking],
    refundDestinations: { keptTip: [], overpaid: offers as never },
  });
const cashOverpaid = () => over([cashPaid], [cashOffer({ paymentId: cashPaid.id })]);
const extra = { hasPayments: true, outstanding: "-10.00", overpaid: "10.00" };
const overpaidBill = (workingOrderId = "wo-4", billNumber = 1) =>
  billOf({ workingOrderId, billNumber, status: "placed", ...extra });

function refunded(
  request: BillRefundRequest,
  paymentId: string,
  balance: Partial<BillBalance> = { status: "settled", received: "120.00", outstanding: "0.00" },
) {
  return {
    refund: {
      ...request,
      id: `r-${paymentId}`,
      paymentId,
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
const toEva = { medium: "email", recipient: eva };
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
        const answer = (overrides.refundBillPayment ?? refunded) as typeof refunded;
        return answer(request, paymentId);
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
const chooseWay = (el: TillApp, way: "print" | "email") =>
  segmentedButton(sheet(el)!.shadowRoot!, "wt-segmented-control", way)!.click();
async function chooseEmail(el: TillApp, to: string) {
  await expect.poll(() => inSheet(el, ".receipt-way")).not.toBeNull();
  chooseWay(el, "email");
  await typeAddress(el, to);
}
async function pressRefund(el: TillApp, selector = "[data-refund-continue]") {
  pastEarlyPress();
  inSheet(el, selector)!.click();
  await flush(el);
}
async function refundAndClose(el: TillApp, selector?: string) {
  await pressRefund(el, selector);
  await expect.poll(() => sheet(el)).toBeNull();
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
  expect(receipts()).toEqual([toEva]);
  expect(sent[0]!.request).toMatchObject({ reason: "Overpaid", overpaid: true });
});

it("sends the address with an approver's PIN", async () => {
  const guarded = { ...cashPaid, refundNeeds: { toCard: null, inCash: "sale.refund" } };
  const { el } = await openApp(
    { getBillBalance: answers(over([guarded as never], [cashOffer({ paymentId: cashPaid.id })])) },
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
    .toMatchObject([{ receipt: toEva, override: { personId: "m-1", pin: "1234" } }]);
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
    expect(receipts()).toEqual([when === "shown" ? toEva : undefined]);
  },
);

it("sends the same choice with every part of a Cash refund", async () => {
  const first = { ...cashPaid, id: "first", applied: "55.00" };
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
  expect(receipts()).toEqual(Array(2).fill(toEva));
});

it("says what SumUp already refunded when the box refuses Cash for it", async () => {
  const { el } = await openApp({
    refundBillPayment: () => {
      throw { code: "tender.refunded_elsewhere", money: "8.00", status: 409 };
    },
  });
  await openRefund(el);
  await expect.poll(() => address(el)).not.toBeNull();
  await pressRefund(el);
  const said = () =>
    inSheet<HTMLElementTagNameMap["wt-form-actions"]>(el, "wt-form-actions")?.error;
  await expect.poll(said).toBe("SumUp shows €8.00 already refunded.");
});

describe("a window opened before SumUp showed one of two cards returned", () => {
  const first = { ...keyed, id: "first", entry: "reader" as const, applied: "55.00" };
  const second = { ...first, id: "second", applied: "65.00" };
  const card = (paymentId: string, maximum: string) => ({ ...cardOffer, paymentId, maximum });
  const cards = [card(first.id, "8.00"), card(second.id, "1.00")];
  const shares = [
    { paymentId: first.id, amount: "8.00" },
    { paymentId: second.id, amount: "1.00" },
  ];
  const both = over([first, second], [cashOffer({ shares, maximum: "9.00" }), ...cards], "9.00");
  const marked = over(
    [first, second],
    [cashOffer({ paymentId: second.id, maximum: "1.00" }), ...cards],
    "9.00",
  );
  const presses = () =>
    sent.map(({ paymentId, request }) => [paymentId, request.appliedAmount, request.cashInstead]);

  it("pays the other card's share in cash on the next press, without being closed", async () => {
    const getBillBalance = answers(both);
    const { el } = await openApp({
      getBillBalance,
      refundBillPayment: (request: BillRefundRequest, paymentId: string) => {
        if (paymentId === first.id) {
          getBillBalance.mockResolvedValue(marked);
          throw { code: "tender.refunded_elsewhere", money: "8.00", status: 409 };
        }
        return refunded(request, paymentId);
      },
    });
    await openRefund(el);
    await expect.poll(() => address(el)).not.toBeNull();
    const button = () => text(inSheet(el, "[data-refund-continue]"));
    expect(button()).toBe("Refund €9.00");
    await pressRefund(el);
    await expect.poll(button).toBe("Refund €1.00");
    await pressRefund(el);
    await expect.poll(presses).toEqual([
      [first.id, "8.00", true],
      [second.id, "1.00", true],
    ]);
  });

  it("still sends the returned card when staff choose it", async () => {
    const { el } = await openApp({ getBillBalance: answers(marked) });
    await openRefund(el);
    await expect.poll(() => inSheet(el, `[data-way="${first.id}"]`)).not.toBeNull();
    inSheet(el, `[data-way="${first.id}"]`)!.click();
    await flush(el);
    await pressRefund(el);
    await expect.poll(presses).toEqual([[first.id, "8.00", undefined]]);
  });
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
  await expect.poll(() => sent.at(-1)!.request).toEqual({ ...lost, receipt: toEva });
});

const readerPaid = cardPaymentOf({ id: "reader-1", applied: "120.00" });
const paidOver = (payment: BillPaymentView, saleId: string | undefined) => ({
  ...over([payment], [{ ...offer, method: payment.method, paymentId: payment.id }]),
  saleId,
});

/** A box that makes a refund once per number, as the real one does, lists each under its number in
 * the bill, and loses its answers until `online`. */
function losingBox(
  payment: BillPaymentView,
  { saleId }: { saleId?: string } = { saleId: "sale-1" },
) {
  const refunds: BillRefundView[] = [];
  const balance = () =>
    refunds.length === 0
      ? paidOver(payment, saleId)
      : balanceOf({
          saleId,
          status: "settled",
          received: "120.00",
          outstanding: "0.00",
          payments: [{ ...payment, refunds: [...refunds] }, booking],
        });
  const box = {
    online: false,
    reaches: true,
    refunds,
    balance,
    getBillBalance: vi.fn<TillApi["getBillBalance"]>(async () => balance()),
    refundBillPayment: (request: BillRefundRequest, paymentId: string) => {
      const made = () => refunds.find((each) => each.submissionId === request.submissionId);
      if ((box.reaches || box.online) && !made()) {
        if (request.overpaid && refunds.length > 0)
          throw Object.assign(new Error(), { code: "bill.not_overpaid", status: 409 });
        const { refund } = refunded(request, paymentId);
        refunds.push({ ...refund, id: `r-${refunds.length}` });
      }
      if (!box.online) throw new TypeError("Failed to fetch");
      return { refund: made()!, balance: balance() };
    },
  };
  return box;
}
type LosingBox = ReturnType<typeof losingBox>;
const boxReads = ({ getBillBalance, refundBillPayment }: LosingBox) => ({
  getBillBalance,
  refundBillPayment,
});
const done = "Refunded €10.00 in cash.";
const doneCard = "Refunded €10.00 to the card.";
const otherTills = (): BillRefundView =>
  refunded(
    { submissionId: "other", appliedAmount: "10.00", tipAmount: "0.00", reason: "Overpaid" },
    cashPaid.id,
  ).refund;
const numbers = () => new Set(sent.map(({ request }) => request.submissionId)).size;
const lostAnswer = (el: TillApp) =>
  expect.poll(() => sheet(el)?.refusal?.code, { timeout: 5_000 }).toBe("network");
const refundButton = (el: TillApp) => text(inSheet(el, "[data-refund-continue]"));
async function openFrom(el: TillApp, place: "bill" | "payments") {
  if (place === "bill") return openRefund(el);
  emit(tableOrder(el), "table-give-back", { excess: null });
  await expect.poll(() => dialog(el) && inDialog(el, "[data-payment-refund]")).toBeTruthy();
  inDialog(el, "[data-payment-refund]")!.click();
  await expect.poll(() => sheet(el)).not.toBeNull();
  await flush(el);
  inSheet(el, '[data-way="reader-1"]')?.click();
  await flush(el);
}
/** The payments list of a settled bill holds the outcome without drawing it. */
function refundSaid(el: TillApp, place: "bill" | "payments") {
  if (place === "bill")
    return text(tableOrder(el).shadowRoot!.querySelector("[data-refund-outcome]"));
  const said = dialog(el)?.refunded;
  return said ? refundedText(said) : "";
}

async function expectRefundMade(el: TillApp, place: "bill" | "payments", says: string) {
  const row = { [done]: "Refunded in cash", [doneCard]: "Refunded to the card" }[says];
  if (place === "bill" && row) return expectRefundRows(el, [[row, "−€10.00"]]);
  await expect.poll(() => refundSaid(el, place), { timeout: 5_000 }).toBe(says);
  if (place === "payments")
    await expect.poll(() => inDialog(el, "[data-payment-refunded]")).not.toBeNull();
}

const ordinaryCard = (refunds: BillRefundView[] = []) => {
  const payment = { ...readerPaid, applied: "130.00", refunds };
  return { ...paidOver(payment, "sale-1"), payments: [payment] };
};

const lostCases = [
  { place: "bill", payment: cashPaid, says: "Refunded €10.00 in cash." },
  { place: "bill", payment: readerPaid, says: "Refunded €10.00 to the card." },
  { place: "payments", payment: cashPaid, says: "Refunded €10.00 in cash." },
  { place: "payments", payment: readerPaid, says: "Refunded €10.00 to the card." },
] as const;

it.each(lostCases)(
  "says a refund whose answers were lost was made, sending nothing more ($place, $payment.method)",
  async ({ place, payment, says }) => {
    const box = losingBox(payment);
    const { el } = await openApp(boxReads(box));
    await openFrom(el, place);
    await pressRefund(el);
    await expectRefundMade(el, place, says);
    expect(sheet(el)).toBeNull();
    expect([sent.length, numbers(), box.refunds.length]).toEqual([3, 1, 1]);
  },
);

it.each(["bill", "payments"] as const)(
  "says what SumUp already refunded when the answers saying so were lost (%s)",
  async (place) => {
    const getBillBalance = answers(ordinaryCard());
    const { el } = await openApp({
      getBillBalance,
      refundBillPayment: (request: BillRefundRequest, paymentId: string) => {
        const { refund } = refunded(request, paymentId);
        const failed = { ...refund, state: "failed" as const, completedAt: null };
        const refunds = [{ ...failed, returned: "130.00" }];
        getBillBalance.mockResolvedValue(ordinaryCard(refunds));
        throw new TypeError("Failed to fetch");
      },
    });
    await openFrom(el, place);
    await pressRefund(el);
    await expect
      .poll(() => refundSaid(el, place), { timeout: 5_000 })
      .toBe("SumUp shows €130.00 already refunded.");
    expect([sent.length, numbers()]).toEqual([3, 1]);
  },
);

it("says what SumUp already refunded once a refund listed as waiting is found returned", async () => {
  const getBillBalance = answers(ordinaryCard());
  const lists = (request: BillRefundRequest, change: Partial<BillRefundView>) => {
    const refund = { ...refunded(request, readerPaid.id).refund, completedAt: null, ...change };
    getBillBalance.mockResolvedValue(ordinaryCard([refund]));
  };
  const { el } = await openApp({
    getBillBalance,
    refundBillPayment: (request: BillRefundRequest) => {
      lists(request, { state: "pending" });
      throw new TypeError("Failed to fetch");
    },
  });
  await openRefund(el);
  await pressRefund(el);
  await expectRefundMade(el, "bill", t("bill_refund.pending").replace("{amount}", "€10.00"));
  lists(sent[0]!.request, { state: "failed", returned: "130.00" });
  emit(tableOrder(el), "bill-balance-retry");
  await expect.poll(() => refundSaid(el, "bill")).not.toContain("waiting");
  expect(refundSaid(el, "bill")).toBe("SumUp shows €130.00 already refunded.");
});

it.each(lostCases)(
  "keeps a lost refund's amount and number when the bill cannot be read, and pays once ($place, $payment.method)",
  async ({ place, payment, says }) => {
    const box = losingBox(payment);
    const { el } = await openApp(boxReads(box));
    await openFrom(el, place);
    // Only the first read fails: the order screen's own later read lists the refund.
    box.getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await pressRefund(el);
    await lostAnswer(el);
    await flush(el, 6);
    expect(sheet(el)!.overpaid?.excess).toBe("10.00");
    expect(refundButton(el)).toBe("Refund €10.00");
    box.online = true;
    await pressRefund(el);
    await expectRefundMade(el, place, says);
    expect([sent.length, numbers(), box.refunds.length]).toEqual([4, 1, 1]);
  },
);

it.each(lostCases)(
  "sends a refund that never reached the box only when staff press again, under its number ($place, $payment.method)",
  async ({ place, payment, says }) => {
    const box = losingBox(payment);
    box.reaches = false;
    const { el } = await openApp(boxReads(box));
    await openFrom(el, place);
    await pressRefund(el);
    await lostAnswer(el);
    await flush(el, 6);
    expect([sent.length, box.refunds.length]).toEqual([3, 0]);
    expect(refundButton(el)).toBe("Refund €10.00");
    box.online = true;
    await pressRefund(el);
    await expectRefundMade(el, place, says);
    expect([sent.length, numbers(), box.refunds.length]).toEqual([4, 1, 1]);
  },
);

it.each(["bill", "payments"] as const)(
  "pays nothing more when another till refunded the extra while the answers were lost (%s)",
  async (place) => {
    const box = losingBox(cashPaid);
    box.reaches = false;
    const { el } = await openApp(boxReads(box));
    await openFrom(el, place);
    box.refunds.push(otherTills());
    box.getBillBalance.mockClear();
    await pressRefund(el);
    await lostAnswer(el);
    await flush(el, 6);
    expect(box.getBillBalance).toHaveBeenCalledTimes(1);
    expect(sheet(el)!.overpaid?.excess).toBe("10.00");
    box.online = true;
    await pressRefund(el);
    await expect.poll(() => sheet(el)?.refusal?.code).toBe("bill.not_overpaid");
    expect([sent.length, numbers(), box.refunds.length]).toEqual([4, 1, 1]);
    await expect.poll(() => sheet(el)!.overpaid?.excess).not.toBe("10.00");
  },
);

it.each(["cannot be read", "holds another till's refund"])(
  "keeps a lost refund's window when the approver's PIN is then refused and the bill %s",
  async (bill) => {
    const needs = { inCash: "sale.refund" } as const;
    const box = losingBox({ ...cashPaid, refundNeeds: needs });
    box.reaches = bill === "cannot be read";
    let wrongPin = false;
    const { el } = await openApp(
      {
        ...boxReads(box),
        refundBillPayment: (request: BillRefundRequest, paymentId: string) => {
          if (wrongPin) throw Object.assign(new Error(), { code: "pin.invalid", status: 401 });
          return box.refundBillPayment(request, paymentId);
        },
      },
      ["payment.take"],
    );
    const approval = () => el.shadowRoot!.querySelector("till-supervisor-override-dialog");
    const pin = async () => {
      await expect.poll(approval).not.toBeNull();
      emit(approval()!, "override-confirm", { personId: "m-1", pin: "1234" });
      await flush(el, 6);
    };
    await openFrom(el, "payments");
    box.getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await pressRefund(el);
    await pin();
    await lostAnswer(el);
    if (box.reaches) box.getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    else box.refunds.push(otherTills());
    wrongPin = true;
    await pressRefund(el);
    await pin();
    expect(approval()!.error?.code).toBe("pin.invalid");
    expect(sheet(el)!.overpaid?.excess).toBe("10.00");
    wrongPin = false;
    box.online = true;
    await pin();
    expect([numbers(), box.refunds.length]).toEqual([1, 1]);
    if (box.reaches) await expectRefundMade(el, "payments", "Refunded €10.00 in cash.");
    else expect(sheet(el)!.refusal?.code).toBe("bill.not_overpaid");
  },
);

it.each(["bill", "payments"] as const)(
  "sends the receipt staff chose once a lost refund is found made (%s)",
  async (place) => {
    const requestEmailDelivery = answers({ status: "sent" });
    const { el, api } = await openApp({
      ...boxReads(losingBox(cashPaid, place === "bill" ? {} : { saleId: "sale-1" })),
      getInvoiceDeliveryOptions: answers(place === "bill" ? due() : known),
      requestEmailDelivery,
    });
    await openFrom(el, place);
    await chooseEmail(el, eva);
    await pressRefund(el);
    await expect.poll(() => sheet(el), { timeout: 5_000 }).toBeNull();
    await flush(el, 6);
    if (place === "payments") return expect(receipts()).toEqual(Array(3).fill(toEva));
    const asked = vi.mocked(api.requestEmailDelivery).mock.calls;
    expect(asked.map(([bill, to]) => [bill, to])).toEqual([["wo-4", eva]]);
  },
);

it("goes on to the second cash part once the first, its answers lost, is found made", async () => {
  const first = { ...cashPaid, id: "first", applied: "55.00" };
  const second = { ...cashPaid, id: "second", applied: "65.00" };
  const shares = [
    { paymentId: first.id, amount: "6.00" },
    { paymentId: second.id, amount: "4.00" },
  ];
  let made: BillRefundView | undefined;
  const last: BillRefundView[] = [];
  const { el } = await openApp({
    getBillBalance: vi.fn(async () =>
      made
        ? over(
            [
              { ...first, refunds: [made] },
              { ...second, refunds: last },
            ],
            [cashOffer({ paymentId: second.id, maximum: "4.00" })],
            "4.00",
          )
        : over([first, second], [cashOffer({ shares })]),
    ),
    refundBillPayment: (request: BillRefundRequest, paymentId: string) => {
      if (paymentId === second.id) {
        const answer = refunded(request, paymentId);
        last.push(answer.refund);
        return answer;
      }
      made ??= refunded(request, paymentId).refund;
      throw new TypeError("Failed to fetch");
    },
  });
  await openRefund(el);
  await pressRefund(el);
  await expectRefundRows(el, [
    ["Refunded in cash", "−€6.00"],
    ["Refunded in cash", "−€4.00"],
  ]);
  expect(sent.map(({ paymentId, request }) => [paymentId, request.appliedAmount])).toEqual([
    [first.id, "6.00"],
    [first.id, "6.00"],
    [first.id, "6.00"],
    [second.id, "4.00"],
  ]);
  expect(numbers()).toBe(2);
});

it("waits only the ordinary read's limit for the bill after a refund's answers were lost", async () => {
  onTestFinished(() => void vi.useRealTimers());
  const box = losingBox(cashPaid);
  const { el } = await openApp(boxReads(box));
  await openRefund(el);
  let signal: AbortSignal | undefined;
  box.getBillBalance.mockImplementationOnce(
    (_bill, options) =>
      new Promise((_resolve, reject) => {
        signal = options!.signal!;
        signal.addEventListener("abort", () => reject(signal!.reason as Error));
      }),
  );
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  pastEarlyPress();
  inSheet(el, "[data-refund-continue]")!.click();
  await vi.waitFor(() => expect(signal).toBeDefined(), { timeout: 5_000 });
  await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
  expect(signal!.aborted).toBe(true);
  vi.useRealTimers();
  await lostAnswer(el);
  expect(sheet(el)!.busy).toBe(false);
});

it.each(lostCases)(
  "sends an answered refund once and says it was made ($place, $payment.method)",
  async ({ place, payment, says }) => {
    const box = losingBox(payment);
    box.online = true;
    const { el } = await openApp(boxReads(box));
    await openFrom(el, place);
    await pressRefund(el);
    await expectRefundMade(el, place, says);
    expect([sent.length, box.refunds.length]).toEqual([1, 1]);
  },
);

/** A box whose first answer to a refund is `fault`, sent after making the refund or, unless it
 * `makes` it, before. */
function faultingBox(
  payment: BillPaymentView,
  fault: { code: string; status: number },
  makes = true,
) {
  const box = losingBox(payment);
  box.online = true;
  const answer = box.refundBillPayment;
  let failed = false;
  box.refundBillPayment = (request, paymentId) => {
    if (failed) return answer(request, paymentId);
    failed = true;
    if (makes) answer(request, paymentId);
    throw Object.assign(new Error(), fault);
  };
  return box;
}
const faultCases = lostCases.flatMap((each) => [
  { ...each, code: "server.internal", status: 500 },
  { ...each, code: "storage.disk_full", status: 507 },
]);

it.each(faultCases)(
  "says a refund was made when the box failed after making it ($place, $payment.method, $code)",
  async ({ place, payment, says, code, status }) => {
    const box = faultingBox(payment, { code, status });
    const { el } = await openApp(boxReads(box));
    await openFrom(el, place);
    await pressRefund(el);
    await expectRefundMade(el, place, says);
    expect(sheet(el)).toBeNull();
    expect([sent.length, numbers(), box.refunds.length]).toEqual([1, 1, 1]);
  },
);

it.each(faultCases)(
  "keeps the amount and number when the box failed and the bill cannot be read ($place, $payment.method, $code)",
  async ({ place, payment, says, code, status }) => {
    const box = faultingBox(payment, { code, status });
    const { el } = await openApp(boxReads(box));
    await openFrom(el, place);
    box.getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await pressRefund(el);
    await lostAnswer(el);
    await flush(el, 6);
    expect(sheet(el)!.overpaid?.excess).toBe("10.00");
    await pressRefund(el);
    await expectRefundMade(el, place, says);
    expect([sent.length, numbers(), box.refunds.length]).toEqual([2, 1, 1]);
  },
);

it.each(lostCases)(
  "shows the box's own failure when it made no refund, and sends the same number again ($place, $payment.method)",
  async ({ place, payment, says }) => {
    const box = faultingBox(payment, { code: "server.internal", status: 500 }, false);
    const { el } = await openApp(boxReads(box));
    await openFrom(el, place);
    await pressRefund(el);
    await expect.poll(() => sheet(el)?.refusal?.code).toBe("server.internal");
    await flush(el, 6);
    expect([sent.length, box.refunds.length]).toEqual([1, 0]);
    await pressRefund(el);
    await expectRefundMade(el, place, says);
    expect([sent.length, numbers(), box.refunds.length]).toEqual([2, 1, 1]);
  },
);

it.each(lostCases)(
  "says a refund was made when its first answer was lost and its second refused ($place, $payment.method)",
  async ({ place, payment, says }) => {
    const box = losingBox(payment);
    const { el } = await openApp({
      ...boxReads(box),
      refundBillPayment: (request: BillRefundRequest, paymentId: string) => {
        if (sent.length === 1) return box.refundBillPayment(request, paymentId);
        throw Object.assign(new Error(), { code: "authorization.not_permitted", status: 403 });
      },
    });
    await openFrom(el, place);
    await pressRefund(el);
    await expectRefundMade(el, place, says);
    expect([sent.length, numbers(), box.refunds.length]).toEqual([2, 1, 1]);
  },
);

async function changePerson(el: TillApp, unsaved = false) {
  emit(shell(el), "logout");
  if (unsaved) await discardUnsavedLeave(el);
  await expect.poll(() => lock(el)).toBeTruthy();
  await openTable(el, ["payment.take"], "p2");
}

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
    if (after === "sign-out") await changePerson(el, true);
    else {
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

const answering =
  (receipt: BillRefundResult["receipt"]) => (request: BillRefundRequest, paymentId: string) => ({
    ...refunded(request, paymentId),
    receipt,
  });
const mayNotPrint = answers({ ...orderTakingTill, capabilities: ["take-cash"] });
const documentWindow = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-settlement-document-dialog");
const inWindow = (el: TillApp, selector: string) =>
  documentWindow(el)?.shadowRoot!.querySelector<HTMLElement>(selector) ?? null;
const said = (el: TillApp) => text(inWindow(el, "[data-undelivered] [role=alert]"));
const outcome = (el: TillApp) =>
  text(inWindow(el, "[data-refund-outcome]:has(+ [data-undelivered])"));
const toast = (el: TillApp) => {
  const notice =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-nfc-notice]");
  if (!notice?.open) return "";
  return notice.duration === 0 ? notice.message : `Fades: ${notice.message}`;
};

/** The box's reads of a bill whose first receipt printed and whose correction went no way. */
function listedReads(invoiceType?: "R4" | "F1") {
  const attempt = { id: "d-1", medium: "receipt", designation: "original", status: "failed" };
  const status = (current: object, email: object | null) => ({
    current,
    originalCompleted: false,
    originalPrinterId: null,
    actions: { retryOriginal: null, print: null, receiptInstead: null, email },
    history: [current],
  });
  const reads = answers(status(attempt, { designation: "original" }));
  return {
    getFiledTicket: answers({ ...invoiceOf("120.00"), invoiceType }),
    getReceiptPrintStatus: answers({ status: "done" }),
    reprintTransaction: answers(undefined),
    getReceiptEmailDeliveries: reads,
    getInvoiceDeliveries: reads,
    requestEmailDelivery: vi.fn(async () => {
      const queued = { ...attempt, id: "d-2", medium: "email", status: "queued" };
      reads.mockResolvedValue(status({ ...queued, status: "sent" }, null));
      reads.mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(status(queued, null));
      return queued;
    }),
  };
}

it.each([false, true])(
  "opens the earlier booking correction after cash refund, second print also failed: %s",
  async (both) => {
    const reads = listedReads("R4");
    const second = { ...booking, id: "second", saleId: "other-sale", submissionId: "other" };
    const shares = [
      { paymentId: booking.id, amount: "6.00" },
      { paymentId: second.id, amount: "4.00" },
    ];
    const due = { fullInvoice: true, emailAvailable: false };
    const { el, api } = await openApp(
      {
        getBillBalance: answers({ ...over([second], [cashOffer({ shares })]), saleId: undefined }),
        getInvoiceDeliveryOptions: answers({ bookingCorrections: { booking: due, second: due } }),
        getDeviceEquipment: answers({ roles: unset }),
        getTransactionReceipt: answers({ ...invoiceOf("-6.00"), invoiceType: "R4" }),
        getTransactionDeliveries: reads.getInvoiceDeliveries,
        getTransactionReceiptPrint: reads.getReceiptPrintStatus,
        refundBillPayment: (request: BillRefundRequest, id: string) =>
          id === booking.id
            ? {
                ...staysOpen(request, id),
                balance: {
                  ...over([second], [cashOffer({ paymentId: second.id, maximum: "4.00" })], "4.00"),
                  saleId: undefined,
                },
                receipt: { way: "listed", saleId: "first-correction" },
              }
            : {
                ...staysOpen(request, id),
                ...(both && { receipt: { way: "listed", saleId: "second-correction" } }),
              },
      },
      ["payment.take", "sale.refund"],
    );
    await openRefund(el);
    await pressRefund(el);
    await expect.poll(() => sent.map(({ paymentId }) => paymentId)).toEqual(["booking", "second"]);
    await expect.poll(() => documentWindow(el)).not.toBeNull();
    expect(api.getTransactionReceipt).toHaveBeenCalledWith("first-correction");
  },
);

it.each(["table", "counter"])(
  "at %s opens the booking correction itself when Print fails before the meal closes",
  async (surface) => {
    const reads = listedReads("R4");
    const options = {
      getBillBalance: answers({
        ...over([cashPaid], [cashOffer({ paymentId: booking.id })]),
        saleId: undefined,
      }),
      getInvoiceDeliveryOptions: answers({
        ...due(),
        bookingCorrections: { booking: { fullInvoice: true, emailAvailable: true } },
      }),
      getDeviceEquipment: answers({ roles: unset }),
      getTransactionReceipt: answers({ ...invoiceOf("-10.00"), invoiceType: "R4" }),
      getTransactionDeliveries: reads.getInvoiceDeliveries,
      getTransactionReceiptPrint: reads.getReceiptPrintStatus,
      refundBillPayment: (request: BillRefundRequest, id: string) => ({
        ...staysOpen(request, id),
        receipt: { way: "listed", saleId: "booking-correction" },
      }),
    };
    const el =
      surface === "counter"
        ? await openAtCounter(options, "10.00", ["payment.take", "sale.refund"])
        : (await openApp(options, ["payment.take", "sale.refund"])).el;
    if (surface === "table") await openRefund(el);
    await expect.poll(() => inSheet(el, ".receipt-way")).not.toBeNull();
    await pressRefund(el);
    await expect.poll(() => sent.map(({ paymentId }) => paymentId)).toEqual(["booking"]);
    await expect.poll(() => documentWindow(el)).not.toBeNull();
    expect(options.getTransactionReceipt).toHaveBeenCalledWith("booking-correction");
    await expect
      .poll(() => options.getTransactionDeliveries)
      .toHaveBeenCalledWith("booking-correction");
    expect(said(el)).toBe("No receipt printer is assigned to this device to print the invoice on.");
  },
);

const bar = (over = {}) => [roleOf("receipt", { ...BAR_PRINTER, ...over }, [BAR_PRINTER])];
const unset = [roleOf("receipt", null, [BAR_PRINTER])];
it.each([
  ["Print", unset, "No receipt printer is assigned to this device."],
  ["Email", bar(), "Receipt could not print"],
  ["Email", unset, "No receipt printer is assigned to this device to print the invoice on.", "R4"],
  ["Email", bar({ available: false }), "Barra is switched off", "R4"],
] as const)(
  "when %s was chosen, offers by email what the box listed (%#)",
  async (chosen, roles, why, invoiceType?: "R4") => {
    const { el, api } = await openApp({
      ...listedReads(invoiceType),
      getDeviceEquipment: answers({ roles }),
      refundBillPayment: answering({ way: "listed" }),
    });
    await openRefund(el);
    await typeAddress(el, eva);
    if (chosen === "Print") chooseWay(el, "print");
    await pressRefund(el);
    const button = '[data-undelivered] + [data-test="email-invoice"]';
    await expect.poll(() => inWindow(el, button)).not.toBeNull();
    expect(said(el)).toBe(why);
    const send = inWindow(el, button)!;
    expect(text(send)).toBe("Send by email");
    expect(text(inWindow(el, "wt-dialog"))).not.toMatch(/within a day|copy/i);
    send.click();
    await expect.poll(() => inWindow(el, "wt-invoice-email-dialog")).not.toBeNull();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    emit(documentWindow(el)!, "invoice-email-send", { recipient: ana });
    await vi.waitFor(() => inWindow(el, "[data-first-read-retry]")!.click());
    const emailed = () => text(inWindow(el, "[data-emailed-to]"));
    await expect.poll(emailed).toBe(`Sending the ${invoiceType ? "invoice" : "receipt"}.`);
    await vi.advanceTimersByTimeAsync(5_000);
    vi.useRealTimers();
    await expect.poll(emailed).toBe(`Emailed to ${ana}`);
    expect(said(el)).toBe("");
    expect(api.requestEmailDelivery).toHaveBeenCalledWith("wo-4", ana, expect.any(String));
    inWindow(el, "[data-settlement-done]")!.click();
    await expect.poll(() => documentWindow(el)).toBeNull();
    expect(tableOrder(el).orderId).toBe("wo-4");
    expect(sent).toHaveLength(1);
  },
);

const unread = { getInvoiceDeliveryOptions: vi.fn().mockRejectedValue(new TypeError("offline")) };
const barred = { "The receipt cannot be printed or emailed.": {}, "Receipt not sent": unread };
it.each(Object.entries(barred))("where Print is barred, says only: %s", async (why, options) => {
  const { el } = await openApp({
    ...listedReads(),
    ...options,
    getTill: mayNotPrint,
    refundBillPayment: answering({ way: "listed" }),
  });
  await openRefund(el);
  await pressRefund(el);
  await expect.poll(() => said(el)).toBe(why);
  await flush(el);
  expect(inWindow(el, '[data-test="email-invoice"]')).toBeNull();
});

const issues = { getInvoiceDeliveryOptions: answers(due({ fullInvoice: false, files: "new" })) };
it.each([
  ["Full invoice not delivered", { ...listedReads("F1"), ...unread, getTill: mayNotPrint }],
  ["Printing failed.", { ...issues, getFiledTicket: vi.fn().mockRejectedValue({}) }],
])("says of a new invoice for the customer waiting: %s", async (why, reads) => {
  const { el } = await openApp({
    ...reads,
    getDeviceEquipment: answers({ roles: bar() }),
    refundBillPayment: answering({ way: "listed" }),
  });
  await openRefund(el);
  await pressRefund(el);
  await expect.poll(() => said(el) || toast(el)).toContain(why);
});

const noWay = { getInvoiceDeliveryOptions: answers({ ...known, emailAvailable: false }) };
it.each([
  ["it printed", "printed", {}],
  ["the address was left blank where Print is not offered", "listed", { getTill: mayNotPrint }],
  ["the sheet said it could go no way", "listed", noWay],
  ["the sheet said so on a till that may not print", "listed", { ...noWay, getTill: mayNotPrint }],
] as const)("opens no window when %s", async (_, way, till) => {
  const { el } = await openApp({
    ...listedReads(),
    ...till,
    refundBillPayment: answering({ way }),
  });
  await openRefund(el);
  await expect.poll(() => inSheet(el, ".receipt-way, .receipt-unavailable")).not.toBeNull();
  if (way === "listed" && address(el)) await typeAddress(el, "");
  await pressRefund(el);
  await expect.poll(() => sheet(el)).toBeNull();
  await flush(el, 6);
  expect(documentWindow(el)).toBeNull();
  expect(toast(el)).toBe("");
});

const anna = "The correction is being emailed to anna@example.com.";
it.each([
  { shown: ana, says: anna },
  { shown: "anna@example.com", says: "" },
])("at a table, emailed to anna@ with $shown on screen, says: $says", async ({ shown, says }) => {
  const box = losingBox(cashPaid);
  box.online = true;
  const receipt = { way: "emailed", recipient: "anna@example.com" };
  const { el } = await openApp({
    ...boxReads(box),
    refundBillPayment: (request: BillRefundRequest, id: string) => ({
      ...box.refundBillPayment(request, id),
      receipt,
    }),
  });
  await openRefund(el);
  await typeAddress(el, shown);
  await pressRefund(el);
  await expectRefundRows(el, [["Refunded in cash", "−€10.00"]], says);
});

async function refundFromPayments(el: TillApp) {
  await expect.poll(() => dialog(el) && inDialog(el, "[data-payment-refund]")).toBeTruthy();
  inDialog(el, "[data-payment-refund]")!.click();
  await expect.poll(() => inSheet(el, ".receipt-way")).not.toBeNull();
}
const counter = (el: TillApp) => el.shadowRoot!.querySelector("till-counter-screen")!;

async function openAtCounter(
  over: Record<string, unknown> = {},
  excess: string | null = "10.00",
  permissions?: string[],
) {
  const held = { id: "wo-4", zoneId: null, orderNumber: 5, label: "Ana", hasPayments: true };
  const waiting = [{ ...held, items: [], signals: [], outstanding: "-10.00" }];
  const { el } = await openApp(
    {
      ...listedReads(),
      // Reading the held orders again after the refund gets no answer.
      listWorkingOrders: vi.fn(async () => (sent.length ? new Promise(() => {}) : waiting)),
      retrieveWorkingOrder: answers({
        ...held,
        revision: 0,
        discounts: [],
        expectedEdit: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-4" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        lines: [],
      }),
      ...over,
    },
    permissions,
  );
  emit(shell(el), "screen-select", { screen: "counter" });
  await flush(el);
  emit(counter(el), "retrieve-order", { id: "wo-4" });
  await expect.poll(() => counter(el).store.id).toBe("wo-4");
  emit(counter(el), "counter-give-back", { excess });
  if (excess === null) await refundFromPayments(el);
  return el;
}

it("drops the amount paid before the Counter refund while waiting for the balance", async () => {
  const held = deferred<BillBalance>();
  const getBillBalance = answers(cashOverpaid());
  const el = await openAtCounter({
    getBillBalance,
    refundBillPayment: (request: BillRefundRequest, id: string) => {
      getBillBalance.mockReturnValue(held.promise);
      return refunded(request, id, { status: "open", received: "120.00", outstanding: "0.00" });
    },
  });
  const paid = () => text(counter(el).shadowRoot!.querySelector("[data-bill-received]"));
  await expect.poll(paid).toContain("€130.00");
  await pressRefund(el);
  await expect.poll(paid).toBe("");
  expect(sheet(el)).toBeNull();
  held.resolve(balanceOf({ received: "120.00", outstanding: "0.00" }));
  await expect.poll(paid).toContain("€120.00");
});

it("offers Try again when the balance after a part refund at the Counter cannot be read", async () => {
  const left = over([cashPaid], [cashOffer({ paymentId: cashPaid.id, maximum: "6.00" })], "6.00");
  const getBillBalance = answers(cashOverpaid());
  const el = await openAtCounter({
    getBillBalance,
    refundBillPayment: (request: BillRefundRequest, id: string) => {
      getBillBalance.mockRejectedValue(new TypeError("offline"));
      const { refund } = refunded(request, id);
      Object.assign(left, {
        received: "126.00",
        payments: [{ ...cashPaid, refunds: [refund] }, booking],
      });
      return { refund, balance: left };
    },
  });
  const totals = () => counter(el).shadowRoot!.querySelector(".bill-order-totals");
  await expect.poll(() => inSheet(el, "[name=amount]")).not.toBeNull();
  emit(inSheet(el, "[name=amount]")!, "wt-change", { value: "4.00" });
  await pressRefund(el);
  await expect.poll(() => text(totals())).toContain(t("bill_pay.balance_unavailable"));
  const again = deferred<BillBalance>();
  getBillBalance.mockReturnValue(again.promise);
  totals()!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(totals).toBeNull();
  again.resolve(left);
  await expect
    .poll(() => text(totals()?.querySelector("[data-bill-received]")))
    .toContain("€130.00");
  expect(text(totals()?.querySelector("[data-pay-refund-total]"))).toBe("Refunded −\u2060€4.00");
});

async function refundAtCounter(
  receipt: BillRefundResult["receipt"],
  over: Record<string, unknown> = {},
  excess?: string | null,
) {
  const el = await openAtCounter({ refundBillPayment: answering(receipt), ...over }, excess);
  if (over.getBillBalance) await chooseEmail(el, ana);
  await expect.poll(() => address(el)?.value).toBe(ana);
  await pressRefund(el);
  return el;
}

it.each([
  ["listed receipt's", () => ({})],
  ["first receipt's, whose email failed,", () => ({ ...firstReceipt, ...refusedEmail() })],
])("starts the Counter's new sale once the %s window closes", async (_, over) => {
  const el = await refundAtCounter({ way: "listed" }, over());
  await expect.poll(() => said(el)).not.toBe("");
  await flush(el);
  expect(outcome(el)).toBe(done);
  expect(counter(el).store.id).toBe("wo-4");
  inWindow(el, "[data-settlement-done]")!.click();
  await expect.poll(() => counter(el).store.id).not.toBe("wo-4");
  expect(documentWindow(el)).toBeNull();
  expect(toast(el)).toBe("");
});

const reader = cardPaymentOf({ applied: "120.00" });
const cardRefunds = (states: readonly BillRefundView["state"][], left?: object) => ({
  refundBillPayment: (request: BillRefundRequest, id: string) => {
    const { refund, balance } = refunded(request, id);
    const state = states[sent.length - 1]!;
    return { refund: { ...refund, method: "card", state }, balance: left ?? balance };
  },
});
const cardPaid = () => over([reader], [{ ...cardOffer, paymentId: reader.id }]);
const byCard = { getBillBalance: answers(cardPaid()) };
const pendingText = t("bill_refund.pending").replace("{amount}", "€10.00");
const unreadable = { getFiledTicket: vi.fn().mockRejectedValue(new TypeError("offline")) };
it.each([
  [{ way: "emailed", recipient: "anna@example.com" }, {}, `${done} ${anna}`],
  [{ way: "emailed", recipient: ana }, {}, done],
  [{ way: "printed" }, {}, done],
  [{ way: "printed" }, {}, done, null],
  [{ way: "listed" }, unreadable, `${done} Receipt could not print`],
  [undefined, { ...byCard, ...cardRefunds(["completed"]) }, doneCard],
  [undefined, { ...byCard, ...cardRefunds(["pending"]) }, pendingText],
] as const)("says over the new sale, answered %j (%#)", async (did, over, says, excess?: null) => {
  const el = await refundAtCounter(did, over, excess);
  await expect.poll(() => counter(el).store.id).not.toBe("wo-4");
  await expect.poll(() => toast(el)).toBe(says);
  expect(documentWindow(el) ?? dialog(el)).toBeNull();
});

const noReceipt = () => ({ ...cashOverpaid(), saleId: undefined });
const emailed = (api: TillApi) =>
  vi.mocked(api.requestEmailDelivery).mock.calls.map(([bill, recipient]) => [bill, recipient]);
const holdFromPay = (el: TillApp, billId = "wo-4") => {
  const { viewOptions: view } = el as unknown as { viewOptions: TillApp["viewOptions"] };
  view.documentDelivery().payEmail.set(billId, ana, view.placement.operatorSession());
};
const mixedOptions = async (_id: string, options?: { bookingRefund?: boolean }) =>
  options?.bookingRefund
    ? {
        ...due(),
        bookingCorrections: {
          booking: { fullInvoice: false, emailAvailable: true, emailedTo: ana },
        },
      }
    : due();
const firstReceipt = {
  getInvoiceDeliveryOptions: answers(due()),
  getBillBalance: answers(noReceipt()),
};

const refusedEmail = () => ({ requestEmailDelivery: vi.fn().mockRejectedValue({ code: "x" }) });
const failedEmail = { requestEmailDelivery: answers({ status: "failed" }) };
it.each([
  ["email", "queued"],
  ["print", "assigned"],
  ["email", "refused"],
  ["email", "failed"],
  ["print", "unassigned"],
] as const)(
  "a mixed bill delivers its first receipt by %s only at Close (%s)",
  async (way, result) => {
    const bill = billOf(extra);
    let balance = noReceipt();
    const { el, api } = await openApp({
      getPartyBills: vi.fn(async () => [{ ...bill }]),
      getBillBalance: vi.fn(async () => balance),
      getInvoiceDeliveryOptions: vi.fn(mixedOptions),
      getDeviceEquipment: answers({ roles: result === "assigned" ? bar() : unset }),
      ...listedReads(),
      getFiledTicket: answers(invoiceOf("110.00")),
      getReceiptPrintStatus: answers({ status: "not_queued" }),
      requestEmailDelivery: answers({ status: "queued" }),
      ...(result === "refused"
        ? refusedEmail()
        : result === "failed"
          ? { requestEmailDelivery: answers({ status: "failed" }) }
          : {}),
      refundBillPayment: (request: BillRefundRequest, id: string) => {
        const { refund } = staysOpen(request, id);
        bill.outstanding = "0.00";
        bill.overpaid = "0.00";
        balance = {
          ...balanceOf({
            received: "120.00",
            outstanding: "0.00",
            payments: [{ ...cashPaid, refunds: [refund] }, booking],
          }),
          saleId: undefined,
        };
        return { refund, balance };
      },
      closeZeroBill: vi.fn(async () => {
        bill.status = "settled";
        return invoiceOf("110.00");
      }),
    });
    holdFromPay(el);
    await openRefund(el);
    expect(inSheet(el, ".receipt-way, .receipt-unavailable")).toBeNull();
    await refundAndClose(el);
    const close = () =>
      tableOrder(el).shadowRoot!.querySelector<HTMLElement>(`[data-foot="close-${way}"]`);
    await expect.poll(close).not.toBeNull();
    expect(sent).toMatchObject([{ paymentId: cashPaid.id, request: { appliedAmount: "10.00" } }]);
    expect(receipts()).toEqual([undefined]);
    expect(api.closeZeroBill).not.toHaveBeenCalled();
    expect(emailed(api)).toEqual([]);
    expect(api.printReceipt).not.toHaveBeenCalled();
    pastEarlyPress();
    close()!.click();
    if (way === "email") {
      const email = () => tableOrder(el).shadowRoot!.querySelector("wt-invoice-email-dialog");
      await expect.poll(email).not.toBeNull();
      await email()!.send!(eva);
    }
    await expect.poll(() => api.closeZeroBill).toHaveBeenCalledOnce();
    if (result === "unassigned" || result === "refused" || result === "failed") {
      const reason =
        result === "unassigned"
          ? "No receipt printer is assigned to this device."
          : "Receipt not sent";
      await expect.poll(() => text(inWindow(el, "[data-undelivered]"))).toBe(reason);
      await expect
        .poll(() => text(inWindow(el, '[data-test="email-invoice"]')))
        .toBe("Send by email");
      expect(emailed(api)).toEqual(way === "email" ? [["wo-4", eva]] : []);
      expect(api.printReceipt).not.toHaveBeenCalled();
      return;
    }
    await expect
      .poll(() => [emailed(api), vi.mocked(api.printReceipt).mock.calls])
      .toEqual(way === "email" ? [[["wo-4", eva]], []] : [[], [["wo-4", OWED_PRINT]]]);
    expect(documentWindow(el)).toBeNull();
  },
);

it("leaves a mixed bill without a meal receipt while the €10 card refund is pending", async () => {
  const balance = { ...cardPaid(), saleId: undefined };
  const { el, api } = await openApp({
    getBillBalance: answers(balance),
    getInvoiceDeliveryOptions: answers({ ...due(), bookingCorrections: {} }),
    getDeviceEquipment: answers({ roles: unset }),
    closeZeroBill: vi.fn(),
    requestEmailDelivery: answers({ status: "queued" }),
    ...cardRefunds(["pending"], balance),
  });
  holdFromPay(el);
  await openRefund(el);
  expect(inSheet(el, ".receipt-way, .receipt-unavailable")).toBeNull();
  await refundAndClose(el);
  await expectRefundMade(el, "bill", pendingText);
  expect(sent).toMatchObject([{ paymentId: reader.id, request: { appliedAmount: "10.00" } }]);
  expect(receipts()).toEqual([undefined]);
  expect(api.closeZeroBill).not.toHaveBeenCalled();
  expect(emailed(api)).toEqual([]);
  expect(api.printReceipt).not.toHaveBeenCalled();
  expect(documentWindow(el)).toBeNull();
});

const pendingCard = cardRefunds(["pending"], noReceipt());

it.each([
  { way: "email", over: {}, asks: [["wo-4", eva]], prints: 0, opens: false },
  { way: "email", over: refusedEmail(), asks: [["wo-4", eva]], prints: 0, opens: true },
  { way: "email", over: failedEmail, asks: [["wo-4", eva]], prints: 0, opens: true },
  { way: "email", over: pendingCard, asks: [], prints: 0, opens: false },
  { way: "print", over: {}, asks: [], prints: 1, opens: true },
] as const)(
  "sends a refunded bill's first receipt by $way, and opens its window only while undelivered (%#)",
  async ({ way, over, asks, prints, opens }) => {
    const { el, api } = await openApp({
      ...listedReads(),
      getReceiptPrintStatus: answers({ status: "not_queued" }),
      getDeviceEquipment: answers({ roles: unset }),
      ...firstReceipt,
      refundBillPayment: answering({ way: "listed" }),
      ...over,
    });
    holdFromPay(el);
    await openRefund(el);
    await expect.poll(() => inSheet(el, ".receipt-way")).not.toBeNull();
    if (way === "email") await chooseEmail(el, eva);
    await refundAndClose(el);
    await flush(el, 6);
    expect(receipts()).toEqual([undefined]);
    expect(emailed(api)).toEqual(asks);
    expect(api.printReceipt).toHaveBeenCalledTimes(prints);
    await expect.poll(() => documentWindow(el) !== null).toBe(opens);
    if (!opens) return;
    const button = '[data-undelivered] + [data-test="email-invoice"]';
    await expect.poll(() => text(inWindow(el, button))).toBe("Send by email");
    expect(said(el)).toBe("No receipt printer is assigned to this device.");
    expect(outcome(el)).toBe(done);
    expect(inWindow(el, "[data-settlement-closing], [data-settlement-choice]")).toBeNull();
    expect(text(inWindow(el, "wt-dialog"))).not.toMatch(/within a day/);
  },
);

const ordinary = {
  ...cashOverpaid(),
  payments: [paymentOf({ applied: "130.00", tendered: "130.00" })],
};
const staysOpen = (request: BillRefundRequest, id: string) =>
  refunded(request, id, { status: "open", received: "120.00", outstanding: "0.00" });
const customer = { taxId: "B12345678", legalName: "Ana SL" };
const boxEmails = { refundBillPayment: answering({ way: "emailed", recipient: ana }) };
const fullInvoice = answers([{ ...overpaidBill(), invoiceType: "F1", recipient: customer }]);
it.each([
  [
    "will issue its first receipt at Close",
    { getBillBalance: answers({ ...ordinary, saleId: undefined }), refundBillPayment: staysOpen },
  ],
  [
    "will correct its receipt at Close",
    {
      getBillBalance: answers(ordinary),
      getInvoiceDeliveryOptions: answers(known),
      refundBillPayment: staysOpen,
    },
  ],
  ["holds a full invoice", { getPartyBills: fullInvoice }],
  ["holds a full invoice the box emails", { getPartyBills: fullInvoice, ...boxEmails }],
  ["has no dish left", { getBillBalance: answers({ ...noReceipt(), total: "0.00" }) }],
])("asks nothing about the receipt of a bill that %s", async (_, over) => {
  const { el, api } = await openApp({ ...listedReads(), ...firstReceipt, ...over });
  await openRefund(el);
  await flush(el, 6);
  expect(inSheet(el, ".receipt-way, .receipt-unavailable")).toBeNull();
  const before = await api.getBillBalance("wo-4");
  vi.mocked(api.getBillBalance).mockImplementation(async () => ({
    ...before,
    payments: before.payments.map((payment) => ({
      ...payment,
      refunds: sent
        .filter(({ paymentId }) => paymentId === payment.id)
        .map(({ request }) => refunded(request, payment.id).refund),
    })),
  }));
  await refundAndClose(el);
  expect(receipts()).toEqual([undefined]);
  expect(emailed(api)).toEqual([]);
  await expectRefundRows(el, [["Refunded in cash", "−€10.00"]]);
});

it.each([
  ["completed", ""],
  ["pending", pendingText],
] as const)("on a Counter order still open, says of a %s refund: %j", async (state, says) => {
  const over = { ...byCard, ...cardRefunds([state], { ...cardPaid(), status: "placed" }) };
  const el = await refundAtCounter(undefined, over);
  await expect.poll(() => sheet(el)).toBeNull();
  await flush(el, 6);
  expect(counter(el).store.id).toBe("wo-4");
  expect(counter(el).refundOutcome ?? "").toBe(says);
});

it.each(["cash", "card"] as const)(
  "keeps the Counter order open without offering the booking address for a €10 guest %s refund",
  async (method) => {
    const card = method === "card";
    let balance = { ...(card ? cardPaid() : cashOverpaid()), saleId: undefined };
    const getInvoiceDeliveryOptions = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockImplementation(mixedOptions);
    const requestEmailDelivery = vi.fn();
    const printReceipt = vi.fn();
    const el = await openAtCounter({
      getBillBalance: vi.fn(async () => balance),
      getInvoiceDeliveryOptions,
      getDeviceEquipment: answers({ roles: unset }),
      requestEmailDelivery,
      printReceipt,
      refundBillPayment: (request: BillRefundRequest, id: string) => {
        const { refund } = staysOpen(request, id);
        const completed = { ...refund, method };
        balance = {
          ...balanceOf({
            received: "120.00",
            outstanding: "0.00",
            payments: [{ ...(card ? reader : cashPaid), refunds: [completed] }, booking],
          }),
          saleId: undefined,
        };
        return { refund: completed, balance };
      },
    });
    await expect.poll(() => getInvoiceDeliveryOptions).toHaveBeenCalledTimes(2);
    await flush(el);
    expect(inSheet(el, ".receipt-way, .receipt-unavailable")).toBeNull();
    await refundAndClose(el);
    await expect
      .poll(() => text(counter(el).shadowRoot!.querySelector("[data-pay-refund-total]")))
      .toBe("Refunded −\u2060€10.00");
    expect(text(counter(el).shadowRoot!.querySelector("[data-bill-received]"))).toBe(
      "Paid €130.00",
    );
    expect(sent).toMatchObject([
      { paymentId: card ? reader.id : cashPaid.id, request: { appliedAmount: "10.00" } },
    ]);
    expect(receipts()).toEqual([undefined]);
    expect(counter(el).store.id).toBe("wo-4");
    expect(requestEmailDelivery).not.toHaveBeenCalled();
    expect(printReceipt).not.toHaveBeenCalled();
  },
);

it("holds the Counter's new sale only so long for an email that gets no answer", async () => {
  onTestFinished(() => void vi.useRealTimers());
  const requestEmailDelivery = vi.fn(() => new Promise(() => {}));
  const el = await refundAtCounter(undefined, {
    ...firstReceipt,
    requestEmailDelivery,
    refundBillPayment: (request: BillRefundRequest, paymentId: string) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      return refunded(request, paymentId);
    },
  });
  await expect.poll(() => requestEmailDelivery).toHaveBeenCalledOnce();
  expect(documentWindow(el)).toBeNull();
  await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
  vi.useRealTimers();
  await expect.poll(() => documentWindow(el)).not.toBeNull();
  expect(requestEmailDelivery).toHaveBeenCalledOnce();
});

it("says and opens nothing for the next person once the email of a refund's receipt fails", async () => {
  const email = deferred<object>();
  const requestEmailDelivery = vi.fn(() => email.promise);
  const el = await refundAtCounter(undefined, { ...firstReceipt, requestEmailDelivery });
  await expect.poll(() => requestEmailDelivery).toHaveBeenCalledOnce();
  await changePerson(el);
  emit(shell(el), "screen-select", { screen: "counter" });
  await flush(el);
  const { id } = counter(el).store;
  email.reject({ code: "x" });
  await flush(el, 6);
  expect(toast(el)).toBe("");
  expect(documentWindow(el)).toBeNull();
  expect(counter(el).store.id).toBe(id);
});

it.each([
  ["the same person", done],
  ["the next person", ""],
  ["the receipt's window alone", ""],
])("once a refund's payments window has closed, tells %s: %j", async (who, says) => {
  const bills = deferred<object[]>();
  const opens = who.includes("window");
  const { el } = await openApp({
    ...listedReads(),
    getPartyBills: vi.fn(async () => (sent.length ? bills.promise : [overpaidBill()])),
    refundBillPayment: answering({ way: opens ? "listed" : "printed" }),
  });
  emit(tableOrder(el), "table-give-back", { excess: null });
  await refundFromPayments(el);
  await refundAndClose(el);
  expect(dialog(el)).not.toBeNull();
  if (who === "the next person") await changePerson(el);
  if (opens) emit(dialog(el)!, "bill-pay-close");
  await expect.poll(() => dialog(el) === null).toBe(who !== "the same person");
  bills.resolve([opens ? overpaidBill() : overpaidBill("wo-5", 2)]);
  await expect.poll(() => dialog(el)).toBeNull();
  await flush(el, 6);
  if (opens) await expect.poll(() => outcome(el)).toBe(done);
  expect(toast(el)).toBe(says);
});

const receiptDue = { fullInvoice: false };
const full = { fullInvoice: true };

async function finishTable(
  correction: CorrectionDue | undefined,
  more: Record<string, unknown> = {},
) {
  const { el, api } = await openApp({
    ...listedReads(correction?.fullInvoice ? "R4" : undefined),
    getDeviceEquipment: answers({ roles: unset }),
    getInvoiceDeliveryOptions: answers(due(correction)),
    readCurrentOrders: async () => sentCurrent([]),
    getBillBalance: answers({ ...cardPaid(), total: "0.00", received: "10.00" }),
    finishTable: vi
      .fn()
      .mockRejectedValueOnce({ code: "party.unserved_dishes", partyId: "v1", dishes: [] })
      .mockResolvedValue({ state: "open", changedBillIds: ["wo-4"] }),
    ...more,
  });
  emit(tableOrder(el), "finish-table");
  const choice = () => el.shadowRoot!.querySelector("till-finish-table-dialog");
  await expect.poll(choice).not.toBeNull();
  emit(choice()!, "finish-table-choice", { cancellations: [] });
  await expect.poll(() => sheet(el)).not.toBeNull();
  expect(tableOrder(el).orderId).toBe("wo-4");
  return { el, api };
}

const notRefunded = "The card refund of €10.00 did not go through, so nothing was refunded.";
const sheetError = (el: TillApp) =>
  inSheet<HTMLElementTagNameMap["wt-form-actions"]>(el, "wt-form-actions")?.error;

it("keeps the address on a declined card and sends it with the new refund", async () => {
  const refunds = cardRefunds(["failed", "completed"], cardPaid());
  const { el, api } = await finishTable(receiptDue, refunds);
  await chooseEmail(el, eva);
  await pressRefund(el);
  await expect.poll(() => sheetError(el)).toBe(notRefunded);
  expect(emailed(api)).toEqual([]);
  expect(address(el)!.value).toBe(eva);
  await refundAndClose(el);
  expect(receipts()).toEqual([toEva, toEva]);
  expect(numbers()).toBe(2);
  expect(emailed(api)).toEqual([]);
  expect(documentWindow(el)).toBeNull();
  expect(api.printReceipt).not.toHaveBeenCalled();
});

it("asks about a full invoice's correction in its own words after Finish", async () => {
  const { el, api } = await finishTable(full);
  await expect.poll(() => text(inSheet(el, ".receipt-heading"))).toBe("Invoice correction");
  const button = segmentedButton(sheet(el)!.shadowRoot!, "wt-segmented-control", "email")!;
  expect(text(button)).toBe("Email invoice");
  await chooseEmail(el, eva);
  await pressRefund(el);
  expect(receipts()).toEqual([toEva]);
  expect(emailed(api)).toEqual([]);
});

it("asks nothing when no correction is due, and a failed refund stays open", async () => {
  const refunds = cardRefunds(["failed", "completed"], { ...cardPaid(), status: "settled" });
  const { el, api } = await finishTable(undefined, refunds);
  await expect.poll(() => sheet(el)).not.toBeNull();
  await flush(el, 6);
  expect(inSheet(el, ".receipt-way, .receipt-unavailable")).toBeNull();
  await pressRefund(el);
  await expect.poll(() => sheetError(el)).toBe(notRefunded);
  expect(toast(el)).toBe("");
  await refundAndClose(el);
  expect(receipts()).toEqual([undefined, undefined]);
  await flush(el, 6);
  expect(emailed(api)).toEqual([]);
  expect(documentWindow(el)).toBeNull();
});

it("keeps each bill’s email choice with its own refund", async () => {
  const { el, api } = await openApp({
    getPartyBills: answers([overpaidBill(), overpaidBill("wo-5", 2)]),
    getBillBalance: vi.fn(async (id: string) => ({ ...cashOverpaid(), workingOrderId: id })),
  });
  await openRefund(el);
  await typeAddress(el, eva);
  await refundAndClose(el);
  emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-5" });
  await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
  await openRefund(el);
  await expect.poll(() => address(el)?.value).toBe(ana);
  await refundAndClose(el);
  expect(
    vi.mocked(api.refundBillPayment).mock.calls.map(([id, , request]) => [id, request.receipt]),
  ).toEqual([
    ["wo-4", toEva],
    ["wo-5", { medium: "email", recipient: ana }],
  ]);
});

const hardware = (el: TillApp) =>
  inSheet<HTMLElementTagNameMap["till-device-sheet"]>(el, "till-device-sheet");
async function openAtTable() {
  const { el } = await openApp(picking());
  await openRefund(el);
  return el;
}
const surfaces: [string, () => Promise<TillApp>][] = [
  ["a table", openAtTable],
  ["the Counter", () => openAtCounter(picking())],
  ["View payments", () => openAtCounter(picking(), null)],
  ["Finish table", async () => (await finishTable(undefined, picking())).el],
];
const setDeviceEquipment = vi.fn();
function picking() {
  setDeviceEquipment.mockReset().mockResolvedValue({ roles: bar() });
  return { getDeviceEquipment: answers({ roles: unset }), setDeviceEquipment };
}
it.each(surfaces)("picks a receipt printer in the refund opened from %s", async (_, open) => {
  onTestFinished(resetPage);
  await pageAt(1280, 800);
  const el = await open();
  await expect.poll(() => hardware(el)?.noPrinter).toBe(true);
  expect(sheet(el)!.panelInset).toBeGreaterThan(0);
  expect(hardware(el)!.panelInset).toBe(0);
  const pick = { role: "receipt", id: BAR_PRINTER.id, takeOver: false, via: "list" };
  setDeviceEquipment.mockRejectedValueOnce({ code: "device.equipment_held", status: 409 });
  emit(hardware(el)!, "device-sheet-pick", pick);
  await expect.poll(() => hardware(el)?.errors.receipt).toBeTruthy();
  emit(hardware(el)!, "device-sheet-pick", pick);
  await expect.poll(() => hardware(el)?.noPrinter).toBe(false);
  expect(setDeviceEquipment).toHaveBeenCalledTimes(2);
  const saved = { role: "receipt", selection: { id: BAR_PRINTER.id } };
  expect(setDeviceEquipment.mock.lastCall![0]).toMatchObject(saved);
  expect(hardware(el)!.errors).toEqual({});
});

it("forgets a refused printer pick once its refund window closes", async () => {
  const el = await openAtTable();
  setDeviceEquipment.mockRejectedValue({ code: "device.equipment_held", status: 409 });
  emit(hardware(el)!, "device-sheet-pick", { role: "receipt", id: "p1", via: "list" });
  await expect.poll(() => hardware(el)?.errors.receipt).toBeTruthy();
  inSheet(el, "[data-refund-close]")!.click();
  await expect.poll(() => sheet(el)).toBeNull();
  await openRefund(el);
  expect(hardware(el)!.errors).toEqual({});
});

const pickPrinter = async (el: TillApp) => {
  await expect.poll(() => hardware(el)?.noPrinter).toBe(true);
  emit(hardware(el)!, "device-sheet-pick", { role: "receipt", id: BAR_PRINTER.id, via: "list" });
  await expect.poll(() => hardware(el)?.noPrinter).toBe(false);
};

it("keeps the address typed after Finish when staff then pick a printer", async () => {
  const { el, api } = await finishTable({ ...receiptDue, emailedTo: ana }, picking());
  await chooseEmail(el, eva);
  await pickPrinter(el);
  await flush(el);
  expect(segmentedButton(sheet(el)!.shadowRoot!, "wt-segmented-control", "print")).not.toBeNull();
  expect(address(el)?.value).toBe(eva);
  await refundAndClose(el);
  expect(receipts()).toEqual([toEva]);
  expect(emailed(api)).toEqual([]);
  expect(api.reprintTransaction).not.toHaveBeenCalled();
});

it.each([receiptDue, full])(
  "leaves printing to the box on settlement after picking a printer: %o",
  async (way) => {
    const { el, api } = await finishTable(way, {
      ...picking(),
      refundBillPayment: answering({ way: "printed" }),
    });
    await pickPrinter(el);
    await refundAndClose(el);
    expect(sent).toHaveLength(1);
    expect(api.reprintTransaction).not.toHaveBeenCalled();
    expect(documentWindow(el)).toBeNull();
  },
);

const given = (over = {}) => ({ getDeviceEquipment: answers({ roles: bar(over) }) });
const printOn = (el: TillApp) => inWindow(el, "[data-undelivered] ~ [data-print-undelivered]");
const onBar = ["sale-corrected", undefined, BAR_PRINTER.id];
it.each([
  ["the box refuses the print", receiptDue, "", "Receipt could not print"],
  ["the email fails", receiptDue, eva, "Receipt could not print"],
  ["the box refuses a full invoice's", full, "", "Printing failed."],
])("after Finish and a picked printer, when %s, the window says so", async (_, way, to, why) => {
  const { el, api } = await finishTable(
    { ...way, emailedTo: ana },
    { ...picking(), refundBillPayment: answering({ way: "listed", saleId: "sale-corrected" }) },
  );
  await pickPrinter(el);
  if (to) await typeAddress(el, to);
  else chooseWay(el, "print");
  await refundAndClose(el);
  await expect.poll(() => said(el)).toBe(why);
  const email = () => inWindow(el, '[data-print-undelivered] + [data-test="email-invoice"]');
  const reprint = vi.mocked(api.reprintTransaction).mockImplementation(async () => {
    await expect.poll(email).toHaveProperty("disabled", true);
  });
  expect([reprint.mock.calls.length, text(email())]).toEqual([0, "Send by email"]);
  printOn(el)!.click();
  await expect.poll(() => said(el)).toBe("");
  expect([reprint.mock.lastCall, printOn(el), email()]).toEqual([onBar, null, null]);
});

it("prints from its window a bill's first document the box could not deliver", async () => {
  const printReceipt = answers(undefined).mockResolvedValueOnce(0).mockRejectedValueOnce({});
  const first = { ...listedReads(), ...firstReceipt, ...given(), printReceipt };
  const { el } = await openApp({ ...first, refundBillPayment: answering({ way: "listed" }) });
  await openRefund(el);
  await refundAndClose(el);
  await expect.poll(() => text(printOn(el))).toBe("Print on Barra");
  printOn(el)!.click();
  await expect.poll(() => said(el)).toBe("Printing failed.");
  printOn(el)!.click();
  await expect.poll(() => said(el)).toBe("");
  expect(printReceipt.mock.calls).toEqual([["wo-4", OWED_PRINT], ["wo-4"], ["wo-4"]]);
});

it.each([
  [
    "once, in its window, when the box lists the document",
    { way: "listed" },
    "Receipt could not print",
    null,
  ],
  ["in the red box when no window opens", undefined, "", "4 · Bill 1: Receipt could not print."],
] as const)("says that a refund's receipt did not print %s", async (_, way, inIt, box) => {
  const printReceipt = vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 });
  const first = { ...listedReads(), ...firstReceipt, ...given(), printReceipt };
  const getInvoiceDeliveries = answers(null);
  const { el } = await openApp({
    ...first,
    getInvoiceDeliveries,
    refundBillPayment: answering(way),
  });
  await openRefund(el);
  await refundAndClose(el);
  await expect.poll(() => said(el)).toBe(inIt);
  await flush(el, 8);
  expect([printReceipt.mock.calls.length, text(appRefusal(el)) || null]).toEqual([1, box]);
});

it.each([undefined, "R4" as const])("prints a refund's listed correction (%s)", async (type) => {
  const refundBillPayment = answering({ way: "listed", saleId: "sale-corrected" });
  const { el, api } = await openApp({ ...listedReads(type), ...given(), refundBillPayment });
  await openRefund(el);
  await refundAndClose(el);
  await expect.poll(() => text(printOn(el))).toBe("Print on Barra");
  printOn(el)!.click();
  await expect.poll(() => said(el)).toBe("");
  expect(vi.mocked(api.reprintTransaction).mock.calls).toEqual([onBar]);
});

it.each([
  ["with its printer switched off", given({ available: false })],
  ["that may not print", { ...given(), getTill: mayNotPrint }],
])("prints nothing after Finish on a till %s", async (_, over) => {
  const { el, api } = await finishTable({ ...receiptDue, emailedTo: ana }, over);
  await expect.poll(() => inSheet(el, ".receipt-way")).not.toBeNull();
  await refundAndClose(el);
  await flush(el, 6);
  expect([vi.mocked(api.reprintTransaction).mock.calls, printOn(el)]).toEqual([[], null]);
});
