import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq, inArray, isNotNull, sql } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import {
  decimal,
  deviceOrigin,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import type { Decimal, DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type { SaleForFiscalRecord, TrustedClock } from "@waitron/fiscal";
import {
  CORE_MIGRATIONS,
  billPayments,
  invoiceCorrections,
  invoiceSeries,
  newId,
  refunds,
  saleLines,
  saleReissues,
  saleSettlements,
  saleVoids,
  sales,
  tenders,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { recordReplacement } from "./record-replacement.js";
import { previewReissue, recordReissue } from "./record-reissue.js";
import { readReceiptStanding } from "./receipt-standing.js";
import { standingCredit } from "./standing-credit.js";
import type { ReissueRefusal, RecordReissueInput } from "./record-reissue.js";
import { previewCorrectionAmounts, readCorrectableLines } from "./correction-history.js";
import { recordCorrection, type RecordCorrectionInput } from "./record-correction.js";
import { recordSale } from "./record-sale.js";
import { settleSale } from "./settle-sale.js";
import type { RecordSaleInput, RecordSaleLine } from "./record-sale.js";
import {
  beerAndChips,
  cashSale,
  clockAt,
  dividedSetMenuAndBeer,
  giveBack,
  giveBackSetMenuDishes,
  seedBareSale,
  seedCorrectiveSeries,
  seedTaxpayer,
  type SaleSeat,
} from "../test/fixtures.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

const saleClock = clockAt("2026-09-30T11:05:00Z", 120);
const refundClock = clockAt("2026-10-01T09:00:00Z", 120);
const swapClock = clockAt("2026-10-02T08:30:00Z", 120);

const FREE_BREAD: RecordSaleLine = {
  lineNo: 3,
  name: "Bread",
  descriptions: { "es-ES": "Bread" },
  quantity: "1",
  unitPrice: "0.00",
  vatRate: "21.00",
  lineTotal: "0.00",
  lineGross: "0.00",
};

const acme = { taxId: "12345678Z", legalName: "Acme SL", countryCode: "ES" };
const acmeAddress = "Calle Mayor 2, 28013 Madrid";

let backend: FakeFiscalBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId;
let rectSeriesId: SeriesId;
let fullSeriesId: SeriesId;
let personId: string;
let sessionId: string;
let seat: SaleSeat;

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId } = await seedTaxpayer(suite.db));
  rectSeriesId = await seedCorrectiveSeries(suite.db, nodeId);
  const [full] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "F", purpose: "full" })
    .returning({ id: invoiceSeries.id });
  fullSeriesId = brandSeriesId(full!.id);
  suite.db.run(
    sql`update taxpayer set taxpayer_domicile = 'Calle Fiscal 8, 28001 Madrid' where id = 1`,
  );
  const till = (await seedDevice(suite.db, {})).deviceId;
  const [person] = await seedPersons(suite.db, {
    displayName: "Supervisor",
    pinHash: hashPin("1234"),
    role: "supervisor",
  });
  personId = person!.id;
  sessionId = (
    await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId: till, personId, pin: "1234" }),
    )
  ).id;
  backend = new FakeFiscalBackend(suite.db);
  await withTransaction(suite.db, (tx) => backend.registerNode(tx, nodeId));
  seat = {
    db: suite.db,
    backend,
    deviceId,
    nodeId,
    seriesId,
    correctiveSeriesId: rectSeriesId,
    sessionId,
    saleClock,
    refundClock,
  };
});

async function sell(extra: Partial<RecordSaleInput> = {}): Promise<SaleId> {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      ...cashSale(seat, beerAndChips(), extra.total ?? "9.00"),
      receipt: {
        guestCount: 2,
        departmentId: null,
        tradingName: "Bar Sol",
        printsTradingName: true,
      },
      ...extra,
    }),
  );
  return saleId;
}

async function lineIdsOf(saleId: SaleId): Promise<string[]> {
  const rows = await suite.db
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
  return rows.map((row) => row.id);
}

function inputFor(receiptSaleId: SaleId): RecordReissueInput {
  return {
    origin: deviceOrigin(deviceId),
    nodeId,
    receiptSaleId,
    receiptSeriesId: seriesId,
    fullSeriesId,
    counterparty: acme,
    recipientAddress: acmeAddress,
    operatorId: personId,
    clock: swapClock,
    locale: "es-ES",
    invoiceLocales: ["es-ES"],
    operationDescription: "Sale on premises",
  };
}

function swap(
  receiptSaleId: SaleId,
  using: FakeFiscalBackend = backend,
  clock: TrustedClock = swapClock,
) {
  return withTransaction(suite.db, (tx) =>
    recordReissue(tx, using, { ...inputFor(receiptSaleId), clock }),
  );
}

/** A spied filing's calls, with the third argument the fake's own signature leaves out. */
function filings(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls as [Transaction, SaleForFiscalRecord, unknown][];
}

async function saleRow(id: SaleId) {
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, id));
  return row!;
}

/** Everything a swap writes: sales, each series' last number, fiscal records and links. */
async function written() {
  const lastNumber = async (series: SeriesId) =>
    (
      await suite.db
        .select({ last: sql<number>`coalesce(max(${sales.invoiceNumber}), 0)` })
        .from(sales)
        .where(eq(sales.seriesId, series))
    )[0]!.last;
  const count = (table: string) =>
    suite.db.all<{ n: number }>(sql.raw(`select count(*) as n from ${table}`))[0]!.n;
  return {
    sales: count("sales"),
    standard: await lastNumber(seriesId),
    full: await lastNumber(fullSeriesId),
    corrective: await lastNumber(rectSeriesId),
    records: count("fake_fiscal_records"),
    reissues: count("sale_reissues"),
  };
}

async function expectRefused(
  saleId: SaleId,
  reason: ReissueRefusal,
  using: FakeFiscalBackend = backend,
) {
  const before = await written();
  // A refusal after the writes rolls them back too, so the counts alone cannot tell; spies are
  // not rolled back, and writing a sale starts with the integrity check.
  const writes = (["checkIntegrity", "recordSale", "recordCredit"] as const)
    .filter((method) => typeof using[method] === "function")
    .map((method) => vi.spyOn(using, method));
  await expect(swap(saleId, using)).rejects.toMatchObject({
    code: "sale.reissue_not_admitted",
    params: { saleId, reason },
  });
  expect(await written()).toEqual(before);
  for (const write of writes) expect(write).not.toHaveBeenCalled();
}

