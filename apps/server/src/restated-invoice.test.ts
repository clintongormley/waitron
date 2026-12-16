import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  previewCorrectionAmounts,
  recordCorrection,
  recordReplacement,
  recordSale,
} from "@waitron/core";
import { seedReceiptCorrectionByDifferences } from "@waitron/core/test/seeded-corrections.js";
import type { RecordSaleLine } from "@waitron/core";
import {
  allocateInvoiceNumber,
  invoiceCorrections,
  invoiceSeries,
  readLiveSeriesIdTx,
  taxpayer,
  saleLines,
  sales,
  withTransaction,
  workingOrderLines,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { VatBreakdownLine } from "@waitron/fiscal";
import {
  centsToDecimal,
  compareDecimal,
  decimal,
  negateDecimal,
  subtractDecimal,
  sumDecimals,
  thousandthsToDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  type SaleId,
} from "@waitron/shared";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import { readRestatedInvoice } from "./restated-invoice.js";
import { receiptFigures } from "./receipt-facts.js";
import type { TillSaleResult } from "./till-sale.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { linkSaleDishes } from "./order-portions.js";
import { provisionBillVenue, tabWith, type BillVenue } from "./testing/bill-venue.js";
import { giveBackCash } from "./testing/invoice-correction.js";

let v: BillVenue;
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
beforeEach(async () => {
  v = await provisionBillVenue(suite.db);
  await v.db.update(taxpayer).set({ taxpayerDomicile: "Calle Mayor 1, Madrid" });
});
afterEach(() => {
  vi.useRealTimers();
});

function line(
  lineNo: number,
  name: string,
  quantity: string,
  unitPrice: string,
  vatRate: string,
  lineTotal: string,
  lineGross: string,
  extra: Partial<RecordSaleLine> = {},
): RecordSaleLine {
  return {
    lineNo,
    name,
    descriptions: { "en-GB": name },
    quantity,
    unitPrice,
    vatRate,
    lineTotal,
    lineGross,
    ...extra,
  };
}

/** One beer (3.00) and two chips (6.00), both at 10 %: 9.00. */
const BEER_AND_CHIPS = [
  line(1, "Beer", "1", "2.73", "10.00", "2.73", "3.00"),
  line(2, "Chips", "2", "2.725", "10.00", "5.45", "6.00"),
];

/** Issues `lines`; with `full`, as a full invoice to a customer. */
async function issue(lines: RecordSaleLine[], total: string, full = false): Promise<SaleId> {
  const { saleId } = await withTransaction(v.db, async (tx) =>
    recordSale(tx, v.backend, {
      origin: v.cfg.origin,
      nodeId: v.cfg.nodeId,
      seriesId: full
        ? brandSeriesId(await readLiveSeriesIdTx(tx, v.cfg.nodeId, "full"))
        : v.seriesId,
      ...(full && {
        counterparty: { taxId: "12345678Z", legalName: "Harbour Foods SL", countryCode: "ES" },
        recipientAddress: "Calle del Puerto 3, Valencia",
      }),
      locale: "en-GB",
      invoiceLocales: ["en-GB"],
      operationDescription: "Restaurant service",
      total,
      lines,
      // Paid in cash: the give-back flow takes money back only from a settled sale.
      settlement: {
        kind: "immediate",
        tenders: [{ method: "cash", amount: total, tipAmount: "0.00", settledAt: new Date() }],
      },
      clock: v.clock,
    }),
  );
  return saleId;
}

/** A coffee (2.20 at 10 %) added on a line naming no invoice line, and the same taken off. */
const COFFEE = line(1, "Coffee", "1", "2.00", "10.00", "2.00", "2.20");
const COFFEE_OFF = line(1, "Coffee", "-1", "2.00", "10.00", "-2.00", "-2.20");
const TWO_COFFEES = line(1, "Coffee", "2", "2.00", "10.00", "4.00", "4.40");
const TWO_COFFEES_OFF = line(1, "Coffee", "-2", "2.00", "10.00", "-4.00", "-4.40");

/** A dish line on a fresh bill, for linking filed rows to in `sale_line_dishes`. */
async function dishLine(): Promise<string> {
  const orderId = await tabWith(v, "Small beer");
  const [row] = await v.db
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, orderId));
  return row!.id;
}

async function correctiveSeries(tx: Transaction, full = false) {
  const [series] = await tx
    .select({ id: invoiceSeries.id })
    .from(invoiceSeries)
    .where(
      and(
        eq(invoiceSeries.nodeId, v.cfg.nodeId),
        eq(invoiceSeries.purpose, full ? "full_corrective" : "corrective"),
      ),
    );
  return brandSeriesId(series!.id);
}

async function signedIn(tx: Transaction) {
  return loginWithPin(tx, { deviceId: v.deviceId, personId: v.adminId, pin: "1234" });
}

/**
 * Gives `gross` back on `lineIds` of `saleId` with the lines and split the give-back flow files
 * (`fileCorrectionIn`, `invoice-corrections.ts`): core's preview of the selection, filed as a
 * restatement; with `byDifferences`, seeded by differences.
 */
async function giveBack(
  saleId: SaleId,
  gross: string,
  lineIds: string[],
  byDifferences = false,
): Promise<SaleId> {
  return withTransaction(v.db, async (tx) => {
    const preview = await previewCorrectionAmounts(
      tx,
      v.backend,
      saleId,
      v.cfg.nodeId,
      { gross: decimal(gross), lineIds },
      AS_ADMITTED,
    );
    const full = preview.fullInvoice === true;
    const session = await signedIn(tx);
    const file = byDifferences ? seedReceiptCorrectionByDifferences : recordCorrection;
    const { saleId: corrective } = await file(tx, v.backend, {
      operationDescription: "Restaurant service",
      origin: v.cfg.origin,
      nodeId: v.cfg.nodeId,
      seriesId: await correctiveSeries(tx, full),
      ...(full && { fullInvoice: true as const }),
      correctsSaleId: saleId,
      total: negateDecimal(preview.gross),
      lines: preview.lines,
      partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
      clock: v.clock,
      authz: { sessionId: session.id },
    });
    return corrective;
  });
}

/** Gives `gross` back in cash on `lineIds` of `saleId` through the give-back flow, which files a
 * correction by differences. */
async function giveBackInCash(saleId: SaleId, gross: string, lineIds: string[]): Promise<SaleId> {
  const { id: sessionId } = await withTransaction(v.db, signedIn);
  const given = await giveBackCash(
    { ...v, operator: { personId: v.adminId, sessionId } },
    saleId,
    gross,
    lineIds,
  );
  return brandSaleId(given.correction.correctiveSaleId!);
}

/** A correction of `saleId` filing `lines` as given, its VAT split derived from them unless given,
 * through core's writer. */
async function goodwill(
  saleId: SaleId,
  total: string,
  lines: RecordSaleLine[],
  partialVatBreakdown?: VatBreakdownLine[],
): Promise<SaleId> {
  return withTransaction(v.db, async (tx) => {
    const session = await signedIn(tx);
    const [invoice] = await tx
      .select({ customer: sales.counterpartyTaxId })
      .from(sales)
      .where(eq(sales.id, saleId));
    const full = invoice!.customer !== null;
    const { saleId: corrective } = await recordCorrection(tx, v.backend, {
      operationDescription: "Restaurant service",
      origin: v.cfg.origin,
      nodeId: v.cfg.nodeId,
      seriesId: await correctiveSeries(tx, full),
      ...(full && { fullInvoice: true as const }),
      correctsSaleId: saleId,
      total,
      lines,
      partialVatBreakdown,
      clock: v.clock,
      authz: { sessionId: session.id },
    });
    return corrective;
  });
}

