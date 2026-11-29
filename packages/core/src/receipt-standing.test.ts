import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { beforeEach, expect, it } from "vitest";
import {
  addDecimal,
  compareDecimal,
  decimal,
  deviceOrigin,
  negateDecimal,
  saleId as brandSaleId,
  sumDecimals,
} from "@waitron/shared";
import type { Decimal, DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type { TrustedClock, VatBreakdownLine } from "@waitron/fiscal";
import {
  CORE_MIGRATIONS,
  captureError,
  newId,
  saleLines,
  sales,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { eq } from "drizzle-orm";
import { previewCorrectionAmounts } from "./correction-history.js";
import { recordCorrection } from "./record-correction.js";
import { recordReplacement } from "./record-replacement.js";
import { recordSale } from "./record-sale.js";
import type { RecordSaleLine } from "./record-sale.js";
import { readReceiptStanding } from "./receipt-standing.js";
import { seedBareSale, seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

function clockAt(iso: string): TrustedClock {
  return {
    now: () => ({
      instant: new Date(iso),
      offsetMinutes: 60,
      confident: true,
      confidence: "anchored",
      anchorAgeSeconds: 0,
    }),
    anchor: () => {
      throw new Error("not used");
    },
    currentAnchor: () => null,
  };
}

const clock = clockAt("2026-03-01T13:05:00+01:00");

// The spec's receipt: 1 beer 3.00 and 2 chips 6.00, both at 10%: 8.18 + 0.82.
function beerAndChips(): RecordSaleLine[] {
  return [
    {
      lineNo: 1,
      name: "Beer",
      descriptions: { "es-ES": "Beer" },
      quantity: "1",
      unitPrice: "2.73",
      vatRate: "10.00",
      lineTotal: "2.73",
      lineGross: "3.00",
    },
    {
      lineNo: 2,
      name: "Chips",
      descriptions: { "es-ES": "Chips" },
      quantity: "2",
      unitPrice: "2.73",
      vatRate: "10.00",
      lineTotal: "5.45",
      lineGross: "6.00",
      listGross: "6.00",
      listUnitPriceGross: "3.00",
      category: "Sides",
      productId: "product-chips",
    },
  ];
}

let backend: FakeFiscalBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId;
let rectSeriesId: SeriesId;
let sessionId: string;

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId } = await seedTaxpayer(suite.db));
  rectSeriesId = await seedCorrectiveSeries(suite.db, nodeId);
  const till = (await seedDevice(suite.db, {})).deviceId;
  const [person] = await seedPersons(suite.db, {
    displayName: "Supervisor",
    pinHash: hashPin("1234"),
    role: "supervisor",
  });
  sessionId = (
    await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId: till, personId: person!.id, pin: "1234" }),
    )
  ).id;
  backend = new FakeFiscalBackend(suite.db);
  await withTransaction(suite.db, (tx) => backend.registerNode(tx, nodeId));
});

async function sell(
  lines: RecordSaleLine[] = beerAndChips(),
  total = "9.00",
  extra: Partial<Parameters<typeof recordSale>[2]> = {},
) {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId,
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total,
      lines,
      settlement: {
        kind: "immediate",
        tenders: [
          { method: "cash", amount: total, tipAmount: "0", settledAt: clock.now().instant },
        ],
      },
      clock,
      ...extra,
    }),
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

/** Gives `gross` back as `fileCorrectionIn` files it: the preview, then its lines and split. */
async function giveBack(saleId: SaleId, gross: string, lineIds?: string[]) {
  return withTransaction(suite.db, async (tx) => {
    const preview = await previewCorrectionAmounts(tx, backend, saleId, nodeId, {
      gross: decimal(gross),
      ...(lineIds === undefined ? {} : { lineIds }),
    });
    await recordCorrection(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: saleId,
      total: negateDecimal(preview.gross),
      lines: preview.lines,
      partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
      authz: { sessionId },
      clock,
    });
    return preview;
  });
}

function standing(saleId: SaleId) {
  return withTransaction(suite.db, (tx) => readReceiptStanding(tx, saleId));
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
  expect(byRate.size).toBe(breakdown.length);
  for (const group of breakdown) {
    expect(byRate.get(group.rate)).toEqual({
      base: group.base,
      gross: addDecimal(group.base, group.tax),
    });
  }
}

