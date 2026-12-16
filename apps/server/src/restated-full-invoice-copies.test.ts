import { and, eq, inArray } from "drizzle-orm";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { beforeAll, describe, expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { recordCorrection } from "@waitron/core";
import { receiptLabelsFor } from "@waitron/country-packs";
import { invoiceSeries, saleLines, sales, taxpayer, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { correctiveRecordsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  centsToDecimal,
  decimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
} from "@waitron/shared";
import type { GiveBackView } from "./give-back-read.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { composeInvoiceEmail } from "./invoice-email.js";
import { layoutA4Invoice } from "./invoice-layout.js";
import { copyOfSale, renderSaleCopy } from "./orders-invoice-pdf.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import { formatMoney } from "./receipt-money.js";
import { layOutSaleReceipt } from "./receipt-print.js";
import { inTx, provisionBillVenue, send, type BillVenue } from "./testing/bill-venue.js";
import { printedLines } from "./testing/decode-ticket.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { ask, r1, restatedR1 } from "./testing/full-invoice-give-back.js";

let venue: BillVenue;
let reasonId: string;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      reasonId = (await listAdjustmentReasons(tx))[0]!.id;
      adminCookie = await fixture.adminTillCookie(tx, venue);
    });
  },
});

const L = receiptLabelsFor("es-ES");
const money = (amount: string) => formatMoney(amount, "es-ES");
const minus = (copy: string): string => (copy === "paper58" || copy === "paper80" ? "-" : "−");

/** Gives `amount` back in cash off the line `lineId` of `saleId`, as the administrator. */
async function giveBackOff(saleId: string, amount: string, lineId?: string) {
  const request = ask(
    lineId === undefined ? "goodwill" : "dishes",
    amount,
    lineId === undefined ? {} : { lineIds: [lineId] },
  );
  const body = await fixture.giveBackBody(venue, adminCookie, saleId, request, reasonId);
  const given = await send(
    venue.app,
    adminCookie,
    "POST",
    `/api/transactions/${saleId}/give-back`,
    body,
  );
  expect(given.status, JSON.stringify(given.json)).toBe(200);
}

/** A full invoice for a steak at 25.00 and a house salad at 12.00, paid in cash; its sale and the
 * Give back window's line ids, steak first. */
async function steakAndSalad() {
  const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
  const read = await send(venue.app, adminCookie, "GET", `/api/transactions/${saleId}/give-back`);
  const [steak, salad] = (read.json as unknown as GiveBackView).lines;
  return { saleId, steak: steak!.id, salad: salad!.id };
}

/** The sales correcting `saleId`, oldest first. */
const correctiveIds = (saleId: string) =>
  venue.db
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.correctsSaleId, saleId))
    .orderBy(sales.invoiceNumber)
    .then((rows) => rows.map((row) => row.id));

const emailDocument = (saleId: string) =>
  inTx(venue, (tx) => readReceiptEmailDocument(venue.backend, tx, venue.cfg, saleId));

async function pdfText(bytes: Uint8Array): Promise<string> {
  const loading = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: false });
  const pdf = await loading.promise;
  try {
    const parts: string[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const content = await (await pdf.getPage(number)).getTextContent();
      for (const item of content.items) if ("str" in item) parts.push(item.str);
    }
    return parts.join(" ").replace(/\s+/g, " ");
  } finally {
    await loading.destroy();
  }
}

/** Every copy of the corrective `saleId` as text, one string each: the A4 page, the emailed PDF,
 * the downloaded PDF and the reprinted paper at 58 and 80 mm. */
