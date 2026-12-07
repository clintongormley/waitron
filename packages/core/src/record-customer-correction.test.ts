import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { AppError, decimal, deviceOrigin, saleId as brandSaleId } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type {
  CorrectionRequest,
  Counterparty,
  SaleForFiscalRecord,
  TrustedClock,
  TrustedReading,
} from "@waitron/fiscal";
import {
  CORE_MIGRATIONS,
  captureError,
  incidents,
  invoiceSeries,
  nextInvoiceNumberOf,
  saleLines,
  sales,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin, startManagementSession } from "@waitron/identity";
import { recordCorrection } from "./record-correction.js";
import { seedReceiptCorrectionByDifferences } from "../test/seeded-corrections.js";
import {
  recordCustomerCorrection,
  requireCustomerCorrectable,
  type RecordCustomerCorrectionInput,
} from "./record-customer-correction.js";
import { recordReissue } from "./record-reissue.js";
import { recordReplacement } from "./record-replacement.js";
import { recordSale, type RecordSaleInput } from "./record-sale.js";
import { recordVoid } from "./record-void.js";
import { seedCorrectiveSeries, seedSeries, seedTaxpayer } from "../test/fixtures.js";

/** Keeps what each correction tells the backend beside the corrective itself. */
class KeepsRequestsBackend extends FakeFiscalBackend {
  readonly requests: { sale: SaleForFiscalRecord; correction: CorrectionRequest }[] = [];

  override recordCorrection(
    tx: Transaction,
    sale: SaleForFiscalRecord,
    correction: CorrectionRequest,
  ) {
    this.requests.push({ sale, correction });
    return super.recordCorrection(tx, sale, correction);
  }
}

const ANA: Counterparty = { taxId: "12345678Z", legalName: "Ana Garcia", countryCode: "ES" };
const ANA_ADDRESS = "2 Main Street, 28013 Madrid, Spain";
const DOMICILE = "8 Tax Street, 28001 Madrid";
const SOLD = new Date("2026-03-01T13:05:00+01:00");

let deviceId: DeviceId;
let nodeId: NodeId;
let receiptSeriesId: SeriesId;
let fullSeriesId: SeriesId;
let fullRectSeriesId: SeriesId;
let rectSeriesId: SeriesId;
let supervisorId: string;
let supervisorSessionId: string;
let managerSessionId: string;
let staffSessionId: string;
let backend: KeepsRequestsBackend;

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

function clockAt(instant: Date, extra: Partial<TrustedReading> = {}): TrustedClock {
  return {
    now: () => ({
      instant,
      offsetMinutes: 60,
      confident: true,
      confidence: "anchored",
      anchorAgeSeconds: 0,
      ...extra,
    }),
    anchor: () => {
      throw new Error("not used");
    },
    currentAnchor: () => null,
  };
}

async function seedPerson(role: "staff" | "supervisor" | "manager"): Promise<string> {
  const [row] = await seedPersons(suite.db, {
    displayName: `P ${role}`,
    pinHash: hashPin("1234"),
    role,
  });
  return row!.id;
}

async function openSession(personId: string): Promise<string> {
  const device = (await seedDevice(suite.db, {})).deviceId;
  const session = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId: device, personId, pin: "1234" }),
  );
  return session.id;
}

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId: receiptSeriesId } = await seedTaxpayer(suite.db));
  fullSeriesId = await seedSeries(suite.db, nodeId, "F", "full");
  fullRectSeriesId = await seedSeries(suite.db, nodeId, "FR", "full_corrective");
  rectSeriesId = await seedCorrectiveSeries(suite.db, nodeId);
  await suite.db.update(taxpayer).set({ taxpayerDomicile: DOMICILE });
  supervisorId = await seedPerson("supervisor");
  supervisorSessionId = await openSession(supervisorId);
  managerSessionId = await openSession(await seedPerson("manager"));
  staffSessionId = await openSession(await seedPerson("staff"));
  backend = new KeepsRequestsBackend(suite.db);
  await withTransaction(suite.db, (tx) => backend.registerNode(tx, nodeId));
});

