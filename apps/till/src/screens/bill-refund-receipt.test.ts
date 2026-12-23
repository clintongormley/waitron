import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CorrectionDue } from "../api/invoice-delivery-api.js";
import type {
  BillBalance,
  BillPaymentView,
  BillRefundRequest,
  BillRefundResult,
} from "../api/payments-api.js";
import { setLocale } from "../i18n/t.js";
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
const choosePrint = (el: TillApp) =>
  segmentedButton(sheet(el)!.shadowRoot!, "wt-segmented-control", "print")!.click();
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
    .toMatchObject([
      { receipt: { medium: "email", recipient: eva }, override: { personId: "m-1", pin: "1234" } },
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
    if (chosen === "Print") choosePrint(el);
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

const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-counter-screen"]>(
    "till-counter-screen",
  )!;

async function refundAtCounter(receipt: BillRefundResult["receipt"]) {
  const held = { id: "wo-4", zoneId: null, orderNumber: 5, label: "Ana", hasPayments: true };
  const { el } = await openApp({
    ...listedReads(),
    listWorkingOrders: answers([{ ...held, items: [], signals: [], outstanding: "-10.00" }]),
    retrieveWorkingOrder: answers({
      ...held,
      revision: 0,
      discounts: [],
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: "wo-4" }, note: null, revision: 0, ownerRevision: 0 },
      lines: [],
    }),
    refundBillPayment: answering(receipt),
  });
  emit(shell(el), "screen-select", { screen: "counter" });
  await flush(el);
  emit(counter(el), "retrieve-order", { id: "wo-4" });
  await expect.poll(() => counter(el).store.id).toBe("wo-4");
  emit(counter(el), "counter-give-back", { excess: "10.00" });
  await expect.poll(() => address(el)?.value).toBe(ana);
  await pressRefund(el);
  return el;
}

it("starts the Counter's new sale once the listed receipt's window closes", async () => {
  const el = await refundAtCounter({ way: "listed" });
  await expect.poll(() => said(el)).not.toBe("");
  await flush(el);
  expect(counter(el).store.id).toBe("wo-4");
  inWindow(el, "[data-settlement-done]")!.click();
  await expect.poll(() => counter(el).store.id).not.toBe("wo-4");
  expect(documentWindow(el)).toBeNull();
});

it("still says where the box emailed it after the Counter's new sale starts", async () => {
  const el = await refundAtCounter({ way: "emailed", recipient: "anna@example.com" });
  await expect.poll(() => counter(el).store.id).not.toBe("wo-4");
  const toast = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-nfc-notice]")!;
  await expect.poll(() => toast().open).toBe(true);
  expect(toast().message).toBe(`${done} ${anna}`);
});
