import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addDecimal,
  decimal,
  decimalToCents,
  deviceOrigin,
  negateDecimal,
  seriesId as brandSeriesId,
  sumDecimals,
} from "@waitron/shared";
import type { Decimal, DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type { VatBreakdownLine } from "@waitron/fiscal";
import {
  CORE_MIGRATIONS,
  captureError,
  correctivesOf,
  insertInChunks,
  invoiceSeries,
  saleLines,
  sales,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { and, eq, or, sql } from "drizzle-orm";
import { previewCorrectionAmounts } from "./correction-history.js";
import { recordCorrection } from "./record-correction.js";
import type { RecordCorrectionInput } from "./record-correction.js";
import { recordSale } from "./record-sale.js";
import type { RecordSaleLine } from "./record-sale.js";
import { saleLineRows } from "./sale-line-rows.js";
import { standingCredit } from "./standing-credit.js";
import {
  beerAndChips,
  cashSale,
  clockAt,
  dividedSetMenu,
  dividedSetMenuAndBeer,
  dividedSetMenuSplit,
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

const clock = clockAt("2026-03-01T13:05:00+01:00", 60);

let backend: FakeFiscalBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let rectSeriesId: SeriesId;
let seat: SaleSeat;

beforeEach(async () => {
  let seriesId: SeriesId;
  ({ deviceId, nodeId, seriesId } = await seedTaxpayer(suite.db));
  rectSeriesId = await seedCorrectiveSeries(suite.db, nodeId);
  const till = (await seedDevice(suite.db, {})).deviceId;
  const [person] = await seedPersons(suite.db, {
    displayName: "Supervisor",
    pinHash: hashPin("1234"),
    role: "supervisor",
  });
  const sessionId = (
    await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId: till, personId: person!.id, pin: "1234" }),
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
    saleClock: clock,
    refundClock: clock,
  };
});

async function sell(
  lines: RecordSaleLine[] = beerAndChips(),
  total = "9.00",
  extra: Partial<Parameters<typeof recordSale>[2]> = {},
) {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, { ...cashSale(seat, lines, total), ...extra }),
  );
  return { saleId, ids: (await rowsOf(saleId)).map((row) => row.id) };
}

function rowsOf(saleId: SaleId) {
  return suite.db
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
}

function credit(saleId: SaleId) {
  return withTransaction(suite.db, (tx) => standingCredit(tx, saleId));
}

function wholeCreditInput(
  saleId: SaleId,
  found: Awaited<ReturnType<typeof standingCredit>>,
  overrides: Partial<RecordCorrectionInput> = {},
): RecordCorrectionInput {
  return {
    operationDescription: "Sale on premises",
    origin: deviceOrigin(deviceId),
    nodeId,
    seriesId: rectSeriesId,
    correctsSaleId: saleId,
    wholeInvoice: true,
    total: found.total,
    lines: found.lines,
    authz: { sessionId: seat.sessionId },
    clock,
    ...overrides,
  };
}

function creditWhole(
  saleId: SaleId,
  found: Awaited<ReturnType<typeof standingCredit>>,
  overrides: Partial<RecordCorrectionInput> = {},
) {
  return withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, wholeCreditInput(saleId, found, overrides)),
  );
}