async function copiesOf(saleId: string): Promise<Record<string, string>> {
  const document = await emailDocument(saleId);
  const a4 = layoutA4Invoice(document)
    .flatMap((page) => page.elements.flatMap((each) => (each.kind === "text" ? [each.text] : [])))
    .join(" ");
  const mail = await composeInvoiceEmail({ document });
  const download = await inTx(venue, (tx) =>
    copyOfSale(tx, { backend: venue.backend, tradingContext: venue.cfg }, saleId),
  );
  expect(download.kind).toBe("invoice");
  const paper = (paperWidth: "58mm" | "80mm") =>
    inTx(venue, (tx) =>
      layOutSaleReceipt(
        venue.backend,
        tx,
        venue.cfg,
        saleId,
        true,
        { paperWidth, resolution: "180dpi" },
        null,
      ),
    ).then((bytes) => printedLines(bytes).join(" ").replace(/\s+/g, " "));
  return {
    a4: a4.replace(/\s+/g, " "),
    emailed: await pdfText(mail.attachments![0]!.content as Uint8Array),
    downloaded: await pdfText(await renderSaleCopy(download)),
    paper58: await paper("58mm"),
    paper80: await paper("80mm"),
  };
}

/** The customer the full invoice names, as stored on `saleId`. */
async function customerOf(saleId: string) {
  const [row] = await venue.db
    .select({ name: sales.counterpartyLegalName, taxId: sales.counterpartyTaxId })
    .from(sales)
    .where(eq(sales.id, saleId));
  return row!;
}

const linesOf = (document: ReceiptDocumentInput) =>
  document.result.lines.map(({ gross, listGross, adjustments }) => ({
    gross,
    listGross,
    adjustments: adjustments?.map(({ kind, amount }) => ({ kind, amount })),
  }));

let invoice: Awaited<ReturnType<typeof steakAndSalad>>;
let first: string;

describe("every copy of an R1 restating a full invoice", () => {
  beforeAll(async () => {
    invoice = await steakAndSalad();
    await giveBackOff(invoice.saleId, "10.00", invoice.steak);
    [first] = await correctiveIds(invoice.saleId);
  });

  // 37.00 at 10% is 33.64 and 3.36; 10.00 off the steak is 9.09 and 0.91, leaving 27.00 restated
  // as 24.55 and 2.45.
  it("reads the restated bill, its customer and the amount of the correction", async () => {
    expect(correctiveRecordsOf(venue.db, invoice.saleId)).toEqual([restatedR1(-1000)]);
    const document = await emailDocument(first!);
    const original = await emailDocument(invoice.saleId);
    expect(linesOf(document)).toEqual([
      { gross: "15.00", listGross: "25.00", adjustments: [{ kind: "discount", amount: "10.00" }] },
      { gross: "12.00", listGross: undefined, adjustments: undefined },
    ]);
    expect(document.result.total).toBe("27.00");
    expect(document.result.vatBreakdown).toEqual([{ rate: "10.00", base: "24.55", tax: "2.45" }]);
    expect(document.result.corrects).toMatchObject({
      invoiceNumber: original.result.invoiceNumber,
      inFull: true,
      rectificationAmount: "-10.00",
    });
    const { name, taxId } = await customerOf(first!);
    expect(document.result.recipient).toMatchObject({ legalName: name, taxId });
  });

  it("prints it on the A4 page, the emailed and downloaded PDFs and both paper widths", async () => {
    const copies = await copiesOf(first!);
    const replaced = (await emailDocument(invoice.saleId)).result.invoiceNumber;
    const { name, taxId } = await customerOf(first!);
    for (const [copy, text] of Object.entries(copies)) {
      for (const shown of [
        `${L.replacesInvoiceInFull} ${replaced}`,
        L.rectificationAmount,
        `${minus(copy)}10,00 €`,
        money("27.00"),
        money("24.55"),
        money("2.45"),
        // The rows before VAT: the steak's 22.73 with 9.09 off, and the salad's 10.91.
        "22,73",
        `${minus(copy)}9,09`,
        "10,91",
        name!,
        taxId!,
      ]) {
        expect(text, `${copy} shows ${shown}`).toContain(shown);
      }
      expect(text, copy).not.toContain(L.correctsInvoice);
    }
  });

  it("names the first R1 on a second restatement, which prints the bill as restated twice", async () => {
    await giveBackOff(invoice.saleId, "5.00", invoice.salad);
    const [, second] = await correctiveIds(invoice.saleId);
    expect(correctiveRecordsOf(venue.db, invoice.saleId)).toEqual([
      restatedR1(-1000),
      restatedR1(-500),
    ]);
    const document = await emailDocument(second!);
    const firstNumber = (await emailDocument(first!)).result.invoiceNumber;
    expect(linesOf(document)).toEqual([
      { gross: "15.00", listGross: "25.00", adjustments: [{ kind: "discount", amount: "10.00" }] },
      { gross: "7.00", listGross: "12.00", adjustments: [{ kind: "discount", amount: "5.00" }] },
    ]);
    // 27.00's 24.55 and 2.45 less 5.00's 4.55 and 0.45.
    expect(document.result.total).toBe("22.00");
    expect(document.result.vatBreakdown).toEqual([{ rate: "10.00", base: "20.00", tax: "2.00" }]);
    expect(document.result.corrects).toMatchObject({
      invoiceNumber: firstNumber,
      inFull: true,
      rectificationAmount: "-5.00",
    });
    for (const [copy, text] of Object.entries(await copiesOf(second!))) {
      for (const shown of [
        `${L.replacesInvoiceInFull} ${firstNumber}`,
        L.rectificationAmount,
        `${minus(copy)}5,00 €`,
        money("22.00"),
      ]) {
        expect(text, `${copy} shows ${shown}`).toContain(shown);
      }
    }
  });
});

