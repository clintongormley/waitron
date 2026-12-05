import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { previewCorrectionAmounts, recordCorrection, type RecordSaleLine } from "@waitron/core";
import { seedFullInvoiceRestatement } from "@waitron/core/test/seeded-corrections.js";
import { readLiveSeriesIdTx, saleLines, sales, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  decimal,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  type SaleId,
} from "@waitron/shared";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx } from "./testing/bill-venue.js";
import { adminTillCookie, makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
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
const { seated, cash, advance, restId } = advanceBills(() => advanceVenue);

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

/** Files, through core's writer, a restatement of `saleId` with `change`'s total and lines,
 * seeded: core files a full invoice's corrections by differences. */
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
    const { saleId: corrective } = await seedFullInvoiceRestatement(tx, venue().backend, {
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
});
