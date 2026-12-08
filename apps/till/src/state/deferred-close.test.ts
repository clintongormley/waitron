import { describe, expect, it } from "vitest";
import { balanceOf, billOf, paymentOf } from "../../test/bill-pay-app.js";
import { billRow } from "../../test/find-bill-fixtures.js";
import type { BillRefundView } from "../api/payments-api.js";
import type { CloseDeferredResult } from "../api/deferred-close-types.js";
import {
  type DeferredDishRow,
  type DeferredOfferInput,
  counterDeferredOffered,
  deferredCloseRequest,
  deferredGoneReason,
  deferredOffered,
  deferredView,
  foundDeferredOffer,
  openedDeferred,
  paymentsHoldMoney,
  sentClosure,
} from "./deferred-close.js";

const dish = (over: Partial<DeferredDishRow> = {}): DeferredDishRow => ({
  workingOrderId: "wo-4",
  quantity: "2",
  servedQuantity: "2",
  servedAt: "2026-11-12T13:00:00.000Z",
  ...over,
});

function input(over: Partial<DeferredOfferInput> = {}): DeferredOfferInput {
  return {
    capabilities: ["take-orders", "close-deferred"],
    bill: billOf({ outstanding: "120.00", total: "120.00" }),
    paymentUnconfirmed: false,
    currentOrdersUnread: false,
    currentOrders: { groups: [{ rows: [dish()] }], ungrouped: [dish({ quantity: "1" })] },
    ...over,
  };
}

describe("deferredOffered", () => {
  it("offers the close only when every condition holds", () => {
    const cases: [string, Partial<DeferredOfferInput>, ReturnType<typeof deferredOffered>][] = [
      ["every condition holds", {}, { state: "offered" }],
      ["a presented bill", { bill: billOf({ status: "placed" }) }, { state: "offered" }],
      [
        "a part served and the rest cancelled",
        {
          currentOrders: {
            groups: [],
            ungrouped: [
              dish({ quantity: "3", servedQuantity: "1", cancelledQuantity: "2", servedAt: null }),
            ],
          },
        },
        { state: "offered" },
      ],
      [
        "another bill's dish unserved",
        {
          currentOrders: {
            groups: [{ rows: [dish(), dish({ workingOrderId: "wo-9", servedAt: null })] }],
            ungrouped: [],
          },
        },
        { state: "offered" },
      ],
      ["the profile lacks close-deferred", { capabilities: ["take-orders"] }, { state: "hidden" }],
      [
        "the bill holds money",
        { bill: billOf({ hasPayments: true, holdsMoney: true }) },
        { state: "hidden" },
      ],
      [
        "the bill's payments were all given back in full",
        { bill: billOf({ hasPayments: true }) },
        { state: "offered" },
      ],
      ["the bill owes nothing", { bill: billOf({ outstanding: "0.00" }) }, { state: "hidden" }],
      ["the bill is settled", { bill: billOf({ status: "settled" }) }, { state: "hidden" }],
      ["the bill is abandoned", { bill: billOf({ status: "abandoned" }) }, { state: "hidden" }],
      [
        "a payment's outcome is unknown",
        { paymentUnconfirmed: true },
        { state: "off", reason: "deferred_close.payment_unconfirmed" },
      ],
      [
        "a dish of the bill is not served",
        {
          currentOrders: {
            groups: [{ rows: [dish({ servedQuantity: "1", servedAt: null })] }],
            ungrouped: [],
          },
        },
        { state: "off", reason: "deferred_close.unserved" },
      ],
      [
        "an ungrouped dish of the bill is not served",
        {
          currentOrders: {
            groups: [],
            ungrouped: [dish({ servedQuantity: "0", servedAt: null })],
          },
        },
        { state: "off", reason: "deferred_close.unserved" },
      ],
      [
        "Current orders are still being read",
        { currentOrders: null },
        { state: "off", reason: "table.loading" },
      ],
      [
        "Current orders could not be read",
        { currentOrders: null, currentOrdersUnread: true },
        { state: "off", reason: "deferred_close.orders_unread" },
      ],
      [
        "a Counter bill, whose dishes are not checked",
        { counter: { fullInvoice: false }, currentOrders: null, currentOrdersUnread: true },
        { state: "offered" },
      ],
      [
        "a Counter bill staged for a full invoice",
        { counter: { fullInvoice: true }, currentOrders: null },
        { state: "off", reason: "deferred_close.counter_full_invoice" },
      ],
      [
        "a Counter bill whose payment's outcome is unknown",
        { counter: { fullInvoice: false }, currentOrders: null, paymentUnconfirmed: true },
        { state: "off", reason: "deferred_close.payment_unconfirmed" },
      ],
      [
        "a Counter bill holding money",
        { counter: { fullInvoice: true }, bill: billOf({ hasPayments: true, holdsMoney: true }) },
        { state: "hidden" },
      ],
    ];
    for (const [name, over, expected] of cases)
      expect([name, deferredOffered(input(over))]).toEqual([name, expected]);
  });
});

