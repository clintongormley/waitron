import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { sales, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { readReceiptEmailDocument, readInvoiceDocument } from "./invoice-document.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import { createTable } from "./testing/live-table.js";
import { openPartyTab } from "./testing/serve-line.js";
import { reissue, seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { tillReceiptPreview } from "./till-receipt-preview.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import "./errors.js";

let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
  },
});

function paper(saleId: string) {
  return inTx(venue, (tx) => readTransactionReceipt(venue.backend, tx, venue.cfg, saleId));
}

function a4(saleId: string) {
  return inTx(venue, async (tx) => readInvoiceDocument(venue.backend, tx, venue.cfg, saleId));
}

function email(saleId: string) {
  return inTx(venue, async (tx) => readReceiptEmailDocument(venue.backend, tx, venue.cfg, saleId));
}

/** The receipt paper's printed text, as the till's preview draws it. */
async function printedText(saleId: string): Promise<string> {
  const ticket = await paper(saleId);
  const preview = await inTx(venue, (tx) => tillReceiptPreview(tx, saleId, ticket, false));
  return JSON.stringify(preview.receiptPreview);
}

function paymentsOf(document: { tender: unknown; payments?: unknown; owed?: unknown }) {
  return { tender: document.tender, payments: document.payments, owed: document.owed };
}

it("a full invoice made from a card receipt prints the receipt's card payment and owes nothing", async () => {
  const party = await seatedWith(venue, "Small beer");
  const swap = await seedReissuedReceipt(venue, party.tabId);
  const receipt = paymentsOf(await paper(swap.receipt.saleId));
  expect(receipt.tender).toMatchObject({ method: "card", charged: "9.00" });

  expect(paymentsOf(await paper(swap.fullInvoice.saleId))).toEqual(receipt);
  expect(paymentsOf((await a4(swap.fullInvoice.saleId)).result)).toEqual(receipt);
  expect(paymentsOf((await email(swap.fullInvoice.saleId)).result)).toEqual(receipt);
});

it("the credit cancelling a receipt prints no payment, nothing owed and no price each", async () => {
  const party = await seatedWith(venue, "Small beer");
  const swap = await seedReissuedReceipt(venue, party.tabId);
  const none = { tender: { method: "unpaid" }, payments: undefined, owed: undefined };

  expect(paymentsOf(await paper(swap.credit.saleId))).toEqual(none);
  const emailed = await email(swap.credit.saleId);
  expect(paymentsOf(emailed.result)).toEqual(none);
  expect(emailed.deferredPayment).toBeUndefined();
});

/** A bill of Seafood rice and two Steaks (85.00) paid 25.00 by hand-keyed card, then 60.00 cash
 * from 65.00. */
async function paidByCardAndCash(): Promise<string> {
  const billId = await inTx(venue, async (tx) => {
    const table = await createTable(tx, { label: `M-${randomUUID()}`, zoneId: venue.zoneId });
    const lines = [
      { menuItemId: venue.offerFor("Seafood rice"), quantity: "1" },
      { menuItemId: venue.offerFor("Steak"), quantity: "2" },
    ];
    return (await openPartyTab(tx, venue.cfg, { tableId: table.id, lines })).tabId;
  });
  const pay = (body: Record<string, string>) =>
    send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      tip: "0.00",
      ...body,
    });
  const card = await pay({
    method: "card",
    entry: "manual",
    externalRef: "OP-12",
    amount: "25.00",
    applied: "25.00",
  });
  expect(card.status, JSON.stringify(card)).toBe(200);
  const cash = await pay({ method: "cash", amount: "60.00", tendered: "65.00", applied: "60.00" });
  expect(cash.status, JSON.stringify(cash)).toBe(200);
  const [sale] = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale!.id;
}

it("a full invoice made from a receipt paid by card and cash prints both payments", async () => {
  const receiptId = await paidByCardAndCash();
  const receipt = paymentsOf(await paper(receiptId));
  expect(receipt.payments).toMatchObject([
    { method: "card", amount: "25.00" },
    { method: "cash", amount: "60.00", tendered: "65.00", change: "5.00" },
  ]);
  expect(receipt.owed).toBeUndefined();

  const { invoiceSaleId } = await reissue(venue, brandSaleId(receiptId));
  expect(paymentsOf(await paper(invoiceSaleId))).toEqual(receipt);
  expect(paymentsOf((await a4(invoiceSaleId)).result)).toEqual(receipt);
});

it("the credit of a receipt that printed a price each prints none", async () => {
  const receiptId = await paidByCardAndCash();
  const { creditSaleId } = await reissue(venue, brandSaleId(receiptId));
  const each = venue.cfg.locale.startsWith("es") ? "por unidad" : "each";
  expect(await printedText(receiptId)).toContain(each);

  const credit = await printedText(creditSaleId);
  expect(credit).toContain("-50,00");
  expect(credit).not.toContain(each);
});

it("a full invoice made from a receipt with a refunded payment prints the refund and owes nothing", async () => {
  const billId = await inTx(venue, async (tx) => {
    const table = await createTable(tx, { label: `M-${randomUUID()}`, zoneId: venue.zoneId });
    const lines = [{ menuItemId: venue.offerFor("Seafood rice"), quantity: "1" }];
    return (await openPartyTab(tx, venue.cfg, { tableId: table.id, lines })).tabId;
  });
  const path = `/api/working-orders/${billId}/payments`;
  const pay = (body: Record<string, string>) =>
    send(venue.app, venue.cookie, "POST", path, {
      submissionId: randomUUID(),
      kind: "contribution",
      tip: "0.00",
      ...body,
    });
  const cash = await pay({ method: "cash", amount: "25.00", tendered: "25.00", applied: "25.00" });
  expect(cash.status, JSON.stringify(cash)).toBe(200);
  const refund = await send(
    venue.app,
    venue.cookie,
    "POST",
    `${path}/${(cash.json.payment as { id: string }).id}/refunds`,
    {
      submissionId: randomUUID(),
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Returned",
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(refund.status, JSON.stringify(refund)).toBe(200);
  const card = await pay({
    method: "card",
    entry: "manual",
    externalRef: "OP-12",
    amount: "15.00",
    applied: "15.00",
  });
  expect(card.status, JSON.stringify(card)).toBe(200);
  const [sale] = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  const receipt = paymentsOf(await paper(sale!.id));
  expect(receipt.payments).toMatchObject([
    { method: "cash", amount: "20.00", refunds: [{ amount: "5.00", tip: "0.00" }] },
    { method: "card", amount: "15.00", refunds: [] },
  ]);
  expect(receipt.owed).toBeUndefined();

  const { invoiceSaleId } = await reissue(venue, brandSaleId(sale!.id));
  expect(paymentsOf(await paper(invoiceSaleId))).toEqual(receipt);
  expect(paymentsOf((await a4(invoiceSaleId)).result)).toEqual(receipt);
});