/** An F1 of 36.30: 20.00 + 4.20 at 21% and 11.00 + 1.10 at 10%. */
async function sellFull(overrides: Partial<RecordSaleInput> = {}): Promise<SaleId> {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: fullSeriesId,
      locale: "es-ES",
      invoiceLocales: ["es-ES", "ca-ES"],
      counterparty: ANA,
      recipientAddress: ANA_ADDRESS,
      total: "36.30",
      lines: [
        {
          lineNo: 1,
          name: "Dinner",
          descriptions: { "es-ES": "Cena" },
          quantity: "1",
          unitPrice: "20.00",
          vatRate: "21.00",
          lineTotal: "20.00",
        },
        {
          lineNo: 2,
          name: "Water",
          descriptions: { "es-ES": "Agua" },
          quantity: "1",
          unitPrice: "11.00",
          vatRate: "10.00",
          lineTotal: "11.00",
        },
      ],
      settlement: { kind: "deferred" },
      clock: clockAt(SOLD),
      ...overrides,
    }),
  );
  return saleId;
}

function fixInput(
  correctsSaleId: SaleId,
  overrides: Partial<RecordCustomerCorrectionInput> = {},
): RecordCustomerCorrectionInput {
  return {
    origin: deviceOrigin(deviceId),
    operationDescription: "Sale on premises",
    nodeId,
    seriesId: fullRectSeriesId,
    correctsSaleId,
    counterparty: { ...ANA, legalName: "Ana Garcia Lopez" },
    recipientAddress: "4 Main Street, 28013 Madrid, Spain",
    authz: { sessionId: supervisorSessionId },
    clock: clockAt(SOLD),
    ...overrides,
  };
}

function fix(correctsSaleId: SaleId, overrides: Partial<RecordCustomerCorrectionInput> = {}) {
  return withTransaction(suite.db, (tx) =>
    recordCustomerCorrection(tx, backend, fixInput(correctsSaleId, overrides)),
  );
}

/** 3.00 off the F1's 21% rate, filed as an R1 "S". */
function restateThreeOff(invoiceId: SaleId) {
  return withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      origin: deviceOrigin(deviceId),
      operationDescription: "Sale on premises",
      nodeId,
      seriesId: fullRectSeriesId,
      correctsSaleId: invoiceId,
      fullInvoice: true,
      total: "-3.00",
      lines: [
        {
          lineNo: 1,
          name: "Discount",
          descriptions: { "es-ES": "Descuento" },
          quantity: "-1",
          unitPrice: "2.48",
          vatRate: "21.00",
          lineTotal: "-2.48",
        },
      ],
      authz: { sessionId: supervisorSessionId },
      clock: clockAt(SOLD),
    }),
  );
}

/** Replaces the F1 with an R4 "S" by replacement, as Veri*Factu's 1112 remedy does. */
function replace(invoiceId: SaleId) {
  return withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      origin: deviceOrigin(deviceId),
      operationDescription: "Sale on premises",
      nodeId,
      seriesId: fullRectSeriesId,
      correctsSaleId: invoiceId,
      authz: { sessionId: supervisorSessionId },
      clock: clockAt(SOLD),
    }),
  );
}

/** A correction of 1.21 off the F1's 21% rate, filed by `file`. */
function takeOff(
  invoiceId: SaleId,
  file: typeof recordCorrection = recordCorrection,
): ReturnType<typeof recordCorrection> {
  return withTransaction(suite.db, (tx) =>
    file(tx, backend, {
      origin: deviceOrigin(deviceId),
      operationDescription: "Sale on premises",
      nodeId,
      seriesId: fullRectSeriesId,
      correctsSaleId: invoiceId,
      fullInvoice: true,
      total: "-1.21",
      lines: [
        {
          lineNo: 1,
          name: "Discount",
          descriptions: { "es-ES": "Descuento" },
          quantity: "-1",
          unitPrice: "1.00",
          vatRate: "21.00",
          lineTotal: "-1.00",
        },
      ],
      authz: { sessionId: supervisorSessionId },
      clock: clockAt(SOLD),
    }),
  );
}

/** `takeOff`, seeded by differences, which recordCorrection would file as a restatement. */
function takeOffByDifferences(invoiceId: SaleId) {
  return takeOff(invoiceId, seedReceiptCorrectionByDifferences);
}

async function stored(saleId: SaleId) {
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
  return row!;
}

async function seriesNext(id: SeriesId): Promise<number | undefined> {
  const [series] = await suite.db
    .select({ n: nextInvoiceNumberOf(invoiceSeries.id) })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.id, id));
  return series?.n;
}

