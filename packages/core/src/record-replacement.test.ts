import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError, decimal, seriesId as brandSeriesId, deviceOrigin } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type { Counterparty, FiscalBackend, TrustedClock } from "@waitron/fiscal";
import {
  CORE_MIGRATIONS,
  incidents,
  invoiceSeries,
  saleLines,
  sales,
  taxpayer,
  withTransaction,
  nextInvoiceNumberOf,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin, startManagementSession } from "@waitron/identity";
import { recordCorrection } from "./record-correction.js";
import { seedReceiptCorrectionByDifferences } from "../test/seeded-corrections.js";
import { recordReplacement } from "./record-replacement.js";
import type { RecordReplacementInput } from "./record-replacement.js";
import { recordReissue } from "./record-reissue.js";
import { recordSale } from "./record-sale.js";
import type { RecordSaleInput } from "./record-sale.js";
import { recordVoid } from "./record-void.js";
import { seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";

let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId;
let rectSeriesId: SeriesId;
let supervisorId: string;
let supervisorSessionId: string;
let staffSessionId: string;
let managerSessionId: string;

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId } = await seedTaxpayer(suite.db));
  rectSeriesId = await seedCorrectiveSeries(suite.db, nodeId);
  supervisorId = await seedPerson("supervisor");
  supervisorSessionId = await openSession(supervisorId);
  staffSessionId = await openSession(await seedPerson("staff"));
  managerSessionId = await openSession(await seedPerson("manager"));
});

async function seedPerson(role: "staff" | "supervisor" | "manager"): Promise<string> {
  const [row] = await seedPersons(suite.db, {
    displayName: `P ${role}`,
    pinHash: hashPin("1234"),
    role,
  });
  return row!.id;
}

async function openSession(personId: string): Promise<string> {
  const { deviceId: till } = await seedDevice(suite.db, {});
  const session = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId: till, personId, pin: "1234" }),
  );
  return session.id;
}

const steadyClock: TrustedClock = {
  now: () => ({
    instant: new Date("2026-03-02T13:05:00+01:00"),
    offsetMinutes: 60,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("steadyClock: anchor() is not used here");
  },
  currentAnchor: () => null,
};

/** A 12.10 ticket: one line, 10.00 base and 2.10 VAT at 21%. */
async function sell(backend: FiscalBackend, overrides: Partial<RecordSaleInput> = {}) {
  return withTransaction(suite.db, async (tx) => {
    await backend.registerNode(tx, nodeId);
    return recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId,
      locale: "ca-ES",
      invoiceLocales: ["ca-ES", "es-ES"],
      total: "12.10",
      lines: [
        {
          lineNo: 1,
          name: "Menu",
          descriptions: { "es-ES": "Menu", "ca-ES": "Menu" },
          quantity: "2",
          unitPrice: "6.05",
          vatRate: "21.00",
          lineTotal: "10.00",
          lineGross: "12.10",
        },
      ],
      settlement: {
        kind: "immediate",
        tenders: [{ method: "card", amount: "12.10", tipAmount: "0.00", settledAt: new Date() }],
      },
      clock: steadyClock,
      ...overrides,
    });
  });
}

function replacementInput(
  correctsSaleId: SaleId,
  overrides: Partial<RecordReplacementInput> = {},
): RecordReplacementInput {
  return {
    operationDescription: "Sale on premises",
    origin: deviceOrigin(deviceId),
    nodeId,
    seriesId: rectSeriesId,
    correctsSaleId,
    authz: { sessionId: supervisorSessionId },
    clock: steadyClock,
    ...overrides,
  };
}

function replace(
  backend: FiscalBackend,
  correctsSaleId: SaleId,
  overrides: Partial<RecordReplacementInput> = {},
) {
  return withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, replacementInput(correctsSaleId, overrides)),
  );
}

/** A 12.10 full invoice naming the customer given, from a `full` series. */
async function sellFull(backend: FiscalBackend, counterparty: Counterparty) {
  const [fullSeries] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "F", purpose: "full" })
    .returning({ id: invoiceSeries.id });
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
  return sell(backend, {
    seriesId: brandSeriesId(fullSeries!.id),
    counterparty,
    recipientAddress: "2 Main Street, 28013 Madrid, Spain",
  });
}

