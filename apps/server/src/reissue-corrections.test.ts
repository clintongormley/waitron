import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createAdjustmentReason, listAdjustmentReasons } from "@waitron/adjustments";
import { recordReplacement, recordSale, standingCredit } from "@waitron/core";
import { readLiveSeriesIdTx, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose, currentBusinessDay } from "@waitron/reporting";
import {
  decimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  sumDecimals,
} from "@waitron/shared";
import type { GiveBackRequest } from "./give-back-plan.js";
import type { GiveBackView } from "./give-back-read.js";
import { readInvoiceDocument } from "./invoice-document.js";
import { receiptFigures } from "./receipt-facts.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { describeDepartmentOf, filedDescriptions } from "./testing/department-description.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { ask, type Part } from "./testing/full-invoice-give-back.js";
import { inTx, provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { REISSUE_CUSTOMER, reissue } from "./testing/reissued-receipt.js";
import { storedAndFiledFigures } from "./testing/stored-and-filed-figures.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

let venue: BillVenue;
let reasonId: string;
let voidReasonId: string;
/** The administrator, holding every right, signed in on the first till. */
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      reasonId = (await listAdjustmentReasons(tx))[0]!.id;
      voidReasonId = (await createAdjustmentReason(tx, REASONS.houseVoid)).id;
      adminCookie = await fixture.adminTillCookie(tx, venue);
    });
  },
});

const readGiveBack = (saleId: string) =>
  send(venue.app, adminCookie, "GET", `/api/transactions/${saleId}/give-back`);

const giveBody = (saleId: string, request: GiveBackRequest) =>
  fixture.giveBackBody(venue, adminCookie, saleId, request, reasonId);

