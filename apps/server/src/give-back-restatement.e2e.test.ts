import { TORTE } from "./testing/venue-dessert.js";
import { describe, expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { previewCorrectionAmounts } from "@waitron/core";
import { seedReceiptCorrectionByDifferences } from "@waitron/core/test/seeded-corrections.js";
import { billAdvances, invoiceSeries, printJobs, sales, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  correctiveRecordsOf,
  filedInvoiceOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { loginWithPin } from "@waitron/identity";
import { vatMovements } from "@waitron/reporting";
import {
  decimal,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
} from "@waitron/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import type { GiveBackRequest } from "./give-back-plan.js";
import type { GiveBackView } from "./give-back-read.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { ask } from "./testing/full-invoice-give-back.js";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
  takeCashContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { decodeTicket } from "./testing/decode-ticket.js";

let venue: BillVenue;
let reasonId: string;
/** The administrator, holding every right, signed in on the first till; `secondTill`, the second. */
let adminCookie: string;
let secondTill: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      reasonId = (await listAdjustmentReasons(tx))[0]!.id;
      adminCookie = await fixture.adminTillCookie(tx, venue);
      secondTill = await fixture.adminTillCookie(tx, venue, true);
      await tx.run(sql`update device_profiles set capabilities =
        json_insert(capabilities, '$[#]', 'print-receipt') where name = 'Counter till'`);
    });
  },
});

/** A 9.00 receipt of three small beers at 3.00, paid in cash; its sale. */
async function nineEuroReceipt(): Promise<string> {
  const billId = await tabWith(venue, "Small beer", "Small beer", "Small beer");
  await fixture.payPart(venue, billId, { cash: "9.00" });
  return fixture.saleOf(venue, billId);
}

async function linesOf(saleId: string): Promise<GiveBackView["lines"]> {
  const read = await send(venue.app, adminCookie, "GET", `/api/transactions/${saleId}/give-back`);
  expect(read.status, JSON.stringify(read.json)).toBe(200);
  return (read.json as unknown as GiveBackView).lines;
}

/** Presses `request` on `saleId` on the till of `cookie`, which must go through. */
async function gave(saleId: string, request: GiveBackRequest, cookie = adminCookie): Promise<void> {
  const body = await fixture.giveBackBody(venue, cookie, saleId, request, reasonId);
  const answer = await send(
    venue.app,
    cookie,
    "POST",
    `/api/transactions/${saleId}/give-back`,
    body,
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

describe("Give back on a receipt files a restatement while something is left to pay", () => {
  it("files a dish's 3.00 off a 9.00 receipt as an R5 by substitution naming the receipt", async () => {
    const saleId = await nineEuroReceipt();
    const [beer] = await linesOf(saleId);

    await gave(saleId, ask("dishes", "3.00", { lineIds: [beer!.id] }));

    expect(correctiveRecordsOf(venue.db, saleId)).toEqual([
      { type: "R5", by: "replacement", purpose: "corrective", customer: null, total: -300 },
    ]);
    const [corrective] = await venue.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.correctsSaleId, saleId));
    const receipt = filedInvoiceOf(venue.db, saleId);
    const filed = filedInvoiceOf(venue.db, corrective!.id);
    expect(filed).toMatchObject({ correctionKind: "S", total: "6.00" });
    expect(filed.corrects).toEqual([
      { issuerTaxId: receipt.issuerTaxId, number: receipt.number, issuedOn: receipt.issuedOn },
    ]);
  });
});

/** `saleId`'s correctives in number order: each one's id, the version it restates and its record. */
async function correctivesOf(saleId: string) {
  const rows = await venue.db
    .select({ id: sales.id, restates: sales.restatesSaleId })
    .from(sales)
    .where(eq(sales.correctsSaleId, saleId))
    .orderBy(asc(sales.invoiceNumber));
  return rows.map((row) => ({ ...row, filed: filedInvoiceOf(venue.db, row.id) }));
}

/** `FacturasRectificadas` naming the invoice of `saleId`. */
function naming(saleId: string) {
  const { issuerTaxId, number, issuedOn } = filedInvoiceOf(venue.db, saleId);
  return [{ issuerTaxId, number, issuedOn }];
}