/** What `saleId` and every corrective of it total, and at each rate their base and VAT, in cents. */
async function netOf(saleId: SaleId) {
  const rows = await suite.db
    .select({ total: sales.total, vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(or(eq(sales.id, saleId), correctivesOf(sql`${sales}`, sql`${saleId}`)));
  const byRate = new Map<string, { base: Decimal; tax: Decimal }>();
  for (const group of rows.flatMap((row) => row.vatBreakdown)) {
    const sum = byRate.get(group.rate) ?? { base: decimal("0.00"), tax: decimal("0.00") };
    byRate.set(group.rate, {
      base: addDecimal(sum.base, decimal(group.base)),
      tax: addDecimal(sum.tax, decimal(group.tax)),
    });
  }
  return { total: rows.reduce((sum, row) => sum + row.total, 0), byRate: [...byRate] };
}

function expectNetsToZero(net: Awaited<ReturnType<typeof netOf>>) {
  expect(net.total).toBe(0);
  for (const [, group] of net.byRate) {
    expect(group).toEqual({ base: decimal("0.00"), tax: decimal("0.00") });
  }
}

/** What the lines total at each rate, base and gross. */
function linesByRate(lines: readonly RecordSaleLine[]) {
  const byRate = new Map<string, { base: Decimal; gross: Decimal }>();
  for (const line of lines) {
    const group = byRate.get(line.vatRate) ?? { base: decimal("0.00"), gross: decimal("0.00") };
    byRate.set(line.vatRate, {
      base: addDecimal(group.base, decimal(line.lineTotal)),
      gross: addDecimal(group.gross, decimal(line.lineGross!)),
    });
  }
  return byRate;
}

function expectLinesMatchBreakdown(
  lines: readonly RecordSaleLine[],
  breakdown: readonly VatBreakdownLine[],
) {
  const byRate = linesByRate(lines);
  expect([...byRate.keys()].sort()).toEqual(breakdown.map((group) => group.rate).sort());
  for (const group of breakdown) {
    expect(byRate.get(group.rate)).toEqual({
      base: group.base,
      gross: addDecimal(group.base, group.tax),
    });
  }
}

it("credits an uncorrected receipt exactly as today's credit: each line reversed, the split negated", async () => {
  const { saleId, ids } = await sell();

  const found = await credit(saleId);

  expect(found.total).toBe("-9.00");
  expect(found.vatBreakdown).toEqual([{ rate: "10.00", base: "-8.18", tax: "-0.82" }]);
  expect(
    found.lines.map((line) => [
      line.lineNo,
      line.correctsLineId,
      line.quantity,
      line.lineTotal,
      line.lineGross,
    ]),
  ).toEqual([
    [1, ids[0], "-1.000", "-2.73", "-3.00"],
    [2, ids[1], "-2.000", "-5.45", "-6.00"],
  ]);
  expect(found.lines[1]).toMatchObject({ name: "Chips", productId: "product-chips" });

  await creditWhole(saleId, found);
  expectNetsToZero(await netOf(saleId));
});

it("credits a 9.00 receipt with 3.00 given back at -6.00, 5.45 and 0.55, each line minus what is left of it", async () => {
  const { saleId, ids } = await sell();
  const { preview } = await giveBack(seat, saleId, "3.00");
  const taken = new Map(preview.allocations.map((piece) => [piece.saleLineId, piece.gross]));

  const found = await credit(saleId);

  expect(found.total).toBe("-6.00");
  expect(found.vatBreakdown).toEqual([{ rate: "10.00", base: "-5.45", tax: "-0.55" }]);
  expect(found.lines.map((line) => [line.lineNo, line.correctsLineId, line.lineGross])).toEqual([
    [1, ids[0], negateDecimal(addDecimal(decimal("3.00"), negateDecimal(taken.get(ids[0]!)!)))],
    [2, ids[1], negateDecimal(addDecimal(decimal("6.00"), negateDecimal(taken.get(ids[1]!)!)))],
  ]);
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);

  const { saleId: creditId } = await creditWhole(saleId, found);
  const [row] = await suite.db
    .select({ total: sales.total, vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.id, creditId));
  expect(row).toEqual({
    total: -600,
    vatBreakdown: [{ rate: "10.00", base: "-5.45", tax: "-0.55" }],
  });
  expect((await rowsOf(creditId)).map((line) => line.correctsLineId)).toEqual(ids);
  expectNetsToZero(await netOf(saleId));
});

it("leaves out a line given back whole, and a rate with nothing left", async () => {
  // Beer at 10%, steak at 21%: 2.73 + 0.27 and 10.00 + 2.10.
  const { saleId, ids } = await sell(
    [
      beerAndChips()[0]!,
      {
        lineNo: 2,
        name: "Steak",
        descriptions: { "es-ES": "Steak" },
        quantity: "1",
        unitPrice: "10.00",
        vatRate: "21.00",
        lineTotal: "10.00",
        lineGross: "12.10",
      },
    ],
    "15.10",
  );
  await giveBack(seat, saleId, "12.10", [ids[1]!]);

  const found = await credit(saleId);

  expect(found.total).toBe("-3.00");
  expect(found.vatBreakdown).toEqual([{ rate: "10.00", base: "-2.73", tax: "-0.27" }]);
  expect(found.lines).toEqual([
    expect.objectContaining({
      lineNo: 1,
      name: "Beer",
      correctsLineId: ids[0],
      quantity: "-1.000",
      lineTotal: "-2.73",
      lineGross: "-3.00",
    }),
  ]);

  await creditWhole(saleId, found);
  expectNetsToZero(await netOf(saleId));
});

/** `dish` at 10% and two steaks, 10.00 + 2.10 each at 21%, less `advance` paid on account at 10%;
 * then one steak given back. */
async function steakBackOnBillWithAdvance(
  dish: RecordSaleLine,
  advance: { base: string; gross: string },
  total: string,
  extra?: Parameters<typeof sell>[2],
) {
  const line = (lineNo: number, name: string, vatRate: string, base: string, gross: string) => ({
    lineNo,
    name,
    descriptions: { "es-ES": name },
    quantity: "1",
    unitPrice: base,
    vatRate,
    lineTotal: base,
    lineGross: gross,
  });
  const { saleId: deductsSaleId } = await sell(
    [
      {
        ...line(1, "Payment on account", "10.00", advance.base, advance.gross),
        advanceRole: "payment_on_account",
      },
    ],
    advance.gross,
  );
  const { saleId, ids } = await sell(
    [
      dish,
      line(2, "Steak", "21.00", "10.00", "12.10"),
      line(3, "Steak", "21.00", "10.00", "12.10"),
      {
        ...line(4, "Payment on account", "10.00", `-${advance.base}`, `-${advance.gross}`),
        advanceRole: "deduction",
        deductsSaleId,
      },
    ],
    total,
    extra,
  );
  await giveBack(seat, saleId, "12.10", [ids[1]!]);
  return { saleId, ids };
}

it("keeps the line taking an advance off when it takes more at its rate than the dishes hold there", async () => {
  // The beer is 2.73 + 0.27.
  const { saleId, ids } = await steakBackOnBillWithAdvance(
    beerAndChips()[0]!,
    { base: "4.55", gross: "5.00" },
    "22.20",
  );

  const found = await credit(saleId);

  expect(found.total).toBe("-10.10");
  expect(found.vatBreakdown).toEqual([
    { rate: "10.00", base: "1.82", tax: "0.18" },
    { rate: "21.00", base: "-10.00", tax: "-2.10" },
  ]);
  expect(found.lines.map((row) => [row.correctsLineId, row.lineTotal, row.lineGross])).toEqual([
    [ids[0], "-2.73", "-3.00"],
    [ids[2], "-10.00", "-12.10"],
    [ids[3], "4.55", "5.00"],
  ]);

  await creditWhole(saleId, found);
  expectNetsToZero(await netOf(saleId));
});

it("leaves out the line taking an advance off when only a cent of VAT stands at its rate", async () => {
  const { saleId, ids } = await steakBackOnBillWithAdvance(
    { ...beerAndChips()[0]!, unitPrice: "0.05", lineTotal: "0.05", lineGross: "0.05" },
    { base: "0.05", gross: "0.06" },
    "24.19",
    {
      vatBreakdown: [
        { rate: decimal("10.00"), base: decimal("0.00"), tax: decimal("-0.01") },
        { rate: decimal("21.00"), base: decimal("20.00"), tax: decimal("4.20") },
      ],
    },
  );

  const found = await credit(saleId);

  expect(found.total).toBe("-12.09");
  expect(found.vatBreakdown).toEqual([
    { rate: "10.00", base: "0.00", tax: "0.01" },
    { rate: "21.00", base: "-10.00", tax: "-2.10" },
  ]);

  const { saleId: creditId } = await creditWhole(saleId, found);
  expect(
    (await rowsOf(creditId)).map((row) => [row.correctsLineId, row.lineTotal, row.lineGross]),
  ).toEqual([[ids[2], -1000, -1210]]);
  expectNetsToZero(await netOf(saleId));
});

it("keeps an extra under its dish, at the dish's number in the credit", async () => {
  // Steak 10.00 + 2.10 at 21%, its sauce 1.00 + 0.10 at 10%; then the beer.
  const { saleId, ids } = await sell(
    [
      {
        lineNo: 1,
        name: "Steak",
        descriptions: { "es-ES": "Steak" },
        quantity: "1",
        unitPrice: "10.00",
        vatRate: "21.00",
        lineTotal: "10.00",
        lineGross: "12.10",
      },
      {
        lineNo: 2,
        name: "Sauce",
        descriptions: { "es-ES": "Sauce" },
        quantity: "1",
        unitPrice: "1.00",
        vatRate: "10.00",
        lineTotal: "1.00",
        lineGross: "1.10",
        parentLineNo: 1,
      },
      { ...beerAndChips()[0]!, lineNo: 3 },
    ],
    "16.20",
  );
  await giveBack(seat, saleId, "12.10", [ids[0]!]);
  await giveBack(seat, saleId, "1.00", [ids[1]!]);

  const found = await credit(saleId);

  expect(found.lines.map((line) => [line.lineNo, line.correctsLineId, line.parentLineNo])).toEqual([
    [1, ids[1], null],
    [2, ids[2], null],
  ]);

  const sold = await sell(
    [
      { ...beerAndChips()[0]!, lineNo: 1 },
      {
        lineNo: 2,
        name: "Sauce",
        descriptions: { "es-ES": "Sauce" },
        quantity: "1",
        unitPrice: "1.00",
        vatRate: "10.00",
        lineTotal: "1.00",
        lineGross: "1.10",
        parentLineNo: 1,
      },
    ],
    "4.10",
  );
  await giveBack(seat, sold.saleId, "1.00", [sold.ids[0]!]);

  const withParent = await credit(sold.saleId);

  expect(
    withParent.lines.map((line) => [line.lineNo, line.correctsLineId, line.parentLineNo]),
  ).toEqual([
    [1, sold.ids[0], null],
    [2, sold.ids[1], 1],
  ]);
  const { saleId: creditId } = await creditWhole(sold.saleId, withParent);
  const [beer, sauce] = await rowsOf(creditId);
  expect(sauce!.parentLineId).toBe(beer!.id);
  expectNetsToZero(await netOf(sold.saleId));
});

// A445: a free water beside a takeaway salad files its share of the price paid.
it("adds up per rate on a receipt whose free item holds a share of the price", async () => {
  const { saleId } = await sell(
    [
      {
        lineNo: 1,
        name: "Salad",
        descriptions: { "es-ES": "Salad" },
        quantity: "1",
        unitPrice: "8.01",
        vatRate: "4.00",
        lineTotal: "8.01",
        lineGross: "8.33",
        listGross: "10.00",
      },
      {
        lineNo: 2,
        name: "Water",
        descriptions: { "es-ES": "Water" },
        quantity: "1",
        unitPrice: "1.38",
        vatRate: "21.00",
        lineTotal: "1.38",
        lineGross: "1.67",
        listGross: "2.00",
      },
    ],
    "10.00",
    {
      vatBreakdown: [
        { rate: decimal("4.00"), base: decimal("8.01"), tax: decimal("0.32") },
        { rate: decimal("21.00"), base: decimal("1.38"), tax: decimal("0.29") },
      ],
    },
  );
  await giveBack(seat, saleId, "5.00");

  const found = await credit(saleId);

  expect(found.total).toBe("-5.00");
  expect(sumDecimals(found.lines.map((line) => decimal(line.lineGross!)))).toBe("-5.00");
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);

  await creditWhole(saleId, found);
  expectNetsToZero(await netOf(saleId));
});