/** Takes one coffee's 2.20 off each of the `added` corrections' coffee rows, each line naming its
 * row, as a reopened bill's close files it. */
async function coffeesOff(invoice: SaleId, ...added: SaleId[]): Promise<SaleId> {
  const rows = await withTransaction(v.db, (tx) =>
    Promise.all(added.map((id) => tx.select().from(saleLines).where(eq(saleLines.saleId, id)))),
  );
  const cents = (each: number) => centsToDecimal(-each * added.length);
  return goodwill(
    invoice,
    cents(220),
    rows.map(([row], index) => ({
      ...COFFEE_OFF,
      lineNo: index + 1,
      quantity: thousandthsToDecimal(-row!.quantity),
      correctsLineId: row!.id,
    })),
    [{ rate: decimal("10.00"), base: cents(200), tax: cents(20) }],
  );
}

/**
 * A restatement of `invoice` stored directly, as no flow would file it: 3.00 back, claiming 5.00,
 * or of its version `over`, claiming `total` cents, with `lines` (copies of other sales' lines) as
 * its own.
 */
async function storedRestatement(
  invoice: SaleId,
  lines: (typeof saleLines.$inferSelect)[] = [],
  { over, total }: { over: SaleId; total: number } = { over: invoice, total: 500 },
): Promise<SaleId> {
  return withTransaction(v.db, async (tx) => {
    const [original] = await tx.select().from(sales).where(eq(sales.id, invoice));
    const series = await correctiveSeries(tx);
    const [row] = await tx
      .insert(sales)
      .values({
        source: original!.source,
        deviceId: original!.deviceId,
        nodeId: original!.nodeId,
        seriesId: series,
        invoiceNumber: await allocateInvoiceNumber(tx, series),
        issuedAt: original!.issuedAt,
        issuedOffsetMinutes: original!.issuedOffsetMinutes,
        total: -300,
        vatBreakdown: [{ rate: "10.00", base: "-2.73", tax: "-0.27" }],
        locale: original!.locale,
        invoiceLocales: original!.invoiceLocales,
        fiscalBackend: original!.fiscalBackend,
        fiscalState: "recorded",
        correctsSaleId: invoice,
        correctionReason: "article_80",
        restatesSaleId: over,
        restatedTotal: total,
        restatedVatBreakdown: [{ rate: "10.00", base: "4.55", tax: "0.45" }],
      })
      .returning({ id: sales.id });
    if (lines.length > 0) {
      await tx
        .insert(saleLines)
        .values(lines.map((copy) => ({ ...copy, id: crypto.randomUUID(), saleId: row!.id })));
    }
    return brandSaleId(row!.id);
  });
}

/** The give-back that filed `corrective`, as Give back stores it: `lineIds` null when it named no
 * dish. */
async function givenBackAs(
  invoice: SaleId,
  corrective: SaleId,
  gross: number,
  lineIds: string[] | null,
) {
  await v.db.insert(invoiceCorrections).values({
    originalSaleId: invoice,
    submissionId: crypto.randomUUID(),
    fingerprint: "fixture",
    gross,
    lineIds,
    reason: "Goodwill",
    requestedBy: v.adminId,
    authorizedBy: v.adminId,
    viaOverride: false,
    source: "device",
    deviceId: v.deviceId,
    nodeId: v.cfg.nodeId,
    state: "filed",
    correctiveSaleId: corrective,
    endedAt: new Date().toISOString(),
  });
}

function discountsAndReductions(restated: Awaited<ReturnType<typeof read>>) {
  return {
    rows: restated!.rows.map(({ line: row, discount }) => ({ lineGross: row.lineGross, discount })),
    reductions: restated!.reductions,
    total: restated!.total,
  };
}

async function linesOf(saleId: SaleId) {
  return v.db
    .select({ id: saleLines.id, name: saleLines.name })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
}

async function read(saleId: SaleId) {
  return withTransaction(v.db, async (tx) => {
    const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
    return readRestatedInvoice(tx, sale!);
  });
}

/** What the corrected bill shows, by row: name, quantity in thousandths, gross and discount. */
function shown(restated: Awaited<ReturnType<typeof read>>) {
  return {
    rows: restated!.rows.map(({ line: row, discount, setMenuPartTaken }) => ({
      name: row.name,
      quantity: row.quantity,
      lineGross: row.lineGross,
      setMenuPart: row.setMenuPart,
      discount,
      setMenuPartTaken,
    })),
    reductions: restated!.reductions,
    total: restated!.total,
    vatBreakdown: restated!.vatBreakdown,
  };
}

