import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deviceOrigin, seriesId as brandSeriesId } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import {
  CORE_MIGRATIONS,
  invoiceSeries,
  nextInvoiceNumberOf,
  saleLines,
  sales,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { recordCorrection, type RecordCorrectionInput } from "./record-correction.js";
import { recordSale, type RecordSaleInput, type RecordSaleLine } from "./record-sale.js";
import { clockAt, seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";
import { seedReceiptCorrectionByDifferences } from "../test/seeded-corrections.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

const clock = clockAt("2026-03-01T13:05:00+01:00", 60);
let backend: FakeFiscalBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let receiptSeriesId: SeriesId;
let rectSeriesId: SeriesId;
let fullSeriesId: SeriesId;
let fullRectSeriesId: SeriesId;
let sessionId: string;

beforeEach(async () => {
  backend = new FakeFiscalBackend(suite.db);
  ({ deviceId, nodeId, seriesId: receiptSeriesId } = await seedTaxpayer(suite.db));
  rectSeriesId = await seedCorrectiveSeries(suite.db, nodeId);
  const [full, fullRect] = await suite.db
    .insert(invoiceSeries)
    .values([
      { nodeId, code: "F", purpose: "full" },
      { nodeId, code: "FR", purpose: "full_corrective" },
    ])
    .returning({ id: invoiceSeries.id });
  fullSeriesId = brandSeriesId(full!.id);
  fullRectSeriesId = brandSeriesId(fullRect!.id);
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
  const [person] = await seedPersons(suite.db, {
    displayName: "Supervisor",
    pinHash: hashPin("1234"),
    role: "supervisor",
  });
  sessionId = (
    await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId, personId: person!.id, pin: "1234" }),
    )
  ).id;
});

function line(lineNo: number, name: string, quantity: string, unitPrice: string, vatRate: string) {
  const total = (Number(quantity) * Number(unitPrice)).toFixed(2);
  return {
    lineNo,
    name,
    descriptions: { "es-ES": name },
    quantity,
    unitPrice,
    vatRate,
    lineTotal: total,
  } satisfies RecordSaleLine;
}

/** Two coffees at 5.00 (21%) and a water at 2.10 (10%): 14.41, as a full invoice or a receipt. */
async function sell(fullInvoice: boolean): Promise<SaleId> {
  const input: RecordSaleInput = {
    operationDescription: "Sale on the premises",
    origin: deviceOrigin(deviceId),
    nodeId,
    seriesId: fullInvoice ? fullSeriesId : receiptSeriesId,
    locale: "es-ES",
    invoiceLocales: ["es-ES"],
    total: "14.41",
    lines: [line(1, "Coffee", "2", "5.00", "21.00"), line(2, "Water", "1", "2.10", "10.00")],
    settlement: {
      kind: "immediate",
      tenders: [{ method: "card", amount: "14.41", tipAmount: "0", settledAt: new Date() }],
    },
    clock,
    ...(fullInvoice && {
      counterparty: { taxId: "12345678Z", legalName: "Ana Garcia", countryCode: "ES" },
      recipientAddress: "2 Main Street, 28013 Madrid, Spain",
    }),
  };
  const { saleId } = await withTransaction(suite.db, async (tx) => {
    await backend.registerNode(tx, nodeId);
    return recordSale(tx, backend, input);
  });
  return saleId;
}

async function lineIdOf(saleId: SaleId, lineNo: number): Promise<string> {
  const rows = await suite.db
    .select({ id: saleLines.id, lineNo: saleLines.lineNo })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId));
  return rows.find((row) => row.lineNo === lineNo)!.id;
}

/** One coffee taken off the invoice's coffee row: 5.00 and 1.05 at 21%. */
async function oneCoffeeOff(saleId: SaleId) {
  return {
    total: "-6.05",
    lines: [
      { ...line(1, "Coffee", "-1", "5.00", "21.00"), correctsLineId: await lineIdOf(saleId, 1) },
    ],
  };
}

/** `base` and its VAT at 10% (`total`) taken off the invoice's water row. */
async function waterOff(saleId: SaleId, base: string, total: string) {
  return {
    total,
    lines: [
      { ...line(1, "Water", "-1", base, "10.00"), correctsLineId: await lineIdOf(saleId, 2) },
    ],
  };
}

