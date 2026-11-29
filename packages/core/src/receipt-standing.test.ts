import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { beforeEach, expect, it } from "vitest";
import {
  addDecimal,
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
import { seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";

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

it("sums exactly after a partial refund of a divided set menu, each dish keeping what is left of its part", async () => {
  const dish = { setMenuRole: "dish" as const, parentLineNo: 1 };
  const { saleId } = await sell(
    [
      {
        lineNo: 1,
        name: "Takeaway menu",
        descriptions: { "es-ES": "Takeaway menu" },
        quantity: "1",
        unitPrice: "0.00",
        vatRate: "10.00",
        lineTotal: "0.00",
        lineGross: "0.00",
        setMenuRole: "set_menu",
        setMenuPart: decimal("-14.00"),
      },
      {
        ...dish,
        lineNo: 2,
        name: "Soup",
        descriptions: { "es-ES": "Soup" },
        quantity: "1",
        unitPrice: "3.25",
        vatRate: "10.00",
        lineTotal: "3.25",
        lineGross: "3.58",
        setMenuPart: decimal("3.58"),
      },
      {
        ...dish,
        lineNo: 3,
        name: "Burger",
        descriptions: { "es-ES": "Burger" },
        quantity: "1",
        unitPrice: "8.61",
        vatRate: "21.00",
        lineTotal: "8.61",
        lineGross: "10.42",
        setMenuPart: decimal("10.42"),
      },
    ],
    "14.00",
    {
      vatBreakdown: [
        { rate: decimal("10.00"), base: decimal("3.25"), tax: decimal("0.33") },
        { rate: decimal("21.00"), base: decimal("8.61"), tax: decimal("1.81") },
      ],
    },
  );
  await giveBack(saleId, "7.00");

  const found = await standing(saleId);

  expect(found.total).toBe("7.00");
  expect(sumDecimals(found.lines.map((line) => decimal(line.lineGross!)))).toBe("7.00");
  expectLinesMatchBreakdown(found.lines, found.vatBreakdown);
  expect(found.lines.map((line) => line.lineNo)).toEqual([2, 3]);
  for (const line of found.lines) {
    expect(line).toMatchObject({ setMenuRole: "dish", parentLineNo: 1 });
    expect(line.setMenuPart).toBe(line.lineGross);
  }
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