it("credits what §4's receipt stands at on the receipt series, then issues the full invoice for it", async () => {
  const receipt = await sell();
  const [beer] = await lineIdsOf(receipt);
  await giveBack(seat, receipt, "3.00", [beer!]);
  const credits = vi.spyOn(backend, "recordCredit");
  const files = vi.spyOn(backend, "recordSale");

  const { creditSaleId, invoiceSaleId } = await swap(receipt);

  const credit = await saleRow(creditSaleId);
  expect(credit).toMatchObject({
    seriesId,
    total: -600,
    vatBreakdown: [{ rate: "10.00", base: "-5.45", tax: "-0.55" }],
    creditsSaleId: receipt,
    correctsSaleId: null,
    replacesOriginal: false,
    supplyDay: "2026-09-30",
    counterpartyTaxId: null,
    counterpartyAddress: null,
    taxpayerDomicile: null,
    operatorId: personId,
    receiptGuestCount: 2,
    receiptDepartmentId: null,
    receiptTradingName: "Bar Sol",
    receiptPrintsTradingName: true,
    workingOrderId: null,
  });
  const invoice = await saleRow(invoiceSaleId);
  expect(invoice).toMatchObject({
    seriesId: fullSeriesId,
    invoiceNumber: 1,
    total: 600,
    vatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }],
    creditsSaleId: null,
    correctsSaleId: null,
    supplyDay: "2026-09-30",
    counterpartyTaxId: "12345678Z",
    counterpartyLegalName: "Acme SL",
    counterpartyCountryCode: "ES",
    counterpartyAddress: acmeAddress,
    taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid",
    operatorId: personId,
    receiptGuestCount: 2,
    receiptTradingName: "Bar Sol",
    receiptPrintsTradingName: true,
  });
  expect(credit.invoiceNumber).toBe(2);
  expect(credit.issuedAt).toBe("2026-10-02T08:30:00.000Z");
  expect(invoice.issuedAt).toBe(credit.issuedAt);
  expect(invoice.issuedOffsetMinutes).toBe(credit.issuedOffsetMinutes);

  const creditLines = await suite.db
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, creditSaleId));
  expect(creditLines).toEqual([
    expect.objectContaining({
      lineNo: 1,
      name: "Beer",
      quantity: -1000,
      lineTotal: 0,
      lineGross: 0,
      listGross: -300,
      correctsLineId: null,
    }),
    expect.objectContaining({
      lineNo: 2,
      name: "Chips",
      quantity: -2000,
      lineTotal: -545,
      lineGross: -600,
      listGross: -600,
      listUnitPriceGross: 300,
      unitPrice: 273,
      productId: "product-chips",
      correctsLineId: null,
    }),
  ]);
  const invoiceLines = await suite.db
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, invoiceSaleId));
  expect(invoiceLines).toEqual([
    expect.objectContaining({
      lineNo: 1,
      name: "Beer",
      quantity: 1000,
      lineTotal: 0,
      lineGross: 0,
      listGross: 300,
      correctsLineId: null,
    }),
    expect.objectContaining({
      lineNo: 2,
      name: "Chips",
      quantity: 2000,
      lineTotal: 545,
      lineGross: 600,
      correctsLineId: null,
    }),
  ]);

  expect(
    await suite.db.select().from(saleReissues).where(eq(saleReissues.originalSaleId, receipt)),
  ).toEqual([expect.objectContaining({ creditSaleId, invoiceSaleId, originalSaleId: receipt })]);
  expect(
    await suite.db.select().from(sales).innerJoin(tenders, eq(tenders.saleId, sales.id)),
  ).toHaveLength(1);

  expect(credits).toHaveBeenCalledTimes(1);
  const [, filedCredit, creditOf] = filings(credits)[0]!;
  expect(filedCredit).toMatchObject({
    saleId: creditSaleId,
    seriesId,
    total: "-6.00",
    vatBreakdown: [{ rate: "10.00", base: "-5.45", tax: "-0.55" }],
    counterparty: null,
  });
  expect(creditOf).toEqual({ creditedSaleId: receipt, operationDate: "2026-09-30" });
  const filedInvoice = files.mock.calls
    .map((call) => call[1])
    .find((sale: SaleForFiscalRecord) => sale.saleId === invoiceSaleId)!;
  expect(filedInvoice).toMatchObject({
    total: "6.00",
    counterparty: acme,
    issuedAt: filedCredit.issuedAt,
  });
  expect(filings(files).find((call) => call[1].saleId === invoiceSaleId)![2]).toEqual({
    operationDate: "2026-09-30",
  });
});

it("credits a divided set menu's parts negated, on a receipt that kept no receipt facts", async () => {
  const receipt = await sell({
    receipt: undefined,
    total: "14.00",
    vatBreakdown: [
      { rate: decimal("10.00"), base: decimal("3.25"), tax: decimal("0.33") },
      { rate: decimal("21.00"), base: decimal("8.61"), tax: decimal("1.81") },
    ],
    lines: [
      {
        lineNo: 1,
        name: "Takeaway menu",
        descriptions: { "es-ES": "Takeaway menu" },
        quantity: "1",
        unitPrice: "0.00",
        vatRate: "21.00",
        lineTotal: "0.00",
        lineGross: "0.00",
        setMenuRole: "set_menu",
        setMenuPart: decimal("-14.00"),
      },
      {
        lineNo: 2,
        name: "Soup",
        descriptions: { "es-ES": "Soup" },
        quantity: "1",
        unitPrice: "3.25",
        vatRate: "10.00",
        lineTotal: "3.25",
        lineGross: "3.58",
        setMenuRole: "dish",
        setMenuPart: decimal("3.58"),
      },
      {
        lineNo: 3,
        name: "Burger",
        descriptions: { "es-ES": "Burger" },
        quantity: "1",
        unitPrice: "8.61",
        vatRate: "21.00",
        lineTotal: "8.61",
        lineGross: "10.42",
        setMenuRole: "dish",
        setMenuPart: decimal("10.42"),
      },
    ],
  });

  const { creditSaleId, invoiceSaleId } = await swap(receipt);

  const parts = async (saleId: SaleId) =>
    (
      await suite.db
        .select({
          lineNo: saleLines.lineNo,
          setMenuPart: saleLines.setMenuPart,
          lineGross: saleLines.lineGross,
        })
        .from(saleLines)
        .where(eq(saleLines.saleId, saleId))
        .orderBy(saleLines.lineNo)
    ).map((row) => [row.lineNo, row.setMenuPart, row.lineGross]);
  expect(await parts(creditSaleId)).toEqual([
    [1, 1400, 0],
    [2, -358, -358],
    [3, -1042, -1042],
  ]);
  expect(await parts(invoiceSaleId)).toEqual([
    [1, -1400, 0],
    [2, 358, 358],
    [3, 1042, 1042],
  ]);
  for (const id of [creditSaleId, invoiceSaleId]) {
    expect(await saleRow(id)).toMatchObject({
      receiptGuestCount: null,
      receiptTradingName: null,
      receiptPrintsTradingName: null,
    });
  }
});

it("keeps a 0.00 VAT group a free line still stands at, on the credit and the full invoice", async () => {
  const receipt = await sell({
    lines: [...beerAndChips(), FREE_BREAD],
  });
  const [beer] = await lineIdsOf(receipt);
  await giveBack(seat, receipt, "3.00", [beer!]);

  const { creditSaleId, invoiceSaleId } = await swap(receipt);

  expect((await saleRow(creditSaleId)).vatBreakdown).toEqual([
    { rate: "10.00", base: "-5.45", tax: "-0.55" },
    { rate: "21.00", base: "0.00", tax: "0.00" },
  ]);
  expect((await saleRow(invoiceSaleId)).vatBreakdown).toEqual([
    { rate: "10.00", base: "5.45", tax: "0.55" },
    { rate: "21.00", base: "0.00", tax: "0.00" },
  ]);
  expect(await suite.db.select().from(saleReissues)).toEqual([
    expect.objectContaining({ originalSaleId: receipt, creditSaleId, invoiceSaleId }),
  ]);
});