describe("readRestatedInvoice", () => {
  it("answers null for a sale that restates nothing: the invoice and a correction by differences", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const [beer, chips] = await linesOf(invoice);
    // A correction by differences first, so the give-back below files by differences too.
    await giveBack(invoice, "1.00", [chips!.id], true);
    const byDifferences = await giveBackInCash(invoice, "3.00", [beer!.id]);
    expect(await read(invoice)).toBeNull();
    expect(await read(byDifferences)).toBeNull();
  });

  it("keeps a beer given back in full at its quantity with its whole price as discount, the chips as sold", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const [beer] = await linesOf(invoice);
    const first = await giveBack(invoice, "3.00", [beer!.id]);
    expect(shown(await read(first))).toEqual({
      rows: [
        {
          name: "Beer",
          quantity: 1000,
          lineGross: 300,
          setMenuPart: null,
          discount: "3.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Chips",
          quantity: 2000,
          lineGross: 600,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
      ],
      reductions: [],
      total: "6.00",
      vatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }],
    });
  });

  it("then one chips' money given back keeps both chips with one chips' price as discount; a reprint of the first version shows only its own", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const [beer, chips] = await linesOf(invoice);
    const first = await giveBack(invoice, "3.00", [beer!.id]);
    const second = await giveBack(invoice, "3.00", [chips!.id]);
    expect(shown(await read(second))).toEqual({
      rows: [
        {
          name: "Beer",
          quantity: 1000,
          lineGross: 300,
          setMenuPart: null,
          discount: "3.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Chips",
          quantity: 2000,
          lineGross: 600,
          setMenuPart: null,
          discount: "3.00",
          setMenuPartTaken: "0.00",
        },
      ],
      reductions: [],
      total: "3.00",
      vatBreakdown: [{ rate: "10.00", base: "2.73", tax: "0.27" }],
    });
    expect(shown(await read(first))).toEqual({
      rows: [
        {
          name: "Beer",
          quantity: 1000,
          lineGross: 300,
          setMenuPart: null,
          discount: "3.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Chips",
          quantity: 2000,
          lineGross: 600,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
      ],
      reductions: [],
      total: "6.00",
      vatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }],
    });
  });

  it("leaves out a correction by differences filed after the version printed", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const [beer, chips] = await linesOf(invoice);
    const first = await giveBack(invoice, "3.00", [beer!.id]);
    await giveBackInCash(invoice, "6.00", [chips!.id]);
    expect(shown(await read(first)).rows.map((row) => row.discount)).toEqual(["3.00", "0.00"]);
    expect((await read(first))!.total).toBe("6.00");
  });

  it("puts goodwill naming no line in one reduction at its rate, every line as sold", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    // No line gross: the reader takes the row's gross from its sale's band at that rate.
    const restated = await goodwill(invoice, "-2.00", [
      { ...line(1, "Goodwill", "-1", "1.82", "10.00", "-1.82", "-2.00"), lineGross: null },
    ]);
    expect(shown(await read(restated))).toEqual({
      rows: [
        {
          name: "Beer",
          quantity: 1000,
          lineGross: 300,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Chips",
          quantity: 2000,
          lineGross: 600,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
      ],
      reductions: [{ rate: "10.00", gross: "2.00", base: "1.82", tax: "0.18" }],
      total: "7.00",
      vatBreakdown: [{ rate: "10.00", base: "6.36", tax: "0.64" }],
    });
  });

  it("puts goodwill over two rates in one reduction per rate", async () => {
    const invoice = await issue(
      [
        line(1, "Meal", "1", "9.09", "10.00", "9.09", "10.00"),
        line(2, "Takeaway drink", "1", "3.00", "21.00", "3.00", "3.63"),
      ],
      "13.63",
    );
    // The higher rate filed first: the reductions still come by rate.
    const restated = await goodwill(invoice, "-3.21", [
      line(1, "Goodwill", "-1", "1.00", "21.00", "-1.00", "-1.21"),
      line(2, "Goodwill", "-1", "1.82", "10.00", "-1.82", "-2.00"),
    ]);
    expect(shown(await read(restated))).toEqual({
      rows: [
        {
          name: "Meal",
          quantity: 1000,
          lineGross: 1000,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Takeaway drink",
          quantity: 1000,
          lineGross: 363,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
      ],
      reductions: [
        { rate: "10.00", gross: "2.00", base: "1.82", tax: "0.18" },
        { rate: "21.00", gross: "1.21", base: "1.00", tax: "0.21" },
      ],
      total: "10.42",
      vatBreakdown: [
        { rate: "10.00", base: "7.27", tax: "0.73" },
        { rate: "21.00", base: "2.00", tax: "0.42" },
      ],
    });
  });

  it("puts a give-back that named no dish in one reduction at its rate, though its filed rows name the dishes; one that named them keeps their discounts", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const ids = (await linesOf(invoice)).map((row) => row.id);
    const asSold = (lineGross: number) => ({ lineGross, discount: "0.00" });
    const goodwill = await giveBack(invoice, "2.00", ids);
    await givenBackAs(invoice, goodwill, 200, null);
    expect(discountsAndReductions(await read(goodwill))).toEqual({
      rows: [asSold(300), asSold(600)],
      reductions: [{ rate: "10.00", gross: "2.00", base: "1.82", tax: "0.18" }],
      total: "7.00",
    });

    const other = await issue(BEER_AND_CHIPS, "9.00");
    const otherIds = (await linesOf(other)).map((row) => row.id);
    const dishes = await giveBack(other, "2.00", otherIds);
    await givenBackAs(other, dishes, 200, otherIds);
    expect(discountsAndReductions(await read(dishes))).toEqual({
      rows: [
        { lineGross: 300, discount: "0.67" },
        { lineGross: 600, discount: "1.33" },
      ],
      reductions: [],
      total: "7.00",
    });
  });

  it("puts in a reduction a give-back that named no dish, opened on a receipt and filed against its replacement", async () => {
    const receipt = await issue(BEER_AND_CHIPS, "9.00");
    const replacement = await withTransaction(v.db, async (tx) => {
      const session = await signedIn(tx);
      await refusedByAeat(tx, receipt);
      return (
        await recordReplacement(tx, v.backend, {
          origin: v.cfg.origin,
          operationDescription: "Restaurant service",
          nodeId: v.cfg.nodeId,
          seriesId: await correctiveSeries(tx),
          correctsSaleId: receipt,
          authz: { sessionId: session.id },
          clock: v.clock,
        })
      ).saleId;
    });
    const ids = (await linesOf(replacement)).map((row) => row.id);
    const goodwill = await giveBack(receipt, "2.00", ids);
    await givenBackAs(receipt, goodwill, 200, null);

    const [filed] = await v.db
      .select({ correctsSaleId: sales.correctsSaleId, restatesSaleId: sales.restatesSaleId })
      .from(sales)
      .where(eq(sales.id, goodwill));
    expect(filed).toEqual({ correctsSaleId: replacement, restatesSaleId: replacement });
    expect(discountsAndReductions(await read(goodwill))).toEqual({
      rows: [
        { lineGross: 300, discount: "0.00" },
        { lineGross: 600, discount: "0.00" },
      ],
      reductions: [{ rate: "10.00", gross: "2.00", base: "1.82", tax: "0.18" }],
      total: "7.00",
    });
  });

  it("takes money back on a covered dish of a divided set menu off its set-menu share, its stored amounts kept", async () => {
    const invoice = await issue(
      [
        line(1, "Lunch to go", "1", "0.00", "10.00", "0.00", "0.00", {
          setMenuRole: "set_menu",
          setMenuPart: decimal("-11.63"),
        }),
        line(2, "Burger", "1", "7.27", "10.00", "7.27", "8.00", {
          setMenuRole: "dish",
          setMenuPart: decimal("8.00"),
        }),
        line(3, "Drink", "1", "3.00", "21.00", "3.00", "3.63", {
          setMenuRole: "dish",
          setMenuPart: decimal("3.63"),
        }),
      ],
      "11.63",
    );
    const [, burger] = await linesOf(invoice);
    const restated = await giveBack(invoice, "2.00", [burger!.id]);
    expect(shown(await read(restated))).toEqual({
      rows: [
        {
          name: "Lunch to go",
          quantity: 1000,
          lineGross: 0,
          setMenuPart: -1163,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Burger",
          quantity: 1000,
          lineGross: 800,
          setMenuPart: 800,
          discount: "0.00",
          setMenuPartTaken: "2.00",
        },
        {
          name: "Drink",
          quantity: 1000,
          lineGross: 363,
          setMenuPart: 363,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
      ],
      reductions: [],
      total: "9.63",
      vatBreakdown: [
        { rate: "10.00", base: "5.45", tax: "0.55" },
        { rate: "21.00", base: "3.00", tax: "0.63" },
      ],
    });
  });

  it("splits money back on a set menu's dish with its own price into a discount off that price and the set-menu share", async () => {
    const invoice = await issue(
      [
        line(1, "Lunch to go", "1", "0.00", "10.00", "0.00", "0.00", {
          setMenuRole: "set_menu",
          setMenuPart: decimal("-11.63"),
        }),
        // 8.00 of the set menu's price and 1.00 of its own: a sold amount of 1.00.
        line(2, "Burger", "1", "8.18", "10.00", "8.18", "9.00", {
          setMenuRole: "dish",
          setMenuPart: decimal("8.00"),
        }),
        line(3, "Drink", "1", "3.00", "21.00", "3.00", "3.63", {
          setMenuRole: "dish",
          setMenuPart: decimal("3.63"),
        }),
      ],
      "12.63",
    );
    const [, burger] = await linesOf(invoice);
    const restated = await giveBack(invoice, "9.00", [burger!.id]);
    expect(shown(await read(restated))).toEqual({
      rows: [
        {
          name: "Lunch to go",
          quantity: 1000,
          lineGross: 0,
          setMenuPart: -1163,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Burger",
          quantity: 1000,
          lineGross: 900,
          setMenuPart: 800,
          discount: "1.00",
          setMenuPartTaken: "8.00",
        },
        {
          name: "Drink",
          quantity: 1000,
          lineGross: 363,
          setMenuPart: 363,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
      ],
      reductions: [],
      total: "3.63",
      vatBreakdown: [{ rate: "21.00", base: "3.00", tax: "0.63" }],
    });
  });

  it("answers a version's own figures after a correction by differences filed with the clock stepped back", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const [beer, chips] = await linesOf(invoice);
    const first = await giveBack(invoice, "3.00", [beer!.id]);
    const [{ issuedAt }] = await v.db
      .select({ issuedAt: sales.issuedAt })
      .from(sales)
      .where(eq(sales.id, first));
    vi.setSystemTime(new Date(issuedAt).getTime() - 120_000);
    const later = await giveBackInCash(invoice, "3.00", [chips!.id]);
    const [filed] = await v.db
      .select({ issuedAt: sales.issuedAt })
      .from(sales)
      .where(eq(sales.id, later));
    expect(filed!.issuedAt < issuedAt).toBe(true);
    expect(shown(await read(first))).toEqual({
      rows: [
        {
          name: "Beer",
          quantity: 1000,
          lineGross: 300,
          setMenuPart: null,
          discount: "3.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Chips",
          quantity: 2000,
          lineGross: 600,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
      ],
      reductions: [],
      total: "6.00",
      vatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }],
    });
  });

  it("keeps a free item never given back at 0.00 with no discount", async () => {
    const invoice = await issue(
      [
        line(1, "Coffee", "1", "1.82", "10.00", "1.82", "2.00"),
        line(2, "Cake", "1", "0.00", "10.00", "0.00", "0.00", { listGross: "3.00" }),
      ],
      "2.00",
    );
    const [coffee] = await linesOf(invoice);
    const restated = await giveBack(invoice, "1.00", [coffee!.id]);
    expect(shown(await read(restated))).toEqual({
      rows: [
        {
          name: "Coffee",
          quantity: 1000,
          lineGross: 200,
          setMenuPart: null,
          discount: "1.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Cake",
          quantity: 1000,
          lineGross: 0,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
      ],
      reductions: [],
      total: "1.00",
      vatBreakdown: [{ rate: "10.00", base: "0.91", tax: "0.09" }],
    });
  });

  it("files 4.00 off a 3.00 beer by differences, and restates and reads back 3.00 off it", async () => {
    const offBeer = async (invoice: SaleId, base: string, gross: string) => {
      const [beer] = await linesOf(invoice);
      return goodwill(invoice, `-${gross}`, [
        line(1, "Beer", "-1", base, "10.00", `-${base}`, `-${gross}`, {
          correctsLineId: beer!.id,
        }),
      ]);
    };
    const past = await offBeer(await issue(BEER_AND_CHIPS, "9.00"), "3.64", "4.00");
    const [pastRow] = await v.db.select().from(sales).where(eq(sales.id, past));
    expect(pastRow).toMatchObject({ total: -400, restatesSaleId: null, restatedTotal: null });
    expect(await read(past)).toBeNull();

    const restated = await offBeer(await issue(BEER_AND_CHIPS, "9.00"), "2.73", "3.00");
    expect(shown(await read(restated)).rows.map((row) => row.discount)).toEqual(["3.00", "0.00"]);
  });

  it("reads a dish added naming no line as a row of its own, not a reduction", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const restated = await goodwill(invoice, "2.20", [COFFEE]);
    expect(shown(await read(restated))).toEqual({
      rows: [
        {
          name: "Beer",
          quantity: 1000,
          lineGross: 300,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Chips",
          quantity: 2000,
          lineGross: 600,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
        {
          name: "Coffee",
          quantity: 1000,
          lineGross: 220,
          setMenuPart: null,
          discount: "0.00",
          setMenuPartTaken: "0.00",
        },
      ],
      reductions: [],
      total: "11.20",
      vatBreakdown: [{ rate: "10.00", base: "10.18", tax: "1.02" }],
    });
  });

  it("reads no row for a dish added and then taken off again on a line naming its row", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const coffee = await dishLine();
    const added = await goodwill(invoice, "2.20", [COFFEE]);
    const takenOff = await coffeesOff(invoice, added);
    await withTransaction(v.db, (tx) => linkSaleDishes(tx, added, [{ dishLineIds: [coffee] }]));
    const [taken] = await v.db.select().from(sales).where(eq(sales.id, takenOff));
    expect(taken!.restatesSaleId).toBe(added);
    expect(discountsAndReductions(await read(takenOff))).toEqual({
      rows: [
        { lineGross: 300, discount: "0.00" },
        { lineGross: 600, discount: "0.00" },
      ],
      reductions: [],
      total: "9.00",
    });
  });

  it("reads one of two added coffees taken off again as a discount on their row", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const coffee = await dishLine();
    const added = await goodwill(invoice, "4.40", [
      line(1, "Coffee", "2", "2.00", "10.00", "4.00", "4.40"),
    ]);
    const takenOff = await coffeesOff(invoice, added);
    await withTransaction(v.db, (tx) => linkSaleDishes(tx, added, [{ dishLineIds: [coffee] }]));
    expect(discountsAndReductions(await read(takenOff))).toEqual({
      rows: [
        { lineGross: 300, discount: "0.00" },
        { lineGross: 600, discount: "0.00" },
        { lineGross: 440, discount: "2.20" },
      ],
      reductions: [],
      total: "11.20",
    });
  });

  it("keeps in a reduction a negative line naming no row that stands for no added dish", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const coffee = await dishLine();
    const added = await goodwill(invoice, "2.20", [COFFEE]);
    await withTransaction(v.db, (tx) => linkSaleDishes(tx, added, [{ dishLineIds: [coffee] }]));
    const takenOff = await goodwill(invoice, "-2.20", [COFFEE_OFF]);
    expect(discountsAndReductions(await read(takenOff))).toEqual({
      rows: [
        { lineGross: 300, discount: "0.00" },
        { lineGross: 600, discount: "0.00" },
        { lineGross: 220, discount: "0.00" },
      ],
      reductions: [{ rate: "10.00", gross: "2.20", base: "2.00", tax: "0.20" }],
      total: "9.00",
    });
  });

  it("keeps in a reduction a line linked to no dish that takes off what an added row of its product linked to none charges", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    await goodwill(invoice, "2.20", [COFFEE]);
    const takenOff = await goodwill(invoice, "-2.20", [COFFEE_OFF]);
    const restated = await read(takenOff);
    expect(discountsAndReductions(restated)).toEqual({
      rows: [
        { lineGross: 300, discount: "0.00" },
        { lineGross: 600, discount: "0.00" },
        { lineGross: 220, discount: "0.00" },
      ],
      reductions: [{ rate: "10.00", gross: "2.20", base: "2.00", tax: "0.20" }],
      total: "9.00",
    });
    expect(restated!.vatBreakdown).toEqual([{ rate: "10.00", base: "8.18", tax: "0.82" }]);
  });

  it.each([
    ["takes off more than", "-4.40", TWO_COFFEES_OFF, "4.40", "4.00", "0.40", "6.80"],
    [
      "adds money to",
      "2.20",
      line(1, "Coffee", "-1", "-2.00", "10.00", "2.00", "2.20"),
      "-2.20",
      "-2.00",
      "-0.20",
      "13.40",
    ],
  ])(
    "keeps in a reduction a line linked to no dish that %s the added rows of its product linked to none",
    async (_name, gross, off, reduced, base, tax, total) => {
      const invoice = await issue(BEER_AND_CHIPS, "9.00");
      await goodwill(invoice, "2.20", [COFFEE]);
      const takenOff = await goodwill(invoice, gross, [off]);
      expect(discountsAndReductions(await read(takenOff))).toEqual({
        rows: [
          { lineGross: 300, discount: "0.00" },
          { lineGross: 600, discount: "0.00" },
          { lineGross: 220, discount: "0.00" },
        ],
        reductions: [{ rate: "10.00", gross: reduced, base, tax }],
        total,
      });
    },
  );

  it("reads no row for a dish added on two reopenings and then taken off in full on two lines", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const first = await goodwill(invoice, "2.20", [COFFEE]);
    const second = await goodwill(invoice, "2.20", [COFFEE]);
    const takenOff = await coffeesOff(invoice, first, second);
    expect(discountsAndReductions(await read(takenOff))).toEqual({
      rows: [
        { lineGross: 300, discount: "0.00" },
        { lineGross: 600, discount: "0.00" },
      ],
      reductions: [],
      total: "9.00",
    });
  });

  it("reads no row for two dishes added on two reopenings and taken off by a version each", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const first = await goodwill(invoice, "2.20", [COFFEE]);
    const second = await goodwill(invoice, "2.20", [COFFEE]);
    await coffeesOff(invoice, second);
    const takenOff = await coffeesOff(invoice, first);
    expect(discountsAndReductions(await read(takenOff))).toEqual({
      rows: [
        { lineGross: 300, discount: "0.00" },
        { lineGross: 600, discount: "0.00" },
      ],
      reductions: [],
      total: "9.00",
    });
  });

  it("takes off each added row what the line naming it takes, base with gross", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const first = await goodwill(invoice, "2.20", [COFFEE]);
    const second = await goodwill(invoice, "4.40", [TWO_COFFEES]);
    const takenOff = await coffeesOff(invoice, first, second);
    const restated = await read(takenOff);
    expect(
      restated!.rows.map(({ line: row, discount, baseTaken }) => ({
        sale: row.saleId,
        lineGross: row.lineGross,
        discount,
        baseTaken,
      })),
    ).toEqual([
      { sale: invoice, lineGross: 300, discount: "0.00", baseTaken: "0.00" },
      { sale: invoice, lineGross: 600, discount: "0.00", baseTaken: "0.00" },
      { sale: second, lineGross: 440, discount: "2.20", baseTaken: "2.00" },
    ]);
    expect(restated!.reductions).toEqual([]);
    expect(restated!.total).toBe("11.20");
  });

  it("refuses sale.correction_history_unusable when a line linked to a dish takes money off naming no row, beside added rows of its product", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const coffee = await dishLine();
    const first = await goodwill(invoice, "2.20", [COFFEE]);
    const second = await goodwill(invoice, "2.20", [COFFEE]);
    const takenOff = await goodwill(invoice, "-6.60", [
      line(1, "Coffee", "-3", "2.00", "10.00", "-6.00", "-6.60"),
    ]);
    await withTransaction(v.db, async (tx) => {
      for (const version of [first, second, takenOff]) {
        await linkSaleDishes(tx, version, [{ dishLineIds: [coffee] }]);
      }
    });
    expect((await read(second))!.total).toBe("13.40");
    await expect(read(takenOff)).rejects.toMatchObject({
      code: "sale.correction_history_unusable",
    });
  });

  it.each([
    ["a quantity below zero", COFFEE_OFF],
    ["a price below zero", line(1, "Coffee", "1", "-2.00", "10.00", "-2.00", "-2.20")],
  ])(
    "refuses sale.correction_history_unusable when a line linked to a dish takes money off naming no row, at %s, with no added row of its product",
    async (_name, off) => {
      const invoice = await issue(BEER_AND_CHIPS, "9.00");
      const takenOff = await goodwill(invoice, "-2.20", [off]);
      expect((await read(takenOff))!.total).toBe("6.80");
      const coffee = await dishLine();
      await withTransaction(v.db, (tx) =>
        linkSaleDishes(tx, takenOff, [{ dishLineIds: [coffee] }]),
      );
      await expect(read(takenOff)).rejects.toMatchObject({
        code: "sale.correction_history_unusable",
      });
    },
  );

  it("keeps in a reduction a line naming no row that takes money off at a price below zero", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const off = await goodwill(invoice, "-2.20", [
      line(1, "Goodwill", "1", "-2.00", "10.00", "-2.00", "-2.20"),
    ]);
    expect(discountsAndReductions(await read(off))).toEqual({
      rows: [
        { lineGross: 300, discount: "0.00" },
        { lineGross: 600, discount: "0.00" },
      ],
      reductions: [{ rate: "10.00", gross: "2.20", base: "2.00", tax: "0.20" }],
      total: "6.80",
    });
  });

  it("refuses sale.correction_history_unusable when the stored history does not come to the version's restated total", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    // A restatement filing 3.00 back off the 9.00 invoice, claiming it comes to 5.00.
    const broken = await storedRestatement(invoice);
    await expect(read(broken)).rejects.toMatchObject({
      code: "sale.correction_history_unusable",
    });
  });

  it("refuses sale.correction_history_unusable when a counted row names a line of another sale", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const other = await issue(BEER_AND_CHIPS, "9.00");
    const [beerElsewhere] = await v.db
      .select()
      .from(saleLines)
      .where(and(eq(saleLines.saleId, other), eq(saleLines.lineNo, 1)));
    // Read as a reduction, 3.00 off the 9.00 invoice would come to the 6.00 it claims.
    const elsewhere = await storedRestatement(invoice, [
      {
        ...beerElsewhere!,
        quantity: -1000,
        lineTotal: -273,
        lineGross: -300,
        correctsLineId: beerElsewhere!.id,
      },
    ]);
    await expect(read(elsewhere)).rejects.toMatchObject({
      code: "sale.correction_history_unusable",
    });
  });

  it("refuses sale.correction_history_unusable when a line takes off more than is left of the added row it names", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const added = await goodwill(invoice, "2.20", [COFFEE]);
    const [coffee] = await v.db.select().from(saleLines).where(eq(saleLines.saleId, added));
    // 3.00 off the 11.20 bill does come to the 8.20 it claims.
    const short = await storedRestatement(
      invoice,
      [
        {
          ...coffee!,
          quantity: -1000,
          lineTotal: -273,
          lineGross: -300,
          correctsLineId: coffee!.id,
        },
      ],
      { over: added, total: 820 },
    );
    await expect(read(short)).rejects.toMatchObject({ code: "sale.correction_history_unusable" });
  });
});