it("reads an untouched receipt as itself: its number, issue, day, lines and split", async () => {
  const { saleId } = await sell();

  const found = await standing(saleId);

  expect(found).toEqual({
    standsAs: saleId,
    number: "A/1",
    issuedAt: "2026-03-01T12:05:00.000Z",
    issuedOffsetMinutes: 60,
    operationDay: "2026-03-01",
    total: "9.00",
    vatBreakdown: [{ rate: "10.00", base: "8.18", tax: "0.82" }],
    lines: [
      expect.objectContaining({
        lineNo: 1,
        name: "Beer",
        quantity: "1.000",
        unitPrice: "2.73",
        lineTotal: "2.73",
        lineGross: "3.00",
        listGross: "3.00",
        parentLineNo: null,
        correctsLineId: null,
      }),
      expect.objectContaining({
        lineNo: 2,
        name: "Chips",
        quantity: "2.000",
        unitPrice: "2.73",
        lineTotal: "5.45",
        lineGross: "6.00",
        listGross: "6.00",
        listUnitPriceGross: "3.00",
        category: "Sides",
        productId: "product-chips",
        correctsLineId: null,
      }),
    ],
  });
});

it("drops the beer refunded whole, keeping the chips at their own line number", async () => {
  const { saleId, ids } = await sell();
  await giveBack(saleId, "3.00", [ids[0]!]);

  const found = await standing(saleId);

  expect(found.total).toBe("6.00");
  expect(found.vatBreakdown).toEqual([{ rate: "10.00", base: "5.45", tax: "0.55" }]);
  expect(found.lines).toEqual([
    expect.objectContaining({
      lineNo: 2,
      name: "Chips",
      quantity: "2.000",
      lineTotal: "5.45",
      lineGross: "6.00",
      listGross: "6.00",
    }),
  ]);
});

it("keeps two chips at their list price, charged what is left, after one chips' worth is given back", async () => {
  const { saleId, ids } = await sell();
  await giveBack(saleId, "3.00", [ids[1]!]);

  const found = await standing(saleId);

  expect(found.total).toBe("6.00");
  const chips = found.lines.find((line) => line.lineNo === 2)!;
  expect(chips).toMatchObject({
    name: "Chips",
    quantity: "2.000",
    listGross: "6.00",
    lineGross: "3.00",
    lineTotal: "2.72",
  });
  expect(found.lines.map((line) => line.lineNo)).toEqual([1, 2]);
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);
});

it("takes €1.00 of goodwill off the chips' charge and their split", async () => {
  const { saleId, ids } = await sell();
  await giveBack(saleId, "1.00", [ids[1]!]);

  const found = await standing(saleId);

  expect(found.total).toBe("8.00");
  expect(found.vatBreakdown).toEqual([{ rate: "10.00", base: "7.27", tax: "0.73" }]);
  expect(found.lines[1]).toMatchObject({
    lineNo: 2,
    listGross: "6.00",
    lineGross: "5.00",
    lineTotal: "4.54",
  });
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);
});

// A445: a free water beside a takeaway salad files its share of the price paid.
it("sums exactly after a partial refund of a receipt whose free item holds a share of the price", async () => {
  const { saleId, ids } = await sell(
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
  const preview = await giveBack(saleId, "5.00");

  const found = await standing(saleId);

  expect(found.total).toBe("5.00");
  expect(sumDecimals(found.lines.map((line) => decimal(line.lineGross!)))).toBe("5.00");
  expect(sumDecimals(found.vatBreakdown.flatMap((group) => [group.base, group.tax]))).toBe("5.00");
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);
  const taken = new Map(preview.allocations.map((piece) => [piece.saleLineId, piece.gross]));
  expect(found.lines.map((line) => [line.lineNo, line.listGross, line.lineGross])).toEqual([
    [1, "10.00", addDecimal(decimal("8.33"), negateDecimal(taken.get(ids[0]!)!))],
    [2, "2.00", addDecimal(decimal("1.67"), negateDecimal(taken.get(ids[1]!)!))],
  ]);
});

// A divided set menu's own row files 0.00 and carries minus its price as its part; its dishes
// are top-level rows, as the till files them, each carrying its share of that price.
function dividedSetMenu(): RecordSaleLine[] {
  return [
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
  ];
}

const dividedSetMenuSplit = {
  vatBreakdown: [
    { rate: decimal("10.00"), base: decimal("3.25"), tax: decimal("0.33") },
    { rate: decimal("21.00"), base: decimal("8.61"), tax: decimal("1.81") },
  ],
};

/** Files `found` as a sale of its own and gives it back whole, as a refund of that sale would. */
async function sellAndGiveBackWhole(found: Awaited<ReturnType<typeof standing>>) {
  const { saleId } = await sell(found.lines, found.total, { vatBreakdown: found.vatBreakdown });
  const preview = await giveBack(saleId, found.total);
  expect(preview.gross).toBe(found.total);
  const after = await standing(saleId);
  expect(after.total).toBe("0.00");
  expect(after.lines.every((line) => line.lineGross === "0.00")).toBe(true);
}

