import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  billAdvances,
  deviceProfiles,
  devices,
  invoiceDeliveries,
  invoiceSeries,
  printers,
  printJobs,
  sales,
  taxpayer,
  workingOrders,
  type StagedInvoiceDelivery,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { formatInvoiceNumber } from "@waitron/core";
import {
  filedInvoiceOf,
  filedInvoicesOf,
  filedKindsBySale,
  filedRecipientsOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { readBillEditState } from "./bill-editing.js";
import { readDeviceProfileId } from "./document-printer-offers.js";
import type { ItemsInvoiceChoice } from "./pay-for-items-invoice.js";
import { readOriginalReceiptPrint } from "./receipt-print.js";
import { owedSales, printOwedTickets } from "./owed-receipts.js";
import {
  advanceBills,
  printed,
  provisionAdvanceVenue,
  type AdvanceVenue,
} from "./testing/advance-bills.js";
import { ACME } from "./testing/bill-invoice-fixture.js";
import { inTx, send } from "./testing/bill-venue.js";
import {
  adminTillCookie,
  ask,
  chooseFullInvoice,
  CUSTOMER_TAX_ID,
  giveBackBody,
  pressChange,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { storedAndFiledFigures } from "./testing/stored-and-filed-figures.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

let advanceVenue: AdvanceVenue;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    adminCookie = await inTx(advanceVenue.venue, (tx) => adminTillCookie(tx, advanceVenue.venue));
  },
});

const venue = () => advanceVenue.venue;
const { seated, cash, payRest, restId, recordBreakdown, stage, caption, advanceFacts } =
  advanceBills(() => advanceVenue);

async function fullInvoiceBill(...names: string[]): Promise<string> {
  const billId = await seated(...names);
  await chooseFullInvoice(venue(), billId);
  return billId;
}

async function advanceOf(billId: string): Promise<string> {
  const rows = await inTx(venue(), (tx) =>
    tx.select().from(billAdvances).where(eq(billAdvances.workingOrderId, billId)),
  );
  expect(rows).toHaveLength(1);
  return rows[0]!.advanceSaleId;
}

async function saleWithSeries(saleId: string) {
  const [row] = await inTx(venue(), (tx) =>
    tx
      .select({
        total: sales.total,
        customer: sales.counterpartyTaxId,
        customerName: sales.counterpartyLegalName,
        address: sales.counterpartyAddress,
        purpose: invoiceSeries.purpose,
      })
      .from(sales)
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .where(eq(sales.id, saleId)),
  );
  return row!;
}

function jobsOf(saleId: string) {
  return inTx(venue(), (tx) =>
    tx
      .select({ printerId: printJobs.printerId, kind: printJobs.kind })
      .from(printJobs)
      .where(eq(printJobs.saleId, saleId)),
  );
}

function deliveriesOf(saleId: string) {
  return inTx(venue(), (tx) =>
    tx
      .select({
        medium: invoiceDeliveries.medium,
        designation: invoiceDeliveries.designation,
        status: invoiceDeliveries.status,
        failureCode: invoiceDeliveries.failureCode,
      })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, saleId)),
  );
}

async function filedKind(saleId: string) {
  return (await filedKindsBySale(venue().db, [saleId])).get(saleId);
}

/** A receipt printer listed as an invoice printer on the till device's profile. */
function chosenReceiptPrinter(name = "Bar"): Promise<string> {
  return inTx(venue(), async (tx) => {
    const chosen = await createPrinter(tx, {
      name,
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
    });
    const profileId = (await readDeviceProfileId(tx, venue().deviceId))!;
    const [profile] = await tx
      .select({ capabilities: deviceProfiles.capabilities })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, profileId));
    // A receipt printer is offered as an invoice printer only to a device that may print receipts.
    await tx
      .update(deviceProfiles)
      .set({
        capabilities: [...new Set([...(profile!.capabilities as string[]), "print-receipt"])],
      })
      .where(eq(deviceProfiles.id, profileId));
    await listInvoicePrinter(tx, {
      profileId,
      printerId: chosen.id,
      isDefault: false,
    });
    return chosen.id;
  });
}

