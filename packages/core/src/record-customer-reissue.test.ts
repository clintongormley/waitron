import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { decimal, deviceOrigin, negateDecimal } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type { Counterparty } from "@waitron/fiscal";
import {
  CORE_MIGRATIONS,
  billAdvances,
  billPayments,
  captureError,
  invoiceCorrections,
  invoiceSeries,
  newId,
  nextInvoiceNumberOf,
  refunds,
  saleLines,
  saleReissues,
  saleVoids,
  sales,
  taxpayer,
  tenders,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { previewCorrectionAmounts } from "./correction-history.js";
import { recordCorrection } from "./record-correction.js";
import {
  previewCustomerReissue,
  recordCustomerReissue,
  type RecordCustomerReissueInput,
} from "./record-customer-reissue.js";
import { recordSale, type RecordSaleInput } from "./record-sale.js";
import { seedReceiptCorrectionByDifferences } from "../test/seeded-corrections.js";
import { clockAt, seedSeries, seedTaxpayer } from "../test/fixtures.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

const ANA: Counterparty = { taxId: "12345678Z", legalName: "Ana Garcia", countryCode: "ES" };
const ANA_ADDRESS = "2 Main Street, 28013 Madrid, Spain";
const BOB: Counterparty = { taxId: "B12345674", legalName: "Bob Foods SL", countryCode: "ES" };
const BOB_ADDRESS = "9 Quay Street, 08001 Barcelona, Spain";
const SOLD = new Date("2026-03-01T13:05:00+01:00");
const MOVED = new Date("2026-04-02T10:00:00+02:00");

let deviceId: DeviceId;
let nodeId: NodeId;
let receiptSeriesId: SeriesId;
let fullSeriesId: SeriesId;
let fullRectSeriesId: SeriesId;
let sessionId: string;
let personId: string;
let backend: FakeFiscalBackend;

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId: receiptSeriesId } = await seedTaxpayer(suite.db));
  fullSeriesId = await seedSeries(suite.db, nodeId, "F", "full");
  fullRectSeriesId = await seedSeries(suite.db, nodeId, "FR", "full_corrective");
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
  const [person] = await seedPersons(suite.db, {
    displayName: "Supervisor",
    pinHash: hashPin("1234"),
    role: "supervisor",
  });
  personId = person!.id;
  const device = (await seedDevice(suite.db, {})).deviceId;
  sessionId = (
    await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId: device, personId: person!.id, pin: "1234" }),
    )
  ).id;
  backend = new FakeFiscalBackend(suite.db);
  backend.setCorrectionAdmission({
    eligible: true,
    original: { number: "F-1", issuedAt: SOLD.toISOString() },
    fullInvoice: true,
  });
  await withTransaction(suite.db, (tx) => backend.registerNode(tx, nodeId));
});

/** A till session for a staff member, who does not hold `sale.rectify`. */
async function openStaffSession(): Promise<string> {
  const [person] = await seedPersons(suite.db, {
    displayName: "Staff",
    pinHash: hashPin("1234"),
    role: "staff",
  });
  const device = (await seedDevice(suite.db, {})).deviceId;
  const session = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId: device, personId: person!.id, pin: "1234" }),
  );
  return session.id;
}

const PAID: RecordSaleInput["settlement"] = {
  kind: "immediate",
  tenders: [{ method: "cash", amount: "36.30", tipAmount: "0", settledAt: SOLD }],
};

/** An F1 of 36.30 to Ana, paid in cash: 20.00 + 4.20 at 21% and 11.00 + 1.10 at 10%. */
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
          lineGross: "24.20",
        },
        {
          lineNo: 2,
          name: "Water",
          descriptions: { "es-ES": "Agua" },
          quantity: "1",
          unitPrice: "11.00",
          vatRate: "10.00",
          lineTotal: "11.00",
          lineGross: "12.10",
        },
      ],
      settlement: PAID,
      clock: clockAt(SOLD.toISOString(), 60),
      ...overrides,
    }),
  );
  return saleId;
}

/** Takes `gross` off the F1's dinner, as Give money back previews it; `file` decides how it is
 * filed. */