const give = (saleId: string, body: unknown) =>
  send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/give-back`, body);

async function givenBack(saleId: string, request: GiveBackRequest) {
  const answer = await give(saleId, await giveBody(saleId, request));
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(answer.json).toMatchObject({ parts: [{ kind: "correction", state: "completed" }] });
}

async function giveBackView(saleId: string): Promise<GiveBackView> {
  const read = await readGiveBack(saleId);
  expect(read.status, JSON.stringify(read.json)).toBe(200);
  return read.json as unknown as GiveBackView;
}

/** Every corrective filed against `saleId`, oldest first: its total in cents, the invoice kind it
 * was filed as, and the number of the invoice its record names as rectified. */
function correctivesNaming(saleId: string) {
  return venue.db.all<{ id: string; total: number; kind: string; names: string }>(sql`
    select s.id as id, s.total as total, r.tipo_factura as kind,
           json_extract(r.facturas_rectificadas, '$.IDFacturaRectificada[0].NumSerieFactura') as names
    from sales s join verifactu_records r on r.sale_id = s.id and r.tipo_registro = 'alta'
    where s.corrects_sale_id = ${saleId} and s.replaces_original = 0
    order by s.issued_at, s.invoice_number`);
}

/** The number AEAT holds `saleId`'s invoice under. */
function filedNumberOf(saleId: string): string {
  return venue.db.all<{ n: string }>(
    sql`select num_serie_factura as n from verifactu_records
        where sale_id = ${saleId} and tipo_registro = 'alta'`,
  )[0]!.n;
}

/** Every refund paid from `saleId`'s payments, in cents, oldest first, with the payment method
 * and the cancel it pays. */
function refundsOf(saleId: string) {
  return venue.db.all<{ applied: number; method: string; state: string; cancel: string | null }>(
    sql`
    select r.applied_amount as applied, t.method as method, r.state as state,
           (select a.adjustment_id from adjustment_refunds a where a.refund_id = r.id) as cancel
    from refunds r join tenders t on t.id = r.tender_id
    where r.sale_id = ${saleId} order by r.created_at`,
  );
}

/** How many sales, records, bills and voids there are: what a Cancel or a Reopen would add to. */
const written = () =>
  venue.db.all(sql`
    select (select count(*) from sales) as sales,
           (select count(*) from verifactu_records) as records,
           (select count(*) from working_orders) as bills,
           (select count(*) from sale_voids) as voids`)[0];

/** How many refunds, corrections, sales and fiscal records there are: what a Give back adds to. */
const givenBackCounts = () =>
  venue.db.all(sql`
    select (select count(*) from refunds) as refunds,
           (select count(*) from invoice_corrections) as corrections,
           (select count(*) from sales) as sales,
           (select count(*) from verifactu_records) as records`)[0];

/** The sale's lines as stored: line number, quantity in thousandths, and gross in cents. */
function linesOf(saleId: string) {
  return venue.db.all<{ lineNo: number; quantity: number; gross: number }>(sql`
    select line_no as lineNo, quantity, line_gross as gross from sale_lines
    where sale_id = ${saleId} order by line_no`);
}

/** A receipt for one Small beer (3.00, line 1) and two Small beers on one line (6.00, line 2) —
 * §4's beer and chips — paid with `part`. */
async function receipt(part: Part = { reader: "9.00" }, ...more: Part[]) {
  const billId = await tabWith(venue, "Small beer");
  await inTx(venue, (tx) =>
    addTabRound(tx, venue.cfg, billId, [
      { menuItemId: venue.offerFor("Small beer"), quantity: "2" },
    ]),
  );
  for (const each of [part, ...more]) await fixture.payPart(venue, billId, each);
  const saleId = brandSaleId(await fixture.saleOf(venue, billId));
  return { billId, saleId };
}

/** §4: the receipt, its beer given back through Give back, then made a full invoice. */
async function swapped(part: Part = { reader: "9.00" }) {
  const sold = await receipt(part);
  const way = "reader" in part ? fixture.tenderOf(venue, sold.saleId, "card") : "cash";
  const [beer] = (await giveBackView(sold.saleId)).lines;
  await givenBack(sold.saleId, ask("dishes", "3.00", { way, lineIds: [beer!.id] }));
  const { creditSaleId, invoiceSaleId } = await reissue(venue, sold.saleId);
  return { ...sold, way, creditSaleId, invoiceSaleId };
}

/** The rows the full invoice `saleId` prints, on receipt paper and on its A4 document. */
async function printedRows(saleId: string) {
  const documents = await inTx(venue, async (tx) => {
    const paper = await readTransactionReceipt(venue.backend, tx, venue.cfg, saleId);
    return [
      {
        result: paper,
        issuer: paper.issuer!,
        receipt: paper.receiptTrim,
        invoiceLocale: paper.locale,
        namesLocale: paper.namesLocale,
      },
      await readInvoiceDocument(venue.backend, tx, venue.cfg, saleId),
    ];
  });
  return documents.map((document) =>
    receiptFigures(document)
      .sections.flatMap((section) => (section.kind === "filed" ? section.rows : []))
      .map(({ kind, units, item, unitPrice, amountExVat, chargedWithVat }) => ({
        kind,
        units,
        item,
        ...(unitPrice === undefined ? {} : { unitPrice }),
        amountExVat,
        chargedWithVat,
      })),
  );
}

/** The replacement of the full invoice `saleId`, filed after AEAT refused it. */
function replacedFullInvoice(saleId: string) {
  return inTx(venue, async (tx) => {
    await refusedByAeat(tx, brandSaleId(saleId));
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const { saleId: replacement } = await recordReplacement(tx, venue.backend, {
      operationDescription: "Restaurante",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "full_corrective")),
      correctsSaleId: brandSaleId(saleId),
      authz: { sessionId: session.id },
      clock: venue.clock,
    });
    return replacement;
  });
}

describe("a refund after the swap", () => {
  it("pressed on FS/123, files an R1 naming FF/12, pays from the receipt's card, and leaves FS/123 owing 3.00", async () => {
    const { saleId, way, invoiceSaleId } = await swapped();

    const answer = await give(saleId, await giveBody(saleId, ask("goodwill", "3.00", { way })));

    // The till words its print instructions for a corrective invoice from this `corrective`.
    expect(answer).toMatchObject({
      status: 200,
      json: {
        parts: [
          {
            kind: "correction",
            state: "completed",
            corrective: { customerName: REISSUE_CUSTOMER.legalName },
          },
        ],
      },
    });
    expect(correctivesNaming(invoiceSaleId)).toEqual([
      expect.objectContaining({ total: -300, kind: "R1", names: filedNumberOf(invoiceSaleId) }),
    ]);
    expect(refundsOf(saleId)).toEqual([
      { applied: 300, method: "card", state: "completed", cancel: null },
      { applied: 300, method: "card", state: "completed", cancel: null },
    ]);
    const left = (await giveBackView(saleId)).lines.map((line) => [line.gross, line.left]);
    expect(left).toEqual([
      ["0.00", "0.00"],
      ["6.00", "3.00"],
    ]);
  });

  it("files the R1 with the description FF/12 was filed with, not FS/123's or the department's current one", async () => {
    const { saleId } = await receipt({ cash: "9.00" });
    const [receiptWords] = filedDescriptions(venue, saleId);
    expect(receiptWords).toBeTruthy();
    const { invoiceSaleId } = await reissue(venue, saleId, "Older full invoice wording");
    expect(filedDescriptions(venue, invoiceSaleId)).toEqual(["Older full invoice wording"]);
    expect(receiptWords).not.toBe("Older full invoice wording");
    describeDepartmentOf(venue, saleId, "Changed wording");

    await givenBack(saleId, ask("goodwill", "3.00"));

    const [corrective] = correctivesNaming(invoiceSaleId);
    expect(corrective).toMatchObject({ kind: "R1" });
    expect(filedDescriptions(venue, corrective!.id)).toEqual(["Older full invoice wording"]);
  });
});

describe("the credit", () => {
  it("refuses Give back on FS/140, its read, its preview and its press, with reason credit, writing nothing", async () => {
    const { saleId, creditSaleId } = await swapped({ cash: "9.00" });
    const refused = {
      status: 409,
      json: { code: "sale.correction_not_admitted", params: { reason: "credit" } },
    };
    expect(await readGiveBack(creditSaleId)).toEqual(refused);
    expect(
      await send(
        venue.app,
        adminCookie,
        "POST",
        `/api/transactions/${creditSaleId}/give-back/preview`,
        ask("goodwill", "1.00"),
      ),
    ).toEqual(refused);

    // FS/140's preview is refused, so the press carries the parts the receipt's preview answers.
    const body = await giveBody(saleId, ask("goodwill", "1.00"));
    const before = givenBackCounts();
    expect(await give(creditSaleId, body)).toEqual(refused);
    expect(givenBackCounts()).toEqual(before);
  });

  it("refuses Give back's read on the credit's replacement with reason credit", async () => {
    const { creditSaleId } = await swapped({ cash: "9.00" });
    const replacement = await inTx(venue, async (tx) => {
      await refusedByAeat(tx, creditSaleId);
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      return recordReplacement(tx, venue.backend, {
        operationDescription: "Restaurante",
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "corrective")),
        correctsSaleId: brandSaleId(creditSaleId),
        authz: { sessionId: session.id },
        clock: venue.clock,
      });
    });

    expect(await readGiveBack(replacement.saleId)).toEqual({
      status: 409,
      json: { code: "sale.correction_not_admitted", params: { reason: "credit" } },
    });
  });
});

describe("a correction opened from FF/12 itself", () => {
  it("is accepted and files an R1 paid from the receipt's payments", async () => {
    const { saleId, way, invoiceSaleId } = await swapped();

    await givenBack(invoiceSaleId, ask("goodwill", "3.00", { way }));

    expect(correctivesNaming(invoiceSaleId)).toEqual([
      expect.objectContaining({ total: -300, kind: "R1", names: filedNumberOf(invoiceSaleId) }),
    ]);
    expect(refundsOf(saleId)).toEqual([
      { applied: 300, method: "card", state: "completed", cancel: null },
      { applied: 300, method: "card", state: "completed", cancel: null },
    ]);
  });
});

describe("the payment routes the Give back window calls with FF/12's id", () => {
  /** The receipt paid 4.00 in cash and 5.00 on the reader, made a full invoice. */
  async function paidTwoWays() {
    const sold = await receipt({ cash: "4.00" }, { reader: "5.00" });
    const { invoiceSaleId } = await reissue(venue, sold.saleId);
    return { ...sold, invoiceSaleId, card: fixture.tenderOf(venue, sold.saleId, "card") };
  }

  it("reads the receipt's payments as refundable", async () => {
    const { saleId, invoiceSaleId, card } = await paidTwoWays();
    const read = (id: string) =>
      send(venue.app, adminCookie, "GET", `/api/transactions/${id}/refundable-tenders`);
    const fromReceipt = await read(saleId);
    expect(fromReceipt.status, JSON.stringify(fromReceipt.json)).toBe(200);
    expect(fromReceipt.json).toEqual([
      expect.objectContaining({ method: "cash", appliedRemaining: "4.00" }),
      expect.objectContaining({ tenderId: card, method: "card", appliedRemaining: "5.00" }),
    ]);
    expect(await read(invoiceSaleId)).toEqual(fromReceipt);
  });

  // The till sends and saves a correction's card leg under the sale the correction names, and
  // takes the answer as its own only when it names that same sale.
  it("pays a correction's card leg from the receipt's card, answering on the receipt the correction names by either id", async () => {
    const { saleId, invoiceSaleId, card } = await paidTwoWays();
    const opened = await give(
      invoiceSaleId,
      await giveBody(invoiceSaleId, ask("goodwill", "6.00")),
    );
    expect(opened.status, JSON.stringify(opened.json)).toBe(200);
    const correctionId = (opened.json as { parts: { correctionId?: string }[] }).parts.find(
      (part) => part.correctionId !== undefined,
    )!.correctionId!;
    const correction = await send(
      venue.app,
      adminCookie,
      "GET",
      `/api/invoice-corrections/${correctionId}`,
    );
    expect(correction).toMatchObject({ status: 200, json: { saleId } });

    const press = {
      submissionId: randomUUID(),
      tenderId: card,
      appliedAmount: "2.00",
      tipAmount: "0.00",
      reason: "Goodwill",
      invoiceCorrectionId: correctionId,
      override: { personId: venue.adminId, pin: "1234" },
    };
    const refundBy = (id: string) =>
      send(venue.app, adminCookie, "POST", `/api/transactions/${id}/refunds`, press);
    const leg = await refundBy(invoiceSaleId);

    expect(leg).toMatchObject({
      status: 200,
      json: { saleId, state: "completed", appliedAmount: "2.00" },
    });
    const refundId = (leg.json as { id: string }).id;
    expect(await refundBy(saleId)).toEqual(leg);
    expect(await refundBy(invoiceSaleId)).toEqual(leg);
    expect(
      await send(venue.app, adminCookie, "GET", `/api/tender-refunds/${refundId}`),
    ).toMatchObject({ status: 200, json: { id: refundId, saleId } });
    expect(refundsOf(saleId)).toEqual([
      { applied: 400, method: "cash", state: "completed", cancel: null },
      { applied: 200, method: "card", state: "completed", cancel: null },
    ]);
    expect(correctivesNaming(invoiceSaleId)).toEqual([
      expect.objectContaining({ total: -600, kind: "R1" }),
    ]);
  });
});

describe("the full invoice after one of two chips was given back", () => {
  it("reads 2 × chips, charged 3.00", async () => {
    const sold = await receipt({ cash: "9.00" });
    const [, chips] = (await giveBackView(sold.saleId)).lines;
    await givenBack(sold.saleId, ask("dishes", "3.00", { lineIds: [chips!.id] }));

    const { invoiceSaleId } = await reissue(venue, sold.saleId);

    expect(linesOf(invoiceSaleId)).toEqual([
      { lineNo: 1, quantity: 1000, gross: 300 },
      { lineNo: 2, quantity: 2000, gross: 300 },
    ]);
  });

  it("prints 2 × chips at the receipt's price, less a discount of what was given back, on paper and A4", async () => {
    // A Steak (25.00, line 1) and two Small beers on one line (6.00, line 2), paid 31.00.
    const billId = await tabWith(venue, "Steak");
    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, billId, [
        { menuItemId: venue.offerFor("Small beer"), quantity: "2" },
      ]),
    );
    await fixture.payPart(venue, billId, { cash: "31.00" });
    const receiptId = brandSaleId(await fixture.saleOf(venue, billId));
    const [, beers] = (await giveBackView(receiptId)).lines;
    await givenBack(receiptId, ask("dishes", "3.00", { lineIds: [beers!.id] }));
    const { invoiceSaleId } = await reissue(venue, receiptId);

    const documents = await inTx(venue, async (tx) => {
      const paper = await readTransactionReceipt(venue.backend, tx, venue.cfg, invoiceSaleId);
      return [
        {
          result: paper,
          issuer: paper.issuer!,
          receipt: paper.receiptTrim,
          invoiceLocale: paper.locale,
          namesLocale: paper.namesLocale,
        },
        await readInvoiceDocument(venue.backend, tx, venue.cfg, invoiceSaleId),
      ];
    });
    for (const document of documents) {
      const rows = receiptFigures(document).sections.flatMap((section) =>
        section.kind === "filed" ? section.rows : [],
      );
      // The Steak prints as filed: its base is its share of what is left (N5), so it takes no
      // discount for that cent. The line of two keeps its quantity and price, and what was given
      // back prints beneath it as a discount (N5).
      expect(
        rows.map(({ kind, units, unitPrice, amountExVat, chargedWithVat }) => ({
          kind,
          units,
          unitPrice,
          amountExVat,
          chargedWithVat,
        })),
      ).toEqual([
        {
          kind: "line",
          units: "1",
          unitPrice: "22.73",
          amountExVat: "22.72",
          chargedWithVat: "25.00",
        },
        {
          kind: "line",
          units: "2",
          unitPrice: "2.73",
          amountExVat: "5.45",
          chargedWithVat: "6.00",
        },
        { kind: "discount", units: "", amountExVat: "-2.72", chargedWithVat: "-3.00" },
      ]);
      // The printed amounts come to the invoice's base.
      expect(sumDecimals(rows.map((row) => decimal(row.amountExVat!)))).toBe(
        document.result.vatBreakdown[0]!.base,
      );
    }
  });
});

describe("Cancel and Reopen of FS/123's bill after the swap", () => {
  const cancelAndReopen = async (billId: string) => ({
    cancel: await send(venue.app, adminCookie, "POST", `/api/working-orders/${billId}/cancel`, {
      reason: "Wrong table",
    }),
    reopen: await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/working-orders/${billId}/split-after-print`,
      {},
    ),
  });

  // A paid bill is neither cancelled nor reopened, whatever its invoice.
  it("refuses both as working_order.not_placed, as for a paid full invoice's bill and a paid receipt's, writing nothing", async () => {
    const swappedBill = (await swapped({ cash: "9.00" })).billId;
    const fullBill = (await fixture.fullInvoice(venue, { cash: "37.00" })).billId;
    const receiptBill = (await receipt({ cash: "9.00" })).billId;
    const before = written();
    const notPlaced = (billId: string) => ({
      status: 409,
      json: { code: "working_order.not_placed", params: { workingOrderId: billId } },
    });
    for (const billId of [swappedBill, fullBill, receiptBill])
      expect(await cancelAndReopen(billId)).toEqual({
        cancel: notPlaced(billId),
        reopen: notPlaced(billId),
      });
    expect(written()).toEqual(before);
  });
});