/** Runs `fn` while the database refuses every receipt delivery, as a receipt that cannot be sent. */
async function refusingReceiptDeliveries<T>(fn: () => Promise<T>): Promise<T> {
  venue().db.run(
    sql.raw(
      `create trigger refuse_receipt_delivery before insert on invoice_deliveries ` +
        `when new.medium = 'receipt' begin select raise(abort, 'refused for the test'); end`,
    ),
  );
  try {
    return await fn();
  } finally {
    venue().db.run(sql`drop trigger refuse_receipt_delivery`);
  }
}

/** Silences and records the warnings a refused optional document reports. */
function warnings() {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  return warn;
}

/** A reader-card own-receipt payment of €30 whose card is captured but whose request fails, left
 * pending for {@link settlePending}. */
async function pendingReaderCard(billId: string, invoice?: ItemsInvoiceChoice): Promise<void> {
  venue().card.crashNextCollect("captured");
  const card = await send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "30.00",
      method: "card",
      entry: "reader",
      applied: "30.00",
      tip: "0.00",
      ownReceipt: true,
      ...(invoice !== undefined && { invoice }),
    },
  );
  expect(card.status).toBe(500);
}

function settlePending() {
  return settlePendingBillPayments({
    admission: testTradingAdmission(),
    db: venue().db,
    backend: venue().backend,
    clock: venue().clock,
    cfg: venue().cfg,
  });
}

/** The till device's own receipt printer. */
async function tillReceiptPrinter(): Promise<string> {
  const [device] = await inTx(venue(), (tx) =>
    tx
      .select({ printerId: devices.receiptPrinterId })
      .from(devices)
      .where(eq(devices.id, venue().deviceId)),
  );
  return device!.printerId!;
}

/** Prints what is owed once the advance's original is overdue, and says which sales it queued. */
async function printOwedAfter(saleId: string): Promise<string[]> {
  const [{ issuedAt }] = (await inTx(venue(), (tx) =>
    tx.select({ issuedAt: sales.issuedAt }).from(sales).where(eq(sales.id, saleId)),
  )) as [{ issuedAt: string }];
  const owed = await printOwedTickets(
    { db: venue().db, backend: venue().backend, cfg: venue().cfg, log: () => {} },
    new Date(Date.parse(issuedAt) + 11 * 60_000),
  );
  return owed.queued;
}