describe("deferredGoneReason", () => {
  it("names why the bill can no longer be closed this way, the first that applies", () => {
    const cases: [string, Parameters<typeof deferredGoneReason>[0], string | undefined][] = [
      ["the bill is gone", undefined, undefined],
      [
        "a payment settled it",
        billOf({ hasPayments: true, holdsMoney: true, status: "settled", outstanding: "0.00" }),
        "prior_payment",
      ],
      ["a payment given back in full", billOf({ hasPayments: true }), undefined],
      ["settled with no payment", billOf({ status: "settled" }), "final_without_deferral"],
      ["abandoned", billOf({ status: "abandoned" }), "void"],
      ["owes nothing", billOf({ outstanding: "0.00" }), "non_positive"],
      ["still closable", billOf({ outstanding: "120.00" }), undefined],
    ];
    for (const [name, bill, expected] of cases)
      expect([name, deferredGoneReason(bill)]).toEqual([name, expected]);
  });
});

describe("deferredCloseRequest", () => {
  const party = {
    id: "v1",
    revision: 7,
    expectedEdits: [{ billId: "wo-4", editorVersion: 3, draftId: null, draftRevision: null }],
  };
  const expectedEdit = party.expectedEdits[0]!;
  const recipient = {
    taxId: "B12345678",
    legalName: "Talleres Mar SL",
    address: "Carrer Major 1, Valencia",
    countryCode: "ES",
  };

  it("builds the request from the bill, sending an issued invoice's language as stored", () => {
    const bill = billOf({
      revision: 5,
      total: "120.00",
      outstanding: "120.00",
      invoiceType: "F1",
      recipient,
      invoiceDelivery: { medium: "email", recipient: "cuentas@talleresmar.es" },
      invoiceNumber: "A/12",
      receiptLanguage: "ca",
    });
    const { submissionId, ...body } = deferredCloseRequest({
      bill,
      offeredLanguages: ["es", "en"],
      expectedEdit,
      party,
    });

    expect(submissionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body).toEqual({
      expectedRevision: 5,
      expectedEdit,
      expectedTotal: "120.00",
      invoiceType: "F1",
      recipient,
      receiptLanguage: "ca",
      delivery: { medium: "email", recipient: "cuentas@talleresmar.es" },
      partyFinish: { partyId: "v1", expectedPartyRevision: 7, expectedEdits: party.expectedEdits },
    });
  });

  it("sends the shown receipt language for a bill with no invoice yet", () => {
    const request = (receiptLanguage: string | undefined) =>
      deferredCloseRequest({
        bill: billOf({ receiptLanguage }),
        offeredLanguages: ["es", "en"],
        expectedEdit: null,
        party: null,
      });

    expect(request("ca")).toMatchObject({
      receiptLanguage: "es",
      expectedEdit: null,
      delivery: null,
      invoiceType: "F2",
      recipient: null,
      partyFinish: null,
    });
    expect(request("en").receiptLanguage).toBe("en");
  });

  it("gives every request a new submission id", () => {
    const args = { bill: billOf(), offeredLanguages: ["es"], expectedEdit: null, party: null };
    expect(deferredCloseRequest(args).submissionId).not.toBe(
      deferredCloseRequest(args).submissionId,
    );
  });
});