/** The credit cancelling the 12.10 ticket when it is made a full invoice for Acme SL. */
async function creditOfReissue(backend: FiscalBackend): Promise<SaleId> {
  const { saleId: receiptSaleId } = await sell(backend);
  const [fullSeries] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "F", purpose: "full" })
    .returning({ id: invoiceSeries.id });
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
  const { creditSaleId } = await withTransaction(suite.db, (tx) =>
    recordReissue(tx, backend, {
      origin: deviceOrigin(deviceId),
      nodeId,
      receiptSaleId,
      receiptSeriesId: seriesId,
      fullSeriesId: brandSeriesId(fullSeries!.id),
      counterparty: { taxId: "12345678Z", legalName: "Acme SL", countryCode: "ES" },
      recipientAddress: "2 Main Street, 28013 Madrid, Spain",
      operatorId: supervisorId,
      clock: steadyClock,
      locale: "ca-ES",
      invoiceLocales: ["ca-ES", "es-ES"],
      operationDescription: "Sale on premises",
    }),
  );
  return creditSaleId;
}

async function seedFullCorrectiveSeries(): Promise<SeriesId> {
  const [row] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "RF", purpose: "full_corrective" })
    .returning({ id: invoiceSeries.id });
  return brandSeriesId(row!.id);
}

async function seriesNext(id: SeriesId): Promise<number | undefined> {
  const [series] = await suite.db
    .select({ n: nextInvoiceNumberOf(invoiceSeries.id) })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.id, id));
  return series?.n;
}

function rectSeriesNext(): Promise<number | undefined> {
  return seriesNext(rectSeriesId);
}

async function countCorrectives(originalId: SaleId): Promise<number> {
  const { rows } = await suite.db.execute<{ n: number }>(
    sql`select count(*) as n from sales where corrects_sale_id = ${originalId}`,
  );
  return rows[0]!.n;
}