it("adds up per rate on a divided set menu, its parts netting to nothing", async () => {
  const { saleId, ids } = await sell(dividedSetMenu(), "14.00", dividedSetMenuSplit);
  await giveBack(seat, saleId, "7.00");

  const found = await credit(saleId);

  expect(found.total).toBe("-7.00");
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);
  expect(found.lines.map((line) => line.correctsLineId)).toEqual(ids);
  expect(sumDecimals(found.lines.map((line) => decimal(line.setMenuPart!)))).toBe("0.00");

  const { saleId: creditId } = await creditWhole(saleId, found);
  expectNetsToZero(await netOf(saleId));
  // What reporting moves to Set menus: the dish rows' parts, which net to nothing once credited.
  const dishParts = await suite.db
    .select({ part: saleLines.setMenuPart })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .where(
      and(
        eq(saleLines.setMenuRole, "dish"),
        or(eq(sales.id, saleId), correctivesOf(sql`${sales}`, sql`${saleId}`)),
      ),
    );
  expect(dishParts.reduce((sum, row) => sum + row.part!, 0)).toBe(0);
  expect((await rowsOf(creditId)).map((row) => row.setMenuPart)).toEqual(
    found.lines.map((line) => decimalToCents(decimal(line.setMenuPart!))),
  );
});