/** What a receipt shows of each line, and its figures below the lines. */
async function receipt(saleId: SaleId) {
  const result = await withTransaction(v.db, (tx) =>
    readTransactionReceipt(v.backend, tx, v.cfg, saleId),
  );
  return {
    lines: result.lines.map((row) => ({
      name: row.descriptions["en-GB"],
      quantity: row.quantity,
      gross: row.gross,
      ...(row.listGross === undefined ? {} : { listGross: row.listGross }),
      ...(row.setMenuPart === undefined ? {} : { setMenuPart: row.setMenuPart }),
      ...(row.adjustments === undefined ? {} : { adjustments: row.adjustments }),
    })),
    ...(result.reductions === undefined ? {} : { reductions: result.reductions }),
    total: result.total,
    vatBreakdown: result.vatBreakdown,
  };
}

/** By rate, in the split's order, the full invoice's rows' base and VAT less its reductions'. */
function rowsLessReductions(result: TillSaleResult) {
  return result.vatBreakdown.map(({ rate }) => {
    const same = (other: string) => compareDecimal(decimal(other), decimal(rate)) === 0;
    const rows = result.lines.filter((row) => same(row.net!.rate));
    const off = (result.reductions ?? []).filter((reduction) => same(reduction.rate));
    return {
      rate,
      base: subtractDecimal(
        sumDecimals(rows.map((row) => decimal(row.net!.base))),
        sumDecimals(off.map((reduction) => decimal(reduction.base))),
      ),
      tax: subtractDecimal(
        sumDecimals(rows.map((row) => decimal(row.net!.tax!))),
        sumDecimals(off.map((reduction) => decimal(reduction.tax))),
      ),
    };
  });
}