describe("recordReplacement — the replacement sale", () => {
  it("stores the original's total, VAT split and lines, flagged as replacing it, under a corrective number", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId } = await replace(backend, originalId);

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
    expect(row).toMatchObject({
      total: 1210,
      vatBreakdown: [{ rate: "21.00", base: "10.00", tax: "2.10" }],
      correctsSaleId: originalId,
      replacesOriginal: true,
      seriesId: rectSeriesId,
      invoiceNumber: 1,
      locale: "ca-ES",
      invoiceLocales: ["ca-ES", "es-ES"],
      authorizedBy: supervisorId,
      issuedAt: "2026-03-02T12:05:00.000Z",
    });
    expect(await rectSeriesNext()).toBe(2);

    const [originalLine] = await suite.db
      .select()
      .from(saleLines)
      .where(eq(saleLines.saleId, originalId));
    const lines = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, saleId));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.id).not.toBe(originalLine!.id);
    expect(lines[0]).toEqual({
      ...originalLine,
      id: lines[0]!.id,
      saleId,
      correctsLineId: null,
    });
  });

  it("keeps each extra under its own copied dish", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend, {
      lines: [
        {
          lineNo: 1,
          name: "Burger",
          descriptions: { "es-ES": "Burger" },
          quantity: "1",
          unitPrice: "9.00",
          vatRate: "21.00",
          lineTotal: "9.00",
        },
        {
          lineNo: 2,
          parentLineNo: 1,
          name: "Cheese",
          descriptions: { "es-ES": "Cheese" },
          quantity: "1",
          unitPrice: "1.00",
          vatRate: "21.00",
          lineTotal: "1.00",
        },
      ],
    });

    const { saleId } = await replace(backend, originalId);

    const lines = await suite.db
      .select({ id: saleLines.id, lineNo: saleLines.lineNo, parentLineId: saleLines.parentLineId })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId))
      .orderBy(saleLines.lineNo);
    expect(lines.map((l) => l.lineNo)).toEqual([1, 2]);
    expect(lines[0]!.parentLineId).toBeNull();
    expect(lines[1]!.parentLineId).toBe(lines[0]!.id);
  });

  it("files the original's whole total after an earlier partial refund of it", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const refund = await withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, {
        operationDescription: "Sale on premises",
        origin: deviceOrigin(deviceId),
        nodeId,
        seriesId: rectSeriesId,
        correctsSaleId: originalId,
        total: "-6.05",
        lines: [
          {
            lineNo: 1,
            name: "Menu",
            descriptions: { "es-ES": "Menu" },
            quantity: "-1",
            unitPrice: "6.05",
            vatRate: "21.00",
            lineTotal: "-5.00",
          },
        ],
        authz: { sessionId: supervisorSessionId },
        clock: steadyClock,
      }),
    );

    const { saleId } = await replace(backend, originalId);

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
    expect(row).toMatchObject({
      total: 1210,
      vatBreakdown: [{ rate: "21.00", base: "10.00", tax: "2.10" }],
      correctsSaleId: originalId,
      replacesOriginal: true,
      invoiceNumber: 2,
    });
    expect(await rectSeriesNext()).toBe(3);
    const records = await backend.recordsFor(nodeId);
    expect(records.map((r) => [r.saleId, r.kind, r.total])).toEqual([
      [originalId, "sale", "12.10"],
      // The refund restates the receipt at 6.05; the replacement still files its first figures.
      [refund.saleId, "correction", "6.05"],
      [saleId, "correction", "12.10"],
    ]);
    expect(await backend.replacementsFor(nodeId)).toEqual([saleId]);
  });

  it("asks the backend for a correction by replacement, at the original's amounts", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId } = await replace(backend, originalId);

    const records = await backend.recordsFor(nodeId);
    expect(records.map((r) => [r.saleId, r.kind, r.total])).toEqual([
      [originalId, "sale", "12.10"],
      [saleId, "correction", "12.10"],
    ]);
    expect(await backend.replacementsFor(nodeId)).toEqual([saleId]);
  });

  it("hands the backend the operation date it was given", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const recordCorrectionSpy = vi.spyOn(backend, "recordCorrection");

    await replace(backend, originalId, { operationDate: "2026-02-27" });

    expect(recordCorrectionSpy).toHaveBeenCalledOnce();
    expect(recordCorrectionSpy.mock.calls[0]![2]).toEqual({
      correctsSaleId: originalId,
      reason: "other",
      replaces: true,
      operationDate: "2026-02-27",
    });
  });

  it("stores the operation date it was given on the replacement's own row, as its supply day", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId } = await replace(backend, originalId, { operationDate: "2026-02-27" });

    const { rows } = await suite.db.execute<{ id: string; supply_day: string | null }>(
      sql`select id, supply_day from sales order by invoice_number, series_id`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.id, r.supply_day]))).toEqual({
      [originalId]: null,
      [saleId]: "2026-02-27",
    });
  });

  it("stores no operation date when it was given none", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId } = await replace(backend, originalId);

    const { rows } = await suite.db.execute<{ supply_day: string | null }>(
      sql`select supply_day from sales where id = ${saleId}`,
    );
    expect(rows).toEqual([{ supply_day: null }]);
  });

  it("names no operation date to the backend when it was given none", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const recordCorrectionSpy = vi.spyOn(backend, "recordCorrection");

    await replace(backend, originalId);

    expect(recordCorrectionSpy.mock.calls[0]![2]).toEqual({
      correctsSaleId: originalId,
      reason: "other",
      replaces: true,
    });
  });

  it("files the original's stored VAT split, not one derived again from its lines", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend, {
      vatBreakdown: [{ rate: decimal("21.00"), base: decimal("10.01"), tax: decimal("2.09") }],
    });
    const stored = [{ rate: "21.00", base: "10.01", tax: "2.09" }];

    const { saleId } = await replace(backend, originalId);

    const [row] = await suite.db
      .select({ vatBreakdown: sales.vatBreakdown })
      .from(sales)
      .where(eq(sales.id, saleId));
    expect(row!.vatBreakdown).toEqual(stored);
    const filed = await withTransaction(suite.db, (tx) => backend.filedFiguresFor(tx, [saleId]));
    expect(filed.get(saleId)).toMatchObject({
      readable: true,
      newest: {
        vatBreakdown: [{ rate: decimal("21.00"), base: decimal("10.01"), tax: decimal("2.09") }],
      },
    });
  });
});