it("leaves out a divided set menu's row with its dishes once every dish's share has been given back", async () => {
  const { lines, total, vatBreakdown } = dividedSetMenuAndBeer();
  const { saleId, ids } = await sell(lines, total, { vatBreakdown });
  await giveBackSetMenuDishes(seat, saleId, ids);

  const found = await credit(saleId);

  expect(found.lines.map((line) => line.correctsLineId)).toEqual([ids[3]]);
  expect(found.vatBreakdown).toEqual([{ rate: "10.00", base: "-2.73", tax: "-0.27" }]);
});

it("credits a full invoice holding an R1 of one dish with an R4 of the rest", async () => {
  const [full] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "F", purpose: "full" })
    .returning({ id: invoiceSeries.id });
  const [fullRect] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "FR", purpose: "full_corrective" })
    .returning({ id: invoiceSeries.id });
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
  const { saleId, ids } = await sell(beerAndChips(), "9.00", {
    seriesId: brandSeriesId(full!.id),
    counterparty: { taxId: "12345678Z", legalName: "Ana Garcia", countryCode: "ES" },
    recipientAddress: "2 Main Street, 28013 Madrid, Spain",
  });
  backend.setCorrectionAdmission({
    eligible: true,
    original: { number: "F/1", issuedAt: "2026-03-01" },
    fullInvoice: true,
  });
  const fullCorrective = { fullInvoice: true, seriesId: brandSeriesId(fullRect!.id) } as const;
  await withTransaction(suite.db, async (tx) => {
    const preview = await previewCorrectionAmounts(
      tx,
      backend,
      saleId,
      nodeId,
      { gross: decimal("3.00"), lineIds: [ids[0]!] },
      { fullInvoice: true },
    );
    await recordCorrection(tx, backend, {
      ...wholeCreditInput(saleId, {
        total: negateDecimal(preview.gross),
        lines: preview.lines,
        vatBreakdown: [],
      }),
      ...fullCorrective,
      wholeInvoice: false,
      partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
    });
  });
  const filing = vi.spyOn(backend, "recordCorrection");

  const found = await credit(saleId);
  const { saleId: creditId } = await creditWhole(saleId, found, {
    ...fullCorrective,
    reason: "other",
  });

  expect(found.total).toBe("-6.00");
  expect(found.lines.map((line) => line.correctsLineId)).toEqual([ids[1]]);
  const [row] = await suite.db
    .select({
      total: sales.total,
      correctionReason: sales.correctionReason,
      counterpartyTaxId: sales.counterpartyTaxId,
    })
    .from(sales)
    .where(eq(sales.id, creditId));
  expect(row).toEqual({ total: -600, correctionReason: "other", counterpartyTaxId: "12345678Z" });
  expect(filing.mock.calls[0]![1].total).toBe("-6.00");
  expect(filing.mock.calls[0]![2]).toMatchObject({ reason: "other", correctsSaleId: saleId });
  expectNetsToZero(await netOf(saleId));
});

