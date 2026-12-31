import { and, eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { previewCorrectionAmounts, recordCorrection, type RecordSaleLine } from "@waitron/core";
import {
  allocateInvoiceNumber,
  captureError,
  invoiceCorrections,
  readLiveSeriesIdTx,
  saleLines,
  sales,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { receiptLabelsFor } from "@waitron/country-packs";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  decimal,
  decimalToCents,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  type SaleId,
} from "@waitron/shared";
import {
  advanceBills,
  printed,
  provisionAdvanceVenue,
  spanish,
  type AdvanceVenue,
} from "./testing/advance-bills.js";
import { inTx } from "./testing/bill-venue.js";
import { adminTillCookie, makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { splitOfLines } from "./testing/invoice-correction.js";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import { creditToZero } from "./cancel-credit.js";
import { readRestatedInvoice } from "./restated-invoice.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import "./errors.js";

// A table's receipt that took a €30.00 payment on account off its €120.00 tasting menu, made a
// full invoice: the full invoice repeats the payment-on-account line at −30.00, total 90.00.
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
const {
  seated,
  seatedTakeaway,
  cash,
  advance,
  payRest,
  restId,
  advanceFacts,
  caption,
  previewGiveBack,
  giveBack,
  readTicket,
} = advanceBills(() => advanceVenue);

/** The full invoice of a €120.00 tasting menu that took a €30.00 payment on account off. */
async function fullInvoiceTakingAnAdvanceOff(): Promise<SaleId> {
  const billId = await seated("Tasting menu");
  await advance(billId, "30.00");
  const paid = await cash(billId, "90.00");
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, await restId(billId));
  return brandSaleId(invoiceSaleId);
}

async function linesOf(saleId: SaleId) {
  return venue()
    .db.select({
      id: saleLines.id,
      lineGross: saleLines.lineGross,
      advanceRole: saleLines.advanceRole,
    })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
}

/** Files, through core's writer, a restatement of `saleId` with `change`'s total and lines. */
function restate(
  saleId: SaleId,
  change: Pick<Parameters<typeof recordCorrection>[2], "total" | "lines" | "partialVatBreakdown">,
) {
  return withTransaction(venue().db, async (tx) => {
    const session = await loginWithPin(tx, {
      deviceId: venue().deviceId,
      personId: venue().adminId,
      pin: "1234",
    });
    const { saleId: corrective } = await recordCorrection(tx, venue().backend, {
      operationDescription: "Restaurant service",
      origin: venue().cfg.origin,
      nodeId: venue().cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue().cfg.nodeId, "full_corrective")),
      fullInvoice: true,
      correctsSaleId: saleId,
      ...change,
      clock: venue().clock,
      authz: { sessionId: session.id },
    });
    return corrective;
  });
}

/** Gives `gross` back off the line `lineId` of `saleId` by restatement, with the lines and split
 * core's preview gives, as the give-back flow files a correction. */
async function restateFromPreview(saleId: SaleId, gross: string, lineId: string) {
  const preview = await withTransaction(venue().db, (tx) =>
    previewCorrectionAmounts(
      tx,
      venue().backend,
      saleId,
      venue().cfg.nodeId,
      { gross: decimal(gross), lineIds: [lineId] },
      AS_ADMITTED,
    ),
  );
  return restate(saleId, {
    total: negateDecimal(preview.gross),
    lines: preview.lines,
    partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
      rate,
      base: negateDecimal(base),
      tax: negateDecimal(tax),
    })),
  });
}

function receiptOf(saleId: SaleId) {
  return withTransaction(venue().db, (tx) =>
    readTransactionReceipt(venue().backend, tx, venue().cfg, saleId),
  );
}

