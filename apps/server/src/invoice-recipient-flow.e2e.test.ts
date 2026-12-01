import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { invoiceSeries, sales, taxpayer, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { parked, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { offerProducts } from "./testing/zone-offers.js";
import { placeOrder, setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { createOpenOrder } from "./working-order-open.js";
import { readOrderRevision } from "./working-order-context.js";
import { selectOrderInvoice } from "./invoice-selection.js";
import { decimal, saleId as brandSaleId } from "@waitron/shared";
import { readPartyBills } from "./parties.js";
import { readOrderDetail } from "./orders-detail.js";
import { readInvoiceDocument } from "./invoice-document.js";
import { mountTillApi } from "./till-api.js";
import { observedPaymentSender } from "./testing/bill-payment-fixture.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { readReceiptIssuer } from "./receipt-issuer.js";
import type { InvoiceRecipient } from "./invoice-selection.js";

let venue: OrderVenue;
let walkupZone: string;
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await db.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street" });
    walkupZone = (
      await inTx(venue, (tx) =>
        offerProducts(tx, {
          zone: "counter",
          orderStart: "counter",
          paidWhen: "prepay",
        }),
      )
    ).zoneId;
  },
});
const foreign: InvoiceRecipient = {
  taxId: " Ab-09 /xy ",
  identifierType: "passport",
  identifierCountryCode: "FR",
  legalName: "Customer",
  countryCode: "ES",
  address: "2 Main Street, 28013 Madrid, Madrid",
};
const domestic: InvoiceRecipient = {
  taxId: "B12345674",
  legalName: "Customer",
  countryCode: "FR",
  address: "2 Main Street, Paris",
};
const cases = [
  { name: "foreign document, Spanish address", recipient: foreign },
  { name: "Spanish identifier, French address", recipient: domestic },
];

async function state() {
  return inTx(venue, async (tx) => ({
    series: await tx.select().from(invoiceSeries),
    rows: tx.all(
      sql`select (select count(*) from sales) sales, (select count(*) from verifactu_records) records, (select count(*) from tenders) tenders, (select count(*) from payments) payments, (select count(*) from bill_payments) billPayments, (select count(*) from drawer_opens) drawers, (select count(*) from print_jobs) jobs`,
    ),
  }));
}
async function saved(orderId: string, recipient: InvoiceRecipient) {
  const [row] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, orderId));
  expect(row).toMatchObject({
    recipientTaxId: recipient.taxId,
    recipientIdentifierType: recipient.identifierType ?? null,
    recipientIdentifierCountryCode: recipient.identifierCountryCode ?? null,
    recipientCountryCode: recipient.countryCode,
    recipientAddress: recipient.address,
  });
}
async function issued(orderId: string, recipient: InvoiceRecipient) {
  const [row] = await suite.db.select().from(sales).where(eq(sales.workingOrderId, orderId));
  const saleId = row!.id;
  expect(row).toMatchObject({
    counterpartyTaxId: recipient.taxId,
    counterpartyIdentifierType: recipient.identifierType ?? null,
    counterpartyIdentifierCountryCode: recipient.identifierCountryCode ?? null,
    counterpartyCountryCode: recipient.countryCode,
    counterpartyAddress: recipient.address,
  });
  const facts = await inTx(venue, async (tx) => ({
    replay: await readTransactionReceipt(venue.backend, tx, venue.cfg, saleId),
    document: await readInvoiceDocument(venue.backend, tx, venue.cfg, saleId),
    issuer: await readReceiptIssuer(venue.backend, tx, brandSaleId(row!.id)),
    detail: await readOrderDetail(tx, orderId, "all", false),
  }));
  expect(facts.replay.recipient).toEqual(recipient);
  expect(facts.document.result.recipient).toEqual(recipient);
  expect("recipient" in facts.issuer && facts.issuer.recipient).toEqual(recipient);
  expect(facts.detail.invoices[0]!.recipient).toEqual(recipient);
}
async function choose(id: string, recipient: InvoiceRecipient, revision?: number) {
  revision ??= await inTx(venue, (tx) => readOrderRevision(tx, id));
  return setOrderInvoiceChoice(suite.db, venue.backend, venue.cfg, id, {
    revision,
    invoiceType: "F1",
    recipient,
  });
}