it("refuses a whole credit of a receipt everything has been given back from, writing nothing", async () => {
  const { saleId } = await sell();
  await giveBack(seat, saleId, "9.00");

  const found = await credit(saleId);
  expect(found).toEqual({ total: "0.00", vatBreakdown: [], lines: [] });

  expect(await captureError(() => creditWhole(saleId, found))).toMatchObject({
    code: "sale.correction_not_whole",
    params: { saleId, invoiceTotal: "9.00", correctionCount: 1, correction: "0.00" },
  });
  expect((await netOf(saleId)).total).toBe(0);
});

it("refuses a corrected receipt's credit whose lines are not what is left of each line, though its total and rate are", async () => {
  const { saleId, ids } = await sell();
  await giveBack(seat, saleId, "3.00", [ids[0]!]);
  const found = await credit(saleId);
  // The chips' 6.00 left, shared as 3.00 on each line instead.
  const [chips] = found.lines;
  const lines = [
    { ...chips!, lineNo: 1, correctsLineId: ids[0]!, lineTotal: "-2.73", lineGross: "-3.00" },
    { ...chips!, lineNo: 2, lineTotal: "-2.72", lineGross: "-3.00" },
  ];
  const before = await netOf(saleId);

  expect(await captureError(() => creditWhole(saleId, found, { lines }))).toMatchObject({
    code: "sale.correction_not_whole",
    params: { saleId, invoiceTotal: "9.00", correctionCount: 1, correction: "-6.00" },
  });
  expect(await netOf(saleId)).toEqual(before);
});