describe("a restatement of a full invoice that took a payment on account off", () => {
  it("keeps the payment-on-account line as filed and takes 10.00 given back off the tasting menu", async () => {
    const invoice = await fullInvoiceTakingAnAdvanceOff();
    const [menu, deduction] = await linesOf(invoice);
    expect(deduction).toMatchObject({ lineGross: -3000, advanceRole: "deduction" });

    const restated = await restateFromPreview(invoice, "10.00", menu!.id);

    const read = await withTransaction(venue().db, async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, restated));
      return readRestatedInvoice(tx, sale!);
    });
    expect(
      read!.rows.map(({ line, discount, setMenuPartTaken, baseTaken }) => ({
        advanceRole: line.advanceRole,
        lineGross: line.lineGross,
        discount,
        setMenuPartTaken,
        baseTaken,
      })),
    ).toEqual([
      {
        advanceRole: null,
        lineGross: 12000,
        discount: "10.00",
        setMenuPartTaken: "0.00",
        baseTaken: "9.09",
      },
      {
        advanceRole: "deduction",
        lineGross: -3000,
        discount: "0.00",
        setMenuPartTaken: "0.00",
        baseTaken: "0.00",
      },
    ]);
    expect(read!.reductions).toEqual([]);
    expect(read!.total).toBe("80.00");
    expect(read!.vatBreakdown).toEqual([{ rate: "10.00", base: "72.73", tax: "7.27" }]);

    const receipt = await receiptOf(restated);
    expect(
      receipt.lines.map(({ gross, listGross, keepsUnitPrice, adjustments, net, advance }) => ({
        gross,
        listGross,
        keepsUnitPrice,
        adjustments,
        base: net!.base,
        tax: net!.tax,
        advance: advance !== undefined,
      })),
    ).toEqual([
      {
        gross: "110.00",
        listGross: "120.00",
        keepsUnitPrice: true,
        adjustments: [{ kind: "discount", amount: "10.00" }],
        base: "100.00",
        tax: "10.00",
        advance: false,
      },
      {
        gross: "-30.00",
        listGross: undefined,
        keepsUnitPrice: undefined,
        adjustments: undefined,
        base: "-27.27",
        tax: "-2.73",
        advance: true,
      },
    ]);
    expect(receipt.lines.at(-1)!.advance).toMatchObject({ base: "27.27", tax: "2.73" });
    expect(receipt.total).toBe("80.00");
    expect(receipt.vatBreakdown).toEqual([{ rate: "10.00", base: "72.73", tax: "7.27" }]);
  });

  it("files 85.00 off the tasting menu, leaving 5.00, and refuses 91.00 off it, more than the 90.00 the invoice stands at", async () => {
    const invoice = await fullInvoiceTakingAnAdvanceOff();
    const [menu] = await linesOf(invoice);
    const offMenu = (base: string, gross: string): RecordSaleLine[] => [
      {
        lineNo: 1,
        name: "Tasting menu",
        descriptions: { "es-ES": "Tasting menu" },
        quantity: "-1",
        unitPrice: base,
        vatRate: "10.00",
        lineTotal: `-${base}`,
        lineGross: `-${gross}`,
        correctsLineId: menu!.id,
      },
    ];
    const before = await venue().db.select().from(sales).where(eq(sales.correctsSaleId, invoice));

    await expect(
      restate(invoice, { total: "-91.00", lines: offMenu("82.73", "91.00") }),
    ).rejects.toMatchObject({ code: "sale.correction_exceeds_total" });
    expect(await venue().db.select().from(sales).where(eq(sales.correctsSaleId, invoice))).toEqual(
      before,
    );

    const restated = await restateFromPreview(invoice, "85.00", menu!.id);
    const receipt = await receiptOf(restated);
    expect(receipt.total).toBe("5.00");
    expect(receipt.lines.map(({ gross }) => gross)).toEqual(["35.00", "-30.00"]);
    // Core's split takes the payment on account into account; the rows come to it, 31.81 less
    // 27.27 before VAT and 3.19 less 2.73 of VAT, with no reduction.
    expect(receipt.vatBreakdown).toEqual([{ rate: "10.00", base: "4.54", tax: "0.46" }]);
    expect(receipt.reductions).toBeUndefined();
    expect(receipt.lines.map(({ net }) => [net!.base, net!.tax])).toEqual([
      ["31.81", "3.19"],
      ["-27.27", "-2.73"],
    ]);
  });

  it("previews 90.00 given back, all the invoice asks for, as a correction: the 30.00 paid on account still buys part of the menu", async () => {
    const invoice = await fullInvoiceTakingAnAdvanceOff();
    const shown = await previewGiveBack(
      invoice,
      { purpose: "goodwill", amount: "90.00" },
      adminCookie,
    );
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json.corrective).toBeDefined();
    expect(shown.json.corrective).not.toHaveProperty("cancellation");
  });

  it("previews 120.00 given back, the 90.00 and the 30.00 paid on account, as a cancellation, and files it as one", async () => {
    const invoice = await fullInvoiceTakingAnAdvanceOff();
    const shown = await previewGiveBack(
      invoice,
      { purpose: "goodwill", amount: "120.00" },
      adminCookie,
    );
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json.parts).toMatchObject([{ kind: "correction", amount: "120.00" }]);
    expect(shown.json.corrective).toMatchObject({ cancellation: true });
    const pressed = await giveBack(invoice, "120.00", "cash", adminCookie);
    expect(pressed.json.parts).toMatchObject([{ state: "completed", cancellation: true }]);
  });

  it("creditToZero of it after 10.00 given back leaves the payment-on-account line out: -80.00, all off the tasting menu", async () => {
    const invoice = await fullInvoiceTakingAnAdvanceOff();
    const [menu] = await linesOf(invoice);
    await restateFromPreview(invoice, "10.00", menu!.id);

    const credit = await withTransaction(venue().db, async (tx) => {
      const session = await loginWithPin(tx, {
        deviceId: venue().deviceId,
        personId: venue().adminId,
        pin: "1234",
      });
      const [sale] = await tx.select().from(sales).where(eq(sales.id, invoice));
      return creditToZero(
        tx,
        { backend: venue().backend, clock: venue().clock },
        venue().cfg,
        { id: invoice, total: sale!.total },
        { sessionId: session.id },
        { reason: "other", personId: venue().adminId, askedAt: venue().cfg.origin },
      );
    });

    const [stored] = await venue().db.select().from(sales).where(eq(sales.id, credit));
    expect(stored!.total).toBe(-8000);
    expect(
      (await linesOf(credit)).map(({ lineGross, advanceRole }) => ({ lineGross, advanceRole })),
    ).toEqual([{ lineGross: -8000, advanceRole: null }]);
  });
});