describe("a dish of FS/123 cancelled after the swap", () => {
  it("is paired with its line on FF/12 by line number, and its money goes back on the R1 for that line", async () => {
    const { billId, saleId, invoiceSaleId } = await swapped({ cash: "9.00" });
    const cancelId = await fixture.refundableCancelFor(venue, billId, 2, voidReasonId);
    const [beer, chips] = venue.db.all<{ id: string }>(
      sql`select id from sale_lines where sale_id = ${invoiceSaleId} order by line_no`,
    );

    const { lines } = await giveBackView(saleId);
    expect(lines).toEqual([
      expect.objectContaining({ id: beer!.id, left: "0.00", cancelIds: [], cancelled: null }),
      expect.objectContaining({
        id: chips!.id,
        cancelIds: [cancelId],
        cancelled: expect.objectContaining({ owed: "3.00" }),
      }),
    ]);

    await givenBack(
      saleId,
      ask("dishes", "3.00", { lineIds: [chips!.id], fromCancel: [cancelId] }),
    );

    expect(correctivesNaming(invoiceSaleId)).toEqual([
      expect.objectContaining({ total: -300, kind: "R1", names: filedNumberOf(invoiceSaleId) }),
    ]);
    const [r1] = correctivesNaming(invoiceSaleId);
    expect(
      venue.db.all(sql`select corrects_line_id as line from sale_lines where sale_id = ${r1!.id}`),
    ).toEqual([{ line: chips!.id }]);
    expect(refundsOf(saleId)).toEqual([
      { applied: 300, method: "cash", state: "completed", cancel: null },
      { applied: 300, method: "cash", state: "completed", cancel: cancelId },
    ]);
  });
});