/** A restatement of `receiptId` taking 3.00 off its beer, stored with `restatedTotal` as given. */
async function restateBeer(receiptId: SaleId, beerId: string, restatedTotal: string) {
  const restatementId = await seedBareSale(
    suite.db,
    { deviceId, nodeId, seriesId: rectSeriesId },
    {
      total: "-3.00",
      correctsSaleId: receiptId,
      vatBreakdown: [{ rate: "10.00", base: "-2.73", tax: "-0.27" }],
      restatesSaleId: receiptId,
      restatedTotal,
      restatedVatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }],
    },
  );
  await insertInChunks(
    suite.db,
    saleLines,
    saleLineRows(
      restatementId,
      [
        {
          ...beerAndChips()[0]!,
          quantity: "-1",
          lineTotal: "-2.73",
          lineGross: "-3.00",
          correctsLineId: beerId,
        },
      ],
      { corrective: true },
    ),
  );
  return restatementId;
}

it("credits a restated receipt at what its latest version and the corrections after it stand at", async () => {
  const { saleId, ids } = await sell();
  await withTransaction(suite.db, async (tx) => {
    const preview = await previewCorrectionAmounts(tx, backend, saleId, nodeId, {
      gross: decimal("3.00"),
      lineIds: [ids[0]!],
    });
    await recordCorrection(tx, backend, {
      ...wholeCreditInput(saleId, {
        total: negateDecimal(preview.gross),
        lines: preview.lines,
        vatBreakdown: [],
      }),
      wholeInvoice: false,
    });
  });
  const { correctionId: latestId } = await giveBack(seat, saleId, "1.00");
  const filing = vi.spyOn(backend, "recordCorrection");

  const found = await credit(saleId);

  expect(found.total).toBe("-5.00");
  expect(found.vatBreakdown).toEqual([{ rate: "10.00", base: "-4.54", tax: "-0.46" }]);
  expect(found.lines.map((line) => [line.correctsLineId, line.lineGross])).toEqual([
    [ids[1], "-5.00"],
  ]);
  await creditWhole(saleId, found);
  expect(filing.mock.calls[0]![2]).toMatchObject({
    correctsSaleId: saleId,
    rectifiesSaleId: latestId,
  });
  expectNetsToZero(await netOf(saleId));
});