it("files no sale day on either document when the swap is on the receipt's own day", async () => {
  const receipt = await sell();
  const credits = vi.spyOn(backend, "recordCredit");

  const { creditSaleId, invoiceSaleId } = await swap(
    receipt,
    backend,
    clockAt("2026-09-30T18:00:00Z", 120),
  );

  expect((await saleRow(creditSaleId)).supplyDay).toBeNull();
  expect((await saleRow(invoiceSaleId)).supplyDay).toBeNull();
  expect(filings(credits)[0]![2]).toEqual({ creditedSaleId: receipt });
});

it("issues both documents at one reading of its clock, though later readings cross midnight", async () => {
  const receipt = await sell();
  // Madrid's 23:59:59 on 30 September, then 00:00:01 on 1 October.
  const readings = ["2026-09-30T21:59:59Z", "2026-09-30T22:00:01Z"];
  let read = 0;
  const crossing: TrustedClock = {
    ...swapClock,
    now: () => ({ ...swapClock.now(), instant: new Date(readings[Math.min(read++, 1)]!) }),
  };

  const { creditSaleId, invoiceSaleId } = await swap(receipt, backend, crossing);

  const credit = await saleRow(creditSaleId);
  const invoice = await saleRow(invoiceSaleId);
  expect([credit.issuedAt, credit.issuedOffsetMinutes, credit.supplyDay]).toEqual([
    "2026-09-30T21:59:59.000Z",
    120,
    null,
  ]);
  expect([invoice.issuedAt, invoice.issuedOffsetMinutes, invoice.supplyDay]).toEqual([
    credit.issuedAt,
    credit.issuedOffsetMinutes,
    credit.supplyDay,
  ]);
  expect(read).toBe(1);
});

it("previews and saves an extra under its line refunded whole, which stays at 0.00", async () => {
  const extra = (lineNo: number, name: string, parentLineNo: number): RecordSaleLine => ({
    lineNo,
    name,
    descriptions: { "es-ES": name },
    quantity: "1",
    unitPrice: "0.50",
    vatRate: "10.00",
    lineTotal: "0.50",
    lineGross: "0.55",
    parentLineNo,
  });
  const receipt = await sell({
    total: "10.10",
    lines: [...beerAndChips(), extra(3, "Lemon", 1), extra(4, "Ketchup", 2)],
  });
  const [beer] = await lineIdsOf(receipt);
  await giveBack(seat, receipt, "3.00", [beer!]);

  const { standing } = await withTransaction(suite.db, (tx) =>
    previewReissue(tx, backend, receipt),
  );
  const { invoiceSaleId } = await swap(receipt);

  const saved = await suite.db
    .select({ id: saleLines.id, lineNo: saleLines.lineNo, parentLineId: saleLines.parentLineId })
    .from(saleLines)
    .where(eq(saleLines.saleId, invoiceSaleId))
    .orderBy(saleLines.lineNo);
  const lineNoOf = new Map(saved.map((row) => [row.id, row.lineNo]));
  const savedParents = saved.map((row) => [
    row.lineNo,
    row.parentLineId === null ? null : lineNoOf.get(row.parentLineId),
  ]);
  expect(standing.lines.map((line) => [line.lineNo, line.parentLineNo, line.lineGross])).toEqual([
    [1, null, "0.00"],
    [2, null, "6.00"],
    [3, 1, "0.55"],
    [4, 2, "0.55"],
  ]);
  expect(savedParents).toEqual(standing.lines.map((line) => [line.lineNo, line.parentLineNo]));
});

it("previews the standing it would credit and writes nothing", async () => {
  const receipt = await sell();
  const before = await written();

  const { standing } = await withTransaction(suite.db, (tx) =>
    previewReissue(tx, backend, receipt),
  );

  expect(standing).toMatchObject({ standsAs: receipt, total: "9.00" });
  expect(await written()).toEqual(before);
});

it("records the swap of a replaced receipt against the receipt, crediting its replacement", async () => {
  const receipt = await sell();
  const { saleId: replacement } = await withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      origin: deviceOrigin(deviceId),
      operationDescription: "Sale on premises",
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: receipt,
      authz: { sessionId },
      clock: refundClock,
    }),
  );
  const credits = vi.spyOn(backend, "recordCredit");

  const { creditSaleId, invoiceSaleId } = await swap(replacement);

  expect((await saleRow(creditSaleId)).creditsSaleId).toBe(receipt);
  expect((await saleRow(creditSaleId)).total).toBe(-900);
  expect(filings(credits)[0]![2]).toMatchObject({ creditedSaleId: replacement });
  expect(await suite.db.select().from(saleReissues)).toEqual([
    expect.objectContaining({ originalSaleId: receipt, creditSaleId, invoiceSaleId }),
  ]);
});

it("refuses a sale that does not exist with sale.not_found", async () => {
  const missing = brandSaleId(newId());
  const before = await written();
  await expect(swap(missing)).rejects.toMatchObject({
    code: "sale.not_found",
    params: { saleId: missing },
  });
  expect(await written()).toEqual(before);
});

it("refuses a credit", async () => {
  const receipt = await sell();
  const { creditSaleId } = await swap(receipt);
  await expectRefused(creditSaleId, "is_credit");
});

it("refuses a credit's replacement as a credit", async () => {
  const receipt = await sell();
  const { creditSaleId } = await swap(receipt);
  const { saleId: replacement } = await withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      origin: deviceOrigin(deviceId),
      operationDescription: "Sale on premises",
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: creditSaleId,
      authz: { sessionId },
      clock: refundClock,
    }),
  );
  await expectRefused(replacement, "is_credit");
});

it("refuses a full invoice, a sale naming a customer", async () => {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: fullSeriesId,
      counterparty: acme,
      recipientAddress: acmeAddress,
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "9.00",
      lines: beerAndChips(),
      settlement: { kind: "deferred" },
      clock: saleClock,
    }),
  );
  await expectRefused(saleId, "not_simplified");
});

it("refuses a corrective by differences", async () => {
  const receipt = await sell();
  const [beer] = await lineIdsOf(receipt);
  const { correctionId: correction } = await giveBack(seat, receipt, "3.00", [beer!]);
  await expectRefused(correction, "not_simplified");
});

it("refuses a receipt numbered in a series that is not the receipt series", async () => {
  const stray = await seedBareSale(
    suite.db,
    { deviceId, nodeId, seriesId: fullSeriesId },
    { total: "9.00" },
  );
  await expectRefused(stray, "not_simplified");
});

it("refuses a voided receipt", async () => {
  const receipt = await sell();
  await suite.db.insert(saleVoids).values({
    saleId: receipt,
    reason: "Rung by mistake",
    voidedAt: saleClock.now().instant.toISOString(),
    voidedBy: personId,
  });
  await expectRefused(receipt, "voided");
});