describe("an own-receipt payment on a bill set for a full invoice", () => {
  it("is issued as a full invoice to the bill's customer in the full series, at the dine-in rate", async () => {
    const billId = await fullInvoiceBill("Tasting menu");

    const paid = await cash(billId, "30.00", { ownReceipt: true });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const advanceId = await advanceOf(billId);
    expect(await saleWithSeries(advanceId)).toEqual({
      total: 3000,
      customer: CUSTOMER_TAX_ID,
      customerName: "Harbour Foods",
      address: "2 Main Street, 28013 Madrid, Madrid",
      purpose: "full",
    });
    expect(await filedKind(advanceId)).toBe("F1");
    expect(recordBreakdown(advanceId)).toEqual([["10.00", "27.27", "2.73"]]);
    const [series] = await inTx(venue(), (tx) =>
      tx
        .select({ code: invoiceSeries.code, number: sales.invoiceNumber })
        .from(sales)
        .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
        .where(eq(sales.id, advanceId)),
    );
    expect(filedInvoiceOf(venue().db, advanceId).number).toBe(
      formatInvoiceNumber(series!.code, series!.number),
    );
    expect(filedRecipientsOf(venue().db, advanceId)).toEqual([
      { name: "Harbour Foods", taxId: CUSTOMER_TAX_ID },
    ]);
    expect(filedInvoicesOf(venue().db, advanceId, new Date())).toMatchObject([
      { kind: "F1", errors: [] },
    ]);
  });

  it("refuses moving the advance's full invoice to another customer before any invoice takes it off, writing nothing", async () => {
    const billId = await fullInvoiceBill("Tasting menu");
    expect((await cash(billId, "30.00", { ownReceipt: true })).status).toBe(200);
    const advanceId = await advanceOf(billId);
    const written = () =>
      venue().db.all(sql`select
        (select count(*) from sales) as sales,
        (select count(*) from verifactu_records) as records,
        (select count(*) from sale_reissues) as links,
        (select coalesce(max(invoice_number), 0) from sales) as numbers`)[0];
    const before = written();

    const moved = await pressChange(
      venue().app,
      adminCookie,
      `/api/transactions/${advanceId}/customer-change`,
      {
        submissionId: randomUUID(),
        recipient: {
          taxId: "A58818501",
          legalName: "Lighthouse Supplies SA",
          address: "9 Quay Street, 08001 Barcelona, Barcelona",
          countryCode: "ES",
        },
      },
    );

    expect(moved).toEqual({
      status: 409,
      json: {
        code: "sale.reissue_not_admitted",
        params: { saleId: advanceId, reason: "is_advance" },
      },
    });
    expect(written()).toEqual(before);
  });

  it("staged for email, queues the advance's email original and no receipt", async () => {
    const billId = await fullInvoiceBill("Tasting menu");
    await stage(billId, {
      medium: "email",
      recipient: "customer@example.com",
      personId: venue().operatorId,
    });

    const paid = await cash(billId, "30.00", { ownReceipt: true });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const advanceId = await advanceOf(billId);
    expect(await deliveriesOf(advanceId)).toEqual([
      { medium: "email", designation: "original", status: "queued", failureCode: null },
    ]);
    expect(await jobsOf(advanceId)).toEqual([]);
  });

  it("is issued for €3,500 on a €4,000 bill, with no simplified-invoice ceiling", async () => {
    const billId = await fullInvoiceBill(
      ...Array<string>(33).fill("Tasting menu"),
      "Salad bowl",
      "Salad bowl",
    );

    const paid = await cash(billId, "3500.00", { ownReceipt: true });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const advanceId = await advanceOf(billId);
    expect(await saleWithSeries(advanceId)).toMatchObject({
      total: 350000,
      customer: CUSTOMER_TAX_ID,
      purpose: "full",
    });
    expect(await filedKind(advanceId)).toBe("F1");
  });

  it("by reader card, staged for an A4 printer switched off before the card completes, still completes and issues the full invoice", async () => {
    const pagePrinterId = randomUUID();
    await inTx(venue(), (tx) =>
      insertA4Printer(tx, { id: pagePrinterId, name: "Office", host: pagePrinterId }),
    );
    const billId = await fullInvoiceBill("Tasting menu");
    const staged: StagedInvoiceDelivery = {
      medium: "a4",
      pagePrinterId,
      personId: venue().operatorId,
      deviceId: venue().deviceId,
    };
    await stage(billId, staged);
    await pendingReaderCard(billId);
    await inTx(venue(), (tx) =>
      tx.update(printers).set({ active: false }).where(eq(printers.id, pagePrinterId)),
    );

    await settlePending();

    const advanceId = await advanceOf(billId);
    expect(await saleWithSeries(advanceId)).toMatchObject({
      total: 3000,
      customer: CUSTOMER_TAX_ID,
      purpose: "full",
    });
    expect(await filedKind(advanceId)).toBe("F1");
    expect(await jobsOf(advanceId)).toEqual([]);
    expect(await deliveriesOf(advanceId)).toEqual([
      { medium: "a4", designation: "original", status: "failed", failureCode: "printer_disabled" },
    ]);
    const owed = await inTx(venue(), (tx) =>
      owedSales(tx, venue().cfg.nodeId, new Date(), advanceId),
    );
    expect(owed.map((row) => row.delivery)).toEqual([staged]);
  });

  it("by reader card, whose advance's receipt cannot be sent, still completes and files the advance, its original owed", async () => {
    const chosenId = await chosenReceiptPrinter();
    const billId = await fullInvoiceBill("Tasting menu");
    await stage(billId, { medium: "receipt", printerId: chosenId, deviceId: venue().deviceId });
    await pendingReaderCard(billId);
    const warn = warnings();

    const pass = await refusingReceiptDeliveries(() => settlePending());

    expect(pass).toMatchObject({ received: 1, pending: 0, errors: [] });
    const advanceId = await advanceOf(billId);
    expect(warn).toHaveBeenCalledWith("receipt.optional_document_failed", {
      operation: "enqueueAdvanceReceipt",
      saleId: advanceId,
      code: "receipt.document_failed",
    });
    expect(await filedKind(advanceId)).toBe("F1");
    expect(await jobsOf(advanceId)).toEqual([]);
    expect(await deliveriesOf(advanceId)).toEqual([]);
    expect(await printOwedAfter(advanceId)).toContain(advanceId);
    expect(await jobsOf(advanceId)).toEqual([{ printerId: chosenId, kind: "document" }]);
  });

  it("in cash, whose advance's receipt cannot be sent, still takes the money and files the advance, its original owed", async () => {
    const chosenId = await chosenReceiptPrinter();
    const billId = await fullInvoiceBill("Tasting menu");
    await stage(billId, { medium: "receipt", printerId: chosenId, deviceId: venue().deviceId });
    const warn = warnings();

    const paid = await refusingReceiptDeliveries(() => cash(billId, "30.00", { ownReceipt: true }));

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const advanceId = await advanceOf(billId);
    expect(warn).toHaveBeenCalledWith("receipt.optional_document_failed", {
      operation: "enqueueAdvanceReceipt",
      saleId: advanceId,
      code: "receipt.document_failed",
    });
    expect(await filedKind(advanceId)).toBe("F1");
    expect(await jobsOf(advanceId)).toEqual([]);
    expect(await printOwedAfter(advanceId)).toContain(advanceId);
    expect(await jobsOf(advanceId)).toEqual([{ printerId: chosenId, kind: "document" }]);
  });

  it("staged for a chosen receipt printer, prints the advance there", async () => {
    const chosenId = await chosenReceiptPrinter();
    const billId = await fullInvoiceBill("Tasting menu");
    await stage(billId, { medium: "receipt", printerId: chosenId, deviceId: venue().deviceId });

    const paid = await cash(billId, "30.00", { ownReceipt: true });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const advanceId = await advanceOf(billId);
    expect(await jobsOf(advanceId)).toEqual([{ printerId: chosenId, kind: "document" }]);
  });

  it("staged for a chosen receipt printer, prints an owed original of the advance there", async () => {
    const chosenId = await chosenReceiptPrinter();
    const billId = await fullInvoiceBill("Tasting menu");
    await stage(billId, { medium: "receipt", printerId: chosenId, deviceId: venue().deviceId });
    expect((await cash(billId, "30.00", { ownReceipt: true })).status).toBe(200);
    const advanceId = await advanceOf(billId);
    await inTx(venue(), async (tx) => {
      await tx.delete(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, advanceId));
      await tx.delete(printJobs).where(eq(printJobs.saleId, advanceId));
    });
    const [{ issuedAt }] = (await inTx(venue(), (tx) =>
      tx.select({ issuedAt: sales.issuedAt }).from(sales).where(eq(sales.id, advanceId)),
    )) as [{ issuedAt: string }];

    const owed = await printOwedTickets(
      { db: venue().db, backend: venue().backend, cfg: venue().cfg, log: () => {} },
      new Date(Date.parse(issuedAt) + 11 * 60_000),
    );

    expect(owed.queued).toContain(advanceId);
    expect(await jobsOf(advanceId)).toEqual([{ printerId: chosenId, kind: "document" }]);
  });

  it("Give money back on it files an R1 naming the customer in the full corrective series, and the rest's invoice takes off the advance less the R1", async () => {
    const billId = await fullInvoiceBill("Tasting menu");
    expect((await cash(billId, "30.00", { ownReceipt: true })).status).toBe(200);
    const advanceId = await advanceOf(billId);
    const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    const body = await giveBackBody(
      venue(),
      adminCookie,
      advanceId,
      ask("goodwill", "10.00"),
      reason!.id,
    );

    const given = await send(
      venue().app,
      adminCookie,
      "POST",
      `/api/transactions/${advanceId}/give-back`,
      body,
    );

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const corrections = await inTx(venue(), (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, advanceId)),
    );
    expect(corrections).toHaveLength(1);
    const r1 = corrections[0]!.id;
    expect(await saleWithSeries(r1)).toMatchObject({
      total: -1000,
      customer: CUSTOMER_TAX_ID,
      purpose: "full_corrective",
    });
    // The advance's 30.00 at 10% is 27.27 and 2.73; less the 10.00 (9.09 and 0.91) given back,
    // the R1 restates it at 20.00, 18.18 and 1.82.
    expect(await storedAndFiledFigures(venue().db, r1)).toEqual({
      stored: {
        total: -1000,
        vatBreakdown: [{ rate: "10.00", base: "-9.09", tax: "-0.91" }],
        restatedTotal: 2000,
        restatedVatBreakdown: [{ rate: "10.00", base: "18.18", tax: "1.82" }],
      },
      filed: {
        kind: "R1",
        correctionKind: "S",
        total: "20.00",
        breakdown: [["10.00", "18.18", "1.82"]],
        rectification: { base: "27.27", vat: "2.73" },
        errors: [],
      },
    });

    const invoice = await payRest(billId, "100.00");

    expect(invoice.lines.at(-1)).toMatchObject({ gross: "-20.00" });
    expect(invoice.total).toBe("100.00");
    expect(recordBreakdown(await restId(billId))).toEqual([["10.00", "90.91", "9.09"]]);
  });
});