it("reads a restated receipt whose figures agree with its corrections", async () => {
  const { saleId, ids } = await sell();
  await restateBeer(saleId, ids[0]!, "6.00");

  expect((await credit(saleId)).total).toBe("-6.00");
});

it("refuses a restated receipt whose latest version's figures are not what its corrections add up to", async () => {
  const { saleId, ids } = await sell();
  await restateBeer(saleId, ids[0]!, "7.00");

  expect(await captureError(() => credit(saleId))).toMatchObject({
    code: "sale.correction_history_unusable",
  });
});

it("credits a receipt whole with the dish an earlier correction added, naming its row", async () => {
  const { saleId, ids } = await sell();
  const uncorrected = await credit(saleId);
  const { saleId: additionId } = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      ...wholeCreditInput(saleId, uncorrected),
      wholeInvoice: false,
      total: "1.10",
      lines: [
        {
          lineNo: 1,
          name: "Bread",
          descriptions: { "es-ES": "Bread" },
          quantity: "1",
          unitPrice: "1.00",
          vatRate: "10.00",
          lineTotal: "1.00",
          lineGross: "1.10",
        },
      ],
    }),
  );
  const [bread] = await rowsOf(additionId);

  const found = await credit(saleId);

  expect(found.total).toBe("-10.10");
  expect(found.lines.map((line) => line.correctsLineId)).toEqual([...ids, bread!.id]);
  expect(found.lines.at(-1)).toMatchObject({ lineNo: 3, lineTotal: "-1.00", lineGross: "-1.10" });
  await creditWhole(saleId, found);
  expectNetsToZero(await netOf(saleId));
});

it("refuses a whole credit leaving out the dish an earlier correction added as not whole, writing nothing", async () => {
  const { saleId } = await sell();
  const uncorrected = await credit(saleId);
  await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      ...wholeCreditInput(saleId, uncorrected),
      wholeInvoice: false,
      total: "1.10",
      lines: [
        {
          lineNo: 1,
          name: "Bread",
          descriptions: { "es-ES": "Bread" },
          quantity: "1",
          unitPrice: "1.00",
          vatRate: "10.00",
          lineTotal: "1.00",
          lineGross: "1.10",
        },
      ],
    }),
  );
  const before = await netOf(saleId);

  expect(
    await captureError(() => creditWhole(saleId, uncorrected, { total: "-10.10" })),
  ).toMatchObject({ code: "sale.correction_not_whole", params: { saleId, correctionCount: 1 } });
  expect(await netOf(saleId)).toEqual(before);
});

it("refuses a whole credit of a restated receipt whose figures disagree with its corrections as a history it cannot read, writing nothing", async () => {
  const { saleId, ids } = await sell();
  const uncorrected = await credit(saleId);
  await restateBeer(saleId, ids[0]!, "7.00");
  const before = await netOf(saleId);

  expect(
    await captureError(() => creditWhole(saleId, uncorrected, { total: "-6.00" })),
  ).toMatchObject({ code: "sale.correction_history_unusable", params: {} });
  expect(await netOf(saleId)).toEqual(before);
});