it("refuses a receipt whose replacement is voided", async () => {
  const receipt = await sell();
  const { saleId: replacement } = await withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      origin: deviceOrigin(deviceId),
      operationDescription: "Sale on premises",
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: receipt,
      authz: { sessionId },
      clock: refundClock,
    }),
  );
  await suite.db.insert(saleVoids).values({
    saleId: replacement,
    reason: "Rung by mistake",
    voidedAt: refundClock.now().instant.toISOString(),
    voidedBy: personId,
  });
  await expectRefused(receipt, "voided");
});

it("refuses a receipt already made a full invoice, through the receipt or its full invoice", async () => {
  const receipt = await sell();
  const { invoiceSaleId } = await swap(receipt);
  await expectRefused(receipt, "already_reissued");
  await expectRefused(invoiceSaleId, "not_simplified");
});

it("names the full invoice already made when it refuses a receipt as already_reissued", async () => {
  const receipt = await sell();
  const { invoiceSaleId } = await swap(receipt);
  const named = { saleId: receipt, reason: "already_reissued", invoiceSaleId };
  await expect(swap(receipt)).rejects.toMatchObject({ params: named });
  await expect(
    withTransaction(suite.db, (tx) => previewReissue(tx, backend, receipt)),
  ).rejects.toMatchObject({ params: named });
});

async function openCorrectionOn(saleId: SaleId) {
  await suite.db.insert(invoiceCorrections).values({
    originalSaleId: saleId,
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

it("refuses a receipt with an open correction", async () => {
  const receipt = await sell();
  await openCorrectionOn(receipt);
  await expectRefused(receipt, "correction_open");
});

it("refuses a receipt whose replacement has an open correction", async () => {
  const receipt = await sell();
  const { saleId: replacement } = await withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      origin: deviceOrigin(deviceId),
      operationDescription: "Sale on premises",
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: receipt,
      authz: { sessionId },
      clock: refundClock,
    }),
  );
  await openCorrectionOn(replacement);
  await expectRefused(receipt, "correction_open");
});

it("does not count a discarded correction as open", async () => {
  const receipt = await sell();
  await openCorrectionOn(receipt);
  await suite.db
    .update(invoiceCorrections)
    .set({ state: "discarded", endedAt: new Date().toISOString(), endedBy: personId })
    .where(eq(invoiceCorrections.originalSaleId, receipt));
  await expect(swap(receipt)).resolves.toMatchObject({ creditSaleId: expect.any(String) });
});

async function tenderOf(saleId: SaleId) {
  const [row] = await suite.db.select().from(tenders).where(eq(tenders.saleId, saleId));
  return row!;
}

function refundRow(state: "pending" | "completed") {
  return {
    submissionId: newId(),
    fingerprint: "refund",
    appliedAmount: 300,
    reason: "Goodwill",
    authorizedBy: personId,
    requestedBy: personId,
    source: "operator_script" as const,
    nodeId,
    method: "cash" as const,
    state,
    ...(state === "completed" ? { completedAt: new Date().toISOString() } : {}),
  };
}

it("refuses a receipt with a refund of one of its tenders still pending", async () => {
  const receipt = await sell();
  const tender = await tenderOf(receipt);
  await suite.db
    .insert(refunds)
    .values({ ...refundRow("pending"), saleId: receipt, tenderId: tender.id });
  await expectRefused(receipt, "refund_pending");
});

it("refuses a receipt with a refund of the bill payment one of its tenders came from still pending", async () => {
  const receipt = await sell({ settlement: { kind: "deferred" } });
  const order = await seedWorkingOrder(suite.db, {
    status: "open",
    openedAt: saleClock.now().instant.toISOString(),
  });
  const [payment] = await suite.db
    .insert(billPayments)
    .values({
      workingOrderId: order.id,
      submissionId: newId(),
      fingerprint: "f",
      kind: "contribution",
      method: "cash",
      applied: 900,
      tendered: 900,
      state: "received",
      requestedBy: personId,
      source: "device",
      deviceId,
      receivedAt: saleClock.now().instant.toISOString(),
    })
    .returning({ id: billPayments.id });
  await withTransaction(suite.db, (tx) =>
    settleSale(tx, {
      saleId: receipt,
      tenders: [
        {
          method: "cash",
          amount: "9.00",
          tipAmount: "0",
          settledAt: saleClock.now().instant,
          billPaymentId: payment!.id,
        },
      ],
    }),
  );
  await suite.db.insert(refunds).values({ ...refundRow("pending"), billPaymentId: payment!.id });
  await expectRefused(receipt, "refund_pending");
});

it("does not count a completed refund as pending", async () => {
  const receipt = await sell();
  const tender = await tenderOf(receipt);
  await suite.db
    .insert(refunds)
    .values({ ...refundRow("completed"), saleId: receipt, tenderId: tender.id });
  await expect(swap(receipt)).resolves.toMatchObject({ creditSaleId: expect.any(String) });
});

/** A payment on account of 30.00 at 10%: 27.27 + 2.73, on its receipt's line 3. */
function sellAdvance(): Promise<SaleId> {
  return sell({
    total: "30.00",
    lines: [
      {
        lineNo: 3,
        name: "Payment on account",
        descriptions: { "es-ES": "Payment on account" },
        quantity: "1",
        unitPrice: "27.27",
        vatRate: "10.00",
        lineTotal: "27.27",
        lineGross: "30.00",
        advanceRole: "payment_on_account",
      },
    ],
  });
}

/** The table's invoice for 120.00 of food on `workingOrderId`, taking `advance` off: 90.00. */
function sellBillTakingOff(advance: SaleId, billId: string): Promise<SaleId> {
  return sell({
    total: "90.00",
    workingOrderId: brandWorkingOrderId(billId),
    lines: [
      {
        lineNo: 1,
        name: "Paella",
        descriptions: { "es-ES": "Paella" },
        quantity: "1",
        unitPrice: "109.09",
        vatRate: "10.00",
        lineTotal: "109.09",
        lineGross: "120.00",
      },
      {
        lineNo: 2,
        name: "Payment on account",
        descriptions: { "es-ES": "Payment on account" },
        quantity: "1",
        unitPrice: "-27.27",
        vatRate: "10.00",
        lineTotal: "-27.27",
        lineGross: "-30.00",
        advanceRole: "deduction",
        deductsSaleId: advance,
      },
    ],
  });
}

it("makes an advance no invoice has taken off a full invoice, keeping its role on both lines", async () => {
  const advance = await sellAdvance();

  const { creditSaleId, invoiceSaleId } = await swap(advance);

  expect(await saleRow(creditSaleId)).toMatchObject({
    total: -3000,
    vatBreakdown: [{ rate: "10.00", base: "-27.27", tax: "-2.73" }],
    creditsSaleId: advance,
  });
  expect(await saleRow(invoiceSaleId)).toMatchObject({
    seriesId: fullSeriesId,
    total: 3000,
    vatBreakdown: [{ rate: "10.00", base: "27.27", tax: "2.73" }],
    counterpartyTaxId: "12345678Z",
  });
  const lines = (saleId: SaleId) =>
    suite.db
      .select({
        lineNo: saleLines.lineNo,
        lineTotal: saleLines.lineTotal,
        lineGross: saleLines.lineGross,
        advanceRole: saleLines.advanceRole,
        deductsSaleId: saleLines.deductsSaleId,
      })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId));
  expect(await lines(creditSaleId)).toEqual([
    {
      lineNo: 3,
      lineTotal: -2727,
      lineGross: -3000,
      advanceRole: "payment_on_account",
      deductsSaleId: null,
    },
  ]);
  expect(await lines(invoiceSaleId)).toEqual([
    {
      lineNo: 3,
      lineTotal: 2727,
      lineGross: 3000,
      advanceRole: "payment_on_account",
      deductsSaleId: null,
    },
  ]);
});