describe("Every way to give back on a receipt files what the rule picks", () => {
  it("files goodwill naming no dish as an R5 by substitution, printed as one reduction", async () => {
    const saleId = await nineEuroReceipt();

    await gave(saleId, ask("goodwill", "2.00"));

    const [corrective] = await correctivesOf(saleId);
    expect(corrective!.filed).toMatchObject({ correctionKind: "S", total: "7.00" });
    expect(corrective!.filed.corrects).toEqual(naming(saleId));
    const reprinted = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/transactions/${corrective!.id}/reprint`,
      {},
    );
    expect(reprinted.status, JSON.stringify(reprinted.json)).toBe(200);
    const [job] = await venue.db
      .select()
      .from(printJobs)
      .where(eq(printJobs.saleId, corrective!.id));
    const paper = decodeTicket(job!.payload).split("\n");
    expect(paper.filter((line) => /^\S.* -\d+,\d\d$/u.test(line))).toEqual([
      expect.stringMatching(new RegExp(`^${receiptLabelsFor("es-ES").reduction} +-2,00$`, "u")),
    ]);
  });

  it("files giving back every dish at once by differences, naming the receipt", async () => {
    const saleId = await nineEuroReceipt();
    const lineIds = (await linesOf(saleId)).map((line) => line.id);

    await gave(saleId, ask("dishes", "9.00", { lineIds }));

    const [corrective] = await correctivesOf(saleId);
    expect(corrective!.filed).toMatchObject({ correctionKind: "I", total: "-9.00" });
    expect(corrective!.filed.corrects).toEqual(naming(saleId));
  });

  it("files part of an advance given back as an R5 by substitution naming the advance", async () => {
    const { tabId } = await seatedWith(venue, "Small beer", "Small beer", "Small beer");
    await takeCashContribution(venue, tabId, "6.00", true);
    const [advance] = await venue.db
      .select({ saleId: billAdvances.advanceSaleId })
      .from(billAdvances)
      .where(eq(billAdvances.workingOrderId, tabId));

    await gave(advance!.saleId, ask("goodwill", "2.00"));

    const [corrective] = await correctivesOf(advance!.saleId);
    expect(corrective!.filed).toMatchObject({ correctionKind: "S", total: "4.00" });
    expect(corrective!.filed.corrects).toEqual(naming(advance!.saleId));
  });

  it("files by differences on a receipt already holding a correction by differences", async () => {
    const saleId = await nineEuroReceipt();
    const [beer] = await linesOf(saleId);
    await withTransaction(venue.db, async (tx) => {
      const preview = await previewCorrectionAmounts(
        tx,
        venue.backend,
        brandSaleId(saleId),
        venue.cfg.nodeId,
        { gross: decimal("3.00"), lineIds: [beer!.id] },
        AS_ADMITTED,
      );
      const [series] = await tx
        .select({ id: invoiceSeries.id })
        .from(invoiceSeries)
        .where(
          and(eq(invoiceSeries.nodeId, venue.cfg.nodeId), eq(invoiceSeries.purpose, "corrective")),
        );
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      await seedReceiptCorrectionByDifferences(tx, venue.backend, {
        operationDescription: "Restaurant service",
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: brandSeriesId(series!.id),
        correctsSaleId: brandSaleId(saleId),
        total: negateDecimal(preview.gross),
        lines: preview.lines,
        partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
          rate,
          base: negateDecimal(base),
          tax: negateDecimal(tax),
        })),
        clock: venue.clock,
        authz: { sessionId: session.id },
      });
    });

    // The seeded corrective gave nothing back: its €3.00 goes back on top in the same press.
    await gave(saleId, ask("goodwill", "2.00", { extra: "3.00" }));

    const [seeded, pressed] = await correctivesOf(saleId);
    expect(seeded!.filed).toMatchObject({ correctionKind: "I", total: "-3.00" });
    expect(pressed!.filed).toMatchObject({ correctionKind: "I", total: "-2.00" });
    expect(pressed!.filed.corrects).toEqual(naming(saleId));
  });

  // The 9.00 receipt's 10% is 8.19 and 0.81. Left at 0.04, the restated 0.04 carries VAT that
  // rounds to nothing; left at 0.05 with no VAT, though 10% of 0.05 rounds to a cent, it would file
  // by differences.
  it("restates the receipt left at 0.04, its VAT rounding to nothing", async () => {
    const saleId = await nineEuroReceipt();

    await gave(saleId, ask("goodwill", "8.96"));

    const [corrective] = await correctivesOf(saleId);
    expect(corrective!.filed).toMatchObject({
      correctionKind: "S",
      total: "0.04",
      breakdown: [expect.objectContaining({ rate: "10.00", base: "0.04", vat: "0.00" })],
    });
  });

  it("files by differences a give-back that would restate the receipt as 0.05 with no VAT", async () => {
    const saleId = await nineEuroReceipt();

    await gave(saleId, ask("goodwill", "8.95"));

    const [corrective] = await correctivesOf(saleId);
    expect(corrective!.restates).toBeNull();
    expect(corrective!.filed).toMatchObject({
      correctionKind: "I",
      total: "-8.95",
      breakdown: [expect.objectContaining({ rate: "10.00", base: "-8.14", vat: "-0.81" })],
    });
    expect(corrective!.filed.corrects).toEqual(naming(saleId));
  });

  it("files by differences a give-back that would restate the receipt as VAT on no base", async () => {
    const billId = await tabWith(venue, TORTE, TORTE);
    await fixture.payPart(venue, billId, { cash: "36.00" });
    const saleId = await fixture.saleOf(venue, billId);
    // Each Torte's base rounds down (16.36), so 35.99 given back takes the whole 32.72 base.
    expect(filedInvoiceOf(venue.db, saleId).breakdown).toEqual([
      expect.objectContaining({ rate: "10.00", base: "32.72", vat: "3.28" }),
    ]);

    await gave(saleId, ask("goodwill", "35.99"));

    const [corrective] = await correctivesOf(saleId);
    expect(corrective!.restates).toBeNull();
    expect(corrective!.filed).toMatchObject({
      correctionKind: "I",
      total: "-35.99",
      breakdown: [expect.objectContaining({ rate: "10.00", base: "-32.72", vat: "-3.27" })],
    });
    expect(corrective!.filed.corrects).toEqual(naming(saleId));
  });
});

describe("Two give-backs pressed one after the other on two tills", () => {
  let billId: string;
  let saleId: string;
  let first: Awaited<ReturnType<typeof correctivesOf>>[number];
  let second: Awaited<ReturnType<typeof correctivesOf>>[number];

  async function pressedTwice(): Promise<void> {
    if (saleId !== undefined) return;
    billId = await tabWith(venue, "Small beer", "Small beer", "Small beer");
    await fixture.payPart(venue, billId, { cash: "9.00" });
    saleId = await fixture.saleOf(venue, billId);
    const [beer, other] = await linesOf(saleId);
    await gave(saleId, ask("dishes", "3.00", { lineIds: [beer!.id] }));
    await gave(saleId, ask("dishes", "3.00", { lineIds: [other!.id] }), secondTill);
    [first, second] = await correctivesOf(saleId);
  }

  it("restate the receipt in order, the second naming the first", async () => {
    await pressedTwice();

    expect(first!).toMatchObject({
      restates: saleId,
      filed: { correctionKind: "S", total: "6.00" },
    });
    expect(first!.filed.corrects).toEqual(naming(saleId));
    expect(second!).toMatchObject({
      restates: first!.id,
      filed: { correctionKind: "S", total: "3.00" },
    });
    expect(second!.filed.corrects).toEqual(naming(first!.id));
  });

  it("put each change in the VAT return on the receipt's day", async () => {
    await pressedTwice();
    const receiptDay = filedInvoiceOf(venue.db, saleId).issuedOn.split("-").reverse().join("-");
    const quarter = Math.ceil(Number(receiptDay.slice(5, 7)) / 3) as 1 | 2 | 3 | 4;

    const movements = await withTransaction(venue.db, (tx) =>
      vatMovements(tx, {
        year: Number(receiptDay.slice(0, 4)),
        period: { kind: "quarter", quarter },
      }),
    );

    expect(
      movements
        .filter((row) => [saleId, first!.id, second!.id].includes(row.saleId))
        .map(({ saleId: id, kind, belongsDay, base, tax }) => ({
          id,
          kind,
          belongsDay,
          base: base.toString(),
          tax: tax.toString(),
        })),
    ).toEqual([
      { id: saleId, kind: "invoice", belongsDay: receiptDay, base: "8.19", tax: "0.81" },
      { id: first!.id, kind: "correction", belongsDay: receiptDay, base: "-2.73", tax: "-0.27" },
      { id: second!.id, kind: "correction", belongsDay: receiptDay, base: "-2.72", tax: "-0.28" },
    ]);
  });

  it("leave the bill settled at what is left, its refunds taking nothing more off", async () => {
    await pressedTwice();

    const balance = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/working-orders/${billId}/payments`,
    );

    expect(balance.json).toMatchObject({
      status: "settled",
      total: "3.00",
      received: "3.00",
      outstanding: "0.00",
      overpaid: "0.00",
    });
  });
});