describe("an own-receipt payment naming its own invoice", () => {
  it("checks a payer's full invoice on a ticket bill before quoting or taking their payment", async () => {
    const billId = await seated("Tasting menu");
    const { db, cookie, app } = venue();
    const [saved] = await db.select({ taxpayerDomicile: taxpayer.taxpayerDomicile }).from(taxpayer);
    onTestFinished(async () => {
      await db.update(taxpayer).set(saved!);
    });
    await db.update(taxpayer).set({ taxpayerDomicile: null });
    const choice = { ownReceipt: true, invoice: { invoiceType: "F1" as const, recipient: ACME } };
    const refused = { status: 409, json: { code: "fiscal.taxpayer_domicile_missing", params: {} } };
    const quote = await send(
      app,
      cookie,
      "POST",
      `/api/working-orders/${billId}/payments/preview`,
      {
        kind: "contribution",
        amount: "30.00",
        method: "card",
        ...choice,
      },
    );
    expect.soft(quote).toEqual(refused);
    const before = venue().card.collectCalls.length;
    const reader = await send(app, cookie, "POST", `/api/working-orders/${billId}/payments`, {
      kind: "contribution",
      amount: "30.00",
      method: "card",
      entry: "reader",
      submissionId: randomUUID(),
      applied: "30.00",
      tip: "0.00",
      ...choice,
    });
    expect.soft(reader).toEqual(refused);
    expect(venue().card.collectCalls).toHaveLength(before);
    expect(await cash(billId, "30.00", choice)).toEqual(refused);
  });

  it("a full invoice to Acme for €300 on a €360 ticket bill is an F1 to Acme, and the rest's ticket takes it off", async () => {
    const billId = await seated("Tasting menu", "Tasting menu", "Tasting menu");

    const paid = await cash(billId, "300.00", {
      ownReceipt: true,
      invoice: { invoiceType: "F1", recipient: ACME },
    });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const advanceId = await advanceOf(billId);
    expect(await saleWithSeries(advanceId)).toEqual({
      total: 30000,
      customer: "12345678Z",
      customerName: "Acme Travel SL",
      address: ACME.address,
      purpose: "full",
    });
    expect(await filedKind(advanceId)).toBe("F1");
    expect(recordBreakdown(advanceId)).toEqual([["10.00", "272.73", "27.27"]]);
    expect(filedRecipientsOf(venue().db, advanceId)).toEqual([
      { name: "Acme Travel SL", taxId: "12345678Z" },
    ]);

    const invoice = await payRest(billId, "60.00");

    expect(invoice.total).toBe("60.00");
    expect(invoice.lines.at(-1)).toMatchObject({ gross: "-300.00" });
    const rest = await restId(billId);
    expect(await saleWithSeries(rest)).toMatchObject({ purpose: "standard", customer: null });
    expect(await filedKind(rest)).toBe("F2");
    expect(printed(invoice)).toContain(`${await caption(advanceId)} -300,00`);
    expect(await caption(advanceId)).toContain((await advanceFacts(advanceId)).invoiceNumber);
    expect(recordBreakdown(rest)).toEqual([["10.00", "54.54", "5.46"]]);
  });

  it("a full invoice to Acme on a bill set for Harbour Foods names Acme; the rest's invoice still names Harbour Foods", async () => {
    const billId = await fullInvoiceBill("Tasting menu");

    const paid = await cash(billId, "30.00", {
      ownReceipt: true,
      invoice: { invoiceType: "F1", recipient: ACME },
    });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const advanceId = await advanceOf(billId);
    expect(await saleWithSeries(advanceId)).toMatchObject({ customer: "12345678Z" });
    const invoice = await payRest(billId, "90.00");
    expect(invoice.lines.at(-1)).toMatchObject({ gross: "-30.00" });
    const rest = await restId(billId);
    expect(await saleWithSeries(rest)).toMatchObject({
      customer: CUSTOMER_TAX_ID,
      purpose: "full",
    });
    expect(await filedKind(rest)).toBe("F1");
  });

  it.each(["email", "a chosen receipt printer"] as const)(
    "a receipt on a full-invoice bill staged for %s is a ticket, printed on the till's own receipt printer",
    async (staged) => {
      const billId = await fullInvoiceBill("Tasting menu");
      await stage(
        billId,
        staged === "email"
          ? { medium: "email", recipient: "harbour@example.com", personId: venue().operatorId }
          : {
              medium: "receipt",
              printerId: await chosenReceiptPrinter(),
              deviceId: venue().deviceId,
            },
      );

      const paid = await cash(billId, "30.00", {
        ownReceipt: true,
        invoice: { invoiceType: "F2" },
      });

      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      const advanceId = await advanceOf(billId);
      expect(await saleWithSeries(advanceId)).toMatchObject({
        customer: null,
        purpose: "standard",
      });
      expect(await filedKind(advanceId)).toBe("F2");
      expect(recordBreakdown(advanceId)).toEqual([["10.00", "27.27", "2.73"]]);
      expect(await jobsOf(advanceId)).toEqual([
        { printerId: await tillReceiptPrinter(), kind: "document" },
      ]);
      expect(
        (await deliveriesOf(advanceId)).filter(
          (row) => row.medium === "email" || row.medium === "a4",
        ),
      ).toEqual([]);
    },
  );

  it("a full invoice to Acme with no delivery of its own, on a bill staged to email Harbour Foods, prints on the till and emails nobody", async () => {
    const billId = await fullInvoiceBill("Tasting menu");
    await stage(billId, {
      medium: "email",
      recipient: "harbour@example.com",
      personId: venue().operatorId,
    });

    const paid = await cash(billId, "30.00", {
      ownReceipt: true,
      invoice: { invoiceType: "F1", recipient: ACME },
    });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const advanceId = await advanceOf(billId);
    expect((await deliveriesOf(advanceId)).map((row) => row.medium)).toEqual(["receipt"]);
    expect(await jobsOf(advanceId)).toHaveLength(1);
  });

  it("by reader card, a full invoice on a receipt printer the payer chose, switched off before the card completes, prints on the till's own and names both, whatever printer the bill chose", async () => {
    const bar = await chosenReceiptPrinter("Bar");
    const terrace = await chosenReceiptPrinter("Terrace");
    const billId = await fullInvoiceBill("Tasting menu");
    await stage(billId, { medium: "receipt", printerId: terrace, deviceId: venue().deviceId });
    await pendingReaderCard(billId, {
      invoiceType: "F1",
      recipient: ACME,
      delivery: { medium: "receipt", printerId: bar },
    });
    await inTx(venue(), (tx) =>
      tx.update(printers).set({ active: false }).where(eq(printers.id, bar)),
    );

    await settlePending();

    const advanceId = await advanceOf(billId);
    const own = await tillReceiptPrinter();
    expect(await jobsOf(advanceId)).toEqual([{ printerId: own, kind: "document" }]);
    const [ownPrinter] = await inTx(venue(), (tx) =>
      tx.select({ name: printers.name }).from(printers).where(eq(printers.id, own)),
    );
    expect(await inTx(venue(), (tx) => readOriginalReceiptPrint(tx, advanceId))).toEqual({
      status: "queued",
      jobId: expect.any(String),
      canRetry: false,
      fallback: { chosen: "Bar", printer: ownPrinter!.name },
    });
  });

  it("the payer's email sends the advance by email", async () => {
    const billId = await seated("Tasting menu");
    await inTx(venue(), (tx) => setReceiptContact(tx, "dining@example.test"));

    const paid = await cash(
      billId,
      "30.00",
      {
        ownReceipt: true,
        invoice: {
          invoiceType: "F1",
          recipient: ACME,
          delivery: { medium: "email", recipient: "acme@example.com" },
        },
      },
      venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) }),
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const advanceId = await advanceOf(billId);
    expect(await deliveriesOf(advanceId)).toEqual([
      { medium: "email", designation: "original", status: "queued", failureCode: null },
    ]);
    expect(await jobsOf(advanceId)).toEqual([]);
  });

  it("a reader card keeps the payer's choice until it completes", async () => {
    const billId = await seated("Tasting menu");
    await pendingReaderCard(billId, { invoiceType: "F1", recipient: ACME });

    await settlePending();

    const advanceId = await advanceOf(billId);
    expect(await saleWithSeries(advanceId)).toMatchObject({ customer: "12345678Z" });
    expect(await filedKind(advanceId)).toBe("F1");
  });

  it("a reader card with the payer's own A4 printer, switched off before it completes, still completes", async () => {
    const pagePrinterId = randomUUID();
    await inTx(venue(), async (tx) => {
      await insertA4Printer(tx, { id: pagePrinterId, name: "Office", host: pagePrinterId });
      await listInvoicePrinter(tx, {
        profileId: (await readDeviceProfileId(tx, venue().deviceId))!,
        pagePrinterId,
        isDefault: false,
      });
    });
    const billId = await seated("Tasting menu");
    await pendingReaderCard(billId, {
      invoiceType: "F1",
      recipient: ACME,
      delivery: { medium: "a4", pagePrinterId },
    });
    await inTx(venue(), (tx) =>
      tx.update(printers).set({ active: false }).where(eq(printers.id, pagePrinterId)),
    );

    await settlePending();

    const advanceId = await advanceOf(billId);
    expect(await filedKind(advanceId)).toBe("F1");
    expect(await jobsOf(advanceId)).toEqual([]);
    expect(await deliveriesOf(advanceId)).toEqual([
      { medium: "a4", designation: "original", status: "failed", failureCode: "printer_disabled" },
    ]);
    const owed = await inTx(venue(), (tx) =>
      owedSales(tx, venue().cfg.nodeId, new Date(), advanceId),
    );
    expect(owed.map((row) => row.delivery)).toEqual([
      {
        medium: "a4",
        pagePrinterId,
        personId: venue().operatorId,
        deviceId: venue().deviceId,
      },
    ]);
  });

  it("an owed reprint of an advance goes where its payment chose, after the bill's choice moves to another printer", async () => {
    const bar = await chosenReceiptPrinter("Bar");
    const terrace = await chosenReceiptPrinter("Terrace");
    const billId = await fullInvoiceBill("Tasting menu");
    await stage(billId, { medium: "receipt", printerId: bar, deviceId: venue().deviceId });
    expect((await cash(billId, "30.00", { ownReceipt: true })).status).toBe(200);
    const advanceId = await advanceOf(billId);
    await inTx(venue(), async (tx) => {
      await tx.delete(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, advanceId));
      await tx.delete(printJobs).where(eq(printJobs.saleId, advanceId));
    });
    const [order] = await inTx(venue(), (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    const moved = await send(
      venue().app,
      venue().cookie,
      "PUT",
      `/api/working-orders/${billId}/invoice-choice`,
      {
        revision: order!.revision,
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
        invoiceType: "F1",
        recipient: {
          taxId: CUSTOMER_TAX_ID,
          legalName: "Harbour Foods",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        delivery: { medium: "receipt", printerId: terrace },
      },
    );
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);

    expect(await printOwedAfter(advanceId)).toContain(advanceId);

    expect(await jobsOf(advanceId)).toEqual([{ printerId: bar, kind: "document" }]);
  });
});
