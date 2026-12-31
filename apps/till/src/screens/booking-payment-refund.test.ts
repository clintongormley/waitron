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
  expectRefundRows,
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
    takesCash = true,
    drawer,
    outside,
    cards = [],
    bookingCorrections,
  }: {
    bookingCorrections?: Record<
      string,
      { fullInvoice: boolean; emailAvailable: boolean; emailedTo: string }
    >;
    permissions?: string[];
    refuse?: { code: string; status: number };
    takesCash?: boolean;
    /** The till's own drawer, null for none; `mayOpen` lets it take cash from another's. */
    drawer?: { drawerPrinterId: string | null; mayOpen?: true };
    /** What the box offers Outside Waitron, beside Cash. */
    outside?: { paymentId: string; amount: string }[];
    /** What the box offers each card, between the two. */
    cards?: { paymentId: string; amount: string }[];
  } = {},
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
    const extra = refunds
      .reduce(
        (left, { appliedAmount }) => left - Number(appliedAmount),
        shares.reduce((sum, { amount }) => sum + Number(amount), 0),
      )
      .toFixed(2);
    const over = extra !== "0.00";
    const offer = { maximum: extra, available: true, reason: null };
    const cash: RefundDestination = {
      ...offer,
      method: "cash",
      ...(parts.length === 1 ? { paymentId: parts[0]!.paymentId } : { shares: parts }),
    };
    const recorded: RefundDestination[] = outside
      ? [{ ...offer, method: "outside_waitron", shares: outside }]
      : [];
    return balanceOf({
      saleId: "sale-1",
      status: over ? "open" : "settled",
      total: "2.00",
      received: (2 + Number(extra)).toFixed(2),
      outstanding: `-${extra}`,
      overpaid: extra,
      payments: payments.map((payment) => ({
        ...payment,
        refunds: refunds.filter((refund) => refund.paymentId === payment.id),
      })),
      ...(over && {
        refundDestinations: {
          overpaid: [
            cash,
            ...cards.map(({ paymentId, amount: maximum }) => ({
              ...offer,
              method: "card" as const,
              paymentId,
              maximum,
            })),
            ...recorded,
          ],
          keptTip: [],
        },
      }),
    });
  };
  const bill = () => {
    const { status, total, outstanding, overpaid } = balance();
    return billOf({ status, total, outstanding, overpaid, hasPayments: true });
  };
  const refundBillPayment = vi.fn(
    async (_bill: string, paymentId: string, request: BillRefundRequest) => {
      if (refuse) throw refuse;
      const share = (id: string, appliedAmount: string): BillRefundView => ({
        id: `r-${refunds.length}`,
        paymentId: id,
        submissionId: id === paymentId ? request.submissionId : `${request.submissionId}-${id}`,
        appliedAmount,
        tipAmount: request.tipAmount,
        reason: request.reason,
        state: "completed",
        createdAt: "2026-09-30T20:10:00.000Z",
        completedAt: "2026-09-30T20:10:00.000Z",
        method: request.outside
          ? "outside_waitron"
          : cards.length && !request.cashInstead
            ? "card"
            : "cash",
      });
      // The box answers a split press with its first payment's own share.
      const made = request.split
        ? outside!.map((each) => share(each.paymentId, each.amount))
        : [share(paymentId, request.appliedAmount)];
      refunds.push(...made);
      return { refund: made[0]!, balance: balance() };
    },
  );
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...orderTakingTill,
      capabilities: [
        ...orderTakingTill.capabilities.filter((c) => takesCash || c !== "take-cash"),
        ...(drawer?.mayOpen ? ["open-cash-drawer"] : []),
      ],
    }),
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [], ...drawer }),
    ...(bookingCorrections && {
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
        printers: [],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
        bookingCorrections,
      }),
    }),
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