async function salesCount(): Promise<number> {
  const result = await suite.db.execute<{ n: number }>(sql`select count(*) as n from sales`);
  return result.rows[0]!.n;
}

const THIRTY_SIX_THIRTY = {
  total: decimal("36.30"),
  vatBreakdown: [
    { rate: decimal("21.00"), base: decimal("20.00"), tax: decimal("4.20") },
    { rate: decimal("10.00"), base: decimal("11.00"), tax: decimal("1.10") },
  ],
};

describe("recordCustomerCorrection", () => {
  it("restates an F1 of 36.30 for its customer: one full corrective at zero, filing 36.30 for 36.30", async () => {
    const invoiceId = await sellFull();

    const { saleId, fiscal } = await fix(invoiceId);

    const row = await stored(saleId);
    expect(row).toMatchObject({
      seriesId: fullRectSeriesId,
      invoiceNumber: 1,
      total: 0,
      vatBreakdown: [],
      locale: "es-ES",
      invoiceLocales: ["es-ES", "ca-ES"],
      fiscalBackend: backend.id,
      fiscalState: "recorded",
      correctsSaleId: invoiceId,
      replacesOriginal: false,
      correctionReason: "other",
      restatesSaleId: invoiceId,
      restatedTotal: 3630,
      restatedVatBreakdown: (await stored(invoiceId)).vatBreakdown,
      supplyDay: null,
      counterpartyTaxId: "12345678Z",
      counterpartyLegalName: "Ana Garcia Lopez",
      counterpartyCountryCode: "ES",
      counterpartyIdentifierType: null,
      counterpartyIdentifierCountryCode: null,
      counterpartyAddress: "4 Main Street, 28013 Madrid, Spain",
      taxpayerDomicile: DOMICILE,
      authorizedBy: supervisorId,
      creditsSaleId: null,
    });
    expect(row.restatedVatBreakdown).toEqual([
      { rate: "21.00", base: "20.00", tax: "4.20" },
      { rate: "10.00", base: "11.00", tax: "1.10" },
    ]);
    expect(await suite.db.select().from(saleLines).where(eq(saleLines.saleId, saleId))).toEqual([]);
    expect(backend.requests).toHaveLength(1);
    const [{ sale, correction }] = backend.requests as [(typeof backend.requests)[number]];
    expect(sale).toMatchObject({
      saleId,
      seriesId: fullRectSeriesId,
      seriesCode: "FR",
      invoiceNumber: 1,
      issuedAt: SOLD,
      offsetMinutes: 60,
      descriptionOfOperation: "Sale on premises",
      total: decimal("0.00"),
      vatBreakdown: [],
      counterparty: { taxId: "12345678Z", legalName: "Ana Garcia Lopez", countryCode: "ES" },
    });
    expect(correction).toEqual({
      correctsSaleId: invoiceId,
      reason: "other",
      rectifiesSaleId: invoiceId,
      restatement: { replaced: THIRTY_SIX_THIRTY, restated: THIRTY_SIX_THIRTY },
      customerChange: true,
    });
    expect(fiscal.recordId).toBeDefined();
  });

  it("changing only the address files a restatement storing the new address", async () => {
    const invoiceId = await sellFull();

    const { saleId } = await fix(invoiceId, {
      counterparty: ANA,
      recipientAddress: "6 Other Street, 28014 Madrid, Spain",
    });

    expect(await stored(saleId)).toMatchObject({
      restatesSaleId: invoiceId,
      replacesOriginal: false,
      correctionReason: "other",
      counterpartyTaxId: ANA.taxId,
      counterpartyLegalName: ANA.legalName,
      counterpartyAddress: "6 Other Street, 28014 Madrid, Spain",
    });
    expect(backend.requests[0]!.sale.counterparty).toEqual(ANA);
    expect(backend.requests[0]!.correction).toMatchObject({
      reason: "other",
      rectifiesSaleId: invoiceId,
      restatement: { replaced: THIRTY_SIX_THIRTY, restated: THIRTY_SIX_THIRTY },
      customerChange: true,
    });
  });

  it("files the same restatement when handed the caller's requireCustomerCorrectable answer", async () => {
    const invoiceId = await sellFull();
    const correctable = await withTransaction(suite.db, (tx) =>
      requireCustomerCorrectable(tx, invoiceId, ANA),
    );

    const { saleId } = await fix(invoiceId, { counterparty: ANA, correctable });

    expect(await stored(saleId)).toMatchObject({
      restatesSaleId: invoiceId,
      restatedTotal: 3630,
      counterpartyAddress: "4 Main Street, 28013 Madrid, Spain",
    });
    expect(backend.requests[0]!.correction).toMatchObject({
      rectifiesSaleId: invoiceId,
      restatement: { replaced: THIRTY_SIX_THIRTY, restated: THIRTY_SIX_THIRTY },
    });
  });

  it.each([
    ["the replaced F1", "invoice"],
    ["the replacement", "replacement"],
  ] as const)(
    "on a replaced F1, given %s, corrects and restates the replacement",
    async (_name, given) => {
      const invoiceId = await sellFull();
      const { saleId: replacementId } = await replace(invoiceId);
      backend.requests.length = 0;

      const { saleId } = await fix(given === "invoice" ? invoiceId : replacementId);

      expect(await stored(saleId)).toMatchObject({
        invoiceNumber: 2,
        correctsSaleId: replacementId,
        restatesSaleId: replacementId,
        restatedTotal: 3630,
        counterpartyLegalName: "Ana Garcia Lopez",
      });
      expect(backend.requests[0]!.correction).toEqual({
        correctsSaleId: replacementId,
        reason: "other",
        rectifiesSaleId: replacementId,
        restatement: { replaced: THIRTY_SIX_THIRTY, restated: THIRTY_SIX_THIRTY },
        customerChange: true,
      });
    },
  );

  it.each([
    ["while the fix waits", false],
    ["after the fix's own record was refused", true],
  ] as const)(
    "a replacement carries the customer as an earlier fix corrected them, %s",
    async (_name, refuseFix) => {
      const invoiceId = await sellFull();
      const { fiscal } = await fix(invoiceId);
      if (refuseFix) await backend.refuse(fiscal.recordId);
      backend.requests.length = 0;

      const { saleId: replacementId } = await replace(invoiceId);

      expect(await stored(replacementId)).toMatchObject({
        counterpartyTaxId: ANA.taxId,
        counterpartyLegalName: "Ana Garcia Lopez",
        counterpartyCountryCode: "ES",
        counterpartyAddress: "4 Main Street, 28013 Madrid, Spain",
      });
      expect(backend.requests[0]!.sale.counterparty).toEqual({
        ...ANA,
        legalName: "Ana Garcia Lopez",
      });
      expect(backend.requests[0]!.correction).toMatchObject({
        correctsSaleId: invoiceId,
        replaces: true,
        customerChange: true,
      });

      backend.requests.length = 0;
      const { saleId: laterId } = await takeOff(invoiceId);

      expect(await stored(laterId)).toMatchObject({
        correctsSaleId: replacementId,
        counterpartyLegalName: "Ana Garcia Lopez",
        counterpartyAddress: "4 Main Street, 28013 Madrid, Spain",
      });
      expect(backend.requests[0]!.sale.counterparty).toEqual({
        ...ANA,
        legalName: "Ana Garcia Lopez",
      });
    },
  );

  it("a replacement of an F1 no fix touched tells the backend of no customer change", async () => {
    const invoiceId = await sellFull();
    backend.requests.length = 0;

    const { saleId: replacementId } = await replace(invoiceId);

    expect(await stored(replacementId)).toMatchObject({
      counterpartyLegalName: "Ana Garcia",
      counterpartyAddress: ANA_ADDRESS,
    });
    expect(backend.requests[0]!.correction).not.toHaveProperty("customerChange");
  });

  it("a replacement of an F1 restated with the same customer tells the backend of no customer change", async () => {
    const invoiceId = await sellFull();
    await restateThreeOff(invoiceId);
    backend.requests.length = 0;

    const { saleId: replacementId } = await replace(invoiceId);

    expect(await stored(replacementId)).toMatchObject({
      counterpartyLegalName: "Ana Garcia",
      counterpartyAddress: ANA_ADDRESS,
    });
    expect(backend.requests[0]!.correction).not.toHaveProperty("customerChange");
  });

  it("a second fix of a replaced F1 names the first", async () => {
    const invoiceId = await sellFull();
    const { saleId: replacementId } = await replace(invoiceId);
    const { saleId: firstId } = await fix(invoiceId);

    const { saleId } = await fix(invoiceId, { counterparty: { ...ANA, legalName: "Ana" } });

    expect(await stored(saleId)).toMatchObject({
      correctsSaleId: replacementId,
      restatesSaleId: firstId,
    });
  });

  it("stores and files the customer as the country pack writes it", async () => {
    const invoiceId = await sellFull();

    const { saleId } = await fix(invoiceId, {
      counterparty: { ...ANA, taxId: " 12345678z " },
    });

    expect((await stored(saleId)).counterpartyTaxId).toBe("12345678Z");
    expect(backend.requests[0]!.sale.counterparty?.taxId).toBe("12345678Z");
  });

  it('after plan 1\'s R1 "S", names that S and carries its restated figures', async () => {
    const invoiceId = await sellFull();
    const { saleId: restatementId } = await restateThreeOff(invoiceId);
    backend.requests.length = 0;

    const { saleId } = await fix(invoiceId);

    const thirtyThreeThirty = {
      total: decimal("33.30"),
      vatBreakdown: [
        { rate: decimal("21.00"), base: decimal("17.52"), tax: decimal("3.68") },
        { rate: decimal("10.00"), base: decimal("11.00"), tax: decimal("1.10") },
      ],
    };
    expect(await stored(saleId)).toMatchObject({
      correctsSaleId: invoiceId,
      restatesSaleId: restatementId,
      restatedTotal: 3330,
      restatedVatBreakdown: (await stored(restatementId)).restatedVatBreakdown,
    });
    expect(backend.requests[0]!.correction).toEqual({
      correctsSaleId: invoiceId,
      reason: "other",
      rectifiesSaleId: restatementId,
      restatement: { replaced: thirtyThreeThirty, restated: thirtyThreeThirty },
      customerChange: true,
    });
  });

  it("a second fix names the first, and compares with the customer the first named", async () => {
    const invoiceId = await sellFull();
    const { saleId: firstId } = await fix(invoiceId, {
      counterparty: { ...ANA, taxId: "12345678-z" },
    });

    const { saleId } = await fix(invoiceId, { counterparty: { ...ANA, legalName: "Ana" } });

    expect(await stored(saleId)).toMatchObject({
      restatesSaleId: firstId,
      invoiceNumber: 2,
      counterpartyLegalName: "Ana",
    });
    expect(backend.requests[1]!.correction.rectifiesSaleId).toBe(firstId);
  });

  it("files the invoice's day of operation when the fix is made on a later day", async () => {
    const invoiceId = await sellFull();

    const { saleId } = await fix(invoiceId, {
      clock: clockAt(new Date("2026-04-02T10:00:00+02:00")),
    });

    expect((await stored(saleId)).supplyDay).toBe("2026-03-01");
    expect(backend.requests[0]!.correction).toMatchObject({ operationDate: "2026-03-01" });
  });

  it("accepts a management session holding sale.rectify", async () => {
    const invoiceId = await sellFull();
    const token = await withTransaction(
      suite.db,
      async (tx) =>
        (await startManagementSession(tx, { method: "password", personId: supervisorId })).token,
    );

    const { saleId } = await fix(invoiceId, { authz: { managementSessionId: token } });

    expect((await stored(saleId)).authorizedBy).toBe(supervisorId);
  });

  it("records a failed integrity check and a clock warning, and still files", async () => {
    const invoiceId = await sellFull();
    backend.breakIntegrity(nodeId, { code: "predecessor-hash-mismatch", params: { sequence: 1 } });

    const { saleId } = await fix(invoiceId, {
      clock: clockAt(SOLD, {
        confident: false,
        confidence: "degraded",
        anchorAgeSeconds: 999,
        warning: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
      }),
    });

    const recorded = await suite.db
      .select({ code: incidents.code, severity: incidents.severity })
      .from(incidents)
      .where(eq(incidents.saleId, saleId));
    expect(recorded).toEqual([
      { code: "chain.verification_failed", severity: "error" },
      { code: "clock.degraded", severity: "warning" },
    ]);
  });
});