function input(
  correctsSaleId: SaleId,
  fullInvoice: boolean,
  change: Pick<RecordCorrectionInput, "total" | "lines">,
  reason: RecordCorrectionInput["reason"],
): RecordCorrectionInput {
  return {
    operationDescription: "Sale on the premises",
    origin: deviceOrigin(deviceId),
    nodeId,
    seriesId: fullInvoice ? fullRectSeriesId : rectSeriesId,
    correctsSaleId,
    ...change,
    ...(fullInvoice && { fullInvoice: true as const }),
    reason,
    authz: { sessionId },
    clock,
  };
}

function correct(request: RecordCorrectionInput) {
  return withTransaction(suite.db, (tx) => recordCorrection(tx, backend, request));
}

async function next(seriesId: SeriesId): Promise<number | undefined> {
  const [row] = await suite.db
    .select({ n: nextInvoiceNumberOf(invoiceSeries.id) })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.id, seriesId));
  return row?.n;
}

/** Refused `sale.correction_unsupported`, with no corrective sale, record or number taken. */
async function expectRefusedUnwritten(request: RecordCorrectionInput) {
  const salesBefore = await suite.db.select({ id: sales.id }).from(sales);
  const recordsBefore = await backend.recordsFor(nodeId);
  const numbersBefore = [await next(request.seriesId), await next(rectSeriesId)];
  const filing = vi.spyOn(backend, "recordCorrection");

  await expect(correct(request)).rejects.toMatchObject({
    code: "sale.correction_unsupported",
    params: { saleId: request.correctsSaleId },
  });

  expect(await suite.db.select({ id: sales.id }).from(sales)).toEqual(salesBefore);
  expect(await backend.recordsFor(nodeId)).toEqual(recordsBefore);
  expect([await next(request.seriesId), await next(rectSeriesId)]).toEqual(numbersBefore);
  expect(filing).not.toHaveBeenCalled();
}

/** Two restatements each taking 0.95 and 0.10 off the water at 10%, leaving 0.20 and 0.01. */
async function waterRestatedTwice(invoiceId: SaleId) {
  for (let i = 0; i < 2; i++) {
    await correct(input(invoiceId, true, await waterOff(invoiceId, "0.95", "-1.05"), "article_80"));
  }
}

/** Seeds a correction by differences taking 0.10 and 0.01 at 10% off the invoice's water. */
async function changedByDifferences(invoiceId: SaleId) {
  const change = await waterOff(invoiceId, "0.10", "-0.11");
  await withTransaction(suite.db, (tx) =>
    seedReceiptCorrectionByDifferences(tx, backend, input(invoiceId, true, change, "article_80")),
  );
}

describe("recordCorrection — reason other on part of a full invoice", () => {
  it("files a restatement of a full invoice corrected down by a line naming its row", async () => {
    const invoiceId = await sell(true);
    const filing = vi.spyOn(backend, "recordCorrection");

    const { saleId } = await correct(
      input(invoiceId, true, await oneCoffeeOff(invoiceId), "other"),
    );

    const [row] = await suite.db
      .select({
        correctionReason: sales.correctionReason,
        restatesSaleId: sales.restatesSaleId,
        restatedTotal: sales.restatedTotal,
        seriesId: sales.seriesId,
      })
      .from(sales)
      .where(eq(sales.id, saleId));
    expect(row).toEqual({
      correctionReason: "other",
      restatesSaleId: invoiceId,
      restatedTotal: 836,
      seriesId: fullRectSeriesId,
    });
    expect(filing.mock.calls[0]![2]).toMatchObject({
      correctsSaleId: invoiceId,
      reason: "other",
      rectifiesSaleId: invoiceId,
      restatement: { restated: { total: "8.36" } },
    });
  });

  it("refuses the same on a receipt", async () => {
    const receiptId = await sell(false);

    await expectRefusedUnwritten(input(receiptId, false, await oneCoffeeOff(receiptId), "other"));
  });

  it("refuses the same on a full invoice an earlier correction changed by differences", async () => {
    const invoiceId = await sell(true);
    await changedByDifferences(invoiceId);

    await expectRefusedUnwritten(input(invoiceId, true, await oneCoffeeOff(invoiceId), "other"));
  });

  it("refuses the same where every earlier correction restated but the restated figures would leave VAT below zero at a rate", async () => {
    const invoiceId = await sell(true);
    await waterRestatedTwice(invoiceId);

    // 0.15 and 0.02 would leave 0.05 and -0.01 at 10%, which no record may state.
    await expectRefusedUnwritten(
      input(invoiceId, true, await waterOff(invoiceId, "0.15", "-0.17"), "other"),
    );
  });

  it("still files the same for article 80, by differences", async () => {
    const invoiceId = await sell(true);
    await waterRestatedTwice(invoiceId);

    const { saleId } = await correct(
      input(invoiceId, true, await waterOff(invoiceId, "0.15", "-0.17"), "article_80"),
    );

    const [row] = await suite.db
      .select({ restatesSaleId: sales.restatesSaleId })
      .from(sales)
      .where(eq(sales.id, saleId));
    expect(row).toEqual({ restatesSaleId: null });
  });
});