it("returns the unused €10 through Finish table with the booking's correction", async () => {
  const refundBillPayment = vi.fn(() => new Promise<never>(() => {}));
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(orderTakingTill),
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ total: "0.00", outstanding: "0.00", hasPayments: true, holdsMoney: true }),
      ]),
    getBillBalance: vi.fn().mockResolvedValue(
      balanceOf({
        total: "0.00",
        received: "10.00",
        outstanding: "-10.00",
        payments: [booked()],
      }),
    ),
    finishTable: vi.fn().mockRejectedValue({ code: "bill.payments_received", status: 409 }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
      printers: [],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
      bookingCorrections: {
        booking: { fullInvoice: true, emailAvailable: true, emailedTo: "ana@example.com" },
      },
    }),
    refundBillPayment,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el, ["payment.take", "sale.refund"]);
  expect(tableOrder(el).shadowRoot!.querySelector("[data-give-back]")).toBeNull();
  emit(tableOrder(el), "finish-table");
  await flush(el, 8);
  el.shadowRoot!.querySelector<HTMLElement>("[data-overpaid-bill] wt-button")!.click();
  await flush(el, 8);
  await pressRefund(el);
  expect(refundBillPayment.mock.calls[0]?.slice(0, 3)).toMatchObject([
    "wo-4",
    "booking",
    {
      appliedAmount: "10.00",
      outside: true,
      receipt: { medium: "email", recipient: "ana@example.com" },
    },
  ]);
});

it("asks only for the booking actually reached by the amount, even on a partial refund", async () => {
  const ana = { fullInvoice: true, emailAvailable: true, emailedTo: "ana@example.com" };
  const { el, refundBillPayment, api } = await openRefund(
    [booked(), booked({ id: "second" }), guestCash],
    [
      { paymentId: "guest", amount: "2.00" },
      { paymentId: "booking", amount: "6.00" },
      { paymentId: "second", amount: "2.00" },
    ],
    { bookingCorrections: { booking: ana, second: { ...ana, emailedTo: "bo@example.com" } } },
  );
  const root = sheet(el)!.shadowRoot!;
  const amount = async (value: string) => {
    const input = root.querySelector('[name="amount"]')!.shadowRoot!.querySelector("input")!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await flush(el);
  };
  expect(api.getInvoiceDeliveryOptions).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ bookingRefund: true }),
  );
  expect(root.querySelector(".receipt-way")).toBeNull();
  await amount("2");
  expect(root.querySelector(".receipt-way")).toBeNull();
  await amount("3");
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="email"]')?.value,
  ).toBe("ana@example.com");
  await pressRefund(el);
  await expect
    .poll(() => refundBillPayment.mock.calls.map(([, id, request]) => [id, request.receipt]))
    .toEqual([
      ["guest", undefined],
      ["booking", { medium: "email", recipient: "ana@example.com" }],
    ]);
});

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
  await expect.poll(() => sheet(el)).toBeNull();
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
  expect(outcome(el)).toBe("");
});

it("names the only payer when choosing delivery of the booking's corrected receipt", async () => {
  const { el } = await openRefund(
    [booked({ payer: "Acme SL" })],
    [{ paymentId: "booking", amount: "4.00" }],
    {
      bookingCorrections: {
        booking: { fullInvoice: false, emailAvailable: true, emailedTo: "acme@example.com" },
      },
    },
  );
  const root = sheet(el)!.shadowRoot!;
  await expect.poll(() => root.querySelector(".receipt-way")).not.toBeNull();
  expect(text(root.querySelector("[data-way-detail]"))).toBe("Paid by Acme SL");
});

