import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { billPayments, workingOrders, type StagedInvoiceDelivery } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import "./errors.js";

// A payment with its own receipt keeps the bill's invoice choice as it stood when the payment was
// asked for, so its advance can be issued from the payment alone.
let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
  },
});

const venue = () => advanceVenue.venue;
const { seated, cash, stage } = advanceBills(() => advanceVenue);

const CHOICE = {
  invoiceType: true,
  recipientTaxId: true,
  recipientLegalName: true,
  recipientAddress: true,
  recipientCountryCode: true,
  recipientIdentifierType: true,
  recipientIdentifierCountryCode: true,
  invoiceDelivery: true,
} as const;

function pick<T extends Record<keyof typeof CHOICE, unknown>>(row: T) {
  return Object.fromEntries(Object.keys(CHOICE).map((key) => [key, row[key as keyof T]]));
}

async function billChoice(billId: string) {
  const [bill] = await inTx(venue(), (tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
  );
  return pick(bill!);
}

async function paymentChoice(billId: string) {
  const rows = await inTx(venue(), (tx) =>
    tx.select().from(billPayments).where(eq(billPayments.workingOrderId, billId)),
  );
  expect(rows).toHaveLength(1);
  return pick(rows[0]!);
}

function readerCard(billId: string, amount: string, extra: Record<string, unknown> = {}) {
  return send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "card",
    entry: "reader",
    applied: amount,
    tip: "0.00",
    ...extra,
  });
}

describe("a payment with its own receipt keeps the bill's invoice choice of that moment", () => {
  it("on a bill set for a full invoice, stores the full invoice type, the customer and the delivery", async () => {
    const billId = await seated("Tasting menu");
    await chooseFullInvoice(venue(), billId);
    const delivery: StagedInvoiceDelivery = { medium: "receipt", deviceId: venue().deviceId };
    await stage(billId, delivery);
    await inTx(venue(), (tx) =>
      tx
        .update(workingOrders)
        .set({
          recipientTaxId: "AB-09",
          recipientIdentifierType: "passport",
          recipientIdentifierCountryCode: "FR",
        })
        .where(eq(workingOrders.id, billId)),
    );
    const atRequest = await billChoice(billId);

    const paid = await cash(billId, "30.00", { ownReceipt: true });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(atRequest).toMatchObject({
      invoiceType: "F1",
      recipientTaxId: "AB-09",
      recipientLegalName: "Harbour Foods",
      recipientIdentifierType: "passport",
      recipientIdentifierCountryCode: "FR",
      invoiceDelivery: delivery,
    });
    expect(await paymentChoice(billId)).toEqual(atRequest);
  });

  it("on a ticket bill with a plain receipt delivery, stores the ticket type, no customer and that delivery", async () => {
    const billId = await seated("Tasting menu");
    const delivery: StagedInvoiceDelivery = { medium: "receipt", deviceId: venue().deviceId };
    await stage(billId, delivery);

    const paid = await cash(billId, "30.00", { ownReceipt: true });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await paymentChoice(billId)).toEqual({
      invoiceType: "F2",
      recipientTaxId: null,
      recipientLegalName: null,
      recipientAddress: null,
      recipientCountryCode: null,
      recipientIdentifierType: null,
      recipientIdentifierCountryCode: null,
      invoiceDelivery: delivery,
    });
  });

  it("on a ticket bill with no delivery, stores the ticket type and nothing else", async () => {
    const billId = await seated("Tasting menu");

    const paid = await cash(billId, "30.00", { ownReceipt: true });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await paymentChoice(billId)).toMatchObject({
      invoiceType: "F2",
      recipientTaxId: null,
      invoiceDelivery: null,
    });
  });

  it("on a ticket bill still holding a customer, stores the ticket type with no customer", async () => {
    const billId = await seated("Tasting menu");
    await inTx(venue(), (tx) =>
      tx
        .update(workingOrders)
        .set({
          recipientTaxId: "B12345678",
          recipientLegalName: "Harbour Foods",
          recipientAddress: "Calle Mayor 1",
          recipientCountryCode: "ES",
        })
        .where(eq(workingOrders.id, billId)),
    );
    expect(await billChoice(billId)).toMatchObject({
      invoiceType: "F2",
      recipientTaxId: "B12345678",
    });

    const paid = await cash(billId, "30.00", { ownReceipt: true });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await paymentChoice(billId)).toEqual({
      invoiceType: "F2",
      recipientTaxId: null,
      recipientLegalName: null,
      recipientAddress: null,
      recipientCountryCode: null,
      recipientIdentifierType: null,
      recipientIdentifierCountryCode: null,
      invoiceDelivery: null,
    });
  });

  it("stores none of it on a payment without its own receipt, even on a full invoice bill", async () => {
    const billId = await seated("Tasting menu");
    await chooseFullInvoice(venue(), billId);
    await stage(billId, { medium: "receipt", deviceId: venue().deviceId });

    const paid = await cash(billId, "30.00");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await paymentChoice(billId)).toEqual(
      Object.fromEntries(Object.keys(CHOICE).map((key) => [key, null])),
    );
  });

  it("a pending reader payment holds the copied choice, and the bill's choice cannot change while it is pending", async () => {
    const billId = await seated("Tasting menu");
    await chooseFullInvoice(venue(), billId);
    const atRequest = await billChoice(billId);
    venue().card.crashNextCollect("attempting");

    expect((await readerCard(billId, "30.00", { ownReceipt: true })).status).toBe(500);
    const [payment] = await inTx(venue(), (tx) =>
      tx.select().from(billPayments).where(eq(billPayments.workingOrderId, billId)),
    );
    expect(payment!.state).toBe("pending");
    expect(await paymentChoice(billId)).toEqual(atRequest);

    const [bill] = await inTx(venue(), (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    const changed = await send(
      venue().app,
      venue().cookie,
      "PUT",
      `/api/working-orders/${billId}/invoice-choice`,
      {
        revision: bill!.revision,
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
        invoiceType: "F2",
        recipient: null,
      },
    );
    expect(changed.json).toMatchObject({ code: "order.payment_in_flight" });
    expect(await billChoice(billId)).toEqual(atRequest);
  });
});