it("refuses an advance a printed bill took off as advance_taken_off", async () => {
  const advance = await sellAdvance();
  const bill = await seedWorkingOrder(suite.db, { status: "placed" });
  await sellBillTakingOff(advance, bill.id);
  await expectRefused(advance, "advance_taken_off");
});

it("refuses a replaced advance whose bill took off the original receipt as advance_taken_off", async () => {
  const advance = await sellAdvance();
  const { saleId: replacement } = await withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      origin: deviceOrigin(deviceId),
      operationDescription: "Sale on premises",
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: advance,
      authz: { sessionId },
      clock: refundClock,
    }),
  );
  const bill = await seedWorkingOrder(suite.db, { status: "placed" });
  await sellBillTakingOff(advance, bill.id);
  await expectRefused(advance, "advance_taken_off");
  await expectRefused(replacement, "advance_taken_off");
});

it("refuses an advance whose bill took it off and was reopened, not yet reprinted, as advance_taken_off", async () => {
  const advance = await sellAdvance();
  const bill = await seedWorkingOrder(suite.db, { status: "placed" });
  const abandoned = await sellBillTakingOff(advance, bill.id);
  await giveBack(seat, abandoned, "90.00");
  const reopened = await seedWorkingOrder(suite.db, { status: "open" });
  await suite.db
    .update(workingOrders)
    .set({ reopenedFrom: bill.id })
    .where(eq(workingOrders.id, reopened.id));
  await expectRefused(advance, "advance_taken_off");
});

/** A dish line, at 10% unless `vatRate` says otherwise. */
function dish(
  lineNo: number,
  name: string,
  gross: string,
  base: string,
  vatRate = "10.00",
): RecordSaleLine {
  return {
    lineNo,
    name,
    descriptions: { "es-ES": name },
    quantity: "1",
    unitPrice: base,
    vatRate,
    lineTotal: base,
    lineGross: gross,
  };
}

/** A line taking `advance` off, as `deductAdvances` (apps/server/src/advance-deduction.ts)
 * stores it: negative gross and base, at the advance's rate. */
function deduction(
  lineNo: number,
  advance: SaleId,
  gross: string,
  base: string,
  vatRate = "10.00",
): RecordSaleLine {
  return {
    lineNo,
    name: "Payment on account",
    descriptions: { "es-ES": "Payment on account" },
    quantity: "1",
    unitPrice: base,
    vatRate,
    lineTotal: base,
    lineGross: gross,
    advanceRole: "deduction",
    deductsSaleId: advance,
  };
}

function storedLines(saleId: SaleId) {
  return suite.db
    .select({
      lineNo: saleLines.lineNo,
      lineTotal: saleLines.lineTotal,
      lineGross: saleLines.lineGross,
      advanceRole: saleLines.advanceRole,
      deductsSaleId: saleLines.deductsSaleId,
    })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
}

const baseSum = (lines: { lineTotal: number }[]) =>
  lines.reduce((sum, line) => sum + line.lineTotal, 0);

it("makes a receipt that took a 30.00 advance off a full invoice, repeating its deduction line as filed", async () => {
  const advance = await sellAdvance();
  const bill = await seedWorkingOrder(suite.db, { status: "placed" });
  const receipt = await sellBillTakingOff(advance, bill.id);
  expect(await saleRow(receipt)).toMatchObject({
    total: 9000,
    vatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
  });

  const { creditSaleId, invoiceSaleId } = await swap(receipt);

  expect(await saleRow(creditSaleId)).toMatchObject({
    total: -9000,
    vatBreakdown: [{ rate: "10.00", base: "-81.82", tax: "-8.18" }],
    creditsSaleId: receipt,
  });
  const creditLines = await storedLines(creditSaleId);
  expect(creditLines).toEqual([
    { lineNo: 1, lineTotal: -10909, lineGross: -12000, advanceRole: null, deductsSaleId: null },
    {
      lineNo: 2,
      lineTotal: 2727,
      lineGross: 3000,
      advanceRole: "deduction",
      deductsSaleId: advance,
    },
  ]);
  expect(baseSum(creditLines)).toBe(-8182);

  expect(await saleRow(invoiceSaleId)).toMatchObject({
    seriesId: fullSeriesId,
    total: 9000,
    vatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
    counterpartyTaxId: "12345678Z",
  });
  const invoiceLines = await storedLines(invoiceSaleId);
  expect(invoiceLines).toEqual([
    { lineNo: 1, lineTotal: 10909, lineGross: 12000, advanceRole: null, deductsSaleId: null },
    {
      lineNo: 2,
      lineTotal: -2727,
      lineGross: -3000,
      advanceRole: "deduction",
      deductsSaleId: advance,
    },
  ]);
  expect(baseSum(invoiceLines)).toBe(8182);
});

it("charges a dish given back on before the swap what is left of it, the deduction line as filed", async () => {
  const advance = await sellAdvance();
  const receipt = await sell({
    total: "90.00",
    lines: [
      dish(1, "Paella", "80.00", "72.73"),
      dish(2, "Wine", "40.00", "36.36"),
      deduction(3, advance, "-30.00", "-27.27"),
    ],
  });
  const [paella] = await lineIdsOf(receipt);
  await giveBack(seat, receipt, "20.00", [paella!]);

  const { creditSaleId, invoiceSaleId } = await swap(receipt);

  expect(await saleRow(invoiceSaleId)).toMatchObject({
    total: 7000,
    vatBreakdown: [{ rate: "10.00", base: "63.64", tax: "6.36" }],
  });
  const invoiceLines = await storedLines(invoiceSaleId);
  expect(invoiceLines).toEqual([
    expect.objectContaining({ lineNo: 1, lineGross: 6000, advanceRole: null }),
    expect.objectContaining({ lineNo: 2, lineGross: 4000, advanceRole: null }),
    {
      lineNo: 3,
      lineTotal: -2727,
      lineGross: -3000,
      advanceRole: "deduction",
      deductsSaleId: advance,
    },
  ]);
  expect(baseSum(invoiceLines)).toBe(6364);
  expect(await saleRow(creditSaleId)).toMatchObject({
    total: -7000,
    vatBreakdown: [{ rate: "10.00", base: "-63.64", tax: "-6.36" }],
  });
  expect(baseSum(await storedLines(creditSaleId))).toBe(-6364);
});