describe("FF/12 replaced, AEAT having refused it", () => {
  const LAGER = "Glass of lager";
  /** The line of two lagers, as FF/12 prints it. */
  const two = {
    kind: "line",
    units: "2",
    item: LAGER,
    unitPrice: "2.73",
    amountExVat: "5.45",
    chargedWithVat: "6.00",
  };

  it("prints the beer given back in full at its price, less a 100% discount, on paper and A4", async () => {
    const { invoiceSaleId } = await swapped({ cash: "9.00" });

    const replacement = await replacedFullInvoice(invoiceSaleId);

    const rows = [
      {
        kind: "line",
        units: "1",
        item: LAGER,
        unitPrice: "2.73",
        amountExVat: "2.73",
        chargedWithVat: "3.00",
      },
      {
        kind: "discount",
        units: "",
        item: "Descuento 100\u00a0%",
        amountExVat: "-2.73",
        chargedWithVat: "-3.00",
      },
      two,
    ];
    expect(await printedRows(invoiceSaleId)).toEqual([rows, rows]);
    expect(await printedRows(replacement)).toEqual([rows, rows]);
  });

  it("prints a beer given back in part at its price, less a discount of what was given back, on paper and A4", async () => {
    const sold = await receipt({ cash: "9.00" });
    const [beer] = (await giveBackView(sold.saleId)).lines;
    await givenBack(sold.saleId, ask("dishes", "1.00", { way: "cash", lineIds: [beer!.id] }));
    const { invoiceSaleId } = await reissue(venue, sold.saleId);

    const replacement = await replacedFullInvoice(invoiceSaleId);

    const rows = [
      {
        kind: "line",
        units: "1",
        item: LAGER,
        unitPrice: "2.73",
        amountExVat: "2.73",
        chargedWithVat: "3.00",
      },
      {
        kind: "discount",
        units: "",
        item: "Descuento",
        amountExVat: "-0.91",
        chargedWithVat: "-1.00",
      },
      two,
    ];
    expect(await printedRows(invoiceSaleId)).toEqual([rows, rows]);
    expect(await printedRows(replacement)).toEqual([rows, rows]);
  });
});