describe("recordReplacement — a credit", () => {
  it("replaces the credit at its own negative total, VAT split and lines, in the corrective series", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const creditId = await creditOfReissue(backend);

    const { saleId } = await replace(backend, creditId);

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
    expect(row).toMatchObject({
      total: -1210,
      vatBreakdown: [{ rate: "21.00", base: "-10.00", tax: "-2.10" }],
      correctsSaleId: creditId,
      replacesOriginal: true,
      creditsSaleId: null,
      counterpartyTaxId: null,
      seriesId: rectSeriesId,
      invoiceNumber: 1,
    });
    const creditLines = await suite.db
      .select()
      .from(saleLines)
      .where(eq(saleLines.saleId, creditId));
    const lines = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, saleId));
    expect(creditLines).toHaveLength(1);
    expect(creditLines[0]).toMatchObject({ quantity: -2000, lineTotal: -1000 });
    expect(lines).toEqual([{ ...creditLines[0], id: lines[0]!.id, saleId, correctsLineId: null }]);
    const records = await backend.recordsFor(nodeId);
    expect(records.filter((r) => r.saleId === saleId).map((r) => [r.kind, r.total])).toEqual([
      ["correction", "-12.10"],
    ]);
    expect(await backend.replacementsFor(nodeId)).toEqual([saleId]);
  });

  it("refuses replacing the credit's replacement with reason credit, using no number", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const creditId = await creditOfReissue(backend);
    const replacement = await replace(backend, creditId);

    await expect(replace(backend, replacement.saleId)).rejects.toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "credit" },
    });
    expect(await rectSeriesNext()).toBe(2);
    expect(await countCorrectives(replacement.saleId)).toBe(0);
    expect(await countCorrectives(creditId)).toBe(1);
  });
});

describe("recordReplacement — a full invoice", () => {
  it.each<[string, Counterparty]>([
    ["a Spanish tax number", { taxId: "12345678Z", legalName: "Ann Smith", countryCode: "ES" }],
    [
      "a foreign passport",
      {
        taxId: "Ab-09 /xy",
        legalName: "Jean Martin",
        countryCode: "FR",
        identifierType: "passport",
        identifierCountryCode: "FR",
      },
    ],
  ])("replaces a full invoice, naming the same customer, for %s", async (_, counterparty) => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend, counterparty);
    await suite.db.update(taxpayer).set({ taxpayerDomicile: "9 New Street, 28002 Madrid" });
    const recordCorrectionSpy = vi.spyOn(backend, "recordCorrection");
    const fullRect = await seedFullCorrectiveSeries();

    const { saleId } = await replace(backend, originalId, {
      operationDate: "2026-02-27",
      seriesId: fullRect,
    });

    const customer = {
      counterpartyTaxId: sales.counterpartyTaxId,
      counterpartyLegalName: sales.counterpartyLegalName,
      counterpartyCountryCode: sales.counterpartyCountryCode,
      counterpartyIdentifierType: sales.counterpartyIdentifierType,
      counterpartyIdentifierCountryCode: sales.counterpartyIdentifierCountryCode,
      counterpartyAddress: sales.counterpartyAddress,
    };
    const [original] = await suite.db.select(customer).from(sales).where(eq(sales.id, originalId));
    const [row] = await suite.db
      .select({
        ...customer,
        taxpayerDomicile: sales.taxpayerDomicile,
        supplyDay: sales.supplyDay,
      })
      .from(sales)
      .where(eq(sales.id, saleId));
    expect(original!.counterpartyTaxId).not.toBeNull();
    expect(row).toEqual({
      ...original,
      taxpayerDomicile: "9 New Street, 28002 Madrid",
      supplyDay: "2026-02-27",
    });
    expect(recordCorrectionSpy).toHaveBeenCalledOnce();
    expect(recordCorrectionSpy.mock.calls[0]![1].counterparty).toEqual(counterparty);
  });

  it("replaces a full invoice already corrected by differences at its whole amount, the correction still counting", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend, {
      taxId: "12345678Z",
      legalName: "Ann Smith",
      countryCode: "ES",
    });
    const fullRect = await seedFullCorrectiveSeries();
    const fullCorrection = (
      total: string,
      lineTotal: string,
      file: typeof recordCorrection = recordCorrection,
    ) =>
      withTransaction(suite.db, (tx) =>
        file(tx, backend, {
          operationDescription: "Sale on premises",
          origin: deviceOrigin(deviceId),
          nodeId,
          seriesId: fullRect,
          fullInvoice: true,
          correctsSaleId: originalId,
          total,
          lines: [
            {
              lineNo: 1,
              name: "Menu",
              descriptions: { "es-ES": "Menu" },
              quantity: "-1",
              unitPrice: "6.05",
              vatRate: "21.00",
              lineTotal,
            },
          ],
          authz: { sessionId: supervisorSessionId },
          clock: steadyClock,
        }),
      );
    const { saleId: r1 } = await fullCorrection(
      "-6.05",
      "-5.00",
      seedReceiptCorrectionByDifferences,
    );

    const { saleId } = await replace(backend, originalId, { seriesId: fullRect });

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
    expect(row).toMatchObject({
      total: 1210,
      vatBreakdown: [{ rate: "21.00", base: "10.00", tax: "2.10" }],
      correctsSaleId: originalId,
      replacesOriginal: true,
    });
    expect((await backend.recordsFor(nodeId)).map((r) => [r.saleId, r.kind, r.total])).toEqual([
      [originalId, "sale", "12.10"],
      [r1, "correction", "-6.05"],
      [saleId, "correction", "12.10"],
    ]);
    await expect(fullCorrection("-6.06", "-5.01")).rejects.toMatchObject({
      code: "sale.correction_exceeds_total",
      params: { remaining: "6.05", correction: "-6.06" },
    });
    const { saleId: last } = await fullCorrection("-6.05", "-5.00");
    const [lastRow] = await suite.db.select().from(sales).where(eq(sales.id, last));
    expect(lastRow).toMatchObject({ correctsSaleId: saleId, total: -605 });
  });
});

