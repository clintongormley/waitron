import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { invoiceSeries } from "@waitron/db";
import { describe, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { Hono } from "hono";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { ACME } from "./testing/bill-invoice-fixture.js";
import { inTx, paymentRows, send, withSimplifiedInvoiceLimit } from "./testing/bill-venue.js";
import { chooseFullInvoice, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";
import "./errors.js";

// A payer's own receipt may name its own invoice: a receipt, or a full invoice to a customer of
// their own, checked before any payment is taken and stored on the payment.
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
const { seated, cash } = advanceBills(() => advanceVenue);

async function fullInvoiceBill(...names: string[]): Promise<string> {
  const billId = await seated(...names);
  await chooseFullInvoice(venue(), billId);
  return billId;
}

async function paymentRow(billId: string) {
  const rows = await paymentRows(venue(), billId);
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

/** The routes with Spain's simplified-invoice limit of €3,000. */
function withTicketLimit<T>(run: (app: Hono) => Promise<T>): Promise<T> {
  return withSimplifiedInvoiceLimit(venue(), "3000.00", run);
}

function readerCard(
  billId: string,
  amount: string,
  extra: Record<string, unknown> = {},
  app: Hono = venue().app,
  cookie: string = venue().cookie,
) {
  return send(app, cookie, "POST", `/api/working-orders/${billId}/payments`, {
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

describe("a payer's own receipt naming its own invoice", () => {
  it("a receipt chosen on a full-invoice bill stores no customer", async () => {
    const billId = await fullInvoiceBill("Tasting menu");

    const paid = await cash(billId, "30.00", { ownReceipt: true, invoice: { invoiceType: "F2" } });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await paymentRow(billId)).toMatchObject({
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

  it("a full invoice to Acme on a ticket bill stores Acme and its delivery with this device", async () => {
    const billId = await seated("Tasting menu");

    const paid = await cash(billId, "30.00", {
      ownReceipt: true,
      invoice: { invoiceType: "F1", recipient: ACME, delivery: { medium: "receipt" } },
    });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await paymentRow(billId)).toMatchObject({
      invoiceType: "F1",
      recipientTaxId: "12345678Z",
      recipientLegalName: "Acme Travel SL",
      recipientAddress: "2 Main Street, 08001 Barcelona, Barcelona",
      recipientCountryCode: "ES",
      recipientIdentifierType: null,
      recipientIdentifierCountryCode: null,
      invoiceDelivery: { medium: "receipt", deviceId: venue().deviceId },
    });
  });

  it("an invoice choice without the payer's own receipt is refused, writing nothing", async () => {
    const billId = await seated("Tasting menu");

    const paid = await cash(billId, "30.00", { invoice: { invoiceType: "F2" } });

    expect(paid.status).toBe(400);
    expect(paid.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "invoice" },
    });
    expect(await paymentRows(venue(), billId)).toEqual([]);
  });

  it("a full invoice whose customer has no name is refused, writing nothing", async () => {
    const billId = await seated("Tasting menu");

    const paid = await cash(billId, "30.00", {
      ownReceipt: true,
      invoice: { invoiceType: "F1", recipient: { ...ACME, legalName: " " } },
    });

    expect(paid.json).toMatchObject({
      code: "invoice.recipient_invalid",
      params: { field: "legalName" },
    });
    expect(await paymentRows(venue(), billId)).toEqual([]);
  });

  it("an emailed full invoice is refused while invoice email cannot be sent, writing nothing, and taken once it can", async () => {
    const billId = await seated("Tasting menu");
    const body = {
      ownReceipt: true,
      invoice: {
        invoiceType: "F1",
        recipient: ACME,
        delivery: { medium: "email", recipient: "acme@example.com" },
      },
    };

    const refused = await cash(billId, "30.00", body);

    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({ code: "invoice_delivery.email_unavailable" });
    expect(await paymentRows(venue(), billId)).toEqual([]);

    await inTx(venue(), (tx) => setReceiptContact(tx, "dining@example.test"));
    const paid = await cash(
      billId,
      "30.00",
      body,
      venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) }),
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect((await paymentRow(billId)).invoiceDelivery).toEqual({
      medium: "email",
      recipient: "acme@example.com",
      personId: venue().operatorId,
    });
  });

  it("an emailed full invoice's payment sent again answers as recorded while the mail settings cannot be read", async () => {
    const billId = await seated("Tasting menu");
    await inTx(venue(), (tx) => setReceiptContact(tx, "dining@example.test"));
    const body = {
      submissionId: randomUUID(),
      ownReceipt: true,
      invoice: {
        invoiceType: "F1",
        recipient: ACME,
        delivery: { medium: "email", recipient: "acme@example.com" },
      },
    };
    const first = await cash(
      billId,
      "30.00",
      body,
      venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) }),
    );
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const unreadable = vi.fn(() => Promise.reject(new Error("mail settings unreadable")));

    const again = await cash(
      billId,
      "30.00",
      body,
      venue().appWith({ invoiceEmailAvailable: unreadable }),
    );

    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(again.json).toEqual(withoutRefundNeeds(first.json));
    expect(unreadable).not.toHaveBeenCalled();
    expect(await paymentRows(venue(), billId)).toHaveLength(1);
  });

  it("the same submission sent again with another choice is refused as another request", async () => {
    const billId = await seated("Tasting menu");
    const submissionId = randomUUID();
    const toAcme = {
      submissionId,
      ownReceipt: true,
      invoice: { invoiceType: "F1", recipient: ACME },
    };
    expect((await cash(billId, "30.00", toAcme)).status).toBe(200);

    const changed = await cash(billId, "30.00", { ...toAcme, invoice: { invoiceType: "F2" } });

    expect(changed.json).toMatchObject({ code: "submission.id_reused" });
    expect(await paymentRows(venue(), billId)).toHaveLength(1);

    const again = await cash(billId, "30.00", toAcme);

    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(await paymentRows(venue(), billId)).toHaveLength(1);
  });

  it("a receipt for €3,500 on a €4,000 full-invoice bill is refused before any payment, in cash and on the reader", async () => {
    const billId = await fullInvoiceBill(
      ...Array<string>(33).fill("Tasting menu"),
      "Salad bowl",
      "Salad bowl",
    );
    const receipt = { ownReceipt: true, invoice: { invoiceType: "F2" } };

    const collects = venue().card.collectCalls.length;

    const [inCash, onReader] = await withTicketLimit(async (app) => [
      await cash(billId, "3500.00", receipt, app),
      await readerCard(billId, "3500.00", receipt, app),
    ]);

    expect(inCash.json).toMatchObject({ code: "sale.total_exceeds_simplified_limit" });
    expect(onReader.json).toMatchObject({ code: "sale.total_exceeds_simplified_limit" });
    expect(venue().card.collectCalls).toHaveLength(collects);
    expect(await paymentRows(venue(), billId)).toEqual([]);
  });

  it("a receipt for €3,500 that another reader's pending €500 would complete is refused before its row and its reader", async () => {
    const billId = await fullInvoiceBill(
      ...Array<string>(33).fill("Tasting menu"),
      "Salad bowl",
      "Salad bowl",
    );

    const { refused, collectsDuring, rowsDuring } = await withTicketLimit(async (app) => {
      const release = venue().card.holdNextCollect();
      const before = venue().card.collectCalls.length;
      const first = readerCard(billId, "500.00", {}, app);
      await vi.waitFor(() => expect(venue().card.collectCalls).toHaveLength(before + 1));
      const answer = await readerCard(
        billId,
        "3500.00",
        { ownReceipt: true, invoice: { invoiceType: "F2" } },
        app,
        venue().cookie2,
      );
      const seen = {
        refused: answer,
        collectsDuring: venue().card.collectCalls.slice(before),
        rowsDuring: await paymentRows(venue(), billId),
      };
      release();
      expect((await first).status).toBe(200);
      return seen;
    });

    expect(refused.json).toMatchObject({ code: "sale.total_exceeds_simplified_limit" });
    expect(collectsDuring.map((call) => call.readerRef)).toEqual(["reader-1"]);
    expect(rowsDuring).toMatchObject([{ applied: 50000, ownReceipt: false }]);
  });

  it("an own receipt for €3,500 naming no invoice on a €4,000 full-invoice bill is taken with the bill's full invoice", async () => {
    const billId = await fullInvoiceBill(
      ...Array<string>(33).fill("Tasting menu"),
      "Salad bowl",
      "Salad bowl",
    );

    const paid = await withTicketLimit((app) => cash(billId, "3500.00", { ownReceipt: true }, app));

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await paymentRow(billId)).toMatchObject({ invoiceType: "F1" });
  });

  it("a full invoice to Acme the payer names for €3,500 on a €4,000 full-invoice bill is taken", async () => {
    const billId = await fullInvoiceBill(
      ...Array<string>(33).fill("Tasting menu"),
      "Salad bowl",
      "Salad bowl",
    );

    const paid = await withTicketLimit((app) =>
      cash(
        billId,
        "3500.00",
        { ownReceipt: true, invoice: { invoiceType: "F1", recipient: ACME } },
        app,
      ),
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await paymentRow(billId)).toMatchObject({
      invoiceType: "F1",
      recipientTaxId: "12345678Z",
    });
  });

  it("an emailed full invoice to Acme whose email check fails is refused before any payment, in cash and on the reader", async () => {
    const billId = await seated("Tasting menu");
    await inTx(venue(), (tx) => setReceiptContact(tx, "dining@example.test"));
    const emailed = {
      ownReceipt: true,
      invoice: {
        invoiceType: "F1",
        recipient: ACME,
        delivery: { medium: "email", recipient: "acme@example.com" },
      },
    };
    const app = venue().appWith({
      invoiceEmailAvailable: () => Promise.reject(new Error("mail settings unreadable")),
    });
    const collects = venue().card.collectCalls.length;

    const inCash = await cash(billId, "30.00", emailed, app);
    const onReader = await readerCard(billId, "30.00", emailed, app);

    expect(inCash.status).toBe(500);
    expect(onReader.status).toBe(500);
    expect(venue().card.collectCalls).toHaveLength(collects);
    expect(await paymentRows(venue(), billId)).toEqual([]);
  });

  it("a resend of an emailed full invoice to Acme whose email check fails after the first send recorded the payment answers as the first did", async () => {
    const billId = await seated("Tasting menu");
    await inTx(venue(), (tx) => setReceiptContact(tx, "dining@example.test"));
    const body = {
      submissionId: randomUUID(),
      ownReceipt: true,
      invoice: {
        invoiceType: "F1",
        recipient: ACME,
        delivery: { medium: "email", recipient: "acme@example.com" },
      },
    };
    let entered!: () => void;
    const checking = new Promise<void>((resolve) => (entered = resolve));
    let fail!: (error: Error) => void;
    const checked = new Promise<boolean>((_, reject) => (fail = reject));
    const resend = cash(
      billId,
      "30.00",
      body,
      venue().appWith({
        invoiceEmailAvailable: () => {
          entered();
          return checked;
        },
      }),
    );
    let first: Awaited<ReturnType<typeof cash>>;
    try {
      await checking;
      first = await cash(
        billId,
        "30.00",
        body,
        venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) }),
      );
    } finally {
      fail(new Error("mail settings unreadable"));
    }

    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(await paymentRows(venue(), billId)).toHaveLength(1);
    const answer = await resend;
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toEqual(withoutRefundNeeds(first.json));
  });

  // Last in the file: it retires the venue's full series, which cannot be brought back.
  it("a full invoice to Acme is refused before any payment, in cash and on the reader, while the box has no full series, and taken once it has one", async () => {
    const billId = await seated("Tasting menu");
    const toAcme = { ownReceipt: true, invoice: { invoiceType: "F1", recipient: ACME } };
    const full = and(
      eq(invoiceSeries.nodeId, venue().cfg.nodeId),
      eq(invoiceSeries.purpose, "full"),
      isNull(invoiceSeries.retiredAt),
    );
    await venue().db.update(invoiceSeries).set({ retiredAt: new Date() }).where(full);
    const collects = venue().card.collectCalls.length;

    const inCash = await cash(billId, "30.00", toAcme);
    const onReader = await readerCard(billId, "30.00", toAcme);

    expect(inCash.json).toMatchObject({ code: "series.no_full_for_node" });
    expect(onReader.json).toMatchObject({ code: "series.no_full_for_node" });
    expect(venue().card.collectCalls).toHaveLength(collects);
    expect(await paymentRows(venue(), billId)).toEqual([]);

    await venue()
      .db.insert(invoiceSeries)
      .values({ nodeId: venue().cfg.nodeId, code: "FULL-AGAIN", purpose: "full" });
    const paid = await cash(billId, "30.00", toAcme);

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await paymentRow(billId)).toMatchObject({
      invoiceType: "F1",
      recipientTaxId: "12345678Z",
    });
  });
});