describe("FS/123 replaced after the swap, AEAT having refused it", () => {
  /** The day's close for this box: its VAT summary and counts. */
  const close = (businessDay: string) =>
    inTx(venue, (tx) =>
      computeDailyClose(tx, {
        cutoverChanges: [],
        nodeIds: [venue.cfg.nodeId],
        businessDay,
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
      }),
    ).then(({ vat, counts }) => ({ vat, counts }));

  it("leaves the day's report counting the meal once", async () => {
    const businessDay = currentBusinessDay({
      timeZone: "Europe/Madrid",
      dayCutover: "05:00",
      cutoverChanges: [],
    });
    const before = await close(businessDay);
    const { saleId } = await swapped({ cash: "9.00" });
    const swappedDay = await close(businessDay);
    expect(swappedDay.vat.grossTotal).toBe(String((Number(before.vat.grossTotal) + 6).toFixed(2)));

    await inTx(venue, async (tx) => {
      await refusedByAeat(tx, saleId);
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      await recordReplacement(tx, venue.backend, {
        operationDescription: "Restaurante",
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "corrective")),
        correctsSaleId: saleId,
        authz: { sessionId: session.id },
        clock: venue.clock,
      });
    });

    expect(await close(businessDay)).toEqual(swappedDay);
  });
});