describe('recordCorrection — reason "other_if_restated"', () => {
  /** What `request` filed: its stored reason and the version it restates, if any. */
  async function filedFor(request: RecordCorrectionInput) {
    const { saleId } = await correct(request);
    const [row] = await suite.db
      .select({ reason: sales.correctionReason, restatesSaleId: sales.restatesSaleId })
      .from(sales)
      .where(eq(sales.id, saleId));
    return row;
  }

  it("files an R4 restatement for a full invoice no correction has changed yet", async () => {
    const invoiceId = await sell(true);
    const filing = vi.spyOn(backend, "recordCorrection");

    expect(
      await filedFor(input(invoiceId, true, await oneCoffeeOff(invoiceId), "other_if_restated")),
    ).toEqual({ reason: "other", restatesSaleId: invoiceId });
    expect(filing.mock.calls[0]![2]).toMatchObject({
      reason: "other",
      restatement: { restated: { total: "8.36" } },
    });
  });

  it("files an R4 restatement for a full invoice only restatements have changed", async () => {
    const invoiceId = await sell(true);
    await waterRestatedTwice(invoiceId);

    expect(
      await filedFor(input(invoiceId, true, await oneCoffeeOff(invoiceId), "other_if_restated")),
    ).toEqual({ reason: "other", restatesSaleId: expect.any(String) });
  });

  it("files an R1 by differences after a correction by differences", async () => {
    const invoiceId = await sell(true);
    await changedByDifferences(invoiceId);
    const filing = vi.spyOn(backend, "recordCorrection");

    expect(
      await filedFor(input(invoiceId, true, await oneCoffeeOff(invoiceId), "other_if_restated")),
    ).toEqual({ reason: "article_80", restatesSaleId: null });
    expect(filing.mock.calls[0]![2]).toMatchObject({ reason: "article_80" });
    expect(filing.mock.calls[0]![2]).not.toHaveProperty("restatement");
  });

  it("files an R1 by differences where the restated figures would leave VAT below zero at a rate", async () => {
    const invoiceId = await sell(true);
    await waterRestatedTwice(invoiceId);

    expect(
      await filedFor(
        input(invoiceId, true, await waterOff(invoiceId, "0.15", "-0.17"), "other_if_restated"),
      ),
    ).toEqual({ reason: "article_80", restatesSaleId: null });
  });

  it("files a whole credit, which never restates, as article 80", async () => {
    const invoiceId = await sell(true);

    expect(
      await filedFor({
        ...input(
          invoiceId,
          true,
          {
            total: "-14.41",
            lines: [
              {
                ...line(1, "Coffee", "-2", "5.00", "21.00"),
                correctsLineId: await lineIdOf(invoiceId, 1),
              },
              {
                ...line(2, "Water", "-1", "2.10", "10.00"),
                correctsLineId: await lineIdOf(invoiceId, 2),
              },
            ],
          },
          "other_if_restated",
        ),
        wholeInvoice: true,
      }),
    ).toEqual({ reason: "article_80", restatesSaleId: null });
  });

  it("refuses it on a receipt", async () => {
    const receiptId = await sell(false);

    await expectRefusedUnwritten(
      input(receiptId, false, await oneCoffeeOff(receiptId), "other_if_restated"),
    );
  });
});