it("reads an untouched divided set menu as the receipt's own lines, its 0.00 row kept", async () => {
  const { saleId } = await sell(dividedSetMenu(), "14.00", dividedSetMenuSplit);

  const found = await standing(saleId);

  const sold = (lineNo: number, fields: Record<string, unknown>) =>
    expect.objectContaining({ lineNo, parentLineNo: null, correctsLineId: null, ...fields });
  expect(found.lines).toEqual([
    sold(1, {
      name: "Takeaway menu",
      quantity: "1.000",
      unitPrice: "0.00",
      vatRate: "21.00",
      lineTotal: "0.00",
      lineGross: "0.00",
      listGross: "0.00",
      setMenuRole: "set_menu",
      setMenuPart: "-14.00",
    }),
    sold(2, {
      name: "Soup",
      quantity: "1.000",
      unitPrice: "3.25",
      vatRate: "10.00",
      lineTotal: "3.25",
      lineGross: "3.58",
      listGross: "3.58",
      setMenuRole: "dish",
      setMenuPart: "3.58",
    }),
    sold(3, {
      name: "Burger",
      quantity: "1.000",
      unitPrice: "8.61",
      vatRate: "21.00",
      lineTotal: "8.61",
      lineGross: "10.42",
      listGross: "10.42",
      setMenuRole: "dish",
      setMenuPart: "10.42",
    }),
  ]);
  expect(found.vatBreakdown).toEqual([
    { rate: "10.00", base: "3.25", tax: "0.33" },
    { rate: "21.00", base: "8.61", tax: "1.81" },
  ]);
});

it("sums exactly after a partial refund of a divided set menu, its parts still netting to nothing", async () => {
  const { saleId } = await sell(dividedSetMenu(), "14.00", dividedSetMenuSplit);
  await giveBack(saleId, "7.00");

  const found = await standing(saleId);

  expect(found.total).toBe("7.00");
  expect(sumDecimals(found.lines.map((line) => decimal(line.lineGross!)))).toBe("7.00");
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);
  expect(found.lines.map((line) => line.lineNo)).toEqual([1, 2, 3]);
  const [menu, ...dishes] = found.lines;
  for (const dish of dishes) expect(dish.setMenuPart).toBe(dish.lineGross);
  // The set menu's row is minus what its dishes still carry of its price, as on the receipt.
  expect(menu!.setMenuPart).toBe(
    negateDecimal(sumDecimals(dishes.map((dish) => decimal(dish.setMenuPart!)))),
  );
  expect(menu!.setMenuPart).toBe("-7.00");
  await sellAndGiveBackWhole(found);
});

it("keeps a 0.00 rate in the split while the set menu's row still stands at it", async () => {
  const { saleId, ids } = await sell(dividedSetMenu(), "14.00", dividedSetMenuSplit);
  await giveBack(saleId, "10.42", [ids[2]!]);

  const found = await standing(saleId);

  expect(found.lines.map((line) => [line.lineNo, line.vatRate, line.setMenuPart])).toEqual([
    [1, "21.00", "-3.58"],
    [2, "10.00", "3.58"],
  ]);
  expect(found.vatBreakdown).toEqual([
    { rate: "10.00", base: "3.25", tax: "0.33" },
    { rate: "21.00", base: "0.00", tax: "0.00" },
  ]);
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);
  await sellAndGiveBackWhole(found);
});

it("drops a divided set menu's row once every dish's share of its price has been given back", async () => {
  const { saleId } = await sell(dividedSetMenu(), "14.00", dividedSetMenuSplit);
  await giveBack(saleId, "14.00");

  const found = await standing(saleId);

  expect(found.total).toBe("0.00");
  expect(found.lines).toEqual([]);
});