describe("paymentsHoldMoney", () => {
  const refund = (over: Partial<BillRefundView>): BillRefundView => ({
    id: "refund-1",
    paymentId: "pay-1",
    submissionId: "refund-sub-1",
    appliedAmount: "10.00",
    tipAmount: "0.00",
    reason: "error",
    state: "completed",
    createdAt: "2026-09-30T20:05:00.000Z",
    completedAt: "2026-09-30T20:05:00.000Z",
    ...over,
  });
  const received = (refunds: BillRefundView[], tip = "0.00") =>
    paymentOf({ applied: "10.00", tip, state: "received", refunds });

  it("holds money as the server's close reads it: pending, or received and not all given back", () => {
    const cases: [string, Parameters<typeof paymentsHoldMoney>[0], boolean][] = [
      ["no payment", [], false],
      ["a pending card", [paymentOf({ method: "card", state: "pending" })], true],
      ["a received payment", [received([])], true],
      ["a declined card", [paymentOf({ method: "card", state: "declined" })], false],
      ["a failed card", [paymentOf({ method: "card", state: "failed" })], false],
      ["given back in full", [received([refund({})])], false],
      [
        "given back in full over two refunds, tip included",
        [
          received(
            [
              refund({ appliedAmount: "6.00" }),
              refund({ id: "refund-2", appliedAmount: "4.00", tipAmount: "1.00" }),
            ],
            "1.00",
          ),
        ],
        false,
      ],
      ["given back in part", [received([refund({ appliedAmount: "5.00" })])], true],
      ["its money given back but not its tip", [received([refund({})], "1.00")], true],
      [
        "a refund still pending",
        [received([refund({ state: "pending", completedAt: null })])],
        true,
      ],
      ["a refund that failed", [received([refund({ state: "failed", completedAt: null })])], true],
      [
        "one given back in full beside one still held",
        [received([refund({})]), received([])],
        true,
      ],
    ];
    for (const [name, payments, expected] of cases)
      expect([name, paymentsHoldMoney(payments)]).toEqual([name, expected]);
  });
});

describe("counterDeferredOffered", () => {
  it("reads the Counter bill from the balance the Pay window read", () => {
    const counter = (over: Partial<Parameters<typeof counterDeferredOffered>[0]> = {}) =>
      counterDeferredOffered({
        capabilities: ["close-deferred"],
        billId: "wo-4",
        balance: balanceOf(),
        paymentUnconfirmed: false,
        fullInvoice: false,
        ...over,
      });
    const cases: [string, ReturnType<typeof counterDeferredOffered>, unknown][] = [
      ["every condition holds", counter(), { state: "offered" }],
      ["no balance read yet", counter({ balance: null }), { state: "hidden" }],
      ["another bill's balance", counter({ billId: "wo-5" }), { state: "hidden" }],
      [
        "a payment holding money",
        counter({ balance: balanceOf({ payments: [paymentOf({ state: "pending" })] }) }),
        { state: "hidden" },
      ],
      [
        "a settled bill",
        counter({ balance: balanceOf({ status: "settled" }) }),
        { state: "hidden" },
      ],
      [
        "a payment unconfirmed",
        counter({ paymentUnconfirmed: true }),
        { state: "off", reason: "deferred_close.payment_unconfirmed" },
      ],
      [
        "a full invoice chosen",
        counter({ fullInvoice: true }),
        { state: "off", reason: "deferred_close.counter_full_invoice" },
      ],
    ];
    for (const [name, actual, expected] of cases) expect([name, actual]).toEqual([name, expected]);
  });
});

describe("openedDeferred", () => {
  it("opens the window idle on its bill, with nothing sent", () => {
    const bill = { workingOrderId: "wo-4" } as Parameters<typeof openedDeferred>[0]["bill"];
    expect(openedDeferred({ id: 3, from: "bill", visit: 7, label: "Bill 1", bill })).toEqual({
      id: 3,
      from: "bill",
      billId: "wo-4",
      visit: 7,
      label: "Bill 1",
      bill,
      busy: false,
      refusal: "",
      reread: false,
      sent: [],
    });
  });
});