/** The rows a full invoice's table prints before VAT, as `receiptFigures` lays them out. */
function filedRows(result: TillSaleResult) {
  return receiptFigures({
    result,
    issuer: result.issuer!,
    receipt: result.receiptTrim,
    invoiceLocale: result.locale,
    namesLocale: result.namesLocale,
  })
    .sections.flatMap((section) => (section.kind === "filed" ? section.rows : []))
    .map(({ kind, unitPrice, amountExVat, chargedWithVat }) => ({
      kind,
      ...(unitPrice === undefined ? {} : { unitPrice }),
      amountExVat,
      chargedWithVat,
    }));
}

/** Lunch to go divided over a burger (8.00 of the set menu's price and `ownBurger` of its own) and
 * a drink (3.63). */
function lunchToGo(burgerGross: string, burgerUnit: string): RecordSaleLine[] {
  return [
    line(1, "Lunch to go", "1", "0.00", "10.00", "0.00", "0.00", {
      setMenuRole: "set_menu",
      setMenuPart: decimal("-11.63"),
    }),
    line(2, "Burger", "1", burgerUnit, "10.00", burgerUnit, burgerGross, {
      setMenuRole: "dish",
      setMenuPart: decimal("8.00"),
    }),
    line(3, "Drink", "1", "3.00", "21.00", "3.00", "3.63", {
      setMenuRole: "dish",
      setMenuPart: decimal("3.63"),
    }),
  ];
}