describe("recordReplacement — refusals use no number", () => {
  async function expectRefused(
    backend: FiscalBackend,
    originalId: SaleId,
    overrides: Partial<RecordReplacementInput>,
    refusal: { code: string; params?: Record<string, unknown> },
    correctivesBefore = 0,
  ) {
    await expect(replace(backend, originalId, overrides)).rejects.toMatchObject(refusal);
    expect(await rectSeriesNext()).toBe(correctivesBefore + 1);
    expect(await countCorrectives(originalId)).toBe(correctivesBefore);
  }

  it("refuses a sale that does not exist", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const missing = "00000000-0000-4000-8000-000000000000" as SaleId;
    await expect(replace(backend, missing)).rejects.toMatchObject({
      code: "sale.not_found",
      params: { saleId: missing },
    });
    expect(await rectSeriesNext()).toBe(1);
  });

  it("refuses a voided original", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    await withTransaction(suite.db, (tx) =>
      recordVoid(tx, backend, saleId, "Wrong table", { sessionId: managerSessionId }, nodeId),
    );
    await expectRefused(backend, saleId, {}, { code: "sale.voided", params: { saleId } });
  });

  it("refuses a series that is not a corrective one", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    await expectRefused(
      backend,
      saleId,
      { seriesId },
      {
        code: "sale.series_wrong_purpose",
        params: { seriesId, expected: "corrective", actual: "standard" },
      },
    );
  });

  it("refuses a full invoice replaced from the ticket corrective series", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sellFull(backend, {
      taxId: "12345678Z",
      legalName: "Ann Smith",
      countryCode: "ES",
    });
    await expectRefused(
      backend,
      saleId,
      { seriesId: rectSeriesId },
      {
        code: "sale.series_wrong_purpose",
        params: { seriesId: rectSeriesId, expected: "full_corrective", actual: "corrective" },
      },
    );
  });

  it("refuses a ticket replaced from the full-invoice corrective series", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    const fullRect = await seedFullCorrectiveSeries();
    await expectRefused(
      backend,
      saleId,
      { seriesId: fullRect },
      {
        code: "sale.series_wrong_purpose",
        params: { seriesId: fullRect, expected: "corrective", actual: "full_corrective" },
      },
    );
    expect(await seriesNext(fullRect)).toBe(1);
  });

  it("refuses another node's corrective series", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    const other = await seedTaxpayer(suite.db);
    const otherRect = await seedCorrectiveSeries(suite.db, other.nodeId, "R2");
    await expect(replace(backend, saleId, { seriesId: otherRect })).rejects.toMatchObject({
      code: "sale.series_wrong_node",
      params: { seriesId: otherRect, expected: other.nodeId, actual: nodeId },
    });
    expect(await countCorrectives(saleId)).toBe(0);
  });

  it("refuses a retired series", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    const retiredAt = new Date("2026-09-06T10:00:00.000Z");
    await suite.db
      .update(invoiceSeries)
      .set({ retiredAt })
      .where(eq(invoiceSeries.id, rectSeriesId));
    await expectRefused(
      backend,
      saleId,
      {},
      {
        code: "sale.series_retired",
        params: { seriesId: rectSeriesId, retiredAt: retiredAt.toISOString() },
      },
    );
  });

  it("refuses a session without sale.rectify", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    await expectRefused(
      backend,
      saleId,
      { authz: { sessionId: staffSessionId } },
      { code: "authorization.not_permitted" },
    );
  });

  it("refuses a full invoice when the business has no registered address", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sellFull(backend, {
      taxId: "12345678Z",
      legalName: "Ann Smith",
      countryCode: "ES",
    });
    await suite.db.update(taxpayer).set({ taxpayerDomicile: " " });
    const fullRect = await seedFullCorrectiveSeries();
    await expectRefused(
      backend,
      saleId,
      { seriesId: fullRect },
      { code: "fiscal.taxpayer_domicile_missing" },
    );
    expect(await seriesNext(fullRect)).toBe(1);
  });

  it.each(["counterpartyLegalName", "counterpartyCountryCode", "counterpartyAddress"] as const)(
    "refuses a full invoice whose stored customer lacks %s",
    async (column) => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: recorded } = await sellFull(backend, {
        taxId: "12345678Z",
        legalName: "Ann Smith",
        countryCode: "ES",
      });
      const [row] = await suite.db.select().from(sales).where(eq(sales.id, recorded));
      // `sales` is append-only, so the incomplete row is a copy of the recorded one.
      const [copy] = await suite.db
        .insert(sales)
        .values({
          ...row!,
          id: randomUUID(),
          invoiceNumber: row!.invoiceNumber + 1,
          [column]: null,
        })
        .returning({ id: sales.id });
      const saleId = copy!.id as SaleId;
      const recordCorrectionSpy = vi.spyOn(backend, "recordCorrection");
      const fullRect = await seedFullCorrectiveSeries();
      await expect(replace(backend, saleId, { seriesId: fullRect })).rejects.toThrow(
        "A sale names a customer's tax number without their name, country or address",
      );
      expect(await rectSeriesNext()).toBe(1);
      expect(await seriesNext(fullRect)).toBe(1);
      expect(await countCorrectives(saleId)).toBe(0);
      expect(recordCorrectionSpy).not.toHaveBeenCalled();
    },
  );

  it("refuses a second replacement of the same original", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    await replace(backend, saleId);

    await expectRefused(
      backend,
      saleId,
      {},
      { code: "sale.replacement_not_first", params: { saleId } },
      1,
    );
  });

  it("uses no number when the backend refuses to file the replacement", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    vi.spyOn(backend, "recordCorrection").mockRejectedValue(new Error("backend refused"));

    await expect(replace(backend, saleId)).rejects.toThrow("backend refused");
    expect(await rectSeriesNext()).toBe(1);
    expect(await countCorrectives(saleId)).toBe(0);
  });

  it("refuses a sale that is itself a corrective, such as a replacement", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    const replacement = await replace(backend, saleId);

    await expect(replace(backend, replacement.saleId)).rejects.toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "not_simplified" },
    });
    expect(await rectSeriesNext()).toBe(2);
    expect(await countCorrectives(replacement.saleId)).toBe(0);
    expect(await countCorrectives(saleId)).toBe(1);
  });
});

describe("recordReplacement — sign-in and warnings", () => {
  it("records the person signed in on the dashboard as its authorizer", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const session = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: supervisorId }),
    );

    const { saleId } = await replace(backend, originalId, {
      authz: { managementSessionId: session.token },
    });

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
    expect(row!.authorizedBy).toBe(supervisorId);
  });

  it("completes when chain verification fails or the clock is degraded, recording both on it", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    backend.breakIntegrity(nodeId, { code: "predecessor-hash-mismatch", params: { sequence: 1 } });
    const degraded: TrustedClock = {
      ...steadyClock,
      now: () => ({
        ...steadyClock.now(),
        confident: false,
        confidence: "degraded",
        anchorAgeSeconds: 999,
        warning: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
      }),
    };

    const { saleId } = await replace(backend, originalId, { clock: degraded });

    const rows = await suite.db.select().from(incidents).where(eq(incidents.saleId, saleId));
    expect(rows.map((r) => [r.code, r.severity])).toEqual([
      ["chain.verification_failed", "error"],
      ["clock.degraded", "warning"],
    ]);
  });
});