describe("recordCustomerCorrection — each refusal takes no number", () => {
  async function expectRefused(
    correctsSaleId: SaleId,
    refusal: { code: string; params?: Record<string, unknown> },
    overrides: Partial<RecordCustomerCorrectionInput> = {},
    nextNumber = 1,
  ) {
    const before = await salesCount();
    const filed = (await backend.recordsFor(nodeId)).length;
    const error = await withTransaction(suite.db, (tx) =>
      captureError(() =>
        recordCustomerCorrection(tx, backend, fixInput(correctsSaleId, overrides)),
      ),
    );
    expect(error).toMatchObject(refusal);
    expect(await salesCount()).toBe(before);
    expect(await seriesNext(fullRectSeriesId)).toBe(nextNumber);
    expect((await backend.recordsFor(nodeId)).length).toBe(filed);
  }

  it("refuses a sale that does not exist", async () => {
    const missing = brandSaleId("00000000-0000-4000-8000-000000000000");
    await expectRefused(missing, { code: "sale.not_found", params: { saleId: missing } });
  });

  it("refuses a credit as its siblings do", async () => {
    const receiptId = await sellFull({
      seriesId: receiptSeriesId,
      counterparty: null,
      recipientAddress: null,
      lines: [
        {
          lineNo: 1,
          name: "Dinner",
          descriptions: { "es-ES": "Cena" },
          quantity: "1",
          unitPrice: "24.20",
          vatRate: "21.00",
          lineTotal: "20.00",
          lineGross: "24.20",
        },
        {
          lineNo: 2,
          name: "Water",
          descriptions: { "es-ES": "Agua" },
          quantity: "1",
          unitPrice: "12.10",
          vatRate: "10.00",
          lineTotal: "11.00",
          lineGross: "12.10",
        },
      ],
      settlement: {
        kind: "immediate",
        tenders: [{ method: "card", amount: "36.30", tipAmount: "0.00", settledAt: SOLD }],
      },
    });
    const { creditSaleId } = await withTransaction(suite.db, (tx) =>
      recordReissue(tx, backend, {
        origin: deviceOrigin(deviceId),
        nodeId,
        receiptSaleId: receiptId,
        receiptSeriesId,
        fullSeriesId,
        counterparty: ANA,
        recipientAddress: ANA_ADDRESS,
        operatorId: supervisorId,
        clock: clockAt(SOLD),
        locale: "es-ES",
        invoiceLocales: ["es-ES", "ca-ES"],
        operationDescription: "Sale on premises",
      }),
    );
    await expectRefused(creditSaleId, {
      code: "sale.correction_not_admitted",
      params: { reason: "credit" },
    });
  });

  it("refuses an invoice naming nobody", async () => {
    const receiptId = await sellFull({
      seriesId: receiptSeriesId,
      counterparty: null,
      recipientAddress: null,
    });
    await expectRefused(receiptId, {
      code: "sale.correction_unsupported",
      params: { saleId: receiptId },
    });
  });

  it("refuses a corrective: the invoice's own restatement", async () => {
    const invoiceId = await sellFull();
    const { saleId: restatementId } = await restateThreeOff(invoiceId);
    // The restatement took number 1 of the full corrective series.
    await expectRefused(
      restatementId,
      { code: "sale.correction_not_admitted", params: { reason: "not_simplified" } },
      {},
      2,
    );
  });

  it("refuses an invoice the regime does not admit, as it answers for an F3", async () => {
    const invoiceId = await sellFull();
    backend.setCorrectionAdmission({ eligible: false, reason: "not_simplified" });
    await expectRefused(invoiceId, {
      code: "sale.correction_not_admitted",
      params: { reason: "not_simplified" },
    });
  });

  it("refuses a voided invoice", async () => {
    const invoiceId = await sellFull();
    await withTransaction(suite.db, (tx) =>
      recordVoid(tx, backend, invoiceId, "Wrong table", { sessionId: managerSessionId }, nodeId),
    );
    await expectRefused(invoiceId, { code: "sale.voided", params: { saleId: invoiceId } });
  });

  it("refuses an invoice at zero", async () => {
    const invoiceId = await sellFull({
      total: "0.00",
      lines: [
        {
          lineNo: 1,
          name: "Tasting",
          descriptions: { "es-ES": "Tasting menu" },
          quantity: "1",
          unitPrice: "0.00",
          vatRate: "21.00",
          lineTotal: "0.00",
        },
      ],
    });
    await expectRefused(invoiceId, {
      code: "sale.correction_unsupported",
      params: { saleId: invoiceId },
    });
  });

  it.each([
    ["another tax number", { ...ANA, taxId: "87654321X" }],
    [
      "a passport of the same number",
      { ...ANA, identifierType: "passport", identifierCountryCode: "FR" } as Counterparty,
    ],
  ])("refuses %s as another customer", async (_name, counterparty) => {
    const invoiceId = await sellFull();
    await expectRefused(
      invoiceId,
      { code: "sale.customer_different", params: { saleId: invoiceId } },
      { counterparty },
    );
  });

  it("refuses when the invoice's corrections do not add up to its latest version's figures", async () => {
    const invoiceId = await sellFull();
    const invoice = await stored(invoiceId);
    // Restated as 32.30, though 36.30 less 3.00 is 33.30.
    await suite.db.insert(sales).values({
      ...invoice,
      id: brandSaleId("00000000-0000-4000-8000-000000000001"),
      seriesId: fullRectSeriesId,
      invoiceNumber: 1,
      total: -300,
      vatBreakdown: [{ rate: "21.00", base: "-2.48", tax: "-0.52" }],
      correctsSaleId: invoiceId,
      correctionReason: "article_80",
      restatesSaleId: invoiceId,
      restatedTotal: 3230,
      restatedVatBreakdown: [
        { rate: "21.00", base: "16.69", tax: "3.51" },
        { rate: "10.00", base: "11.00", tax: "1.10" },
      ],
    });
    await expectRefused(
      invoiceId,
      { code: "sale.correction_history_unusable" },
      {},
      await seriesNext(fullRectSeriesId),
    );
  });

  it("refuses an invoice already holding a correction by differences", async () => {
    const invoiceId = await sellFull();
    await takeOffByDifferences(invoiceId);
    // The correction by differences took number 1 of the full corrective series.
    await expectRefused(
      invoiceId,
      { code: "sale.customer_fix_after_difference", params: { saleId: invoiceId } },
      {},
      2,
    );
  });

  it("refuses a replacement whose replaced F1 holds a correction by differences", async () => {
    const invoiceId = await sellFull();
    await takeOffByDifferences(invoiceId);
    const { saleId: replacementId } = await replace(invoiceId);
    // The correction and the replacement took numbers 1 and 2.
    await expectRefused(
      invoiceId,
      { code: "sale.customer_fix_after_difference", params: { saleId: replacementId } },
      {},
      3,
    );
  });

  it.each([
    ["as recorded", ANA],
    ["with the tax number spelled otherwise than it is stored", { ...ANA, taxId: " 12345678z " }],
  ])("refuses the details the invoice already names, %s", async (_name, counterparty) => {
    const invoiceId = await sellFull();
    await expectRefused(
      invoiceId,
      { code: "sale.customer_unchanged", params: { saleId: invoiceId } },
      { counterparty, recipientAddress: ANA_ADDRESS },
    );
  });

  it("refuses a second fix naming the details the first left", async () => {
    const invoiceId = await sellFull();
    await fix(invoiceId);
    // The first fix took number 1 of the full corrective series.
    await expectRefused(
      invoiceId,
      { code: "sale.customer_unchanged", params: { saleId: invoiceId } },
      {},
      2,
    );
  });

  it("refuses a customer with no name", async () => {
    const invoiceId = await sellFull();
    await expectRefused(
      invoiceId,
      { code: "counterparty.invalid", params: { field: "legalName" } },
      { counterparty: { ...ANA, legalName: "  " } },
    );
  });

  it("refuses a customer with no address", async () => {
    const invoiceId = await sellFull();
    await expectRefused(
      invoiceId,
      { code: "counterparty.invalid", params: { field: "address" } },
      { recipientAddress: " " },
    );
  });

  it("refuses when the business has no registered address", async () => {
    const invoiceId = await sellFull();
    await suite.db.update(taxpayer).set({ taxpayerDomicile: null });
    await expectRefused(invoiceId, { code: "fiscal.taxpayer_domicile_missing" });
  });

  it("refuses a series that is not the full-invoice corrective one", async () => {
    const invoiceId = await sellFull();
    await expectRefused(
      invoiceId,
      { code: "sale.series_wrong_purpose", params: { expected: "full_corrective" } },
      { seriesId: rectSeriesId },
    );
  });

  it("refuses a session without sale.rectify", async () => {
    const invoiceId = await sellFull();
    await expectRefused(
      invoiceId,
      { code: "authorization.not_permitted" },
      { authz: { sessionId: staffSessionId } },
    );
  });

  it("refuses a session without sale.rectify before saying whether the customer is another", async () => {
    const invoiceId = await sellFull();
    await expectRefused(
      invoiceId,
      { code: "authorization.not_permitted" },
      { authz: { sessionId: staffSessionId }, counterparty: { ...ANA, taxId: "87654321X" } },
    );
  });

  it("refuses a session without sale.rectify before saying the invoice names nobody", async () => {
    const receiptId = await sellFull({
      seriesId: receiptSeriesId,
      counterparty: null,
      recipientAddress: null,
    });
    await expectRefused(
      receiptId,
      { code: "authorization.not_permitted" },
      { authz: { sessionId: staffSessionId } },
    );
  });

  it("refuses a session without sale.rectify before core says the invoice is a corrective, when the regime admits it", async () => {
    const invoiceId = await sellFull();
    const { saleId: restatementId } = await restateThreeOff(invoiceId);
    await expectRefused(
      restatementId,
      { code: "authorization.not_permitted" },
      { authz: { sessionId: staffSessionId } },
      2,
    );
  });

  it("refuses another customer when handed an answer read without one", async () => {
    const invoiceId = await sellFull();
    const correctable = await withTransaction(suite.db, (tx) =>
      requireCustomerCorrectable(tx, invoiceId),
    );
    await expectRefused(
      invoiceId,
      { code: "sale.customer_different", params: { saleId: invoiceId } },
      { counterparty: { ...ANA, taxId: "87654321X" }, correctable },
    );
  });

  it("reads an invoice's history again when handed another invoice's answer", async () => {
    const otherId = await sellFull();
    const correctable = await withTransaction(suite.db, (tx) =>
      requireCustomerCorrectable(tx, otherId),
    );
    const invoiceId = await sellFull({
      total: "0.00",
      lines: [
        {
          lineNo: 1,
          name: "Tasting",
          descriptions: { "es-ES": "Tasting menu" },
          quantity: "1",
          unitPrice: "0.00",
          vatRate: "21.00",
          lineTotal: "0.00",
        },
      ],
    });
    await expectRefused(
      invoiceId,
      { code: "sale.correction_unsupported", params: { saleId: invoiceId } },
      { correctable },
    );
  });

  it("reports a wrong series as such to a session without sale.rectify", async () => {
    const invoiceId = await sellFull();
    await expectRefused(
      invoiceId,
      { code: "sale.series_wrong_purpose", params: { expected: "full_corrective" } },
      { authz: { sessionId: staffSessionId }, seriesId: rectSeriesId },
    );
  });
});

