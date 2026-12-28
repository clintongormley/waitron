import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { listOutstandingSales } from "@waitron/core";
import {
  deviceProfiles,
  devices,
  invoiceDeliveries,
  printJobs,
  printers,
  refunds,
  saleLines,
  saleReissues,
  sales,
  taxpayer,
} from "@waitron/db";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { putRightFor } from "@waitron/fiscal-verifactu/src/put-right.js";
import {
  chainPlaceOf,
  correctiveRecipientsOf,
  correctiveRecordsOf,
  filedInvoiceOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { refusedCaseOf } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { readPrinterEquipment } from "@waitron/layouts";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeTopSellers, computeVatReturn, vatMovements } from "@waitron/reporting";
import { decimal, saleId as brandSaleId } from "@waitron/shared";
import type { Hono } from "hono";
import { readInvoiceTyping } from "./invoice-typing.js";
import { invoiceDeliveryAlertSource } from "./alert-sources.js";
import { correctCustomer } from "./testing/customer-fix.js";
import {
  adminSessionOf,
  openedCorrection,
  previewedSplit,
  seedFullInvoiceCorrection,
} from "./testing/invoice-correction.js";
import { listOrders } from "./orders-list.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { inTx, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { addPrintAgent, printNextJob } from "./testing/venue-printing.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";

vi.mock("@waitron/layouts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/layouts")>();
  return { ...actual, readPrinterEquipment: vi.fn(actual.readPrinterEquipment) };
});

// A full invoice to Harbour Foods, sold and paid in one quarter, is moved to Lighthouse Supplies in
// the next.
const SOLD_AT = "2026-11-20T12:00:00.000Z";
const MOVED_AT = "2027-01-05T10:00:00.000Z";

let venue: OrderVenue;
let adminCookie: string;
let officeId: string;
/** A receipt printer the till's profile lists for full invoices; the till's own is not listed. */
let barId: string;
let tillReceiptId: string;
let tillProfileId: string;
let later: Hono;
/** The venue with its routes and clock at the sale's instant. */
let sold: BillVenue;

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
    venue = await provisionOrderVenue(db);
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
      tillReceiptId = device!.receipt!;
      tillProfileId = device!.profileId;
      [{ id: barId }] = (await tx
        .insert(printers)
        .values({ name: "Bar", transport: "network_tcp", host: "10.0.0.8" })
        .returning({ id: printers.id })) as [{ id: string }];
      await setPrinterListsForTest(tx, device!.profileId, {
        invoice: { ids: [officeId, barId], defaultId: null },
      });
    });
    later = venue.appAt(clockAtIso(MOVED_AT));
    sold = { ...venue, app: venue.appAt(clockAtIso(SOLD_AT)), clock: clockAtIso(SOLD_AT) };
  },
});

const change = (saleId: string, body: Record<string, unknown>, app = later) =>
  send(app, adminCookie, "POST", `/api/transactions/${saleId}/customer-change`, body);
const getOrder = (billId: string) =>
  send(venue.orders, venue.adminDashboard, "GET", `/management-api/orders/${billId}`);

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

const sentTo = (saleId: string) =>
  venue.db
    .select({
      medium: invoiceDeliveries.medium,
      recipient: invoiceDeliveries.recipient,
      status: invoiceDeliveries.status,
    })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));

/** The printers `saleId`'s print jobs went to. */
const printersOf = (saleId: string) =>
  venue.db
    .select({ printerId: printJobs.printerId })
    .from(printJobs)
    .where(eq(printJobs.saleId, saleId))
    .all()
    .map((row) => row.printerId);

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
  const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
  const answer = await change(saleId, toLighthouse());
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return { saleId, answer, ...(await linkOf(saleId)) };
}