describe.each(cases)("recipient flow: $name", ({ recipient }) => {
  it("stores a walk-up choice while a direct counter sale still refuses F1", async () => {
    const id = randomUUID();
    await inTx(venue, (tx) =>
      createOpenOrder(
        tx,
        venue.cfg,
        id,
        [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }],
        null,
        {
          zoneId: walkupZone,
          invoiceChoice: {
            invoiceType: "F1",
            recipient,
            recipientNameMaxLength: venue.backend.recipientNameMaxLength,
          },
        },
      ),
    );
    await saved(id, recipient);
    const selected = await inTx(venue, (tx) =>
      selectOrderInvoice(tx, venue.backend, venue.cfg, id, decimal("3.00")),
    );
    expect(selected.recipient).toEqual(recipient);
    const before = await state();
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments`,
      {
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "5.00",
        expectedEdit: null,
        basket: { zoneId: walkupZone, invoiceType: "F1", recipient, lines: [] },
      },
    );
    expect(answer).toEqual({
      status: 409,
      json: { code: "sale.full_invoice_unavailable", params: {} },
    });
    expect(await state()).toEqual(before);
  });
  it("issues one full invoice using the held order's saved identity after placement and cash payment", async () => {
    const id = await parked(venue, "Small beer");
    await choose(id, recipient);
    await saved(id, recipient);
    await placeOrder(
      {
        admission: testTradingAdmission(),
        db: suite.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      id,
      venue.operatorId,
    );
    await saved(id, recipient);
    const selected = await inTx(venue, (tx) =>
      selectOrderInvoice(tx, venue.backend, venue.cfg, id, decimal("3.00")),
    );
    expect(selected.recipient).toEqual(recipient);
    const before = await state();
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments`,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "5.00",
        applied: "3.00",
        tip: "0.00",
      },
    );
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      balance: { status: "settled", outstanding: "0.00" },
      invoice: { invoiceType: "F1", recipient },
    });
    await issued(id, recipient);
    const after = await state();
    const [counts] = before.rows as [
      { sales: number; records: number; tenders: number; billPayments: number },
    ];
    expect(after.rows).toMatchObject([
      {
        sales: counts.sales + 1,
        records: counts.records + 1,
        tenders: counts.tenders + 1,
        billPayments: counts.billPayments + 1,
      },
    ]);
  });
  it("keeps party bill reads and payment completion on the same identity", async () => {
    const party = await seatedWith(venue, "Small beer");
    await choose(party.tabId, recipient);
    const bills = await inTx(venue, (tx) => readPartyBills(tx, party.partyId));
    expect(bills.find((b) => b.workingOrderId === party.tabId)!.recipient).toEqual(recipient);
    const request = {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "3.00",
      method: "cash",
      tendered: "3.00",
      applied: "3.00",
      tip: "0.00",
    };
    const path = `/api/working-orders/${party.tabId}/payments`;
    const first = await send(venue.app, venue.cookie, "POST", path, request);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const invoice = first.json.invoice as { saleId: string; recipient: InvoiceRecipient };
    expect(invoice.recipient).toEqual(recipient);
    await issued(party.tabId, recipient);
    const before = await state();
    const replay = await send(venue.app, venue.cookie, "POST", path, request);
    expect(replay.status).toBe(200);
    expect((replay.json.invoice as { recipient: InvoiceRecipient }).recipient).toEqual(recipient);
    expect(await state()).toEqual(before);
  });
});
it("pays a walk-up parked over the limit with its customer, without a basket, as one full invoice", async () => {
  const limited = new Hono();
  mountTillApi(
    limited,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      backend: venue.backend,
      clock: venue.clock,
      cfg: { ...venue.cfg, simplifiedInvoiceLimit: decimal("2.00") },
      secureCookies: false,
      venueLocale: "es-ES",
      pool: venue.pool,
    },
    () => {},
  );
  const sendLimited = observedPaymentSender(() => suite.db, send);
  const park = (id: string, invoiceChoice?: unknown) =>
    sendLimited(limited, venue.cookie, "POST", "/api/working-orders", {
      dining: "eat_in",
      id,
      lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }],
      zoneId: walkupZone,
      ...(invoiceChoice === undefined ? {} : { invoiceChoice }),
    });
  expect((await park(randomUUID())).json.code).toBe("sale.total_exceeds_simplified_limit");

  const id = randomUUID();
  const parkedOver = await park(id, { invoiceType: "F1", recipient: domestic });
  expect(parkedOver.status, JSON.stringify(parkedOver.json)).toBe(200);
  await saved(id, domestic);
  const before = await state();
  const pay = (extra: Record<string, unknown>) =>
    sendLimited(limited, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "5.00",
      ...extra,
    });
  expect(await pay({ dining: "eat_in", basket: { zoneId: walkupZone, lines: [] } })).toEqual({
    status: 409,
    json: { code: "sale.full_invoice_unavailable", params: {} },
  });
  expect(await state()).toEqual(before);

  const paid = await pay({ applied: "3.00", tip: "0.00" });
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  expect(paid.json).toMatchObject({
    balance: { status: "settled", outstanding: "0.00" },
    invoice: { invoiceType: "F1", recipient: domestic },
  });
  await issued(id, domestic);
  const [counts] = before.rows as [{ sales: number; records: number }];
  expect((await state()).rows).toMatchObject([
    { sales: counts.sales + 1, records: counts.records + 1 },
  ]);
});
it("revisions distinguish an identity-only edit and F2 clears both metadata fields", async () => {
  const id = await parked(venue, "Small beer");
  const first = await choose(id, foreign);
  const second = await choose(
    id,
    { ...foreign, identifierType: "residence-country-id", identifierCountryCode: "GB" },
    first,
  );
  expect(second).toBe(first + 1);
  await saved(id, {
    ...foreign,
    identifierType: "residence-country-id",
    identifierCountryCode: "GB",
  });
  const before = await state();
  await expect(choose(id, foreign, first)).rejects.toMatchObject({
    code: "working_order.out_of_date",
  });
  expect(await state()).toEqual(before);
  await setOrderInvoiceChoice(suite.db, venue.backend, venue.cfg, id, {
    revision: second,
    invoiceType: "F2",
    recipient: null,
  });
  const [row] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, id));
  expect(row).toMatchObject({
    invoiceType: "F2",
    recipientTaxId: null,
    recipientIdentifierType: null,
    recipientIdentifierCountryCode: null,
  });
});
it("refuses missing identity on a saved choice before numbering, provider or drawer changes", async () => {
  const id = await parked(venue, "Small beer");
  const before = await state();
  const answer = await send(
    venue.app,
    venue.cookie,
    "PUT",
    `/api/working-orders/${id}/invoice-choice`,
    { revision: 0, expectedEdit: null, invoiceType: "F1", recipient: { ...foreign, taxId: " " } },
  );
  expect(answer).toEqual({
    status: 400,
    json: { code: "invoice.recipient_invalid", params: { field: "taxId" } },
  });
  expect(await state()).toEqual(before);
});

it.each(["cash", "manual", "reader"] as const)(
  "refuses a missing saved identifier before %s payment work",
  async (method) => {
    const party = await seatedWith(venue, "Small beer");
    await choose(party.tabId, domestic);
    await suite.db
      .update(workingOrders)
      .set({ recipientTaxId: null })
      .where(eq(workingOrders.id, party.tabId));
    const before = await state();
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "3.00",
        method: method === "cash" ? "cash" : "card",
        ...(method === "cash"
          ? { tendered: "3.00" }
          : { entry: method, ...(method === "manual" ? { externalRef: "refusal-test" } : {}) }),
        applied: "3.00",
        tip: "0.00",
      },
    );
    expect(answer).toEqual({
      status: 400,
      json: { code: "invoice.recipient_invalid", params: { field: "taxId" } },
    });
    expect(await state()).toEqual(before);
  },
);