it("repeats each deduction line of a receipt that took two advances off, each naming its own", async () => {
  const first = await sellAdvance();
  const second = await sellAdvance();
  const receipt = await sell({
    total: "60.00",
    vatBreakdown: [{ rate: decimal("10.00"), base: decimal("54.55"), tax: decimal("5.45") }],
    lines: [
      dish(1, "Paella", "120.00", "109.09"),
      deduction(2, first, "-30.00", "-27.27"),
      deduction(3, second, "-30.00", "-27.27"),
    ],
  });

  const { creditSaleId, invoiceSaleId } = await swap(receipt);

  expect(await storedLines(invoiceSaleId)).toEqual([
    { lineNo: 1, lineTotal: 10909, lineGross: 12000, advanceRole: null, deductsSaleId: null },
    {
      lineNo: 2,
      lineTotal: -2727,
      lineGross: -3000,
      advanceRole: "deduction",
      deductsSaleId: first,
    },
    {
      lineNo: 3,
      lineTotal: -2727,
      lineGross: -3000,
      advanceRole: "deduction",
      deductsSaleId: second,
    },
  ]);
  expect(await storedLines(creditSaleId)).toEqual([
    { lineNo: 1, lineTotal: -10909, lineGross: -12000, advanceRole: null, deductsSaleId: null },
    { lineNo: 2, lineTotal: 2727, lineGross: 3000, advanceRole: "deduction", deductsSaleId: first },
    {
      lineNo: 3,
      lineTotal: 2727,
      lineGross: 3000,
      advanceRole: "deduction",
      deductsSaleId: second,
    },
  ]);
  expect(await saleRow(invoiceSaleId)).toMatchObject({
    total: 6000,
    vatBreakdown: [{ rate: "10.00", base: "54.55", tax: "5.45" }],
  });
});

it("repeats a deduction line whose base the sign rule adjusted, its bases summing to the filed 0.04", async () => {
  const advance = await sellAdvance();
  // deductAdvances' example 6: 30.05 less a 30.00 advance files 0.04 and 0.01, the deduction
  // line taking -27.28 rather than the advance's own -27.27.
  const receipt = await sell({
    total: "0.05",
    vatBreakdown: [{ rate: decimal("10.00"), base: decimal("0.04"), tax: decimal("0.01") }],
    lines: [dish(1, "Paella", "30.05", "27.32"), deduction(2, advance, "-30.00", "-27.28")],
  });

  const { creditSaleId, invoiceSaleId } = await swap(receipt);

  const invoiceLines = await storedLines(invoiceSaleId);
  expect(invoiceLines).toEqual([
    { lineNo: 1, lineTotal: 2732, lineGross: 3005, advanceRole: null, deductsSaleId: null },
    {
      lineNo: 2,
      lineTotal: -2728,
      lineGross: -3000,
      advanceRole: "deduction",
      deductsSaleId: advance,
    },
  ]);
  expect(baseSum(invoiceLines)).toBe(4);
  expect(await saleRow(invoiceSaleId)).toMatchObject({
    total: 5,
    vatBreakdown: [{ rate: "10.00", base: "0.04", tax: "0.01" }],
  });
  expect(baseSum(await storedLines(creditSaleId))).toBe(-4);
});

it("files on the full invoice the negative group of an advance at a rate no dish has, and the positive one on the credit", async () => {
  const advance = await sell({
    total: "30.00",
    lines: [
      {
        lineNo: 1,
        name: "Payment on account",
        descriptions: { "es-ES": "Payment on account" },
        quantity: "1",
        unitPrice: "24.79",
        vatRate: "21.00",
        lineTotal: "24.79",
        lineGross: "30.00",
        advanceRole: "payment_on_account",
      },
    ],
  });
  const receipt = await sell({
    total: "90.00",
    vatBreakdown: [
      { rate: decimal("10.00"), base: decimal("109.09"), tax: decimal("10.91") },
      { rate: decimal("21.00"), base: decimal("-24.79"), tax: decimal("-5.21") },
    ],
    lines: [
      dish(1, "Paella", "120.00", "109.09"),
      deduction(2, advance, "-30.00", "-24.79", "21.00"),
    ],
  });

  const { creditSaleId, invoiceSaleId } = await swap(receipt);

  expect(await saleRow(invoiceSaleId)).toMatchObject({
    total: 9000,
    vatBreakdown: [
      { rate: "10.00", base: "109.09", tax: "10.91" },
      { rate: "21.00", base: "-24.79", tax: "-5.21" },
    ],
  });
  expect(await saleRow(creditSaleId)).toMatchObject({
    total: -9000,
    vatBreakdown: [
      { rate: "10.00", base: "-109.09", tax: "-10.91" },
      { rate: "21.00", base: "24.79", tax: "5.21" },
    ],
  });
  expect(await storedLines(invoiceSaleId)).toEqual([
    { lineNo: 1, lineTotal: 10909, lineGross: 12000, advanceRole: null, deductsSaleId: null },
    {
      lineNo: 2,
      lineTotal: -2479,
      lineGross: -3000,
      advanceRole: "deduction",
      deductsSaleId: advance,
    },
  ]);
});

it("leaves a whole credit of a receipt that took an advance off and was given back on reading no deduction line", async () => {
  const advance = await sellAdvance();
  const bill = await seedWorkingOrder(suite.db, { status: "placed" });
  const receipt = await sellBillTakingOff(advance, bill.id);
  await giveBack(seat, receipt, "20.00");

  const credit = await withTransaction(suite.db, (tx) => standingCredit(tx, receipt));

  expect(credit.total).toBe("-70.00");
  expect(
    credit.lines.map((line) => [line.lineNo, line.lineGross, line.advanceRole ?? null]),
  ).toEqual([[1, "-70.00", null]]);
});

it("makes a receipt nobody has paid yet a full invoice, writing no settlement", async () => {
  const receipt = await sell({ settlement: { kind: "deferred" } });

  const { creditSaleId, invoiceSaleId } = await swap(receipt);

  expect(await saleRow(creditSaleId)).toMatchObject({ total: -900 });
  expect(await saleRow(invoiceSaleId)).toMatchObject({ total: 900, counterpartyTaxId: acme.taxId });
  const all = [receipt, creditSaleId, invoiceSaleId];
  expect(await suite.db.select().from(tenders).where(inArray(tenders.saleId, all))).toEqual([]);
  expect(
    await suite.db.select().from(saleSettlements).where(inArray(saleSettlements.saleId, all)),
  ).toEqual([]);
});

it("makes a receipt closed as a deferred payment a full invoice, the debt staying on the receipt", async () => {
  const receipt = await sell({
    settlement: {
      kind: "immediate",
      tenders: [
        { method: "deferred", amount: "9.00", tipAmount: "0", settledAt: saleClock.now().instant },
      ],
    },
  });

  const { creditSaleId, invoiceSaleId } = await swap(receipt);

  expect(await saleRow(creditSaleId)).toMatchObject({
    total: -900,
    vatBreakdown: [{ rate: "10.00", base: "-8.18", tax: "-0.82" }],
    counterpartyTaxId: null,
  });
  expect(await saleRow(invoiceSaleId)).toMatchObject({
    total: 900,
    vatBreakdown: [{ rate: "10.00", base: "8.18", tax: "0.82" }],
    counterpartyTaxId: acme.taxId,
  });
  const paidBy = (saleId: SaleId) =>
    suite.db
      .select({ method: tenders.method, amount: tenders.amount })
      .from(tenders)
      .where(eq(tenders.saleId, saleId));
  const settledBy = (saleId: SaleId) =>
    suite.db.select().from(saleSettlements).where(eq(saleSettlements.saleId, saleId));
  expect(await paidBy(receipt)).toEqual([{ method: "deferred", amount: 900 }]);
  expect(await settledBy(receipt)).toHaveLength(1);
  for (const document of [creditSaleId, invoiceSaleId]) {
    expect(await paidBy(document)).toEqual([]);
    expect(await settledBy(document)).toEqual([]);
  }
});