it("keeps the parts netting to nothing across two divided set menus after one's dishes are given back", async () => {
  const half = (
    line: RecordSaleLine,
    lineNo: number,
    gross: string,
    base: string,
    part: string,
  ) => ({
    ...line,
    lineNo,
    unitPrice: base,
    lineTotal: base,
    lineGross: gross,
    setMenuPart: decimal(part),
  });
  const [menu, soup, burger] = dividedSetMenu();
  const { saleId, ids } = await sell(
    [
      menu!,
      soup!,
      burger!,
      half(menu!, 4, "0.00", "0.00", "-7.00"),
      half(soup!, 5, "1.79", "1.63", "1.79"),
      half(burger!, 6, "5.21", "4.31", "5.21"),
    ],
    "21.00",
    {
      vatBreakdown: [
        { rate: decimal("10.00"), base: decimal("4.88"), tax: decimal("0.49") },
        { rate: decimal("21.00"), base: decimal("12.92"), tax: decimal("2.71") },
      ],
    },
  );
  await giveBack(saleId, "7.00", [ids[4]!, ids[5]!]);

  const found = await standing(saleId);

  expect(found.lines.map((line) => line.lineNo)).toEqual([1, 2, 3, 4]);
  expect(sumDecimals(found.lines.map((line) => decimal(line.setMenuPart!)))).toBe("0.00");
  for (const line of found.lines.filter((entry) => entry.setMenuRole === "set_menu")) {
    expect(compareDecimal(decimal(line.setMenuPart!), decimal("0.00"))).toBeLessThan(0);
  }
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);
});

it("refuses a divided set menu whose dishes carried more of its price than it had", async () => {
  const [menu, ...dishes] = dividedSetMenu();
  const { saleId } = await sell(
    [{ ...menu!, setMenuPart: decimal("-10.00") }, ...dishes],
    "14.00",
    dividedSetMenuSplit,
  );
  await giveBack(saleId, "14.00");

  const error = await captureError(() => standing(saleId));
  expect(error).toMatchObject({ code: "sale.correction_history_unusable" });
});

it("keeps a line filed at 0.00 that nothing was given back from", async () => {
  const bread: RecordSaleLine = {
    lineNo: 3,
    name: "Bread",
    descriptions: { "es-ES": "Bread" },
    quantity: "1",
    unitPrice: "0.00",
    vatRate: "10.00",
    lineTotal: "0.00",
    lineGross: "0.00",
    listGross: "1.00",
  };
  const { saleId, ids } = await sell([...beerAndChips(), bread]);
  await giveBack(saleId, "3.00", [ids[0]!]);

  const found = await standing(saleId);

  expect(found.lines.map((line) => [line.lineNo, line.lineGross, line.listGross])).toEqual([
    [2, "6.00", "6.00"],
    [3, "0.00", "1.00"],
  ]);
});

it("keeps an untouched receipt's 0.00 rate, held only by a free line, as it was stored", async () => {
  const beer: RecordSaleLine = {
    ...beerAndChips()[0]!,
    vatRate: "21.00",
    unitPrice: "2.48",
    lineTotal: "2.48",
  };
  const bread: RecordSaleLine = {
    lineNo: 2,
    name: "Bread",
    descriptions: { "es-ES": "Bread" },
    quantity: "1",
    unitPrice: "0.00",
    vatRate: "10.00",
    lineTotal: "0.00",
    lineGross: "0.00",
  };
  const { saleId } = await sell([beer, bread], "3.00");
  const [stored] = await suite.db
    .select({ vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.id, saleId));

  const found = await standing(saleId);

  expect(found.lines.map((line) => line.lineNo)).toEqual([1, 2]);
  expect(found.vatBreakdown).toEqual(stored!.vatBreakdown);
  expect(found.vatBreakdown).toContainEqual({ rate: "10.00", base: "0.00", tax: "0.00" });
  await sellAndGiveBackWhole(found);
});

// Shares of the rate's base by gross each round on their own, so after one line is given back
// whole the allocator charged it 2.98 of base where the line holds 2.97.
it("keeps the lines' bases on the split after refunds whose rounding moved a cent between lines", async () => {
  const line = (lineNo: number, gross: string, base: string): RecordSaleLine => ({
    lineNo,
    name: `Item ${lineNo}`,
    descriptions: { "es-ES": `Item ${lineNo}` },
    quantity: "1",
    unitPrice: base,
    vatRate: "10.00",
    lineTotal: base,
    lineGross: gross,
  });
  const { saleId, ids } = await sell(
    [line(1, "3.27", "2.97"), line(2, "2.39", "2.17"), line(3, "0.81", "0.74")],
    "6.47",
    { vatBreakdown: [{ rate: decimal("10.00"), base: decimal("5.88"), tax: decimal("0.59") }] },
  );
  await giveBack(saleId, "0.73", [ids[2]!]);
  await giveBack(saleId, "3.27", [ids[0]!]);

  const found = await standing(saleId);

  expect(found.total).toBe("2.47");
  expect(found.vatBreakdown).toEqual([{ rate: "10.00", base: "2.24", tax: "0.23" }]);
  expect(found.lines.map((entry) => entry.lineNo)).toEqual([2, 3]);
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);
  for (const entry of found.lines) {
    expect(compareDecimal(decimal(entry.lineTotal), decimal("0.00"))).toBeGreaterThanOrEqual(0);
    expect(compareDecimal(decimal(entry.lineTotal), decimal(entry.lineGross!))).toBeLessThanOrEqual(
      0,
    );
  }
  await sellAndGiveBackWhole(found);
});