describe("a dish given back in full before the swap", () => {
  /** A cash receipt for a beer at 21% (3.00, line 1) and chips at 10% (6.00, line 2), so the
   * beer alone holds its rate. */
  function twoRateReceipt() {
    return inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
      const line = (lineNo: number, name: string, rate: string, base: string, gross: string) => ({
        lineNo,
        name,
        descriptions: { [venue.cfg.locale]: name },
        quantity: "1",
        unitPrice: base,
        vatRate: rate,
        lineTotal: base,
        lineGross: gross,
      });
      const sold = await recordSale(tx, venue.backend, {
        operationDescription: "Restaurante",
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: venue.seriesId,
        locale: venue.cfg.locale,
        invoiceLocales: [venue.cfg.locale],
        total: "9.00",
        lines: [
          line(1, "Beer", "21.00", "2.48", "3.00"),
          line(2, "Chips", "10.00", "5.45", "6.00"),
        ],
        clock: venue.clock,
        settlement: {
          kind: "immediate",
          tenders: [{ method: "cash", amount: "9.00", tipAmount: "0.00", settledAt: new Date() }],
        },
        operatorId: venue.operatorId,
      });
      return sold.saleId;
    });
  }

  async function madeFull(saleId: string) {
    const made = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/transactions/${saleId}/full-invoice`,
      {
        recipient: { ...REISSUE_CUSTOMER, address: "Calle Mayor 2, 28013 Madrid, Madrid" },
      },
    );
    expect(made.status, JSON.stringify(made.json)).toBe(200);
    return venue.db.all<{ credit: string; invoice: string }>(
      sql`select credit_sale_id as credit, invoice_sale_id as invoice from sale_reissues
          where original_sale_id = ${saleId}`,
    )[0]!;
  }

  const storedLines = (saleId: string) =>
    venue.db.all(sql`
      select line_no as lineNo, vat_rate as rate, line_gross as gross, list_gross as list
      from sale_lines where sale_id = ${saleId} order by line_no`);

  /** The breakdown filed with AEAT for `saleId`: rate, base and tax as the record holds them. */
  const filedBreakdown = (saleId: string) =>
    filedInvoiceOf(venue.db, saleId).breakdown.map(({ rate, base, vat }) => [rate, base, vat]);

  it("prints the beer on the full invoice at its price, less a 100% discount, on paper and A4", async () => {
    const saleId = await twoRateReceipt();
    const [beer] = (await giveBackView(saleId)).lines;
    await givenBack(saleId, ask("dishes", "3.00", { way: "cash", lineIds: [beer!.id] }));

    const { invoice } = await madeFull(saleId);

    const rows = [
      {
        kind: "line",
        units: "1",
        item: "Beer",
        unitPrice: "2.48",
        amountExVat: "2.48",
        chargedWithVat: "3.00",
      },
      {
        kind: "discount",
        units: "",
        item: "Descuento 100\u00a0%",
        amountExVat: "-2.48",
        chargedWithVat: "-3.00",
      },
      {
        kind: "line",
        units: "1",
        item: "Chips",
        unitPrice: "5.45",
        amountExVat: "5.45",
        chargedWithVat: "6.00",
      },
    ];
    expect(await printedRows(invoice)).toEqual([rows, rows]);
  });

  it("keeps the beer at 0.00 under its list price on the credit and the full invoice, filing no group at its emptied rate", async () => {
    const saleId = await twoRateReceipt();
    const [beer] = (await giveBackView(saleId)).lines;
    await givenBack(saleId, ask("dishes", "3.00", { way: "cash", lineIds: [beer!.id] }));

    const { credit, invoice } = await madeFull(saleId);

    expect(storedLines(invoice)).toEqual([
      { lineNo: 1, rate: 2100, gross: 0, list: 300 },
      { lineNo: 2, rate: 1000, gross: 600, list: 600 },
    ]);
    expect(storedLines(credit)).toEqual([
      { lineNo: 1, rate: 2100, gross: 0, list: -300 },
      { lineNo: 2, rate: 1000, gross: -600, list: -600 },
    ]);
    expect(filedBreakdown(invoice)).toEqual([["10.00", "5.45", "0.55"]]);
    expect(filedBreakdown(credit)).toEqual([["10.00", "-5.45", "-0.55"]]);
    const listed = (await giveBackView(saleId)).lines.map((line) => [line.gross, line.left]);
    expect(listed).toEqual([
      ["0.00", "0.00"],
      ["6.00", "6.00"],
    ]);
    await givenBack(saleId, ask("goodwill", "3.00", { way: "cash" }));
    const [r1] = correctivesNaming(invoice);
    expect(r1).toMatchObject({ total: -300, kind: "R1" });
    // The invoice's 6.00 at 10% is 5.45 and 0.55; less the 3.00 (2.73 and 0.27) given back, the R1
    // restates it at 3.00, 2.72 and 0.28, still filing no group at the emptied 21%.
    expect(await storedAndFiledFigures(venue.db, r1!.id)).toEqual({
      stored: {
        total: -300,
        vatBreakdown: [{ rate: "10.00", base: "-2.73", tax: "-0.27" }],
        restatedTotal: 300,
        restatedVatBreakdown: [{ rate: "10.00", base: "2.72", tax: "0.28" }],
      },
      filed: {
        kind: "R1",
        correctionKind: "S",
        total: "3.00",
        breakdown: [["10.00", "2.72", "0.28"]],
        rectification: { base: "5.45", vat: "0.55" },
        errors: [],
      },
    });
    const standing = await inTx(venue, (tx) => standingCredit(tx, brandSaleId(invoice)));
    expect(standing.lines.map((line) => [line.lineNo, line.lineTotal, line.lineGross])).toEqual([
      [1, "0.00", "0.00"],
      [2, "-2.72", "-3.00"],
    ]);
    expect(standing.vatBreakdown).toEqual([{ rate: "10.00", base: "-2.72", tax: "-0.28" }]);
  });
});

describe("a receipt given back by differences down to a few cents", () => {
  /** A cash receipt for a steak at 10% (37.00), `back` given back in cash as goodwill. */
  async function leaving(back: string) {
    const saleId = await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
      const sold = await recordSale(tx, venue.backend, {
        operationDescription: "Restaurante",
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: venue.seriesId,
        locale: venue.cfg.locale,
        invoiceLocales: [venue.cfg.locale],
        total: "37.00",
        lines: [
          {
            lineNo: 1,
            name: "Steak",
            descriptions: { [venue.cfg.locale]: "Steak" },
            quantity: "1",
            unitPrice: "33.64",
            vatRate: "10.00",
            lineTotal: "33.64",
            lineGross: "37.00",
          },
        ],
        clock: venue.clock,
        settlement: {
          kind: "immediate",
          tenders: [{ method: "cash", amount: "37.00", tipAmount: "0.00", settledAt: new Date() }],
        },
        operatorId: venue.operatorId,
      });
      return sold.saleId;
    });
    await givenBack(saleId, ask("goodwill", back));
    return saleId;
  }

  const makeFull = (saleId: string, path = "full-invoice") =>
    send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/${path}`, {
      recipient: { ...REISSUE_CUSTOMER, address: "Calle Mayor 2, 28013 Madrid, Madrid" },
    });

  it("refuses making a 0.05 left a full invoice, and its preview, writing nothing", async () => {
    const saleId = await leaving("36.95");
    expect(correctivesNaming(saleId).map(({ kind, total }) => [kind, total])).toEqual([
      ["R5", -3695],
    ]);
    const before = written();
    const refused = {
      status: 409,
      json: {
        code: "sale.reissue_not_admitted",
        params: { saleId, reason: "left_not_invoiceable" },
      },
    };

    expect(await makeFull(saleId)).toEqual(refused);
    expect(await makeFull(saleId, "full-invoice/preview")).toEqual(refused);
    expect(written()).toEqual(before);
  });

  it("makes a 0.04 left a full invoice", async () => {
    const saleId = await leaving("36.96");

    const made = await makeFull(saleId);

    expect(made.status, JSON.stringify(made.json)).toBe(200);
  });
});
