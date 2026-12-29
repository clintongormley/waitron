import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq, inArray, sql } from "drizzle-orm";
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
  saleSettlements,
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
import { standingCredit } from "./standing-credit.js";
import {
  previewCustomerReissue,
  recordCustomerReissue,
  type RecordCustomerReissueInput,
} from "./record-customer-reissue.js";
import { recordReissue } from "./record-reissue.js";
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
const CAL: Counterparty = { taxId: "A58818501", legalName: "Cal Hotels SA", countryCode: "ES" };
const CAL_ADDRESS = "1 Hill Road, 28013 Madrid, Spain";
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

async function openGiveBack(originalId: SaleId): Promise<void> {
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
}

async function refundPending(originalId: SaleId): Promise<void> {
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

  it.each(["its new invoice", "its original"])(
    "moves a moved invoice again, from %s: the credit cancels the new invoice, and the payment stays",
    async (page) => {
      const originalId = await sellFull();
      const first = await move(originalId);

      const second = await move(page === "its original" ? originalId : first.invoiceSaleId, {
        counterparty: CAL,
        recipientAddress: CAL_ADDRESS,
      });

      expect(await stored(second.creditSaleId)).toMatchObject({
        correctsSaleId: first.invoiceSaleId,
        counterpartyTaxId: BOB.taxId,
        total: -3630,
      });
      expect(await stored(second.invoiceSaleId)).toMatchObject({
        counterpartyTaxId: CAL.taxId,
        total: 3630,
        supplyDay: "2026-03-01",
      });
      expect(await suite.db.select().from(saleReissues)).toMatchObject([
        { originalSaleId: originalId, ...first },
        { originalSaleId: originalId, ...second },
      ]);
      expect(await suite.db.select({ saleId: tenders.saleId }).from(tenders)).toEqual([
        { saleId: originalId },
      ]);
    },
  );

  it("moves an F1 not paid yet, writing no settlement", async () => {
    const originalId = await sellFull({ settlement: { kind: "deferred" } });

    const { creditSaleId, invoiceSaleId } = await move(originalId);

    expect(await stored(creditSaleId)).toMatchObject({ correctsSaleId: originalId, total: -3630 });
    expect(await stored(invoiceSaleId)).toMatchObject({
      counterpartyTaxId: BOB.taxId,
      total: 3630,
    });
    const three = [originalId, creditSaleId, invoiceSaleId];
    expect(
      await suite.db
        .select({ id: saleSettlements.id })
        .from(saleSettlements)
        .where(inArray(saleSettlements.saleId, three)),
    ).toEqual([]);
    expect(
      await suite.db.select({ id: tenders.id }).from(tenders).where(inArray(tenders.saleId, three)),
    ).toEqual([]);
  });

  it("refuses an F1 that took off an advance invoiced to a customer (advance_taken_off), and that advance, which another invoice took off (is_advance), with nothing written", async () => {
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

    await expectRefused(finalId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: finalId, reason: "advance_taken_off" },
    });
    await expectRefused(advanceId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: advanceId, reason: "is_advance" },
    });
  });

  it("refuses an F1 issued as an advance, or its later move, though no invoice has taken it off yet, with nothing written", async () => {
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

    const movedId = await sellFull();
    const { invoiceSaleId } = await move(movedId);
    const [held] = await suite.db.select().from(billPayments);
    const [other] = await suite.db
      .insert(billPayments)
      .values({ ...held!, id: newId(), submissionId: newId() })
      .returning({ id: billPayments.id });
    await suite.db
      .insert(billAdvances)
      .values({ workingOrderId: billId, advanceSaleId: movedId, billPaymentId: other!.id });
    await expectRefused(invoiceSaleId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: invoiceSaleId, reason: "is_advance" },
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
    await openGiveBack(originalId);

    await expectRefused(originalId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: originalId, reason: "correction_open" },
    });
  });

  it("refuses an F1 with a refund of its tender still pending with nothing written", async () => {
    const originalId = await sellFull();
    await refundPending(originalId);

    await expectRefused(originalId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: originalId, reason: "refund_pending" },
    });
  });

  it.each<[string, "first" | "moved", (saleId: SaleId) => Promise<void>, string]>([
    ["a refund of the first sale's tender pending", "first", refundPending, "refund_pending"],
    ["a give-back of the first sale open", "first", openGiveBack, "correction_open"],
    ["a give-back of the moved invoice open", "moved", openGiveBack, "correction_open"],
  ])("refuses a later move with %s, with nothing written", async (_, on, begin, reason) => {
    const originalId = await sellFull();
    const { invoiceSaleId } = await move(originalId);
    await begin(on === "first" ? originalId : invoiceSaleId);

    await expectRefused(invoiceSaleId, {
      code: "sale.reissue_not_admitted",
      params: { saleId: invoiceSaleId, reason },
    });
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

/** A payment on account of `gross` at `rate` on a receipt naming nobody (FS/12's shape). */
async function sellAdvanceReceipt(
  base: string,
  gross: string,
  rate = "10.00",
  customer: Partial<RecordSaleInput> = {
    seriesId: receiptSeriesId,
    counterparty: undefined,
    recipientAddress: undefined,
  },
): Promise<SaleId> {
  return sellFull({
    ...customer,
    total: gross,
    lines: [
      {
        lineNo: 1,
        name: "Payment on account",
        descriptions: { "es-ES": "Payment on account" },
        quantity: "1",
        unitPrice: base,
        vatRate: rate,
        lineTotal: base,
        lineGross: gross,
        advanceRole: "payment_on_account",
      },
    ],
    settlement: {
      kind: "immediate",
      tenders: [{ method: "cash", amount: gross, tipAmount: "0", settledAt: SOLD }],
    },
  });
}

function makeFull(receiptSaleId: SaleId) {
  return withTransaction(suite.db, (tx) =>
    recordReissue(tx, backend, {
      origin: deviceOrigin(deviceId),
      nodeId,
      receiptSaleId,
      receiptSeriesId,
      fullSeriesId,
      counterparty: ANA,
      recipientAddress: ANA_ADDRESS,
      operatorId: personId,
      clock: clockAt(SOLD.toISOString(), 60),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      operationDescription: "Sale on premises",
    }),
  );
}

interface TakenOff {
  advanceId: SaleId;
  base: string;
  gross: string;
  rate?: string;
}

/** FF/20's shape: dishes of 120.00 at `dishRate` (109.09 base at 10%), each advance taken off on a
 * line of its own, paid what is left in cash, to Ana. */
async function sellTakingOff(
  total: string,
  advances: TakenOff[],
  dishes = { base: "109.09", gross: "120.00", rate: "10.00" },
): Promise<SaleId> {
  return sellFull({
    total,
    lines: [
      {
        lineNo: 1,
        name: "Set lunches",
        descriptions: { "es-ES": "Set lunches" },
        quantity: "1",
        unitPrice: dishes.base,
        vatRate: dishes.rate,
        lineTotal: dishes.base,
        lineGross: dishes.gross,
      },
      ...advances.map((advance, index) => ({
        lineNo: index + 2,
        name: "Payment on account",
        descriptions: { "es-ES": "Payment on account" },
        quantity: "1",
        unitPrice: `-${advance.base}`,
        vatRate: advance.rate ?? "10.00",
        lineTotal: `-${advance.base}`,
        lineGross: `-${advance.gross}`,
        advanceRole: "deduction" as const,
        deductsSaleId: advance.advanceId,
      })),
    ],
    settlement: {
      kind: "immediate",
      tenders: [{ method: "cash", amount: total, tipAmount: "0", settledAt: SOLD }],
    },
  });
}

async function linesWithRole(saleId: SaleId) {
  return suite.db
    .select({
      lineTotal: saleLines.lineTotal,
      lineGross: saleLines.lineGross,
      vatRate: saleLines.vatRate,
      advanceRole: saleLines.advanceRole,
      deductsSaleId: saleLines.deductsSaleId,
    })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
}

/** Each stored line base, summed per rate in cents, against the stored split's bases. */
async function expectLinesAddUpToBase(saleId: SaleId): Promise<void> {
  const sale = await stored(saleId);
  const byRate = new Map<string, number>();
  for (const line of await linesWithRole(saleId)) {
    const rate = (line.vatRate / 100).toFixed(2);
    byRate.set(rate, (byRate.get(rate) ?? 0) + line.lineTotal);
  }
  expect(Object.fromEntries(byRate)).toEqual(
    Object.fromEntries(
      sale.vatBreakdown.map((group) => [group.rate, Math.round(Number(group.base) * 100)]),
    ),
  );
}

describe("recordCustomerReissue of a payment on account not taken off yet", () => {
  const isAdvance = (saleId: SaleId) => ({
    code: "sale.reissue_not_admitted",
    params: { saleId, reason: "is_advance" },
  });

  it("refuses one whose receipt was made a full invoice, from that invoice or its receipt, with nothing written", async () => {
    const receiptId = await sellAdvanceReceipt("27.27", "30.00");
    const { invoiceSaleId } = await makeFull(receiptId);

    await expectRefused(invoiceSaleId, isAdvance(invoiceSaleId));
    await expectRefused(receiptId, isAdvance(receiptId));
  });

  it("moves one issued as a full invoice from the start once, and refuses a second move", async () => {
    const depositId = await sellAdvanceReceipt("27.27", "30.00", "10.00", {});

    const { invoiceSaleId } = await move(depositId);

    expect(await stored(invoiceSaleId)).toMatchObject({
      counterpartyTaxId: BOB.taxId,
      total: 3000,
    });
    await expectRefused(invoiceSaleId, isAdvance(invoiceSaleId));
  });

  it("refuses a later move of an invoice another invoice has taken off, with nothing written", async () => {
    const firstId = await sellFull();
    const { invoiceSaleId } = await move(firstId);
    await sellTakingOff("83.70", [{ advanceId: firstId, base: "33.00", gross: "36.30" }]);

    await expectRefused(invoiceSaleId, isAdvance(invoiceSaleId));
  });
});

describe("recordCustomerReissue of a full invoice that took an advance off (P16-P19)", () => {
  it("FF/20, 120.00 of dishes with FS/12's 30.00 taken off: the credit reverses the deduction at +30.00, the new invoice takes FS/12 off again, and no money moves", async () => {
    const fs12 = await sellAdvanceReceipt("27.27", "30.00");
    const ff20 = await sellTakingOff("90.00", [{ advanceId: fs12, base: "27.27", gross: "30.00" }]);

    const { creditSaleId, invoiceSaleId } = await move(ff20);

    expect(await stored(creditSaleId)).toMatchObject({
      correctsSaleId: ff20,
      total: -9000,
      counterpartyTaxId: ANA.taxId,
      vatBreakdown: [{ rate: decimal("10.00"), base: decimal("-81.82"), tax: decimal("-8.18") }],
    });
    expect(await linesWithRole(creditSaleId)).toEqual([
      {
        lineTotal: -10909,
        lineGross: -12000,
        vatRate: 1000,
        advanceRole: null,
        deductsSaleId: null,
      },
      {
        lineTotal: 2727,
        lineGross: 3000,
        vatRate: 1000,
        advanceRole: "deduction",
        deductsSaleId: fs12,
      },
    ]);
    expect(await stored(invoiceSaleId)).toMatchObject({
      counterpartyTaxId: BOB.taxId,
      total: 9000,
      supplyDay: "2026-03-01",
      vatBreakdown: [{ rate: decimal("10.00"), base: decimal("81.82"), tax: decimal("8.18") }],
    });
    expect(await linesWithRole(invoiceSaleId)).toEqual([
      { lineTotal: 10909, lineGross: 12000, vatRate: 1000, advanceRole: null, deductsSaleId: null },
      {
        lineTotal: -2727,
        lineGross: -3000,
        vatRate: 1000,
        advanceRole: "deduction",
        deductsSaleId: fs12,
      },
    ]);
    for (const saleId of [creditSaleId, invoiceSaleId]) await expectLinesAddUpToBase(saleId);
    const paid = await suite.db
      .select({ saleId: tenders.saleId, amount: tenders.amount })
      .from(tenders)
      .orderBy(tenders.amount);
    expect(paid).toEqual([
      { saleId: fs12, amount: 3000 },
      { saleId: ff20, amount: 9000 },
    ]);
  });

  it("after 20.00 given back on the dishes, the credit is -70.00 with the deduction at +30.00 and the new invoice 70.00 with it once at -30.00", async () => {
    const fs12 = await sellAdvanceReceipt("27.27", "30.00");
    const ff20 = await sellTakingOff("90.00", [{ advanceId: fs12, base: "27.27", gross: "30.00" }]);
    await takeOff(ff20, "20.00");

    const { creditSaleId, invoiceSaleId } = await move(ff20);

    expect((await stored(creditSaleId)).total).toBe(-7000);
    expect(await linesWithRole(creditSaleId)).toEqual([
      {
        lineTotal: -9091,
        lineGross: -10000,
        vatRate: 1000,
        advanceRole: null,
        deductsSaleId: null,
      },
      {
        lineTotal: 2727,
        lineGross: 3000,
        vatRate: 1000,
        advanceRole: "deduction",
        deductsSaleId: fs12,
      },
    ]);
    expect((await stored(invoiceSaleId)).total).toBe(7000);
    expect(await linesWithRole(invoiceSaleId)).toEqual([
      { lineTotal: 9091, lineGross: 10000, vatRate: 1000, advanceRole: null, deductsSaleId: null },
      {
        lineTotal: -2727,
        lineGross: -3000,
        vatRate: 1000,
        advanceRole: "deduction",
        deductsSaleId: fs12,
      },
    ]);
    for (const saleId of [creditSaleId, invoiceSaleId]) await expectLinesAddUpToBase(saleId);
  });

  it("copies both lines of an invoice that took two advances off", async () => {
    const first = await sellAdvanceReceipt("27.27", "30.00");
    const second = await sellAdvanceReceipt("18.18", "20.00");
    const finalId = await sellTakingOff("70.00", [
      { advanceId: first, base: "27.27", gross: "30.00" },
      { advanceId: second, base: "18.18", gross: "20.00" },
    ]);

    const { creditSaleId, invoiceSaleId } = await move(finalId);

    expect((await stored(invoiceSaleId)).total).toBe(7000);
    expect(await linesWithRole(invoiceSaleId)).toEqual([
      { lineTotal: 10909, lineGross: 12000, vatRate: 1000, advanceRole: null, deductsSaleId: null },
      {
        lineTotal: -2727,
        lineGross: -3000,
        vatRate: 1000,
        advanceRole: "deduction",
        deductsSaleId: first,
      },
      {
        lineTotal: -1818,
        lineGross: -2000,
        vatRate: 1000,
        advanceRole: "deduction",
        deductsSaleId: second,
      },
    ]);
    expect(
      (await linesWithRole(creditSaleId)).filter((line) => line.advanceRole === "deduction"),
    ).toEqual([
      {
        lineTotal: 2727,
        lineGross: 3000,
        vatRate: 1000,
        advanceRole: "deduction",
        deductsSaleId: first,
      },
      {
        lineTotal: 1818,
        lineGross: 2000,
        vatRate: 1000,
        advanceRole: "deduction",
        deductsSaleId: second,
      },
    ]);
    for (const saleId of [creditSaleId, invoiceSaleId]) await expectLinesAddUpToBase(saleId);
  });

  it("P19: an advance at 21% on dishes at 10% files B6's shape: the credit's 21% group is +30.00 and the new invoice's -30.00", async () => {
    const advance = await sellAdvanceReceipt("24.79", "30.00", "21.00");
    const finalId = await sellTakingOff("90.00", [
      { advanceId: advance, base: "24.79", gross: "30.00", rate: "21.00" },
    ]);

    const { creditSaleId, invoiceSaleId } = await move(finalId);

    expect((await stored(creditSaleId)).vatBreakdown).toEqual([
      { rate: decimal("10.00"), base: decimal("-109.09"), tax: decimal("-10.91") },
      { rate: decimal("21.00"), base: decimal("24.79"), tax: decimal("5.21") },
    ]);
    expect((await stored(invoiceSaleId)).vatBreakdown).toEqual([
      { rate: decimal("10.00"), base: decimal("109.09"), tax: decimal("10.91") },
      { rate: decimal("21.00"), base: decimal("-24.79"), tax: decimal("-5.21") },
    ]);
    for (const saleId of [creditSaleId, invoiceSaleId]) await expectLinesAddUpToBase(saleId);
  });

  it("controls after a give-back: a further give-back takes nothing from the deduction line, and Reopen bill's credit leaves it out, as before", async () => {
    const fs12 = await sellAdvanceReceipt("27.27", "30.00");
    const ff20 = await sellTakingOff("90.00", [{ advanceId: fs12, base: "27.27", gross: "30.00" }]);
    await takeOff(ff20, "20.00");

    const further = await takeOff(ff20, "10.00");
    expect(await linesWithRole(further.saleId)).toEqual([
      { lineTotal: -910, lineGross: -1000, vatRate: 1000, advanceRole: null, deductsSaleId: null },
    ]);

    const reopen = await withTransaction(suite.db, async (tx) => {
      const credit = await standingCredit(tx, ff20);
      return recordCorrection(tx, backend, {
        origin: deviceOrigin(deviceId),
        operationDescription: "Sale on premises",
        nodeId,
        seriesId: fullRectSeriesId,
        correctsSaleId: ff20,
        total: credit.total,
        lines: credit.lines,
        wholeInvoice: true,
        fullInvoice: true,
        reason: "other",
        authz: { sessionId },
        clock: clockAt(MOVED.toISOString(), 120),
      });
    });
    expect((await stored(reopen.saleId)).total).toBe(-6000);
    expect(await linesWithRole(reopen.saleId)).toEqual([
      { lineTotal: -5454, lineGross: -6000, vatRate: 1000, advanceRole: null, deductsSaleId: null },
    ]);
  });

  it("a whole credit of a corrected invoice whose dishes cover the advance is refused when it keeps the deduction line, unless keepDeductions is passed", async () => {
    const fs12 = await sellAdvanceReceipt("27.27", "30.00");
    const ff20 = await sellTakingOff("90.00", [{ advanceId: fs12, base: "27.27", gross: "30.00" }]);
    await takeOff(ff20, "20.00");
    const credit = (keepDeductions?: true) =>
      withTransaction(suite.db, async (tx) => {
        const read = await standingCredit(tx, ff20, undefined, { keepDeductions: true });
        return recordCorrection(tx, backend, {
          origin: deviceOrigin(deviceId),
          operationDescription: "Sale on premises",
          nodeId,
          seriesId: fullRectSeriesId,
          correctsSaleId: ff20,
          total: read.total,
          lines: read.lines,
          wholeInvoice: true,
          fullInvoice: true,
          reason: "other",
          authz: { sessionId },
          clock: clockAt(MOVED.toISOString(), 120),
          ...(keepDeductions && { keepDeductions }),
        });
      });
    const before = await written();

    expect(await captureError(() => credit())).toMatchObject({
      code: "sale.correction_not_whole",
    });
    expect(await written()).toEqual(before);
    const { saleId } = await credit(true);
    expect((await stored(saleId)).total).toBe(-7000);
  });

  it("P17: refuses advance_taken_off when the advance taken off is a receipt since made a full invoice, with nothing written", async () => {
    const madeFull = await sellAdvanceReceipt("27.27", "30.00");
    await makeFull(madeFull);
    const takingMadeFull = await sellTakingOff("90.00", [
      { advanceId: madeFull, base: "27.27", gross: "30.00" },
    ]);

    await expectRefused(takingMadeFull, {
      code: "sale.reissue_not_admitted",
      params: { saleId: takingMadeFull, reason: "advance_taken_off" },
    });
  });
});