describe("readTransactionReceipt of a restatement", () => {
  it("prints a served beer given back in full at its price with a full discount, the chips as sold", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const [beer] = await linesOf(invoice);
    const first = await giveBack(invoice, "3.00", [beer!.id]);
    expect(await receipt(first)).toEqual({
      lines: [
        {
          name: "Beer",
          quantity: "1",
          gross: "0.00",
          listGross: "3.00",
          adjustments: [{ kind: "comp", amount: "3.00" }],
        },
        { name: "Chips", quantity: "2", gross: "6.00" },
      ],
      total: "6.00",
      vatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }],
    });
  });

  it("then one chips' money given back prints both chips with that money as a discount", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const [beer, chips] = await linesOf(invoice);
    await giveBack(invoice, "3.00", [beer!.id]);
    const second = await giveBack(invoice, "3.00", [chips!.id]);
    expect(await receipt(second)).toEqual({
      lines: [
        {
          name: "Beer",
          quantity: "1",
          gross: "0.00",
          listGross: "3.00",
          adjustments: [{ kind: "comp", amount: "3.00" }],
        },
        {
          name: "Chips",
          quantity: "2",
          gross: "3.00",
          listGross: "6.00",
          adjustments: [{ kind: "discount", amount: "3.00" }],
        },
      ],
      total: "3.00",
      vatBreakdown: [{ rate: "10.00", base: "2.73", tax: "0.27" }],
    });
  });

  it("prints goodwill over two rates as one reduction per rate, every line as sold", async () => {
    const invoice = await issue(
      [
        line(1, "Meal", "1", "9.09", "10.00", "9.09", "10.00"),
        line(2, "Takeaway drink", "1", "3.00", "21.00", "3.00", "3.63"),
      ],
      "13.63",
    );
    const restated = await goodwill(invoice, "-3.21", [
      line(1, "Goodwill", "-1", "1.00", "21.00", "-1.00", "-1.21"),
      line(2, "Goodwill", "-1", "1.82", "10.00", "-1.82", "-2.00"),
    ]);
    expect(await receipt(restated)).toEqual({
      lines: [
        { name: "Meal", quantity: "1", gross: "10.00" },
        { name: "Takeaway drink", quantity: "1", gross: "3.63" },
      ],
      reductions: [
        { rate: "10.00", gross: "2.00", base: "1.82", tax: "0.18" },
        { rate: "21.00", gross: "1.21", base: "1.00", tax: "0.21" },
      ],
      total: "10.42",
      vatBreakdown: [
        { rate: "10.00", base: "7.27", tax: "0.73" },
        { rate: "21.00", base: "2.00", tax: "0.42" },
      ],
    });
  });

  it("prints money back on a covered dish of a divided set menu as a discount on its set menu", async () => {
    const invoice = await issue(lunchToGo("8.00", "7.27"), "11.63");
    const [, burger] = await linesOf(invoice);
    const restated = await giveBack(invoice, "2.00", [burger!.id]);
    expect(await receipt(restated)).toEqual({
      lines: [
        {
          name: "Lunch to go",
          quantity: "1",
          gross: "-2.00",
          listGross: "11.63",
          setMenuPart: "-11.63",
          adjustments: [{ kind: "discount", amount: "2.00" }],
        },
        { name: "Burger", quantity: "1", gross: "8.00", setMenuPart: "8.00" },
        { name: "Drink", quantity: "1", gross: "3.63", setMenuPart: "3.63" },
      ],
      total: "9.63",
      vatBreakdown: [
        { rate: "10.00", base: "5.45", tax: "0.55" },
        { rate: "21.00", base: "3.00", tax: "0.63" },
      ],
    });
  });

  it("prints a set menu's dish given back in full with its own price as a full discount and its share on the set menu", async () => {
    const invoice = await issue(lunchToGo("9.00", "8.18"), "12.63");
    const [, burger] = await linesOf(invoice);
    const restated = await giveBack(invoice, "9.00", [burger!.id]);
    expect(await receipt(restated)).toEqual({
      lines: [
        {
          name: "Lunch to go",
          quantity: "1",
          gross: "-8.00",
          listGross: "11.63",
          setMenuPart: "-11.63",
          adjustments: [{ kind: "discount", amount: "8.00" }],
        },
        {
          name: "Burger",
          quantity: "1",
          gross: "8.00",
          listGross: "1.00",
          setMenuPart: "8.00",
          adjustments: [{ kind: "comp", amount: "1.00" }],
        },
        { name: "Drink", quantity: "1", gross: "3.63", setMenuPart: "3.63" },
      ],
      total: "3.63",
      vatBreakdown: [{ rate: "21.00", base: "3.00", tax: "0.63" }],
    });
  });

  it("shares a set-menu part given back over every divided set menu by price, as core's standing does", async () => {
    const invoice = await issue(
      [
        ...lunchToGo("8.00", "7.27"),
        line(4, "Lunch B", "1", "0.00", "10.00", "0.00", "0.00", {
          setMenuRole: "set_menu",
          setMenuPart: decimal("-5.50"),
        }),
        line(5, "Sandwich", "1", "3.18", "10.00", "3.18", "3.50", {
          setMenuRole: "dish",
          setMenuPart: decimal("3.50"),
        }),
        line(6, "Juice", "1", "1.65", "21.00", "1.65", "2.00", {
          setMenuRole: "dish",
          setMenuPart: decimal("2.00"),
        }),
      ],
      "17.13",
    );
    const [, burger] = await linesOf(invoice);
    const restated = await giveBack(invoice, "1.00", [burger!.id]);
    expect(await receipt(restated)).toEqual({
      lines: [
        {
          name: "Lunch to go",
          quantity: "1",
          gross: "-0.68",
          listGross: "11.63",
          setMenuPart: "-11.63",
          adjustments: [{ kind: "discount", amount: "0.68" }],
        },
        { name: "Burger", quantity: "1", gross: "8.00", setMenuPart: "8.00" },
        { name: "Drink", quantity: "1", gross: "3.63", setMenuPart: "3.63" },
        {
          name: "Lunch B",
          quantity: "1",
          gross: "-0.32",
          listGross: "5.50",
          setMenuPart: "-5.50",
          adjustments: [{ kind: "discount", amount: "0.32" }],
        },
        { name: "Sandwich", quantity: "1", gross: "3.50", setMenuPart: "3.50" },
        { name: "Juice", quantity: "1", gross: "2.00", setMenuPart: "2.00" },
      ],
      total: "16.13",
      vatBreakdown: [
        { rate: "10.00", base: "9.54", tax: "0.96" },
        { rate: "21.00", base: "4.65", tax: "0.98" },
      ],
    });
  });

  it("gives a full invoice's line given back in part the base and VAT of what is left, adding up to the split", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00", true);
    const [beer] = await linesOf(invoice);
    const restated = await giveBack(invoice, "1.00", [beer!.id]);
    const result = await withTransaction(v.db, (tx) =>
      readTransactionReceipt(v.backend, tx, v.cfg, restated),
    );
    expect(
      result.lines.map(({ gross, listGross, keepsUnitPrice, adjustments, net }) => ({
        gross,
        listGross,
        keepsUnitPrice,
        adjustments,
        net,
      })),
    ).toEqual([
      {
        gross: "2.00",
        listGross: "3.00",
        keepsUnitPrice: true,
        adjustments: [{ kind: "discount", amount: "1.00" }],
        net: {
          unitPrice: "2.73",
          priceQuantity: "1.000",
          base: "1.82",
          rate: "10.00",
          tax: "0.18",
        },
      },
      {
        gross: "6.00",
        listGross: undefined,
        keepsUnitPrice: undefined,
        adjustments: undefined,
        net: {
          unitPrice: "2.73",
          priceQuantity: "1.000",
          base: "5.45",
          rate: "10.00",
          tax: "0.55",
        },
      },
    ]);
    expect(result.total).toBe("8.00");
    expect(result.vatBreakdown).toEqual([{ rate: "10.00", base: "7.27", tax: "0.73" }]);
    expect(filedRows(result)).toEqual([
      { kind: "line", unitPrice: "2.73", amountExVat: "2.73", chargedWithVat: "3.00" },
      { kind: "discount", amountExVat: "-0.91", chargedWithVat: "-1.00" },
      { kind: "line", unitPrice: "2.73", amountExVat: "5.45", chargedWithVat: "6.00" },
    ]);
    // The printed amounts come to the restated base, as an invoice's do to its own.
    expect(sumDecimals(filedRows(result).map((row) => decimal(row.amountExVat!)))).toBe("7.27");
  });

  it("on a full invoice, states goodwill naming no line by its base and VAT, so the rows less the reductions come to the split", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00", true);
    const [beer] = await linesOf(invoice);
    await giveBack(invoice, "1.00", [beer!.id]);
    const restated = await goodwill(invoice, "-1.00", [
      line(1, "Goodwill", "-1", "0.91", "10.00", "-0.91", "-1.00"),
    ]);
    const result = await withTransaction(v.db, (tx) =>
      readTransactionReceipt(v.backend, tx, v.cfg, restated),
    );
    expect(result.reductions).toEqual([
      { rate: "10.00", gross: "1.00", base: "0.91", tax: "0.09" },
    ]);
    expect(result.vatBreakdown).toEqual([{ rate: "10.00", base: "6.36", tax: "0.64" }]);
    expect(rowsLessReductions(result)).toEqual(result.vatBreakdown);
  });

  it("on a full invoice, states goodwill filed over several rows at its rate's filed base and VAT, so the rows less the reductions come to the split at each rate", async () => {
    const invoice = await issue(
      [
        line(1, "Meal", "1", "9.09", "10.00", "9.09", "10.00"),
        line(2, "Drink", "1", "3.00", "21.00", "3.00", "3.63"),
      ],
      "13.63",
      true,
    );
    // Each row's own rounding differs from its rate's, which the split rounds once: 0.01 VAT at
    // 10% and 0.07 at 21%, where the rows' own come to 0.02 and 0.06.
    const restated = await goodwill(invoice, "-0.52", [
      line(1, "Goodwill", "-1", "0.05", "10.00", "-0.05", "-0.06"),
      line(2, "Goodwill", "-1", "0.05", "10.00", "-0.05", "-0.06"),
      line(3, "Goodwill", "-1", "0.17", "21.00", "-0.17", "-0.20"),
      line(4, "Goodwill", "-1", "0.17", "21.00", "-0.17", "-0.20"),
    ]);
    const result = await withTransaction(v.db, (tx) =>
      readTransactionReceipt(v.backend, tx, v.cfg, restated),
    );
    expect(result.reductions).toEqual([
      { rate: "10.00", gross: "0.11", base: "0.10", tax: "0.01" },
      { rate: "21.00", gross: "0.41", base: "0.34", tax: "0.07" },
    ]);
    expect(result.vatBreakdown).toEqual([
      { rate: "10.00", base: "8.99", tax: "0.90" },
      { rate: "21.00", base: "2.66", tax: "0.56" },
    ]);
    expect(rowsLessReductions(result)).toEqual(result.vatBreakdown);
  });

  it("on a full invoice, prints a set menu's dish given back in full, its share included, as a full discount off its filed figures", async () => {
    const invoice = await issue(lunchToGo("9.00", "8.18"), "12.63", true);
    const [, burger] = await linesOf(invoice);
    const restated = await giveBack(invoice, "9.00", [burger!.id]);
    const result = await withTransaction(v.db, (tx) =>
      readTransactionReceipt(v.backend, tx, v.cfg, restated),
    );
    expect(filedRows(result)).toEqual([
      { kind: "line", amountExVat: undefined, chargedWithVat: undefined },
      { kind: "line", unitPrice: "8.18", amountExVat: "8.18", chargedWithVat: "9.00" },
      { kind: "discount", amountExVat: "-8.18", chargedWithVat: "-9.00" },
      { kind: "line", unitPrice: "3.00", amountExVat: "3.00", chargedWithVat: "3.63" },
    ]);
    expect(result.lines[1]!.net).toMatchObject({ base: "0.00", tax: "0.00" });
    expect(result.vatBreakdown).toEqual([{ rate: "21.00", base: "3.00", tax: "0.63" }]);
  });

  /** A meal (10.00 at 10%), bread (1.04 at 4%) and a drink (3.63 at 21%), restated with 1.00 back
   * at 10% and all 3.63 at 21% naming no line, so nothing is left at 21%. */
  async function restatedAway(full: boolean) {
    const invoice = await issue(
      [
        line(1, "Meal", "1", "9.09", "10.00", "9.09", "10.00"),
        line(2, "Bread", "1", "1.00", "4.00", "1.00", "1.04"),
        line(3, "Drink", "1", "3.00", "21.00", "3.00", "3.63"),
      ],
      "14.67",
      full,
    );
    const restated = await goodwill(invoice, "-4.63", [
      line(1, "Goodwill", "-1", "3.00", "21.00", "-3.00", "-3.63"),
      line(2, "Goodwill", "-1", "0.91", "10.00", "-0.91", "-1.00"),
    ]);
    const result = await withTransaction(v.db, (tx) =>
      readTransactionReceipt(v.backend, tx, v.cfg, restated),
    );
    return receiptFigures({
      result,
      issuer: result.issuer!,
      receipt: result.receiptTrim,
      invoiceLocale: result.locale,
      namesLocale: result.namesLocale,
    });
  }

  it("names on a receipt the rate of a dish and a reduction that left nothing at its rate, the others by their letters", async () => {
    const figures = await restatedAway(false);
    const label = receiptLabelsFor("en-GB");
    expect(figures.vat.map(({ rate, letter }) => [rate, letter])).toEqual([
      ["10.00", "A"],
      ["4.00", "B"],
    ]);
    expect(
      figures.sections.flatMap((section) => (section.kind === "takenOff" ? section.rows : [])),
    ).toEqual([
      { item: label.reduction, amount: "-1.00", rateLetter: "A" },
      { item: label.reduction, amount: "-3.63", rateLetter: "21%" },
    ]);
    expect(
      figures.sections.flatMap((section) =>
        section.kind === "withVat" ? [[section.group.item, section.group.rateLetter]] : [],
      ),
    ).toEqual([
      ["Meal", "A"],
      ["Bread", "B"],
      ["Drink", "21%"],
    ]);
  });

  it("states on a full invoice the rate of a reduction that left nothing at its rate", async () => {
    const figures = await restatedAway(true);
    expect(figures.vat.map(({ rate }) => rate)).toEqual(["10.00", "4.00"]);
    const rows = figures.sections.flatMap((section) =>
      section.kind === "filed" ? section.rows.filter((row) => row.kind === "discount") : [],
    );
    expect(rows.map(({ item, amountExVat, rate }) => [item, amountExVat, rate])).toEqual([
      [receiptLabelsFor("en-GB").reduction, "-0.91", "10.00"],
      [receiptLabelsFor("en-GB").reduction, "-3.00", "21.00"],
    ]);
  });

  it("prints a dish added naming no line as a line of its own, with no reduction", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const restated = await goodwill(invoice, "2.20", [COFFEE]);
    expect(await receipt(restated)).toEqual({
      lines: [
        { name: "Beer", quantity: "1", gross: "3.00" },
        { name: "Chips", quantity: "2", gross: "6.00" },
        { name: "Coffee", quantity: "1", gross: "2.20" },
      ],
      total: "11.20",
      vatBreakdown: [{ rate: "10.00", base: "10.18", tax: "1.02" }],
    });
  });

  it("prints no line for two dishes added on two reopenings and taken off on two lines", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const first = await goodwill(invoice, "2.20", [COFFEE]);
    const second = await goodwill(invoice, "2.20", [COFFEE]);
    const takenOff = await coffeesOff(invoice, first, second);
    expect((await receipt(second)).total).toBe("13.40");
    expect(await receipt(takenOff)).toEqual({
      lines: [
        { name: "Beer", quantity: "1", gross: "3.00" },
        { name: "Chips", quantity: "2", gross: "6.00" },
      ],
      total: "9.00",
      vatBreakdown: [{ rate: "10.00", base: "8.18", tax: "0.82" }],
    });
  });

  it("prints what is left of a dish added on two reopenings and taken off in part as a discount on the later row", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const first = await goodwill(invoice, "2.20", [COFFEE]);
    const second = await goodwill(invoice, "4.40", [TWO_COFFEES]);
    const takenOff = await coffeesOff(invoice, first, second);
    expect(await receipt(takenOff)).toEqual({
      lines: [
        { name: "Beer", quantity: "1", gross: "3.00" },
        { name: "Chips", quantity: "2", gross: "6.00" },
        {
          name: "Coffee",
          quantity: "2",
          gross: "2.20",
          listGross: "4.40",
          adjustments: [{ kind: "discount", amount: "2.20" }],
        },
      ],
      total: "11.20",
      vatBreakdown: [{ rate: "10.00", base: "10.18", tax: "1.02" }],
    });
  });

  it("prints a dish added naming no line on a correction by differences as an added line", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const [, chips] = await linesOf(invoice);
    // A correction by differences first, so the addition below files by differences too.
    await giveBack(invoice, "1.00", [chips!.id], true);
    const byDifferences = await goodwill(invoice, "2.20", [COFFEE]);
    const [row] = await v.db.select().from(sales).where(eq(sales.id, byDifferences));
    expect(row!.restatesSaleId).toBeNull();
    expect(await receipt(byDifferences)).toEqual({
      lines: [{ name: "Coffee", quantity: "1", gross: "2.20" }],
      total: "2.20",
      vatBreakdown: [{ rate: "10.00", base: "2.00", tax: "0.20" }],
    });
  });

  it("prints a correction by differences' own rows, as before", async () => {
    const invoice = await issue(BEER_AND_CHIPS, "9.00");
    const [beer, chips] = await linesOf(invoice);
    // A correction by differences first, so the give-back below files by differences too.
    await giveBack(invoice, "1.00", [chips!.id], true);
    const byDifferences = await giveBackInCash(invoice, "3.00", [beer!.id]);
    expect(await receipt(byDifferences)).toEqual({
      lines: [{ name: "Beer", quantity: "-1", gross: "-3.00" }],
      total: "-3.00",
      vatBreakdown: [{ rate: "10.00", base: "-2.73", tax: "-0.27" }],
    });
  });
});