function takeOff(
  invoiceId: SaleId,
  gross: string,
  file: typeof recordCorrection = recordCorrection,
): ReturnType<typeof recordCorrection> {
  return withTransaction(suite.db, async (tx) => {
    const [dinner] = await tx
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, invoiceId))
      .orderBy(saleLines.lineNo);
    const preview = await previewCorrectionAmounts(
      tx,
      backend,
      invoiceId,
      nodeId,
      { gross: decimal(gross), lineIds: [dinner!.id] },
      { fullInvoice: true },
    );
    return file(tx, backend, {
      origin: deviceOrigin(deviceId),
      operationDescription: "Sale on premises",
      nodeId,
      seriesId: fullRectSeriesId,
      correctsSaleId: invoiceId,
      fullInvoice: true,
      total: negateDecimal(preview.gross),
      lines: preview.lines,
      partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
      authz: { sessionId },
      clock: clockAt(SOLD.toISOString(), 60),
    });
  });
}

function moveInput(
  originalSaleId: SaleId,
  overrides: Partial<RecordCustomerReissueInput> = {},
): RecordCustomerReissueInput {
  return {
    origin: deviceOrigin(deviceId),
    nodeId,
    originalSaleId,
    counterparty: BOB,
    recipientAddress: BOB_ADDRESS,
    fullSeriesId,
    correctiveSeriesId: fullRectSeriesId,
    authz: { sessionId },
    clock: clockAt(MOVED.toISOString(), 120),
    operatorId: personId,
    locale: "es-ES",
    invoiceLocales: ["es-ES", "ca-ES"],
    operationDescription: "Sale on premises",
    ...overrides,
  };
}

function move(originalSaleId: SaleId, overrides: Partial<RecordCustomerReissueInput> = {}) {
  return withTransaction(suite.db, (tx) =>
    recordCustomerReissue(tx, backend, moveInput(originalSaleId, overrides)),
  );
}

async function stored(saleId: SaleId) {
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
  return row!;
}

async function linesOf(saleId: SaleId) {
  return suite.db
    .select({
      name: saleLines.name,
      quantity: saleLines.quantity,
      lineTotal: saleLines.lineTotal,
      vatRate: saleLines.vatRate,
      correctsLineId: saleLines.correctsLineId,
    })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
}

async function seriesNext(id: SeriesId): Promise<number | undefined> {
  const [series] = await suite.db
    .select({ n: nextInvoiceNumberOf(invoiceSeries.id) })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.id, id));
  return series?.n;
}

/** What a refused move must leave as it was. */
async function written() {
  const [counted] = suite.db.all<{ sales: number; links: number; records: number }>(sql`select
    (select count(*) from sales) as sales,
    (select count(*) from sale_reissues) as links,
    (select count(*) from fake_fiscal_records) as records`);
  return {
    ...counted!,
    full: await seriesNext(fullSeriesId),
    corrective: await seriesNext(fullRectSeriesId),
  };
}

async function expectRefused(saleId: SaleId, expected: unknown): Promise<void> {
  const before = await written();
  expect(await captureError(() => move(saleId))).toMatchObject(expected as object);
  expect(await written()).toEqual(before);
}

