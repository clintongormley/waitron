import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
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
import { cleanupWidgets, mountWidget, segmentedButton } from "../widgets/test-helpers.js";
import {
  balanceOf,
  billOf,
  cardPaymentOf,
  discardUnsavedLeave,
  emit,
  flush,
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
} from "../../test/bill-pay-app.js";
import { deferred } from "../../test/clock-app.js";
import { BAR_PRINTER, roleOf } from "../../test/pay-equipment-fixtures.js";

usePressClock();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const answers = (value: unknown) => vi.fn().mockResolvedValue(value);
const cashPaid = paymentOf({ applied: "130.00", tendered: "130.00" });
const keyed = cardPaymentOf({ entry: "manual", applied: "130.00" });
const offer = { method: "cash", maximum: "10.00", available: true, reason: null } as const;
const cashOffer = (over: object) => ({ ...offer, ...over });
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
  expect(receipts()).toEqual(Array(2).fill(toEva));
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
  return notice?.open ? notice.message : "";
};

/** The box's reads of a bill whose first receipt printed and whose correction went no way. */
function listedReads(invoiceType?: "R4") {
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
  expect(text(el.shadowRoot!.querySelector("[data-nfc-notice]"))).toBe("");
});

const anna = "The correction is being emailed to anna@example.com.";
const done = "Refunded: €10.00. Hand it over in cash.";
const doneCard = "Refunded: €10.00 to the card.";
it.each([
  { shown: ana, says: `${done} ${anna}` },
  { shown: "anna@example.com", says: done },
])("at a table, emailed to anna@ with $shown on screen, says: $says", async ({ shown, says }) => {
  const { el } = await openApp({
    getInvoiceDeliveryOptions: answers(known),
    refundBillPayment: answering({ way: "emailed", recipient: "anna@example.com" }),
  });
  await openRefund(el);
  await typeAddress(el, shown);
  await pressRefund(el);
  const notice = () => tableOrder(el).shadowRoot!.querySelector("[data-refund-outcome]");
  await expect.poll(() => text(notice())).toBe(says);
});

const counter = (el: TillApp) => el.shadowRoot!.querySelector("till-counter-screen")!;

async function refundAtCounter(
  receipt: BillRefundResult["receipt"],
  over: Record<string, unknown> = {},
) {
  const held = { id: "wo-4", zoneId: null, orderNumber: 5, label: "Ana", hasPayments: true };
  const { el } = await openApp({
    ...listedReads(),
    // Reading the held orders again after the refund gets no answer.
    listWorkingOrders: vi.fn(async () =>
      sent.length
        ? new Promise(() => {})
        : [{ ...held, items: [], signals: [], outstanding: "-10.00" }],
    ),
    retrieveWorkingOrder: answers({
      ...held,
      revision: 0,
      discounts: [],
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: "wo-4" }, note: null, revision: 0, ownerRevision: 0 },
      lines: [],
    }),
    refundBillPayment: answering(receipt),
    ...over,
  });
  emit(shell(el), "screen-select", { screen: "counter" });
  await flush(el);
  emit(counter(el), "retrieve-order", { id: "wo-4" });
  await expect.poll(() => counter(el).store.id).toBe("wo-4");
  emit(counter(el), "counter-give-back", { excess: "10.00" });
  await expect.poll(() => inSheet(el, ".receipt-way")).not.toBeNull();
  if (over.getBillBalance) {
    chooseWay(el, "email");
    await typeAddress(el, ana);
  }
  await expect.poll(() => address(el)?.value).toBe(ana);
  await pressRefund(el);
  return el;
}

it("starts the Counter's new sale once the listed receipt's window closes", async () => {
  const el = await refundAtCounter({ way: "listed" });
  await expect.poll(() => said(el)).not.toBe("");
  await flush(el);
  expect(outcome(el)).toBe(done);
  expect(counter(el).store.id).toBe("wo-4");
  inWindow(el, "[data-settlement-done]")!.click();
  await expect.poll(() => counter(el).store.id).not.toBe("wo-4");
  expect(documentWindow(el)).toBeNull();
  expect(toast(el)).toBe("");
});

