import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { listOutstandingSales } from "@waitron/core";
import {
  deviceProfiles,
  devices,
  invoiceDeliveries,
  refunds,
  saleLines,
  saleReissues,
  sales,
  taxpayer,
} from "@waitron/db";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { openFilingCase } from "@waitron/fiscal-verifactu/src/filing-cases.js";
import { readFilingOverview } from "@waitron/fiscal-verifactu/src/filing-overview.js";
import { putRightFor } from "@waitron/fiscal-verifactu/src/put-right.js";
import { verifactuRecords } from "@waitron/fiscal-verifactu/src/schema/verifactu-records.js";
import {
  correctiveRecordsOf,
  filedInvoiceOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeTopSellers, computeVatReturn } from "@waitron/reporting";
import { decimal, saleId as brandSaleId } from "@waitron/shared";
import type { Hono } from "hono";
import { readInvoiceTyping } from "./invoice-typing.js";
import { listOrders } from "./orders-list.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { printed } from "./testing/split-after-print-fixture.js";

// A paid full invoice to Harbour Foods is moved to Lighthouse Supplies in the next quarter.
const MOVED_AT = "2027-01-05T10:00:00.000Z";

let venue: BillVenue;
let adminCookie: string;
let officeId: string;
let later: Hono;

const HARBOUR = {
  taxId: fixture.CUSTOMER_TAX_ID,
  legalName: "Harbour Foods",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const LIGHTHOUSE = {
  taxId: "A58818501",
  legalName: "Lighthouse Supplies SA",
  address: "9 Quay Street, 08001 Barcelona, Barcelona",
  countryCode: "ES",
};

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      adminCookie = await fixture.adminTillCookie(tx, venue);
      officeId = await insertA4Printer(tx, { name: "Office", host: "10.0.0.9" });
      await fixture.setReceiptContact(tx, "dining@example.test");
      for (const profile of await tx.select().from(deviceProfiles))
        await tx
          .update(deviceProfiles)
          .set({ capabilities: [...(profile.capabilities as string[]), "print-receipt"] })
          .where(eq(deviceProfiles.id, profile.id));
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId, receipt: devices.receiptPrinterId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId));
      await setPrinterListsForTest(tx, device!.profileId, {
        invoice: { ids: [officeId, device!.receipt!], defaultId: null },
      });
    });
    later = venue.appAt(clockAtIso(MOVED_AT));
  },
});

const change = (saleId: string, body: Record<string, unknown>, app = later) =>
  send(app, adminCookie, "POST", `/api/transactions/${saleId}/customer-change`, body);

const toLighthouse = () => ({
  submissionId: randomUUID(),
  recipient: LIGHTHOUSE,
  correctiveDelivery: { medium: "print", printerId: officeId },
});

/** Everything a refused move must leave as it was. */
const written = () =>
  venue.db.all<{ sales: number; records: number; links: number; deliveries: number }>(sql`select
    (select count(*) from sales) as sales,
    (select count(*) from verifactu_records) as records,
    (select count(*) from sale_reissues) as links,
    (select count(*) from invoice_deliveries) as deliveries`)[0]!;

async function linkOf(originalSaleId: string) {
  const [link] = await venue.db
    .select()
    .from(saleReissues)
    .where(eq(saleReissues.originalSaleId, originalSaleId));
  return link!;
}

const linesOf = (saleId: string) =>
  venue.db
    .select({
      name: saleLines.name,
      quantity: saleLines.quantity,
      lineTotal: saleLines.lineTotal,
      vatRate: saleLines.vatRate,
    })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);

const deliveriesOf = (saleId: string) =>
  venue.db
    .select({ medium: invoiceDeliveries.medium, printerId: invoiceDeliveries.printerId })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));

/** Gives `amount` back in cash as goodwill on `saleId`, at the move's clock. */
async function goodwillBack(saleId: string, amount: string, app = later): Promise<void> {
  const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
  const body = await fixture.giveBackBody(
    venue,
    adminCookie,
    saleId,
    fixture.ask("goodwill", amount),
    reason!.id,
    app,
  );
  const given = await send(app, adminCookie, "POST", `/api/transactions/${saleId}/give-back`, body);
  expect(given.status, JSON.stringify(given.json)).toBe(200);
}

/** A paid full invoice to Harbour Foods for €37.00, moved to Lighthouse Supplies. */
async function moved() {
  const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
  const answer = await change(saleId, toLighthouse());
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return { saleId, answer, ...(await linkOf(saleId)) };
}