describe("recordCustomerReissue", () => {
  it("moves a paid F1 of 36.30: an R4 credit to zero naming its customer, a new F1 to the other on the original's day, and one link; no money moves", async () => {
    const originalId = await sellFull();

    const { creditSaleId, invoiceSaleId } = await move(originalId);

    const credit = await stored(creditSaleId);
    expect(credit).toMatchObject({
      seriesId: fullRectSeriesId,
      correctsSaleId: originalId,
      correctionReason: "other",
      replacesOriginal: false,
      restatesSaleId: null,
      creditsSaleId: null,
      total: -3630,
      counterpartyTaxId: ANA.taxId,
      counterpartyLegalName: ANA.legalName,
    });
    const invoice = await stored(invoiceSaleId);
    expect(invoice).toMatchObject({
      seriesId: fullSeriesId,
      correctsSaleId: null,
      creditsSaleId: null,
      total: 3630,
      counterpartyTaxId: BOB.taxId,
      counterpartyLegalName: BOB.legalName,
      counterpartyAddress: BOB_ADDRESS,
      supplyDay: "2026-03-01",
    });
    expect(invoice.issuedAt).toBe(credit.issuedAt);
    expect(invoice.vatBreakdown).toEqual(
      credit.vatBreakdown.map((group) => ({
        rate: group.rate,
        base: negateDecimal(decimal(group.base)),
        tax: negateDecimal(decimal(group.tax)),
      })),
    );
    expect(invoice.vatBreakdown).toEqual([
      { rate: decimal("21.00"), base: decimal("20.00"), tax: decimal("4.20") },
      { rate: decimal("10.00"), base: decimal("11.00"), tax: decimal("1.10") },
    ]);
    expect(await linesOf(invoiceSaleId)).toEqual(
      (await linesOf(originalId)).map((line) => ({ ...line, correctsLineId: null })),
    );
    expect(await suite.db.select().from(saleReissues)).toEqual([
      expect.objectContaining({ originalSaleId: originalId, creditSaleId, invoiceSaleId }),
    ]);
    const paid = await suite.db.select({ saleId: tenders.saleId }).from(tenders);
    expect(paid).toEqual([{ saleId: originalId }]);
  });

  it("credits a restated F1 at its restated figures, and the new F1 carries what is left", async () => {
    const originalId = await sellFull();
    await takeOff(originalId, "3.00");

    const { creditSaleId, invoiceSaleId } = await move(originalId);

    expect((await stored(creditSaleId)).total).toBe(-3330);
    const invoice = await stored(invoiceSaleId);
    expect(invoice.total).toBe(3330);
    expect(invoice.vatBreakdown).toEqual([
      { rate: decimal("21.00"), base: decimal("17.52"), tax: decimal("3.68") },
      { rate: decimal("10.00"), base: decimal("11.00"), tax: decimal("1.10") },
    ]);
  });

  it("credits an F1 partly corrected by differences at what it stands at", async () => {
    const originalId = await sellFull();
    await takeOff(originalId, "1.21", seedReceiptCorrectionByDifferences);

    const { creditSaleId, invoiceSaleId } = await move(originalId);

    expect((await stored(creditSaleId)).total).toBe(-3509);
    expect((await stored(invoiceSaleId)).total).toBe(3509);
  });

  it("refuses the customer its latest version already names, as it would be stored, with nothing written", async () => {
    const originalId = await sellFull();
    await takeOff(originalId, "1.21", seedReceiptCorrectionByDifferences);
    const before = await written();

    expect(
      await captureError(() =>
        move(originalId, {
          counterparty: { ...ANA, taxId: ` ${ANA.taxId.toLowerCase()} ` },
          recipientAddress: ANA_ADDRESS,
        }),
      ),
    ).toMatchObject({ code: "sale.customer_unchanged", params: { saleId: originalId } });
    expect(await written()).toEqual(before);

    const { invoiceSaleId } = await move(originalId, {
      counterparty: ANA,
      recipientAddress: "4 Quay Street, 28013 Madrid, Spain",
    });
    expect(await stored(invoiceSaleId)).toMatchObject({
      counterpartyTaxId: ANA.taxId,
      counterpartyAddress: "4 Quay Street, 28013 Madrid, Spain",
    });
  });

  it("refuses a session without sale.rectify whether or not the customer is the one the invoice names, with nothing written", async () => {
    const originalId = await sellFull();
    const staffSessionId = await openStaffSession();

    for (const customer of [
      { counterparty: ANA, recipientAddress: ANA_ADDRESS },
      { counterparty: BOB, recipientAddress: BOB_ADDRESS },
    ]) {
      const before = await written();
      expect(
        await captureError(() =>
          move(originalId, { ...customer, authz: { sessionId: staffSessionId } }),
        ),
      ).toMatchObject({ code: "authorization.not_permitted" });
      expect(await written()).toEqual(before);
    }
  });

  it("refuses a session without sale.rectify before saying the sale names nobody, with nothing written", async () => {
    const receiptId = await sellFull({
      seriesId: receiptSeriesId,
      counterparty: null,
      recipientAddress: null,
    });
    const staffSessionId = await openStaffSession();
    const before = await written();

    expect(
      await captureError(() => move(receiptId, { authz: { sessionId: staffSessionId } })),
    ).toMatchObject({ code: "authorization.not_permitted" });
    expect(await written()).toEqual(before);
  });

  it("refuses moving a moved invoice again, from its new invoice or its original, with nothing written", async () => {
    const originalId = await sellFull();
    const { invoiceSaleId } = await move(originalId);

    for (const saleId of [invoiceSaleId, originalId])
      await expectRefused(saleId, {
        code: "sale.reissue_not_admitted",
        params: { saleId, reason: "already_moved" },
      });
  });

  it("refuses an F1 not paid yet with nothing written", async () => {
    const originalId = await sellFull({ settlement: { kind: "deferred" } });

    await expectRefused(originalId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: originalId, reason: "unpaid" },
    });
  });

  it("refuses an F1 that took an advance off, and an advance another invoice took off, with nothing written", async () => {
    const advanceId = await sellFull();
    const finalId = await sellFull({
      total: "26.30",
      lines: [
        {
          lineNo: 1,
          name: "Dinner",
          descriptions: { "es-ES": "Cena" },
          quantity: "1",
          unitPrice: "20.00",
          vatRate: "21.00",
          lineTotal: "20.00",
          lineGross: "24.20",
        },
        {
          lineNo: 2,
          name: "Water",
          descriptions: { "es-ES": "Agua" },
          quantity: "1",
          unitPrice: "11.00",
          vatRate: "10.00",
          lineTotal: "11.00",
          lineGross: "12.10",
        },
        {
          lineNo: 3,
          name: "Payment on account",
          descriptions: { "es-ES": "Payment on account" },
          quantity: "1",
          unitPrice: "-8.26",
          vatRate: "21.00",
          lineTotal: "-8.26",
          lineGross: "-10.00",
          advanceRole: "deduction",
          deductsSaleId: advanceId,
        },
      ],
      settlement: {
        kind: "immediate",
        tenders: [{ method: "cash", amount: "26.30", tipAmount: "0", settledAt: SOLD }],
      },
    });

    for (const saleId of [finalId, advanceId])
      await expectRefused(saleId, {
        code: "sale.reissue_not_admitted",
        params: { saleId, reason: "advance_taken_off" },
      });
  });

  it("refuses an F1 issued as an advance, though no invoice has taken it off yet, with nothing written", async () => {
    const advanceId = await sellFull();
    const { id: billId } = await seedWorkingOrder(suite.db, {
      source: "device",
      deviceId,
      nodeId,
      orderNumber: 1,
      status: "open",
      openedAt: SOLD.toISOString(),
    });
    const [payment] = await suite.db
      .insert(billPayments)
      .values({
        workingOrderId: billId,
        submissionId: newId(),
        fingerprint: "fingerprint",
        kind: "contribution",
        method: "cash",
        applied: 3630,
        tendered: 3630,
        state: "received",
        receivedAt: SOLD.toISOString(),
        requestedBy: personId,
        source: "device",
        deviceId,
      })
      .returning({ id: billPayments.id });
    await suite.db
      .insert(billAdvances)
      .values({ workingOrderId: billId, advanceSaleId: advanceId, billPaymentId: payment!.id });

    await expectRefused(advanceId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: advanceId, reason: "is_advance" },
    });
  });

  it("refuses a corrective of an F1, naming it, with nothing written", async () => {
    const originalId = await sellFull();
    const { saleId: correctiveId } = await takeOff(originalId, "3.00");

    await expectRefused(correctiveId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: correctiveId, reason: "is_corrective" },
    });
  });

  it("refuses a voided F1 with nothing written", async () => {
    const originalId = await sellFull();
    await suite.db.insert(saleVoids).values({
      saleId: originalId,
      reason: "Rung by mistake",
      voidedAt: SOLD.toISOString(),
      voidedBy: personId,
    });

    await expectRefused(originalId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: originalId, reason: "voided" },
    });
  });

  it("refuses an F1 with a give-back open with nothing written", async () => {
    const originalId = await sellFull();
    await suite.db.insert(invoiceCorrections).values({
      originalSaleId: originalId,
      submissionId: newId(),
      fingerprint: "f",
      gross: 300,
      reason: "Wrong dish",
      requestedBy: personId,
      authorizedBy: personId,
      viaOverride: false,
      source: "device",
      deviceId,
      nodeId,
      state: "open",
    });

    await expectRefused(originalId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: originalId, reason: "correction_open" },
    });
  });

  it("refuses an F1 with a refund of its tender still pending with nothing written", async () => {
    const originalId = await sellFull();
    const [tender] = await suite.db.select().from(tenders).where(eq(tenders.saleId, originalId));
    await suite.db.insert(refunds).values({
      submissionId: newId(),
      fingerprint: "refund",
      appliedAmount: 300,
      reason: "Goodwill",
      authorizedBy: personId,
      requestedBy: personId,
      source: "operator_script",
      nodeId,
      method: "cash",
      state: "pending",
      saleId: originalId,
      tenderId: tender!.id,
    });

    await expectRefused(originalId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: originalId, reason: "refund_pending" },
    });
  });

  describe("an F1 of 37.00 at 10% given back by differences down to a few cents", () => {
    /** The F1 with `gross` taken off its one line. */
    async function leaving(gross: string): Promise<SaleId> {
      const originalId = await sellFull({
        total: "37.00",
        lines: [
          {
            lineNo: 1,
            name: "Dinner",
            descriptions: { "es-ES": "Cena" },
            quantity: "1",
            unitPrice: "33.64",
            vatRate: "10.00",
            lineTotal: "33.64",
            lineGross: "37.00",
          },
        ],
        settlement: {
          kind: "immediate",
          tenders: [{ method: "cash", amount: "37.00", tipAmount: "0", settledAt: SOLD }],
        },
      });
      await takeOff(originalId, gross, seedReceiptCorrectionByDifferences);
      return originalId;
    }

    it("refuses a 0.05 left, whose new F1 would carry no VAT on a base whose VAT rounds to a cent, with nothing written", async () => {
      const originalId = await leaving("36.95");
      const refused = {
        code: "sale.reissue_not_admitted",
        params: { saleId: originalId, reason: "left_not_invoiceable" },
      };

      await expectRefused(originalId, refused);
      expect(
        await captureError(() =>
          withTransaction(suite.db, (tx) =>
            previewCustomerReissue(tx, backend, originalId, nodeId),
          ),
        ),
      ).toMatchObject(refused);
    });

    it("moves a 0.04 left, whose VAT rounds to none", async () => {
      const originalId = await leaving("36.96");

      const { invoiceSaleId } = await move(originalId);

      expect((await stored(invoiceSaleId)).vatBreakdown).toEqual([
        { rate: decimal("10.00"), base: decimal("0.04"), tax: decimal("0.00") },
      ]);
    });
  });

  it("moves an F1 whose VAT is exactly 10.00 from base times rate, which the record check passes", async () => {
    const originalId = await sellFull({
      total: "120.00",
      vatBreakdown: [{ rate: decimal("10.00"), base: decimal("100.00"), tax: decimal("20.00") }],
      lines: [
        {
          lineNo: 1,
          name: "Feast",
          descriptions: { "es-ES": "Banquete" },
          quantity: "1",
          unitPrice: "100.00",
          vatRate: "10.00",
          lineTotal: "100.00",
          lineGross: "120.00",
        },
      ],
      settlement: {
        kind: "immediate",
        tenders: [{ method: "cash", amount: "120.00", tipAmount: "0", settledAt: SOLD }],
      },
    });

    const { invoiceSaleId } = await move(originalId);

    expect((await stored(invoiceSaleId)).vatBreakdown).toEqual([
      { rate: decimal("10.00"), base: decimal("100.00"), tax: decimal("20.00") },
    ]);
  });

  it("refuses with no registered business address before any number is taken", async () => {
    const originalId = await sellFull();
    await suite.db.update(taxpayer).set({ taxpayerDomicile: null });

    await expectRefused(originalId, { code: "fiscal.taxpayer_domicile_missing" });
    expect(
      await captureError(() =>
        withTransaction(suite.db, (tx) => previewCustomerReissue(tx, backend, originalId, nodeId)),
      ),
    ).toMatchObject({ code: "fiscal.taxpayer_domicile_missing" });
  });
});