it("refuses with the regime's reason when it will not admit the credit", async () => {
  const receipt = await sell();
  backend.setCreditAdmission({ eligible: false, reason: "filing_versions_unusable" });
  await expectRefused(receipt, "filing_versions_unusable");
});

it("asks the regime about the receipt's replacement", async () => {
  const receipt = await sell();
  const { saleId: replacement } = await withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      origin: deviceOrigin(deviceId),
      operationDescription: "Sale on premises",
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: receipt,
      authz: { sessionId },
      clock: refundClock,
    }),
  );
  const asked = vi.spyOn(backend, "creditAdmissionFor");
  await swap(receipt);
  expect(asked).toHaveBeenCalledWith(expect.anything(), replacement);
});

it("refuses as unsupported on a regime that files no credits", async () => {
  const receipt = await sell();
  const noAdmission = new FakeFiscalBackend(suite.db);
  Object.defineProperty(noAdmission, "creditAdmissionFor", { value: undefined });
  await expectRefused(receipt, "unsupported", noAdmission);
  const noCredit = new FakeFiscalBackend(suite.db);
  Object.defineProperty(noCredit, "recordCredit", { value: undefined });
  await expectRefused(receipt, "unsupported", noCredit);
});

it("keeps a divided set menu's dishes given back whole at 0.00 with their 0.00 share, filing no group they emptied", async () => {
  const receipt = await sell(dividedSetMenuAndBeer());
  await giveBackSetMenuDishes(seat, receipt, await lineIdsOf(receipt));
  const files = vi.spyOn(backend, "recordSale");

  const { invoiceSaleId } = await swap(receipt);

  const saved = await suite.db
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, invoiceSaleId))
    .orderBy(saleLines.lineNo);
  expect(
    saved.map((row) => [
      row.lineNo,
      row.lineGross,
      row.listGross,
      row.setMenuRole,
      row.setMenuPart,
    ]),
  ).toEqual([
    [1, 0, 0, "set_menu", 0],
    [2, 0, 358, "dish", 0],
    [3, 0, 1042, "dish", 0],
    [4, 300, 300, null, null],
  ]);
  // The fake files the credit through its own recordSale, so both documents pass here.
  expect(filings(files).map(([, sale]) => sale.vatBreakdown)).toEqual([
    [{ rate: "10.00", base: "-2.73", tax: "-0.27" }],
    [{ rate: "10.00", base: "2.73", tax: "0.27" }],
  ]);
});

/** A full invoice's corrective series, with every correction admitted as a full invoice's, as
 * Veri*Factu admits a correction of the full invoice a swap issues. */
async function admitFullInvoiceCorrections(): Promise<SeriesId> {
  backend.setCorrectionAdmission({
    eligible: true,
    original: { number: "F-1", issuedAt: "2026-10-02" },
    fullInvoice: true,
  });
  const [row] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "FR", purpose: "full_corrective" })
    .returning({ id: invoiceSeries.id });
  return brandSeriesId(row!.id);
}

function fullCorrection(
  seriesId: SeriesId,
  saleId: SaleId,
  found: { total: Decimal; lines: RecordSaleLine[] },
  extra: Partial<RecordCorrectionInput> = {},
): RecordCorrectionInput {
  return {
    operationDescription: "Sale on premises",
    origin: deviceOrigin(deviceId),
    nodeId,
    seriesId,
    correctsSaleId: saleId,
    fullInvoice: true,
    total: found.total,
    lines: found.lines,
    authz: { sessionId },
    clock: refundClock,
    ...extra,
  };
}

/** Gives `gross` back from the lines `lineIds` of the full invoice `saleId`. */
function giveBackFromFull(seriesId: SeriesId, saleId: SaleId, gross: string, lineIds: string[]) {
  return withTransaction(suite.db, async (tx) => {
    const preview = await previewCorrectionAmounts(
      tx,
      backend,
      saleId,
      nodeId,
      { gross: decimal(gross), lineIds },
      { fullInvoice: true },
    );
    await recordCorrection(
      tx,
      backend,
      fullCorrection(
        seriesId,
        saleId,
        { total: negateDecimal(preview.gross), lines: preview.lines },
        {
          partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
            rate,
            base: negateDecimal(base),
            tax: negateDecimal(tax),
          })),
        },
      ),
    );
  });
}

/** Credits the whole of the full invoice `saleId` at what {@link standingCredit} reads, as Cancel
 * and credit does. */
function creditFullInvoiceWhole(seriesId: SeriesId, saleId: SaleId) {
  return withTransaction(suite.db, async (tx) => {
    const found = await standingCredit(tx, saleId);
    await recordCorrection(
      tx,
      backend,
      fullCorrection(seriesId, saleId, found, { wholeInvoice: true, reason: "other" }),
    );
    return found;
  });
}

it("credits the whole of a full invoice with no 0.00 group at a rate only a dish given back before the swap still stands at", async () => {
  const receipt = await sell({
    total: "14.00",
    lines: [
      dish(1, "Beer", "3.00", "2.48", "21.00"),
      dish(2, "Wine", "5.00", "4.13", "21.00"),
      dish(3, "Chips", "6.00", "5.45"),
    ],
  });
  const [beer] = await lineIdsOf(receipt);
  await giveBack(seat, receipt, "3.00", [beer!]);
  const { invoiceSaleId } = await swap(receipt);
  const fullRect = await admitFullInvoiceCorrections();
  const [, wine] = await lineIdsOf(invoiceSaleId);
  await giveBackFromFull(fullRect, invoiceSaleId, "5.00", [wine!]);
  const files = vi.spyOn(backend, "recordCorrection");

  const credit = await creditFullInvoiceWhole(fullRect, invoiceSaleId);

  expect(credit.lines.map((line) => [line.name, line.vatRate, line.lineGross])).toEqual([
    ["Beer", "21.00", "0.00"],
    ["Chips", "10.00", "-6.00"],
  ]);
  expect(credit.vatBreakdown).toEqual([{ rate: "10.00", base: "-5.45", tax: "-0.55" }]);
  expect(filings(files).map(([, sale]) => sale.vatBreakdown)).toEqual([
    [{ rate: "10.00", base: "-5.45", tax: "-0.55" }],
  ]);
  const left = await withTransaction(suite.db, (tx) =>
    readCorrectableLines(tx, backend, invoiceSaleId, nodeId, { fullInvoice: true }),
  );
  expect(left.map((line) => [line.rate, line.gross, line.left])).toEqual([
    ["21.00", "0.00", "0.00"],
    ["21.00", "5.00", "0.00"],
    ["10.00", "6.00", "0.00"],
  ]);
});