it("names the booking's customer when the guests' own extra is already a tip", async () => {
  const payments = [booked({ payer: "Acme SL" }), guestCash];
  const { el } = await openRefund(payments, [{ paymentId: "booking", amount: "3.00" }]);
  expect(text(sheet(el)!.shadowRoot!.querySelector("[data-way-detail]"))).toBe("Paid by Acme SL");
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

it("keeps a booking's name once the guest's part has gone back", async () => {
  const shares = [
    { paymentId: "guest", amount: "2.00" },
    { paymentId: "booking", amount: "8.00" },
  ];
  const { el, api, sent } = await openRefund([booked({ payer: "Ana" }), guestCash], shares);
  const answer = vi.mocked(api.refundBillPayment).getMockImplementation()!;
  vi.mocked(api.refundBillPayment).mockImplementation(async (...args) => {
    if (sent().length === 2) return new Promise<never>(() => {});
    const { refund, balance } = await answer(...args);
    const payments = balance.payments.map((paid) => ({ ...paid, payer: undefined }));
    return { refund, balance: { ...balance, payments }, replayed: false };
  });
  await pressRefund(el);
  await expect.poll(sent).toHaveLength(2);
  expect(sheet(el)!.overpaid!.payments.map(({ payer }) => payer)).toEqual(["Ana"]);
});

describe("a booking paid on the card reader", () => {
  const onReader = booked({ entry: "reader", cardLast4: "4242", payer: "Acme SL" });
  const extra = [{ paymentId: "booking", amount: "4.00" }];
  const tiles = (el: TillApp) => [
    ...sheet(el)!.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
      "wt-choice-tile[data-way]",
    ),
  ];
  const chosen = (el: TillApp) => tiles(el).find(({ selected }) => selected)?.dataset.way;
  const choose = async (el: TillApp, way: string) => {
    tiles(el)
      .find((tile) => tile.dataset.way === way)!
      .click();
    await flush(el);
  };

  it("opens on the card, sends it the extra in one press and keeps its name in the payments", async () => {
    const { el, refundBillPayment } = await openRefund([onReader], extra, {
      cards: extra,
      outside: extra,
    });
    expect(tiles(el).map(({ label }) => label)).toEqual([
      "Cash",
      "Card ending 4242",
      "Outside Waitron",
    ]);
    expect(chosen(el)).toBe("booking");
    await pressRefund(el);
    await expect.poll(() => refundBillPayment.mock.calls.length).toBe(1);
    const [, paymentId, request] = refundBillPayment.mock.calls[0]!;
    expect(paymentId).toBe("booking");
    expect(request).toMatchObject({ appliedAmount: "4.00", overpaid: true });
    expect(request).not.toHaveProperty("cashInstead");
    expect(request).not.toHaveProperty("outside");
    await expectRefundRows(el, [["Refunded to card 4242", "−€4.00"]]);
    const paid =
      dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-menu-row"]>("[data-history]");
    expect(paid!.label).toBe("Booking payment");
  });

  it("says Cash is to be given in cash", async () => {
    const { el, sent } = await openRefund([onReader], extra, { cards: extra, outside: extra });
    await choose(el, "cash");
    await pressRefund(el);
    await expect.poll(sent).toEqual([["booking", "4.00", true]]);
  });

  it("says so of the booking's part when Cash covers a guest's cash too", async () => {
    const shares = [{ paymentId: "guest", amount: "2.00" }, ...extra];
    const { el, sent } = await openRefund([onReader, guestCash], shares, {
      cards: extra,
      outside: shares,
    });
    expect(chosen(el)).toBe("cash");
    await pressRefund(el);
    await expect.poll(sent).toEqual([
      ["guest", "2.00", undefined],
      ["booking", "4.00", true],
    ]);
  });

  it("needs Give cash refunds to send it to the card", async () => {
    const { el, sent } = await openRefund([onReader], extra, {
      cards: extra,
      outside: extra,
      permissions: ["payment.take"],
    });
    await pressRefund(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-supervisor-override-dialog"))
      .not.toBeNull();
    expect(sent()).toEqual([]);
  });

  it("opens again on the card an unanswered refund was sent to", async () => {
    const shares = [{ paymentId: "guest", amount: "2.00" }, ...extra];
    const { el, refundBillPayment } = await openRefund([onReader, guestCash], shares, {
      cards: extra,
      outside: shares,
    });
    refundBillPayment.mockRejectedValue(new TypeError("Failed to fetch"));
    await choose(el, "booking");
    await pressRefund(el);
    await expect.poll(() => sheet(el)?.refusal?.code, { timeout: 5_000 }).toBe("network");
    const footer = () => sheet(el)!.shadowRoot!.querySelector("wt-form-actions")!.error;
    await expect.poll(footer).toBe("The refund got no answer, so it may have succeeded.");
    sheet(el)!.shadowRoot!.querySelector<HTMLElement>("[data-refund-close]")!.click();
    await expect.poll(() => sheet(el)).toBeNull();
    tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
    await expect.poll(() => sheet(el)).not.toBeNull();
    await flush(el);
    expect(chosen(el)).toBe("booking");
  });

  it("opens one the reader did not take on Outside Waitron, as before", async () => {
    const { el, sent } = await openRefund([booked()], extra, { outside: extra });
    expect(chosen(el)).toBe("outside_waitron");
    await choose(el, "cash");
    await pressRefund(el);
    await expect.poll(sent).toEqual([["booking", "4.00", undefined]]);
  });
});

describe("outside Waitron", () => {
  const two = [
    { paymentId: "booking", amount: "6.00" },
    { paymentId: "second", amount: "2.00" },
  ];
  const payments = [
    booked(),
    booked({ id: "second", applied: "4.00" }),
    { ...guestCard, entry: "manual" as const },
  ];
  /** Cash would start with the card keyed by hand, which the window then opens on. */
  const inCash = [{ paymentId: "guest-card", amount: "2.00" }, two[0]!];
  const way = (el: TillApp) =>
    sheet(el)!.shadowRoot!.querySelector<HTMLElement>('[data-way="outside_waitron"]');

  it.each([true, false])(
    "records two payments in one request and lists both, taking cash: %s",
    async (takesCash) => {
      const { el, refundBillPayment, sent } = await openRefund(payments, inCash, {
        takesCash,
        outside: two,
      });
      if (takesCash) {
        expect(way(el)).toHaveProperty("selected", false);
        way(el)!.click();
      } else expect(text(way(el))).toBe("Outside Waitron");
      await flush(el);
      await pressRefund(el);
      await expect.poll(sent).toEqual([["booking", "8.00", undefined]]);
      expect(refundBillPayment.mock.calls[0]![2]).toMatchObject({ outside: true, split: true });
      await expectRefundRows(el, [
        ["Refunded outside Waitron", "−€6.00"],
        ["Refunded outside Waitron", "−€2.00"],
      ]);
    },
  );

  it("needs Give cash refunds for a guest's own cash", async () => {
    const share = [{ paymentId: "guest", amount: "2.00" }];
    const { el, sent } = await openRefund([guestCash], share, {
      outside: share,
      permissions: ["payment.take"],
    });
    way(el)!.click();
    await flush(el);
    await pressRefund(el);
    const approval = () => el.shadowRoot!.querySelector("till-supervisor-override-dialog");
    await expect
      .poll(() => approval()?.reason)
      .toBe("Enter a PIN with Give cash refunds permission");
    expect(sent()).toEqual([]);
  });

  it("asks for a PIN, then sends the same request again when the connection drops", async () => {
    const { el, api, refundBillPayment } = await openRefund(payments, inCash, {
      outside: two,
      permissions: ["payment.take"],
    });
    way(el)!.click();
    await flush(el);
    refundBillPayment.mockRejectedValue(new TypeError("Failed to fetch"));
    const approve = async () => {
      await pressRefund(el);
      const approval = () => el.shadowRoot!.querySelector("till-supervisor-override-dialog");
      await expect.poll(approval).not.toBeNull();
      await chooseApprover(approval()!, "m-1");
      await typeApproverPin(approval()!, "1234");
      approval()!.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
    };
    await approve();
    await expect.poll(() => sheet(el)?.refusal?.code, { timeout: 5_000 }).toBe("network");
    expect(vi.mocked(api.listApprovers).mock.calls).toEqual([["sale.refund", expect.anything()]]);
    const dropped = refundBillPayment.mock.calls.length;
    await approve();
    await expect.poll(() => refundBillPayment.mock.calls.length).toBeGreaterThan(dropped);
    const ids = refundBillPayment.mock.calls.map(([, id, ask]) => [
      id,
      ask.submissionId,
      ask.outside,
      ask.override,
    ]);
    expect(new Set(ids.map((each) => JSON.stringify(each))).size).toBe(1);
    expect(ids[0]!.slice(2)).toEqual([true, { personId: "m-1", pin: "1234" }]);
  });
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

it.each([
  [{ drawerPrinterId: null }, true],
  [{ drawerPrinterId: null, mayOpen: true as const }, false],
  [{ drawerPrinterId: "bar" }, false],
])("on a till with %o, greys Cash back for a card: %s", async (drawer, greyed) => {
  const { el } = await openRefund([guestCard], [{ paymentId: "guest-card", amount: "2.00" }], {
    drawer,
  });
  const cash = sheet(el)!.shadowRoot!.querySelector('[data-way="cash"]');
  expect(cash?.hasAttribute("disabled") ?? false).toBe(greyed);
});

describe("in the payments of an unpaid bill", () => {
  const takenOffBy = { saleId: "table-sale", invoiceNumber: "A/45" };
  async function openPayments(refundable: string, reopened: Partial<BillBalance> = {}, taken = {}) {
    const invoice = "takenOffBy" in taken ? { invoiceNumber: "A/45" } : {};
    const bill = billOf({ hasPayments: true, ...invoice });
    if (reopened.outstanding) bill.outstanding = reopened.outstanding;
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue(orderTakingTill),
      getPartyBills: vi.fn().mockResolvedValue([bill]),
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

  it("leaves an unused booking payment for Finish table", async () => {
    const { refund } = await openPayments("10.00", { total: "0.00", outstanding: "-10.00" });
    expect(refund).toBeNull();
  });

  it("keeps the booking for the next order while the sold-out phone order is overpaid", async () => {
    const { el, refund } = await openPayments("10.00", {
      total: "0.00",
      received: "30.00",
      outstanding: "-30.00",
      overpaid: "20.00",
      refundDestinations: {
        keptTip: [],
        overpaid: [
          { method: "card", paymentId: "phone", maximum: "20.00", available: true, reason: null },
        ],
      },
      payments: [
        booked({ refundableWithoutOwing: "0.00" }),
        cardPaymentOf({ id: "phone", entry: "online", applied: "20.00" }),
      ],
    });
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-give-back]"))).toContain("€20.00");
    expect(refund).toBeNull();
  });

  it.each(["open", "placed"] as const)("Pay and phone refund (%s)", async (state) => {
    const { el } = await openPayments("10.00", {
      status: state,
      total: "24.00",
      received: "30.00",
      outstanding: "-6.00",
      overpaid: "6.00",
      refundDestinations: {
        keptTip: [],
        overpaid: [
          { method: "card", paymentId: "phone", maximum: "6.00", available: true, reason: null },
        ],
      },
      payments: [
        booked({ refundableWithoutOwing: "0.00" }),
        cardPaymentOf({ id: "phone", entry: "online", applied: "20.00" }),
      ],
    });
    const root = tableOrder(el).shadowRoot!;
    expect(text(root.querySelector("[data-bill-received]"))).toContain("€30.00");
    expect(text(root.querySelector("[data-bill-totals]"))).not.toContain("Still to pay");
    expect(text(root.querySelector("[data-last]"))).toContain("€6.00");
    expect(text(root.querySelector("[data-give-back]"))).toContain("€6.00");
  });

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

  it.each([
    ["Cash", "booking", "acme-sale", true],
    ["Outside Waitron", "booking", "acme-sale", true],
    ["Outside Waitron", "booking", "another-sale", false],
    ["Cash", "guest", "table-sale", true],
  ])("%s back on the %s payment, stored on %s: opens it %s", async (name, paid, saleId, opens) => {
    const method = name === "Cash" ? "cash" : "outside_waitron";
    const at = "2026-09-30T20:10:00Z";
    const refund = { id: "r-1", state: "completed", appliedAmount: "8.00", tipAmount: "0.00" };
    const refunds = [{ ...refund, paymentId: paid, method, createdAt: at, completedAt: at }];
    const payments = [booked(), guestCash].map((p) => (p.id === paid ? { ...p, refunds } : p));
    const { el, api } = await openPayments("2.00", { payments } as Partial<BillBalance>);
    const receipt = {
      parent: "sale",
      issuer: {},
      method: paid === "booking" ? null : method,
      refund: { ...refunds[0], saleId },
    };
    api.getTenderRefundAcknowledgment = vi.fn().mockResolvedValue(receipt);
    api.reprintTenderRefund = vi.fn().mockResolvedValue(undefined);
    inDialog(el, '[data-payment-refund-ack="r-1"]')!.click();
    const view = () => el.shadowRoot!.querySelector("till-refund-acknowledgment")?.shadowRoot;
    const errors = [...dialog(el)!.shadowRoot!.querySelectorAll("wt-form-actions")];
    const failed = "The refund acknowledgment could not be opened.";
    if (!opens) return expect.poll(() => errors.map(({ error }) => error)).toContain(failed);
    await expect.poll(() => text(view()?.querySelector("article"))).toContain("Total refunded");
    const facts = [...view()!.querySelectorAll("dt, dd")].map(text);
    const way = facts.indexOf("Original payment");
    expect(way < 0 ? null : facts[way + 1]).toBe(paid === "booking" ? null : name);
    expect(facts).toHaveLength(paid === "booking" ? 12 : 14);
    expect(text(view()!.querySelector("article"))).not.toContain("invoice is unchanged");
    const buttons = () => [...view()!.querySelectorAll("wt-button")];
    expect(buttons().map(text)).toEqual(["Print", "Back"]);
    buttons()[0]!.click();
    await expect.poll(() => buttons().map(text)).toEqual(["Back"]);
    expect(api.reprintTenderRefund).toHaveBeenCalledExactlyOnceWith("r-1", undefined);
    buttons()[0]!.click();
    await expect.poll(view).toBeUndefined();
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
    ["with nothing left to give back", false, "0.00", {}, {}],
  ])("beside a payment %s, offers Refund: %s", async (_, offered, left, bill, taken) => {
    const { refund } = await openPayments(left, bill, taken);
    expect(refund !== null).toBe(offered);
  });
});