/**
 * Gives `gross` back on the ticket `saleId`, backing its payments on account out: its `invoice_corrections` row opened, naming `lineIds` or no dish, the correction
 * core's backing-out preview shows filed through `recordCorrection`, and the row marked filed.
 */
function giveBackBackingOut(saleId: string, gross: string, lineIds: string[] | null) {
  return withTransaction(venue().db, (tx) => fileBackingOut(tx, saleId, gross, lineIds));
}

/** `giveBackBackingOut` inside `tx`. */
async function fileBackingOut(
  tx: Transaction,
  saleId: string,
  gross: string,
  lineIds: string[] | null,
) {
  const [opened] = await tx
    .insert(invoiceCorrections)
    .values({
      originalSaleId: saleId,
      submissionId: crypto.randomUUID(),
      fingerprint: "fixture",
      gross: decimalToCents(decimal(gross)),
      lineIds,
      reason: "Goodwill",
      requestedBy: venue().adminId,
      authorizedBy: venue().adminId,
      viaOverride: false,
      source: "device",
      deviceId: venue().deviceId,
      nodeId: venue().cfg.nodeId,
      state: "open",
    })
    .returning({ id: invoiceCorrections.id });
  const preview = await previewCorrectionAmounts(
    tx,
    venue().backend,
    brandSaleId(saleId),
    venue().cfg.nodeId,
    { gross: decimal(gross), backOut: true, ...(lineIds === null ? {} : { lineIds }) },
  );
  const session = await loginWithPin(tx, {
    deviceId: venue().deviceId,
    personId: venue().adminId,
    pin: "1234",
  });
  const { saleId: corrective } = await recordCorrection(tx, venue().backend, {
    operationDescription: "Restaurant service",
    origin: venue().cfg.origin,
    nodeId: venue().cfg.nodeId,
    seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue().cfg.nodeId, "corrective")),
    correctsSaleId: brandSaleId(saleId),
    total: preview.total,
    lines: preview.lines,
    partialVatBreakdown: splitOfLines(preview.lines),
    clock: venue().clock,
    authz: { sessionId: session.id },
  });
  await tx
    .update(invoiceCorrections)
    .set({ state: "filed", correctiveSaleId: corrective, endedAt: new Date().toISOString() })
    .where(eq(invoiceCorrections.id, opened!.id));
  return corrective;
}

/** The ticket S/101 of the adviser's example: Burger 16.50, Salad 11.00 and two bottles of wine,
 * €71.50 at 10%, taking off S/90, a €22.00 payment on account, and paid €49.50. */
async function exampleTicket() {
  const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  const advanceId = await advance(billId, "22.00");
  await payRest(billId, "49.50");
  const saleId = await restId(billId);
  const lines = await linesOf(brandSaleId(saleId));
  return { saleId, advanceId, lines };
}

/** The paper from its first dish line on: the dishes, what was taken off them, the total and the
 * VAT table. */
