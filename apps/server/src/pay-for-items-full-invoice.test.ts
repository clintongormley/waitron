import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { taxpayer, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  correctiveRecordsOf,
  filedInvoiceOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { centsToDecimal, decimal } from "@waitron/shared";
import type { Hono } from "hono";
import { readBillEditState } from "./bill-editing.js";
import { chooseFullInvoice, CUSTOMER_TAX_ID } from "./testing/full-invoice-give-back.js";
import { inTx, seatedWith, send, statusOf, type Answer } from "./testing/bill-venue.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      await offerProducts(tx, { zone: "tables" });
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    });
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

type Party = { partyId: string; tabId: string };

const OTHER = {
  taxId: "12345678Z",
  legalName: "Lighthouse Catering",
  address: "9 Quay Road, 28013 Madrid, Madrid",
  countryCode: "ES",
};

/** A party's dishes printed as a full invoice naming Harbour Foods. */
async function printedFull(...names: string[]): Promise<Party> {
  const party = await seatedWith(venue, ...names);
  await chooseFullInvoice(venue, party.tabId);
  await fixture.printed(venue, party);
  return party;
}

async function dishOf(billId: string, name: string) {
  return (await fixture.dishesOf(venue, billId)).find((line) => line.name === name)!;
}

/** What the till sends to pay for the bill's `name`, at its price. */
async function itemBody(
  party: Party,
  billId: string,
  name: string,
  extra: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const dish = await dishOf(billId, name);
  const price = centsToDecimal(dish.lineTotal);
  return {
    submissionId: randomUUID(),
    picks: [{ lineId: dish.id }],
    partyId: party.partyId,
    expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    method: "cash",
    applied: price,
    tendered: price,
    tip: "0.00",
    ...extra,
  };
}

function payItems(billId: string, body: unknown, app: Hono = venue.app): Promise<Answer> {
  return send(app, venue.cookie, "POST", `/api/working-orders/${billId}/item-payments`, body);
}