describe("foundDeferredOffer", () => {
  it("offers a left-unpaid issued bill from its single read, and each condition hides it", () => {
    const close = {
      revision: 8,
      total: "120.00",
      invoiceType: "F1" as const,
      recipient: {
        taxId: "B12345678",
        legalName: "Acme SL",
        address: "C/ Mayor 1",
        countryCode: "ES",
      },
      receiptLanguage: "ca",
    };
    const edit = { billId: "wo-4", editorVersion: 4, draftId: null, draftRevision: null };
    const found = (
      over: Partial<Parameters<typeof foundDeferredOffer>[0]> = {},
      row: Partial<Parameters<typeof foundDeferredOffer>[0]["row"]> = {},
    ) =>
      foundDeferredOffer({
        row: {
          ...billRow({
            workingOrderId: "wo-4",
            invoiceNumber: "FS/160",
            collectionStatus: "left_without_paying",
            stillOwed: "120.00",
          }),
          close,
          ...row,
        },
        edit,
        capabilities: ["close-deferred"],
        unanswered: false,
        ...over,
      });
    expect(found()).toEqual({
      bill: { workingOrderId: "wo-4", invoiceNumber: "FS/160", ...close },
      expectedEdit: edit,
    });
    expect(found({ edit: null }, { invoiceNumber: null })).toEqual({
      bill: { workingOrderId: "wo-4", ...close },
      expectedEdit: null,
    });
    const hidden: [string, ReturnType<typeof foundDeferredOffer>][] = [
      ["a table bill read with no edit state", found({ edit: undefined })],
      ["waiting for payment", found({}, { collectionStatus: "waiting_for_payment" })],
      ["no close facts", found({}, { close: null })],
      ["no capability", found({ capabilities: [] })],
      ["nothing owed", found({}, { stillOwed: "0.00" })],
      ["an unanswered whole payment", found({ unanswered: true })],
    ];
    for (const [name, actual] of hidden) expect([name, actual]).toEqual([name, undefined]);
  });
});

describe("deferredView", () => {
  const harbour = {
    taxId: "B12345674",
    legalName: "Harbour Foods SL",
    address: "2 Main Street, 28013 Madrid",
    countryCode: "ES",
  };
  const moved = { latestCustomer: "Lighthouse Supplies SA", latestCustomerTaxId: "A58818501" };
  const lighthouse = { legalName: "Lighthouse Supplies SA", taxId: "A58818501" };
  const shown = (bill: Parameters<typeof openedDeferred>[0]["bill"], from: "bill" | "found") =>
    deferredView(openedDeferred({ id: 1, from, visit: 1, label: "Table 7", bill })).customer;
  const foundBill = (close: Record<string, unknown>) =>
    foundDeferredOffer({
      row: {
        ...billRow({
          workingOrderId: "wo-7",
          invoiceNumber: "FF/50",
          collectionStatus: "left_without_paying",
          stillOwed: "37.00",
        }),
        close: {
          revision: 3,
          total: "37.00",
          invoiceType: "F1",
          recipient: harbour,
          receiptLanguage: "es",
          ...close,
        },
      },
      edit: null,
      capabilities: ["close-deferred"],
      unanswered: false,
    })!.bill;

  it("names the customer a found bill's invoice was moved to, and the bill's own without a move", () => {
    expect(shown(foundBill(moved), "found")).toEqual(lighthouse);
    expect(shown(foundBill({}), "found")).toEqual({
      legalName: harbour.legalName,
      taxId: harbour.taxId,
    });
  });

  it("names the customer a party bill's invoice was moved to", () => {
    const bill = billOf({
      invoiceType: "F1",
      recipient: harbour,
      invoiceNumber: "FF/50",
      ...moved,
    });
    expect(shown(bill, "bill")).toEqual(lighthouse);
  });
});

describe("sentClosure", () => {
  const closure = { submissionId: "AB-1", workingOrderId: "wo-4" } as CloseDeferredResult;
  const reading = (answer: Promise<{ closure: CloseDeferredResult | null }>) => ({
    getDeferredClosure: (billId: string) => {
      expect(billId).toBe("wo-4");
      return answer;
    },
  });

  it("is the closure when a submission this window sent made it", async () => {
    let sent: string[] = [];
    const read = sentClosure(reading(Promise.resolve({ closure })), "wo-4", () => sent);
    sent = ["ab-1"];
    await expect(read).resolves.toBe(closure);
  });

  it("is null for another's closure, no closure or a read that fails", async () => {
    const sent = () => ["ab-2"];
    await expect(sentClosure(reading(Promise.resolve({ closure })), "wo-4", sent)).resolves.toBe(
      null,
    );
    await expect(
      sentClosure(reading(Promise.resolve({ closure: null })), "wo-4", () => ["ab-1"]),
    ).resolves.toBe(null);
    await expect(
      sentClosure(reading(Promise.reject(new TypeError("Failed to fetch"))), "wo-4", () => [
        "ab-1",
      ]),
    ).resolves.toBe(null);
  });
});