// Sharing 0.32 over 0.02, 0.05 and 0.28 by gross would answer 0.02, 0.04 and 0.26.
it("keeps each line's own base at a rate nothing was given back from", async () => {
  const line = (lineNo: number, rate: string, gross: string, base: string): RecordSaleLine => ({
    lineNo,
    name: `Item ${lineNo}`,
    descriptions: { "es-ES": `Item ${lineNo}` },
    quantity: "1",
    unitPrice: base,
    vatRate: rate,
    lineTotal: base,
    lineGross: gross,
  });
  const { saleId, ids } = await sell(
    [
      line(1, "10.00", "0.02", "0.02"),
      line(2, "10.00", "0.05", "0.05"),
      line(3, "10.00", "0.28", "0.25"),
      line(4, "21.00", "3.00", "2.48"),
    ],
    "3.35",
    {
      vatBreakdown: [
        { rate: decimal("10.00"), base: decimal("0.32"), tax: decimal("0.03") },
        { rate: decimal("21.00"), base: decimal("2.48"), tax: decimal("0.52") },
      ],
    },
  );
  await giveBack(saleId, "1.50", [ids[3]!]);

  const found = await standing(saleId);

  expect(found.lines.map((entry) => [entry.lineNo, entry.lineTotal, entry.lineGross])).toEqual([
    [1, "0.02", "0.02"],
    [2, "0.05", "0.05"],
    [3, "0.25", "0.28"],
    [4, "1.24", "1.50"],
  ]);
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);
});

it("stands as the receipt's replacement: its number, issue and day, with what was given back since", async () => {
  const { saleId } = await sell();
  const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: saleId,
      operationDate: "2026-02-27",
      authz: { sessionId },
      clock: clockAt("2026-03-02T10:00:00+01:00"),
    }),
  );
  const copies = await rowsOf(replacementId);
  await giveBack(saleId, "3.00", [copies[0]!.id]);

  const found = await standing(saleId);

  expect(found).toMatchObject({
    standsAs: replacementId,
    number: "R/1",
    issuedAt: "2026-03-02T09:00:00.000Z",
    issuedOffsetMinutes: 60,
    operationDay: "2026-02-27",
    total: "6.00",
    vatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }],
  });
  expect(found.lines).toEqual([
    expect.objectContaining({ lineNo: 2, name: "Chips", lineGross: "6.00", lineTotal: "5.45" }),
  ]);
});

it("takes its operation day from a receipt issued the next day for the day before", async () => {
  const { saleId } = await sell(beerAndChips(), "9.00", { operationDate: "2026-02-28" });

  expect((await standing(saleId)).operationDay).toBe("2026-02-28");
});

it("reads a receipt given back whole as nothing left", async () => {
  const { saleId } = await sell();
  await giveBack(saleId, "9.00");

  const found = await standing(saleId);

  expect(found.total).toBe("0.00");
  expect(found.lines).toEqual([]);
  expect(found.vatBreakdown).toEqual([]);
});

it("refuses an unknown sale", async () => {
  const error = await captureError(() => standing(brandSaleId(newId())));
  expect(error).toMatchObject({ code: "sale.not_found" });
});

it("refuses a corrective invoice, whose history cannot be read as a receipt's", async () => {
  const { saleId } = await sell();
  await giveBack(saleId, "1.00");
  const [corrective] = await suite.db
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.correctsSaleId, saleId));

  const error = await captureError(() => standing(brandSaleId(corrective!.id)));
  expect(error).toMatchObject({ code: "sale.correction_history_unusable" });
});

it("refuses a stored split carrying an equivalence surcharge, which it would not carry forward", async () => {
  const saleId = await seedBareSale(
    suite.db,
    { deviceId, nodeId, seriesId },
    {
      total: "3.00",
      invoiceNumber: 50,
      vatBreakdown: [
        { rate: "10.00", base: "2.73", tax: "0.27", surchargeRate: "1.40", surcharge: "0.04" },
      ] as unknown as { rate: string; base: string; tax: string }[],
    },
  );
  await suite.db.insert(saleLines).values({
    saleId,
    lineNo: 1,
    name: "Beer",
    descriptions: { "es-ES": "Beer" },
    quantity: 1000,
    unitPrice: 273,
    vatRate: 1000,
    lineTotal: 273,
    lineGross: 300,
  });

  const error = await captureError(() => standing(saleId));
  expect(error).toMatchObject({ code: "sale.correction_history_unusable" });
});