function previewItems(billId: string, body: unknown, app: Hono = venue.app): Promise<Answer> {
  return send(
    app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/item-payments/preview`,
    body,
  );
}

/** The ticket the bill issued: its customer and the kind it was filed as. */
async function ticketOf(billId: string) {
  const sold = await fixture.invoiceOf(venue, billId);
  return { taxId: sold.counterpartyTaxId, kind: filedInvoiceOf(venue.db, sold.id).kind };
}

/** The routes with a simplified-invoice limit of `limit`. */
async function withReceiptLimit<T>(limit: string, run: (app: Hono) => Promise<T>): Promise<T> {
  const before = venue.cfg.simplifiedInvoiceLimit;
  venue.cfg.simplifiedInvoiceLimit = decimal(limit);
  try {
    return await run(venue.appWith({}));
  } finally {
    venue.cfg.simplifiedInvoiceLimit = before;
  }
}

describe("Pay for items on a printed full invoice", () => {
  it("reopens the bill with an R4 to zero and issues a full invoice to the same customer", async () => {
    const party = await printedFull("Tarta", "House salad");
    const invoice = await fixture.invoiceOf(venue, party.tabId);

    const paid = await payItems(party.tabId, await itemBody(party, party.tabId, "House salad"));

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(correctiveRecordsOf(venue.db, invoice.id)).toEqual([
      {
        type: "R4",
        by: "differences",
        purpose: "full_corrective",
        customer: CUSTOMER_TAX_ID,
        total: -invoice.total,
      },
    ]);
    expect(await ticketOf(paid.json.billId as string)).toEqual({
      taxId: CUSTOMER_TAX_ID,
      kind: "F1",
    });
  });

  it("with a receipt asked for, the person paid out gets a receipt", async () => {
    const party = await printedFull("Tarta", "House salad");

    const paid = await payItems(
      party.tabId,
      await itemBody(party, party.tabId, "House salad", { invoice: { invoiceType: "F2" } }),
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await ticketOf(paid.json.billId as string)).toEqual({ taxId: null, kind: "F2" });
  });

  it("with another customer, the full invoice names that customer", async () => {
    const party = await printedFull("Tarta", "House salad");

    const paid = await payItems(
      party.tabId,
      await itemBody(party, party.tabId, "House salad", {
        invoice: { invoiceType: "F1", recipient: OTHER },
      }),
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await ticketOf(paid.json.billId as string)).toEqual({ taxId: OTHER.taxId, kind: "F1" });
  });

  it("on a bill reopened from a printed full invoice the choice is taken too", async () => {
    const party = await printedFull("Tarta", "House salad");
    const reopened = await fixture.split(venue, party.tabId, venue.cookie);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const billId = reopened.json.billId as string;

    const paid = await payItems(
      billId,
      await itemBody(party, billId, "House salad", { invoice: { invoiceType: "F2" } }),
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await ticketOf(paid.json.billId as string)).toEqual({ taxId: null, kind: "F2" });
  });

  it("refuses a choice on an ordinary open bill, even one set for a full invoice", async () => {
    const party = await seatedWith(venue, "Tarta", "House salad");
    await chooseFullInvoice(venue, party.tabId);
    const before = fixture.written(venue);

    const paid = await payItems(
      party.tabId,
      await itemBody(party, party.tabId, "House salad", { invoice: { invoiceType: "F2" } }),
    );

    expect({ status: paid.status, json: paid.json }).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "invoice" } },
    });
    expect(fixture.written(venue)).toEqual(before);
    expect(await statusOf(venue, party.tabId)).toBe("open");
  });

  it("refuses a choice on a printed receipt, on a bill reopened from one and on its preview, writing nothing", async () => {
    const party = await seatedWith(venue, "Tarta", "House salad");
    await fixture.printed(venue, party);
    const choice = { invoice: { invoiceType: "F1", recipient: OTHER } };
    const refusedAsInvalid = (answer: Answer) =>
      expect({ status: answer.status, json: answer.json }).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "invoice" } },
      });

    const onReceipt = await fixture.expectRefused(
      venue,
      party.tabId,
      async () => payItems(party.tabId, await itemBody(party, party.tabId, "House salad", choice)),
      { status: 400, code: "management.request_invalid" },
    );
    refusedAsInvalid(onReceipt);

    const reopened = await fixture.split(venue, party.tabId, venue.cookie);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const billId = reopened.json.billId as string;
    const before = fixture.written(venue);

    refusedAsInvalid(
      await previewItems(billId, await itemBody(party, billId, "House salad", choice)),
    );
    refusedAsInvalid(await payItems(billId, await itemBody(party, billId, "House salad", choice)));

    expect(fixture.written(venue)).toEqual(before);
    expect(await statusOf(venue, billId)).toBe("open");
  });

  it("an invalid customer moves nothing and asks the reader for no card", async () => {
    const party = await printedFull("Tarta", "House salad");
    const collect = vi.spyOn(venue.card, "collect");

    await fixture.expectRefused(
      venue,
      party.tabId,
      async () =>
        payItems(
          party.tabId,
          await itemBody(party, party.tabId, "House salad", {
            method: "card",
            entry: "reader",
            tendered: undefined,
            invoice: { invoiceType: "F1", recipient: { ...OTHER, legalName: " " } },
          }),
        ),
      { status: 400, code: "invoice.recipient_invalid" },
    );
    expect(collect).not.toHaveBeenCalled();
    expect(
      await venue.db
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(eq(workingOrders.reopenedFrom, party.tabId)),
    ).toEqual([]);
    collect.mockRestore();
  });

  it("a resend of the same submission with another choice is refused", async () => {
    const party = await printedFull("Tarta", "House salad");
    const body = await itemBody(party, party.tabId, "House salad");
    const first = await payItems(party.tabId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);

    const again = await payItems(party.tabId, { ...body, invoice: { invoiceType: "F2" } });

    expect({ status: again.status, code: again.json.code }).toEqual({
      status: 409,
      code: "submission.id_reused",
    });
  });

  it("a receipt over the simplified-invoice limit is refused, by the preview too, as a receipt payment is", async () => {
    const party = await printedFull("Tarta", "House salad");
    const receipt = { invoice: { invoiceType: "F2" } };

    await withReceiptLimit("10.00", async (app) => {
      const previewed = await previewItems(
        party.tabId,
        await itemBody(party, party.tabId, "House salad", receipt),
        app,
      );
      expect({ status: previewed.status, code: previewed.json.code }).toEqual({
        status: 409,
        code: "sale.total_exceeds_simplified_limit",
      });
      await fixture.expectRefused(
        venue,
        party.tabId,
        async () =>
          payItems(party.tabId, await itemBody(party, party.tabId, "House salad", receipt), app),
        { status: 409, code: "sale.total_exceeds_simplified_limit" },
      );
      const asFull = await payItems(
        party.tabId,
        await itemBody(party, party.tabId, "House salad"),
        app,
      );
      expect(asFull.status, JSON.stringify(asFull.json)).toBe(200);
    });
  });
});