const fromTheBurger = (lines: readonly string[]) =>
  lines.slice(lines.findIndex((entry) => entry.startsWith("Burger")));

const english = receiptLabelsFor("en-GB");

/** The VAT table's heading row in `labels`. */
const vatHeader = (labels: typeof spanish) =>
  [labels.taxRateColumn, labels.taxBaseColumn, labels.taxAmountColumn, labels.taxTotalColumn].join(
    " ",
  );

/** `lines` as one text, so a sentence the paper wrapped reads whole. */
const joined = (lines: readonly string[]) => lines.join(" ");

/** The Spanish amount line of a restatement that backed `advanceNumber` out, its amounts as
 * printed: the change, the reduction and the advance. */
function spanishAmountLine(change: string, reduction: string, back: string, advanceNumber: string) {
  const advance = spanish.advanceNoLongerTakenOff.replace("{number}", advanceNumber);
  return `${spanish.rectificationAmount} ${change} (${spanish.reduction.toLocaleLowerCase("es-ES")} ${reduction}; ${advance} +${back})`;
}

describe("a ticket restated with its payment on account backed out", () => {
  it("goodwill: prints the dishes as sold, «Rebaja -55,00», no payment on account and TOTAL 16,50", async () => {
    const { saleId, advanceId } = await exampleTicket();
    const advanceCaption = await caption(advanceId);
    const { invoiceNumber: advanceNumber } = await advanceFacts(advanceId);

    const ticket = await readTicket(await giveBackBackingOut(saleId, "55.00", null));

    const spanishLines = printed(ticket);
    expect(spanishLines).toEqual(
      expect.arrayContaining([`${spanish.reduction} -55,00`, "TOTAL 16,50 €"]),
    );
    expect(joined(spanishLines)).toContain(
      spanishAmountLine("-33,00 €", "-55,00", "22,00", advanceNumber),
    );
    expect(fromTheBurger(spanishLines)).toEqual([
      "Burger (customer) 16,50",
      "Salad (customer) 11,00",
      "Bottle of wine (customer) 22,00",
      "Bottle of wine (customer) 22,00",
      `${spanish.reduction} -55,00`,
      "TOTAL 16,50 €",
      vatHeader(spanish),
      "10 % 15,00 1,50 16,50",
    ]);
    expect(spanishLines.filter((entry) => entry.includes(advanceCaption))).toEqual([]);
    expect(spanishLines.filter((entry) => entry.includes(spanish.paymentOnAccount))).toEqual([]);

    const englishLines = printed({ ...ticket, locale: "en-GB" });
    expect(englishLines).toEqual(expect.arrayContaining(["Reduction -55.00", "TOTAL €16.50"]));
    expect(fromTheBurger(englishLines)).toEqual([
      "Burger (customer) 16.50",
      "Salad (customer) 11.00",
      "Bottle of wine (customer) 22.00",
      "Bottle of wine (customer) 22.00",
      "Reduction -55.00",
      "TOTAL €16.50",
      vatHeader(english),
      "10% 15.00 1.50 16.50",
    ]);
    expect(joined(englishLines)).toContain(
      `Amount of the correction -€33.00 (reduction -55.00; advance payment ${advanceNumber} no longer taken off +22.00)`,
    );
    expect(englishLines.filter((entry) => entry.includes("Advance payment"))).toEqual([]);
  });

  it("dish-named: the salad and both bottles show their discounts under each, no payment on account and TOTAL 16,50", async () => {
    const { saleId, advanceId, lines } = await exampleTicket();
    const [, salad, wine, wineAgain] = lines;
    const { invoiceNumber: advanceNumber } = await advanceFacts(advanceId);

    const ticket = await readTicket(
      await giveBackBackingOut(saleId, "55.00", [salad!.id, wine!.id, wineAgain!.id]),
    );

    const spanishLines = printed(ticket);
    expect(spanishLines.filter((entry) => entry.startsWith(spanish.reduction))).toEqual([]);
    expect(spanishLines).toEqual(expect.arrayContaining(["TOTAL 16,50 €"]));
    expect(joined(spanishLines)).toContain(
      spanishAmountLine("-33,00 €", "-55,00", "22,00", advanceNumber),
    );
    expect(fromTheBurger(spanishLines)).toEqual([
      "Burger (customer) 16,50",
      "Salad (customer) 11,00",
      `${spanish.discount} 100 % -11,00`,
      "Bottle of wine (customer) 22,00",
      `${spanish.discount} 100 % -22,00`,
      "Bottle of wine (customer) 22,00",
      `${spanish.discount} 100 % -22,00`,
      "TOTAL 16,50 €",
      vatHeader(spanish),
      "10 % 15,00 1,50 16,50",
    ]);
    expect(spanishLines.filter((entry) => entry.includes(spanish.paymentOnAccount))).toEqual([]);

    const englishLines = printed({ ...ticket, locale: "en-GB" });
    expect(englishLines).toEqual(expect.arrayContaining(["TOTAL €16.50"]));
    expect(englishLines.filter((entry) => entry.startsWith("Reduction"))).toEqual([]);
    expect(fromTheBurger(englishLines)).toEqual([
      "Burger (customer) 16.50",
      "Salad (customer) 11.00",
      "Discount 100% -11.00",
      "Bottle of wine (customer) 22.00",
      "Discount 100% -22.00",
      "Bottle of wine (customer) 22.00",
      "Discount 100% -22.00",
      "TOTAL €16.50",
      vatHeader(english),
      "10% 15.00 1.50 16.50",
    ]);
    expect(joined(englishLines)).toContain(
      `Amount of the correction -€33.00 (reduction -55.00; advance payment ${advanceNumber} no longer taken off +22.00)`,
    );
    expect(englishLines.filter((entry) => entry.includes("Advance payment"))).toEqual([]);
  });

  it("mixed rates: €60.00 off the wine case restates the takeaway ticket at €40.00, the €50.00 advance no longer taken off", async () => {
    const billId = await seatedTakeaway("Salad bowl", "Wine case");
    const advanceId = await advance(billId, "50.00");
    await payRest(billId, "50.00");
    const saleId = await restId(billId);
    const [, wineCase] = await linesOf(brandSaleId(saleId));
    const { invoiceNumber: advanceNumber } = await advanceFacts(advanceId);

    const ticket = await readTicket(await giveBackBackingOut(saleId, "60.00", [wineCase!.id]));

    const spanishLines = printed(ticket);
    expect(spanishLines).toEqual(expect.arrayContaining(["TOTAL 40,00 €"]));
    expect(joined(spanishLines)).toContain(
      spanishAmountLine("-10,00 €", "-60,00", "50,00", advanceNumber),
    );
    expect(spanishLines.filter((entry) => entry.includes(spanish.paymentOnAccount))).toEqual([]);
    expect(ticket.vatBreakdown).toEqual([
      { rate: "10.00", base: "18.18", tax: "1.82" },
      { rate: "21.00", base: "16.53", tax: "3.47" },
    ]);
  });

  it("a full invoice made from the ticket afterwards repeats its €16.50 with no payment-on-account line", async () => {
    const { saleId } = await exampleTicket();
    await giveBackBackingOut(saleId, "55.00", null);

    const { invoiceSaleId, creditSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);

    const invoiceLines = await linesOf(brandSaleId(invoiceSaleId));
    expect(invoiceLines.filter((line) => line.advanceRole !== null)).toEqual([]);
    expect(invoiceLines.reduce((sum, line) => sum + line.lineGross!, 0)).toBe(1650);
    const totals = await venue()
      .db.select({ id: sales.id, total: sales.total })
      .from(sales)
      .where(inArray(sales.id, [invoiceSaleId, creditSaleId]));
    expect(Object.fromEntries(totals.map((row) => [row.id, row.total]))).toEqual({
      [invoiceSaleId]: 1650,
      [creditSaleId]: -1650,
    });
  });

  it("refuses to print a stored restatement that reverses a deduction line other than whole", async () => {
    const { saleId } = await exampleTicket();
    const filed = await giveBackBackingOut(saleId, "55.00", null);

    // A second version reversing half the line again, with SR/8's full reversal: 33.00 of 22.00.
    const halved = await withTransaction(venue().db, async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, filed));
      const [row] = await tx
        .insert(sales)
        .values({
          ...sale!,
          id: crypto.randomUUID(),
          invoiceNumber: await allocateInvoiceNumber(tx, sale!.seriesId),
          restatesSaleId: filed,
        })
        .returning();
      const lines = await tx.select().from(saleLines).where(eq(saleLines.saleId, filed));
      await tx.insert(saleLines).values(
        lines.map((line) => ({
          ...line,
          id: crypto.randomUUID(),
          saleId: row!.id,
          ...(line.advanceRole === "deduction" && {
            lineTotal: line.lineTotal / 2,
            lineGross: line.lineGross! / 2,
          }),
        })),
      );
      return row!;
    });

    expect(
      await captureError(() =>
        withTransaction(venue().db, (tx) => readRestatedInvoice(tx, halved)),
      ),
    ).toMatchObject({ code: "sale.correction_history_unusable" });
  });

  it("refuses to print a deduction reversed whole by two versions, though the totals agree", async () => {
    const { saleId } = await exampleTicket();
    const filed = await giveBackBackingOut(saleId, "55.00", null);

    // A second version filing only the deduction's reversal again, +22.00 at 10%, so the bill's
    // figures still add up to the 16.50 it restates.
    const twice = await withTransaction(venue().db, async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, filed));
      const [row] = await tx
        .insert(sales)
        .values({
          ...sale!,
          id: crypto.randomUUID(),
          invoiceNumber: await allocateInvoiceNumber(tx, sale!.seriesId),
          restatesSaleId: filed,
          total: 2200,
          vatBreakdown: [{ rate: "10.00", base: "20.00", tax: "2.00" }],
        })
        .returning();
      const [reversal] = await tx
        .select()
        .from(saleLines)
        .where(and(eq(saleLines.saleId, filed), eq(saleLines.advanceRole, "deduction")));
      await tx.insert(saleLines).values({ ...reversal!, id: crypto.randomUUID(), saleId: row!.id });
      return row!;
    });

    expect(twice.restatedTotal).toBe(1650);
    expect(
      await captureError(() => withTransaction(venue().db, (tx) => readRestatedInvoice(tx, twice))),
    ).toMatchObject({ code: "sale.correction_history_unusable" });
  });

  type Reversal = Partial<typeof saleLines.$inferSelect>;
  it.each<[string, Reversal, Reversal]>([
    [
      "at €5.50 and €16.50",
      { lineGross: 550, lineTotal: 500 },
      { lineGross: 1650, lineTotal: 1500 },
    ],
    ["at gross €5.50 and €16.50, base kept", { lineGross: 550 }, { lineGross: 1650 }],
    ["at base €5.00 and €15.00, gross kept", { lineTotal: 500 }, { lineTotal: 1500 }],
    ["one at 21%", { vatRate: 2100 }, {}],
  ])(
    "refuses to print two €11.00 deductions stored reversed %s, though the totals agree",
    async (_, first, second) => {
      const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
      await advance(billId, "11.00");
      await advance(billId, "11.00");
      await payRest(billId, "49.50");
      const saleId = await restId(billId);
      expect(
        (await linesOf(brandSaleId(saleId)))
          .filter((line) => line.advanceRole === "deduction")
          .map((line) => line.lineGross),
      ).toEqual([-1100, -1100]);

      // Written as the writer would, then stored with the two reversals changed, which it refuses.
      const rollBack = new Error("roll back");
      let written: {
        sale: typeof sales.$inferSelect;
        lines: (typeof saleLines.$inferSelect)[];
        opened: typeof invoiceCorrections.$inferSelect;
      };
      const error = await captureError(() =>
        withTransaction(venue().db, async (tx) => {
          const corrective = await fileBackingOut(tx, saleId, "55.00", null);
          const [sale] = await tx.select().from(sales).where(eq(sales.id, corrective));
          const [opened] = await tx
            .select()
            .from(invoiceCorrections)
            .where(eq(invoiceCorrections.correctiveSaleId, corrective));
          written = {
            sale: sale!,
            lines: await tx.select().from(saleLines).where(eq(saleLines.saleId, corrective)),
            opened: opened!,
          };
          throw rollBack;
        }),
      );
      expect(error).toBe(rollBack);
      const reversals = written!.lines.filter((line) => line.advanceRole === "deduction");
      expect(reversals.map((line) => [line.lineGross, line.lineTotal])).toEqual([
        [1100, 1000],
        [1100, 1000],
      ]);
      const stored = new Map([
        [reversals[0]!.id, first],
        [reversals[1]!.id, second],
      ]);
      await withTransaction(venue().db, async (tx) => {
        await tx.insert(sales).values(written.sale);
        await tx
          .insert(saleLines)
          .values(written.lines.map((line) => ({ ...line, ...stored.get(line.id) })));
        await tx.insert(invoiceCorrections).values(written.opened);
      });

      expect(
        await captureError(() =>
          withTransaction(venue().db, (tx) => readRestatedInvoice(tx, written.sale)),
        ),
      ).toMatchObject({ code: "sale.correction_history_unusable" });
    },
  );
});