it("credits the whole of a full invoice keeping a divided set menu given back before the swap with its dishes", async () => {
  const receipt = await sell(dividedSetMenuAndBeer());
  await giveBackSetMenuDishes(seat, receipt, await lineIdsOf(receipt));
  const { invoiceSaleId } = await swap(receipt);
  const fullRect = await admitFullInvoiceCorrections();
  const [, , , fullBeer] = await lineIdsOf(invoiceSaleId);
  // Cancel and credit reads `standingCredit` only for an invoice something has corrected.
  await giveBackFromFull(fullRect, invoiceSaleId, "1.00", [fullBeer!]);
  const files = vi.spyOn(backend, "recordCorrection");

  const credit = await creditFullInvoiceWhole(fullRect, invoiceSaleId);

  expect(
    credit.lines.map((line) => [line.lineNo, line.name, line.lineGross, line.setMenuPart]),
  ).toEqual([
    [1, "Takeaway menu", "0.00", "0.00"],
    [2, "Soup", "0.00", "0.00"],
    [3, "Burger", "0.00", "0.00"],
    [4, "Beer", "-2.00", null],
  ]);
  expect(filings(files).map(([, sale]) => sale.vatBreakdown)).toEqual([
    [{ rate: "10.00", base: "-1.82", tax: "-0.18" }],
  ]);
});

it("refuses a receipt that stands at 0.00 while a 0.00 line still stands on it", async () => {
  const receipt = await sell({
    lines: [...beerAndChips(), FREE_BREAD],
  });
  await giveBack(seat, receipt, "9.00");
  const standing = await withTransaction(suite.db, (tx) => readReceiptStanding(tx, receipt));
  expect(standing.total).toBe("0.00");
  expect(standing.lines.map((line) => [line.name, line.lineGross])).toEqual([
    ["Beer", "0.00"],
    ["Chips", "0.00"],
    ["Bread", "0.00"],
  ]);
  await expectRefused(receipt, "nothing_left");
});

/** A receipt for one steak at 10%, 37.00. */
const STEAK: Partial<RecordSaleInput> = {
  total: "37.00",
  lines: [
    {
      lineNo: 1,
      name: "Steak",
      descriptions: { "es-ES": "Steak" },
      quantity: "1",
      unitPrice: "33.64",
      vatRate: "10.00",
      lineTotal: "33.64",
      lineGross: "37.00",
    },
  ],
};

it("refuses a receipt given back by differences to 0.05, whose full invoice would carry no VAT on a base whose VAT rounds to a cent", async () => {
  const receipt = await sell(STEAK);
  await giveBack(seat, receipt, "36.95");
  const standing = await withTransaction(suite.db, (tx) => readReceiptStanding(tx, receipt));
  expect(standing.vatBreakdown).toEqual([{ rate: "10.00", base: "0.05", tax: "0.00" }]);

  await expectRefused(receipt, "left_not_invoiceable");
  await expect(
    withTransaction(suite.db, (tx) => previewReissue(tx, backend, receipt)),
  ).rejects.toMatchObject({ params: { reason: "left_not_invoiceable" } });
});

it("makes a receipt given back to 0.04, whose VAT rounds to none, a full invoice", async () => {
  const receipt = await sell(STEAK);
  await giveBack(seat, receipt, "36.96");

  const { invoiceSaleId } = await swap(receipt);

  expect((await saleRow(invoiceSaleId)).total).toBe(4);
});

it("makes a full invoice of a receipt whose VAT is exactly 10.00 from base times rate, which the record check passes", async () => {
  const receipt = await sell({
    total: "120.00",
    vatBreakdown: [{ rate: decimal("10.00"), base: decimal("100.00"), tax: decimal("20.00") }],
    lines: [dish(1, "Feast", "120.00", "100.00")],
  });

  const { invoiceSaleId } = await swap(receipt);

  expect(await saleRow(invoiceSaleId)).toMatchObject({
    total: 12000,
    vatBreakdown: [{ rate: "10.00", base: "100.00", tax: "20.00" }],
  });
});

it("refuses a receipt given back whole, on its total", async () => {
  const receipt = await sell();
  await giveBack(seat, receipt, "9.00");
  await expectRefused(receipt, "nothing_left");
});

it("gives a second writer on the same receipt already_reissued and no number", async () => {
  const receipt = await sell();
  let held!: () => void;
  let release!: () => void;
  const holding = new Promise<void>((resolve) => {
    held = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = withTransaction(suite.db, async (tx) => {
    const done = await recordReissue(tx, backend, inputFor(receipt));
    held();
    await released;
    return done;
  });
  await holding;
  const second = swap(receipt);
  release();
  const { creditSaleId, invoiceSaleId } = await first;
  const afterFirst = await written();

  await expect(second).rejects.toMatchObject({
    code: "sale.reissue_not_admitted",
    params: { saleId: receipt, reason: "already_reissued", invoiceSaleId },
  });
  expect(await written()).toEqual(afterFirst);
  expect(await suite.db.select().from(saleReissues)).toEqual([
    expect.objectContaining({ creditSaleId, invoiceSaleId }),
  ]);
});

/** Links the receipt to its credit and another full invoice as the swap's full invoice is filed,
 * as a writer the write lock did not hold out would. */
class LinkingBackend extends FakeFiscalBackend {
  otherInvoice: SaleId | undefined;

  override async recordSale(tx: Transaction, sale: SaleForFiscalRecord) {
    const filed = await super.recordSale(tx, sale);
    if (sale.counterparty !== null && this.otherInvoice !== undefined) {
      const [credit] = await tx
        .select({ id: sales.id, creditsSaleId: sales.creditsSaleId })
        .from(sales)
        .where(isNotNull(sales.creditsSaleId));
      await tx.insert(saleReissues).values({
        originalSaleId: credit!.creditsSaleId!,
        creditSaleId: credit!.id,
        invoiceSaleId: this.otherInvoice,
      });
    }
    return filed;
  }
}

it("translates a link refused because the receipt is already linked into already_reissued", async () => {
  const receipt = await sell();
  const linking = new LinkingBackend(suite.db);
  const { saleId: otherInvoice } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, linking, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: fullSeriesId,
      counterparty: acme,
      recipientAddress: acmeAddress,
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "9.00",
      lines: beerAndChips(),
      settlement: { kind: "deferred" },
      clock: saleClock,
    }),
  );
  linking.otherInvoice = otherInvoice;
  await expect(swap(receipt, linking)).rejects.toMatchObject({
    code: "sale.reissue_not_admitted",
    params: { saleId: receipt, reason: "already_reissued", invoiceSaleId: otherInvoice },
  });
});

/** Refuses the next `sale_reissues` row with `link refused`, as the full invoice is filed. */
class RefusingLinkBackend extends FakeFiscalBackend {
  override async recordSale(tx: Transaction, sale: SaleForFiscalRecord) {
    const filed = await super.recordSale(tx, sale);
    if (sale.counterparty !== null) {
      await tx.run(sql`create temp trigger refuse_link before insert on sale_reissues
        begin select raise(abort, 'link refused'); end`);
    }
    return filed;
  }
}

it("rethrows any other refusal of the link unchanged, writing nothing", async () => {
  const receipt = await sell();
  const before = await written();
  await expect(swap(receipt, new RefusingLinkBackend(suite.db))).rejects.toThrow("link refused");
  expect(await written()).toEqual(before);
  await expect(swap(receipt)).resolves.toMatchObject({ creditSaleId: expect.any(String) });
});