describe("requireCustomerCorrectable: what Change customer's read asks, as the write refuses it", () => {
  const check = (targetId: SaleId, counterparty?: Counterparty) =>
    withTransaction(suite.db, (tx) =>
      captureError(() => requireCustomerCorrectable(tx, targetId, counterparty)),
    );

  it("admits a paid F1 standing above zero, naming its latest version", async () => {
    const invoiceId = await sellFull();
    expect(
      await withTransaction(suite.db, (tx) => requireCustomerCorrectable(tx, invoiceId)),
    ).toMatchObject({ latestId: invoiceId, figures: { total: decimal("36.30") } });
  });

  it("refuses an F1 holding a correction by differences, as the write does", async () => {
    const invoiceId = await sellFull();
    await takeOffByDifferences(invoiceId);
    expect(await check(invoiceId)).toMatchObject({
      code: "sale.customer_fix_after_difference",
      params: { saleId: invoiceId },
    });
  });

  it("refuses an F1 at zero", async () => {
    const invoiceId = await sellFull({
      total: "0.00",
      lines: [
        {
          lineNo: 1,
          name: "Tasting",
          descriptions: { "es-ES": "Tasting menu" },
          quantity: "1",
          unitPrice: "0.00",
          vatRate: "21.00",
          lineTotal: "0.00",
        },
      ],
    });
    expect(await check(invoiceId)).toMatchObject({ code: "sale.correction_unsupported" });
  });

  it("with a customer, refuses another before a correction by differences, in the write's order", async () => {
    const invoiceId = await sellFull();
    await takeOffByDifferences(invoiceId);
    expect(await check(invoiceId, { ...ANA, taxId: "87654321X" })).toMatchObject({
      code: "sale.customer_different",
    });
  });
});
