import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { decimal, deviceOrigin } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type { TrustedClock } from "@waitron/fiscal";
import { CORE_MIGRATIONS, captureError, saleReissues, sales, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { previewCorrectionAmounts } from "./correction-history.js";
import { correctionTargetFor } from "./correction-target.js";
import { recordCorrection } from "./record-correction.js";
import { recordReplacement } from "./record-replacement.js";
import { seedBareSale, seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

const clock: TrustedClock = {
  now: () => ({
    instant: new Date("2026-10-05T13:05:00+02:00"),
    offsetMinutes: 120,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("not used");
  },
  currentAnchor: () => null,
};

let seed: { deviceId: DeviceId; nodeId: NodeId; seriesId: SeriesId };
let rectSeriesId: SeriesId;
let invoiceNumber = 0;

beforeEach(async () => {
  invoiceNumber = 0;
  seed = await seedTaxpayer(suite.db);
  rectSeriesId = await seedCorrectiveSeries(suite.db, seed.nodeId);
});

function sale(overrides: Parameters<typeof seedBareSale>[2] = {}): Promise<SaleId> {
  invoiceNumber += 1;
  return seedBareSale(suite.db, seed, { invoiceNumber, ...overrides });
}

/** Receipt FS/123 (€9.00), refunded €3.00 by an R5, credited −€6.00 and made full invoice FF/12. */
async function reissued(): Promise<{ receipt: SaleId; credit: SaleId; invoice: SaleId }> {
  const receipt = await sale({ total: "9.00" });
  await sale({ total: "-3.00", correctsSaleId: receipt });
  const credit = await sale({ total: "-6.00", creditsSaleId: receipt });
  const invoice = await sale({ total: "6.00", counterpartyTaxId: "B99999999" });
  await suite.db
    .insert(saleReissues)
    .values({ originalSaleId: receipt, creditSaleId: credit, invoiceSaleId: invoice });
  return { receipt, credit, invoice };
}

function targetOf(saleId: SaleId): Promise<SaleId> {
  return withTransaction(suite.db, (tx) => correctionTargetFor(tx, saleId));
}

describe("correctionTargetFor", () => {
  it("answers the full invoice for a reissued receipt and for the full invoice itself", async () => {
    const { receipt, invoice } = await reissued();
    expect(await targetOf(receipt)).toBe(invoice);
    expect(await targetOf(invoice)).toBe(invoice);
  });

  it("answers the full invoice for the replacement of a receipt that was then reissued", async () => {
    const receipt = await sale({ total: "9.00" });
    const replacement = await sale({
      total: "9.00",
      correctsSaleId: receipt,
      replacesOriginal: true,
    });
    const credit = await sale({ total: "-9.00", creditsSaleId: receipt });
    const invoice = await sale({ total: "9.00", counterpartyTaxId: "B99999999" });
    await suite.db
      .insert(saleReissues)
      .values({ originalSaleId: receipt, creditSaleId: credit, invoiceSaleId: invoice });
    expect(await targetOf(receipt)).toBe(invoice);
    expect(await targetOf(replacement)).toBe(invoice);
  });

  it("answers the full invoice's replacement when it has one", async () => {
    const { receipt, invoice } = await reissued();
    const r4 = await sale({
      total: "6.00",
      correctsSaleId: invoice,
      replacesOriginal: true,
      counterpartyTaxId: "B99999999",
    });
    expect(await targetOf(receipt)).toBe(r4);
    expect(await targetOf(invoice)).toBe(r4);
  });

  it("answers the credit for the credit", async () => {
    const { credit } = await reissued();
    expect(await targetOf(credit)).toBe(credit);
  });

  it("still answers a receipt's replacement, and a sale with neither itself", async () => {
    const receipt = await sale({ total: "9.00" });
    const replacement = await sale({
      total: "9.00",
      correctsSaleId: receipt,
      replacesOriginal: true,
    });
    const plain = await sale({ total: "4.00" });
    expect(await targetOf(receipt)).toBe(replacement);
    expect(await targetOf(plain)).toBe(plain);
  });
});

describe("correcting a credit", () => {
  async function salesCount(): Promise<number> {
    return (await suite.db.select({ id: sales.id }).from(sales)).length;
  }

  async function expectRefusedAsCredit(run: () => Promise<unknown>, credit: SaleId) {
    const before = await salesCount();
    const error = await captureError(run);
    expect(error).toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "credit" },
    });
    expect(await salesCount()).toBe(before);
    expect(
      await suite.db.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, credit)),
    ).toEqual([]);
  }

  it("refuses recording a correction of the credit, writing nothing", async () => {
    const { credit } = await reissued();
    await expectRefusedAsCredit(
      () =>
        withTransaction(suite.db, (tx) =>
          recordCorrection(tx, new FakeFiscalBackend(suite.db), {
            operationDescription: "Sale on premises",
            origin: deviceOrigin(seed.deviceId),
            nodeId: seed.nodeId,
            seriesId: rectSeriesId,
            correctsSaleId: credit,
            total: "1.00",
            lines: [
              {
                lineNo: 1,
                name: "Chips",
                descriptions: { "es-ES": "Patatas" },
                quantity: "1",
                unitPrice: "1.00",
                vatRate: "10.00",
                lineTotal: "0.91",
              },
            ],
            authz: { sessionId: "no-session" },
            clock,
          }),
        ),
      credit,
    );
  });

  it("refuses previewing a correction of the credit", async () => {
    const { credit } = await reissued();
    await expectRefusedAsCredit(
      () =>
        withTransaction(suite.db, (tx) =>
          previewCorrectionAmounts(tx, new FakeFiscalBackend(suite.db), credit, seed.nodeId, {
            gross: decimal("1.00"),
          }),
        ),
      credit,
    );
  });

  it("refuses replacing the credit, writing nothing", async () => {
    const { credit } = await reissued();
    await expectRefusedAsCredit(
      () =>
        withTransaction(suite.db, (tx) =>
          recordReplacement(tx, new FakeFiscalBackend(suite.db), {
            operationDescription: "Sale on premises",
            origin: deviceOrigin(seed.deviceId),
            nodeId: seed.nodeId,
            seriesId: rectSeriesId,
            correctsSaleId: credit,
            authz: { sessionId: "no-session" },
            clock,
          }),
        ),
      credit,
    );
  });
});