const reader = cardPaymentOf({ applied: "130.00" });
const cardRefund = (state: BillRefundView["state"]) => (request: BillRefundRequest, id: string) => {
  const { refund, balance } = refunded(request, id);
  return { refund: { ...refund, method: "card", state }, balance };
};
const cardPaid = () => over([reader], [{ ...cardOffer, paymentId: reader.id }]);
const byCard = (state: BillRefundView["state"]) => ({
  getBillBalance: answers(cardPaid()),
  refundBillPayment: cardRefund(state),
});
const unreadable = { getFiledTicket: vi.fn().mockRejectedValue(new TypeError("offline")) };
it.each([
  [{ way: "emailed", recipient: "anna@example.com" }, {}, `${done} ${anna}`],
  [{ way: "emailed", recipient: ana }, {}, done],
  [{ way: "printed" }, {}, done],
  [{ way: "listed" }, unreadable, `${done} Receipt could not print`],
  [undefined, byCard("completed"), doneCard],
  [undefined, byCard("pending"), t("bill_refund.pending").replace("{amount}", "€10.00")],
] as const)(
  "answered %j, says what it did over the Counter's new sale (%#)",
  async (did, over, says) => {
    const el = await refundAtCounter(did, over);
    await expect.poll(() => counter(el).store.id).not.toBe("wo-4");
    await expect.poll(() => toast(el)).toBe(says);
    expect(documentWindow(el)).toBeNull();
  },
);

const noReceipt = () => ({ ...cashOverpaid(), saleId: undefined });
const emailed = (api: TillApi) =>
  vi.mocked(api.requestEmailDelivery).mock.calls.map(([bill, recipient]) => [bill, recipient]);
const holdFromPay = (el: TillApp, billId = "wo-4") => {
  const { viewOptions } = el as unknown as { viewOptions: TillApp["viewOptions"] };
  const session = viewOptions.placement.operatorSession();
  viewOptions.documentDelivery().payEmail.set(billId, ana, session);
};
const refusedEmail = vi.fn().mockRejectedValue({ code: "invoice_delivery.unavailable" });
const failedEmail = answers({ status: "failed" });

/** Refunds a bill that has no receipt yet, whose first receipt the box then lists. */
async function refundFirst(way: "print" | "email", over: Record<string, unknown> = {}) {
  const { el, api } = await openApp({
    ...listedReads(),
    getReceiptPrintStatus: answers({ status: "not_queued" }),
    getDeviceEquipment: answers({ roles: unset }),
    getInvoiceDeliveryOptions: answers(due()),
    getBillBalance: answers(noReceipt()),
    refundBillPayment: answering({ way: "listed" }),
    ...over,
  });
  holdFromPay(el);
  await openRefund(el);
  await expect.poll(() => inSheet(el, ".receipt-way")).not.toBeNull();
  if (way === "email") {
    chooseWay(el, "email");
    await typeAddress(el, eva);
  }
  await pressRefund(el);
  await expect.poll(() => sheet(el)).toBeNull();
  await flush(el, 6);
  expect(receipts()).toEqual([undefined]);
  return { el, api };
}