describe("POST /api/transactions/:saleId/customer-change to another customer", () => {
  it("files an R4 credit to zero naming the old customer and an F1 to the new one on the old day, moving no money", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    const [device] = await venue.db
      .select({ receipt: devices.receiptPrinterId })
      .from(devices)
      .where(eq(devices.id, venue.deviceId));

    const answer = await change(saleId, {
      ...toLighthouse(),
      correctiveDelivery: { medium: "print", printerId: device!.receipt! },
    });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { creditSaleId, invoiceSaleId } = await linkOf(saleId);
    expect(answer.json).toEqual({
      kind: "reissued",
      corrective: {
        number: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(creditSaleId))),
        customer: HARBOUR.legalName,
        sent: expect.objectContaining({ medium: "a4" }),
      },
      invoice: {
        number: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(invoiceSaleId))),
        customer: LIGHTHOUSE.legalName,
        sent: expect.objectContaining({ medium: "receipt" }),
      },
    });
    expect(correctiveRecordsOf(venue.db, saleId)).toEqual([
      {
        type: "R4",
        by: "differences",
        purpose: "full_corrective",
        customer: HARBOUR.taxId,
        total: -3700,
      },
    ]);
    const original = filedInvoiceOf(venue.db, saleId);
    expect(filedInvoiceOf(venue.db, invoiceSaleId)).toMatchObject({
      kind: "F1",
      correctionKind: null,
      corrects: [],
      total: "37.00",
      vatTotal: original.vatTotal,
      breakdown: original.breakdown,
      issuedOn: "05-01-2027",
      operationDate: original.issuedOn,
    });
    expect(await linesOf(invoiceSaleId)).toEqual(await linesOf(saleId));
    const [invoice] = await venue.db.select().from(sales).where(eq(sales.id, invoiceSaleId));
    expect(invoice).toMatchObject({ counterpartyTaxId: LIGHTHOUSE.taxId });
    expect(await deliveriesOf(creditSaleId)).toEqual([{ medium: "a4", printerId: officeId }]);
    expect((await deliveriesOf(invoiceSaleId)).map((row) => row.medium)).toEqual(["receipt"]);

    const tenders = venue.db.all<{ saleId: string }>(
      sql`select sale_id as saleId from tenders where sale_id in (${saleId}, ${creditSaleId}, ${invoiceSaleId})`,
    );
    expect(tenders.every((row) => row.saleId === saleId)).toBe(true);
    const outstanding = await inTx(venue, (tx) => listOutstandingSales(tx));
    expect(outstanding.map((row) => row.saleId)).not.toContain(invoiceSaleId);
    expect(outstanding.map((row) => row.saleId)).not.toContain(creditSaleId);
    const unpaid = await inTx(venue, (tx) =>
      listOrders(tx, {
        status: "unpaid",
        dates: "any",
        credited: false,
        limit: 500,
        scope: "all",
      }),
    );
    expect(unpaid.rows.map((row) => row.id)).not.toContain(invoiceSaleId);
    expect(unpaid.rows.map((row) => row.id)).not.toContain(creditSaleId);
  });

  it("prints and files the new F1 as an ordinary full invoice, never as made from a receipt", async () => {
    const { creditSaleId, invoiceSaleId } = await moved();

    const typing = await inTx(venue, async (tx) => {
      const [row] = await tx.select().from(sales).where(eq(sales.id, invoiceSaleId));
      return readInvoiceTyping(tx, row!);
    });
    expect(typing).toMatchObject({ invoiceType: "F1" });
    expect(typing.replaces).toBeUndefined();

    const cases = await inTx(venue, async (tx) => {
      const ids = [];
      for (const saleId of [creditSaleId, invoiceSaleId]) {
        await refusedByAeat(tx, saleId, "1112");
        const [record] = await tx
          .select({ id: verifactuRecords.id })
          .from(verifactuRecords)
          .where(eq(verifactuRecords.saleId, saleId));
        await openFilingCase(tx, {
          registroId: record!.id,
          cause: "fiscal.registro_rechazado",
          evidence: { codigo: 1112, mensaje: null, csv: null },
          now: new Date(MOVED_AT),
        });
        ids.push(record!.id);
      }
      const overview = await readFilingOverview(tx, { nodeId: venue.cfg.nodeId, limit: null });
      return ids.map((id) => overview.cases.find((each) => each.registroId === id)!);
    });
    expect(cases.map((each) => each.creditOf)).toEqual([null, null]);
    expect(cases.map((each) => each.madeFromReceipt)).toEqual([null, null]);
    expect(putRightFor(cases[1]!)).toEqual({ kind: "replacement-invoice" });
  });

  it("gives money back opened from the old F1 against the new F1, paying back the old F1's tender", async () => {
    const { saleId, invoiceSaleId } = await moved();

    await goodwillBack(saleId, "5.00");

    const correctives = await venue.db
      .select({ total: sales.total, customer: sales.counterpartyTaxId })
      .from(sales)
      .where(eq(sales.correctsSaleId, invoiceSaleId));
    expect(correctives).toEqual([{ total: -500, customer: LIGHTHOUSE.taxId }]);
    const paidBack = await venue.db
      .select({ saleId: refunds.saleId, tenderId: refunds.tenderId, amount: refunds.appliedAmount })
      .from(refunds)
      .where(eq(refunds.saleId, saleId));
    expect(paidBack).toEqual([
      { saleId, tenderId: fixture.tenderOf(venue, saleId, "cash"), amount: 500 },
    ]);
  });

  it("credits a restated F1 at its restated figures, and the new F1 carries what is left", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await goodwillBack(saleId, "5.00", venue.app);
    expect(correctiveRecordsOf(venue.db, saleId)).toEqual([fixture.restatedR1(-500)]);

    const answer = await change(saleId, toLighthouse());

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { creditSaleId, invoiceSaleId } = await linkOf(saleId);
    const totals = await venue.db
      .select({ id: sales.id, total: sales.total })
      .from(sales)
      .where(sql`${sales.id} in (${creditSaleId}, ${invoiceSaleId})`);
    expect(Object.fromEntries(totals.map((row) => [row.id, row.total]))).toEqual({
      [creditSaleId]: -3200,
      [invoiceSaleId]: 3200,
    });
    expect(filedInvoiceOf(venue.db, invoiceSaleId).total).toBe("32.00");
  });

  it("keeps the VAT in the old quarter once, nets the new quarter to zero and counts each dish once", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const figures = () =>
      inTx(venue, async (tx) => ({
        fourth: await computeVatReturn(tx, { year: 2026, period: { kind: "quarter", quarter: 4 } }),
        first: await computeVatReturn(tx, { year: 2027, period: { kind: "quarter", quarter: 1 } }),
        dishes: await computeTopSellers(tx, {
          fromBusinessDay: "2026-10-01",
          toBusinessDay: "2027-03-31",
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
          cutoverChanges: [],
          limit: 50,
        }),
      }));
    const before = await figures();

    expect((await change(saleId, toLighthouse())).status).toBe(200);

    const after = await figures();
    expect(after.fourth.baseTotal).toEqual(before.fourth.baseTotal);
    expect(after.fourth.taxTotal).toEqual(before.fourth.taxTotal);
    expect(after.first.baseTotal).toEqual(decimal("0.00"));
    expect(after.first.taxTotal).toEqual(decimal("0.00"));
    expect(after.dishes).toEqual(before.dishes);
  });

  it("refuses moving the new F1, or the old F1 again, writing nothing", async () => {
    const { saleId, invoiceSaleId } = await moved();
    const before = written();

    for (const id of [invoiceSaleId, saleId])
      expect(await change(id, { submissionId: randomUUID(), recipient: HARBOUR })).toEqual({
        status: 409,
        json: {
          code: "sale.reissue_not_admitted",
          params: { saleId: id, reason: "already_moved" },
        },
      });
    expect(written()).toEqual(before);
  });

  it("refuses an F1 not paid yet, writing nothing", async () => {
    const party = await seatedWith(venue, "Steak");
    await fixture.chooseFullInvoice(venue, party.tabId);
    await printed(venue, party);
    const saleId = await fixture.saleOf(venue, party.tabId);
    const before = written();

    expect(await change(saleId, toLighthouse())).toEqual({
      status: 409,
      json: { code: "customer_change.reopen_first", params: { saleId } },
    });
    expect(written()).toEqual(before);
  });

  it("answers a resend as the first and files nothing more; another body under its id is refused", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = toLighthouse();
    const first = await change(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const before = written();

    expect(await change(saleId, body)).toEqual(first);
    expect(written()).toEqual(before);
    expect(
      await change(saleId, { ...body, recipient: { ...LIGHTHOUSE, legalName: "Lighthouse SA" } }),
    ).toMatchObject({ status: 409, json: { code: "submission.id_reused" } });
    expect(written()).toEqual(before);
  });
});