describe("an R1 giving a full invoice back to zero", () => {
  it("files by differences and prints it as correcting the invoice in full, naming no amount of the correction", async () => {
    const { saleId } = await steakAndSalad();
    await giveBackOff(saleId, "37.00");
    expect(correctiveRecordsOf(venue.db, saleId)).toEqual([r1(-3700)]);
    const [corrective] = await correctiveIds(saleId);
    const document = await emailDocument(corrective!);
    expect(document.result.total).toBe("-37.00");
    expect(document.result.corrects?.inFull).toBeUndefined();
    const replaced = (await emailDocument(saleId)).result.invoiceNumber;
    for (const [copy, text] of Object.entries(await copiesOf(corrective!))) {
      expect(text, copy).toContain(`${L.correctsInvoiceInFull} ${replaced}`);
      expect(text, copy).toContain(`${minus(copy)}37,00 €`);
      expect(text, copy).not.toContain(L.replacesInvoiceInFull);
      expect(text, copy).not.toContain(L.rectificationAmount);
    }
  });
});

/** Corrects the full invoice `saleId` by coffees at 2.20, adding `quantity` naming none of its rows,
 * as a reopened bill's close files it. */
function addCoffee(saleId: string, quantity = 1): Promise<string> {
  return correctCoffee(saleId, [{ quantity, charged: quantity }]);
}

/** Corrects the full invoice `saleId` by one coffee off each of the rows the corrections `added`
 * added, each line naming its row, as a reopened bill's close files it. */
async function takeCoffeesOff(saleId: string, ...added: string[]): Promise<string> {
  const rows = await venue.db.select().from(saleLines).where(inArray(saleLines.saleId, added));
  return correctCoffee(
    saleId,
    added.map((id) => {
      const row = rows.find((each) => each.saleId === id)!;
      return { quantity: -row.quantity / 1000, charged: -1, correctsLineId: row.id };
    }),
  );
}