describe("POST /api/transactions/:saleId/customer-change to another customer", () => {
  it("files an R4 credit to zero naming the old customer and an F1 to the new one on the old day, moving no money", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });

    const answer = await change(saleId, {
      ...toLighthouse(),
      correctiveDelivery: { medium: "print", printerId: barId },
    });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { creditSaleId, invoiceSaleId } = await linkOf(saleId);
    expect(answer.json).toEqual({
      kind: "reissued",
      corrective: {
        saleId: creditSaleId,
        number: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(creditSaleId))),
        customer: HARBOUR.legalName,
        sent: expect.objectContaining({ medium: "a4" }),
      },
      invoice: {
        saleId: invoiceSaleId,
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
      operationDate: "20-11-2026",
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

    const cases = await inTx(venue, async (tx) => [
      await refusedCaseOf(tx, creditSaleId, new Date(MOVED_AT), venue.cfg.nodeId),
      await refusedCaseOf(tx, invoiceSaleId, new Date(MOVED_AT), venue.cfg.nodeId),
    ]);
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
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    await goodwillBack(saleId, "5.00", sold.app);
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

  it("moves an invoice given back to 0.05, the new F1 filing 0.05 and no VAT at 10%", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    await goodwillBack(saleId, "36.95", sold.app);

    const answer = await change(saleId, toLighthouse());

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ kind: "reissued" });
    const { invoiceSaleId } = await linkOf(saleId);
    expect(filedInvoiceOf(venue.db, invoiceSaleId)).toMatchObject({
      kind: "F1",
      total: "0.05",
      breakdown: [expect.objectContaining({ rate: "10.00", base: "0.05", vat: "0.00" })],
    });
  });

  it("keeps the VAT in the old quarter once, nets the new quarter to zero and counts each dish once", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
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

    const { creditSaleId, invoiceSaleId } = await linkOf(saleId);
    const movements = await inTx(venue, (tx) =>
      vatMovements(tx, { year: 2026, period: { kind: "quarter", quarter: 4 } }),
    );
    const belongs = (id: string) => [
      ...new Set(movements.filter((row) => row.saleId === id).map((row) => row.belongsDay)),
    ];
    const [originalDay] = belongs(saleId);
    expect(originalDay).toBe("2026-11-20");
    expect(belongs(creditSaleId)).toEqual([originalDay]);
    expect(belongs(invoiceSaleId)).toEqual([originalDay]);
    const after = await figures();
    expect(after.fourth.baseTotal).toEqual(before.fourth.baseTotal);
    expect(after.fourth.taxTotal).toEqual(before.fourth.taxTotal);
    expect(after.first.baseTotal).toEqual(decimal("0.00"));
    expect(after.first.taxTotal).toEqual(decimal("0.00"));
    expect(after.dishes).toEqual(before.dishes);
  });

  it("never sends the new F1 to the old customer's address: after an emailed original it prints on the till's own receipt printer", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.test",
    });
    const mail = venue.appWith({
      clock: clockAtIso(MOVED_AT),
      invoiceEmailAvailable: () => Promise.resolve(true),
    });

    const answer = await change(
      saleId,
      { submissionId: randomUUID(), recipient: LIGHTHOUSE },
      mail,
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { creditSaleId, invoiceSaleId } = await linkOf(saleId);
    expect(await sentTo(creditSaleId)).toEqual([
      { medium: "email", recipient: "accounts@harbour.test", status: "queued" },
    ]);
    expect(await sentTo(invoiceSaleId)).toEqual([
      { medium: "receipt", recipient: null, status: "queued" },
    ]);
    expect(printersOf(invoiceSaleId)).toEqual([tillReceiptId]);
    expect(answer.json).toMatchObject({ invoice: { sent: { medium: "receipt" } } });
  });

  it("never sends the new F1 to the old customer's address kept as the form's default way", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.test",
    });
    const mail = venue.appWith({
      clock: clockAtIso(MOVED_AT),
      invoiceEmailAvailable: () => Promise.resolve(true),
    });

    const answer = await change(
      saleId,
      {
        submissionId: randomUUID(),
        recipient: LIGHTHOUSE,
        correctiveDelivery: {
          medium: "email",
          recipient: "accounts@harbour.test",
          byDefault: true,
        },
      },
      mail,
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { creditSaleId, invoiceSaleId } = await linkOf(saleId);
    expect(await sentTo(creditSaleId)).toEqual([
      { medium: "email", recipient: "accounts@harbour.test", status: "queued" },
    ]);
    expect(await sentTo(invoiceSaleId)).toEqual([
      { medium: "receipt", recipient: null, status: "queued" },
    ]);
    expect(printersOf(invoiceSaleId)).toEqual([tillReceiptId]);
  });

  it("reads the new F1's default way with no email to the old customer's address, and the credit's as the original went", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.test",
    });
    const mail = venue.appWith({
      clock: clockAtIso(MOVED_AT),
      invoiceEmailAvailable: () => Promise.resolve(true),
    });

    const shown = await send(
      mail,
      adminCookie,
      "GET",
      `/api/transactions/${saleId}/customer-change`,
    );

    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json).toMatchObject({
      delivery: { default: { medium: "email", recipient: "accounts@harbour.test" } },
      moveDelivery: {
        default: { medium: "receipt", printerId: tillReceiptId },
        emailAvailable: true,
      },
    });
  });

  it("reads the till's printers once for both default ways", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.test",
    });
    const mail = venue.appWith({
      clock: clockAtIso(MOVED_AT),
      invoiceEmailAvailable: () => Promise.resolve(true),
    });
    vi.mocked(readPrinterEquipment).mockClear();

    const shown = await send(
      mail,
      adminCookie,
      "GET",
      `/api/transactions/${saleId}/customer-change`,
    );

    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(readPrinterEquipment).toHaveBeenCalledTimes(1);
  });

  it("emails the new F1 to the address chosen for the new customer", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    const mail = venue.appWith({
      clock: clockAtIso(MOVED_AT),
      invoiceEmailAvailable: () => Promise.resolve(true),
    });

    const answer = await change(
      saleId,
      {
        submissionId: randomUUID(),
        recipient: LIGHTHOUSE,
        correctiveDelivery: { medium: "email", recipient: "accounts@lighthouse.test" },
      },
      mail,
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId } = await linkOf(saleId);
    expect(await sentTo(invoiceSaleId)).toEqual([
      { medium: "email", recipient: "accounts@lighthouse.test", status: "queued" },
    ]);
  });

  it("prints the new F1 on the till's own receipt printer when no way is chosen, though its profile does not list it for full invoices", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });

    const answer = await change(saleId, { submissionId: randomUUID(), recipient: LIGHTHOUSE });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { creditSaleId, invoiceSaleId } = await linkOf(saleId);
    expect(printersOf(creditSaleId)).toEqual([tillReceiptId]);
    expect(printersOf(invoiceSaleId)).toEqual([tillReceiptId]);
    expect(await sentTo(invoiceSaleId)).toEqual([
      { medium: "receipt", recipient: null, status: "queued" },
    ]);
    expect(answer.json).toMatchObject({ invoice: { sent: { medium: "receipt" } } });
  });

  /** A paid full invoice moved to Lighthouse Supplies by email, mail going down once it is moved. */
  async function movedEmailFailed() {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    // Mail is up when the press is checked, and down by the time the new F1 is sent.
    const mailDropsOnceMoved = venue.appWith({
      clock: clockAtIso(MOVED_AT),
      invoiceEmailAvailable: async (tx) =>
        (
          await tx
            .select({ id: saleReissues.id })
            .from(saleReissues)
            .where(eq(saleReissues.originalSaleId, saleId))
        ).length === 0,
    });

    const answer = await change(
      saleId,
      {
        submissionId: randomUUID(),
        recipient: LIGHTHOUSE,
        correctiveDelivery: { medium: "email", recipient: "accounts@lighthouse.test" },
      },
      mailDropsOnceMoved,
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return { saleId, answer, ...(await linkOf(saleId)) };
  }

  it("records the new F1 as not sent when its email cannot go once it is filed, saying why", async () => {
    const { answer, invoiceSaleId } = await movedEmailFailed();

    expect(await sentTo(invoiceSaleId)).toEqual([
      { medium: "email", recipient: "accounts@lighthouse.test", status: "failed" },
    ]);
    expect(answer.json).toMatchObject({
      invoice: {
        sent: {
          medium: "email",
          status: "failed",
          failureCode: "transport_failed",
          emailFailure: "mail.not_set_up",
        },
      },
    });
  });

  it("prints the new F1 that could not be sent on the printer Find a bill offers, not by its reprint", async () => {
    const { invoiceSaleId } = await movedEmailFailed();
    const lists = (defaultId: string | null) =>
      inTx(venue, (tx) =>
        setPrinterListsForTest(tx, tillProfileId, {
          invoice: { ids: [officeId, barId], defaultId },
        }),
      );
    await lists(barId);
    onTestFinished(() => lists(null));

    const reprinted = await send(
      later,
      adminCookie,
      "POST",
      `/api/transactions/${invoiceSaleId}/reprint`,
      {},
    );
    const offered = await send(
      later,
      adminCookie,
      "GET",
      `/api/transactions/${invoiceSaleId}/deliveries`,
    );
    const { print } = (offered.json as { actions: { print: { printers: { id: string }[] } } })
      .actions;
    const printed = await send(
      later,
      adminCookie,
      "POST",
      `/api/transactions/${invoiceSaleId}/deliveries`,
      { medium: "print", printerId: print.printers[0]!.id, requestKey: randomUUID() },
    );

    expect(reprinted).toEqual({
      status: 409,
      json: { code: "invoice_delivery.receipt_invalid", params: {} },
    });
    expect(print.printers.map((printer) => printer.id)).toEqual([barId]);
    expect(printed.status, JSON.stringify(printed.json)).toBe(200);
    expect(printed.json).toMatchObject({ medium: "receipt", status: "queued" });
    expect(printersOf(invoiceSaleId)).toEqual([barId]);
  });

  it("refuses a move while a give-back is open on the invoice, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const correctionId = await openedCorrection(
      sold,
      saleId,
      {
        submissionId: randomUUID(),
        gross: "5.00",
        reasonId: reason!.id,
        note: "Cold",
        expectedSplit: await previewedSplit(sold, saleId, { gross: "5.00" }),
      },
      adminCookie,
    );
    const before = written();

    expect(await change(saleId, toLighthouse())).toEqual({
      status: 409,
      json: { code: "customer_change.give_back_open", params: { saleId, correctionId } },
    });
    expect(written()).toEqual(before);
  });

  it("refuses a move while a card refund on the invoice is pending, writing nothing", async () => {
    const billId = await tabWith(sold, "Steak", "House salad");
    await fixture.chooseFullInvoice(sold, billId);
    await fixture.payPart(sold, billId, { reader: "38.00" }, { applied: "37.00", tip: "1.00" });
    const saleId = await fixture.saleOf(venue, billId);
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const refund = await send(
      sold.app,
      adminCookie,
      "POST",
      `/api/transactions/${saleId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: fixture.tenderOf(venue, saleId, "card"),
        appliedAmount: "0.00",
        tipAmount: "1.00",
        reason: "Tip charged twice",
      },
    );
    expect(refund).toMatchObject({ status: 200, json: { state: "pending" } });
    const before = written();

    expect(await change(saleId, toLighthouse())).toEqual({
      status: 409,
      json: {
        code: "invoice_correction.refund_pending",
        params: { saleId, refundId: expect.any(String) },
      },
    });
    expect(written()).toEqual(before);
  });

  it("shows on the old F1's order that it was moved, not made a full invoice from a receipt", async () => {
    const { billId, saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    expect((await change(saleId, toLighthouse())).status).toBe(200);
    const { creditSaleId, invoiceSaleId } = await linkOf(saleId);

    expect((await getOrder(billId)).json.reissue).toEqual({
      moved: true,
      invoice: {
        saleId: invoiceSaleId,
        issueDay: "2027-01-05",
        number: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(invoiceSaleId))),
        customer: LIGHTHOUSE.legalName,
      },
      credit: {
        saleId: creditSaleId,
        issueDay: "2027-01-05",
        number: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(creditSaleId))),
        replacement: null,
      },
    });
  });

  it("shows on the old F1's order that it was invoiced again with the same customer's corrected details, not moved", async () => {
    const { billId, saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    await seedFullInvoiceCorrection(venue, brandSaleId(saleId), "1.10", {
      sessionId: await adminSessionOf(venue),
    });
    const answer = await change(saleId, {
      submissionId: randomUUID(),
      recipient: { ...HARBOUR, legalName: "Harbour Foods Ltd" },
      correctiveDelivery: { medium: "print", printerId: officeId },
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ kind: "reissued" });
    const { creditSaleId, invoiceSaleId } = await linkOf(saleId);

    expect((await getOrder(billId)).json.reissue).toEqual({
      correctedDetails: true,
      invoice: {
        saleId: invoiceSaleId,
        issueDay: "2027-01-05",
        number: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(invoiceSaleId))),
        customer: "Harbour Foods Ltd",
      },
      credit: {
        saleId: creditSaleId,
        issueDay: "2027-01-05",
        number: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(creditSaleId))),
        replacement: null,
      },
    });
  });

  it("chains the new F1's record straight after the credit's", async () => {
    const { creditSaleId, invoiceSaleId } = await moved();

    const credit = chainPlaceOf(venue.db, creditSaleId);
    expect(chainPlaceOf(venue.db, invoiceSaleId)).toMatchObject({
      sequence: credit.sequence + 1,
      previous: { number: credit.number, hash: credit.hash },
    });
  });

  it("credits the customer as their details were last corrected", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
    const corrected = { taxId: HARBOUR.taxId, legalName: "Harbour Foods Ltd", countryCode: "ES" };
    await correctCustomer(sold, saleId, corrected, "4 Dock Road, 28013 Madrid, Madrid");

    const answer = await change(saleId, toLighthouse());

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { creditSaleId } = await linkOf(saleId);
    expect(
      correctiveRecipientsOf(venue.db, saleId).map(({ by, customers }) => [by, customers]),
    ).toEqual([
      ["replacement", [{ name: "Harbour Foods Ltd", taxId: HARBOUR.taxId }]],
      ["differences", [{ name: "Harbour Foods Ltd", taxId: HARBOUR.taxId }]],
    ]);
    const [credit] = await venue.db.select().from(sales).where(eq(sales.id, creditSaleId));
    expect(credit).toMatchObject({
      counterpartyLegalName: "Harbour Foods Ltd",
      counterpartyAddress: "4 Dock Road, 28013 Madrid, Madrid",
    });
  });

  it.each(["new", "old"])("moves the new F1 again, from the %s F1's page", async (page) => {
    const { saleId, invoiceSaleId } = await moved();
    const path = `/api/transactions/${page === "new" ? invoiceSaleId : saleId}/customer-change`;
    await seedFullInvoiceCorrection(venue, brandSaleId(invoiceSaleId), "1.10", {
      sessionId: await adminSessionOf(venue),
    });
    const shown = (await send(later, adminCookie, "GET", path)).json;
    expect(shown).toMatchObject({ customer: LIGHTHOUSE, offered: true, alwaysMoves: true });
    expect(shown).not.toHaveProperty("refusal");
    const before = written();

    const again = await send(later, adminCookie, "POST", path, {
      submissionId: randomUUID(),
      recipient: HARBOUR,
    });

    expect(again).toMatchObject({
      status: 200,
      json: {
        kind: "reissued",
        corrective: { customer: LIGHTHOUSE.legalName },
        invoice: { customer: HARBOUR.legalName },
      },
    });
    const { sales: count, records, links, deliveries } = before;
    expect(written()).toEqual({
      sales: count + 2,
      records: records + 2,
      links: links + 1,
      deliveries: deliveries + 2,
    });
  });

  it("answers a resend as the first and files nothing more; another body under its id is refused", async () => {
    const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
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

  /** The one try `saleId`'s print has fails; the printer prints what was queued before it. */
  async function printGivesUp(saleId: string) {
    const agentId = await addPrintAgent(venue);
    const [own] = await venue.db
      .select({ id: printJobs.id, printerId: printJobs.printerId })
      .from(printJobs)
      .where(eq(printJobs.saleId, saleId));
    for (let reported = ""; reported !== own!.id;) {
      reported = await printNextJob(venue, agentId, own!.printerId, (jobId) =>
        jobId === own!.id
          ? { status: "failed", error: "print_job.delivery_failed" }
          : { status: "done" },
      );
    }
  }

  /** The till's own receipt printer, a cloud printer, gives way to the bar's, which an agent prints. */
  async function tillPrintsAtBar() {
    const use = (receiptPrinterId: string) =>
      venue.db.update(devices).set({ receiptPrinterId }).where(eq(devices.id, venue.deviceId));
    await use(barId);
    onTestFinished(async () => {
      await use(tillReceiptId);
    });
  }

  it.each([
    [
      "moved to another customer whose print gave up",
      async () => {
        await tillPrintsAtBar();
        const { saleId } = await fixture.fullInvoice(sold, { cash: "37.00" });
        const answer = await change(saleId, { submissionId: randomUUID(), recipient: LIGHTHOUSE });
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        const { invoiceSaleId } = await linkOf(saleId);
        await printGivesUp(invoiceSaleId);
        return invoiceSaleId;
      },
    ],
    [
      "moved to another customer whose email failed",
      async () => (await movedEmailFailed()).invoiceSaleId,
    ],
    [
      "made from a receipt whose print gave up",
      async () => {
        await tillPrintsAtBar();
        const billId = await tabWith(sold, "Steak", "House salad");
        await fixture.payPart(sold, billId, { cash: "37.00" });
        const saleId = await fixture.saleOf(sold, billId);
        const answer = await send(
          later,
          adminCookie,
          "POST",
          `/api/transactions/${saleId}/full-invoice`,
          { recipient: LIGHTHOUSE, delivery: { medium: "receipt" } },
        );
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        const { invoiceSaleId } = await linkOf(saleId);
        await printGivesUp(invoiceSaleId);
        return invoiceSaleId;
      },
    ],
  ] as const)("the dashboard lists a full invoice %s with no screen to go to", async (_, file) => {
    const invoiceSaleId = await file();

    const alerts = await inTx(venue, (tx) =>
      invoiceDeliveryAlertSource({ testPages: { holdOn: () => null } }).read({
        tx,
        now: new Date(),
      }),
    );
    const alert = alerts.find(({ key }) => key === `invoice_delivery.undelivered:${invoiceSaleId}`);

    expect((await getOrder(invoiceSaleId)).status).toBe(404);
    const invoice = await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(invoiceSaleId)));
    expect(alert).toEqual({
      key: `invoice_delivery.undelivered:${invoiceSaleId}`,
      severity: "error",
      since: expect.any(String),
      code: "invoice_delivery.failed",
      params: { invoice },
    });
  });
});