it.each([
  { way: "email", sending: {}, asks: [["wo-4", eva]], prints: 0, opens: false },
  { way: "email", sending: refusedEmail, asks: [["wo-4", eva]], prints: 0, opens: true },
  { way: "email", sending: failedEmail, asks: [["wo-4", eva]], prints: 0, opens: true },
  { way: "print", sending: {}, asks: [], prints: 1, opens: true },
] as const)(
  "sends a first receipt itself by $way, and opens its window only while undelivered (%#)",
  async ({ way, sending, asks, prints, opens }) => {
    const { el, api } = await refundFirst(
      way,
      typeof sending === "function" ? { requestEmailDelivery: sending } : {},
    );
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

it("sends nothing for a first receipt while its card refund is pending", async () => {
  const { el, api } = await refundFirst("email", {
    refundBillPayment: (request: BillRefundRequest, paymentId: string) => {
      const { refund } = refunded(request, paymentId);
      return { refund: { ...refund, state: "pending" }, balance: noReceipt() };
    },
  });
  expect(emailed(api)).toEqual([]);
  expect(api.printReceipt).not.toHaveBeenCalled();
  expect(documentWindow(el)).toBeNull();
});

const customer = { taxId: "B12345678", legalName: "Ana SL" };
const fullInvoice = answers([{ ...overpaidBill(), invoiceType: "F1", recipient: customer }]);
it.each([
  ["holds a full invoice", { getPartyBills: fullInvoice }],
  [
    "holds a full invoice the box emails",
    {
      getPartyBills: fullInvoice,
      refundBillPayment: answering({ way: "emailed", recipient: ana }),
    },
  ],
  ["has no dish left", { getBillBalance: answers({ ...noReceipt(), total: "0.00" }) }],
])("asks nothing about the receipt of a bill that %s", async (_, over) => {
  const requestEmailDelivery = answers({});
  const { el } = await openApp({
    getInvoiceDeliveryOptions: answers(due()),
    getBillBalance: answers(noReceipt()),
    requestEmailDelivery,
    ...over,
  });
  await openRefund(el);
  await flush(el, 6);
  expect(inSheet(el, ".receipt-way, .receipt-unavailable")).toBeNull();
  await pressRefund(el);
  await expect.poll(() => sheet(el)).toBeNull();
  expect(receipts()).toEqual([undefined]);
  expect(requestEmailDelivery).not.toHaveBeenCalled();
  const notice = () => tableOrder(el).shadowRoot!.querySelector("[data-refund-outcome]");
  await expect.poll(() => text(notice())).toBe(done);
});

it("holds the Counter's new sale while a first receipt whose email failed is on screen", async () => {
  const el = await refundAtCounter(
    { way: "listed" },
    {
      getInvoiceDeliveryOptions: answers(due()),
      getBillBalance: answers(noReceipt()),
      requestEmailDelivery: refusedEmail,
    },
  );
  await expect.poll(() => documentWindow(el)).not.toBeNull();
  expect(counter(el).store.id).toBe("wo-4");
  inWindow(el, "[data-settlement-done]")!.click();
  await expect.poll(() => counter(el).store.id).not.toBe("wo-4");
});

it("holds the Counter's new sale only so long for an email that gets no answer", async () => {
  onTestFinished(() => void vi.useRealTimers());
  const requestEmailDelivery = vi.fn(() => new Promise(() => {}));
  const el = await refundAtCounter(undefined, {
    getInvoiceDeliveryOptions: answers(due()),
    getBillBalance: answers(noReceipt()),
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

/** Finish table's answer: each bill it corrected, and whether it could only list the correction. */
async function finishTable(
  listed: Record<string, { fullInvoice: boolean } | undefined>,
  more: Record<string, unknown> = {},
  paid = cardPaid(),
) {
  const reads = listedReads(listed["wo-4"]?.fullInvoice ? "R4" : undefined);
  const refunds = Object.entries(listed).map(([billId, receiptListed]) => ({
    billId,
    overpaid: "10.00",
    receiptListed,
  }));
  const { el, api } = await openApp({
    ...reads,
    getDeviceEquipment: answers({ roles: unset }),
    getInvoiceDeliveryOptions: answers(due()),
    getBillBalance: vi.fn(async (workingOrderId: string) => ({
      ...paid,
      status: "settled",
      workingOrderId,
    })),
    finishTable: vi
      .fn()
      .mockRejectedValueOnce({ code: "party.unserved_dishes", partyId: "v1", dishes: [] })
      .mockResolvedValue({ state: "closed", refunds }),
    ...more,
  });
  emit(tableOrder(el), "finish-table");
  const choice = () => el.shadowRoot!.querySelector("till-finish-table-dialog");
  await expect.poll(choice).not.toBeNull();
  emit(choice()!, "finish-table-choice", { cancellations: [] });
  return { el, api };
}

const notRefunded = "The card refund of €10.00 did not go through, so nothing was refunded.";
const sheetError = (el: TillApp) =>
  inSheet<HTMLElementTagNameMap["wt-form-actions"]>(el, "wt-form-actions")?.error;

it("emails a receipt Finish only listed once its refund is made, not after a failed one", async () => {
  const states = ["failed", "pending"] as const;
  const { el, api } = await finishTable(
    { "wo-4": { fullInvoice: false } },
    {
      refundBillPayment: (request: BillRefundRequest, id: string) => ({
        ...cardRefund(states[sent.length - 1]!)(request, id),
        balance: over([reader], [{ ...cardOffer, paymentId: reader.id, maximum: "4.00" }], "4.00"),
      }),
    },
  );
  await expect.poll(() => inSheet(el, ".receipt-way")).not.toBeNull();
  chooseWay(el, "email");
  await typeAddress(el, eva);
  await pressRefund(el);
  await expect.poll(() => sheetError(el)).toBe(notRefunded);
  expect(emailed(api)).toEqual([]);
  expect(address(el)!.value).toBe(eva);
  expect(text(inSheet(el, "[data-refund-continue]"))).toContain("€4.00");
  await pressRefund(el);
  await expect.poll(() => sheet(el)).toBeNull();
  await flush(el, 6);
  expect(emailed(api)).toEqual([["wo-4", eva]]);
  expect(receipts()).toEqual([undefined, undefined]);
  expect(new Set(sent.map(({ request }) => request.submissionId)).size).toBe(2);
  expect(documentWindow(el)).toBeNull();
  expect(api.printReceipt).not.toHaveBeenCalled();
});

it("asks about a full invoice's correction in its own words after Finish", async () => {
  const { el, api } = await finishTable({ "wo-4": { fullInvoice: true } });
  await expect.poll(() => inSheet(el, ".receipt-heading")).not.toBeNull();
  expect(text(inSheet(el, ".receipt-heading"))).toBe("Invoice correction");
  const button = segmentedButton(sheet(el)!.shadowRoot!, "wt-segmented-control", "email")!;
  expect(text(button)).toBe("Email invoice");
  button.click();
  await typeAddress(el, eva);
  await pressRefund(el);
  await expect.poll(() => emailed(api)).toEqual([["wo-4", eva]]);
});

it("asks nothing after Finish delivered the receipt itself, and a failed refund stays open", async () => {
  const { el, api } = await finishTable(
    { "wo-4": undefined },
    {
      refundBillPayment: (request: BillRefundRequest, id: string) => ({
        ...cardRefund(sent.length === 1 ? "failed" : "completed")(request, id),
        balance: { ...cardPaid(), status: "settled" },
      }),
    },
  );
  await expect.poll(() => sheet(el)).not.toBeNull();
  await flush(el, 6);
  expect(inSheet(el, ".receipt-way, .receipt-unavailable")).toBeNull();
  await pressRefund(el);
  await expect.poll(() => sheetError(el)).toBe(notRefunded);
  expect(toast(el)).toBe("");
  await pressRefund(el);
  await expect.poll(() => sheet(el)).toBeNull();
  await expect.poll(() => toast(el)).toBe(doneCard);
  await flush(el, 6);
  expect(emailed(api)).toEqual([]);
  expect(documentWindow(el)).toBeNull();
});

const listed = { fullInvoice: false };

it("says a cash refund after Finish on Tables at once, then only in the receipt's window", async () => {
  const email = deferred<object>();
  const requestEmailDelivery = vi.fn(() => email.promise);
  const { el } = await finishTable({ "wo-4": listed }, { requestEmailDelivery }, cashOverpaid());
  await expect.poll(() => inSheet(el, ".receipt-way")).not.toBeNull();
  chooseWay(el, "email");
  await typeAddress(el, eva);
  await pressRefund(el);
  await expect.poll(() => toast(el)).toBe(done);
  email.reject({ code: "invoice_delivery.unavailable" });
  await expect.poll(() => outcome(el)).toBe(done);
  expect(toast(el)).toBe("");
});

it("says each refund after Finish once, on the list of bills left and then on Tables", async () => {
  const bills = { "wo-4": undefined, "wo-5": undefined, "wo-6": undefined };
  const { el } = await finishTable(bills, {}, cashOverpaid());
  const list = () => el.shadowRoot!.querySelector(".finish-refund-list");
  const line = () => text(list()!.querySelector("[data-refund-outcome]:first-child"));
  const next = async (press: string) => {
    await expect.poll(list).not.toBeNull();
    list()!.querySelector<HTMLElement>("[data-finish-refund]")!.click();
    await expect.poll(() => inSheet(el, "[data-refund-continue]")).not.toBeNull();
    await flush(el);
    await pressRefund(el, press);
    await expect.poll(() => sheet(el)).toBeNull();
  };
  await next("[data-refund-continue]");
  await expect.poll(line).toBe(done);
  expect(toast(el)).toBe("");
  await next("[data-refund-close]");
  await expect.poll(line).toBe("");
  await next("[data-refund-continue]");
  await expect.poll(() => toast(el)).toBe(done);
  expect(list()).toBeNull();
});

it("sends each bill Finish corrected its own way", async () => {
  const { el, api } = await finishTable(
    { "wo-4": listed, "wo-5": listed, "wo-6": listed },
    { requestEmailDelivery: vi.fn().mockRejectedValueOnce({ code: "x" }).mockResolvedValue({}) },
  );
  const pick = async (billId: string) => {
    const row = () => el.shadowRoot!.querySelector<HTMLElement>(`[data-finish-refund="${billId}"]`);
    await expect.poll(row).not.toBeNull();
    row()!.click();
    await expect.poll(() => inSheet(el, ".receipt-way")).not.toBeNull();
    expect(address(el)).toBeNull();
  };
  const readWindow = async () => {
    await expect.poll(() => said(el)).toBe("No receipt printer is assigned to this device.");
    inWindow(el, "[data-settlement-done]")!.click();
    await expect.poll(() => documentWindow(el)).toBeNull();
  };
  await pick("wo-4");
  chooseWay(el, "email");
  await typeAddress(el, eva);
  await pressRefund(el);
  await readWindow();
  await pick("wo-5");
  chooseWay(el, "email");
  await typeAddress(el, ana);
  await pressRefund(el);
  await pick("wo-6");
  expect(documentWindow(el)).toBeNull();
  holdFromPay(el, "wo-6");
  await pressRefund(el);
  await readWindow();
  expect(emailed(api)).toEqual([
    ["wo-4", eva],
    ["wo-5", ana],
  ]);
  expect(receipts()).toEqual([undefined, undefined, undefined]);
});