/** Files a correction of `saleId` with a line for each of `rows`, charging `charged` coffees. */
async function correctCoffee(
  saleId: string,
  rows: { quantity: number; charged: number; correctsLineId?: string }[],
): Promise<string> {
  const charged = rows.reduce((total, row) => total + row.charged, 0);
  return withTransaction(venue.db, async (tx) => {
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const [series] = await tx
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(
        and(
          eq(invoiceSeries.nodeId, venue.cfg.nodeId),
          eq(invoiceSeries.purpose, "full_corrective"),
        ),
      );
    const { saleId: corrective } = await recordCorrection(tx, venue.backend, {
      operationDescription: "Restaurant service",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(series!.id),
      fullInvoice: true,
      correctsSaleId: brandSaleId(saleId),
      total: centsToDecimal(220 * charged),
      lines: rows.map((row, index) => ({
        lineNo: index + 1,
        name: "Coffee",
        descriptions: { "es-ES": "Cafe" },
        quantity: String(row.quantity),
        unitPrice: "2.00",
        vatRate: "10.00",
        lineTotal: centsToDecimal(200 * row.charged),
        lineGross: centsToDecimal(220 * row.charged),
        correctsLineId: row.correctsLineId ?? null,
      })),
      partialVatBreakdown: [
        {
          rate: decimal("10.00"),
          base: centsToDecimal(200 * charged),
          tax: centsToDecimal(20 * charged),
        },
      ],
      clock: venue.clock,
      authz: { sessionId: session.id },
    });
    return corrective;
  });
}

describe("an R1 restating a full invoice with a dish added naming none of its rows", () => {
  // 37.00 at 10% is 33.64 and 3.36; the coffee's 2.00 and 0.20 restate it at 39.20.
  it("prints the dish as a row of its own on every copy, with no reduction", async () => {
    const { saleId } = await steakAndSalad();
    const corrective = await addCoffee(saleId);
    const document = await emailDocument(corrective);
    expect(linesOf(document)).toEqual([
      { gross: "25.00", listGross: undefined, adjustments: undefined },
      { gross: "12.00", listGross: undefined, adjustments: undefined },
      { gross: "2.20", listGross: undefined, adjustments: undefined },
    ]);
    expect(document.result.reductions).toBeUndefined();
    expect(document.result.total).toBe("39.20");
    expect(document.result.vatBreakdown).toEqual([{ rate: "10.00", base: "35.64", tax: "3.56" }]);
    for (const [copy, text] of Object.entries(await copiesOf(corrective))) {
      for (const shown of ["Cafe", money("39.20"), money("35.64"), money("3.56"), "2,00"]) {
        expect(text, `${copy} shows ${shown}`).toContain(shown);
      }
      expect(text, copy).not.toContain(L.reduction);
    }
  });

  // Coffees added on two reopenings, one and then two, and one taken off each: the first row is gone and
  // the second keeps one coffee, 2.00 and 0.20, so the bill restates at 39.20 as above.
  it("prints what is left of a dish added on two reopenings and taken off in part, base and VAT with it", async () => {
    const { saleId } = await steakAndSalad();
    const one = await addCoffee(saleId, 1);
    const two = await addCoffee(saleId, 2);
    const corrective = await takeCoffeesOff(saleId, one, two);
    const document = await emailDocument(corrective);
    expect(linesOf(document)).toEqual([
      { gross: "25.00", listGross: undefined, adjustments: undefined },
      { gross: "12.00", listGross: undefined, adjustments: undefined },
      { gross: "2.20", listGross: "4.40", adjustments: [{ kind: "discount", amount: "2.20" }] },
    ]);
    expect(document.result.lines[2]!.net).toMatchObject({ base: "2.00", tax: "0.20" });
    expect(document.result.reductions).toBeUndefined();
    expect(document.result.total).toBe("39.20");
    expect(document.result.vatBreakdown).toEqual([{ rate: "10.00", base: "35.64", tax: "3.56" }]);
    for (const [copy, text] of Object.entries(await copiesOf(corrective))) {
      for (const shown of ["Cafe", money("39.20"), money("35.64"), money("3.56")]) {
        expect(text, `${copy} shows ${shown}`).toContain(shown);
      }
      expect(text, copy).not.toContain(L.reduction);
    }
  });
});