it("stores a corrected receipt's credit as standingCredit's lines when the caller's differ only in what they do not total", async () => {
  const sold = await sell(
    [
      { ...beerAndChips()[0]!, lineNo: 1 },
      {
        lineNo: 2,
        name: "Sauce",
        descriptions: { "es-ES": "Sauce" },
        quantity: "1",
        unitPrice: "1.00",
        vatRate: "10.00",
        lineTotal: "1.00",
        lineGross: "1.10",
        parentLineNo: 1,
      },
    ],
    "4.10",
  );
  await giveBack(seat, sold.saleId, "1.00", [sold.ids[0]!]);
  const found = await credit(sold.saleId);
  const [beer, sauce] = found.lines;
  const lines: RecordSaleLine[] = [
    { ...beer!, name: "Lager", advanceRole: "payment_on_account" },
    { ...sauce!, name: "Gravy", parentLineNo: null },
  ];

  const { saleId: creditId } = await creditWhole(sold.saleId, found, { lines });

  const stored = await rowsOf(creditId);
  expect(stored.map((row) => [row.name, row.advanceRole])).toEqual([
    [beer!.name, null],
    [sauce!.name, null],
  ]);
  expect(stored[1]!.parentLineId).toBe(stored[0]!.id);
  expectNetsToZero(await netOf(sold.saleId));
});

describe("a whole credit of a corrected receipt checks the regime's newest filed figures", () => {
  const steak: RecordSaleLine = {
    lineNo: 1,
    name: "Steak",
    descriptions: { "es-ES": "Steak" },
    quantity: "1",
    unitPrice: "10.00",
    vatRate: "21.00",
    lineTotal: "10.00",
    lineGross: "12.10",
  };
  const filedAt = (total: string, rate: string, base: string, tax: string) => ({
    readable: true as const,
    newest: {
      total: decimal(total),
      vatBreakdown: [{ rate: decimal(rate), base: decimal(base), tax: decimal(tax) }],
    },
    newestAnswered: null,
  });

  it.each<[whose: "invoice" | "corrective", reason: string]>([
    ["invoice", "filed_figures_changed"],
    ["corrective", "filed_figures_changed"],
    ["corrective", "filed_figures_unreadable"],
  ])(
    "refuses when the %s's are %s, as a partial credit is, writing nothing",
    async (whose, reason) => {
      const { saleId } = await sell([steak], "12.10");
      const { correctionId } = await giveBack(seat, saleId, "6.05");
      const found = await credit(saleId);
      backend.setFiledFigures(
        whose === "invoice" ? saleId : correctionId,
        reason === "filed_figures_unreadable"
          ? { readable: false }
          : whose === "invoice"
            ? filedAt("12.10", "10.00", "11.00", "1.10")
            : filedAt("-6.05", "10.00", "-5.50", "-0.55"),
      );
      const before = await netOf(saleId);
      const numbers = await suite.db
        .select({ id: sales.id })
        .from(sales)
        .where(eq(sales.seriesId, rectSeriesId));

      expect(await captureError(() => creditWhole(saleId, found))).toMatchObject({
        code: "sale.correction_not_admitted",
        params: { reason },
      });
      expect(
        await captureError(() =>
          withTransaction(suite.db, (tx) =>
            previewCorrectionAmounts(tx, backend, saleId, nodeId, { gross: decimal("1.00") }),
          ),
        ),
      ).toMatchObject({ code: "sale.correction_not_admitted", params: { reason } });
      expect(await netOf(saleId)).toEqual(before);
      expect(
        await suite.db.select({ id: sales.id }).from(sales).where(eq(sales.seriesId, rectSeriesId)),
      ).toEqual(numbers);
    },
  );

  it("does not ask for them for an invoice nothing corrects yet", async () => {
    const { saleId } = await sell([steak], "12.10");
    const found = await credit(saleId);
    const asked = vi.spyOn(backend, "filedFiguresFor");

    await creditWhole(saleId, found);

    expect(asked).not.toHaveBeenCalled();
    expectNetsToZero(await netOf(saleId));
  });
});
